// Simbah Launcher - main process: library, start/stop, updates, Windows startup.
const { app, BrowserWindow, ipcMain, dialog, Tray, Menu, nativeImage, shell, net, Notification, safeStorage, screen, clipboard, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const cp = require('child_process');
const core = require('./lib/core');

const IS_WIN = process.platform === 'win32';
const AUTOSTART = process.argv.includes('--autostart');
const ICON = path.join(__dirname, 'assets', 'icon.png');

if (process.env.LAUNCHER_DATA) app.setPath('userData', process.env.LAUNCHER_DATA); // tests / portable use
const PRIMARY = app.requestSingleInstanceLock(); // a second copy only shows the first one's window and quits
if (!PRIMARY) app.quit();
try { process.chdir(app.getPath('home')); } catch {} // not the install folder (its shortcut starts there): a program that inherits it would keep the folder locked during the next update

// ---------- the launcher's own log ----------
// %APPDATA%\Simbah Launcher\launcher.log: starts, stops, installs and errors, so a problem can be looked up afterwards
// (Settings > "Open the launcher's log"). At most 1 MB, plus the 1 MB before it in launcher.old.log. Never a token.
const logPath = () => path.join(app.getPath('userData'), 'launcher.log');
function log(...parts) {
  const text = parts.map(p => (p instanceof Error ? p.stack || p.message : String(p))).join(' ').replace(/\b(github_pat_|gh[pousr]_)\w+/g, '$1***');
  try {
    if (fs.existsSync(logPath()) && fs.statSync(logPath()).size > 1048576) fs.renameSync(logPath(), logPath().replace(/\.log$/, '.old.log'));
    fs.appendFileSync(logPath(), `${new Date().toISOString()} ${text}\n`);
  } catch { /* disk full: the launcher works without its log */ }
}
// One bug in a rare case must not end the launcher (and with it every way to stop the apps): it is logged and the rest goes on.
process.on('uncaughtException', e => { console.error('Unhandled', e); log('Unexpected error:', e); });
process.on('unhandledRejection', e => { console.error('Unhandled', e); log('Unexpected error:', e instanceof Error ? e : String(e)); });

// Deletes a file; one that is in use (an antivirus scan, a setup that still closes) stays, and nothing else stops for it.
const rmFile = (f, opts) => { try { fs.rmSync(f, { force: true, ...opts }); } catch {} };

// ---------- storage ----------
const SETTINGS_DEFAULTS = {
  launchAtLogin: false,      // start the launcher itself with Windows
  startMinimized: false,     // open in the tray instead of a window
  closeToTray: true,         // the X button hides the launcher instead of quitting
  minimizeOnLaunch: false,   // hide the launcher when an app starts
  checkUpdatesOnStart: true,
  autoInstallUpdates: false, // install found updates (apps and the launcher) without asking; running apps restart the same way
  updateFolder: '',          // where update files are looked for ('' = Downloads)
  syncLibrary: true,         // share the library with my other PCs through OneDrive
  performanceMode: false,    // apps get low priority, the launcher checks less often (for gaming). Per PC.
  performanceAuto: '',       // program names (cs2.exe, ...) that turn performance mode on while they run
  guideSeen: false,          // the Getting started guide was closed on this PC
  fullScreen: false,         // the window fills the whole screen (F11); off: a normal window. Per PC.
  libraryOrder: 'installed', // library list: 'installed' (newest first), 'az' or 'custom'
  customOrder: '',           // app ids in the user's own order, comma-separated (dragged in the list)
  orderReverse: false,       // library order upside down
  hideNotInstalled: false,   // hide apps that are not installed on this PC
  hiddenRepos: '',           // GitHub repos removed from the library: not added again (owner/repo, comma-separated)
  hiddenReposCleared: '',    // when "Show removed GitHub apps again" emptied hiddenRepos (ms): that PC's empty list wins the merge
};
const APP_DEFAULTS = {
  id: '', name: '', target: '', args: '', cwd: '', version: '', iconData: '',
  ultraStart: false,     // from the app's simbah-launcher.json (per PC): Ultra Start (--ultra), no window or animations
  liveStatus: false,     // ... the app writes a status file (shown as "Status" while it runs)
  canRestart: false,     // ... the app can be restarted from the launcher (Restart button)
  gracefulStop: false,   // ... Stop asks the app to finish (e.g. disconnect) and close itself, through SIMBAH_STOP_FILE
  appStopSeconds: 0,     // ... "stopSeconds": how long the app needs to close; Stop waits at least this long
  ultraRunning: false,   // started with Ultra Start and still running (per PC)
  lastUltra: false,      // the last start was Ultra (per PC): "Start when the computer starts" starts it the same way
  sessionStart: 0,       // when the current run began (per PC): session time survives a launcher restart
  ctlName: '',           // the name its status and stop files had when it was last started (per PC): still found after a rename
  pid: 0, pidImage: '', pidAt: 0, // the process the launcher started (per PC): still followed after a launcher restart or update
  packageName: '',       // "app" in an update package's manifest.json
  versionFile: '',       // optional file in the install folder that holds the installed version (from the package)
  feedUrl: '',           // optional https URL of update.json
  updateFolder: '',      // overrides the global update folder
  installerName: '',     // setup file name to look for, e.g. "SimbahPCOptimizerSetup" ('' = the app's name)
  installerArgs: '',     // extra arguments for the setup file, e.g. /silent
  runHidden: false,      // run in the background, without a window
  runAsAdmin: false,     // start with a UAC prompt (on automatically for programs whose manifest requires it)
  startWithWindows: false,
  autoRestart: false,    // start again if it crashes
  sendSettings: false,    // this PC sends the app's own settings to OneDrive (per PC, never synced)
  receiveSettings: false, // this PC takes the app's own settings from OneDrive (per PC, never synced)
  installSeconds: 0,      // how long its setup took last time: drives the progress bar of setups that report none
  githubRepo: '',         // "owner/repo": updates come from its latest GitHub release (needs the GitHub token in Settings)
  setupFolder: '',        // name of its folder in setups\ last time (moved along when the app is renamed)
  stopSeconds: '5',      // how long Stop waits for the app to close itself before forcing it (see core.stopWait)
  registryName: '', exeName: '', oneDriveRel: '', // hints for finding the app on another PC (library sync)
  uninstallKey: '', uninstallString: '',
  playSeconds: 0, lastPlayed: 0, addedAt: 0, installedAt: 0, // installedAt: last install or update on this PC
};
const dataFile = () => path.join(app.getPath('userData'), 'library.json');
let db = { settings: { ...SETTINGS_DEFAULTS }, apps: [], deleted: [], pending: {}, window: null, launcherTried: '' }; // pending: installs that have not ended yet; window: its last size and place (per PC); launcherTried: the launcher version that was installed automatically once (per PC)

function load() {
  const read = f => {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const apps = (Array.isArray(d.apps) ? d.apps : []).filter(a => a && typeof a.id === 'string')
      .map(({ keepRunning, ...a }) => ({ ...APP_DEFAULTS, ...core.rightTypes(a, APP_DEFAULTS) })); // keepRunning: a setting removed in 1.17
    return { settings: { ...SETTINGS_DEFAULTS, ...core.rightTypes(d.settings, SETTINGS_DEFAULTS) }, apps, deleted: Array.isArray(d.deleted) ? d.deleted.filter(x => typeof x === 'string') : [], pending: d.pending && typeof d.pending === 'object' ? d.pending : {}, window: d.window && typeof d.window === 'object' ? d.window : null, launcherTried: String(d.launcherTried || '') };
  };
  try {
    db = read(dataFile());
    try { fs.copyFileSync(dataFile(), dataFile() + '.bak'); } catch {} // the last library that loaded: used if the file is ever damaged
  } catch (e) {
    if (e.code === 'ENOENT') return;
    log('library.json is damaged, the backup is used:', e);
    try { fs.copyFileSync(dataFile(), dataFile() + '.damaged-' + Date.now()); } catch {} // kept for the user, never overwritten
    try { db = read(dataFile() + '.bak'); } catch { /* no good copy: an empty library, filled again by sync and GitHub */ }
  }
}
// Many saves in a row (an update check, a sync, a loop over the apps) are written once, 100 ms later: the library
// holds every app's icon, so each write is large. will-quit and the launcher's own update write it at once.
let saveTimer = null;
function save() { if (!saveTimer) saveTimer = setTimeout(flushSave, 100); }
let lastLib = '', saveFails = 0, saveError = ''; // what library.json holds now; how often in a row it could not be written, and why
function flushSave() {
  clearTimeout(saveTimer); saveTimer = null;
  setImmediate(() => { if (app.isReady()) watchFolders(); });
  try {
    for (const a of db.apps) setHints(a);
    moveSetupDirs();
    scheduleSyncWrite();
    writeSyncFolders();
    const f = dataFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const json = JSON.stringify(db, null, 2);
    if (json !== lastLib) { core.writeFileAtomic(f, json); lastLib = json; } // a power cut leaves the old or the new library, never an empty one; unchanged: not written again
    syncLoginItem();
    if (saveFails) { saveFails = 0; saveError = ''; }
  } catch (e) { // disk full, file locked by an antivirus scan...: the library stays in memory and is written again soon
    if (!saveFails++) log('Saving the library failed:', e);
    else saveError = core.friendlyError(e); // again: shown at the top of the window until it works
    if (!saveTimer) saveTimer = setTimeout(flushSave, 5000);
  }
  push();
}
// ---------- library sync between PCs (OneDrive) ----------
const oneDriveRoot = () => process.env.LAUNCHER_ONEDRIVE || process.env.OneDrive || process.env.OneDriveConsumer || process.env.OneDriveCommercial || '';
const syncFile = () => oneDriveRoot() && path.join(oneDriveRoot(), 'Simbah Launcher', 'library-sync.json');
const PC_SETTINGS = ['updateFolder', 'syncLibrary', 'performanceMode', 'guideSeen', 'fullScreen']; // never leave this PC
const SYNC_SETTINGS = Object.keys(SETTINGS_DEFAULTS).filter(k => !PC_SETTINGS.includes(k));
const syncOn = () => db.settings.syncLibrary && !!syncFile();
let lastSyncJson = '', lastSyncKey = '', syncTimer = null; // lastSyncKey: core.syncKey of what was last read or written
// Where each app keeps the settings it shares between PCs. Apps read SIMBAH_SYNC_DIR, or this file when started
// outside the launcher (also elevated apps). Sync off or no OneDrive: no entry, the app uses its own local folder.
const appSyncDir = a => (a.sendSettings || a.receiveSettings) && oneDriveRoot() ? path.join(oneDriveRoot(), 'Simbah Launcher', 'appdata', (a.registryName || a.name).replace(/[<>:"/\\|?*]/g, '')) : '';
let lastSyncFolders = '';
function writeSyncFolders() {
  const map = Object.fromEntries(db.apps.filter(appSyncDir).map(a => [a.registryName || a.name, { dir: appSyncDir(a), send: !!a.sendSettings, receive: !!a.receiveSettings }]));
  const json = JSON.stringify(map, null, 2);
  if (json === lastSyncFolders) return; // unchanged: no write on every save
  try { core.writeFileAtomic(path.join(app.getPath('userData'), 'sync-folders.json'), json); lastSyncFolders = json; } catch { /* next save writes it */ }
}
function setHints(a) {
  if (!a.target) return;
  a.exeName = path.basename(a.target);
  const root = oneDriveRoot(), t = path.resolve(a.target);
  a.oneDriveRel = root && t.toLowerCase().startsWith(path.resolve(root).toLowerCase() + path.sep) ? path.relative(root, t) : '';
}
function scheduleSyncWrite() {
  if (!syncOn()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(writeSyncNow, 1000);
}
// What this PC would write, or null when the shared file has it already (hints alone do not count): not touched then
// (no ping-pong between PCs).
function syncChange() {
  if (!syncOn()) return null;
  for (const a of db.apps) setHints(a); // the other PC needs these to find the app
  const lib = core.portableLibrary(db.apps, db.deleted, db.settings, SYNC_SETTINGS), key = core.syncKey(lib);
  return key === lastSyncKey ? null : { lib, key };
}
// The shared file can hold something newer than what this PC last saw: it is read first, never written over blindly.
async function writeSyncNow() {
  clearTimeout(syncTimer); syncTimer = null;
  if (!syncChange()) return;
  if (await readSync()) writeSync(); else { clearTimeout(syncTimer); syncTimer = setTimeout(writeSyncNow, 30e3); }
}
function writeSync() {
  const c = syncSeen && syncChange();
  if (!c) return;
  const json = JSON.stringify(c.lib, null, 2);
  try {
    fs.mkdirSync(path.dirname(syncFile()), { recursive: true });
    core.writeFileAtomic(syncFile(), json);
    lastSyncJson = json; lastSyncKey = c.key;
  } catch { clearTimeout(syncTimer); syncTimer = setTimeout(writeSyncNow, 30e3); } // OneDrive busy (EPERM/EBUSY while it uploads): again in 30 s
}
// The launcher closes now: what still waits for a timer is written at once.
function flushAll() {
  if (saveTimer) flushSave();
  if (!syncTimer) return;
  clearTimeout(syncTimer); syncTimer = null;
  if (syncSeen && syncChange()) { try { takeSync(fs.readFileSync(syncFile(), 'utf8')); } catch {} if (saveTimer) flushSave(); writeSync(); }
}
// Reads the shared file without freezing the window: OneDrive may have to download it first (Files On-Demand).
// Resolves false when it could not be read (or is half-synced): the next change or check tries again.
let syncSeen = false, syncReading = null; // syncSeen: read once, or known not to exist yet. Before that nothing is written.
let syncBad = { text: '', at: 0 }; // a shared file that is no JSON, and since when
function readSync() {
  if (!syncOn()) return Promise.resolve(true);
  return syncReading ||= fs.promises.readFile(syncFile(), 'utf8').then(text => { const ok = takeSync(text); if (ok) syncSeen = true; return ok; },
    e => { if (e.code !== 'ENOENT') return false; if (!syncSeen) { syncSeen = true; scheduleSyncWrite(); } return true; }) // first PC: create it
    .catch(e => { log('Library sync:', e); return false; }).finally(() => { syncReading = null; });
}
function takeSync(text) {
  if (text === lastSyncJson) return true;
  let remote;
  try { remote = JSON.parse(text); } catch { // half-synced: again next time. Still the same after 10 minutes: damaged for good, and replaced
    if (syncBad.text !== text) syncBad = { text, at: Date.now() };
    return Date.now() - syncBad.at > 10 * 60e3;
  }
  if (!remote || typeof remote !== 'object') return false;
  remote.apps = (Array.isArray(remote.apps) ? remote.apps : []).filter(a => a && typeof a.id === 'string').map(a => core.rightTypes(a, APP_DEFAULTS));
  remote.deleted = (Array.isArray(remote.deleted) ? remote.deleted : []).filter(x => typeof x === 'string');
  remote.settings = core.rightTypes(remote.settings, SETTINGS_DEFAULTS);
  let base = null; try { base = JSON.parse(lastSyncJson); } catch { /* the first read since the start */ }
  const before = db.apps, hid = { list: db.settings.hiddenRepos, at: +db.settings.hiddenReposCleared || 0 };
  const m = core.mergeLibrary(db, remote, APP_DEFAULTS, base);
  db.apps = m.apps; db.deleted = m.deleted;
  for (const a of before) if (!db.apps.includes(a) && inUse(a.id)) db.apps.push(a); // removed on another PC while it runs here: stays until it stops (see dropDeleted)
  dropRetired(); // another PC on an older launcher can still have it
  renameApps();
  for (const k of SYNC_SETTINGS) if (k in m.settings) db.settings[k] = m.settings[k];
  // removed GitHub apps: both PCs' lists count, unless one PC chose "Show removed GitHub apps again" since
  const rAt = +remote.settings.hiddenReposCleared || 0, theirs = remote.settings.hiddenRepos || '';
  if (hid.at > rAt) Object.assign(db.settings, { hiddenRepos: hid.list, hiddenReposCleared: String(hid.at) });
  else if (hid.at === rAt) db.settings.hiddenRepos = [...new Set([hid.list, theirs].join(',').split(',').filter(Boolean))].sort().join(',');
  else Object.assign(db.settings, { hiddenRepos: theirs, hiddenReposCleared: String(rAt) });
  dedupeApps();
  lastSyncJson = text;
  lastSyncKey = core.syncKey(core.portableLibrary(remote.apps, remote.deleted, remote.settings, SYNC_SETTINGS));
  save(); // writes back only if this PC added or changed something
  if (m.added.length && !quitting) checkUpdates(null, { feeds: m.added.some(id => findApp(id)?.githubRepo) }); // finds the new apps on this PC (Install from GitHub at once)
  return true;
}
const findApp = id => db.apps.find(a => a.id === id);
const inUse = id => running.has(id) || external.has(id) || busy.has(id) || active === id;
// Apps removed (here or on another PC) that were kept while they ran: gone once they stopped.
function dropDeleted() {
  const del = new Set(db.deleted), gone = db.apps.filter(a => del.has(a.id) && !inUse(a.id));
  if (!gone.length) return;
  dedupeApps(); // the same app from the other PC takes over where it is installed here
  db.apps = db.apps.filter(a => !gone.includes(a)); save();
}
// The same app added on two PCs, each before the other PC's library arrived: the same GitHub repo, or the same name, .exe
// and launch options (never for scripts: two different projects can both have a main.py). Every PC keeps the same one (the
// oldest, then the smallest id); its per-PC install comes from the other if it has none.
const PER_PC = ['target', 'cwd', 'version', 'uninstallKey', 'uninstallString', 'installedAt', 'lastPlayed', 'installSeconds', 'versionFile', 'packageName'];
function dedupeApps() {
  const keep = new Map(), low = s => String(s || '').toLowerCase(), differ = (x, y) => !!x && !!y && low(x) !== low(y);
  // another repo, another program (one repo can hold two apps, each with its own setup), or two installed copies on this PC
  const twoApps = (x, y) => differ(x.githubRepo, y.githubRepo) || differ(x.exeName, y.exeName) || ([x, y].every(z => z.target && fs.existsSync(z.target)) && differ(path.resolve(x.target), path.resolve(y.target)));
  for (const a of db.apps) setHints(a); // exeName
  const order = db.apps.slice().sort((x, y) => (x.addedAt || 0) - (y.addedAt || 0) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  for (const a of order) {
    const keys = [a.githubRepo && 'repo ' + low(a.githubRepo), /\.exe$/i.test(a.exeName) && !isInterpreter(a.exeName) && ['app', norm(a.name), low(a.exeName), a.args].join('|')].filter(Boolean);
    const k1 = keys.map(k => keep.get(k)).find(x => x && !twoApps(x, a));
    if (!k1) { for (const k of keys) if (!keep.has(k)) keep.set(k, a); continue; }
    if (inUse(a.id) || inUse(k1.id) || queue.some(q => q.id === a.id)) continue; // later, when nothing runs or installs
    if (!(k1.target && fs.existsSync(k1.target)) && a.target) for (const f of PER_PC) k1[f] = a[f];
    // nothing the dropped copy held is lost: its play time, its switches and what only it had filled in
    k1.playSeconds = (k1.playSeconds || 0) + (a.playSeconds || 0);
    k1.lastPlayed = Math.max(k1.lastPlayed || 0, a.lastPlayed || 0);
    for (const f of ['startWithWindows', 'autoRestart', 'runHidden', 'runAsAdmin']) if (a[f]) k1[f] = true;
    for (const f of ['args', 'feedUrl', 'installerArgs', 'updateFolder', 'installerName', 'githubRepo']) if (!k1[f] && a[f]) k1[f] = a[f];
    for (const k of keys) keep.set(k, k1);
    db.apps = db.apps.filter(x => x !== a); db.deleted.push(a.id); updates.delete(a.id); installable.delete(a.id); errors.delete(a.id);
    save();
  }
}
function installDir(a) {
  if (a.cwd) return a.cwd;
  if (IS_WIN && /\.lnk$/i.test(a.target)) { try { const l = shell.readShortcutLink(a.target); if (l.cwd || l.target) return l.cwd || path.dirname(l.target); } catch {} } // the app's folder, not the Start menu
  return path.dirname(a.target);
}
// Version files apps keep up to date themselves (they also update outside their setup, so the registry can be old).
const KNOWN_VERSION_FILES = ['signalbot/build.txt', 'apex/parts.json', 'version.json', 'version.txt'];
const appName = id => findApp(id)?.name || (id === 'launcher' ? 'Simbah Launcher' : '');

let loginItem = null; // what was last written to Windows' startup list: save() runs often, the registry is written only on a change
function syncLoginItem() {
  if (process.defaultApp) return; // dev run (electron .): do not register electron.exe
  const need = db.settings.launchAtLogin || db.apps.some(a => a.startWithWindows);
  if (need === loginItem) return;
  app.setLoginItemSettings({ openAtLogin: need, path: process.execPath, args: ['--autostart'] });
  loginItem = need;
}

// ---------- state for the window ----------
let win = null, tray = null, quitting = false, keepAppsOnQuit = false, closingApps = null;
const running = new Map();   // id -> { child, pid, start, stopping, restarts: [] }
const external = new Map();  // id -> start time, for an app running outside the launcher (e.g. started by hand)
const updates = new Map();   // id -> { version, notes, source: 'folder'|'feed', file?, feed? }
const busy = new Map();      // id -> { label, percent|null, detail }
const errors = new (class extends Map { // id -> last error text; each new one is also in the launcher's log
  set(id, text) { if (text !== this.get(id)) log(`${appName(id) || id}: ${text}`); return super.set(id, text); }
})();
const icons = new Map();     // target -> data URL
const restartLog = new Map(); // id -> times of recent crash restarts
// Ultra apps keep running when the launcher updates itself; a.ultraRunning (saved) shows them as Ultra again after the restart.
const inUltra = id => !!running.get(id)?.ultra || (external.has(id) && !!findApp(id)?.ultraRunning);

async function iconFor(target) {
  if (!target) return '';
  if (!icons.has(target)) {
    // a shortcut (.lnk, .url) shows the icon of the program it points to, not Windows' shortcut/file icon
    let src = target;
    if (IS_WIN && /\.lnk$/i.test(target)) try { const l = shell.readShortcutLink(target); src = (l.icon && fs.existsSync(l.icon) ? l.icon : l.target) || target; } catch {}
    if (/\.url$/i.test(target)) try { const m = /^IconFile=(.+)$/mi.exec(fs.readFileSync(target, 'utf8')); if (m && fs.existsSync(m[1].trim())) src = m[1].trim(); } catch {}
    let icon = /\.(exe|dll)$/i.test(src) ? core.exeIcon(src) : '';
    if (!icon && /\.ico$/i.test(src)) try { const b = fs.readFileSync(src); if (b.length < 180000) icon = 'data:image/x-icon;base64,' + b.toString('base64'); } catch {}
    if (!icon) try { icon = (await app.getFileIcon(src, { size: 'large' })).toDataURL(); } catch {}
    icons.set(target, icon);
  }
  return icons.get(target);
}
// The icon is kept in the library (and synced), so it stays when the app is uninstalled or not on this PC yet.
const ICON_RX = /^data:image\/(png|x-icon);base64,[A-Za-z0-9+/=]+$/;
async function iconOf(a, here) {
  const live = here ? await iconFor(a.target) : '';
  if (live && live !== a.iconData && ICON_RX.test(live) && live.length < 250000) { a.iconData = live; setImmediate(save); }
  return live || (ICON_RX.test(a.iconData || '') ? a.iconData : '');
}

// Icons are large (about 100 KB each): the window gets an app's icon only when it changed since the last state it got.
// It keeps the ones it has. 'state' (a new or reloaded window asks) sends them all again.
const sentIcons = new Map(); // id -> icon the window has
async function snapshot(all = true) {
  if (all) sentIcons.clear();
  const apps = [];
  for (const a of db.apps) {
    const { iconData, ...rest } = a; // the window uses icon; iconData is only for the library file and sync
    const here = !!a.target && fs.existsSync(a.target), icon = await iconOf(a, here);
    const iconChanged = sentIcons.get(a.id) !== icon;
    sentIcons.set(a.id, icon);
    apps.push({
      ...rest,
      running: running.has(a.id) || external.has(a.id),
      runningOutside: !running.has(a.id) && external.has(a.id) && !a.pid, // a pid: the launcher started it, before it restarted itself or as administrator
      runningUltra: inUltra(a.id),
      queued: queue.findIndex(q => q.id === a.id) + 1, // place in the queue, 0 = not queued
      queuePaused: !!queue.find(q => q.id === a.id)?.paused,
      active: active === a.id, downloading: dlAbort.has(a.id),
      status: liveStatus(a),
      runningSince: (running.has(a.id) || external.has(a.id)) ? a.sessionStart || running.get(a.id)?.start || external.get(a.id) : 0,
      missing: !!a.target && !here,
      notInstalled: !here,
      installFile: installable.has(a.id),
      checked: checked.get(a.id) || '',
      update: updates.get(a.id) ? { version: updates.get(a.id).version, notes: updates.get(a.id).notes } : null,
      busy: busy.get(a.id) || null,
      error: errors.get(a.id) || '',
      ...((all || iconChanged) && { icon }), // a full state ('state' from a new or reloaded window) always has them all
    });
  }
  return { syncPath: syncOn() ? syncFile() : '', libraryPath: dataFile(), oneDrive: !!oneDriveRoot(), settings: db.settings, apps, platform: process.platform, version: app.getVersion(), launcherUpdate: launcherUpdate && { version: launcherUpdate.version, queued: launcherQueued, running: launcherUpdating }, launcherError: errors.get('launcher') || '', saveError, closing: !!closingApps, setupRuns: busy.has('new'), perf: perfOn(), perfAuto, github: { token: maskToken(githubToken()), error: githubError } };
}
let pushTimer = null;
function push() {
  clearTimeout(pushTimer);
  // nothing is built for a hidden or minimised window: it gets the newest state when it is shown again
  // a page that is still loading asks for the whole state itself ('state'): a push now would be lost with its icons
  pushTimer = setTimeout(async () => { if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && !win.webContents.isLoading()) win.webContents.send('state', await snapshot(false)); refreshTray(); }, 30);
}
// While an app installs or updates, busy.lock exists: the launcher's own setup waits for it instead of closing us mid-update.
const busyLock = () => path.join(app.getPath('userData'), 'busy.lock');
let launcherQueued = false; // "Update launcher" clicked during an app update: runs when they are done
let launcherUpdating = false; // the launcher's setup is starting: no app update may begin now
const LAUNCHER_BUSY = 'Simbah Launcher is updating itself. Start this again when it has restarted (up to a minute).';
const DONE_RX = /is (updated|installed)$/; // the "done" label an update shows for 2.5 s: the app may start again then
const STUCK_SECS = 600; // a setup that runs this long may hang on a hidden question: the Downloads view offers "Stop setup"
// A setup that reports progress (/progress) writes its first line as soon as it runs. None this long after it started:
// it never ran. Antivirus sandboxes do that (Avast's Autosandbox froze SimbahPCOptimizerSetup.exe for hours at 97%).
const HELD_SECS = Number(process.env.LAUNCHER_HELD_SECS) || 60; // the smoke test sets a shorter time
// The setup of this app has run for a long time: after a question, it is ended (with what it started), so the queue
// and the launcher's own update can go on. Stopping a setup in the middle can leave the app half installed: Repair.
async function stopSetup(id) {
  const p = setupProcs.get(id);
  if (!p || !busy.get(id)?.canStop) return;
  const un = /^Uninstalling/.test(busy.get(id).label), name = appName(id) || 'the new app';
  const why = un ? 'If its uninstaller window is open, finish there instead. If nothing shows, an antivirus may be holding it: stop it here, restart the PC and uninstall again.'
    : busy.get(id).held ? 'It has not started: an antivirus may be holding it (for example Avast\'s Autosandbox). Allow the setup in the antivirus, stop it here and install again. If it still does not start, restart the PC.'
    : 'It may be waiting for something it cannot show, or an antivirus such as Avast may hold it in a sandbox: then allow the setup file there and try again. Stopping it in the middle can leave the app half installed; Repair fixes that.';
  if (!(await ask(un ? `Stop uninstalling ${name}?` : `Stop the setup of ${name}?`, why, [un ? 'Stop uninstalling' : 'Stop setup', 'Keep waiting'], 'warning'))) return;
  if (setupProcs.get(id) !== p) return; // it ended while the question was open
  p.stopped = true;
  if (p.child.exitCode === null) killTree(p.child.pid, true); // ended already (an uninstaller that goes on from %TEMP%): only the wait stops
}
function setBusy(id, label, percent = null, detail = '', extra = null) {
  const before = busy.size;
  if (label === null) busy.delete(id); else busy.set(id, { label, percent, detail, ...extra });
  if (!before && busy.size) try { fs.writeFileSync(busyLock(), String(process.pid)); } catch {}
  if (before && !busy.size) {
    rmFile(busyLock());
    if (launcherQueued) { launcherQueued = false; setTimeout(runLauncherUpdate, 1500); }
  }
  if (win && !win.isDestroyed()) win.webContents.send('progress', id, busy.get(id) || null);
  const shown = label === null ? [...busy.values()].at(-1) : { percent }; // another app can still be busy
  if (win && !win.isDestroyed()) win.setProgressBar(!shown ? -1 : shown.percent === null ? 2 : shown.percent / 100); // taskbar progress too
  if (label === null && queue.length) setImmediate(pump); // what waited for this app (see pump)
}

// ---------- start / stop ----------
// What the app wrote while it ran (stdout and stderr), so a crash can say why. One file per app, new on every start.
const logFile = a => path.join(app.getPath('userData'), 'logs', a.id + '.log');
function lastLogLine(a) {
  try {
    const fd = fs.openSync(logFile(a), 'r');
    let text = '';
    try { const size = fs.fstatSync(fd).size, n = Math.min(size, 65536), b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, size - n); text = b.toString('utf8'); } finally { fs.closeSync(fd); } // only the end: the log can be 20 MB
    const line = text.split(/\r?\n/).map(s => s.trim()).filter(s => s && !/^press any key/i.test(s)).pop();
    return line ? ' ' + line.slice(0, 300) : '';
  } catch { return ''; }
}
// An app that prints a lot (days in Ultra mode) filled the disk: past 20 MB its log keeps only the last 1 MB.
const LOG_MAX = 20 * 1048576, LOG_KEEP = 1048576;
function trimLogs() {
  for (const id of new Set([...running.keys(), ...external.keys()])) { // also apps found again after a launcher update: they still write to it
    const a = findApp(id), f = a && logFile(a);
    try {
      const size = f ? fs.statSync(f).size : 0;
      if (size <= LOG_MAX) continue;
      const tail = Buffer.alloc(LOG_KEEP), fd = fs.openSync(f, 'r+');
      let n = 0;
      try { n = fs.readSync(fd, tail, 0, LOG_KEEP, size - LOG_KEEP); fs.ftruncateSync(fd, 0); } finally { fs.closeSync(fd); }
      fs.appendFileSync(f, Buffer.concat([Buffer.from(`[Simbah Launcher: the log passed 20 MB, only the last 1 MB is kept]\n`), tail.subarray(0, n)]));
    } catch { /* busy: next time */ }
  }
}
// The launcher's own Electron variables must not reach the apps (ELECTRON_RUN_AS_NODE etc. break other Electron apps).
const appEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ELECTRON_|CHROME_|NODE_OPTIONS$)/i.test(k)));
// python.exe, node.exe... alone are not an app: they need a script (the app's shortcut has it).
const isInterpreter = f => /^(pythonw?|py|pyw|node|javaw?|cmd|powershell|pwsh|wscript|cscript)\.exe$/i.test(path.basename(String(f || '')));
// python.org's setup does not add Python to PATH unless asked: then its launcher (py.exe) or its own folder is used.
function pythonCmd(noWindow) {
  const name = noWindow ? 'pythonw' : 'python', here = f => { try { return !!fs.lstatSync(f); } catch { return false; } }; // lstat: the Store's python.exe is a link that cannot be opened
  // Windows puts a "python.exe" that only opens the Store in ...\WindowsApps: it counts when the Store's Python is really there
  const real = d => { try { return !/\\WindowsApps\\?$/i.test(d) || fs.readdirSync(d).some(n => /^PythonSoftwareFoundation\.Python/i.test(n)); } catch { return false; } };
  if (String(process.env.PATH || process.env.Path || '').split(path.delimiter).map(d => d.replace(/"/g, '')).some(d => d && here(path.join(d, name + '.exe')) && real(d))) return name;
  const local = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python');
  let own = []; try { own = fs.readdirSync(local).filter(n => /^Python3\d+$/i.test(n)).sort((x, y) => parseInt(y.slice(7), 10) - parseInt(x.slice(7), 10)); } catch {}
  const py = noWindow ? 'pyw.exe' : 'py.exe';
  return [path.join(process.env.SystemRoot || 'C:\\Windows', py), path.join(local, 'Launcher', py), ...own.map(n => path.join(local, n, name + '.exe'))].find(here) || name;
}
// Why an app did not start, in words: Windows only says "spawn python ENOENT".
function startError(e, cmd) {
  const tool = { python: 'Python', python3: 'Python', pythonw: 'Python', java: 'Java', javaw: 'Java' }[path.basename(String(cmd)).replace(/\.exe$/i, '').toLowerCase()];
  if (e.code === 'ENOENT' && tool) return `Could not start: ${tool} is not installed on this PC, or Windows cannot find it. Install it and try again.`;
  return 'Could not start: ' + core.friendlyError(e);
}
const isDir = d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
// The folder an app starts in. One that is gone (a moved or removed "Install folder") would stop the app from starting.
const startDir = (a, c) => [c.cwd, installDir(a), path.isAbsolute(c.cmd) && path.dirname(c.cmd), path.dirname(a.target)].filter(Boolean)
  .map(d => d.replace(/%([^%]+)%/g, (m, n) => process.env[n] || m)).find(isDir); // a shortcut can say %USERPROFILE%\...
// cmd /c drops the quotes of a path with ( ) or of a quoted argument, and splits at & ^: one outer pair with /s keeps
// the line as it is (what Node's own shell option does). verbatim: Node must not quote it again.
const viaCmd = (...words) => ({ cmd: 'cmd.exe', args: ['/d', '/s', '/c', `"${words.join(' ')}"`], verbatim: true });
function commandFor(a) {
  const ext = path.extname(a.target).toLowerCase();
  if (IS_WIN && ext === '.lnk') { // a shortcut: start what it points to, with its arguments and folder, so Stop works
    let l; try { l = shell.readShortcutLink(a.target); } catch { return null; }
    if (!l.target || /\.lnk$/i.test(l.target)) return null;
    const c = commandFor({ ...a, target: l.target, args: [l.args, a.args].filter(Boolean).join(' ') });
    return c && { ...c, cwd: l.cwd || path.dirname(l.target) };
  }
  const args = core.splitArgs(a.args);
  if (ext === '.py' || ext === '.pyw') {
    return { cmd: IS_WIN ? pythonCmd(a.runHidden || ext === '.pyw') : 'python3', args: [a.target, ...args] };
  }
  if (IS_WIN && (ext === '.bat' || ext === '.cmd')) return viaCmd(`"${a.target}"`, ...args.map(winQuote));
  // PowerShell started without a console (detached) ends at once and runs nothing: cmd gives it one
  if (IS_WIN && ext === '.ps1') return viaCmd('powershell.exe -NoProfile -ExecutionPolicy Bypass -File', `"${a.target}"`, ...args.map(winQuote));
  if (IS_WIN && /^(powershell|pwsh)\.exe$/i.test(path.basename(a.target))) return viaCmd(`"${a.target}"`, ...args.map(winQuote)); // a shortcut to a script
  if (IS_WIN && (ext === '.vbs' || ext === '.js')) return { cmd: 'wscript.exe', args: [a.target, ...args] };
  if (ext === '.jar') return { cmd: IS_WIN ? (a.runHidden ? 'javaw' : 'java') : 'java', args: ['-jar', a.target, ...args] };
  if (ext === '.exe' || !IS_WIN) return { cmd: a.target, args };
  return null; // .lnk, .url, documents: opened by Windows, not tracked
}

// The process the launcher started, saved: a script, shortcut or interpreter app has no exe name of its own to find it
// by, so after a launcher restart (its own update) it is found again by this process id. Only in this Windows session
// (BOOT) and only with the same program name, since Windows reuses process ids.
const BOOT = Date.now() - os.uptime() * 1000;
const imageOf = cmd => { const b = path.basename(String(cmd || '')).toLowerCase(); return !b || path.extname(b) ? b : b + '.exe'; };
function ownRun(a, pid, cmd) { a.pid = pid > 0 ? pid : 0; a.pidImage = a.pid ? imageOf(cmd) : ''; a.pidAt = a.pid ? Date.now() : 0; }
const autoTried = new Map(); // id -> the version an automatic install was started for (see runCheck)
// Windows asks before a setup gets administrator rights, or before a running administrator app is closed, and gives up
// after 2 minutes. With nobody at the PC (at night) the app was closed for nothing and the update failed: such an
// automatic update waits until the PC is used. Every check looks again.
let uacOff = null; // read once: Windows gives administrator rights without a question
async function nobodyToAsk(a, u) {
  if (!['idle', 'locked'].includes(powerMonitor.getSystemIdleState(120))) return false;
  let setup = u.file; // not downloaded yet: the setup kept from the last update tells
  if (!setup) try { setup = fs.readdirSync(setupDir(a)).filter(n => /\.exe$/i.test(n)).map(n => path.join(setupDir(a), n))[0]; } catch { /* none kept */ }
  if (!(setup && core.exeNeedsAdmin(setup)) && !(needsAdmin(a) && (running.has(a.id) || external.has(a.id)))) return false;
  uacOff ??= await new Promise(res => cp.execFile('reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System'], { windowsHide: true, timeout: 15000 },
    (_err, out) => res(/(EnableLUA|ConsentPromptBehaviorAdmin)\s+REG_DWORD\s+0x0\s/.test(String(out)))));
  return !uacOff;
}
// The app has an exe of its own, found and stopped by that name. Not python.exe, cmd.exe...: stopping those by name
// would close every Python or console program on the PC (those apps are followed by their process id instead).
// Mark of the Web: a browser saved this file. Any web page can put a file in Downloads, and the names the launcher
// looks for are public, so such a file is never installed without a question (the launcher's own downloads have no mark).
const fromWeb = f => { try { return IS_WIN && /ZoneId=[34]/.test(fs.readFileSync(f + ':Zone.Identifier', 'utf8')); } catch { return false; } };
const ownExe = a => /\.exe$/i.test(a.target) && !isInterpreter(a.target);
const verb = id => { const a = findApp(id); return a && !(a.target && fs.existsSync(a.target)) ? 'Install' : 'Update'; }; // the button the app's page shows
const touched = new Map(); // id -> when the launcher last started or stopped it: an older process list must not undo that

// Ultra Start: the app gets --ultra (and SIMBAH_ULTRA=1) and runs only its work, with low priority. See LAUNCHER_RULES.md.
// session: the sessionStart to go on with (Restart application, a restart after an update), so the session continues.
function launch(id, { ultra = false, session = 0, auto = false } = {}) {
  const a = findApp(id);
  ultra = !!ultra && !!a?.ultraStart;
  if (a && !ultra && inUltra(id)) return openWindow(a); // running in Ultra mode: keep it working, only show its window
  if (!a || running.has(id) || external.has(id) || closingApps) return; // closingApps: Quit is closing every app
  if (!auto && busy.has(id) && !DONE_RX.test(busy.get(id).label)) return; // waiting for UAC, stopping, installing: a second click does nothing
  errors.delete(id);
  if (!a.target || !fs.existsSync(a.target)) { errors.set(id, installable.has(id) ? 'Not installed on this PC. Click Install.' : 'Not installed on this PC. Put its setup on the Desktop, or choose its program file below.'); return push(); }
  if (/\.(exe|msi|bat|cmd|ps1|vbs|lnk)$/i.test(a.target) && (core.looksLikeSetup(a.target, a.uninstallString) || (isInterpreter(a.target) && !a.args))) {
    // never start a setup or uninstaller: find the real program first, then start that
    repairTargets(a).then(ok => { if (ok) launch(id, { ultra, session, auto }); else push(); });
    return;
  }
  let c = commandFor(a);
  if (!c) { openPath(id, a.target); markPlayed(a); return; } // a link or document: Windows opens it, not followed
  if (ultra) c = { ...c, args: [...c.args, '--ultra'] };
  const continued = !!(session || a.sessionStart); // a crash restart keeps sessionStart too
  a.sessionStart = session || a.sessionStart || Date.now();
  for (const f of stopFiles(a)) rmFile(f); // an old stop request must not close the new run
  a.ctlName = folderName(a); // the names it gets now (SIMBAH_STATUS_FILE, SIMBAH_STOP_FILE), still known after a rename
  if (IS_WIN && needsAdmin(a)) return launchElevated(a, c, ultra);
  // A .bat or .ps1 in the background: a detached cmd has no console, so every program it starts opens a window. Not
  // detached, it gets one hidden console for all of them. Such a process ends with the launcher, but not what it starts:
  // the outer cmd only waits (exit code, log), the inner one runs the file and is the one to find after a restart.
  const hidden = a.runHidden || ultra, wrap = IS_WIN && hidden && c.verbatim;
  if (wrap) c = { ...c, ...viaCmd('cmd.exe', ...c.args) };
  let child, out = 'ignore';
  const logTo = logFile(a);
  // emptied, then opened for appending: every write lands at the end, so trimLogs can shorten it while the app runs
  try { fs.mkdirSync(path.dirname(logTo), { recursive: true }); fs.writeFileSync(logTo, ''); out = fs.openSync(logTo, 'a'); } catch { /* no log, still start */ }
  if (a.liveStatus) try { fs.mkdirSync(path.dirname(statusFile(a)), { recursive: true }); } catch {}
  try {
    child = cp.spawn(c.cmd, c.args, { cwd: startDir(a, c), detached: !wrap, windowsVerbatimArguments: !!c.verbatim, windowsHide: hidden /* Ultra: no window, no console */, stdio: ['ignore', out, out], env: { ...appEnv(), ...(appSyncDir(a) && { SIMBAH_SYNC_DIR: appSyncDir(a), SIMBAH_SYNC_SEND: a.sendSettings ? '1' : '0', SIMBAH_SYNC_RECEIVE: a.receiveSettings ? '1' : '0' }), ...(ultra && { SIMBAH_ULTRA: '1' }), SIMBAH_STATUS_FILE: statusFile(a), SIMBAH_STOP_FILE: stopFile(a), SIMBAH_SESSION_START: String(a.sessionStart), SIMBAH_SESSION_CONTINUED: continued ? '1' : '0' } });
  } catch (e) { a.sessionStart = 0; errors.set(id, startError(e, c.cmd)); return push(); }
  finally { if (typeof out === 'number') fs.closeSync(out); } // the child keeps its own copy
  const r = { child, pid: child.pid, start: Date.now(), stopping: false, ultra };
  child.on('error', e => {
    running.delete(id);
    // Apps that ask for administrator rights cannot be spawned directly: let Windows start them (UAC prompt).
    if (IS_WIN && (e.code === 'EACCES' || e.errno === -4092 || /740|elevation/i.test(e.message)) && path.extname(a.target).toLowerCase() === '.exe') {
      a.runAsAdmin = true; save(); launchElevated(a, c, ultra); // Ultra stays Ultra (hidden, no window)
    } else { a.sessionStart = 0; a.pid = 0; a.ultraRunning = false; errors.set(id, startError(e, c.cmd)); }
    push();
  });
  child.on('exit', code => {
    const was = running.get(id), session = a.sessionStart;
    running.delete(id);
    touched.set(id, Date.now());
    a.ultraRunning = false; // set again if it restarts in Ultra
    a.pid = 0; a.sessionStart = 0;
    if (!was) return push();
    log(`${a.name} ended (exit code ${code}${was.stopping ? ', stopped' : ''})`);
    addPlayTime(a, was.start);
    if (!was.stopping) ended(a, code, { ultra: was.ultra, session });
    push();
  });
  child.unref(); // apps keep working when the launcher updates itself (Quit stops them, see before-quit)
  a.ultraRunning = a.lastUltra = ultra;
  running.set(id, r);
  log(`${a.name} started${ultra ? ' (Ultra)' : ''}`);
  ownRun(a, child.pid, c.cmd);
  if (wrap) powershell(`(Get-CimInstance Win32_Process -Filter "ParentProcessId=$env:L_PID AND Name='cmd.exe'").ProcessId`, { L_PID: String(child.pid) })
    .then(({ out }) => { if (running.get(id) === r && parseInt(out, 10)) { ownRun(a, parseInt(out, 10), c.cmd); save(); } });
  if ((perfOn() || ultra) && child.pid) try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {} // what it starts inherits it
  markPlayed(a);
  if (db.settings.minimizeOnLaunch && win && !win.isDestroyed() && !auto) win.hide(); // not for starts nobody clicked (Windows start, crash restart, after an update)
}
// Opens a file or folder with Windows; what goes wrong (moved, no program for it) shows on the app's page.
const openPath = async (id, p) => { const err = fs.existsSync(p) ? await shell.openPath(p) : 'it is not there any more'; if (err) { errors.set(id, `Could not open ${p}: ${err}`); push(); } };
// An app ended by itself. A crash (any exit code but 0): with "Restart if it crashes" it starts again after 3 seconds,
// the same way and in the same session, at most 5 times in 10 minutes. Else the reason is shown.
function ended(a, code, { ultra, session }) {
  const id = a.id, now = Date.now();
  if (code === 0 || code >>> 0 === 0xC000013A || (code === null && !a.autoRestart)) return; // 0xC000013A: the user closed its console window, or pressed Ctrl+C there
  if (!a.autoRestart) {
    const last = lastLogLine(a);
    errors.set(id, `Exited with code ${code}.` + last);
    return crashNotice(a, `${a.name} stopped unexpectedly (exit code ${code}).` + last);
  }
  const times = (restartLog.get(id) || []).filter(t => now - t < 10 * 60e3);
  restartLog.set(id, times);
  if (times.length >= 5) { errors.set(id, 'Crashed 5 times in 10 minutes. Auto restart paused.'); return crashNotice(a, `${a.name} crashed 5 times in 10 minutes. It is not restarted again.`); }
  times.push(now);
  errors.set(id, `Crashed (exit code ${code}). Restarting...`);
  crashNotice(a, `${a.name} crashed (exit code ${code}) and is starting again.`);
  a.sessionStart = session;
  running.set(id, { child: null, pid: 0, start: now, stopping: false, ultra }); // placeholder: it still shows as running, and Stop cancels the restart
  setTimeout(() => { if (running.get(id)?.pid === 0) { running.delete(id); launch(id, { ultra, session, auto: true }); if (!running.has(id) && !busy.has(id)) { a.sessionStart = 0; push(); } } }, 3000);
}
const needsAdmin = a => a.runAsAdmin || (/\.exe$/i.test(a.target) && core.exeNeedsAdmin(a.target));
const winQuote = s => /[\s"]/.test(s) ? '"' + String(s).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"' : String(s);
// Runs a PowerShell script with values passed in environment variables (no quoting or injection problems).
function powershell(script, env, opts = {}) {
  return new Promise(res => cp.execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
    { windowsHide: true, env: { ...process.env, ...env }, ...opts }, (err, out) => res({ code: err ? (err.code ?? 1) : 0, out: String(out || '') })));
}
// Starts an app with administrator rights: Windows shows the UAC prompt. The launcher then follows it by its
// process id and exe name (a non-admin launcher can still see an admin process, but not control it directly).
// A normal start while the app runs in Ultra mode: start it once more without --ultra. The app passes this on to
// the copy that is already running (single instance), which opens its window and keeps working. Not tracked.
function openWindow(a) {
  const c = commandFor(a);
  if (!c) return;
  const fail = e => { errors.set(a.id, 'Could not open the window: ' + e.message); push(); };
  // an administrator app cannot be spawned from here: Windows starts it (UAC prompt), which reaches the running copy
  if (IS_WIN && needsAdmin(a) && !c.args.length) return shell.openPath(a.target).then(err => err && fail(new Error(err)));
  try { const p = cp.spawn(c.cmd, c.args, { cwd: startDir(a, c), detached: true, windowsVerbatimArguments: !!c.verbatim, stdio: 'ignore', env: appEnv() }); p.on('error', fail); p.unref(); } catch (e) { fail(e); }
}
// After a "try{ start }": exit code 1223 when the user said no to the UAC prompt, 9009 when it could not start at all.
const PS_WHY = `catch{ $e=$_.Exception; while($e -and -not ($e -is [ComponentModel.Win32Exception])){ $e=$e.InnerException }; if($e -and $e.NativeErrorCode -eq 1223){ exit 1223 }; exit 9009 }`;
async function launchElevated(a, c, ultra = false) {
  setBusy(a.id, 'Waiting for administrator approval', null, 'Answer the Windows prompt (UAC)');
  const r = await powershell(`$i=New-Object Diagnostics.ProcessStartInfo; $i.FileName=$env:L_CMD; $i.Arguments=[string]$env:L_ARGS; $i.WorkingDirectory=$env:L_CWD; $i.Verb='runas'; $i.UseShellExecute=$true
if($env:L_HIDDEN -eq '1'){$i.WindowStyle='Hidden'}
try{ $p=[Diagnostics.Process]::Start($i); if($p){ $p.Id } }${PS_WHY}`,
  { L_CMD: c.cmd, L_ARGS: c.verbatim ? c.args.join(' ') : c.args.map(winQuote).join(' '), L_CWD: startDir(a, c) || '', L_HIDDEN: a.runHidden || ultra ? '1' : '0' });
  setBusy(a.id, null);
  if (r.code) { a.sessionStart = 0; errors.set(a.id, r.code === 1223 ? 'Not started: administrator approval was declined.' : 'Could not start as administrator. Check its program file, or if an antivirus blocks it.'); return push(); }
  external.set(a.id, Date.now()); // shown as running at once; the process poll keeps it up to date
  touched.set(a.id, Date.now());
  log(`${a.name} started as administrator${ultra ? ' (Ultra)' : ''}`);
  ownRun(a, parseInt(r.out, 10), c.cmd);
  a.ultraRunning = a.lastUltra = ultra;
  markPlayed(a);
}
// Stops an admin app: one UAC prompt, then a short admin script closes it, waits, and forces it if needed.
// exe: a plain exe name (checked by the caller), or '' to stop the process a.pid (a script or shortcut app).
async function stopElevated(a, exe) {
  setBusy(a.id, 'Stopping ' + a.name, null, 'Answer the Windows prompt (UAC) to stop an administrator app');
  const wait = core.stopWait(a), pid = Number(a.pid) | 0;
  const kill = exe ? `/IM "${exe}"` : `/PID ${pid}`, alive = exe ? `Get-Process -Name "${exe.replace(/\.exe$/i, '')}"` : `Get-Process -Id ${pid}`;
  const inner = `taskkill ${kill} /T | Out-Null; for($i=0;$i -lt ${wait * 2};$i++){ if(-not (${alive} -ErrorAction SilentlyContinue)){ exit 0 }; Start-Sleep -Milliseconds 500 }; taskkill ${kill} /T /F | Out-Null`;
  const enc = Buffer.from(inner, 'utf16le').toString('base64');
  await powershell(`try{ Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile','-EncodedCommand',$env:L_ENC }catch{ exit 1223 }`, { L_ENC: enc });
  setBusy(a.id, null);
}
// An app that ends with an error while the launcher is in the tray (Ultra apps have no window either): a Windows
// notification, so it is not missed. With the window open the error shows on the app's page instead.
function crashNotice(a, body) {
  if (!quitting && !(win && !win.isDestroyed() && win.isVisible() && win.isFocused())) notify('Simbah Launcher', body, () => selectApp(a.id));
}
const shownNotes = new Set(); // kept here while they show: a notification that was garbage collected never reports its click
function notify(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body: body.slice(0, 250), icon: ICON }), drop = () => shownNotes.delete(n);
  if (onClick) n.on('click', () => { drop(); onClick(); });
  n.on('close', drop); n.on('failed', drop);
  shownNotes.add(n);
  if (shownNotes.size > 20) shownNotes.delete(shownNotes.values().next().value);
  n.show();
}
function markPlayed(a) { a.lastPlayed = Date.now(); save(); }
function addPlayTime(a, start) { a.playSeconds += Math.max(0, Math.round((Date.now() - start) / 1000)); save(); }

function killTree(pid, force) {
  if (IS_WIN) cp.spawn('taskkill', ['/PID', String(pid), '/T', ...(force ? ['/F'] : [])], { windowsHide: true }).on('error', () => {});
  else { try { process.kill(-pid, force ? 'SIGKILL' : 'SIGTERM'); } catch { try { process.kill(pid, force ? 'SIGKILL' : 'SIGTERM'); } catch {} } }
}
function killImage(exe, force) {
  if (IS_WIN) return new Promise(res => cp.execFile('taskkill', ['/IM', exe, '/T', ...(force ? ['/F'] : [])], { windowsHide: true, timeout: 30000 }, () => res()));
  return Promise.resolve();
}

// Asks the app to close, then forces it after stopSeconds. Resolves when it is gone.
// Live status: the app writes %APPDATA%\Simbah Launcher\status\<App Name>.json (also given as SIMBAH_STATUS_FILE):
// { "state": "ok"|"warning"|"error", "text": "Trading, 3 open positions", "updated": "<UTC ISO time>" }, at least every 30 s.
const statusFile = a => path.join(app.getPath('userData'), 'status', folderName(a) + '.json');
const stopFile = a => path.join(app.getPath('userData'), 'control', folderName(a) + '.stop');
// Every name the app may use for them: the one it got at its start, the shown name, and its fixed name (an app started
// outside the launcher, or as administrator, has no SIMBAH_* variables and uses its fixed name, e.g. "Simbah Trader").
const statusFiles = a => core.appFileNames(a).map(n => path.join(app.getPath('userData'), 'status', n + '.json'));
const stopFiles = a => core.appFileNames(a).map(n => path.join(app.getPath('userData'), 'control', n + '.stop'));
// Graceful stop: the launcher writes the stop file, the app does what its own Disconnect/Stop does, then exits.
// Resolves true when the app ended by itself within its stop time; false: the normal stop follows.
async function askToStop(a, gone) {
  const files = stopFiles(a), body = JSON.stringify({ action: 'stop', requested: new Date().toISOString() });
  let wrote = 0;
  for (const f of files) try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); wrote++; } catch {}
  if (!wrote) return false;
  const prev = busy.get(a.id);
  setBusy(a.id, prev?.label || 'Stopping ' + a.name, null, 'Disconnecting...');
  const secs = core.stopWait(a);
  let ok = false;
  for (let i = 0; i < secs * 2 && !ok; i++) { await new Promise(res => setTimeout(res, 500)); ok = await gone(); }
  for (const f of files) rmFile(f);
  if (prev) setBusy(a.id, prev.label, prev.percent, prev.detail); else setBusy(a.id, null);
  return ok;
}
// The stop file without waiting: every Stop writes it, so an app with no window can close cleanly. Removed afterwards,
// or a copy started later by hand (it uses the same fixed name) would read it and close at once.
function requestStop(a) {
  const body = JSON.stringify({ action: 'stop', requested: new Date().toISOString() });
  for (const f of stopFiles(a)) try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); } catch {}
}
function clearStop(a) { for (const f of stopFiles(a)) rmFile(f); }
const ago = s => s < 3600 ? Math.max(1, Math.round(s / 60)) + ' min' : Math.round(s / 3600) + ' h';
function liveStatus(a) {
  if (!a.liveStatus || !(running.has(a.id) || external.has(a.id))) return null;
  let s = null; // the newest of the files it may write (see statusFiles)
  for (const f of statusFiles(a)) {
    let d; try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    if (d && typeof d === 'object' && (!s || (Date.parse(d.updated) || 0) > (Date.parse(s.updated) || 0))) s = d;
  }
  // a file from an earlier run is not this run's status ("No sign of life for 14 h" right after a start)
  if (!s || (a.sessionStart && (Date.parse(s.updated) || 0) < a.sessionStart - 5000)) {
    const wait = a.sessionStart ? Math.max(0, Math.round((Date.now() - a.sessionStart) / 1000)) : 0;
    return wait > 90 ? { state: 'warning', text: `No status from the app since it started (${ago(wait)}).`, age: wait } : { state: 'warning', text: 'No status from the app yet', age: 0 };
  }
  const age = Math.max(0, Math.round((Date.now() - Date.parse(s.updated)) / 1000)) || 0;
  const state = ['ok', 'warning', 'error'].includes(s.state) ? s.state : 'ok';
  if (age > 90) return { state: 'warning', text: `No sign of life for ${ago(age)}. Last: ${String(s.text || '').slice(0, 200)}`, age };
  return { state, text: String(s.text || 'Running').slice(0, 200), age };
}
// Repair: runs the app's setup again (the newest one on this PC, else its latest GitHub release). Settings and data
// stay: setups install over the app. Apps without a setup get their newest full update package again.
async function repair(id) {
  const a = findApp(id);
  if (!a || busy.has(id)) return;
  if (launcherUpdating) { errors.set(id, LAUNCHER_BUSY); return push(); }
  const files = versionFiles(a).filter(f => f.kind === 'setup' || f.full)
    .sort((x, y) => (x.kind === 'setup' ? 0 : 1) - (y.kind === 'setup' ? 0 : 1) || core.compareVersions(y.version, x.version));
  let src = files.find(f => !a.version || !f.version || core.compareVersions(f.version, a.version) >= 0)?.file || null, ver = src && setupVersion(src, fs.statSync(src));
  if (!src && a.githubRepo) {
    setBusy(id, 'Repairing ' + a.name, null, 'Looking for its setup on GitHub...');
    try { const g = await githubCheck(a, githubToken(), appNames(a).isOurs); if (g) { src = g; ver = g.version; } } catch {}
    setBusy(id, null);
  }
  if (!src) { errors.set(id, 'No setup found to repair it with. Put its setup on the Desktop, or set its "GitHub repo".'); return push(); }
  if (!(await ask(`Repair ${a.name}?`, `It is installed again with its setup${ver ? ' (version ' + ver + ')' : ''}. Your settings and data are kept.` +
    (running.has(id) || external.has(id) ? `\n\n${a.name} is closed first.` : ''), ['Repair', 'Cancel']))) return;
  return queueInstall(id, src, { confirmed: true }); // the update closes it and starts it again afterwards
}
// Installs that were cut off (launcher closed, crash, power loss) run again once from the start; a second cut-off stops.
function resumePending() {
  for (const [id, p] of Object.entries(db.pending || {})) {
    const a = findApp(id);
    if (!a || p.attempts >= 2) { delete db.pending[id]; if (a) errors.set(id, 'The update was interrupted twice. Click Update to try again.'); continue; }
    if (running.has(id) || external.has(id)) { errors.set(id, 'The last update was interrupted. Close the app and click Update to finish it.'); continue; }
    errors.set(id, 'The last update was interrupted. Finishing it now...');
    queueInstall(id, p.file && fs.existsSync(p.file) ? p.file : null, { silent: true, confirmed: true }); // confirmed before it was cut off: no questions at startup
  }
  save(); push();
}
// Restart: stop, then start again the same way (Ultra stays Ultra). Only for apps that say they support it.
async function restart(id) {
  const a = findApp(id);
  if (!a || !a.canRestart || busy.has(id)) return; // a second click, or an update that runs: that one starts it again
  const ultra = inUltra(id), session = a.sessionStart;
  setBusy(id, 'Restarting ' + a.name, null, 'Stopping...');
  await stop(id);
  setBusy(id, null);
  if (running.has(id) || external.has(id)) return; // could not stop: the error is shown
  launch(id, { ultra, session });
}
const stopping = new Map(); // id -> the stop that runs now: a second Stop (double click, tray, Quit) waits for it, never a second UAC prompt
function stop(id) {
  if (!stopping.has(id)) stopping.set(id, stopOnce(id).finally(() => stopping.delete(id)));
  return stopping.get(id);
}
async function stopOnce(id) {
  const a = findApp(id);
  if (!a) return;
  const mine = !busy.has(id);
  if (mine) setBusy(id, 'Stopping ' + a.name, null, 'Closing...');
  try {
    const tree = await appTree([a]); // before it closes: helpers it started can outlive it (orphaned workers)
    await stopNow(a, id);
    if (!running.has(id) && !external.has(id)) await killLeftovers(tree);
  } finally { if (mine && busy.get(id)?.label === 'Stopping ' + a.name) setBusy(id, null); }
}
async function stopNow(a, id) {
  const r = running.get(id);
  if (!r && a.pid) stoppedPids.add(a.pid);
  if (r) {
    r.stopping = true;
    if (!r.pid) { running.delete(id); a.sessionStart = 0; errors.delete(id); return push(); } // waiting for an auto restart: it is called off
    const gone = new Promise(res => r.child.once('exit', res));
    if (a.gracefulStop && await askToStop(a, () => !running.has(id))) return push();
    requestStop(a); // also without gracefulStop: a windowless app (pythonw, Ultra) never gets the close request below
    killTree(r.pid, false);
    const wait = core.stopWait(a) * 1000;
    const t = setTimeout(() => killTree(r.pid, true), wait);
    await Promise.race([gone, new Promise(res => setTimeout(res, wait + 10000))]);
    clearTimeout(t);
    clearStop(a);
  } else if (external.has(id) && a.pid && !ownExe(a)) {
    // a script or shortcut app the launcher started before it restarted (its own update): stopped by its process id
    if (a.gracefulStop && await askToStop(a, async () => !(await pidRunning(a)))) { endExternal(a); return push(); }
    requestStop(a); // also admin apps: the file needs no admin rights
    if (IS_WIN && needsAdmin(a)) await stopElevated(a, '');
    else killTree(a.pid, false);
    const until = Date.now() + 1000 * core.stopWait(a);
    while (Date.now() < until && (await pidRunning(a))) await new Promise(res => setTimeout(res, 1000)); // tasklist costs CPU: once a second
    if (await pidRunning(a)) { killTree(a.pid, true); await new Promise(res => setTimeout(res, 1500)); }
    clearStop(a);
    if (await pidRunning(a)) errors.set(id, needsAdmin(a) ? 'Could not stop it: administrator approval was declined.' : 'Could not stop it. Close it from its own window.');
    else endExternal(a);
  } else if (external.has(id) && ownExe(a)) {
    const exe = path.basename(a.target);
    // only plain exe names go into the admin script; taskkill without admin gets any name as its own argument
    if (IS_WIN && needsAdmin(a) && !/^[\w .()-]+\.exe$/i.test(exe)) { errors.set(id, 'Could not stop it from here (unusual characters in its file name). Close it from its own window.'); return push(); }
    if (a.gracefulStop && await askToStop(a, async () => !(await imageRunning(exe)))) { endExternal(a); return push(); }
    requestStop(a);
    if (IS_WIN && needsAdmin(a)) await stopElevated(a, exe);
    else await killImage(exe, false);
    const until = Date.now() + 1000 * core.stopWait(a);
    while (Date.now() < until && (await imageRunning(exe))) await new Promise(res => setTimeout(res, 1000)); // tasklist costs CPU: once a second
    if (await imageRunning(exe)) await killImage(exe, true);
    clearStop(a);
    if (await imageRunning(exe)) errors.set(id, needsAdmin(a) ? 'Could not stop it: administrator approval was declined.' : 'Could not stop it. Close it from its own window.');
    else endExternal(a);
  }
  push();
}

