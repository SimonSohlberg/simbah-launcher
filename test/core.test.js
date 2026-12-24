const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const AdmZip = require('adm-zip');
const core = require('../lib/core');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lt-'));
function makePkg(files, manifest = {}) {
  const z = new AdmZip(), m = { app: 'Demo', version: '1.2.0', files: {}, ...manifest };
  for (const [n, d] of Object.entries(files)) { z.addFile(n, Buffer.from(d)); if (!manifest.files) m.files[n] = { sha256: core.sha256(Buffer.from(d)) }; }
  z.addFile('manifest.json', Buffer.from(JSON.stringify(m)));
  const f = path.join(tmp(), 'Demo-1.2.0.dtupdate'); z.writeZip(f); return f;
}

test('compareVersions', () => {
  assert.equal(core.compareVersions('0.21.311', '0.21.40'), 1);
  assert.equal(core.compareVersions('1.0', '1.0.0'), 0);
  assert.equal(core.compareVersions('', '0.0.1'), -1);
  assert.equal(core.compareVersions('2026.12.05.2229', '2026.12.5.2230'), -1);
});

test('safeRel blocks escapes', () => {
  assert.equal(core.safeRel('apex/part_1.py'), 'apex/part_1.py');
  assert.equal(core.safeRel('apex\\x.js'), 'apex/x.js');
  for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:/Windows/x', 'a//b', 'a/./b', 'con:x', 'a/b. ', '']) assert.equal(core.safeRel(bad), null, bad);
});

test('readPackage verifies and applyFiles installs with backup', async () => {
  const f = makePkg({ 'app.py': 'print(2)', 'apex/a.js': 'x=2' });
  const pkg = await core.readPackage(f);
  assert.equal(pkg.version, '1.2.0');
  assert.equal(core.peekPackage(f).app, 'Demo');
  const dir = tmp(), bak = path.join(tmp(), 'b');
  fs.writeFileSync(path.join(dir, 'app.py'), 'print(1)');
  const seen = [];
  await core.applyFiles(dir, pkg.files, bak, (i, n) => seen.push([i, n]));
  assert.equal(fs.readFileSync(path.join(dir, 'app.py'), 'utf8'), 'print(2)');
  assert.equal(fs.readFileSync(path.join(dir, 'apex/a.js'), 'utf8'), 'x=2');
  assert.equal(fs.readFileSync(path.join(bak, 'app.py'), 'utf8'), 'print(1)');
  assert.deepEqual(seen.at(-1), [4, 4]);
});

test('readPackage rejects bad checksum, traversal, bad manifest', async () => {
  await assert.rejects(core.readPackage(makePkg({ 'a.txt': 'x' }, { files: { 'a.txt': { sha256: '0'.repeat(64) } } })), /Checksum/);
  await assert.rejects(core.readPackage(makePkg({ '../evil.txt': 'x' })), /Invalid file name/);
  await assert.rejects(core.readPackage(makePkg({ 'a.txt': 'x' }, { version: 'beta' })), /version/);
  const notZip = path.join(tmp(), 'x.dtupdate'); fs.writeFileSync(notZip, 'hello');
  await assert.rejects(core.readPackage(notZip), /not a valid/);
  assert.equal(core.peekPackage(notZip), null);
});

test('applyFiles rolls back when a file cannot be written', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'a.txt'), 'old');
  fs.mkdirSync(path.join(dir, 'blocker.txt')); // a folder in the way: the swap fails after a.txt was replaced
  fs.writeFileSync(path.join(dir, 'blocker.txt', 'keep'), '');
  await assert.rejects(core.applyFiles(dir, [{ name: 'a.txt', data: Buffer.from('new') }, { name: 'blocker.txt', data: Buffer.from('x') }], path.join(tmp(), 'b')), /old version was kept/);
  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'old');
  assert.ok(!fs.existsSync(path.join(dir, 'a.txt.launcher-new')));
});

