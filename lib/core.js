// Pure helpers (no Electron): versions, update packages, safe file replacement. Unit-tested in test/core.test.js.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const AdmZip = require('adm-zip');

const MAX_FILE = 500 * 1024 * 1024;      // one file inside a package
const MAX_TOTAL = 2 * 1024 * 1024 * 1024; // whole package, unpacked
const VERSION_RX = /^\d{1,9}(\.\d{1,9}){0,4}$/;

function compareVersions(a, b) {
  const pa = String(a || '0').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

// A package path must stay inside the install folder: relative, forward slashes, no '..', no drive, no odd characters.
function safeRel(name) {
  const n = String(name || '').replace(/\\/g, '/');
  if (!n || n.startsWith('/') || /^[a-zA-Z]:/.test(n)) return null;
  if (/[<>:"|?*\x00-\x1f]/.test(n)) return null;
  if (n.split('/').some(s => s === '' || s === '.' || s === '..' || /[. ]$/.test(s))) return null;
  return n;
}

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

function sha256File(file, onProgress) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const total = fs.statSync(file).size;
    let done = 0;
    fs.createReadStream(file)
      .on('data', c => { h.update(c); done += c.length; onProgress && onProgress(done, total); })
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')));
  });
}

function readManifest(zip) {
  const e = zip.getEntry('manifest.json');
  if (!e) return null;
  if (e.header.size > 1024 * 1024) throw new Error('manifest.json is too large.');
  let m;
  try { m = JSON.parse(e.getData().toString('utf8').replace(/^\uFEFF/, '')); } catch { throw new Error('manifest.json is not valid JSON.'); }
  if (!m || typeof m.app !== 'string' || !m.app.trim()) throw new Error('manifest.json has no "app" name.');
  if (!VERSION_RX.test(String(m.version || ''))) throw new Error('manifest.json has an invalid "version" (use numbers like 1.4.2).');
  if (!m.files || typeof m.files !== 'object' || Array.isArray(m.files)) throw new Error('manifest.json has no "files" list.');
  return m;
}

// The entries of a zip, read from its central directory only (a few KB), never the whole file: the scanner
// looks at every zip in Downloads, and loading them all froze the launcher. null when it is no (or a zip64) zip.
function zipEntries(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const read = (pos, len) => { const b = Buffer.alloc(len); return b.subarray(0, fs.readSync(fd, b, 0, len, pos)); };
    const tailLen = Math.min(size, 65557), tail = read(size - tailLen, tailLen);
    let i = tail.length - 22;
    while (i >= 0 && tail.readUInt32LE(i) !== 0x06054b50) i--;
    if (i < 0) return null;
    const count = tail.readUInt16LE(i + 10), cdSize = tail.readUInt32LE(i + 12), cdOff = tail.readUInt32LE(i + 16);
    if (cdOff === 0xffffffff || cdOff + cdSize > size || cdSize > 64 * 1024 * 1024) return null;
    const cd = read(cdOff, cdSize), out = [];
    for (let p = 0, k = 0; k < count && p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50; k++) {
      const nl = cd.readUInt16LE(p + 28), xl = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32);
      out.push({ name: cd.toString('utf8', p + 46, p + 46 + nl).replace(/\\/g, '/'), flags: cd.readUInt16LE(p + 8), method: cd.readUInt16LE(p + 10),
        csize: cd.readUInt32LE(p + 20), size: cd.readUInt32LE(p + 24), offset: cd.readUInt32LE(p + 42) });
      p += 46 + nl + xl + cl;
    }
    return out;
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
// The unpacked bytes of one entry from zipEntries (stored or deflate).
// limit: read only about this many compressed bytes and return the start of the file (a version resource sits near
// the start of a setup exe: no need to unpack 100 MB for it). 0 = the whole file.
function zipRead(file, e, limit = 0) {
  if (e.flags & 1) throw new Error('encrypted');
  const fd = fs.openSync(file, 'r');
  try {
    const h = Buffer.alloc(30); fs.readSync(fd, h, 0, 30, e.offset);
    if (h.readUInt32LE(0) !== 0x04034b50) throw new Error('bad zip');
    const n = limit ? Math.min(e.csize, limit) : e.csize;
    const data = Buffer.alloc(n); fs.readSync(fd, data, 0, n, e.offset + 30 + h.readUInt16LE(26) + h.readUInt16LE(28));
    if (e.method === 0) return data;
    const zlib = require('zlib');
    if (e.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: Math.max(e.size, 1), ...(n < e.csize && { finishFlush: zlib.constants.Z_SYNC_FLUSH }) });
    throw new Error('unsupported zip method');
  } finally { fs.closeSync(fd); }
}