// Apps started outside the launcher (Windows startup, desktop shortcut) are found by their .exe name.
// -> { names: Set of exe names, pids: Map pid -> exe name }, or null when tasklist failed (not "nothing runs").
function processList() {
  return new Promise(res => {
    if (!IS_WIN) return res({ names: new Set(), pids: new Map() });
    cp.execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 30000 }, (err, out) => {
      if (err) return res(null);
      const names = new Set(), pids = new Map();
      for (const l of String(out).split(/\r?\n/)) {
        const m = /^"([^"]+)","(\d+)"/.exec(l);
        if (m) { const n = m[1].toLowerCase(); names.add(n); pids.set(+m[2], n); }
      }
      res(names.size ? { names, pids } : null);
    });
  });
}
// The run the launcher started is still going (also after the launcher restarted): see ownRun.
const ownAlive = (a, list) => !!a.pid && a.pidAt > BOOT && list.pids.get(a.pid) === a.pidImage;
function pidRunning(a) {
  if (!IS_WIN || !a.pid) return Promise.resolve(false);
  return new Promise(res => cp.execFile('tasklist', ['/FI', `PID eq ${a.pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 15000 },
    (err, out) => res(!err && String(out).toLowerCase().includes(`"${a.pidImage}"`))));
}
// Play time of runs that go on: added every few minutes, so a PC shutdown or a launcher update loses little.
function accruePlayTime() {
  const now = Date.now();
  for (const [id, r] of running) { const a = findApp(id); if (a && r.pid) { a.playSeconds += Math.max(0, Math.round((now - r.start) / 1000)); r.start = now; } }
  for (const [id, t] of external) { const a = findApp(id); if (a) { a.playSeconds += Math.max(0, Math.round((now - t) / 1000)); external.set(id, now); } }
  if (running.size || external.size) save();
}
function endExternal(a) { if (!external.has(a.id)) return; addPlayTime(a, external.get(a.id)); external.delete(a.id); a.sessionStart = 0; a.ultraRunning = false; a.pid = 0; touched.set(a.id, Date.now()); }
// Only this exe (much faster than the whole process list): Stop checks it once a second.
function imageRunning(exe) {
  if (!IS_WIN) return Promise.resolve(false);
  return new Promise(res => cp.execFile('tasklist', ['/FI', `IMAGENAME eq ${exe}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 15000 },
    (err, out) => res(!err && String(out).toLowerCase().includes(`"${exe.toLowerCase()}"`))));
}
let trimAt = 0;
let accrueAt = Date.now();
// "Restart if it crashes" after the launcher itself restarted (an update): it is no longer the parent of the apps that
// went on, so Windows tells it no exit code. One small PowerShell waits for them (only for apps with that switch on, and
// only while one of them runs) and prints "<process id> <exit code>". Admin apps cannot be opened from here: skipped.
const stoppedPids = new Set(); // stopped from here: not a crash
const watchedRuns = new Set(); // "<pid>|<start time>" of the runs a watcher waits for (or could not open)
function watchExits() {
  if (!IS_WIN) return;
  const runs = new Map();
  for (const a of db.apps) if (a.autoRestart && a.pid && external.has(a.id) && !watchedRuns.has(a.pid + '|' + a.pidAt)) { watchedRuns.add(a.pid + '|' + a.pidAt); runs.set(a.pid, { id: a.id, ultra: inUltra(a.id), session: a.sessionStart }); }
  if (!runs.size) return;
  const child = cp.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ps=@(foreach($i in $env:P_IDS.Split('|')){ try{ $p=Get-Process -Id $i -EA Stop; $null=$p.Handle; $p }catch{} })
while($ps.Count){ $ps=@(foreach($p in $ps){ if($p.HasExited){ [Console]::Out.WriteLine("$($p.Id) $($p.ExitCode)") }else{ $p } }); if($ps.Count){ Start-Sleep 2 } }`],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, P_IDS: [...runs.keys()].join('|') } });
  child.on('error', () => {});
  child.stdout.on('data', d => {
    for (const [, pid, code] of String(d).matchAll(/^(\d+) (-?\d+)/gm)) {
      const r = runs.get(+pid), a = r && findApp(r.id);
      if (!a || stoppedPids.has(+pid) || quitting || running.has(r.id) || busy.has(r.id)) continue;
      endExternal(a);
      log(`${a.name} ended (exit code ${code})`);
      ended(a, +code, r);
      push();
    }
  });
}
async function pollExternal() {
  if (Date.now() - trimAt > 60e3) { trimAt = Date.now(); trimLogs(); }
  if (Date.now() - accrueAt > 5 * 60e3) { accrueAt = Date.now(); accruePlayTime(); }
  dropDeleted();
  const t0 = Date.now();
  const list = await processList();
  if (!list) return false; // tasklist failed: keep what is known
  let changed = false;
  for (const a of db.apps) {
    if (running.has(a.id)) { if (external.delete(a.id)) changed = true; continue; }
    if ((touched.get(a.id) || 0) >= t0) continue; // started or stopped while tasklist ran: its list is older than that
    const exe = /\.exe$/i.test(a.target) && !isInterpreter(a.target) ? path.basename(a.target).toLowerCase() : '';
    const own = ownAlive(a, list), on = own || (!!exe && list.names.has(exe));
    if (on && !external.has(a.id)) {
      external.set(a.id, Date.now());
      // a copy started by hand after the run the launcher started ended (or after a PC restart) is a new run
      if (!own && (a.pid || a.sessionStart < BOOT)) { a.sessionStart = 0; a.ultraRunning = false; a.pid = 0; }
      if (!a.sessionStart) a.sessionStart = a.lastPlayed = Date.now(); // saved: the session goes on after a launcher restart
      save(); changed = true;
    }
    if (!on && external.has(a.id)) { endExternal(a); changed = true; }
  }
  const games = db.settings.performanceAuto.split(/[,;\s]+/).map(s => s.trim().toLowerCase()).filter(Boolean).map(s => /\.exe$/.test(s) ? s : s + '.exe');
  const auto = games.some(g => list.names.has(g));
  if (auto !== perfAuto) { perfAuto = auto; changed = true; }
  if (changed) applyPerf(true);
  watchExits();
  if (changed || db.apps.some(a => a.liveStatus && (running.has(a.id) || external.has(a.id)))) push(); // live status stays fresh
  return true;
}

// ---------- performance mode (gaming) ----------
// Running library apps get "below normal" priority and the launcher itself checks less often. Apps keep running,
// and nothing that is installing, updating or syncing (OneDrive) is paused or stopped.
let perfAuto = false, perfApplied = false;
const perfOn = () => db.settings.performanceMode || perfAuto;
function applyPerf(appsChanged = false) {
  const on = perfOn();
  if (on === perfApplied && !(on && appsChanged)) return;
  const was = perfApplied;
  perfApplied = on;
  if (on !== was) try { os.setPriority(process.pid, on ? os.constants.priority.PRIORITY_BELOW_NORMAL : os.constants.priority.PRIORITY_NORMAL); } catch {}
  if (on || was) setAppsPriority(on ? 'BelowNormal' : 'Normal');
  if (on !== was) { refreshTray(); push(); }
}
// Sets the priority of every running library app and the processes it started (helpers, bots, servers).
function setAppsPriority(cls) {
  if (!IS_WIN) return;
  // Ultra apps always run below normal: performance mode off must not raise them
  const roots = appRoots(db.apps.filter(a => (running.has(a.id) || external.has(a.id)) && !(cls === 'Normal' && inUltra(a.id))));
  if (!roots.P_IDS && !roots.P_NAMES) return;
  powershell(PS_TREE + `
foreach($p in $seen.Keys){ try{ (Get-Process -Id $p -EA Stop).PriorityClass=$env:P_CLASS }catch{} }`, { ...roots, P_CLASS: cls }, { timeout: 60000 }); // admin apps: not allowed, skipped
}
// $seen = the given processes (P_IDS, and P_NAMES by exe name) and everything they started, at any depth. A child must
// be younger than its parent: Windows reuses process ids, and a process whose real parent ended long ago (explorer.exe)
// can name a pid that now belongs to a library app. Without this check, Quit could close it.
const PS_TREE = `$ids=@(); foreach($n in $env:P_NAMES.Split('|')){ if($n){ $ids += @(Get-Process -Name $n -EA SilentlyContinue | % Id) } }
foreach($i in $env:P_IDS.Split('|')){ if($i){ $ids += [int]$i } }
$all=@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate)
$born=@{}; foreach($c in $all){ $born[[int]$c.ProcessId]=$c.CreationDate }
$seen=@{}; $q=[System.Collections.Generic.Queue[int]]::new(); foreach($i in $ids){ $q.Enqueue($i) }
while($q.Count){ $p=$q.Dequeue(); if($seen[$p]){continue}; $seen[$p]=1; $b=$born[$p]; if(-not $b){continue}
 foreach($c in $all){ if($c.ParentProcessId -eq $p -and $c.CreationDate -ge $b){ $q.Enqueue([int]$c.ProcessId) } } }`;

// ---------- Quit: close every app ----------
// Closing the launcher by hand (tray Quit, or the X when "Close to the tray" is off) stops every app it shows as
// running, Ultra or not, the same way Stop does (helpers it started, e.g. ~40 python workers, are closed with it: see
// stopOnce). A launcher update (keepAppsOnQuit) leaves everything running.
async function closeAllApps() {
  await Promise.allSettled(db.apps.filter(a => running.has(a.id) || external.has(a.id)).map(a => stop(a.id))); // stop() closes their leftovers too
}
// The processes that make up these running apps: what the launcher started (or, after its own restart, its saved
// process id) and, for exe apps, every process with that exe name.
function appRoots(apps) {
  const pids = [], names = [];
  for (const a of apps) {
    const r = running.get(a.id);
    if (r?.pid) pids.push(r.pid);
    else if (external.has(a.id)) {
      if (a.pid && !ownExe(a)) pids.push(a.pid);
      if (ownExe(a)) names.push(path.basename(a.target, '.exe'));
    }
  }
  return { P_IDS: pids.join('|'), P_NAMES: names.join('|') };
}
// pid=start time of each process in the apps' trees (the start time: a pid Windows gives to a new process later is never killed)
async function appTree(apps) {
  const roots = appRoots(apps);
  if (!IS_WIN || (!roots.P_IDS && !roots.P_NAMES)) return '';
  return (await powershell(PS_TREE + `