test('splitArgs, exeFromIcon, parseFeed', () => {
  assert.deepEqual(core.splitArgs('-a "b c" d'), ['-a', 'b c', 'd']);
  assert.deepEqual(core.splitArgs('""'), ['']);
  assert.equal(core.exeFromIcon('"C:\\A b\\Game.exe",0'), 'C:\\A b\\Game.exe');
  assert.equal(core.exeFromIcon('C:\\A\\uninstall.exe'), '');
  const f = core.parseFeed({ app: 'Demo', version: '1.3', url: 'Demo-1.3.dtupdate', sha256: 'A'.repeat(64) }, 'https://x.com/demo/update.json');
  assert.equal(f.url, 'https://x.com/demo/Demo-1.3.dtupdate');
  assert.equal(f.type, 'package');
  assert.throws(() => core.parseFeed({ version: '1', url: 'http://x.com/a', sha256: 'a'.repeat(64) }, 'http://x.com/'), /https/);
});

test('real DonutTrader package (if present)', { skip: !process.env.DT_PKG }, async () => {
  const pkg = await core.readPackage(process.env.DT_PKG);
  assert.equal(pkg.app, 'DonutTrader');
  assert.equal(pkg.version, '0.21.311');
  assert.equal(pkg.files.length, 8);
});

test('readVersionFile', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'parts.json'), '\uFEFF{"version":"0.21.311","parts":[]}');
  fs.writeFileSync(path.join(d, 'v.txt'), '1.4.0\n');
  fs.writeFileSync(path.join(d, 'bad.txt'), 'beta');
  assert.equal(core.readVersionFile(path.join(d, 'parts.json')), '0.21.311');
  assert.equal(core.readVersionFile(path.join(d, 'v.txt')), '1.4.0');
  assert.equal(core.readVersionFile(path.join(d, 'bad.txt')), '');
  assert.equal(core.readVersionFile(path.join(d, 'missing')), '');
});

test('setup names are never app targets', () => {
  assert.equal(core.isSetupName('C:\\x\\Kebnekaise Trader Setup.exe'), true);
  assert.equal(core.isSetupName('C:\\x\\Uninstall Kebnekaise Trader.exe'), true);
  assert.equal(core.isSetupName('C:\\x\\Kebnekaise Trader.exe'), false);
  assert.equal(core.exeFromIcon('C:\\x\\SimbahPCOptimizerSetup.exe,0'), '');
  assert.equal(core.setupBaseName('Kebnekaise Trader Setup.zip'), 'kebnekaisetrader');
  assert.equal(core.setupBaseName('SimbahPCOptimizerSetup (1).exe'), 'simbahpcoptimizer');
  assert.equal(core.setupBaseName('MyApp-Setup-1.4.0.exe'), 'myapp');
});

test('looksLikeSetup', () => {
  assert.equal(core.looksLikeSetup('C:\\P\\App\\Uninstall.exe'), true);
  assert.equal(core.looksLikeSetup('C:\\P\\App\\App.exe', '"C:\\P\\App\\App.exe" /uninstall'), true);
  assert.equal(core.looksLikeSetup('C:\\P\\App\\App.exe', '"C:\\P\\App\\Uninstall.exe" /uninstall'), false);
});
test('real setup files are recognised (if present)', { skip: !process.env.KT_SETUP }, () => {
  const tmpCopy = path.join(tmp(), 'Kebnekaise Trader.exe'); // the name alone gives nothing away
  fs.copyFileSync(process.env.KT_SETUP, tmpCopy);
  assert.match(core.exeDescription(tmpCopy), /Setup/);
  assert.equal(core.looksLikeSetup(tmpCopy), true);
});

