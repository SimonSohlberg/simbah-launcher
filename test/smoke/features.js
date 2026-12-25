// Second smoke test (see run.js for how to start it; the two can run at the same time): full screen and window, the
// GitHub token, the library file (.json) from one PC to another, OneDrive sync, update packages and uninstall.
// Two launchers with their own data folders stand for two PCs.
const cp = require('child_process'), http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const assert = require('assert');
const AdmZip = require('adm-zip');

const { IS_WIN, sleep, until, suite } = require('./lib');
const { tmp, check, startPc, errorsSeen, finish } = suite('features', () => `http://127.0.0.1:${port}`);
const TOKEN = 'github_pat_' + '11TESTTEST0123456789_testtoken'; // not a real one: the fake GitHub below accepts it
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

let privateRepos = 2, port = 0, tokenDead = false;
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname, json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  const auth = req.headers.authorization || '';
  if (auth && (tokenDead || auth !== 'Bearer ' + TOKEN)) return json({ message: 'Bad credentials' }, 401);
  if (p === '/user/repos') return json(Array.from({ length: privateRepos }, (_, i) => ({ full_name: 'SimonSohlberg/secret-app-' + i, name: 'secret-app-' + i, private: true })));
  if (p === '/users/SimonSohlberg/repos') return json([]);
  const m = /^\/repos\/SimonSohlberg\/secret-app-(\d)\/releases\/latest$/.exec(p);
  if (m && auth) return json({ tag_name: 'v1.0.0', assets: [{ name: `SecretApp${m[1]}Setup.exe`, url: `http://127.0.0.1:${port}/assets/${m[1]}`, size: 1 }] });
  json({}, 404);
});

const quiet = { guideSeen: true, checkUpdatesOnStart: false, syncLibrary: false };
const full = pc => pc.proc.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen());