@($seen.Keys | % { $p=Get-Process -Id $_ -EA SilentlyContinue; if($p.StartTime){ "$_=" + $p.StartTime.ToFileTimeUtc() } }) -join '|'`, roots, { timeout: 30000 })).out.trim();
}
async function killLeftovers(tree) {
  if (tree) await powershell(`foreach($x in $env:P_TREE.Split('|')){ $i,$t=$x.Split('='); $p=Get-Process -Id ([int]$i) -EA SilentlyContinue
if($p.StartTime -and [math]::Abs($p.StartTime.ToFileTimeUtc() - [long]$t) -lt 10000000){ Stop-Process -Id $p.Id -Force -EA SilentlyContinue } }`, { P_TREE: tree }, { timeout: 60000 });
}

// ---------- Windows: installed programs ----------
const PS_INSTALLED = `[Console]::OutputEncoding=[Text.Encoding]::UTF8
$r=@()
foreach($p in 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'){
 Get-ChildItem $p -ErrorAction SilentlyContinue | ForEach-Object {
  $k=$_; $n=$k.GetValue('DisplayName') # straight from the key: Get-ItemProperty per key cost 1-2 s of CPU
  if($n -and -not $k.GetValue('SystemComponent')){ $r+=[pscustomobject]@{key=$k.Name;name=[string]$n;version=[string]$k.GetValue('DisplayVersion');publisher=[string]$k.GetValue('Publisher');installLocation=[string]$k.GetValue('InstallLocation');displayIcon=[string]$k.GetValue('DisplayIcon');uninstallString=[string]$k.GetValue('UninstallString');quietUninstallString=[string]$k.GetValue('QuietUninstallString')} }
 }
}
ConvertTo-Json -InputObject $r -Compress`;
// Reading the registry through PowerShell takes a second or two of CPU: update checks, the folder watcher and
// repairs share one read for a minute. Installs and uninstalls ask for a fresh one (fresh = true).
let progsCache = { at: 0, run: null };
function installedPrograms(fresh = false) {
  if (!fresh && progsCache.run && Date.now() - progsCache.at < 60e3) return progsCache.run;
  const run = new Promise(res => {
    if (!IS_WIN) return res([]);
    cp.execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_INSTALLED], { windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 120000 }, (err, out) => {
      try { res(err ? [] : [].concat(JSON.parse(out || '[]') || [])); } catch { res([]); }
    });
  });
  progsCache = { at: Date.now(), run };
  return run;
}
function findExe(p) {
  const fromIcon = core.exeFromIcon(p.displayIcon);
  if (fromIcon && fs.existsSync(fromIcon) && !core.looksLikeSetup(fromIcon, p.uninstallString)) return fromIcon;
  const dir = p.installLocation && p.installLocation.replace(/^"(.*)"$/, '$1');
  try {
    const exes = fs.readdirSync(dir).filter(f => /\.exe$/i.test(f) && !/update|crash|helper/i.test(f) && !core.looksLikeSetup(path.join(dir, f), p.uninstallString));
    const key = String(p.name).toLowerCase().replace(/[^a-z0-9]/g, '');
    const best = exes.find(f => key.includes(f.toLowerCase().replace(/\.exe$/, '').replace(/[^a-z0-9]/g, ''))) || exes[0];
    if (best) return path.join(dir, best);
  } catch { /* no install folder */ }
  return appShortcut(p.name);
}
// "<App name>.lnk" in the Start menu or on the desktop, for apps that have no .exe of their own (Python, .bat...).
// The shortcuts in the Start menu and on the desktop, listed once a minute ("Add an installed program" asks for
// hundreds of programs: one folder scan each froze the window). In the same order as before: the first match wins.
let lnkCache = { at: 0, list: [] };
function shortcuts() {
  if (Date.now() - lnkCache.at < 60e3) return lnkCache.list;
  const list = [], roots = [path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), app.getPath('desktop')];
  for (const r of roots) {
    let names = [];
    try { names = fs.readdirSync(r, { withFileTypes: true }); } catch { continue; }
    const dirs = [r, ...names.filter(d => d.isDirectory()).map(d => path.join(r, d.name))]; // one folder level: "Start Menu\Programs\<Company>\"
    for (const d of dirs) {
      let files = [];
      try { files = fs.readdirSync(d); } catch { continue; }
      for (const x of files) if (/\.lnk$/i.test(x)) list.push({ key: norm(x.replace(/\.lnk$/i, '')), file: path.join(d, x) });
    }
  }
  lnkCache = { at: Date.now(), list };
  return list;
}
function appShortcut(name) {
  if (!IS_WIN || !name) return '';
  const want = norm(name);
  for (const s of shortcuts()) {
    if (s.key !== want) continue;
    try { const l = shell.readShortcutLink(s.file); if (l.target && fs.existsSync(l.target) && !core.looksLikeSetup(l.target)) return s.file; } catch {}
  }
  return '';
}
// Whether a registry key (as PS_INSTALLED gives it, "HKEY_CURRENT_USER\Software\...") still exists. Fast: no PowerShell.
function regKeyExists(key) {
  if (!IS_WIN) return Promise.resolve(false);
  return new Promise(res => cp.execFile('reg.exe', ['query', key], { windowsHide: true, timeout: 15000 }, err => res(!err || err.killed))); // timed out: not known to be gone
}
// The installed program a setup file belongs to (by name), or null.
function programForSetup(progs, setupFile) {
  const want = core.setupBaseName(setupFile);
  return want ? progs.find(p => norm(p.name) === want) || progs.find(p => norm(p.name).includes(want) || want.includes(norm(p.name))) || null : null;
}
// Repairs entries that point at a setup or uninstall file (they open the installer instead of the app).
async function repairTargets(only) {
  const bad = db.apps.filter(a => (!only || a === only) && (core.looksLikeSetup(a.target, a.uninstallString) || (isInterpreter(a.target) && !a.args)));
  if (!bad.length || !IS_WIN) return;
  const progs = await installedPrograms();
  for (const a of bad) {
    const p = (a.uninstallKey && progs.find(x => x.key === a.uninstallKey)) || programForSetup(progs, a.target) || programForSetup(progs, a.name) || progs.find(x => norm(x.name) === norm(a.name));
    const exe = p && findExe(p);
    if (!exe) { errors.set(a.id, isInterpreter(a.target) ? `This entry starts ${path.basename(a.target)} without a script. Set "Launch options" to the script, or "Program file" to the app's own file.` : 'This entry starts a setup file, not the app. Set "Program file" to the app\'s .exe.'); continue; }
    if (!a.installerName) a.installerName = path.basename(a.target).replace(/\.(exe|msi|zip)$/i, '');
    Object.assign(a, { target: exe, cwd: '', uninstallKey: p.key, uninstallString: p.uninstallString || '', version: p.version || a.version });
    if (/setup|install/i.test(a.name)) a.name = p.name;
    a.runAsAdmin = a.runAsAdmin || (/\.exe$/i.test(exe) && core.exeNeedsAdmin(exe)); // the user's own choice stays
    icons.delete(a.target);
  }
  save();
  return bad.every(a => !core.looksLikeSetup(a.target, a.uninstallString) && !(isInterpreter(a.target) && !a.args));
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Runs a setup file and waits for it. Windows handles the UAC prompt for installers that need administrator rights.
// If args contain {progressFile}, the setup can write lines like "45 Copying files" there; they drive the progress bar.
// Setups that report no progress (NSIS /S, Inno, MSI...) still get a 0-100% bar: estimated from how long the last install
// of this app took (expectSec), slowing down near the end, and set to 100% when the setup is done.
// onProgress(percent, text, seconds, held): seconds lets the caller offer "Stop setup" for one that seems stuck; held: a
// setup that reports progress has not started working after HELD_SECS (offer it at once).
// The time counts from when the setup process exists: waiting for the UAC prompt is not install time.
// owner: the app id; setupProcs then holds the running setup, so the Downloads view can stop it (see queueAction).
const setupProcs = new Map(); // app id -> { child, stopped } of the setup or uninstaller that runs now
function runInstaller(file, args = '', onProgress = () => {}, expectSec = 0, owner = '') {
  return new Promise((resolve, reject) => {
    let t0 = Date.now(), started = !IS_WIN; // Windows: started once the setup process exists (startAndWait says so)
    if (!expectSec) { let mb = 0; try { mb = fs.statSync(file).size / 1048576; } catch {} expectSec = 30 + mb * 2; }
    let real = false, held = false, lastPct = 0, lastText = '';
    const estimate = setInterval(() => {
      const s = (Date.now() - t0) / 1000;
      if (!started) return onProgress(null, s > 3 ? 'Waiting for your OK (Windows admin question, see the taskbar)...' : 'Starting setup...', s);
      if (real) { if (s > STUCK_SECS) onProgress(lastPct, lastText, s); return; } // a setup that reports its own progress: only the "stuck" flag
      if (progressFile && s > HELD_SECS) { held = true; return onProgress(null, `Not started after ${Math.round(s)} s: an antivirus may be holding it. Click Stop setup.`, s, true); }
      const pct = Math.min(97, Math.round(100 * (1 - Math.exp(-1.6 * s / expectSec)))); // about 80% at the expected time
      onProgress(pct, s > expectSec * 3 && s > 120 ? `Still installing (${Math.round(s / 60)} min, longer than usual)...` : 'Installing...', s);
    }, 500);
    const msi = /\.msi$/i.test(file);
    let progressFile = '';
    if (String(args).includes('{progressFile}')) {
      progressFile = path.join(os.tmpdir(), 'launcher-progress-' + Date.now() + '.txt');
      args = String(args).split('{progressFile}').join('"' + progressFile + '"');
    }
    let child;
    if (IS_WIN) {
      const argLine = msi ? `/i "${file}" ${args}`.trim() : String(args || '').trim();
      child = startAndWait(msi ? 'msiexec.exe' : file, argLine);
      child.stdout.on('data', d => { if (!started && /started/.test(d)) { started = true; t0 = Date.now(); } });
    } else child = cp.spawn(file, core.splitArgs(args), { stdio: 'ignore' });
    let step = ''; // the setup's last progress line: says where a failed setup stopped
    const readStep = () => {
      try {
        const line = fs.readFileSync(progressFile, 'utf8').trim().split(/\r?\n/).pop();
        const m = /^(\d{1,3})(?:\s+(.*))?$/.exec(line || '');
        if (m) { real = true; step = m[2] || step; lastPct = Math.min(100, +m[1]); lastText = m[2] || ''; onProgress(lastPct, lastText, (Date.now() - t0) / 1000); }
      } catch { /* not written yet */ }
    };
    const timer = progressFile && setInterval(readStep, 250);
    const me = owner && { child, stopped: false };
    if (me) setupProcs.set(owner, me);
    const done = () => { clearInterval(estimate); if (timer) { clearInterval(timer); readStep(); } if (progressFile) rmFile(progressFile); if (setupProcs.get(owner) === me) setupProcs.delete(owner); };
    child.on('error', e => { done(); reject(e); });
    child.on('exit', code => {
      done();
      if (me && me.stopped) return reject(new Error(held && !real ? 'You stopped a setup that had not started. Allow it in your antivirus, then install again (restart the PC if it still does not start).' : 'You stopped the setup. If the app does not start now, click Repair.'));
      if (code === 0 || code === 3010 || code === 1641) { onProgress(100, 'Done'); resolve((Date.now() - t0) / 1000); } // 3010/1641 (MSI, Burn): done, Windows wants a restart
      else reject(new Error(code === null ? 'The installer was stopped before it finished.' : code === 1223 ? 'Not installed: administrator approval was declined, or nobody answered the question from Windows (it waits 2 minutes).' : code === 1602 ? 'The installer was cancelled.'
        : code === 9009 ? 'The setup file could not be started (it is missing, blocked or not a program).' : `The installer ended with code ${code}${step ? ' at "' + step.slice(0, 120) + '"' : ''}.`));
    });
  });
}