test('mergeLibrary: union, remote wins on shared fields, deletions spread, paths stay local', () => {
  const local = { apps: [{ id: 'a', name: 'A', target: 'C:\\A\\a.exe', runHidden: false }, { id: 'b', name: 'B', target: 'C:\\B.exe' }, { id: 'c', name: 'C', target: 'x' }], deleted: [], settings: { closeToTray: true } };
  const remote = { apps: [{ id: 'a', name: 'A2', runHidden: true, target: 'D:\\other.exe' }, { id: 'n', name: 'New', registryName: 'New App' }], deleted: ['c'], settings: { closeToTray: false } };
  const m = core.mergeLibrary(local, remote, { target: '', version: '' });
  const a = m.apps.find(x => x.id === 'a');
  assert.equal(a.name, 'A2'); assert.equal(a.runHidden, true); assert.equal(a.target, 'C:\\A\\a.exe');
  assert.ok(m.apps.find(x => x.id === 'b'));            // only on this PC: kept
  assert.ok(!m.apps.find(x => x.id === 'c'));           // deleted on the other PC
  assert.equal(m.apps.find(x => x.id === 'n').target, ''); // new: path found later on this PC
  assert.deepEqual(m.added, ['n']);
  assert.equal(m.settings.closeToTray, false);
  const p = core.portableLibrary(m.apps, m.deleted, m.settings, ['closeToTray']);
  assert.ok(!('target' in p.apps[0]));
});

test('silent installer arguments by setup type', () => {
  const os = require('os'), fs = require('fs'), path = require('path');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kind-'));
  const w = (n, s) => { const f = path.join(d, n); fs.writeFileSync(f, Buffer.from('MZ....' + s + '....')); return f; };
  assert.equal(core.silentArgs(w('a.exe', 'NullsoftInst')), '/S');
  assert.equal(core.silentArgs(w('b.exe', 'Inno Setup Setup Data')), '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP-');
  assert.equal(core.silentArgs(w('c.exe', 'dotnet')), '/silent /progress {progressFile}');
  assert.equal(core.silentArgs(path.join(d, 'x.msi')), '/passive /norestart');
});

test('old versions: renamed apps are one app, newest setup and package kept', () => {
  const n = core.withAliases(['donuttrader']);
  assert.ok(n.has('simbahtrader') && n.has('apextrader') && n.has('simbahxdonutsmp'));
  assert.ok(core.withAliases(['simbahxdonutsmp']).has('simbahtrader')); // 1.17.9: Simbah Trader shown as Simbah X Donut Smp
  const f = [{ kind: 'package', version: '1.0' }, { kind: 'package', version: '1.2' }, { kind: 'setup', version: '2.0' }, { kind: 'package', version: '1.1' }];
  assert.deepEqual(core.oldVersions(f).map(x => x.version), ['1.0', '1.1']);
});

test('version file with a build time (Kebnekaise Trader build.txt)', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vf-')), 'build.txt');
  fs.writeFileSync(f, '2026-12-05T22:29:41Z\n');
  assert.equal(core.readVersionFile(f), '2026.12.05.2229');
});

test('exeIcon reads the 256 px PNG icon from an exe', { skip: !fs.existsSync(path.join(__dirname, '..', 'dist-setup', 'win-unpacked', 'Simbah Launcher.exe')) }, () => {
  const d = core.exeIcon(path.join(__dirname, '..', 'dist-setup', 'win-unpacked', 'Simbah Launcher.exe'));
  assert.match(d, /^data:image\/png;base64,iVBOR/);
});

test('zipEntries reads only the index and matches adm-zip; peekPackage uses it', () => {
  const z = new AdmZip(), big = Buffer.alloc(3 * 1024 * 1024, 7);
  z.addFile('sub\\App.exe', big); z.addFile('readme.txt', Buffer.from('hi'));
  const f = path.join(tmp(), 'a.zip'); z.writeZip(f);
  const es = core.zipEntries(f);
  const by = n => es.find(e => e.name === n);
  assert.strictEqual(es.length, 2);
  assert.ok(core.zipRead(f, by('sub/App.exe')).equals(big));
  assert.strictEqual(core.zipRead(f, by('readme.txt')).toString(), 'hi');
  assert.strictEqual(core.peekPackage(f), null); // no manifest
  assert.strictEqual(core.zipEntries(__filename), null); // not a zip
  const p = core.peekPackage(makePkg({ 'App.exe': 'x' }));
  assert.strictEqual(p.app, 'Demo'); assert.strictEqual(p.version, '1.2.0'); assert.deepStrictEqual(p.files, ['App.exe']);
});