// Quick look used by the update scanner: null when the file is not an update package.
function peekPackage(file) {
  try {
    const e = (zipEntries(file) || []).find(x => x.name === 'manifest.json');
    if (!e) return null;
    const m = readManifest({ getEntry: () => ({ header: { size: e.size }, getData: () => zipRead(file, e) }) });
    return m ? { app: m.app.trim(), version: String(m.version), notes: typeof m.notes === 'string' ? m.notes : '', files: Object.keys(m.files || {}) } : null;
  } catch { return null; }
}

// Opens and fully verifies a package -> { app, version, notes, files: [{ name, data }] }. Throws a readable Error.
async function readPackage(file, onProgress = () => {}) {
  let zip;
  try { zip = new AdmZip(file); } catch { throw new Error('The file is not a valid update package (not a zip file).'); }
  const m = readManifest(zip);
  if (!m) throw new Error('The file is not an update package: manifest.json is missing.');
  const names = Object.keys(m.files);
  if (!names.length) throw new Error('The update package lists no files.');
  const files = [];
  let total = 0;
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    const rel = safeRel(name);
    if (!rel || rel.toLowerCase() === 'manifest.json') throw new Error('Invalid file name in the update: ' + String(name).slice(0, 80));
    const want = String((m.files[name] || {}).sha256 || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(want)) throw new Error('Missing or invalid sha256 for ' + rel + '.');
    const e = zip.getEntry(name) || zip.getEntry(name.replace(/\//g, '\\')); // some Windows zip tools store backslashes
    if (!e || e.isDirectory) throw new Error('The update is missing ' + rel + '.');
    if (e.header.size > MAX_FILE) throw new Error(rel + ' is too large.');
    const data = e.getData();
    total += data.length;
    if (data.length > MAX_FILE || total > MAX_TOTAL) throw new Error('The update is too large.');
    if (sha256(data) !== want) throw new Error('Checksum mismatch for ' + rel + '. The file is damaged or was changed.');
    files.push({ name: rel, data });
    onProgress(i + 1, names.length, rel);
    await new Promise(r => setImmediate(r)); // keep the UI (progress bar) responsive
  }
  const versionFile = typeof m.versionFile === 'string' && safeRel(m.versionFile) ? safeRel(m.versionFile) : '';
  return { app: m.app.trim(), version: String(m.version), notes: typeof m.notes === 'string' ? m.notes : '', versionFile, files };
}

async function retry(fn) { // Windows can hold a file for a moment after its process ends (waits without freezing the window)
  for (let k = 0; ; k++) {
    try { return fn(); } catch (e) { if (k >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; await new Promise(r => setTimeout(r, 250)); }
  }
}

// All-or-nothing: stage every file, back up what it replaces into backupDir, then swap. On any error, restore.
async function applyFiles(dir, files, backupDir, onProgress = () => {}) {
  const root = path.resolve(dir);
  const plan = files.map(f => {
    const dest = path.resolve(root, f.name);
    if (!dest.startsWith(root + path.sep)) throw new Error('Invalid file name in the update: ' + f.name);
    return { ...f, dest, tmp: dest + '.launcher-new', backup: path.join(backupDir, f.name), existed: false, done: false };
  });
  const steps = plan.length * 2;
  try {
    for (const [i, p] of plan.entries()) {
      fs.mkdirSync(path.dirname(p.dest), { recursive: true });
      fs.writeFileSync(p.tmp, p.data);
      onProgress(i + 1, steps, p.name);
      await new Promise(r => setImmediate(r));
    }
    fs.rmSync(backupDir, { recursive: true, force: true });
    for (const [i, p] of plan.entries()) {
      if (fs.existsSync(p.dest)) {
        fs.mkdirSync(path.dirname(p.backup), { recursive: true });
        await retry(() => fs.copyFileSync(p.dest, p.backup));
        p.existed = true;
      }
      await retry(() => fs.renameSync(p.tmp, p.dest));
      p.done = true;
      onProgress(plan.length + i + 1, steps, p.name);
      await new Promise(r => setImmediate(r));
    }
  } catch (err) {
    for (const p of plan.slice().reverse()) {
      try {
        if (p.done && p.existed) await retry(() => fs.copyFileSync(p.backup, p.dest));
        else if (p.done) fs.rmSync(p.dest, { force: true });
      } catch { /* best effort: the backup folder still holds the old file */ }
      try { fs.rmSync(p.tmp, { force: true }); } catch { /* ignore */ }
    }
    throw new Error('The update could not be installed, the old version was kept: ' + friendlyError(err));
  }
}

// Quote-aware argument splitting: a "b c" d -> ['a', 'b c', 'd']
function splitArgs(s) {
  const out = []; let cur = ''; let q = false; let any = false;
  for (const ch of String(s || '')) {
    if (ch === '"') { q = !q; any = true; } else if (/\s/.test(ch) && !q) { if (any) out.push(cur); cur = ''; any = false; } else { cur += ch; any = true; }
  }
  if (any) out.push(cur);
  return out;
}

// Registry DisplayIcon looks like "C:\App\app.exe",0 -> C:\App\app.exe
function exeFromIcon(icon) {
  const s = String(icon || '').trim().replace(/,\s*-?\d+$/, '').replace(/^"(.*)"$/, '$1');
  return /\.exe$/i.test(s) && !isSetupName(s) ? s : '';
}

// Setup, uninstall and updater programs are never the app itself.
function isSetupName(file) { return /setup|install|unins|updater/i.test(path.basename(String(file || ''))); }
// "Kebnekaise Trader Setup 1.4.zip" -> "kebnekaisetrader": the app name hidden in a setup file name.
function setupBaseName(file) {
  return path.basename(String(file || '')).replace(/\.(exe|msi|zip)$/i, '').replace(/\s*\(\d+\)$/, '')
    .replace(/[-_ .]*v?\d+(\.\d+)*$/i, '').replace(/[-_ .]*(setup|installer|install)$/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Update feed (update.json) -> { app, version, url, sha256, size, notes, type }. url may be relative to the feed.
function parseFeed(json, feedUrl) {
  let f = json;
  if (typeof json === 'string') try { f = JSON.parse(json); } catch { throw new Error('The update feed is not JSON. Use the direct (raw) address of update.json.'); }
  if (!f || !VERSION_RX.test(String(f.version || ''))) throw new Error('The update feed has an invalid "version".');
  if (typeof f.url !== 'string' || !f.url) throw new Error('The update feed has no "url".');
  const url = new URL(f.url, feedUrl).toString();
  if (!/^https:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(url)) throw new Error('Update downloads must use https.');
  const sha = String(f.sha256 || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error('The update feed has no valid "sha256".');
  const type = f.type === 'installer' ? 'installer' : 'package';
  return { app: String(f.app || ''), version: String(f.version), url, sha256: sha, size: Number(f.size) || 0, notes: String(f.notes || ''), type, args: typeof f.args === 'string' ? f.args : '' };
}

// Unpacks a zip that wraps an installer (e.g. "App Setup.zip") into dir. Returns the extracted file paths.
function extractZip(file, dir) {
  const zip = new AdmZip(file);
  let total = 0; const out = [];
  for (const e of zip.getEntries()) {
    if (e.isDirectory) continue;
    const rel = safeRel(e.entryName);
    if (!rel) continue; // skip unsafe paths
    total += e.header.size;
    if (total > MAX_TOTAL) throw new Error('The zip file is too large.');
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, e.getData());
    out.push(dest);
  }
  return out;
}

// Reads one resource (first name, first language) of a type from a Windows .exe, without running it. null if none.
function exeResource(file, type, name = null, max = 65536) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const read = (pos, len) => { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, pos); return b; };
    const dos = read(0, 64);
    if (dos.toString('latin1', 0, 2) !== 'MZ') return null;
    const pe = dos.readUInt32LE(60);
    const hdr = read(pe, 24 + 240);
    if (hdr.toString('latin1', 0, 4) !== 'PE\0\0') return null;
    const nSec = hdr.readUInt16LE(6), optSize = hdr.readUInt16LE(20), magic = hdr.readUInt16LE(24);
    const dd = 24 + (magic === 0x20b ? 112 : 96);            // data directories
    const rsrcRva = hdr.readUInt32LE(dd + 2 * 8);
    if (!rsrcRva) return null;
    const secs = read(pe + 24 + optSize, nSec * 40);
    let base = -1, rsrcVa = 0;
    for (let i = 0; i < nSec; i++) {
      const va = secs.readUInt32LE(i * 40 + 12), size = Math.max(secs.readUInt32LE(i * 40 + 8), secs.readUInt32LE(i * 40 + 16)), raw = secs.readUInt32LE(i * 40 + 20);
      if (rsrcRva >= va && rsrcRva < va + size) { base = raw + (rsrcRva - va); rsrcVa = rsrcRva; }
    }
    if (base < 0) return null;
    const toFile = rva => base + (rva - rsrcVa);
    // resource tree: type -> name -> language
    const entry = (dirOff, wantId) => {
      const d = read(base + dirOff, 16), n = d.readUInt16LE(12) + d.readUInt16LE(14);
      const ents = read(base + dirOff + 16, n * 8);
      for (let i = 0; i < n; i++) {
        const id = ents.readUInt32LE(i * 8), off = ents.readUInt32LE(i * 8 + 4);
        if (wantId == null || id === wantId) return off;
      }
      return null;
    };
    let off = entry(0, type); if (off == null || !(off & 0x80000000)) return null;
    off = entry(off & 0x7fffffff, name); if (off == null || !(off & 0x80000000)) return null;
    off = entry(off & 0x7fffffff); if (off == null || off & 0x80000000) return null;
    const de = read(base + off, 16);
    return read(toFile(de.readUInt32LE(0)), Math.min(de.readUInt32LE(4), max));
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

// ProductVersion (VS_FIXEDFILEINFO) of an .exe, e.g. a setup file. '' when there is none.
function exeVersion(file) {
  const data = exeResource(file, 16); // RT_VERSION
  if (!data) return '';
  try {
    const sig = data.indexOf(Buffer.from([0xbd, 0x04, 0xef, 0xfe]));
    if (sig < 0) return '';
    const ms = data.readUInt32LE(sig + 16), ls = data.readUInt32LE(sig + 20); // dwProductVersionMS/LS
    const v = [ms >>> 16, ms & 0xffff, ls >>> 16, ls & 0xffff];
    while (v.length > 2 && v[v.length - 1] === 0) v.pop();
    return v.join('.');
  } catch { return ''; }
}

// True when the .exe's manifest asks Windows for administrator rights (it then needs a UAC prompt to start).
function exeNeedsAdmin(file) {
  const m = exeResource(file, 24); // RT_MANIFEST
  return !!m && /requireAdministrator|highestAvailable/.test(m.toString('utf8'));
}
// The .exe's own icon as a data URL: the biggest image up to 256 px (PNG, or a one-image .ico). '' when it has none.
// Windows' generic shell icon is what app.getFileIcon often returns, so the launcher reads the resource itself.
function exeIcon(file, maxBytes = 150000) {
  const grp = exeResource(file, 14); // RT_GROUP_ICON (the first one is the app's icon)
  if (!grp || grp.length < 6) return '';
  try {
    const n = grp.readUInt16LE(4), imgs = [];
    for (let i = 0; i < n && 6 + i * 14 + 14 <= grp.length; i++) {
      const o = 6 + i * 14;
      imgs.push({ w: grp[o] || 256, bpp: grp.readUInt16LE(o + 6), size: grp.readUInt32LE(o + 8), id: grp.readUInt16LE(o + 12), entry: grp.subarray(o, o + 12) });
    }
    imgs.sort((a, b) => b.w - a.w || b.bpp - a.bpp);
    const pick = imgs.find(x => x.size <= maxBytes);
    if (!pick) return '';
    const data = exeResource(file, 3, pick.id, pick.size); // RT_ICON
    if (!data) return '';
    if (data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'data:image/png;base64,' + data.toString('base64');
    const ico = Buffer.alloc(22); // ICONDIR + one ICONDIRENTRY in front of the bitmap
    ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4); pick.entry.copy(ico, 6, 0, 12); ico.writeUInt32LE(data.length, 14); ico.writeUInt32LE(22, 18);
    return 'data:image/x-icon;base64,' + Buffer.concat([ico, data]).toString('base64');
  } catch { return ''; }
}

// FileDescription and ProductName from an .exe's version strings ('' when missing).
function exeDescription(file) {
  const data = exeResource(file, 16);
  if (!data) return '';
  const out = [];
  for (const key of ['FileDescription', 'ProductName', 'InternalName', 'OriginalFilename']) {
    const i = data.indexOf(Buffer.from(key + '\0', 'utf16le'));
    if (i < 0) continue;
    let j = i + (key.length + 1) * 2;
    while (j < data.length - 1 && data.readUInt16LE(j) === 0) j += 2; // padding to the value
    let k = j;
    while (k < data.length - 1 && data.readUInt16LE(k) !== 0) k += 2;
    out.push(data.toString('utf16le', j, k));
  }
  return out.join(' | ');
}
// True for setup, installer and uninstaller programs: by file name, by the exe's own description, or because it is
// the program in the app's registry UninstallString. Launching one of these must never happen.
function looksLikeSetup(file, uninstallString = '') {
  if (isSetupName(file)) return true;
  const un = String(uninstallString).trim().match(/^"([^"]+)"|^(\S+\.exe)/i);
  const unExe = un && (un[1] || un[2]);
  if (unExe && path.resolve(unExe).toLowerCase() === path.resolve(String(file)).toLowerCase()) return true;
  return /\.exe$/i.test(file) && /setup|installer|uninstall/i.test(exeDescription(file));
}

// Reads the installed version from a file the app keeps up to date itself: JSON with "version", or plain text.
function readVersionFile(file) {
  try {
    const t = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim();
    let v = t.startsWith('{') ? String(JSON.parse(t).version || '') : t.split(/\s/)[0];
    const iso = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(v); // a build time, as Kebnekaise Trader's build.txt: 2026-12-05T22:29:41Z
    if (iso) v = `${iso[1]}.${iso[2]}.${iso[3]}.${iso[4]}${iso[5]}`;
    return VERSION_RX.test(v) ? v : '';
  } catch { return ''; }
}

// ---------- library sync between PCs ----------
// Fields that mean the same on every PC. Paths are not shared: each PC finds its own copy of the app.
// Not startWithWindows and autoRestart: each PC has its own, or one bot would run on two PCs with the same account.
const PORTABLE = ['name', 'packageName', 'feedUrl', 'installerName', 'installerArgs', 'args', 'runHidden', 'runAsAdmin',
  'stopSeconds', 'githubRepo', 'versionFile', 'addedAt', 'registryName', 'exeName', 'oneDriveRel', 'iconData'];
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
// Without the values that have another type than their default: a hand-edited or damaged file must not crash the
// launcher later (a "name" that is a number, a null). Keys without a default are kept.
const rightTypes = (o, defs) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => !(k in defs) || typeof v === typeof defs[k]));
function portableLibrary(apps, deleted, settings, settingKeys) {
  // sorted by id: two PCs with the same apps in another order write the same file (else they rewrite it forever)
  const byId = apps.slice().sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return { apps: byId.map(a => ({ id: a.id, ...pick(a, PORTABLE) })), deleted: [...new Set(deleted)].sort(), settings: pick(settings, settingKeys) };
}
// Merges the synced library into this PC's library. The synced copy wins for shared fields; apps that only this PC
// knows are kept (they are written back), and an app deleted on any PC is deleted everywhere.
// Returns { apps, deleted, settings, added: [ids] }.
// Hints each PC finds out from its own install (file name, OneDrive place, registry name, icon). They help another PC
// find the app, but they are not settings: an installed app keeps its own, and they alone never cause a sync write
// (two PCs with different values wrote the file back and forth every few seconds).
const HINTS = ['registryName', 'exeName', 'oneDriveRel', 'iconData'];
// base: the shared file as this PC last knew it. What was changed here since then, and is not written yet, wins over
// the other PC's older value; without a base the synced copy wins.
function mergeLibrary(local, remote, defaults, base = null) {
  const mineNewer = (l, b, k) => !!b && b[k] !== undefined && l[k] !== b[k];
  const deleted = new Set([...(local.deleted || []), ...(remote.deleted || [])]);
  // the same objects, changed in place: a running app's exit handler or an install that runs holds them
  const apps = local.apps.filter(a => !deleted.has(a.id));
  const added = [];
  for (const r of Array.isArray(remote.apps) ? remote.apps : []) {
    if (!r || typeof r.id !== 'string' || deleted.has(r.id)) continue;
    const l = apps.find(a => a.id === r.id);
    if (l) {
      const b = base && (base.apps || []).find(x => x && x.id === r.id);
      const own = pick(l, PORTABLE.filter(k => (HINTS.includes(k) ? l[k] && (l.target || k === 'iconData') : mineNewer(l, b, k)))); // never lose a known icon
      Object.assign(l, pick(r, PORTABLE), own);
    }
    else { apps.push({ ...defaults, ...pick(r, PORTABLE), id: r.id, target: '' }); added.push(r.id); }
  }
  const theirs = Object.fromEntries(Object.entries(remote.settings || {}).filter(([k]) => !mineNewer(local.settings, base && base.settings, k)));
  return { apps, deleted: [...deleted], settings: { ...local.settings, ...theirs }, added };
}
// What decides whether the synced library changed: everything but the hints.
const syncKey = lib => JSON.stringify({ ...lib, apps: (lib.apps || []).map(a => Object.fromEntries(Object.entries(a).filter(([k]) => !HINTS.includes(k)))) });