// Starts a program the way Explorer does (Windows shows a UAC prompt when it needs one) and waits for that program.
// Not for what it starts (Start-Process -Wait did): a setup that opens the app at its end would never finish.
// Exit codes: the program's own, 1223 = the UAC prompt was declined, 9009 = it could not start.
// Prints "started" once the program exists (after the UAC prompt was answered).
// File and arguments go in environment variables: no quoting or script injection problems.
function startAndWait(file, args = '') {
  const script = `$i=New-Object Diagnostics.ProcessStartInfo; $i.FileName=$env:L_FILE; $i.Arguments=[string]$env:L_ARGS; $i.UseShellExecute=$true
try{ $p=[Diagnostics.Process]::Start($i); if(-not $p){ exit 0 }; $null=$p.Handle; [Console]::Out.WriteLine('started'); $p.WaitForExit(); exit $p.ExitCode }${PS_WHY}`;
  return cp.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, env: { ...process.env, L_FILE: file, L_ARGS: args } });
}
// A file the user picked or that an update points at -> { kind: 'package'|'installer', file, cleanup() }
const setupInZip = n => /setup|install/i.test(n) && !/unins/i.test(n); // a zip's setup: not the app itself, not its uninstaller
function classify(file) {
  const ext = path.extname(file).toLowerCase();
  let magic = '';
  try { const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(2); fs.readSync(fd, b, 0, 2, 0); fs.closeSync(fd); magic = b.toString('latin1'); } catch { throw new Error('Cannot read ' + file); }
  if (magic === 'PK') {
    if (core.peekPackage(file)) return { kind: 'package', file, cleanup() {} };
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-setup-'));
    const files = core.extractZip(file, tmp);
    const setups = files.filter(f => /\.(exe|msi)$/i.test(f));
    // never the app itself or its uninstaller: a portable app zip is no setup
    const pick = setups.find(f => setupInZip(path.basename(f))) || setups.find(f => /\.msi$/i.test(f)) || null;
    if (!pick) { rmFile(tmp, { recursive: true }); throw new Error('The zip file has no manifest.json and no installer (.exe or .msi) inside.'); }
    return { kind: 'installer', file: pick, cleanup() { rmFile(tmp, { recursive: true }); } };
  }
  if (['.exe', '.msi'].includes(ext)) return { kind: 'installer', file, cleanup() {} };
  throw new Error('Unknown update file. Use an update package (.dtupdate / .zip with manifest.json) or an installer (.exe, .msi).');
}

// Dialogs belong to the window when it is open; otherwise (in the tray, or the window was freed) they stand alone.
const parentWin = () => (win && !win.isDestroyed() && win.isVisible() ? win : undefined);
const message = opts => (parentWin() ? dialog.showMessageBox(parentWin(), opts) : dialog.showMessageBox(opts));
async function ask(message_, detail, buttons = ['Continue', 'Cancel'], type = 'question') {
  const r = await message({ type, message: message_, detail, buttons, defaultId: 0, cancelId: buttons.length - 1, noLink: true });
  return r.response === 0;
}