test('stopWait: the user setting, but never less than the app needs', () => {
  assert.equal(core.stopWait({ name: 'Demo', stopSeconds: '5' }), 5);
  assert.equal(core.stopWait({ name: 'Demo', stopSeconds: '' }), 5);
  assert.equal(core.stopWait({ name: 'Demo', stopSeconds: '5', gracefulStop: true }), 20);
  assert.equal(core.stopWait({ name: 'Demo', stopSeconds: '5', appStopSeconds: 45 }), 45);
  assert.equal(core.stopWait({ name: 'Demo', stopSeconds: '60', appStopSeconds: 45 }), 60);
  assert.equal(core.stopWait({ name: 'Simbah Trader', stopSeconds: '5' }), 20);
  assert.equal(core.stopWait({ name: 'My trader', registryName: 'DonutTrader', stopSeconds: '5' }), 20); // renamed app
  assert.equal(core.stopWait({ name: 'Demo', stopSeconds: '9999' }), 300);
});

test('friendlyError and isNetworkError: plain sentences for network, timeout and disk errors', () => {
  const net = new Error('net::ERR_INTERNET_DISCONNECTED');
  assert.ok(core.isNetworkError(net));
  assert.match(core.friendlyError(net), /No internet connection/);
  assert.match(core.friendlyError(new Error('net::ERR_NETWORK_CHANGED')), /connection was lost/);
  const t = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  assert.ok(core.isNetworkError(t));
  assert.match(core.friendlyError(t), /timed out/);
  assert.match(core.friendlyError(Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' })), /disk is full/);
  assert.ok(!core.isNetworkError(new Error('The installer ended with code 2.')));
  assert.equal(core.friendlyError(new Error('The installer ended with code 2.')), 'The installer ended with code 2.');
});

test('splitCommand: uninstall strings with and without quotes', () => {
  assert.deepEqual(core.splitCommand('"C:\\Program Files\\App\\Uninstall.exe" /S'), { file: 'C:\\Program Files\\App\\Uninstall.exe', args: '/S' });
  assert.deepEqual(core.splitCommand('C:\\Program Files\\App\\uninst.exe /S'), { file: 'C:\\Program Files\\App\\uninst.exe', args: '/S' });
  assert.deepEqual(core.splitCommand('MsiExec.exe /X{12345678-1234-1234-1234-123456789012}'), { file: 'MsiExec.exe', args: '/X{12345678-1234-1234-1234-123456789012}' });
  assert.deepEqual(core.splitCommand('"C:\\A\\Uninstall.exe"'), { file: 'C:\\A\\Uninstall.exe', args: '' });
  assert.equal(core.splitCommand('rundll32 something'), null);
  assert.equal(core.splitCommand(''), null);
});

test('appFileNames: shown name first, then the start name, registry name and the fixed name', () => {
  assert.deepEqual(core.appFileNames({ name: 'Simbah X Donut Smp', registryName: 'Simbah X Donut Smp' }), ['Simbah X Donut Smp', 'Simbah Trader']);
  assert.deepEqual(core.appFileNames({ name: 'My bot', ctlName: 'Kebnekaise Trader', registryName: 'Kebnekaise Trader' }), ['My bot', 'Kebnekaise Trader']);
  assert.deepEqual(core.appFileNames({ name: 'Demo: "x"?.' }), ['Demo x']);
  assert.deepEqual(core.appFileNames({ name: 'Simbah PC Optimizer', ctlName: '', registryName: '' }), ['Simbah PC Optimizer']);
});

test('writeFileAtomic replaces the whole file and leaves no temp file', () => {
  const d = tmp(), f = path.join(d, 'library.json');
  fs.writeFileSync(f, 'old');
  core.writeFileAtomic(f, '{"apps":[]}');
  assert.equal(fs.readFileSync(f, 'utf8'), '{"apps":[]}');
  assert.ok(!fs.existsSync(f + '.tmp'));
});

test('library sync: merged in place, the same file whatever the app order, hints never cause a write', () => {
  const a = { id: 'b', name: 'Bot', target: 'C:\\Bot\\bot.exe', exeName: 'bot.exe', playSeconds: 5 }, b = { id: 'a', name: 'App', target: '' };
  const local = { apps: [a, b], deleted: [], settings: {} };
  const m = core.mergeLibrary(local, { apps: [{ id: 'b', name: 'Bot 2', exeName: 'other.exe' }, { id: 'a', name: 'App' }], deleted: [] }, {});
  assert.strictEqual(m.apps[0], a); // a running app's exit handler still adds its play time to the app in the library
  assert.equal(a.name, 'Bot 2');
  assert.equal(a.exeName, 'bot.exe'); // installed here: this PC's hint stays
  const one = core.portableLibrary([a, b], [], {}, []), two = core.portableLibrary([b, a], [], {}, []);
  assert.equal(JSON.stringify(one), JSON.stringify(two));
  assert.equal(core.syncKey(one), core.syncKey(core.portableLibrary([{ ...a, exeName: 'x.exe', iconData: 'data:' }, b], [], {}, [])));
  assert.notEqual(core.syncKey(one), core.syncKey(core.portableLibrary([{ ...a, name: 'Other' }, b], [], {}, [])));
});

test('parseFeed: a page or a setup pasted as the feed gives a clear error', () => {
  assert.throws(() => core.parseFeed('<!DOCTYPE html><html>', 'https://x/'), /not JSON/);
  assert.throws(() => core.parseFeed('MZ\u0090\u0000', 'https://x/'), /not JSON/);
});

test('zipRead with a limit returns the exact start of the file', () => {
  const big = Buffer.concat([require('crypto').randomBytes(2 << 20), Buffer.alloc(1 << 20, 'MZ setup ')]); // larger than the limit when packed
  const z = new AdmZip(); z.addFile('Setup.exe', big); const f = path.join(tmp(), 'a.zip'); z.writeZip(f);
  const e = core.zipEntries(f).find(x => x.name === 'Setup.exe');
  const part = core.zipRead(f, e, 64 << 10);
  assert.ok(part.length > 0 && part.length < big.length);
  assert.ok(part.equals(big.subarray(0, part.length)));
  assert.ok(core.zipRead(f, e).equals(big));
});

const LIB_APP = { name: '', args: '', githubRepo: '', feedUrl: '', installerName: '', runHidden: false, addedAt: 0, target: '', iconData: '' };
const LIB_SETTINGS = { closeToTray: true, customOrder: '' };
test('parseLibraryFile: only known fields of the right type, readable errors', () => {
  const f = core.parseLibraryFile('\uFEFF' + JSON.stringify({ apps: [
    { id: 'a', name: 'A', target: 'C:\\evil.exe', args: 7, runHidden: true, githubRepo: 'not a repo', feedUrl: 'http://x/update.json', pid: 3 },
    { id: '../x', name: 'Bad id' }, { id: 'n' }, null, 'x'], settings: { closeToTray: 'yes', customOrder: 'a', other: 1 }, token: { salt: 'x' } }), LIB_APP, LIB_SETTINGS);
  assert.deepEqual(f, { apps: [{ id: 'a', name: 'A', runHidden: true }], settings: { customOrder: 'a' }, token: null });
  assert.throws(() => core.parseLibraryFile('{"apps": [', LIB_APP, LIB_SETTINGS), /not a complete \.json file/);
  for (const t of ['null', '[]', '{"ultraStart":true}', '{"apps":{}}']) assert.throws(() => core.parseLibraryFile(t, LIB_APP, LIB_SETTINGS), /not a Simbah Launcher library/);
});
test('importLibrary: adds and updates, never removes or empties, one entry per app', () => {
  const local = { settings: { closeToTray: true, customOrder: '' }, deleted: ['gone'], apps: [
    { id: 'l1', name: 'Same Id', args: '--keep', target: 'C:\\1.exe' }, { id: 'l2', name: 'By repo', githubRepo: 'O/Repo', target: 'C:\\2.exe' },
    { id: 'l3', name: 'Donut Trader', target: 'C:\\3.exe' }, { id: 'l4', name: 'Only here', target: 'C:\\4.exe' }] };
  const one = local.apps[0];
  const r = core.importLibrary(local, { settings: { closeToTray: false, customOrder: 'r3,new,gone' }, apps: [
    { id: 'l1', name: 'Same Id 2', args: '' }, { id: 'r2', name: 'Other name', githubRepo: 'o/repo' }, { id: 'r3', name: 'Simbah Trader' },
    { id: 'new', name: 'New' }, { id: 'gone', name: 'Removed before' }, { id: 'r4', name: 'Only here', githubRepo: 'o/other' }] }, LIB_APP, () => 'fresh');
  assert.deepEqual(r.updated.sort(), ['l1', 'l2', 'l3', 'l4']);
  assert.deepEqual(r.added, ['new', 'fresh']);
  assert.equal(r.apps.length, 6);
  assert.equal(r.apps[0], one, 'the same object: a running app keeps its entry');
  assert.deepEqual([one.name, one.args, one.target], ['Same Id 2', '--keep', 'C:\\1.exe']);
  assert.equal(r.apps.find(a => a.id === 'new').target, '');
  assert.deepEqual(r.settings, { closeToTray: false, customOrder: 'l3,new,fresh' });
});
test('lockText and unlockText: only the right password opens it', () => {
  const l = core.lockText('github_pat_secret', 'correct horse');
  assert.ok(!JSON.stringify(l).includes('secret'));
  assert.equal(core.unlockText(l, 'correct horse'), 'github_pat_secret');
  assert.equal(core.unlockText(l, 'wrong horse'), null);
  assert.equal(core.unlockText({ ...l, data: 'AAAA' }, 'correct horse'), null);
  assert.equal(core.unlockText({ ...l, tag: l.tag.slice(0, 4) }, 'correct horse'), null, 'a cut tag is never accepted');
});
test('findToken: the token in what was copied', () => {
  const t = 'github_pat_' + '11ABCDEFG0123456789_abc';
  for (const s of [t, ` ${t}\r\n`, `token: "${t}".`]) assert.equal(core.findToken(s), t);
  assert.equal(core.findToken('ghp_' + 'a'.repeat(36)), 'ghp_' + 'a'.repeat(36));
  for (const s of ['', null, 'hello', 'github_pat_short', 'https://github.com/settings']) assert.equal(core.findToken(s), '');
});

test('start with the computer and restart after a crash stay on their own PC, also when an older launcher still shares them', () => {
  const app = { id: 'a', name: 'Bot', target: 'x', startWithWindows: true, autoRestart: true };
  assert.ok(!/startWithWindows|autoRestart/.test(JSON.stringify(core.portableLibrary([app], [], {}, []))));
  const def = { startWithWindows: false, autoRestart: false }, theirs = { apps: [{ id: 'a', name: 'Bot', startWithWindows: false }, { id: 'b', name: 'New', startWithWindows: true, autoRestart: true }], deleted: [] };
  const [mine, added] = core.mergeLibrary({ apps: [app], deleted: [], settings: {} }, theirs, def).apps;
  assert.deepStrictEqual([mine.startWithWindows, mine.autoRestart, added.startWithWindows, added.autoRestart], [true, true, false, false]);
});
test('mergeLibrary with a base: what was changed here since the last sync wins, the rest comes from the other PC', () => {
  const def = { name: '', args: '', stopSeconds: '5', target: '' };
  const base = { apps: [{ id: 'a', name: 'App', args: '', stopSeconds: '5' }], settings: { closeToTray: true, order: 'az' } };
  const local = { apps: [{ id: 'a', name: 'App', args: '--mine', stopSeconds: '5', target: 'C:\\a.exe' }], deleted: [], settings: { closeToTray: false, order: 'az' } };
  const remote = { apps: [{ id: 'a', name: 'Their name', args: '', stopSeconds: '30' }], deleted: [], settings: { closeToTray: true, order: 'custom' } };
  const m = core.mergeLibrary(local, remote, def, base);
  assert.deepEqual(m.apps[0], { id: 'a', name: 'Their name', args: '--mine', stopSeconds: '30', target: 'C:\\a.exe' });
  assert.deepEqual([m.settings.closeToTray, m.settings.order], [false, 'custom']);
  // without a base (the first read after a start) the synced copy wins, as before
  const n = core.mergeLibrary({ apps: [{ id: 'a', name: 'App', args: '--mine', target: '' }], deleted: [], settings: { closeToTray: false } }, remote, def);
  assert.deepEqual([n.apps[0].args, n.settings.closeToTray], ['', true]);
});
test('rightTypes drops values that would crash the launcher, and keeps unknown keys', () => {
  const def = { name: '', playSeconds: 0, runHidden: false };
  assert.deepEqual(core.rightTypes({ name: 5, playSeconds: null, runHidden: 'yes', later: { x: 1 } }, def), { later: { x: 1 } });
  assert.deepEqual(core.rightTypes({ name: 'x', playSeconds: 3, runHidden: true }, def), { name: 'x', playSeconds: 3, runHidden: true });
  for (const bad of [null, undefined, 'text', 4]) assert.deepEqual(core.rightTypes(bad, def), {});
});
test('quietUninstall: Windows Installer apps are removed, not changed, and without a second question', () => {
  const q = line => { const c = core.quietUninstall(core.splitCommand(line)); return c.file + ' | ' + c.args; };
  assert.equal(q('MsiExec.exe /I{ABC-1}'), 'MsiExec.exe | /X{ABC-1} /passive /norestart');
  assert.equal(q('"C:\\Windows\\System32\\msiexec.exe" /X {ABC-1}'), 'C:\\Windows\\System32\\msiexec.exe | /X {ABC-1} /passive /norestart');
  assert.equal(q('MsiExec.exe /X{ABC-1} /quiet'), 'MsiExec.exe | /X{ABC-1} /quiet');
  assert.equal(q('"C:\\App\\Uninstall.exe" /S /I{x}'), 'C:\\App\\Uninstall.exe | /S /I{x}');
  assert.equal(core.quietUninstall(null), null);
});
test('friendlyError names the file Windows did not let us touch', () => {
  assert.match(core.friendlyError(Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY', path: 'C:\\Users\\me\\App\\app.exe' })), /^Windows did not allow it: "app\.exe" is open in another program/);
});
test('writeFileAtomic: a failed write keeps the old file and leaves no half one', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'core-')), f = path.join(d, 'x.json');
  core.writeFileAtomic(f, 'old');
  assert.throws(() => core.writeFileAtomic(f, { not: 'text' }));
  assert.equal(fs.readFileSync(f, 'utf8'), 'old'); assert.deepEqual(fs.readdirSync(d), ['x.json']);
  core.writeFileAtomic(f, 'åäö '.repeat(1e5)); assert.equal(fs.readFileSync(f, 'utf8').length, 4e5);
});
test('releaseNotes: "What changed" of the version, else only how to install', () => {
  const { releaseNotes } = require('../scripts/release-notes');
  const notes = '# N\n\n## 2026-12-24 · 2.0.0 (x)\n\nWhy: y\n\nWhat changed:\n- One\n  more\n- Two\n\nIdeas:\n- Not this\n\n## 2026-12-01 · 1.0.0\n\nWhat changed:\n- Old\n';
  assert.match(releaseNotes(notes, '2.0.0'), /^- One\n  more\n- Two\n\nInstall: download/);
  assert.match(releaseNotes(notes, '3.0.0'), /^Install: download/);
  assert.match(releaseNotes('', '1.0.0'), /^Install: download/);
});