// ---------- library file (.json) for another PC ----------
// Reads a library file the user picked: an exported one, or another PC's library.json / library-sync.json. The file can
// come from anywhere: only known fields of the right type are taken, never a path of a program. Throws readable errors.
function parseLibraryFile(text, appDefaults, settingDefaults) {
  let d;
  try { d = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { throw new Error('This is not a complete .json file. Copy the file again (the whole file, not its text) and try once more.'); }
  if (!d || typeof d !== 'object' || !Array.isArray(d.apps)) throw new Error('This .json file is not a Simbah Launcher library. Choose the file you made with "Export library" (its name starts with "Simbah Launcher library").');
  const typed = (o, defs, keys) => Object.fromEntries(keys.filter(k => o && typeof o === 'object' && o[k] !== undefined && typeof o[k] === typeof defs[k]).map(k => [k, o[k]]));
  const apps = d.apps.filter(a => a && typeof a.id === 'string' && /^[\w-]{1,64}$/.test(a.id) && typeof a.name === 'string' && a.name.trim()).map(a => {
    const o = { id: a.id, ...typed(a, appDefaults, PORTABLE) };
    if (o.githubRepo && !/^[\w.-]+\/[\w.-]+$/.test(o.githubRepo)) delete o.githubRepo;
    if (o.feedUrl && !/^https:\/\//i.test(o.feedUrl)) delete o.feedUrl;
    if (o.iconData && o.iconData.length > 250000) delete o.iconData;
    return o;
  });
  const t = d.token, locked = t && ['salt', 'iv', 'tag', 'data'].every(k => typeof t[k] === 'string') ? t : null;
  return { apps, settings: typed(d.settings, settingDefaults, Object.keys(settingDefaults)), token: locked };
}
// Adds a library file to this PC's library. Unlike the sync, nothing is removed: apps that are not in the file stay, an
// empty field in the file never empties one here, and an app removed here earlier comes back (under a new id, since its
// old one is on every PC's "deleted" list). The same app under another id (same GitHub repo or name) is one app.
// Returns { apps, settings, added: [ids], updated: [ids] }.
function importLibrary(local, file, defaults, newId) {
  const low = s => String(s || '').toLowerCase(), names = a => withAliases([normName(a.name)]);
  const ids = new Map(), used = new Set(), take = (r, l) => { if (l) { ids.set(r.id, l.id); used.add(l.id); } };
  const free = fn => local.apps.find(a => !used.has(a.id) && fn(a));
  for (const same of [r => a => a.id === r.id, r => a => !!r.githubRepo && low(a.githubRepo) === low(r.githubRepo),
    r => a => !(r.githubRepo && a.githubRepo) && names(a).has(normName(r.name))]) for (const r of file.apps) if (!ids.has(r.id)) take(r, free(same(r)));
  const updated = [...ids.values()], gone = new Set(local.deleted || []);
  for (const r of file.apps) if (!ids.has(r.id)) ids.set(r.id, gone.has(r.id) ? newId() : r.id);
  const apps = file.apps.map(r => ({ ...Object.fromEntries(Object.entries(r).filter(([, v]) => v !== '')), id: ids.get(r.id) }));
  const settings = { ...file.settings };
  if (settings.customOrder) settings.customOrder = settings.customOrder.split(',').map(id => ids.get(id) || id).join(',');
  const m = mergeLibrary(local, { apps, settings }, defaults);
  return { apps: m.apps, settings: m.settings, added: m.added, updated };
}
// A secret (the GitHub token) in a library file: encrypted with a password only the user knows (scrypt + AES-256-GCM).
const lockKey = (password, salt) => crypto.scryptSync(String(password).normalize('NFKC'), salt, 32, { N: 1 << 17, r: 8, p: 1, maxmem: 256 << 20 });
function lockText(text, password) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', lockKey(password, salt), iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Object.fromEntries(Object.entries({ salt, iv, tag: c.getAuthTag(), data }).map(([k, v]) => [k, v.toString('base64')]));
}
// The text, or null when the password is wrong (or the file was changed).
function unlockText(locked, password) {
  try {
    const b = k => Buffer.from(locked[k], 'base64'), d = crypto.createDecipheriv('aes-256-gcm', lockKey(password, b('salt')), b('iv'), { authTagLength: 16 });
    d.setAuthTag(b('tag'));
    return Buffer.concat([d.update(b('data')), d.final()]).toString('utf8');
  } catch { return null; }
}
// The GitHub token in what was copied: a whole line, or text around it (a mail, a note). '' when there is none.
const findToken = text => (/\b(?:github_pat_\w{20,}|gh[pousr]_\w{20,})/.exec(String(text || '')) || [''])[0];

// Which installer tool built a setup file, from markers near the start of the file: 'msi' | 'nsis' | 'inno' | ''.
function installerKind(file) {
  if (/\.msi$/i.test(file)) return 'msi';
  let s = '';
  try {
    const fd = fs.openSync(file, 'r'), b = Buffer.alloc(8 << 20);
    try { s = b.subarray(0, fs.readSync(fd, b, 0, b.length, 0)).toString('latin1'); } finally { fs.closeSync(fd); }
  } catch { return ''; }
  if (s.includes('NullsoftInst') || s.includes('Nullsoft.NSIS')) return 'nsis';
  if (s.includes('Inno Setup')) return 'inno';
  return '';
}
// Arguments that install without showing the setup's own window. Our own setups follow the launcher rules: /silent /progress.
const SILENT = {
  msi: '/passive /norestart', // not /qn: without any window Windows Installer cannot ask for admin rights and fails (1925)
  nsis: '/S',
  inno: '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP-',
  '': '/silent /progress {progressFile}',
};
const silentArgs = file => SILENT[installerKind(file)];

// Apps that were renamed: every name in a group is the same app (setup file names and update package "app" names).
const ALIASES = [['simbahtrader', 'donuttrader', 'apextrader', 'simbahxdonutsmp'], ['simbahpcoptimizer', 'frameboost']];
const normName = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function withAliases(names) {
  const out = new Set([...names].filter(Boolean));
  for (const g of ALIASES) if (g.some(n => out.has(n))) g.forEach(n => out.add(n));
  return out;
}
// Old versions to clean up: everything but the newest setup and the newest update package. files: [{file, kind, version}]
function oldVersions(files) {
  const newest = {};
  for (const f of files) if (!newest[f.kind] || compareVersions(f.version, newest[f.kind].version) > 0) newest[f.kind] = f;
  return files.filter(f => f !== newest[f.kind]);
}

// How long Stop waits (seconds) before it forces an app closed: the user's "Seconds Stop waits", but never less than
// what the app asks for in simbah-launcher.json ("stopSeconds"), 20 s for apps that disconnect first (gracefulStop),
// or what a known app needs to log out and save its state (Simbah Trader: 20 s).
const KNOWN_STOP_SECONDS = { simbahtrader: 20 };
function stopWait(a) {
  const known = Math.max(0, ...[...withAliases([normName(a.registryName), normName(a.name)])].map(n => KNOWN_STOP_SECONDS[n] || 0));
  return Math.min(300, Math.max(1, parseInt(a.stopSeconds, 10) || 5, Number(a.appStopSeconds) || 0, a.gracefulStop ? 20 : 0, known));
}

// ---------- errors people can read ----------
// Chromium network errors (net::ERR_...), timeouts and full disks get a plain sentence instead of the raw code.
const NET_RX = /net::ERR_|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH/;
const isNetworkError = e => !!e && (e.name === 'TimeoutError' || NET_RX.test(String(e.message || e)));
function friendlyError(e) {
  const msg = String((e && e.message) || e || 'Unknown error');
  if (e && e.code === 'ENOSPC') return 'The disk is full. Free some space and try again.';
  if (e && ['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) return `Windows did not allow it: ${e.path ? '"' + String(e.path).split(/[\\/]/).pop() + '"' : 'a file'} is open in another program, protected, or held by an antivirus. Try again in a moment.`;
  if (e && e.name === 'TimeoutError') return 'The connection timed out. Check the internet connection and try again.';
  if (/net::ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|ADDRESS_UNREACHABLE|NETWORK_ACCESS_DENIED)/.test(msg) || /ENOTFOUND|EAI_AGAIN|ENETUNREACH/.test(msg)) return 'No internet connection. Try again when the PC is online.';
  if (/net::ERR_(NETWORK_CHANGED|CONNECTION_(RESET|CLOSED|ABORTED|FAILED|TIMED_OUT|REFUSED)|TIMED_OUT|EMPTY_RESPONSE|HTTP2_|QUIC_|SSL_|CERT_|PROXY_|TUNNEL_|NETWORK_IO_SUSPENDED|CONTENT_LENGTH_MISMATCH|INCOMPLETE_CHUNKED)/.test(msg) || /ECONNRESET|ECONNREFUSED|ETIMEDOUT/.test(msg)) return 'The connection was lost. Try again in a moment.';
  return msg;
}

// "C:\App\Uninstall.exe" /S -> { file, args }. Unquoted paths with spaces end at the first ".exe". null: not a program.
function splitCommand(s) {
  const t = String(s || '').trim();
  const m = /^"([^"]+)"\s*(.*)$/.exec(t) || /^(.+?\.exe)(?:\s+(.*))?$/i.exec(t);
  return m ? { file: m[1], args: (m[2] || '').trim() } : null;
}
// Windows Installer apps are often registered with "MsiExec.exe /I{...}", which opens the change/repair window, or with
// /X, which asks a second time: the launcher has already asked, so it uninstalls with only a progress bar.
function quietUninstall(cmd) {
  return cmd && /(^|[\\/])msiexec(\.exe)?$/i.test(cmd.file) ? { file: cmd.file, args: cmd.args.replace(/\/I\s*(?=\{)/i, '/X') + (/\/(q|passive)/i.test(cmd.args) ? '' : ' /passive /norestart') } : cmd;
}

// A file or folder name made from an app name (no characters Windows forbids, no trailing dot or space).
const safeName = s => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim();
// The fixed names apps use for their status and stop files when the launcher did not give them a path (started
// outside the launcher). Simbah Trader is shown as "Simbah X Donut Smp" since launcher 1.17.9 but writes "Simbah Trader".
const FIXED_NAMES = { simbahtrader: 'Simbah Trader', kebnekaisetrader: 'Kebnekaise Trader' };
// Every name the app's status/stop file can have: the one given at its last start, the shown name, the registry name
// and its fixed name. The first one is what the launcher gives the app now.
function appFileNames(a) {
  const fixed = [...withAliases([normName(a.registryName), normName(a.name)])].map(n => FIXED_NAMES[n]).filter(Boolean);
  return [...new Set([a.name, a.ctlName, a.registryName, ...fixed].map(safeName).filter(Boolean))];
}

// Writes a file so a crash or power cut leaves the old or the new content, never an empty or half file.
function writeFileAtomic(file, data) {
  const tmp = file + '.tmp';
  try {
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } // writeFileSync, not writeSync: that one can stop halfway on a full disk without an error
    fs.renameSync(tmp, file);
  } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
}

module.exports = {
  VERSION_RX, PORTABLE, compareVersions, safeRel, sha256, sha256File, zipEntries, zipRead, peekPackage, readPackage, applyFiles,
  splitArgs, exeFromIcon, isSetupName, setupBaseName, parseFeed, extractZip, exeIcon, exeVersion, exeNeedsAdmin, exeDescription,
  looksLikeSetup, readVersionFile, portableLibrary, mergeLibrary, installerKind, silentArgs, withAliases, normName, oldVersions, stopWait,
  isNetworkError, friendlyError, splitCommand, safeName, appFileNames, writeFileAtomic, syncKey,
  parseLibraryFile, importLibrary, lockText, unlockText, findToken, retry, rightTypes, quietUninstall,
};