// ---------- installing updates ----------
// confirmed: the user has said yes already (Repair): no more questions, but unlike silent it may run the same version.
// closeOk: the user has agreed already that the app closes for it (Update all asks once for all of them).
async function installUpdate(id, file, { silent = false, confirmed = false, closeOk = false } = {}) {
  const a = findApp(id);
  if (!a || busy.has(id)) return;
  const isOn = () => running.has(id) || external.has(id);
  const mayClose = async () => closeOk || silent || confirmed || (closeOk = await ask(`${a.name} is running.`, 'It closes for the update and starts again by itself when it is done.', ['Close and update', 'Cancel']));
  let stopped = null; // { ultra, session } once the update has closed the app: it starts again also when the update fails
  if (launcherUpdating) { if (!silent) { errors.set(id, LAUNCHER_BUSY); push(); } return; }
  errors.delete(id);
  let picked = file;
  let cls = null;
  let downloaded = '';
  let known = updates.get(id);
  try {
    if (!picked && known?.source === 'folder') picked = known.file;
    if (picked && typeof picked === 'object') { known = picked; picked = null; } // Install from a GitHub release
    if (!picked && (known?.source === 'feed' || known?.source === 'github')) { // asked before the download, not after minutes of it
      if (isOn() && !(await mayClose())) return;
      picked = downloaded = await download(id, known.feed);
    }
    if (quitting) return; // Quit while it downloaded: the setup runs next time
    if (!picked && installable.has(id)) picked = installable.get(id);
    if (!picked) return;
    if (typeof picked === 'string' && picked !== downloaded && !confirmed && fromWeb(picked)) { // confirmed: Repair or a resumed install the user said yes to
      if (silent) { errors.set(id, `Not installed by itself: a browser downloaded ${path.basename(picked)}. Click ${verb(id)} to install it.`); return; }
      if (!(await ask(`Install ${path.basename(picked)}?`, `A browser downloaded this file (${picked}). Install it only if you downloaded it yourself.`, ['Install', 'Cancel'], 'warning'))) return;
    }
    // Until this install ends (done, failed or cancelled) it is "pending": if the launcher or the PC stops in the
    // middle, the next start runs it again from the beginning (setups and packages are safe to run twice).
    db.pending = { ...db.pending, [id]: { file: typeof picked === 'string' ? picked : '', attempts: (db.pending?.[id]?.attempts || 0) + 1 } };
    save();
    cls = classify(picked);
    const wasRunning = isOn(), wasUltra = inUltra(id), session = a.sessionStart; // it starts again the same way after the update

    if (cls.kind === 'package') {
      let fresh = false;
      const title = 'Updating ' + a.name;
      setBusy(id, title, 0, 'Checking files...');
      const pkg = await core.readPackage(cls.file, (i, n, name) => setBusy(id, title, Math.round(i / n * 15), 'Checking files... ' + name));
      if (a.packageName && !core.withAliases([norm(a.packageName), norm(a.name)]).has(norm(pkg.app))) throw new Error(`This update is for "${pkg.app}", not "${a.packageName}".`);
      if (!a.target || !fs.existsSync(a.target)) { // not on this PC: a full package installs the app into its own folder
        const exe = a.exeName && pkg.files.find(f => path.basename(f.name).toLowerCase() === a.exeName.toLowerCase());
        if (!exe) throw new Error(`${a.name} is not installed on this PC, and this update file does not hold the whole app. Put its setup or the app folder on this PC.`);
        const dir = path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'Programs', a.name.replace(/[<>:"/\\|?*]/g, ''));
        a.cwd = dir; a.target = path.join(dir, exe.name); a.version = '';
        fresh = true; // nothing to ask
      }
      if (!silent && !confirmed && !fresh) {
        if (!a.packageName && !(await ask(`Install "${pkg.app}" ${pkg.version} into ${a.name}?`, `The files go into ${installDir(a)}.\nFuture updates for ${a.name} must also be "${pkg.app}" packages.`))) return;
        const cmp = core.compareVersions(pkg.version, a.version);
        if (a.version && cmp === 0 && !(await ask(`${a.name} ${pkg.version} is already installed.`, 'Install it again (repair)?'))) return;
        if (a.version && cmp < 0 && !(await ask(`This is an older version (${pkg.version}). You have ${a.version}.`, 'Go back to the older version?'))) return;
        const targetRel = path.relative(installDir(a), a.target).replace(/\\/g, '/');
        if (!pkg.files.some(f => f.name.toLowerCase() === targetRel.toLowerCase()) && !(await ask('This update does not contain ' + targetRel + '.', 'It may be meant for another install type. Install it anyway?', ['Install anyway', 'Cancel'], 'warning'))) return;
        if (wasRunning && !(await mayClose())) return;
      } // automatic: a running app closes safely and starts again the same way (Ultra stays Ultra, the session goes on)
      if (wasRunning) { setBusy(id, title, 18, `Closing ${a.name}...`); await stop(id); stopped = { ultra: wasUltra, session }; }
      if (running.has(id) || external.has(id)) throw new Error(a.name + ' is still running. Close it and try again.');
      const backup = path.join(app.getPath('userData'), 'backups', id);
      await core.applyFiles(installDir(a), pkg.files, backup, (i, n, name) => setBusy(id, title, 20 + Math.round(i / n * 75), 'Copying files... ' + name));
      setBusy(id, title, 98, 'Registering app...');
      a.packageName = a.packageName || pkg.app;
      a.versionFile = pkg.versionFile || a.versionFile;
      a.version = pkg.version;
      a.installedAt = Date.now();
      updates.delete(id);
      save();
      installable.delete(id);
      icons.delete(a.target);
      if (!a.exeName || pkg.files.some(f => path.basename(f.name).toLowerCase() === a.exeName.toLowerCase())) await keepSetup(a, picked, 'package', picked === downloaded); // only a full package can install the app again
      setBusy(id, `${a.name} ${pkg.version} is ${fresh ? 'installed' : 'updated'}`, 100, 'Done');
      setTimeout(() => { if (DONE_RX.test(busy.get(id)?.label || '')) setBusy(id, null); }, 2500);
      if (wasRunning) setTimeout(() => launch(id, { ultra: wasUltra, session, auto: true }), 1000);
    } else {
      const sv = core.exeVersion(cls.file);
      if (silent && !confirmed && sv && a.version && core.compareVersions(sv, a.version) <= 0) return; // automatic: never an older or the same version
      if (!silent && !confirmed && sv && a.version && core.compareVersions(sv, a.version) < 0 && !(await ask(`This setup file is an older version (${sv}). You have ${a.version}.`, 'Run it anyway?'))) return;
      if (wasRunning && !(await mayClose())) return;
      if (wasRunning) { setBusy(id, 'Updating ' + a.name, null, `Closing ${a.name}...`); await stop(id); stopped = { ultra: wasUltra, session }; }
      if (running.has(id) || external.has(id)) throw new Error(a.name + ' is still running. Close it and try again.'); // a setup over a running app fails on locked files
      const label = 'Updating ' + a.name;
      const iargs = (picked === downloaded && known?.feed?.args) || a.installerArgs || core.silentArgs(cls.file); // always inside the launcher, never the setup's own window
      setBusy(id, label, null, 'Installing' + (sv ? ' ' + sv : '') + '...');
      const fresh = !a.target || !fs.existsSync(a.target); // first install on this PC (checked before the setup creates it)
      a.installSeconds = Math.round(await runInstaller(cls.file, iargs, (pct, text, secs, held) => setBusy(id, label, pct, text, held || secs > STUCK_SECS ? { canStop: true, held } : null), a.installSeconds, id));
      const progs = await installedPrograms(true);
      const newVer = (picked === downloaded && known?.version) || sv; // of the file that ran, not of the update that was offered
      const p = progs.find(x => (a.uninstallKey && x.key === a.uninstallKey) || x.name === a.name || (a.registryName && x.name === a.registryName)) || programForSetup(progs, cls.file);
      if (p) {
        a.version = p.version || newVer || a.version; a.uninstallKey = p.key; a.uninstallString = p.uninstallString; a.registryName = p.name;
        if (!a.target || !fs.existsSync(a.target)) { a.target = findExe(p) || a.target; a.runAsAdmin = a.runAsAdmin || (!!a.target && core.exeNeedsAdmin(a.target)); }
      }
      else if (newVer) a.version = newVer;
      a.installedAt = Date.now();
      installable.delete(id);
      updates.delete(id);
      // the setup worked, but nothing tells where the program is (no registry entry with its name): say so, never a
      // silent "Not installed" without an Install button
      if (!a.target || !fs.existsSync(a.target)) { errors.set(id, `${a.name} was installed, but the launcher could not find its program. Click "Choose program file..." and pick the app's .exe.`); setImmediate(() => checkUpdates(id, { feeds: false })); }
      icons.delete(a.target); // the new version can have a new icon
      await keepSetup(a, picked, '', picked === downloaded);
      save();
      setBusy(id, `${a.name} ${a.version} is ${fresh ? 'installed' : 'updated'}`, 100, 'Done');
      setTimeout(() => { if (DONE_RX.test(busy.get(id)?.label || '')) setBusy(id, null); }, 2500);
      if (wasRunning) setTimeout(() => launch(id, { ultra: wasUltra, session, auto: true }), 1000);
    }
  } catch (e) {
    setBusy(id, null);
    if (silent && !cls && stopReq?.id !== id) autoTried.delete(id); // the download failed: the next check tries again
    if (stopReq?.id !== id) errors.set(id, core.friendlyError(e) + (core.isNetworkError(e) ? ` Click ${verb(id)} to try again: a download goes on where it stopped.` : '')); // paused or restarted: not an error
    // the old version is still there: the app the update closed runs again (a bot must not stay off after a failed night update)
    if (stopped && !quitting) setTimeout(() => { if (!running.has(id) && !external.has(id)) launch(id, { ...stopped, auto: true }); }, 1000);
  } finally {
    if (busy.get(id) && !DONE_RX.test(busy.get(id).label)) setBusy(id, null);
    if (db.pending?.[id]) { delete db.pending[id]; save(); }
    if (cls) cls.cleanup();
    if (downloaded) rmFile(downloaded); // no leftover copy of the download (a setup an antivirus froze keeps it locked)
    push();
  }
}

// ---------- GitHub releases (private repos, read-only token) ----------
// The token is encrypted with Windows DPAPI for this user (Electron safeStorage) and never written in plain text.
const tokenFile = () => path.join(app.getPath('userData'), 'github-token.bin');
let tokenNow = ''; // decrypted once: every state for the window asks for it
function githubToken() {
  try { return tokenNow ||= safeStorage.decryptString(fs.readFileSync(tokenFile())); } catch { return ''; }
}
const maskToken = t => t ? t.slice(0, 11) + '••••' + t.slice(-4) : '';
const GH_API = process.env.LAUNCHER_GITHUB_API || 'https://api.github.com'; // tests point this at a local server
// Every request gives up after 30 s: update checks wait for each other, so one hung connection blocked them all.
const fetchT = (url, opts = {}, ms = 30000) => net.fetch(url, { ...opts, signal: opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms) });
if (process.platform === 'linux' && process.env.LAUNCHER_GITHUB_API) app.whenReady().then(() => safeStorage.setUsePlainTextEncryption?.(true)); // test runs only: Linux CI has no keyring
const ghHeaders = (token, accept = 'application/vnd.github+json') => ({ ...(token && { Authorization: 'Bearer ' + token }), Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'SimbahLauncher' });
let githubError = '';
// The newest release of a repo -> { version, notes, asset } or null. Throws a readable Error.
// Answers GitHub already gave, by URL: asked again with If-None-Match, an unchanged release costs no download and no
// request from GitHub's hourly limit (304).
const ghCache = new Map(); // url -> { etag, tokenKey, json }
async function githubLatest(repo, token) {
  const url = `${GH_API}/repos/${repo}/releases/latest`, tokenKey = token ? token.slice(-6) : '', c = ghCache.get(url);
  const res = await fetchT(url, { headers: { ...ghHeaders(token), ...(c && c.tokenKey === tokenKey && { 'If-None-Match': c.etag }) }, cache: 'no-store' });
  if (res.status === 304 && c) return c.json;
  if (res.status === 401) throw Object.assign(new Error('The GitHub token is invalid or expired. Until you replace it, apps from private repos get no updates.'), { token: true });
  if (res.status === 404) throw new Error(token ? `GitHub: no release in ${repo}, or the token has no access to it.` : `GitHub: no access to ${repo}. This PC has no GitHub token: the token is kept encrypted on each PC and is not synced, so add it in Settings > GitHub on this PC too.`);
  if (res.status === 429 || (res.status === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.get('retry-after')))) throw new Error('GitHub: too many requests. Trying again later.');
  if (res.status === 403) throw Object.assign(new Error(`GitHub refused access to ${repo}. Check the token in Settings > GitHub: it needs this repo and Contents: Read-only.`), { token: !!token });
  if (!res.ok) throw new Error('GitHub: HTTP ' + res.status);
  const json = await res.json(), etag = res.headers.get('etag');
  if (etag) ghCache.set(url, { etag, tokenKey, json }); else ghCache.delete(url);
  return json;
}
async function githubCheck(a, token, isOurs) {
  const rel = await githubLatest(a.githubRepo, token);
  const version = String(rel.tag_name || '').replace(/^v/i, '');
  const assets = (rel.assets || []).filter(x => /\.(exe|msi|zip)$/i.test(x.name));
  // the setup, never the app's portable zip next to it (KebnekaiseTrader.zip + KebnekaiseTraderSetup.exe)
  const rank = x => (/setup|install/i.test(x.name) ? 0 : 2) + (/\.zip$/i.test(x.name) ? 1 : 0);
  const mine = assets.filter(x => isOurs(x.name)).sort((x, y) => rank(x) - rank(y));
  const asset = mine[0] || (assets.length === 1 ? assets[0] : assets.find(x => /setup|install/i.test(x.name)) || null);
  if (!core.VERSION_RX.test(version) || !asset) return null;
  const sha = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest || '');
  return { version, notes: rel.body || '', source: 'github',
    feed: { url: asset.url, name: asset.name, version, size: asset.size, sha256: sha ? sha[1].toLowerCase() : '', headers: ghHeaders(token, 'application/octet-stream') } };
}
// Where a URL redirects to (without following it), or null when it answers directly.
function redirectTarget(url, headers) {
  return new Promise((resolve, reject) => {
    let done = false;
    const r = net.request({ url, redirect: 'manual', headers });
    const t = setTimeout(() => { if (!done) { done = true; r.abort(); reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })); } }, 30000);
    r.on('redirect', (_code, _method, location) => { done = true; clearTimeout(t); resolve(new URL(location, url).href); r.abort(); });
    r.on('response', res => { if (done) return; done = true; clearTimeout(t); res.on('data', () => {}); res.on('error', () => {}); resolve(null); r.abort(); });
    r.on('error', e => { if (!done) { done = true; clearTimeout(t); reject(e); } });
    r.end();
  });
}
// ---------- download queue: one install or update at a time, the rest wait in order ----------
const queue = [];          // [{ id, file, opts, paused }] waiting, in order
let active = null;         // id of the install that runs now
const dlAbort = new Map(); // id -> AbortController of a running download
let stopReq = null;        // { id, restart } pause or restart asked for the running download
function queueInstall(id, file = null, opts = {}) {
  if (!findApp(id) || active === id) return;
  const q = queue.find(x => x.id === id);
  if (q) { if (file) { q.file = file; q.opts = opts; } q.paused = false; } // already waiting: clicking again resumes it
  else queue.push({ id, file, opts, paused: false });
  push(); pump();
}
async function pump() {
  if (active || launcherUpdating || quitting || busy.has('new')) return; // Quit: what waits in the queue starts next time. 'new': one setup at a time
  const next = queue.find(q => !q.paused && !busy.has(q.id)); // an app that is stopping or starting now waits (setBusy comes back here)
  if (!next) return;
  queue.splice(queue.indexOf(next), 1);
  active = next.id;
  push();
  try { await installUpdate(next.id, next.file, next.opts); }
  finally {
    const req = stopReq?.id === next.id ? stopReq : null; stopReq = null;
    if (req) { errors.delete(next.id); queue.unshift({ ...next, paused: !req.restart }); } // pause keeps its place at the top
    active = null; push(); setImmediate(pump);
    // the launcher's update waited for this one: an install that ended without ever being busy (Cancel in a question) sends no busy change
    if (launcherQueued && !busy.size && !queue.some(q => !q.paused)) { launcherQueued = false; setTimeout(runLauncherUpdate, 1500); }
  }
}
// Downloads view buttons. Pause and Restart work while a download runs (it goes on from where it was, or from 0);
// a setup that is already installing cannot be paused safely, so it finishes first.
function queueAction(id, action) {
  const i = queue.findIndex(q => q.id === id);
  if (action === 'pause' || action === 'restart') {
    if (active === id && dlAbort.has(id)) {
      stopReq = { id, restart: action === 'restart' };
      if (action === 'restart') { const k = updates.get(id)?.feed || installable.get(id)?.feed; if (k) rmFile(dlPath(k) + '.part.json'); } // Install from GitHub too
      dlAbort.get(id).abort();
    } else if (i >= 0) queue[i].paused = action === 'pause';
  }
  else if (action === 'stop-setup') return stopSetup(id); // also an uninstaller, which is not in the queue
  else if (action === 'resume' && i >= 0) queue[i].paused = false;
  else if (action === 'remove' && i >= 0) {
    queue.splice(i, 1);
    const k = updates.get(id)?.feed || installable.get(id)?.feed; // its half download goes too
    if (k) for (const f of [dlPath(k) + '.part', dlPath(k) + '.part.json']) rmFile(f);
  }
  else if ((action === 'up' || action === 'down' || action === 'top') && i >= 0) {
    const [q] = queue.splice(i, 1);
    queue.splice(action === 'top' ? 0 : Math.max(0, Math.min(queue.length, i + (action === 'up' ? -1 : 1))), 0, q);
  }
  push(); pump();
}
// Where a feed's file is downloaded to (and its .part while it downloads). Pause/Restart use the same name.
const dlDir = () => path.join(app.getPath('userData'), 'downloads');
function dlPath(feed) {
  let name = feed.name || '';
  if (!name) try { name = decodeURIComponent(path.basename(new URL(feed.url).pathname)); } catch {} // "My%20App%20Setup.exe"
  if (!core.safeRel(name) || /[\\/]/.test(name)) name = 'update.bin';
  if (feed.type === 'installer' && !/\.(exe|msi|zip)$/i.test(name)) name += '.exe'; // ".../download?id=7": Windows only starts it as an .exe
  return path.join(dlDir(), name);
}
const STALL_SECS = Number(process.env.LAUNCHER_STALL_SECS) || 60; // the smoke test sets a shorter time
// Downloads a feed's file with a progress bar, then checks its sha256. Returns the downloaded path.
async function download(id, feed) {
  fs.mkdirSync(dlDir(), { recursive: true });
  const dest = dlPath(feed), title = 'Downloading ' + appName(id) + ' ' + feed.version;
  setBusy(id, title, 0);
  if (feed.sha256 && fs.existsSync(dest) && (await core.sha256File(dest)) === feed.sha256) return dest; // here already: the launcher's own setup waits for a click, also over a restart
  // An interrupted download goes on where it stopped: only for the same file (url + version), checked by sha256 at the end.
  const meta = dest + '.part.json', key = JSON.stringify({ url: feed.url, version: feed.version, size: feed.size || 0 });
  let have = 0;
  try { if (fs.readFileSync(meta, 'utf8') === key) have = fs.statSync(dest + '.part').size; } catch {}
  if (!have) { fs.rmSync(dest + '.part', { force: true }); fs.writeFileSync(meta, key); }
  const range = have ? { Range: `bytes=${have}-` } : {};
  // GitHub: the asset URL redirects to the file on another host, which must never get the token
  const ctl = new AbortController(); dlAbort.set(id, ctl); // set before the redirect lookup, so Pause works from the first moment
  // No data for a minute, STALL_SECS (Wi-Fi gone, the PC slept, a stuck server): give up, so the queue goes on. Update resumes it.
  let stalled = false, idle = null, writeErr = null, out = null, total = 0;
  const alive = () => { clearTimeout(idle); idle = setTimeout(() => { stalled = true; ctl.abort(); }, STALL_SECS * 1000); };
  try {
    alive();
    const moved = feed.headers ? await redirectTarget(feed.url, feed.headers) : null;
    ctl.signal.throwIfAborted(); // paused or restarted while GitHub was asked where the file is
    const res = await net.fetch(moved || feed.url, { cache: 'no-store', signal: ctl.signal, headers: { ...(!moved && feed.headers), ...range } });
    if (res.status === 416 && have) { // the part is already whole (cut off before it was checked): start again from 0
      fs.rmSync(dest + '.part', { force: true }); fs.rmSync(meta, { force: true });
      return download(id, feed);
    }
    if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
    if (res.status !== 206) have = 0; // the server sends the whole file: start again
    total = (Number(res.headers.get('content-length')) || 0) + have || feed.size || 0;
    out = fs.createWriteStream(dest + '.part', { flags: have ? 'a' : 'w' });
    out.on('error', e => { writeErr = e; ctl.abort(); }); // disk full or the folder went away: never an uncaught error
    const reader = res.body.getReader();
    let got = have, last = 0, t0 = Date.now();
    for (;;) {
      alive();
      const { done, value } = await reader.read();
      if (done) break;
      if (!out.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength))) {
        await new Promise(r => { const go = () => { out.off('drain', go); out.off('error', go); r(); }; out.on('drain', go); out.on('error', go); });
      }
      if (writeErr) throw writeErr;
      got += value.length;
      if (Date.now() - last > 120) {
        last = Date.now();
        const secs = Math.max(0.001, (Date.now() - t0) / 1000), bps = (got - have) / secs;
        const left = total && bps > 0 && secs > 2 ? (total - got) / bps : 0;
        setBusy(id, title, total ? Math.min(99, Math.round(got / total * 100)) : null,
          `${(got / 1048576).toFixed(1)}${total ? ' / ' + (total / 1048576).toFixed(1) : ''} MB  -  ${(bps / 1048576).toFixed(1)} MB/s${left ? '  -  ' + timeLeft(left) : ''}`);
      }
    }
  } catch (e) {
    if (writeErr) throw writeErr;
    if (stalled) throw new Error(`The download stopped: nothing came for a minute. Click ${verb(id)} to go on where it stopped.`);
    throw e;
  } finally {
    clearTimeout(idle);
    if (out) { if (!out.destroyed) out.end(); await new Promise(r => out.closed ? r() : out.once('close', r)); }
    if (dlAbort.get(id) === ctl) dlAbort.delete(id);
  }
  setBusy(id, title, 100, 'Checking download...');
  if ((feed.sha256 || !feed.headers) && (await core.sha256File(dest + '.part')) !== feed.sha256) { rmFile(dest + '.part'); rmFile(meta); throw new Error('The downloaded file does not match its sha256. It was deleted.'); }
  if (!feed.sha256 && total && fs.statSync(dest + '.part').size !== total) { rmFile(dest + '.part'); rmFile(meta); throw new Error('The download was incomplete. It was deleted; try again.'); }
  await core.retry(() => fs.renameSync(dest + '.part', dest)); // an antivirus scans a new file: locked for a moment
  rmFile(meta);
  if (!IS_WIN) fs.chmodSync(dest, 0o755);
  return dest;
}
const timeLeft = s => s < 60 ? 'less than a minute left' : s < 3600 ? `about ${Math.round(s / 60)} min left` : `about ${(s / 3600).toFixed(1)} h left`;

// ---------- finding updates ----------
const peekCache = new Map(); // path -> { mtime, info } of update packages
const setupVerCache = new Map(); // path -> { mtime, info: version } of setup files
// The last setup of every app is kept here, so Install works again after an uninstall. Only on this PC:
// the other PC gets its setups from the app's GitHub releases, not through OneDrive.
const setupsRoot = () => path.join(app.getPath('userData'), 'setups');
// One folder per app, named after the app ("setups\Simbah Trader"), so you can see which is which.
const folderName = a => (a.name || a.id).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim() || a.id;
const setupDir = a => path.join(setupsRoot(), folderName(a));
// Older versions named the folders by app id; an app can also be renamed. Moves the folder along (only if the new one is free).
function moveSetupDirs() {
  for (const a of db.apps) {
    const want = setupDir(a);
    let left = false; // an old folder that could not be moved: its name stays saved, so the next start tries again
    for (const old of [a.setupFolder, a.id].filter(n => n && n.toLowerCase() !== folderName(a).toLowerCase()).map(n => path.join(setupsRoot(), n))) {
      try {
        if (!fs.existsSync(old)) continue;
        if (!fs.existsSync(want)) fs.renameSync(old, want);
        else { // both exist: move what the old one holds (the newer kept setup wins), then remove it
          for (const e of fs.readdirSync(old, { withFileTypes: true })) {
            const from = path.join(old, e.name), to = path.join(want, e.name);
            if (!fs.existsSync(to)) fs.renameSync(from, to);
          }
          fs.rmSync(old, { recursive: true, force: true });
        }
      } catch { left = true; /* OneDrive busy, or a file is open: next time */ }
    }
    if (!left) a.setupFolder = folderName(a);
  }
}
// move: the file is the launcher's own download, deleted afterwards anyway: moved, not copied (100+ MB written once)
const keeping = new Set(); // folders that get a file now
async function keepSetup(a, file, kind = '', move = false) { // kind 'package': update packages are kept next to the setup, in their own folder
  if (!file) return;
  const dir = kind ? path.join(setupDir(a), kind) : setupDir(a), dest = path.join(dir, path.basename(file)), part = dest + '.part';
  if (keeping.has(dir) || path.resolve(file) === path.resolve(dest)) return;
  try { const d = fs.statSync(dest), f = fs.statSync(file); if (d.size === f.size && Math.abs(d.mtimeMs - f.mtimeMs) < 2000) return; } catch { /* not kept yet */ } // copyFile keeps the time
  try { if (fs.readdirSync(path.dirname(file)).some(n => /\.dll$/i.test(n))) return; } catch {} // needs the files next to it (a build folder): use it where it is
  keeping.add(dir);
  try {
    fs.mkdirSync(dir, { recursive: true });
    let moved = false;
    if (move) try { fs.renameSync(file, part); moved = true; } catch { /* another drive: copied below */ }
    if (!moved) { await fs.promises.copyFile(file, part); const st = fs.statSync(file); fs.utimesSync(part, st.atime, st.mtime); } // same time as the original: see the check above
    // the new one is there: only now the old ones go (one that is in use stays for now). Only the newest is kept.
    for (const f of fs.readdirSync(dir)) { const x = path.join(dir, f); try { if (x !== part && fs.statSync(x).isFile()) fs.rmSync(x, { force: true }); } catch {} }
    await core.retry(() => fs.renameSync(part, dest));
  } catch { rmFile(part); /* disk full or the folder is busy: Install then needs the setup on the Desktop */ }
  finally { keeping.delete(dir); }
}
function updateFolders(a) {
  // Downloads and the Desktop (build scripts copy new setups there; follows OneDrive's Desktop too), plus chosen folders
  const dirs = [app.getPath('downloads'), ...desktops(), db.settings.updateFolder, a.updateFolder, a.target && installDir(a), setupDir(a), path.join(setupDir(a), 'package'), ...buildFolders()];
  return [...new Set(dirs.filter(Boolean).map(d => path.resolve(d)))];
}
// A new update pops up at once: a Windows notification, and the app's Update button.
const notified = new Map(); // id -> version already announced
const notifyUpdate = (a, u) => notify('Update available', `${a.name} ${u.version} is ready to install.`, () => selectApp(a.id));
// Watches the update folders, so a setup that a build script just wrote shows up within seconds.
const watchers = new Map(); // folder -> fs.FSWatcher
let watchTimer = null;
function watchFolders() {
  const want = new Set([...launcherFolders(), ...db.apps.flatMap(updateFolders)]);
  for (const [dir, w] of watchers) if (!want.has(dir)) { w.close(); watchers.delete(dir); }
  for (const dir of want) {
    if (watchers.has(dir)) continue;
    try {
      const w = fs.watch(dir, (_e, name) => {
        if (name && !/\.(exe|msi|zip|dtupdate|update)$/i.test(name)) return;
        clearTimeout(watchTimer); // wait until the file is fully written
        watchTimer = setTimeout(() => checkUpdates(null, { feeds: false }), 3000);
      });
      w.on('error', () => { w.close(); watchers.delete(dir); });
      watchers.set(dir, w);
    } catch { /* folder missing: skipped */ }
  }
}
// Build output of the user's own projects: Documents\<project>\out\setup (Documents follows OneDrive). Cached 5 min, or until "Check for updates".
let buildCache = { at: 0, dirs: [] };
// The Desktop and Documents, also the OneDrive ones (OneDrive\Desktop, OneDrive\Skrivbord...) when Windows does not redirect them.
const existing = list => [...new Set(list.filter(Boolean).map(d => path.resolve(d)))].filter(d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } });
const desktops = () => existing([app.getPath('desktop'), ...(oneDriveRoot() ? ['Desktop', 'Skrivbord'].map(n => path.join(oneDriveRoot(), n)) : [])]);
let docCache = { at: 0, dirs: [] }; // asked for every setup file name in every check: looked up once a minute
const docRoots = () => Date.now() - docCache.at < 60e3 ? docCache.dirs
  : (docCache = { at: Date.now(), dirs: existing([app.getPath('documents'), ...(oneDriveRoot() ? ['Documents', 'Dokument'].map(n => path.join(oneDriveRoot(), n)) : [])]) }).dirs;