// a program that runs until it is stopped, and its update package
const apps = path.join(tmp, 'apps'), exe = path.join(apps, IS_WIN ? 'tool.cmd' : 'tool.py');
const body = v => (IS_WIN ? `@echo version ${v}\r\n@ping -n 60 127.0.0.1 >nul\r\n` : `import time\nprint('version ${v}', flush=True)\ntime.sleep(60)\n`);
fs.mkdirSync(apps); fs.writeFileSync(exe, body(1));
function makePackage(file, version) {
  const zip = new AdmZip(), b = Buffer.from(body(version)), n = path.basename(exe);
  zip.addFile('manifest.json', Buffer.from(JSON.stringify({ app: 'Tool', version, notes: 'Better', files: { [n]: { sha256: sha(b) } } })));
  zip.addFile(n, b); zip.writeZip(file);
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r)); port = server.address().port;
  const lib = { settings: { ...quiet, minimizeOnLaunch: false, performanceAuto: 'cs2.exe' }, apps: [
    { id: 'tool', name: 'Tool', target: exe, version: '1.0', packageName: 'Tool', args: '--fast', autoRestart: true, addedAt: 1 },
    { id: 'zed', name: 'Zed', target: exe, version: '1.0', addedAt: 2, githubRepo: 'SimonSohlberg/zed' }] };
  let a = await startPc('pc-a', { lib });

  await check('starts in a normal window; F11, the button and Settings switch to full screen and back', async () => {
    assert.strictEqual(await full(a), false);
    await a.page.keyboard.press('F11');
    await until(() => full(a), 'full screen after F11');
    await until(() => a.page.evaluate(() => document.body.classList.contains('full')), 'the page to know');
    await sleep(700); await a.shot('fullscreen');
    const m = await a.page.evaluate(() => ({ w: innerWidth, h: innerHeight, sw: screen.width, sh: screen.height, scroll: document.documentElement.scrollHeight - innerHeight }));
    assert.ok(m.w === m.sw && m.h === m.sh && m.scroll <= 0, 'fills the whole screen: ' + JSON.stringify(m));
    const free = await a.page.evaluate(() => innerWidth - document.querySelector('#btn-settings').getBoundingClientRect().right);
    assert.ok(free >= 0 && free <= 20, 'Windows draws no window buttons in full screen, so no room is left for them: ' + free);
    await a.page.click('#btn-full');
    await until(async () => !(await full(a)), 'a window after the button'); await sleep(700);
    const o = await a.page.evaluate(() => { const c = navigator.windowControlsOverlay, r = document.querySelector('#btn-settings').getBoundingClientRect().right; return { on: !!c?.visible, free: c?.getTitlebarAreaRect().right || 0, r }; });
    assert.ok(!o.on || o.r <= o.free, 'window buttons cover the bar: ' + JSON.stringify(o));
    await a.page.click('#btn-settings');
    await a.page.click('label.toggle:has(#set-full)');
    await until(() => full(a), 'full screen after the switch in Settings');
    await a.page.keyboard.press('Escape'); // closes Settings only
    await sleep(300); assert.strictEqual(await full(a), true, 'Escape in Settings keeps full screen');
    await a.page.keyboard.press('Escape');
    await until(async () => !(await full(a)), 'a window after Escape');
  });
  await check('size, place and full screen are the same after a restart; a place outside every screen is not used', async () => {
    await a.proc.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 60, y: 40, width: 1000, height: 650 }));
    await sleep(900);
    await a.page.keyboard.press('F11'); await until(() => full(a), 'full screen'); await sleep(900);
    await a.proc.close();
    a = await startPc('pc-a');
    await until(() => full(a), 'full screen after the restart');
    await a.page.keyboard.press('F11'); await until(async () => !(await full(a)), 'a window'); await sleep(900);
    const b = await a.proc.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
    assert.ok(Math.abs(b.width - 1000) <= 2 && Math.abs(b.height - 650) <= 2 && Math.abs(b.x - 60) <= 12 && Math.abs(b.y - 40) <= 40, 'the old window: ' + JSON.stringify(b));
    await a.proc.close();
    const f = path.join(a.data, 'library.json'), d = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.strictEqual(d.settings.fullScreen, false);
    d.window = { x: 9000, y: 9000, width: 1000, height: 650, maximized: false }; fs.writeFileSync(f, JSON.stringify(d));
    a = await startPc('pc-a');
    await until(() => a.proc.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), 'the window');
    const c = await a.proc.evaluate(({ BrowserWindow, screen }) => ({ b: BrowserWindow.getAllWindows()[0].getBounds(), s: screen.getPrimaryDisplay().bounds }));
    assert.ok(c.b.x < c.s.width - 200 && c.b.y < c.s.height - 44, 'on the screen: ' + JSON.stringify(c));
  });
  await check('after its own update the launcher comes back as it was: open (also with "Start in the tray" on), minimized or in the tray', async () => {
    const how = () => a.proc.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return w.isMinimized() ? 'minimized' : w.isVisible() ? 'open' : 'tray'; });
    const lib = path.join(a.data, 'library.json'), flags = ['self-update.flag', 'start-hidden.flag'].map(n => path.join(a.data, n));
    const restart = async (startMinimized, maximized, ...write) => { // write: what the setup and the closed launcher left (null: nothing)
      await a.proc.close();
      const d = JSON.parse(fs.readFileSync(lib, 'utf8')); d.settings.startMinimized = startMinimized; d.window = { x: 60, y: 40, width: 1000, height: 650, maximized }; fs.writeFileSync(lib, JSON.stringify(d));
      write.forEach((t, i) => t == null || fs.writeFileSync(flags[i], t));
      a = await startPc('pc-a'); await sleep(1500);
      assert.deepStrictEqual(flags.filter(f => fs.existsSync(f)), [], 'the flags are used once');
      return how();
    };
    assert.strictEqual(await restart(true, false), 'tray', 'a normal start');
    assert.strictEqual(await restart(true, false, '', ''), 'tray'); // ''  is what 1.20.1 and older write
    assert.strictEqual(await restart(true, false, ''), 'open');
    assert.strictEqual(await restart(false, true, '', 'minimized'), 'minimized', 'a window that was maximized before does not open by itself');
    await a.proc.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());
    await until(() => a.proc.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMaximized()), 'the maximized window');
    assert.strictEqual(await restart(false, false), 'open');
  });
  await check('GitHub token: opens the filled-in page, takes the copied token, says what it opens', async () => {
    await a.page.click('#btn-settings');
    await a.page.click('text=Create a token on GitHub');
    const u = new URL((await until(async () => (await a.t(() => global.__t.opened)).at(-1), 'the GitHub page')));
    assert.strictEqual(u.origin + u.pathname, 'https://github.com/settings/personal-access-tokens/new');
    assert.deepStrictEqual([u.searchParams.get('contents'), u.searchParams.get('target_name'), u.searchParams.get('expires_in')], ['read', 'SimonSohlberg', '366']);
    assert.ok(u.searchParams.get('name').length <= 40);
    const paste = async text => { await a.proc.evaluate(({ clipboard }, t) => clipboard.writeText(t), text); await sleep(300); await a.page.click('text=Paste and save'); };
    const msg = rx => until(async () => rx.test(await a.page.textContent('#modal-card')), String(rx));
    await paste('hello'); await msg(/No GitHub token is copied/);
    await paste('github_pat_' + 'wrongwrongwrongwrongwrong'); await msg(/invalid or expired/);
    assert.ok(!fs.existsSync(path.join(a.data, 'github-token.bin')), 'a wrong token is not saved');
    privateRepos = 0; await paste(` ${TOKEN}\n`); await msg(/opens no private repos/);
    privateRepos = 2; await paste(TOKEN); await msg(/opens 2 private repos/);
    await a.page.evaluate(() => { document.querySelector('#modal-card').scrollTop = 1e6; }); await a.shot('settings-token');
    const st = await a.state();
    assert.ok(st.github.token && !JSON.stringify(st).includes(TOKEN), 'the page only gets the masked token');
    assert.ok(!fs.readFileSync(path.join(a.data, 'library.json'), 'utf8').includes(TOKEN));
    await a.page.keyboard.press('Escape');
    await until(async () => (await a.state()).apps.some(x => x.name === 'Secret App 0'), 'its private apps in the library', 15000);
  });
  await check('a token GitHub no longer accepts shows a notice with a button, not only in Settings', async () => {
    tokenDead = true; await a.page.evaluate(() => window.api.checkUpdates());
    await until(() => a.page.isVisible('#notice'), 'the notice');
    assert.match(await a.page.textContent('#notice'), /invalid or expired.*Replace the token/);
    await a.shot('notice');
    await a.page.click('#notice-btn'); assert.ok(await a.page.isVisible('text=Paste and save')); await a.page.keyboard.press('Escape');
    tokenDead = false; await a.page.evaluate(() => window.api.checkUpdates());
    await until(async () => !(await a.page.isVisible('#notice')), 'the notice to go away');
  });

  const file = path.join(tmp, 'library.json');
  await check('Export writes the library with the token locked, and shows where it is', async () => {
    await a.page.evaluate(() => window.api.saveApp('tool', { stopSeconds: '9' }));
    await a.page.click('#btn-guide'); await a.page.click('text=Bring them over with a .json file...');
    await a.page.click('text=Take my GitHub token along');
    await a.page.fill('#modal-card input[type=password]', 'short'); await a.page.click('text=Export library...');
    assert.match(await a.page.textContent('#modal-card'), /at least 8 characters\./);
    await a.set({ save: file }); await a.page.fill('#modal-card input[type=password]', 'long enough 1'); await a.page.click('text=Export library...');
    await until(async () => /Saved 4 apps and the locked token in: /.test(await a.page.textContent('#modal-card')), 'the saved message');
    await a.shot('transfer');
    const text = fs.readFileSync(file, 'utf8'), d = JSON.parse(text);
    assert.ok(!text.includes(TOKEN) && !text.includes('long enough') && d.token.data, 'the token is locked');
    assert.ok(!text.includes(JSON.stringify(exe).slice(1, -1)) && !('fullScreen' in d.settings), 'no paths and no settings of this PC');
    await a.page.click('.msg >> text=Show the file');
    assert.deepStrictEqual(await a.t(() => global.__t.shown), [file]);
    await a.page.keyboard.press('Escape');
  });
  const b = await startPc('pc-b', { lib: { settings: { ...quiet, guideSeen: false }, deleted: ['zed'], apps: [{ id: 'mine', name: 'Only on B', target: exe, addedAt: 5 }] } });
  await check('a new PC opens the guide; Import brings apps, settings and (with the password) the token', async () => {
    await b.page.waitForSelector('text=Getting started');
    await b.shot('guide'); await b.page.click('text=Bring them over with a .json file...');
    await b.set({ open: file }); await b.page.click('text=Import library...');
    await b.page.waitForSelector('text=Library imported');
    assert.match(await b.page.textContent('#modal-card'), /4 new apps\./);
    await b.shot('imported');
    await b.page.fill('#modal-card input[type=password]', 'not the one'); await b.page.click('text=Unlock the token');
    await b.page.waitForSelector('text=Wrong password');
    await b.page.fill('#modal-card input[type=password]', 'long enough 1'); await b.page.keyboard.press('Enter');
    await b.page.waitForSelector('text=opens 2 private repos');
    await b.page.click('#modal-card >> text=Done');
    const s = await b.state(), tool = s.apps.find(x => x.name === 'Tool');
    assert.deepStrictEqual(s.apps.map(x => x.name).sort(), ['Only on B', 'Secret App 0', 'Secret App 1', 'Tool', 'Zed']);
    assert.deepStrictEqual([tool.args, tool.stopSeconds, tool.autoRestart, tool.target, tool.notInstalled], ['--fast', '9', false, '', true]);
    assert.deepStrictEqual([s.settings.performanceAuto, s.settings.guideSeen, !!s.github.token], ['cs2.exe', true, true]);
    await until(async () => (await b.app('Secret App 1')).installFile, 'Install for a private app', 15000);
  });
  await check('importing again (dropped on the window) changes nothing twice; other .json files say what they are', async () => {
    await b.page.evaluate(f => window.api.dropFiles([f]), file);
    await b.page.waitForSelector('text=4 already here'); await b.page.keyboard.press('Escape');
    assert.strictEqual((await b.state()).apps.length, 5);
    for (const [name, text, rx] of [['update.json', '{"version":"1"}', /not a Simbah Launcher library/], ['cut.json', '{"apps":[{"id"', /not a complete \.json/]]) {
      const f = path.join(tmp, name); fs.writeFileSync(f, text);
      await b.page.evaluate(([f, app]) => (app ? window.api.installUpdate(app, f) : window.api.dropFiles([f])), [f, name === 'cut.json' ? 'mine' : '']);
      assert.match(await until(async () => (await b.t(() => global.__t.asked)).map(q => q.detail).find(d => rx.test(d || '')), 'the message for ' + name), rx);
    }
    await b.set({ answer: 1 }); await b.page.evaluate(f => window.api.dropFiles([f]), file); // Cancel in the question
    assert.strictEqual(await b.page.isVisible('text=Library imported'), false);
    await b.set({ answer: 0 });
  });

  await check('sort, reverse, search and hide work and are kept', async () => {
    const names = () => a.page.$$eval('#app-list .row-name', els => els.map(e => e.textContent));
    await a.page.selectOption('#order', 'az');
    assert.deepStrictEqual(await names(), ['Tool', 'Zed', 'Secret App 0', 'Secret App 1']);
    await a.page.click('#order-reverse');
    assert.deepStrictEqual(await names(), ['Zed', 'Tool', 'Secret App 1', 'Secret App 0']);
    await a.page.click('#app-list li[data-id="tool"]'); await a.page.click('#hide-missing');
    assert.deepStrictEqual(await names(), ['Zed', 'Tool']);
    await a.page.keyboard.press('Control+f'); await a.page.keyboard.type('ze');
    assert.deepStrictEqual(await names(), ['Zed']);
    await a.page.fill('#search', ''); await a.page.click('#hide-missing'); await a.page.click('#order-reverse');
    const s = await a.state(); assert.deepStrictEqual([s.settings.libraryOrder, s.settings.orderReverse, s.settings.hideNotInstalled], ['az', false, false]);
    // a state that was sent before the click arrives after it: the button does not jump back, and the second click undoes the first
    await a.page.evaluate(() => { const old = structuredClone(state), b = document.querySelector('#order-reverse'); b.click(); takeState(old); b.click(); });
    assert.strictEqual((await a.state()).settings.orderReverse, false);
  });
  if (IS_WIN) await check('.cmd and .ps1 apps run; in the background with no window and with their output in the log; they outlive the launcher', async () => {
    const list = path.join(tmp, 'windows.ps1'), ps1 = path.join(apps, 'my script.ps1');
    fs.writeFileSync(ps1, 'Write-Output "hello $($args[0])"\r\nping.exe -n 60 127.0.0.1 | Out-Null\r\n');
    fs.writeFileSync(list, `Add-Type @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public class W { delegate bool P(IntPtr h, IntPtr l); [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
public static List<long> L() { var r = new List<long>(); EnumWindows((h, l) => { if (IsWindowVisible(h)) r.Add((long)h); return true; }, IntPtr.Zero); return r; } }
"@
[W]::L()`);
    const windows = () => cp.execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', list], { encoding: 'utf8', windowsHide: true }).split(/\s+/).filter(Boolean);
    const ping = () => /ping\.exe/i.test(cp.execFileSync('tasklist', ['/FI', 'IMAGENAME eq PING.EXE', '/NH'], { encoding: 'utf8' }));
    const app = async id => (await a.state()).apps.find(x => x.id === id);
    const stop = async id => { await a.page.evaluate(i => window.api.stop(i), id); await until(async () => !(await app(id)).running, id + ' to stop', 20000); await until(() => !ping(), id + ' to stop what it started', 3000); };
    const start = async (id, runHidden) => {
      await a.page.evaluate(([i, h]) => window.api.saveApp(i, { runHidden: h }), [id, runHidden]);
      const before = windows(); await a.page.evaluate(i => window.api.launch(i), id); await until(ping, id + ' to run', 15000); await sleep(1500);
      return { newWindows: windows().filter(w => !before.includes(w)).length, log: fs.readFileSync(path.join(a.data, 'logs', id + '.log'), 'utf8').trim() };
    };
    await a.page.evaluate(f => window.api.saveApp('zed', { target: f, args: '"a b" c' }), ps1);
    for (const [id, text] of [['tool', 'version 1'], ['zed', 'hello a b']]) {
      const shown = await start(id, false); await stop(id);
      const hidden = await start(id, true); if (id === 'zed') await stop(id); else await sleep(4000); // time to find the inner process
      console.log('     ' + id + ': ' + JSON.stringify({ shown, hidden }));
      assert.ok(shown.newWindows > 0, id + ' has its window'); assert.deepStrictEqual(hidden, { newWindows: 0, log: text });
      if (id === 'zed') continue;
      const pid = await a.proc.evaluate(() => process.pid), alive = () => { try { return process.kill(pid, 0); } catch { return false; } };
      process.kill(pid, 'SIGKILL'); await until(() => !alive(), 'the launcher to end'); await sleep(1500); // as in a crash
      assert.ok(ping(), 'still runs without the launcher');
      a = await startPc('pc-a'); await until(async () => (await app(id)).running, 'the launcher to find it again', 20000);
      assert.ok(!(await app(id)).runningOutside, 'and knows that it started it itself'); await stop(id);
    }
    await a.page.evaluate(f => { window.api.saveApp('tool', { runHidden: false }); return window.api.saveApp('zed', { target: f, args: '', runHidden: false }); }, exe);
  });
  await check('an update package in Downloads is found; Update closes the running app, updates it and starts it again', async () => {
    await a.page.click('#app-list li[data-id="tool"]');
    await a.page.click('#hero button.big.play'); await until(async () => (await a.app('Tool')).running, 'Tool to run');
    makePackage(path.join(a.dir, 'Downloads', 'Tool-2.0.dtupdate'), '2.0');
    await until(async () => (await a.app('Tool')).update?.version === '2.0', 'the update (folder watcher)', 15000);
    await a.page.click('.tab[data-view="downloads"]'); await a.shot('downloads');
    await a.page.click('#downloads .dl-row:has-text("Tool") button.primary');
    await until(async () => { const t = await a.app('Tool'); return t.version === '2.0' && t.running && !t.busy; }, 'version 2.0 running', 20000).catch(async e => { const t = await a.app('Tool'); throw new Error(e.message + ' ' + JSON.stringify({ v: t.version, r: t.running, b: t.busy, e: t.error, q: t.queued, act: t.active })); });
    assert.strictEqual(fs.readFileSync(exe, 'utf8'), body('2.0'));
    await a.page.evaluate(() => window.api.stop('tool')); await until(async () => !(await a.app('Tool')).running, 'Tool to stop', 20000);
  });
  await check('open log, open folder, clean up old versions, remove: all answer', async () => {
    await a.proc.evaluate(({ shell }) => { shell.openPath = async f => { global.__t.opened.push(f); return ''; }; shell.trashItem = async f => { global.__t.opened.push('trash ' + f); }; });
    makePackage(path.join(a.dir, 'Downloads', 'Tool-1.5.dtupdate'), '1.5');
    await a.page.evaluate(async () => { await window.api.openLog('tool'); await window.api.openFolder('tool'); });
    const n = await a.page.evaluate(() => window.api.cleanOld('tool')), o = (await a.t(() => global.__t.opened)).filter(f => !/^https/.test(f));
    assert.ok(o[0].endsWith('tool.log') && o[1] === apps, JSON.stringify(o));
    assert.ok(n === o.length - 2 && o.some(f => /^trash .*Tool-1\.5\.dtupdate$/.test(f)) && !o.includes('trash ' + path.join(a.dir, 'Downloads', 'Tool-2.0.dtupdate')), 'old ones only, the newest stays: ' + JSON.stringify(o));
    for (const n of ['Old App', 'Tool']) { fs.mkdirSync(path.join(a.data, 'setups', n), { recursive: true }); fs.writeFileSync(path.join(a.data, 'setups', n, n.replace(' ', '') + 'Setup.exe'), 'x'); }
    await a.t(() => { global.__t.opened = []; global.__t.asked = []; }); await a.page.evaluate(() => window.api.cleanOld(null));
    const all = await a.t(() => global.__t), kept = all.opened.filter(f => f.includes(path.join(a.data, 'setups')));
    assert.deepStrictEqual(kept, ['trash ' + path.join(a.data, 'setups', 'Old App')], 'the setup kept for an app that is gone, nothing of the others');
    assert.match(all.asked[0].detail, /Old App: its setup \(the app is not in the library any more\), 0\.0 MB/);
    assert.strictEqual(await a.page.evaluate(() => window.api.removeApp('zed')), true);
    assert.ok(!(await a.app('Zed')));
  });
  await check('an uninstaller that hangs says so and can be stopped (it blocked every launcher update)', async () => {
    const hang = path.join(tmp, IS_WIN ? 'uninstall.cmd' : 'uninstall.sh');
    fs.writeFileSync(hang, IS_WIN ? '@ping -n 60 127.0.0.1 >nul\r\n' : '#!/bin/sh\nsleep 60\n'); fs.chmodSync(hang, 0o755);
    await a.proc.evaluate((_e, h) => { global.__launcher.db().apps.find(x => x.id === 'tool').uninstallString = h; }, IS_WIN ? `"${hang}"` : hang);
    await a.page.click('.tab[data-view="library"]'); await a.page.click('#app-list li[data-id="tool"]');
    const end = a.page.evaluate(() => window.api.uninstallApp('tool'));
    await a.page.waitForSelector('#hero >> text=Stop uninstalling...', { timeout: 15000 });
    assert.match(await a.page.textContent('#hero'), /Not done after \d+ s/);
    await a.page.click('#hero >> text=Stop uninstalling...');
    assert.strictEqual(await end, false);
    const t = await a.app('Tool'); assert.ok(!t.busy && /You stopped the uninstall/.test(t.error), JSON.stringify([t.busy, t.error]));
  });
  await b.proc.close();

  await check('OneDrive: two PCs share apps and settings, not full screen or the window', async () => {
    const od = path.join(tmp, 'OneDrive'); fs.mkdirSync(od);
    const c = await startPc('pc-c', { oneDrive: od, lib: { settings: { ...quiet, syncLibrary: true, fullScreen: true }, apps: [{ id: 'one', name: 'One', target: exe, addedAt: 1 }] } });
    const f = path.join(od, 'Simbah Launcher', 'library-sync.json');
    await until(() => fs.existsSync(f), 'the sync file');
    const d = await startPc('pc-d', { oneDrive: od, lib: { settings: { ...quiet, syncLibrary: true }, apps: [] } });
    await until(async () => (await d.app('One')), 'the app on the other PC');
    assert.strictEqual(await full(d), false);
    await d.page.evaluate(() => window.api.saveApp('one', { name: 'One renamed' }));
    await until(async () => (await c.app('One renamed')), 'the new name back on the first PC', 20000);
    assert.ok(!/fullScreen|"window"/.test(fs.readFileSync(f, 'utf8')));
    await d.page.click('#btn-guide'); await d.page.click('text=Bring them over with a .json file...'); await d.shot('transfer-onedrive');
    assert.match(await d.page.textContent('#modal-card'), /library-sync\.json/);
    await c.proc.close(); await d.proc.close();
  });
  await check('at 900x600 every window of the new functions fits (nothing wider than its card)', async () => {
    await a.proc.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 600)); await sleep(300);
    for (const open of ['openSettings', 'openToken', 'openTransfer', 'openGuide']) {
      await a.page.evaluate(n => ({ openSettings, openToken, openTransfer, openGuide })[n](), open);
      const m = await a.page.evaluate(() => { const c = document.querySelector('#modal-card'), r = c.getBoundingClientRect(); return { over: c.scrollWidth - c.clientWidth, top: r.top, bottom: innerHeight - r.bottom, scrolled: c.scrollTop }; });
      assert.ok(m.over <= 0 && m.top >= 0 && m.bottom >= 0 && m.scrolled === 0, open + ' ' + JSON.stringify(m));
      await a.shot('small-' + open); await a.page.evaluate(() => { document.querySelector('#modal-card').scrollTop = 1e6; }); // the next one starts at its top all the same
      if (open !== 'openSettings') await a.page.keyboard.press('Escape'); // Settings: the next page opens over it
    }
    const top = await a.page.evaluate(() => { const t = document.querySelector('.topbar'); return { h: t.getBoundingClientRect().height, over: t.scrollWidth - t.clientWidth }; });
    assert.ok(top.h <= 45 && top.over <= 0, JSON.stringify(top));
  });
  await a.proc.close();
  await check('no errors in any window or main process', async () => { assert.deepStrictEqual(errorsSeen, []); });
  server.close();
  finish();
})().catch(e => { console.error(e); process.exit(2); });