// The project a build folder belongs to: "Documents\<project>\..." -> "<project>" (normalized), or ''.
function projectOf(dir) {
  for (const r of docRoots()) { const rel = path.relative(r, dir); if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return norm(rel.split(path.sep)[0]); }
  return '';
}
// Build outputs of Simbah's projects: Documents\<project>\out\setup, and the setup project's bin\Release folders.
function buildFolders() {
  if (Date.now() - buildCache.at < 5 * 60e3) return buildCache.dirs;
  const dirs = [];
  const withExe = (dir, depth) => { // folders under bin\Release that hold an .exe (net8.0-windows\publish...)
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (list.some(e => e.isFile() && /\.exe$/i.test(e.name))) dirs.push(dir);
    if (depth > 0) for (const e of list) if (e.isDirectory()) withExe(path.join(dir, e.name), depth - 1);
  };
  for (const docs of docRoots()) {
    let projects = [];
    try { projects = fs.readdirSync(docs, { withFileTypes: true }).filter(d => d.isDirectory()); } catch { continue; }
    for (const d of projects) {
      const out = path.join(docs, d.name, 'out', 'setup');
      if (fs.existsSync(out)) dirs.push(out);
      for (const src of [path.join(docs, d.name, 'src'), path.join(docs, d.name)]) {
        let subs = [];
        try { subs = fs.readdirSync(src, { withFileTypes: true }).filter(x => x.isDirectory() && /setup|install/i.test(x.name)); } catch { continue; }
        for (const s of subs) withExe(path.join(src, s.name, 'bin', 'Release'), 3);
      }
    }
  }
  buildCache = { at: Date.now(), dirs };
  return dirs;
}
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// Version of a setup file (.exe/.msi, or a zip that wraps one). Cached by modification time.
function setupVersion(f, st) {
  const c = setupVerCache.get(f);
  if (c && c.mtime === st.mtimeMs) return c.info;
  let v = '';
  if (/\.exe$/i.test(f)) v = core.exeVersion(f);
  else if (/\.zip$/i.test(f) && st.size < 1024 * 1024 * 1024) {
    try {
      const e = (core.zipEntries(f) || []).find(x => /\.exe$/i.test(x.name) && x.size < 512 * 1024 * 1024);
      if (e) {
        const t = path.join(os.tmpdir(), 'launcher-peek-' + process.pid + '.exe');
        try { for (const lim of [8 << 20, 0]) { fs.writeFileSync(t, core.zipRead(f, e, lim)); v = core.exeVersion(t); if (v || e.csize <= lim) break; } } // the first 8 MB first, the whole exe only if needed
        finally { rmFile(t); }
      }
    } catch {}
  }
  setupVerCache.set(f, { mtime: st.mtimeMs, info: v });
  return v;
}
// The names a setup file of this app can have (also its older names), and a test for a file name.
function appNames(a) {
  const names = core.withAliases([norm(a.name), core.setupBaseName(a.installerName), norm(a.installerName), norm(path.basename(a.target, path.extname(a.target)))]);
  const isOurs = (n, dir) => names.has(core.setupBaseName(n)) || [...names].some(x => x.length > 3 && norm(n).startsWith(x) && /setup|install/i.test(n)) ||
    (!!dir && /setup|install/i.test(n) && names.has(projectOf(dir))); // "Setup.exe" in Documents\<app>\...\bin\Release
  return { names, isOurs };
}
// A framework-dependent .NET build (Setup.exe + Setup.dll next to it) does not run on its own: never used as a setup.
const needsDll = f => /\.exe$/i.test(f) && fs.existsSync(f.replace(/\.exe$/i, '.dll'));
// Does this zip hold a setup (.exe or .msi)? Read from the zip's file list only.
const zipSetupCache = new Map();
function zipHasSetup(f, st) {
  const c = zipSetupCache.get(f);
  if (c && c.mtime === st.mtimeMs) return c.ok;
  const ok = (core.zipEntries(f) || []).some(e => /\.msi$/i.test(e.name) || (/\.exe$/i.test(e.name) && setupInZip(path.basename(e.name))));
  zipSetupCache.set(f, { mtime: st.mtimeMs, ok });
  return ok;
}
// Every setup and update package of this app in the folders the launcher looks in: [{file, kind, version, size}]
function versionFiles(a) {
  const { isOurs } = appNames(a);
  const pkgNames = core.withAliases([norm(a.packageName), norm(a.name)]);
  const out = [], seen = new Set();
  for (const dir of updateFolders(a)) {
    let list = [];
    try { list = fs.readdirSync(dir); } catch { continue; }
    for (const n of list) {
      const f = path.join(dir, n), key = path.resolve(f).toLowerCase();
      if (seen.has(key) || (a.target && key === path.resolve(a.target).toLowerCase())) continue;
      if (!/\.(dtupdate|zip|update|exe|msi)$/i.test(n)) continue; // nothing else can be a setup or package: no stat for it
      let st; try { st = fs.statSync(f); } catch { continue; }
      if (!st.isFile()) continue;
      let info = null;
      if (/\.(dtupdate|zip|update)$/i.test(n) && st.size < 2 * 1024 * 1024 * 1024) {
        const c = peekCache.get(f);
        info = c && c.mtime === st.mtimeMs ? c.info : core.peekPackage(f);
        peekCache.set(f, { mtime: st.mtimeMs, info });
      }
      if (info && pkgNames.has(norm(info.app))) {
        seen.add(key);
        const full = !!a.exeName && info.files.some(x => path.basename(x).toLowerCase() === a.exeName.toLowerCase());
        out.push({ file: f, kind: 'package', version: info.version, size: st.size, full });
      }
      else if (!info && /\.(exe|msi|zip)$/i.test(n) && isOurs(n, dir) && !needsDll(f)) { seen.add(key); out.push({ file: f, kind: 'setup', version: setupVersion(f, st), size: st.size }); }
    }
  }
  return out;
}
// The setups kept for apps that are no longer in the library (removed here or on another PC), 100+ MB each: [{file: their folder, app, size, gone}]
function goneSetups() {
  const used = new Set(db.apps.flatMap(a => [folderName(a), a.setupFolder, a.id]).filter(Boolean).map(n => n.toLowerCase())), out = [];
  try {
    for (const n of fs.readdirSync(setupsRoot())) {
      const dir = path.join(setupsRoot(), n);
      if (used.has(n.toLowerCase()) || !fs.statSync(dir).isDirectory()) continue;
      const size = fs.readdirSync(dir, { recursive: true }).reduce((s, f) => { const st = fs.statSync(path.join(dir, f)); return s + (st.isFile() ? st.size : 0); }, 0);
      if (size) out.push({ file: dir, app: n, size, gone: true });
    }
  } catch { /* nothing kept yet, or a file that goes away right now */ }
  return out;
}
// "Clean up old versions": keeps the newest setup and update package of each app, the rest goes to the Recycle Bin.
async function cleanOld(onlyId) {
  const list = [], seen = new Set();
  for (const a of db.apps) {
    if (onlyId && a.id !== onlyId) continue;
    for (const f of core.oldVersions(versionFiles(a))) {
      if (seen.has(f.file) || projectOf(path.dirname(f.file)) || f.file.startsWith(setupsRoot() + path.sep)) continue; // never touches project build folders, nor the copy the launcher keeps itself (the next check would only copy it again)
      seen.add(f.file); list.push({ ...f, app: a.name });
    }
  }
  if (!onlyId) list.push(...goneSetups());
  const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
  if (!list.length) { await message({ type: 'info', message: 'No old versions found.', detail: 'Only the newest setup and update file of each app are left.' }); return 0; }
  const total = list.reduce((s, f) => s + f.size, 0);
  const lines = list.slice(0, 25).map(f => `${f.app}: ${f.gone ? 'its setup (the app is not in the library any more)' : path.basename(f.file) + (f.version ? ' (' + f.version + ')' : '')}, ${mb(f.size)}`);
  if (list.length > 25) lines.push(`...and ${list.length - 25} more`);
  if (!(await ask(`Move ${list.length} old version${list.length > 1 ? 's' : ''} (${mb(total)}) to the Recycle Bin?`,
    'The newest setup and update file of each app are kept.\n\n' + lines.join('\n'), ['Move to Recycle Bin', 'Cancel']))) return 0;
  let done = 0;
  for (const f of list) { try { await shell.trashItem(f.file); done++; } catch { /* in use: left where it is */ } }
  await checkUpdates(onlyId, { feeds: false });
  return done;
}
// The same check is never run twice at once (timer, folder watcher, button, sync): a call during a run gets that run's
// result, and the check runs once more right after it, so a file that arrived meanwhile is still found.
const checking = new Map(); // "<id>|<feeds>" -> { run, again }
function checkUpdates(onlyId = null, opts = {}) {
  const key = (onlyId || '') + '|' + (opts.feeds !== false);
  const c = checking.get(key);
  if (c) { c.again = true; return c.run; }
  const entry = { again: false };
  entry.run = runCheck(onlyId, opts).finally(() => { checking.delete(key); if (entry.again) checkUpdates(onlyId, opts); });
  checking.set(key, entry);
  return entry.run;
}
async function runCheck(onlyId, { feeds = true } = {}) {
  const ghToken = githubToken();
  if (feeds && ghToken) githubError = '';
  if (feeds && !onlyId) await addGithubApps(ghToken).catch(() => { ghReposAt = 0; }); // offline: the next check tries again, not an hour later
  // installed versions of installer-based apps come from Windows' list of installed programs
  // No manual setup: every app is linked to its entry in Windows' installed programs (by install folder, icon or name).
  for (const a of db.apps) { // synced from another PC: same place in OneDrive?
    if ((!a.target || !fs.existsSync(a.target)) && a.oneDriveRel && oneDriveRoot()) {
      const t = path.join(oneDriveRoot(), a.oneDriveRel);
      if (fs.existsSync(t)) { a.target = t; save(); }
    }
  }
  if (IS_WIN && db.apps.length) {
    const progs = await installedPrograms();
    for (const a of db.apps) {
      const t = a.target ? path.resolve(a.target).toLowerCase() : '\0', dir = path.dirname(t);
      const p = (a.uninstallKey && progs.find(x => x.key === a.uninstallKey)) ||
        (a.registryName && progs.find(x => x.name === a.registryName)) ||
        progs.find(x => core.exeFromIcon(x.displayIcon) && path.resolve(core.exeFromIcon(x.displayIcon)).toLowerCase() === t) ||
        progs.find(x => x.installLocation && path.resolve(x.installLocation.replace(/^"(.*)"$/, '$1')).toLowerCase() === dir) ||
        progs.find(x => norm(x.name) === norm(a.name));
      if (!p) continue;
      let changed = false;
      if (a.registryName !== p.name) { a.registryName = p.name; changed = true; }
      if (!a.target || !fs.existsSync(a.target)) { const exe = findExe(p); if (exe) { a.target = exe; a.cwd = ''; icons.delete(exe); changed = true; } }
      if (a.uninstallKey !== p.key) { a.uninstallKey = p.key; a.uninstallString = p.uninstallString || ''; changed = true; }
      if (p.version && p.version !== a.version) { a.version = p.version; changed = true; }
      if (changed) save();
    }
  }
  for (const a of db.apps) { // no registry entry: the version inside the program file
    if (!a.version && /\.exe$/i.test(a.target) && fs.existsSync(a.target)) { const v = core.exeVersion(a.target); if (v) { a.version = v; save(); } }
  }
  for (const a of db.apps) { // apps that update themselves too: trust the version file they keep
    const here = a.target && fs.existsSync(a.target);
    const vf = a.versionFile || (here && KNOWN_VERSION_FILES.find(f => fs.existsSync(path.join(installDir(a), f))));
    const v = here && vf && core.readVersionFile(path.join(installDir(a), vf));
    if (v && v !== a.version) { a.version = v; save(); }
  }
  // GitHub is asked for all apps at once: one after another took seconds, and minutes when it did not answer
  const releases = new Map();
  if (feeds) for (const a of db.apps) if (a.githubRepo && (!onlyId || a.id === onlyId)) releases.set(a.id, githubCheck(a, ghToken, appNames(a).isOurs).then(rel => ({ rel }), error => ({ error })));
  const release = async a => { const { rel, error } = (await releases.get(a.id)) || {}; if (error) throw error; return rel; };
  for (const a of [...db.apps]) {
    if (onlyId && a.id !== onlyId) continue;
    // An old "Update check failed" goes away when the app is checked online again. No network is no error (stay quiet).
    if (feeds && /^Update check failed/.test(errors.get(a.id) || '')) errors.delete(a.id);
    let best = null, failed = false; // failed: the online check did not answer, so what it found last time still holds
    // a setup file belongs to this app when its name (without "Setup" and the version) matches the app
    const { names, isOurs } = appNames(a);
    const here = !!a.target && fs.existsSync(a.target);
    let setupBest = null, newest = null;
    if (names.size) {
      for (const dir of updateFolders(a)) {
        let files = [];
        try { files = fs.readdirSync(dir).filter(n => /\.(exe|zip)$/i.test(n) && isOurs(n, dir)); } catch { continue; }
        for (const n of files) {
          const f = path.join(dir, n);
          if (path.resolve(f).toLowerCase() === path.resolve(a.target).toLowerCase()) continue;
          let st; try { st = fs.statSync(f); } catch { continue; }
          if (!st.isFile()) continue;
          if (/\.zip$/i.test(n) && !zipHasSetup(f, st)) continue; // an app or source zip, not a setup
          if (needsDll(f)) continue;
          const v = setupVersion(f, st);
          if (!newest || core.compareVersions(v, newest.version) > 0) newest = { version: v, file: f };
          if (!here) { if (!setupBest || core.compareVersions(v, setupBest.version) > 0) setupBest = { version: v, file: f }; continue; }
          if (v && a.version && core.compareVersions(v, a.version) > 0 && (!best || core.compareVersions(v, best.version) > 0)) best = { version: v, notes: '', source: 'folder', file: f };
        }
      }
    }
    if (newest) await keepSetup(a, newest.file); // so Install works later and on the other PC
    if (here && a.packageName) { // keep the newest full package too, so Install works on the other PC
      const full = versionFiles(a).filter(f => f.kind === 'package' && f.full).sort((x, y) => core.compareVersions(y.version, x.version))[0];
      if (full) await keepSetup(a, full.file, 'package');
    }
    if (!here && !setupBest && a.exeName) { // no setup: a full update package (one that holds the program file) also installs it
      const full = versionFiles(a).filter(f => f.kind === 'package' && f.full).sort((x, y) => core.compareVersions(y.version, x.version))[0];
      if (full) setupBest = full;
    }
    if (!here && !setupBest && a.githubRepo && feeds) { // not on this PC: install straight from its GitHub release
      try { const g = await release(a); if (g) setupBest = { file: g }; } catch (e) {
        if (e.token) githubError = e.message; else if (!core.isNetworkError(e)) errors.set(a.id, 'Update check failed: ' + e.message); // e.g. "add the token on this PC too"
        if (typeof installable.get(a.id) === 'object') setupBest = { file: installable.get(a.id) }; // offline: the Install button stays
      }
    } else if (!here && !setupBest && a.githubRepo && !feeds && typeof installable.get(a.id) === 'object') setupBest = { file: installable.get(a.id) }; // keep it between online checks
    if (setupBest) installable.set(a.id, setupBest.file); else installable.delete(a.id);
    if (!here) { updates.delete(a.id); checked.set(a.id, setupBest ? 'Ready to install' : 'Not installed on this PC'); continue; }
    if (a.packageName) {
      for (const dir of updateFolders(a)) {
        let names = [];
        try { names = fs.readdirSync(dir).filter(n => /\.(dtupdate|zip|update)$/i.test(n)); } catch { continue; }
        for (const n of names) {
          const f = path.join(dir, n);
          let st; try { st = fs.statSync(f); } catch { continue; }
          if (!st.isFile() || st.size > 2 * 1024 * 1024 * 1024) continue;
          const c = peekCache.get(f);
          const info = c && c.mtime === st.mtimeMs ? c.info : core.peekPackage(f);
          peekCache.set(f, { mtime: st.mtimeMs, info });
          if (info && info.app.toLowerCase() === a.packageName.toLowerCase() && core.compareVersions(info.version, a.version) > 0 &&
            (!best || core.compareVersions(info.version, best.version) > 0)) best = { version: info.version, notes: info.notes, source: 'folder', file: f };
        }
        await new Promise(r => setImmediate(r));
      }
    }
    const checkFailed = e => { failed = true; if (!core.isNetworkError(e)) errors.set(a.id, 'Update check failed: ' + e.message); }; // offline is no error
    if (a.feedUrl && feeds) {
      try {
        const res = await fetchT(a.feedUrl, { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        // a setup or web page pasted as the feed: not read whole every 15 minutes
        if (Number(res.headers.get('content-length')) > 1e6) { res.body?.cancel().catch(() => {}); throw new Error('the "Online update feed" address is not an update.json file.'); }
        const feed = core.parseFeed(await res.text(), a.feedUrl);
        if (feed.app && a.packageName && feed.app.toLowerCase() !== a.packageName.toLowerCase()) throw new Error(`feed is for "${feed.app}"`);
        if (core.compareVersions(feed.version, a.version) > 0 && (!best || core.compareVersions(feed.version, best.version) > 0)) best = { version: feed.version, notes: feed.notes, source: 'feed', feed };
      } catch (e) { checkFailed(e); }
    }
    if (a.githubRepo && feeds) {
      try {
        const g = await release(a);
        if (g && core.compareVersions(g.version, a.version) > 0 && (!best || core.compareVersions(g.version, best.version) > 0)) best = g;
      } catch (e) { if (e.token) { githubError = e.message; failed = true; } else checkFailed(e); }
    }
    const old = updates.get(a.id);
    // keep the feed's or GitHub's result between online checks, and when this check could not reach them (offline)
    if ((!feeds || failed) && (old?.source === 'feed' || old?.source === 'github') && core.compareVersions(old.version, a.version) > 0 && (!best || core.compareVersions(old.version, best.version) > 0)) best = old;
    if (best) updates.set(a.id, best); else updates.delete(a.id);
    if (best && notified.get(a.id) !== best.version) { notified.set(a.id, best.version); notifyUpdate(a, best); }
    // once per version: a setup that leaves the old version number (or fails) must not stop the app every 15 minutes
    if (best && db.settings.autoInstallUpdates && !(best.source === 'folder' && fromWeb(best.file)) && autoTried.get(a.id) !== String(best.version) && !(await nobodyToAsk(a, best)) && !busy.has(a.id) && !queue.some(q => q.id === a.id) && active !== a.id) { autoTried.set(a.id, String(best.version)); queueInstall(a.id, null, { silent: true }); }
  }
  checkLauncherUpdate(feeds && !onlyId, ghToken).catch(() => {}); // one app's "Check now" does not ask GitHub about the launcher
  for (const a of db.apps) {
    if (!a.target || !fs.existsSync(a.target)) continue;
    // an app says it supports Ultra Start with simbah-launcher.json { "ultraStart": true } in its install folder
    // Only the app decides, in simbah-launcher.json next to its program: no file or no "true" means no button.
    let m = {}; try { m = JSON.parse(fs.readFileSync(path.join(installDir(a), 'simbah-launcher.json'), 'utf8')) || {}; } catch {}
    const caps = { ultraStart: m.ultraStart === true, liveStatus: m.status === true, canRestart: m.restart === true, gracefulStop: m.gracefulStop === true,
      appStopSeconds: Math.min(300, Math.max(0, parseInt(m.stopSeconds, 10) || 0)) };
    if (Object.keys(caps).some(k => caps[k] !== a[k])) { Object.assign(a, caps); save(); }
    const u = updates.get(a.id);
    checked.set(a.id, u ? `Update ${u.version} available` : a.version ? `Up to date (${a.version})` : 'Version unknown');
  }
  push();
  return { updates: db.apps.filter(a => updates.has(a.id)).length, unknown: db.apps.filter(a => !a.version).length, launcher: !!launcherUpdate };
}
const checked = new Map(); // id -> result of the last update check, shown on the app's page
const installable = new Map(); // id -> setup file for an app that is in the library but not on this PC

// ---------- the launcher's own updates ----------
// Same way as the other apps: a newer SimbahLauncherSetup.exe on the Desktop / in Downloads / in the update folder.
let launcherUpdate = null; // { version, file } or { version, feed } from GitHub
const LAUNCHER_REPO = 'SimonSohlberg/simbah-launcher';
// Every repo on the owner's GitHub profile with a setup in its latest release shows up in the library with Install.
// At most once an hour (60 requests an hour without a token). Repos removed from the library stay away (hiddenRepos).
const GH_OWNER = LAUNCHER_REPO.split('/')[0];
let ghReposAt = 0;
const repoTitle = r => r.split(/[-_ ]+/).filter(Boolean).map(w => w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)).join(' ');
async function addGithubApps(token) {
  if (Date.now() - ghReposAt < 3600e3) return;
  ghReposAt = Date.now();
  const url = token ? `${GH_API}/user/repos?per_page=100&affiliation=owner&sort=pushed` : `${GH_API}/users/${GH_OWNER}/repos?per_page=100&sort=pushed`;
  const res = await fetchT(url, { headers: ghHeaders(token), cache: 'no-store' });
  if (res.status === 401 && token) githubError = 'The GitHub token is invalid or expired. Until you replace it, apps from private repos get no updates.';
  if (!res.ok) { ghReposAt = 0; return; }
  const hidden = new Set([...RETIRED_REPOS, ...db.settings.hiddenRepos.toLowerCase().split(',').filter(Boolean)]);
  let added = false;
  for (const r of await res.json()) {
    const full = String(r.full_name || ''), lower = full.toLowerCase();
    if (!full || r.archived || r.fork || lower === LAUNCHER_REPO.toLowerCase() || hidden.has(lower)) continue;
    if (db.apps.some(a => (a.githubRepo || '').toLowerCase() === lower)) continue;
    const name = REPO_NAMES[lower] || repoTitle(r.name);
    const same = db.apps.find(a => !a.githubRepo && core.withAliases([norm(a.name)]).has(norm(name)));
    if (same) { same.githubRepo = full; added = true; continue; } // the app is already here: link it to its repo
    let rel; try { rel = await githubLatest(full, token); } catch { continue; } // no release: nothing to install
    const asset = (rel.assets || []).find(x => /\.(exe|msi|zip)$/i.test(x.name) && /setup|install/i.test(x.name));
    if (!asset) continue;
    db.apps.push({ ...APP_DEFAULTS, id: newId(), name: freeName(name), githubRepo: full, installerName: path.basename(asset.name, path.extname(asset.name)), addedAt: Date.now() });
    added = true;
  }
  if (added) { save(); dedupeApps(); renameApps(); } // a linked "Simbah Trader" shows its new name at once
}
// Apps taken out of the launcher for good: never added by the scan, and removed from every library (and the synced one).
const RETIRED_REPOS = ['simonsohlberg/simbah-builder'];
function dropRetired() {
  const gone = db.apps.filter(a => RETIRED_REPOS.includes((a.githubRepo || '').toLowerCase()) || norm(a.name) === 'simbahbuilder');
  if (!gone.length) return;
  db.apps = db.apps.filter(a => !gone.includes(a)); db.deleted.push(...gone.map(a => a.id)); save(); // the program itself stays installed
}
// Apps shown under a new name (the repo, setup file and install folder keep the old one).
const REPO_NAMES = { 'simonsohlberg/simbah-trader': 'Simbah X Donut Smp' }; // Simbah 14 Dec 2026
function renameApps() {
  let changed = false;
  for (const a of db.apps) {
    const to = REPO_NAMES[(a.githubRepo || '').toLowerCase()];
    if (to && a.name !== to && core.withAliases([norm(a.name)]).has(norm(to))) { a.name = to; changed = true; } // only the old names, never a name the user chose
  }
  if (changed) save();
}
// Repos we already know, filled in when the app's "GitHub repo" is empty.
const KNOWN_REPOS = { simbahpcoptimizer: 'SimonSohlberg/simbah-pc-optimizer', kebnekaisetrader: 'SimonSohlberg/kebnekaise-trader', simbahhexsearch: 'SimonSohlberg/simbah-hex-search', simbahsonarsound: 'SimonSohlberg/simbah-sonar-sound', simbahmacrostudio: 'SimonSohlberg/simbah-macro-studio' };
const launcherFolders = () => [app.getPath('downloads'), ...desktops(), db.settings.updateFolder].filter(Boolean).map(d => path.resolve(d));
// The newest launcher setup: GitHub (kept between online checks, so the button never blinks away) or a local file.
// A GitHub update is downloaded in the background at once, so "Update launcher" starts without waiting.
let ghLauncher = null, launcherNotified = '', launcherDl = null;
async function checkLauncherUpdate(online, ghToken = '') {
  if (process.defaultApp && !process.env.LAUNCHER_GITHUB_API) return; // running from source: nothing to update
  if (online) { // the launcher's own GitHub releases (public repo: works without a token)
    const isOurs = n => norm(n).includes('simbahlaunchersetup');
    try {
      // public repo: a token GitHub rejects (expired, revoked) must never block the launcher's own update
      const g = await githubCheck({ githubRepo: LAUNCHER_REPO }, ghToken, isOurs).catch(e => { if (e.token && ghToken) return githubCheck({ githubRepo: LAUNCHER_REPO }, '', isOurs); throw e; });
      if (!g || core.compareVersions(g.version, app.getVersion()) <= 0) ghLauncher = null;
      else if (ghLauncher?.version !== g.version) ghLauncher = { version: g.version, feed: g.feed, notes: g.notes };
    } catch { /* offline or rate limited: keep what we knew */ }
  }
  let best = ghLauncher && core.compareVersions(ghLauncher.version, app.getVersion()) > 0 ? ghLauncher : null;
  for (const dir of new Set(launcherFolders())) {
    let names = [];
    try { names = fs.readdirSync(dir).filter(n => /\.(exe|zip)$/i.test(n) && norm(n).includes('simbahlaunchersetup')); } catch { continue; }
    for (const n of names) {
      const f = path.join(dir, n);
      let st; try { st = fs.statSync(f); } catch { continue; }
      const v = setupVersion(f, st);
      if (v && core.compareVersions(v, app.getVersion()) > 0 && (!best || core.compareVersions(v, best.version) > 0 || (!best.file && !fromWeb(f) && core.compareVersions(v, best.version) === 0))) best = { version: v, file: f }; // a local copy beats a download
    }
  }
  if (best && launcherNotified !== best.version) {
    launcherNotified = best.version;
    notify('Simbah Launcher update', `Version ${best.version} is ready. Click Update launcher.`, showWindow);
  }
  const changed = launcherUpdate?.version !== best?.version;
  launcherUpdate = best;
  if (best === ghLauncher && best && !best.file && !launcherDl) preloadLauncher(best);
  else if (best?.file && !fromWeb(best.file)) autoLauncherUpdate(best); // a browser download only by a click
  if (changed) push();
}
// The launcher's own setup, downloaded for an update, is not needed once that version runs (about 150 MB each).
function removeOldLauncherSetups() {
  const dir = path.join(app.getPath('userData'), 'downloads');
  try { // downloads nobody went on with in a week (removed, failed, or a newer version came)
    for (const n of fs.readdirSync(dir)) if (Date.now() - fs.statSync(path.join(dir, n)).mtimeMs > 7 * 864e5) rmFile(path.join(dir, n));
  } catch { /* no downloads yet */ }
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => /\.exe$/i.test(n) && norm(n).includes('simbahlaunchersetup')); } catch { return; }
  for (const n of names) {
    const v = core.exeVersion(path.join(dir, n));
    if (v && core.compareVersions(v, app.getVersion()) <= 0) rmFile(path.join(dir, n));
  }
}
// "Install updates automatically": waits for app updates first. Once per version: a setup that an antivirus stops must not
// start again every 15 minutes, nor after every start (the button still does it).
function autoLauncherUpdate(u) {
  if (!db.settings.autoInstallUpdates || launcherUpdating || launcherQueued || db.launcherTried === u.version) return;
  db.launcherTried = u.version; save();
  runLauncherUpdate();
}
function preloadLauncher(u) {
  launcherDl = download('launcher', u.feed)
    .then(f => { if (ghLauncher === u) { u.file = f; if (launcherUpdate === u) autoLauncherUpdate(u); } })
    .catch(() => { /* tried again at the next check, or when Update launcher is clicked */ })
    .finally(() => { setBusy('launcher', null); launcherDl = null; push(); });
  return launcherDl;
}
async function updateLauncher() {
  if (!launcherUpdate || launcherUpdating) return;
  const web = launcherUpdate.file && fromWeb(launcherUpdate.file) ? `\n\nA browser downloaded this setup (${launcherUpdate.file}). Update only if you downloaded it yourself.` : '';
  const notes = String(launcherUpdate.notes || '').replace(/^(Install: d|D)ownload SimbahLauncherSetup[^]*/m, '').replace(/[*#`]/g, '').trim(); // without "how to install"
  if (!(await ask(`Update Simbah Launcher to ${launcherUpdate.version}?`,
    'The launcher closes, a window shows how far the update is, and the launcher opens again (up to a minute). Your library and settings are kept, and running apps keep running.' + (notes && '\n\nNew: ' + (notes.length > 600 ? notes.slice(0, 600) + '...' : notes)) + web, ['Update', 'Cancel'], web ? 'warning' : 'question'))) return;
  if (busy.size) { launcherQueued = true; return push(); } // never close the launcher in the middle of an app update
  runLauncherUpdate();
}
async function runLauncherUpdate() {
  if (!launcherUpdate || launcherUpdating || quitting) return;
  errors.delete('launcher');
  if (launcherUpdate.file && launcherUpdate.feed && !fs.existsSync(launcherUpdate.file)) launcherUpdate.file = ''; // cleaned up since: downloaded again
  if (!launcherUpdate.file && launcherUpdate.feed) { // from GitHub: wait for (or start) the background download
    await (launcherDl || preloadLauncher(launcherUpdate));
    if (!launcherUpdate?.file) { errors.set('launcher', 'The launcher update could not be downloaded. Try again in a moment.'); return push(); }
  }
  // The launcher's update always waits: it starts only when no app installs, updates or uninstalls.
  // Checked right before the setup starts (an app update can begin while the launcher downloads, or in the 1.5 s
  // between the last app update and this call). The next finished app update calls this again.
  if (busy.size || active || queue.some(q => !q.paused)) { launcherQueued = true; return push(); }
  launcherUpdating = true; // from here on no app update can start: the launcher closes in a moment
  // per-user setup, no admin: it closes this launcher, installs and starts it again (/run)
  let setup = launcherUpdate.file;
  try { setup = classify(setup).file; } catch (e) { launcherUpdating = false; errors.set('launcher', e.message); return push(); } // a zip is unpacked first (kept: the setup runs after we quit)
  // updated while in the tray or minimized (often at night, or during a game): the new launcher starts there too, and the
  // setup shows nothing. Without this file the setup shows its own window while the launcher is gone (see installer.nsi).
  const hiddenFlag = path.join(app.getPath('userData'), 'start-hidden.flag');
  const away = !win || win.isDestroyed() ? 'tray' : win.isMinimized() ? 'minimized' : win.isVisible() ? '' : 'tray';
  if (away) try { fs.writeFileSync(hiddenFlag, away); } catch {}
  flushAll(); // the setup closes this launcher: the library is written first
  rmFile(updateFlag());
  log(`Updating the launcher to ${launcherUpdate.version}: ${setup}`);
  push();
  // started through "cmd /c start" so the setup is not in this launcher's process tree: the setup's "taskkill /T" must not kill the setup itself
  const child = IS_WIN ? cp.spawn('cmd.exe', ['/d', '/c', `start "" "${setup}" /S /run`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }) : cp.spawn(setup, ['/S', '/run'], { detached: true, stdio: 'ignore' });
  child.on('error', () => {}); child.unref();
  // The launcher stays until the setup says that it works (self-update.flag, see watchUpdateFlag). An antivirus can hold a
  // new setup back (Avast's Autosandbox did): the launcher closed for it, and never came back.
  for (const until = Date.now() + SETUP_START_SECS * 1000; Date.now() < until;) {
    if (quitting) return;
    if (setupCloses()) return closeForUpdate();
    await new Promise(r => setTimeout(r, 500));
  }
  launcherUpdating = false;
  rmFile(hiddenFlag);
  errors.set('launcher', `The setup did not start. An antivirus may be holding it: allow ${path.basename(setup)} there, then try again.`);
  push(); pump();
}
const SETUP_START_SECS = Number(process.env.LAUNCHER_SETUP_SECS) || 120; // the smoke test sets a shorter time
// Written by the launcher's setup right before it closes the launcher: an update, not a Quit (see installer.nsi). Also
// when the user started the setup by hand. The launcher then closes at once by itself and the apps keep running.
const updateFlag = () => path.join(app.getPath('userData'), 'self-update.flag');
const setupCloses = () => { try { return Date.now() - fs.statSync(updateFlag()).mtimeMs < 5 * 60e3; } catch { return false; } };
function closeForUpdate() {
  if (!keepAppsOnQuit) accruePlayTime(); // the new launcher counts on from when it finds the apps again
  quitting = keepAppsOnQuit = true;
  app.quit();
}
function watchUpdateFlag() {
  try { fs.watch(app.getPath('userData'), (_e, name) => { if (name === 'self-update.flag' && setupCloses()) closeForUpdate(); }).on('error', () => {}); } catch { /* the setup then closes the launcher itself */ }
}

// ---------- window + tray ----------
// The window opens where and as large as it was left, unless that place is on a screen that is gone (then: centered).
function windowPlace() {
  const w = db.window, size = { width: 1180, height: 740 };
  if (!w || ![w.x, w.y, w.width, w.height].every(Number.isInteger)) return size;
  const a = screen.getDisplayMatching(w).workArea;
  const wide = Math.min(w.x + w.width, a.x + a.width) - Math.max(w.x, a.x);
  const onScreen = wide >= 200 && w.y >= a.y - 10 && w.y <= a.y + a.height - 44; // its title bar can be reached
  return { width: Math.min(w.width, a.width), height: Math.min(w.height, a.height), ...(onScreen && { x: w.x, y: w.y }) };
}
function keepWindowPlace() {
  if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized() || win.isFullScreen()) return;
  const now = { ...win.getNormalBounds(), maximized: win.isMaximized() };
  if (JSON.stringify(now) !== JSON.stringify(db.window)) { db.window = now; save(); }
}
// Full screen or a normal window: F11, the button in the top bar, or Settings. The same after a restart.
function applyFullScreen() { if (win && !win.isDestroyed() && win.isVisible() && win.isFullScreen() !== db.settings.fullScreen) win.setFullScreen(db.settings.fullScreen); }
let pageCrashAt = 0;
// Windows' own buttons in the title bar: above the 1 px line under it, and as dark as the page behind an open dialog.
const windowButtons = dim => ({ color: dim ? '#040406' : '#0B0D11', symbolColor: dim ? '#2E3137' : '#8A93A6', height: 43 });
function createWindow(show) { // show: true, false (stays in the tray) or 'minimized'
  sentIcons.clear(); // a new window has no icons yet
  win = new BrowserWindow({
    ...windowPlace(), minWidth: 900, minHeight: 600, show: false, backgroundColor: '#0E1015', icon: ICON,
    title: 'Simbah Launcher', autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: windowButtons(false), // custom 44 px title bar
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (show === 'minimized') win.minimize(); else if (show) win.show(); });
  // not before the window is shown: both would show a window that starts in the tray, or open a minimized one
  win.once(show === 'minimized' ? 'restore' : 'show', () => { if (db.window?.maximized) win.maximize(); applyFullScreen(); });
  let placeTimer = null;
  const placed = () => { clearTimeout(placeTimer); placeTimer = setTimeout(keepWindowPlace, 500); };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) win.on(ev, placed);
  win.on('closed', () => clearTimeout(placeTimer));
  // left some other way (Windows, another program): the button and the setting follow
  win.on('leave-full-screen', () => { if (!quitting && win.isVisible() && db.settings.fullScreen) { db.settings.fullScreen = false; save(); } });
  win.on('close', keepWindowPlace);
  win.on('close', e => { if (!quitting && db.settings.closeToTray && !setupCloses()) { e.preventDefault(); win.hide(); } });
  win.on('session-end', () => { keepAppsOnQuit = true; accruePlayTime(); flushAll(); }); // Windows shuts down or logs off: it closes the apps itself
  // In the tray for 2 minutes: the window is closed to free its memory (about 100 MB). The tray opens a new one.
  let freeTimer = null;
  const freeLater = () => { clearTimeout(freeTimer); freeTimer = setTimeout(() => { if (win && !win.isDestroyed() && !win.isVisible() && db.settings.closeToTray) win.destroy(); }, 120000); };
  win.on('hide', () => { freeLater(); win.webContents.send('hide'); });
  if (!show) freeLater(); // started in the tray (with Windows, or after its own update): never shown, so no 'hide' either
  win.on('show', () => { clearTimeout(freeTimer); push(); });
  win.on('restore', push);
  // the page's process ended (out of memory, a graphics driver): a new page instead of an empty window. Not over and over.
  win.webContents.on('render-process-gone', (_e, d) => {
    if (quitting || d.reason === 'clean-exit' || win.isDestroyed()) return;
    log('The window crashed:', d.reason, d.exitCode);
    const show = win.isVisible() && Date.now() - pageCrashAt > 30e3; pageCrashAt = Date.now();
    const gone = win; if (show) createWindow(true); // else the tray opens a new one
    gone.destroy();
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
}
function showWindow() { if (!win || win.isDestroyed()) createWindow(true); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } }
// Opens the window on an app (a notification was clicked). A window that is still loading gets it when it is ready.
function selectApp(id) {
  showWindow();
  const wc = win.webContents;
  if (wc.isLoading()) wc.once('did-finish-load', () => { if (!wc.isDestroyed()) wc.send('select', id); }); else wc.send('select', id);
}
let traySig = '';
function refreshTray() {
  if (!tray) return;
  const items = [];
  for (const a of db.apps) {
    const on = running.has(a.id) || external.has(a.id);
    if (!on && !(a.target && fs.existsSync(a.target))) continue; // not on this PC: nothing to launch here
    // while it updates or uninstalls: the window shows what happens (a start now would lock its files)
    const later = fn => () => (busy.has(a.id) || active === a.id ? showWindow() : fn());
    items.push({ label: (on ? 'Stop ' : 'Launch ') + a.name, click: later(() => (on ? stop(a.id) : launch(a.id))) });
    if (!on && a.ultraStart) items.push({ label: 'Ultra Start ' + a.name, click: later(() => launch(a.id, { ultra: true })) });
  }
  const count = db.apps.filter(a => running.has(a.id) || external.has(a.id)).length;
  const sig = JSON.stringify([items.map(i => i.label), perfOn(), count]);
  if (sig === traySig) return; // push() calls this often: rebuild the menu only when it changes
  traySig = sig;
  if (!closingApps) tray.setToolTip('Simbah Launcher' + (count ? ` - ${count} app${count > 1 ? 's' : ''} running` : ''));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Simbah Launcher', click: showWindow }, { type: 'separator' },
    ...items, ...(items.length ? [{ type: 'separator' }] : []),
    { label: 'Performance mode', type: 'checkbox', checked: perfOn(), click: m => { db.settings.performanceMode = m.checked; save(); applyPerf(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
}

app.on('second-instance', (_e, argv) => { if (!argv.includes('--autostart')) showWindow(); }); // Windows' own start of a launcher that runs already: no window
// A setup or uninstaller that runs now (not a download: that goes on where it stopped next time). Quitting in the
// middle left a half-installed app, and the next start ran the same setup again while the first one still ran.
const installing = () => (active && !dlAbort.has(active)) || [...busy].some(([k, b]) => k === 'new' || /^Uninstalling/.test(b.label));
async function finishInstalls() {
  if (!installing()) return;
  tray?.setToolTip('Simbah Launcher: finishing an update, then closing...');
  notify('Simbah Launcher', 'An update is being installed. The launcher closes as soon as it is done.');
  for (const until = Date.now() + 15 * 60e3; installing() && Date.now() < until;) await new Promise(r => setTimeout(r, 500));
}
app.on('before-quit', e => {
  quitting = true;
  if (setupCloses()) keepAppsOnQuit = true;
  if (keepAppsOnQuit) return;
  for (const c of dlAbort.values()) c.abort(); // a download is not finished first: it goes on next time
  if (!closingApps && !installing() && !db.apps.some(a => running.has(a.id) || external.has(a.id))) return;
  e.preventDefault(); // quit once the install that runs is done and every app is closed (see closeAllApps)
  if (closingApps) return;
  if (win && !win.isDestroyed()) win.hide();
  closingApps = finishInstalls().then(() => { tray?.setToolTip('Simbah Launcher: closing your apps...'); return closeAllApps(); })
    .catch(() => {}).finally(() => { keepAppsOnQuit = true; app.quit(); });
});
app.on('will-quit', flushAll);
app.on('window-all-closed', () => { if (!db.settings.closeToTray && Date.now() - pageCrashAt > 5000) app.quit(); }); // a page that crashed is no Quit: the apps go on, the tray opens a new window

app.whenReady().then(() => {
  if (!PRIMARY) return; // the second copy quits: it must not read, write or start anything
  app.setAppUserModelId('SimbahLauncher');
  load();
  moveSetupDirs();
  for (const a of db.apps) if (!a.githubRepo && KNOWN_REPOS[norm(a.name)]) a.githubRepo = KNOWN_REPOS[norm(a.name)];
  rmFile(busyLock()); // left behind by a crash: nothing is installing now
  const updated = setupCloses(); // this start comes from its setup
  rmFile(updateFlag()); // its update is done
  watchUpdateFlag();
  log(`Simbah Launcher ${app.getVersion()} started${AUTOSTART ? ' with Windows' : ''}`);
  readSync();
  dropRetired();
  renameApps();
  repairTargets();
  if (syncFile()) fs.watchFile(syncFile(), { interval: 5000 }, () => readSync()); // OneDrive brings changes from the other PC
  syncLoginItem();
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('Simbah Launcher');
  tray.on('click', showWindow);
  refreshTray();
  let away = ''; // see runLauncherUpdate
  try { const f = path.join(app.getPath('userData'), 'start-hidden.flag'); if (Date.now() - fs.statSync(f).mtimeMs < 10 * 60e3) away = fs.readFileSync(f, 'utf8') || 'tray'; rmFile(f); } catch {}
  createWindow(away ? away === 'minimized' && 'minimized' : !AUTOSTART && (updated || !db.settings.startMinimized)); // after an update the window comes back, also with "Start in the tray" on
  if (AUTOSTART) for (const a of db.apps) if (a.pid) a.pid = 0; // new Windows session: a saved pid is someone else's now (Fast Startup keeps the boot time)
  pollExternal().then(ok => ok || new Promise(r => setTimeout(r, 3000)).then(pollExternal)).then(ok => {
    if (ok) for (const a of db.apps) if (!external.has(a.id) && !running.has(a.id)) { a.ultraRunning = false; a.sessionStart = 0; a.pid = 0; } // apps that ended while the launcher was closed
    if (AUTOSTART) for (const a of db.apps) if (a.startWithWindows) launch(a.id, { auto: true, ultra: a.lastUltra }); // Ultra stays Ultra after the PC restarts // after the poll: an app that already runs is not started twice
  });
  setTimeout(removeOldLauncherSetups, 60e3); // the setup that started this launcher runs a moment longer and keeps its file
  // Looking for running apps costs a little CPU each time (tasklist): every 4 s only while the window is used. In the tray
  // with nothing running and no game to look for, twice a minute is enough.
  const used = () => win && !win.isDestroyed() && win.isFocused();
  const pause = () => (perfOn() ? 15000 : used() ? 4000 : running.size || external.size || db.settings.performanceAuto.trim() || (win && !win.isDestroyed() && win.isVisible()) ? 10000 : 30000);
  let pollTimer = null, polledAt = Date.now();
  const poll = () => { clearTimeout(pollTimer); pollTimer = setTimeout(pollNow, pause()); };
  const pollNow = () => { clearTimeout(pollTimer); polledAt = Date.now(); return pollExternal().catch(e => log('Process list:', e)).finally(poll); };
  poll();
  app.on('browser-window-focus', () => { if (Date.now() - polledAt > 4000) { polledAt = Date.now(); pollNow(); } }); // back in the window: up to date at once
  // While the PC sleeps nothing is played: those hours do not count as play time.
  powerMonitor.on('suspend', accruePlayTime);
  powerMonitor.on('resume', () => { const now = Date.now(); for (const r of running.values()) r.start = now; for (const id of external.keys()) external.set(id, now); });
  // Started with Windows: the first check waits a minute, so the PC's own start (and the apps that start with it) go first.
  setTimeout(() => (db.settings.checkUpdatesOnStart ? checkUpdates() : Promise.resolve()).finally(resumePending), AUTOSTART ? 60000 : 1500);
  setInterval(() => checkUpdates(), 15 * 60e3);
  watchFolders();
}).catch(e => { // without this a launcher with no window and no tray went on, and blocked every new start
  log('The launcher could not start:', e);
  dialog.showErrorBox('Simbah Launcher could not start', `${core.friendlyError(e)}\n\nDetails: ${logPath()}`);
  app.exit(1);
});

// ---------- IPC ----------
const h = (ch, fn) => ipcMain.handle(ch, (_e, ...args) => fn(...args));
h('state', snapshot);
h('launch', (id, opts) => launch(id, { ultra: !!opts?.ultra }));
h('stop', id => stop(id));
h('restart', id => restart(id));
h('repair', id => repair(id));
h('check-updates', id => { if (!id) { ghReposAt = 0; buildCache.at = docCache.at = lnkCache.at = 0; } return checkUpdates(id); }); // the button: new apps on GitHub show up at once, not within the hour
h('install-app', id => installable.has(id) && queueInstall(id, installable.get(id)));
h('update-launcher', updateLauncher);
h('dim', on => { try { win.setTitleBarOverlay(windowButtons(!!on)); } catch { /* not on this system */ } });
h('install-update', (id, file) => (file && (/\.json$/i.test(file) || (/\.exe$/i.test(file) && !core.looksLikeSetup(file) && !core.installerKind(file))) ? handleFiles([file]) : queueInstall(id, file)));
h('update-all', async ids => { // one question for all of them, so the queue does not stop halfway to ask
  const list = (Array.isArray(ids) ? ids : []).map(findApp).filter(a => a && updates.has(a.id)), on = list.filter(a => running.has(a.id) || external.has(a.id));
  if (on.length && !(await ask(on.length === 1 ? `${on[0].name} is running.` : `${on.length} of these apps are running.`, `${on.length > 1 ? on.map(a => a.name).join(', ') + '\n\n' : ''}${on.length > 1 ? 'They close for the update and start again by themselves' : 'It closes for the update and starts again by itself'} when it is done.`, ['Close and update', 'Cancel']))) return;
  for (const a of list) queueInstall(a.id, null, { closeOk: true });
});
h('queue', (id, action) => queueAction(id, action));
h('pick-update', async id => {
  const r = await dialog.showOpenDialog(parentWin(), { title: 'Choose an update file', properties: ['openFile'],
    filters: [{ name: 'Updates and installers', extensions: ['dtupdate', 'zip', 'update', 'exe', 'msi'] }, { name: 'All files', extensions: ['*'] }] });
  if (!r.canceled) queueInstall(id, r.filePaths[0]);
});
const noFolder = dir => { message({ type: 'warning', message: 'This folder does not exist.', detail: `${dir}\n\nThe launcher looks for updates there as soon as it does.` }); };
h('save-app', (id, patch) => {
  const a = findApp(id);
  if (!a || !patch || typeof patch !== 'object') return;
  const allowed = ['name', 'target', 'args', 'cwd', 'packageName', 'feedUrl', 'updateFolder', 'installerName', 'installerArgs', 'runHidden', 'runAsAdmin', 'startWithWindows', 'autoRestart', 'sendSettings', 'receiveSettings', 'githubRepo', 'version', 'stopSeconds'];
  const oldTarget = a.target, oldName = a.name;
  for (const k of allowed) if (k in patch) a[k] = typeof APP_DEFAULTS[k] === 'boolean' ? !!patch[k] : String(patch[k] ?? '').trim();
  for (const k of ['target', 'cwd', 'updateFolder']) a[k] = a[k].replace(/^"(.*)"$/, '$1'); // Explorer's "Copy as path" adds quotes
  if (!a.name) a.name = path.basename(a.target || '', path.extname(a.target || '')) || 'App'; // an empty name: the program's name
  if (a.name !== oldName) a.name = freeName(a.name, a);
  if (patch.updateFolder && a.updateFolder && !isDir(a.updateFolder)) noFolder(a.updateFolder);
  if ('feedUrl' in patch && a.feedUrl && !/^https:\/\//i.test(a.feedUrl)) { a.feedUrl = ''; errors.set(id, 'The update feed URL must start with https://'); }
  if ('githubRepo' in patch && a.githubRepo) { // "https://github.com/owner/repo" or "owner/repo.git" pasted: keep owner/repo
    const m = /^(?:https?:\/\/(?:www\.)?github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/*$/i.exec(a.githubRepo);
    if (m) {
      a.githubRepo = m[1];
      const lower = m[1].toLowerCase(), list = db.settings.hiddenRepos.split(',').filter(Boolean);
      if (list.includes(lower)) db.settings.hiddenRepos = list.filter(r => r !== lower).join(','); // added back by hand: no longer "removed"
    } else { errors.set(id, 'GitHub repo must look like owner/repo (for example SimonSohlberg/simbah-pc-optimizer).'); a.githubRepo = ''; }
  }
  if ('target' in patch && a.target !== oldTarget) { icons.delete(oldTarget); icons.delete(a.target); errors.delete(id); }
  save();
});
h('save-settings', patch => {
  if (!patch || typeof patch !== 'object') return;
  if (patch.syncLibrary) setImmediate(readSync);
  for (const k of Object.keys(SETTINGS_DEFAULTS)) if (k in patch) db.settings[k] = typeof SETTINGS_DEFAULTS[k] === 'boolean' ? !!patch[k] : String(patch[k] ?? '');
  db.settings.updateFolder = db.settings.updateFolder.trim().replace(/^"(.*)"$/, '$1');
  if (patch.updateFolder && !isDir(db.settings.updateFolder)) noFolder(db.settings.updateFolder);
  save();
  applyPerf();
  if ('fullScreen' in patch) applyFullScreen();
});
const PROGRAM_EXT = ['exe', 'py', 'pyw', 'bat', 'cmd', 'ps1', 'vbs', 'jar', 'lnk', 'url', 'appref-ms'];
// An app that is in the library but not on this PC (from GitHub, or from another PC), by one of its names: a program
// added by hand is that app then, never a second entry.
function awaited(...names) {
  const want = core.withAliases(names.map(norm));
  return db.apps.find(a => !(a.target && fs.existsSync(a.target)) && [a.name, a.registryName].some(n => n && want.has(norm(n))));
}
// Two apps with one name would share their status file, stop file and kept setups: the second becomes "Name 2".
function freeName(name, self = null) {
  const taken = n => db.apps.some(x => x !== self && folderName(x).toLowerCase() === folderName({ id: '', name: n }).toLowerCase());
  let n = name;
  for (let i = 2; taken(n); i++) n = `${name} ${i}`;
  return n;
}
// Adds a program by its path. Nothing is copied: the library only stores where the file already is.
function addProgram(file) {
  let target = file, args = '', cwd = '';
  if (/\.(exe|msi)$/i.test(file) && core.looksLikeSetup(file)) return null; // handled by handleFiles as a setup
  if (IS_WIN && /\.lnk$/i.test(file)) { // a shortcut: use the program it points to
    try { const l = shell.readShortcutLink(file); if (l.target && fs.existsSync(l.target)) { target = l.target; args = l.args || ''; cwd = l.cwd || ''; } } catch {}
  }
  if (path.resolve(target).toLowerCase() === process.execPath.toLowerCase()) { message({ type: 'info', message: 'That is Simbah Launcher itself.', detail: 'It does not need to be in its own library.' }); return null; }
  // already in the library: never a second entry. Python and the like are one program for many apps: there the script counts too.
  const same = db.apps.find(x => x.target && path.resolve(x.target).toLowerCase() === path.resolve(target).toLowerCase() && (!isInterpreter(target) || x.args === args));
  if (same) return same.id;
  const name = path.basename(file, path.extname(file)), known = awaited(name);
  const a = known || { ...APP_DEFAULTS, id: newId(), name: freeName(name), addedAt: Date.now() };
  Object.assign(a, { target, cwd, args: a.args || args, version: '', installedAt: known ? Date.now() : 0 });
  a.runAsAdmin = a.runAsAdmin || (/\.exe$/i.test(target) && core.exeNeedsAdmin(target));
  if (known) { errors.delete(a.id); setImmediate(() => checkUpdates(a.id, { feeds: false })); } else db.apps.push(a);
  save();
  return a.id;
}
h('add-file', async file => {
  if (file) return addProgram(file);
  const r = await dialog.showOpenDialog(parentWin(), { title: 'Choose programs, setup files or updates', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Programs, setups and updates', extensions: [...PROGRAM_EXT, 'msi', 'zip', 'dtupdate', 'update', 'json'] }, { name: 'All files', extensions: ['*'] }] });
  return r.canceled ? null : handleFiles(r.filePaths);
});
// Files dropped on the window. Update packages go to the app they belong to, setup files install a new app,
// everything else is added as a program. Returns the id to show.
// A drop takes programs, setups and updates. A picture, a document or a folder dropped by mistake would become a
// library entry on every PC (the Add files dialog still takes any file).
const DROP_EXT = new RegExp(`\\.(${[...PROGRAM_EXT, 'msi', 'zip', 'dtupdate', 'update', 'json'].join('|')})$`, 'i');
h('drop-files', paths => {
  const ok = (paths || []).filter(p => { try { return DROP_EXT.test(p) && fs.statSync(p).isFile(); } catch { return false; } });
  const skipped = (paths || []).filter(p => !ok.includes(p));
  if (skipped.length) message({ type: 'info', message: 'Not added: ' + skipped.map(p => path.basename(p)).join(', ').slice(0, 300), detail: 'Drop a program (.exe, .bat, .py, .lnk...), a setup (.exe, .msi, .zip), an update file or a library file (.json).' });
  return ok.length ? handleFiles(ok) : null;
});
async function handleFiles(paths) {
  let show = null;
  for (const f of paths) {
    if (/\.json$/i.test(f)) { await importLibrary(f); continue; } // a library file, never a program
    const info = /\.(dtupdate|update|zip)$/i.test(f) ? core.peekPackage(f) : null;
    if (info) {
      const a = db.apps.find(x => x.packageName && x.packageName.toLowerCase() === info.app.toLowerCase());
      if (a) { queueInstall(a.id, f); show = a.id; }
      else message({ type: 'info', message: `No app in the library uses "${info.app}" updates.`, detail: 'Drop the file on the app in the list to install it there.' });
    } else if (/\.(msi|zip)$/i.test(f) || (/\.exe$/i.test(f) && core.looksLikeSetup(f))) {
      const file = path.basename(f), st = fs.statSync(f);
      if (norm(file).includes('simbahlaunchersetup')) { await ownSetup(f, st); continue; }
      // a setup of an app in the library: installed there (first install, or another version), never as a second app
      const base = core.setupBaseName(file), mine = (base && db.apps.find(a => core.setupBaseName(a.installerName || a.name) === base)) || db.apps.find(a => appNames(a).isOurs(file));
      if (mine) {
        const v = setupVersion(f, st), here = mine.target && fs.existsSync(mine.target);
        if (!here || (v && mine.version && core.compareVersions(v, mine.version) !== 0)) queueInstall(mine.id, f);
        show = mine.id; continue;
      }
      // if its app is already installed, add that app (nothing is installed again)
      const p = programForSetup(await installedPrograms(), f);
      const found = p ? [{ ...p, exe: findExe(p), setupName: path.basename(f).replace(/\.(exe|msi|zip)$/i, '') }] : await installNew(f);
      if (found && found.length) { const nid = await importProgram(found[0]); if (nid) { if (!p) await keepSetup(findApp(nid), f); show = nid; } }
    } else show = addProgram(f) || show;
  }
  return show;
}
// The launcher's own setup, dropped or picked: its update, never an app in the library.
async function ownSetup(file, st) {
  const v = setupVersion(file, st);
  if (launcherUpdating) return;
  if (!v || core.compareVersions(v, app.getVersion()) <= 0) return message({ type: 'info', message: `You have Simbah Launcher ${app.getVersion()} already.`, detail: `This setup is ${v ? 'version ' + v : 'not a newer version'}. To repair the launcher, close it and run the setup itself.` });
  launcherUpdate = { version: v, file };
  push();
  return updateLauncher();
}
h('install-new', async () => {
  const r = await dialog.showOpenDialog(parentWin(), { title: 'Choose the setup file', properties: ['openFile'],
    filters: [{ name: 'Installers', extensions: ['exe', 'msi', 'zip'] }] });
  return r.canceled ? null : installNew(r.filePaths[0]);
});
async function installNew(setupFile) {
  if (launcherUpdating || quitting) { if (!quitting) message({ type: 'info', message: 'Not started', detail: LAUNCHER_BUSY }); return null; }
  if (busy.has('new')) { message({ type: 'info', message: 'A setup is still installing.', detail: 'Start the next one when it is done.' }); return null; } // two setups at once: MSI 1618, and a mixed-up "which app" list
  let cls;
  try {
    setBusy('new', 'Installing', null, active ? `Waiting for ${appName(active)} to finish...` : 'Installing...'); // from here on the queue waits (see pump)
    push();
    while (active) await new Promise(r => setTimeout(r, 500));
    if (quitting) return null;
    cls = classify(setupFile);
    if (cls.kind !== 'installer') throw new Error('This is an update package. Add the app first, then install the update on it.');
    const before = new Set((await installedPrograms(true)).map(p => p.key + '|' + p.version));
    await runInstaller(cls.file, core.silentArgs(cls.file), (pct, text, secs, held) => setBusy('new', 'Installing', pct, text, held || secs > STUCK_SECS ? { canStop: true, held } : null), 0, 'new');
    setBusy('new', 'Finding the installed app', null);
    const after = await installedPrograms(true);
    let found = after.filter(p => !before.has(p.key + '|' + p.version));
    if (!found.length) { const p = programForSetup(after, setupFile); if (p) found = [p]; } // same version was already installed
    const setupName = path.basename(setupFile).replace(/\.(exe|msi|zip)$/i, '').replace(/\s*\(\d+\)$/, '').replace(/[-_ .]*v?\d+(\.\d+)*$/i, '');
    return found.map(p => ({ ...p, exe: findExe(p), setupName }));
  } catch (e) {
    message({ type: 'error', message: 'Install failed', detail: core.friendlyError(e) });
    return null;
  } finally { setBusy('new', null); if (cls) cls.cleanup(); push(); }
}
h('list-installed', async () => (await installedPrograms(true)).filter(p => p.name !== 'Simbah Launcher').sort((x, y) => x.name.localeCompare(y.name)));
h('import-program', p => importProgram(p));
async function importProgram(p) {
  let exe = p.exe || findExe(p); // looked up only for the one that was picked: for all of them it took seconds
  if (exe && (!fs.existsSync(exe) || core.looksLikeSetup(exe, p.uninstallString))) exe = '';
  if (!exe) {
    const r = await dialog.showOpenDialog(parentWin(), { title: `Which program starts ${p.name}?`, defaultPath: p.installLocation || undefined, properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe'] }] });
    if (r.canceled) return null;
    exe = r.filePaths[0];
  }
  const existing = db.apps.find(a => a.target && fs.existsSync(a.target) && (a.uninstallKey === p.key || a.target.toLowerCase() === exe.toLowerCase()));
  if (existing) return existing.id;
  const known = db.apps.find(a => a.uninstallKey === p.key) || awaited(p.name, core.setupBaseName(p.setupName));
  const a = known || { ...APP_DEFAULTS, id: newId(), name: freeName(p.name), addedAt: Date.now() };
  Object.assign(a, { target: exe, cwd: '', version: p.version || '', uninstallKey: p.key, uninstallString: p.uninstallString || '', registryName: p.name });
  if (p.setupName) { a.installerName = a.installerName || String(p.setupName); a.installedAt = Date.now(); }
  a.runAsAdmin = a.runAsAdmin || core.exeNeedsAdmin(exe);
  if (known) { errors.delete(a.id); installable.delete(a.id); } else db.apps.push(a);
  save();
  return a.id;
}
h('pick-path', async (kind, start) => {
  const r = await dialog.showOpenDialog(parentWin(), { defaultPath: start || undefined, properties: [kind === 'folder' ? 'openDirectory' : 'openFile'] });
  return r.canceled ? null : r.filePaths[0];
});
h('github-token', t => {
  if (String(t || '').trim()) return saveToken(String(t).trim());
  fs.rmSync(tokenFile(), { force: true }); tokenNow = ''; githubError = ''; push(); return { ok: true };
});
// "Paste and save": the launcher reads the copied token itself, so it is never shown on the screen.
h('paste-token', async () => {
  const t = core.findToken(await clipboard.readText()); // a promise since Electron 45
  return t ? saveToken(t) : { ok: false, error: 'No GitHub token is copied. On GitHub, click the copy button next to the new token, then click here again.' };
});
// Opens GitHub's "new token" page with everything it can fill in: name, owner, read-only access, the longest time.
h('new-token-page', () => shell.openExternal(`https://github.com/settings/personal-access-tokens/new?name=Simbah+Launcher&description=Lets+Simbah+Launcher+download+my+apps+(read+only)&target_name=${GH_OWNER}&expires_in=366&contents=read`));
async function saveToken(t) {
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'Windows cannot encrypt the token on this PC.' };
  const res = await fetchT(GH_API + '/user/repos?per_page=100&affiliation=owner', { headers: ghHeaders(t), cache: 'no-store' }, 20000).catch(() => null);
  if (!res) return { ok: false, error: 'No connection to GitHub. The token was not saved; try again.' };
  if (res.status === 401) return { ok: false, error: 'GitHub says this token is invalid or expired.' };
  if (!res.ok) return { ok: false, error: `GitHub answered HTTP ${res.status}. The token was not saved; try again in a moment.` };
  const repos = await res.json().catch(() => []), locked = Array.isArray(repos) ? repos.filter(x => x && x.private).length : 0;
  try { fs.writeFileSync(tokenFile(), safeStorage.encryptString(t)); } catch (e) { return { ok: false, error: 'The token could not be saved. ' + core.friendlyError(e) }; }
  tokenNow = t;
  githubError = '';
  ghReposAt = 0; // the apps it opens show up at once, not within the hour
  push();
  setTimeout(() => checkUpdates(null), 200);
  // GitHub's page starts at "Public repositories": such a token works, but opens none of the private apps
  return { ok: true, note: locked ? `Token works: it opens ${locked} private repo${locked > 1 ? 's' : ''}. Saved encrypted on this PC.`
    : 'Token saved, but it opens no private repos. If your apps are private: edit the token on GitHub and set "Repository access" to "All repositories".', warn: !locked };
}

// ---------- library file (.json) for another PC ----------
let lastExport = '';
h('export-library', async password => {
  password = String(password || '');
  if (password && password.length < 8) return { error: 'Use at least 8 characters.' };
  const r = await showSave({ title: 'Save the library file', defaultPath: path.join(app.getPath('desktop'), `Simbah Launcher library ${new Date().toISOString().slice(0, 10)}.json`), filters: [{ name: 'Library file', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return null;
  const { apps, settings } = core.portableLibrary(db.apps, [], db.settings, SYNC_SETTINGS), token = password && githubToken();
  try {
    core.writeFileAtomic(r.filePath, JSON.stringify({ app: 'Simbah Launcher', type: 'library', version: app.getVersion(), exported: new Date().toISOString(), apps, settings, ...(token && { token: core.lockText(token, password) }) }, null, 2));
  } catch (e) { return { error: 'The file could not be saved: ' + core.friendlyError(e) }; }
  lastExport = r.filePath;
  return { file: r.filePath, apps: apps.length, token: !!token };
});
const showSave = opts => (parentWin() ? dialog.showSaveDialog(parentWin(), opts) : dialog.showSaveDialog(opts));
h('import-library', async () => {
  const r = await dialog.showOpenDialog(parentWin(), { title: 'Choose the library file', defaultPath: app.getPath('downloads'), properties: ['openFile'], filters: [{ name: 'Library file', extensions: ['json'] }] });
  if (!r.canceled) await importLibrary(r.filePaths[0]);
});
// Every way in ends here: the Import button, a .json dropped on the window, or one picked under + Add.
let lockedToken = null; // the token of the last imported file, until its password is typed
async function importLibrary(file) {
  let lib;
  try {
    if (fs.statSync(file).size > 50 * 1048576) throw new Error('This file is too large to be a library file.');
    lib = core.parseLibraryFile(fs.readFileSync(file, 'utf8'), APP_DEFAULTS, Object.fromEntries(SYNC_SETTINGS.map(k => [k, SETTINGS_DEFAULTS[k]])));
    if (!lib.apps.length && !lib.token) throw new Error('There are no apps in this library file.');
  } catch (e) { message({ type: 'info', message: 'Not imported: ' + path.basename(file), detail: core.friendlyError(e) }); return; }
  const names = lib.apps.map(a => a.name);
  if (!(await ask(`Import ${names.length} app${names.length === 1 ? '' : 's'} into your library?`,
    names.slice(0, 20).join('\n') + (names.length > 20 ? `\n...and ${names.length - 20} more` : '') +
    '\n\nThe launcher settings and the settings of these apps come from the file. Apps that are only on this PC stay. Import only a file you made yourself.', ['Import', 'Cancel']))) return;
  const hidden = db.settings.hiddenRepos, cleared = db.settings.hiddenReposCleared;
  const r = core.importLibrary(db, lib, APP_DEFAULTS, newId);
  db.apps = r.apps;
  for (const k of SYNC_SETTINGS) if (k in r.settings) db.settings[k] = r.settings[k];
  // removed GitHub apps stay removed, except the ones that come with the file
  const back = new Set(lib.apps.map(a => (a.githubRepo || '').toLowerCase()));
  Object.assign(db.settings, { hiddenReposCleared: cleared, hiddenRepos: [...new Set([hidden, lib.settings.hiddenRepos].join(',').split(',').filter(x => x && !back.has(x)))].join(',') });
  dropRetired(); renameApps(); dedupeApps();
  save(); applyPerf();
  lockedToken = lib.token;
  ghReposAt = 0;
  checkUpdates(); // finds the apps on this PC, or their setups on GitHub (Install)
  showWindow();
  win.webContents.send('imported', { added: r.added.length, updated: r.updated.length, token: !!lib.token && (!githubToken() || !!githubError) });
}
h('unlock-token', async password => {
  const t = lockedToken && core.unlockText(lockedToken, String(password || ''));
  if (!t) return { ok: false, error: 'Wrong password. Type the one you chose when you exported the file.' };
  const r = await saveToken(t);
  if (r.ok) lockedToken = null;
  return r;
});
// Shows a file in Explorer: only the three the page knows by name, never a path from the page.
h('show-file', which => {
  const f = { exported: lastExport, sync: syncOn() ? syncFile() : '', library: dataFile() }[which];
  if (f && fs.existsSync(f)) shell.showItemInFolder(f);
});
h('clean-old', id => cleanOld(id || null));
h('open-launcher-log', () => (fs.existsSync(logPath()) ? shell.openPath(logPath()) : message({ type: 'info', message: 'There is no log yet.' })));
const openLog = id => { // what the app printed the last time the launcher started it
  const a = findApp(id);
  if (!a) return;
  if (fs.existsSync(logFile(a))) return openPath(id, logFile(a));
  errors.set(id, 'No log yet: the launcher keeps one for each app it starts (what the app prints).'); push();
};
h('open-log', openLog);
const openFolder = id => { const a = findApp(id); if (a?.target || a?.cwd) return openPath(id, installDir(a)); };
h('open-folder', openFolder);
async function removeApp(id) {
  const a = findApp(id);
  if (!a || !(await ask(`Remove ${a.name} from the library?`, 'The program itself stays installed.', ['Remove', 'Cancel']))) return false;
  if (busy.has(id) || active === id) { errors.set(id, 'It is installing or updating. Remove it when that is done.'); push(); return false; }
  if (running.has(id) || external.has(id)) { // else it keeps running with no Stop button anywhere, and Quit would not close it
    await stop(id);
    if (running.has(id) || external.has(id)) { errors.set(id, 'Stop it first, then remove it.'); push(); return false; }
  }
  queueAction(id, 'remove'); // a waiting update must not run for an app that is gone
  if (a.githubRepo) db.settings.hiddenRepos = [...new Set([...db.settings.hiddenRepos.split(',').filter(Boolean), a.githubRepo.toLowerCase()])].join(',');
  db.apps = db.apps.filter(x => x.id !== id); db.deleted.push(id); updates.delete(id); errors.delete(id); save();
  return true;
}
h('remove-app', removeApp);
async function uninstallApp(id) {
  const a = findApp(id);
  if (!a || !a.uninstallString || busy.has(id) || active === id) return false; // never while it installs or updates
  if (launcherUpdating) { errors.set(id, LAUNCHER_BUSY); push(); return false; }
  if (!(await ask(`Uninstall ${a.name}?`, 'The program and its older versions are removed from this computer. It stays in your library with an Install button and the same settings.', ['Uninstall', 'Cancel'], 'warning'))) return false;
  if (running.has(id) || external.has(id)) await stop(id);
  if (running.has(id) || external.has(id)) { errors.set(id, `${a.name} is still running. Close it, then uninstall.`); push(); return false; } // never uninstall a running app
  if (busy.has(id) || active === id) return false; // an install started while the question was open
  queueAction(id, 'remove'); // a waiting update of an app that is going away
  setBusy(id, 'Uninstalling', 0, 'Uninstalling...'); // at once: the launcher's own update waits for it (busy.lock)
  const me = { child: null, stopped: false };
  // an uninstaller reports nothing: after a while no fake percent, but what may be wrong, and "Stop" (it held every update for ever)
  const t0 = Date.now(), tick = setInterval(() => {
    const s = (Date.now() - t0) / 1000;
    if (s > HELD_SECS * 2 && me.child) setBusy(id, 'Uninstalling', null, `Not done after ${s < 90 ? Math.round(s) + ' s' : Math.round(s / 60) + ' min'}. If its window is open, finish there. An antivirus may also be holding it.`, { canStop: true });
    else setBusy(id, 'Uninstalling', Math.min(97, Math.round(100 * (1 - Math.exp(-s / 15)))), 'Uninstalling...');
  }, 500);
  let code = 0, still = true;
  try {
    // The quiet uninstall when the app has one: the user has just said yes here, no second question.
    const p = a.uninstallKey && (await installedPrograms(true)).find(x => x.key === a.uninstallKey);
    const line = (p && (p.quietUninstallString || p.uninstallString)) || a.uninstallString, cmd = core.quietUninstall(core.splitCommand(line));
    // Started like Explorer does, so an uninstaller that needs administrator rights gets its UAC prompt (cmd could not).
    me.child = IS_WIN && cmd ? startAndWait(cmd.file, cmd.args) : cp.spawn(line, { shell: true, windowsHide: true, detached: !IS_WIN });
    setupProcs.set(id, me);
    code = await new Promise(res => me.child.on('exit', c => res(c ?? 1)).on('error', () => res(9009)));
    // NSIS uninstallers copy themselves to %TEMP% and go on from there: wait until Windows no longer lists the app.
    const gone = async () => (a.uninstallKey ? !(await regKeyExists(a.uninstallKey)) : !(a.target && fs.existsSync(a.target)));
    still = !(await gone());
    for (let i = 0; still && !me.stopped && code !== 1223 && code !== 9009 && i < 60; i++) { await new Promise(r => setTimeout(r, 2000)); still = !(await gone()); }
  } finally { clearInterval(tick); setupProcs.delete(id); setBusy(id, null); }
  if (still) errors.set(id, me.stopped ? 'You stopped the uninstall. It may be half removed: Repair installs it again, or uninstall it from Windows Settings > Apps.' : code === 1223 ? 'Not uninstalled: administrator approval was declined.' : code === 9009 ? 'Not uninstalled: its uninstaller could not be started. Uninstall it from Windows Settings > Apps.'
    : `It is still installed${code ? ' (the uninstaller ended with code ' + code + ')' : ''}. If its uninstaller window is open, finish there; otherwise uninstall it from Windows Settings > Apps.`);
  if (!still) {
    // stays in the library (same settings) with Install; older versions go: update backups here, all but the newest kept setup
    rmFile(path.join(app.getPath('userData'), 'backups', id), { recursive: true });
    save();
    await checkUpdates(id, { feeds: false }); // finds the kept setup: Install
  }
  push();
  return !still;
}
h('uninstall-app', uninstallApp);
// Right-click on an app in the list (or the menu key): what its page can do, without opening it first.
function appMenu(id) {
  const a = findApp(id);
  if (!a) return [];
  const on = running.has(id) || external.has(id), here = !!a.target && fs.existsSync(a.target), free = !busy.has(id) && active !== id, u = updates.get(id);
  const item = (show, label, click, enabled = true) => (show ? [{ label, click, enabled }] : []), line = { type: 'separator' };
  return [
    ...item(on, 'Stop', () => stop(id), free),
    ...item(on && a.canRestart, 'Restart application', () => restart(id), free),
    ...item(!on && here, 'Launch', () => launch(id), free),
    ...item(!on && here && a.ultraStart, 'Ultra Start', () => launch(id, { ultra: true }), free),
    ...item(!here && installable.has(id), 'Install', () => queueInstall(id, installable.get(id)), free),
    ...item(!!u && here, `Update to ${u?.version}`, () => queueInstall(id), free), line,
    ...item(true, 'Check for updates', () => checkUpdates(id)),
    ...item(here, 'Open install folder', () => openFolder(id)),
    ...item(true, 'Open log', () => openLog(id)),
    ...item(true, 'Clean up old versions', () => cleanOld(id)), line,
    ...item(here, 'Repair...', () => repair(id), free),
    ...item(here && !!a.uninstallString, 'Uninstall...', () => uninstallApp(id), free),
    ...item(true, 'Remove from library...', () => removeApp(id), free),
  ];
}
h('app-menu', id => { const items = appMenu(id); if (items.length && parentWin()) Menu.buildFromTemplate(items).popup({ window: win }); });
// The smoke test (test/smoke/run.js) looks inside: only when it starts the launcher.
if (process.env.LAUNCHER_TEST) global.__launcher = { core, db: () => db, queue, busy, errors, installable, updates, running, external, appMenu, state: () => ({ active, launcherUpdating, quitting, stopReq, closingApps: !!closingApps }) };
