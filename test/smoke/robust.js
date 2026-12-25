// Third smoke test (see run.js for how to start it; all of them can run at the same time): what must go right when
// something goes wrong or happens at the same time: crashes, a full disk, two PCs that change the library together, the
// same app added twice, an update while an app closes, a launcher setup that an antivirus holds, Quit with running apps.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const assert = require('assert');
const AdmZip = require('adm-zip');
const { IS_WIN, sleep, until, suite } = require('./lib');
const { tmp, check, startPc, errorsSeen, finish } = suite('robust', () => `http://127.0.0.1:${port}`);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

// The launcher's own "setup" (Linux: a script). hold: it starts and does nothing, as when an antivirus holds it.
const setups = { '98.0.0': '#!/bin/sh\necho ran >> "$LAUNCHER_DATA/setup-ran"\n', '99.0.0': '#!/bin/sh\nsleep 1\ntouch "$LAUNCHER_DATA/self-update.flag"\n' };
let port = 0, launcher = '';
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname, json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (p === '/users/SimonSohlberg/repos') return json([]);
  if (p === '/repos/SimonSohlberg/simbah-launcher/releases/latest' && launcher) {
    const b = Buffer.from(setups[launcher]);
    return json({ tag_name: 'v' + launcher, body: '- Better things\n\nInstall: download SimbahLauncherSetup.exe and run it.', assets: [{ name: 'SimbahLauncherSetup.exe', url: `http://127.0.0.1:${port}/dl/${launcher}`, size: b.length, digest: 'sha256:' + sha(b) }] });
  }
  if (p.startsWith('/dl/')) { const b = Buffer.from(setups[p.slice(4)]); res.writeHead(200, { 'Content-Length': b.length }); return res.end(b); }
  const m = /^\/repos\/test\/(one|two)\/releases\/latest$/.exec(p);
  if (m) return json({ tag_name: 'v1.0.0', assets: [{ name: m[1] + 'Setup.exe', url: `http://127.0.0.1:${port}/none`, size: 1 }] });
  json({}, 404);
});

// A program that runs until its stop file comes (or a "crash" or "quit" file in its folder), and counts its starts.
const apps = path.join(tmp, 'apps'), js = path.join(apps, 'app.js');
fs.mkdirSync(apps);
fs.writeFileSync(js, `const fs = require('fs'), dir = process.argv[2], has = f => fs.existsSync(dir + '/' + f);
fs.appendFileSync(dir + '/starts.txt', 'start continued=' + process.env.SIMBAH_SESSION_CONTINUED + ' ' + process.argv.slice(3).join(' ') + '\\n');
setInterval(() => {
  fs.writeFileSync(dir + '/alive', String(Date.now()));
  if (has('crash')) { fs.rmSync(dir + '/crash'); console.error('boom'); process.exit(3); }
  if (has('quit')) process.exit(0);
  if (process.env.SIMBAH_STOP_FILE && fs.existsSync(process.env.SIMBAH_STOP_FILE)) { fs.writeFileSync(dir + '/stopped', ''); setTimeout(() => process.exit(0), has('slow') ? 2000 : 0); }
}, 100);
process.on('SIGTERM', () => {});
`);
function program(name, id = name.toLowerCase(), more = {}) {
  const dir = path.join(apps, id); fs.mkdirSync(dir, { recursive: true });
  let target = process.execPath, args = `"${js}" "${dir}"`;
  if (!IS_WIN) { target = path.join(dir, id + '.sh'); fs.writeFileSync(target, `#!/bin/sh\nexec "${process.execPath}" "${js}" "${dir}" "$@"\n`); fs.chmodSync(target, 0o755); args = ''; }
  return { id, name, target, args, cwd: dir, addedAt: 1, stopSeconds: '5', ...more };
}
// An update package with one new file (new.txt) for the app's folder.
function pack(name, version, dir) {
  const zip = new AdmZip(), b = Buffer.from('new'), f = path.join(dir, `${name}-${version}.dtupdate`);
  zip.addFile('manifest.json', Buffer.from(JSON.stringify({ app: name, version, files: { 'new.txt': { sha256: sha(b) } } }))); zip.addFile('new.txt', b);
  zip.writeZip(f); return f;
}
const at = (id, f) => path.join(apps, id, f), touch = (id, f) => fs.writeFileSync(at(id, f), '');
const starts = id => { try { return fs.readFileSync(at(id, 'starts.txt'), 'utf8').trim().split('\n'); } catch { return []; } };
const alive = id => { try { return Date.now() - Number(fs.readFileSync(at(id, 'alive'), 'utf8')) < 1500; } catch { return false; } };
const quiet = { guideSeen: true, checkUpdatesOnStart: false, syncLibrary: false };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r)); port = server.address().port;
  const bot = program('Bot', 'bot', { autoRestart: true, version: '1.0', packageName: 'Bot' }), tool = program('Tool', 'tool', { version: '1.0', packageName: 'Tool' });
  let a = await startPc('pc-a', { env: { LAUNCHER_SETUP_SECS: '3' }, lib: { settings: quiet, apps: [bot, tool,
    { id: 'one', name: 'Remote One', githubRepo: 'test/one', addedAt: 2 }, { id: 'two', name: 'Remote Two', githubRepo: 'test/two', addedAt: 3 }] } });
  const run = async (id, on = true) => until(async () => { const x = (await a.state()).apps.find(y => y.id === id); return x.running === on && (on || !x.busy); }, `${id} ${on ? 'to run' : 'to stop'}`, 20000); // stopped: also its leftovers, then it can start again

  await check('"Restart if it crashes" starts it again in the same session; Stop during the wait calls it off', async () => {
    await a.page.evaluate(() => window.api.launch('bot')); await until(() => alive('bot'), 'the bot');
    const since = (await a.app('Bot')).runningSince;
    touch('bot', 'crash');
    await until(async () => /Crashed \(exit code 3\)\. Restarting/.test((await a.app('Bot')).error), 'the crash text');
    await until(() => starts('bot').length === 2, 'the second start', 8000);
    assert.match(starts('bot')[1], /continued=1/); assert.strictEqual((await a.app('Bot')).runningSince, since);
    await until(() => alive('bot'), 'the bot again'); touch('bot', 'crash');
    await until(async () => /Restarting/.test((await a.app('Bot')).error), 'the second crash');
    await a.page.evaluate(() => window.api.stop('bot')); await run('bot', false); await sleep(3500);
    assert.strictEqual(starts('bot').length, 2, 'not started again after Stop'); assert.strictEqual((await a.app('Bot')).error, '');
  });
  await check('keyboard: the focus stays on the button after Launch, arrows walk through the list, Enter opens', async () => {
    await a.page.click('#app-list li[data-id="bot"]'); await a.page.focus('#hero button.big.play'); await a.page.keyboard.press('Enter');
    await until(() => a.page.evaluate(() => document.activeElement?.textContent === 'STOP'), 'the focus on STOP');
    await a.shot('focus-stop'); await a.page.keyboard.press('Enter'); await run('bot', false);
    await a.page.focus('#search'); await a.page.keyboard.press('ArrowDown'); await a.page.keyboard.press('ArrowDown');
    const id = await a.page.evaluate(() => document.activeElement.dataset.id); await a.page.keyboard.press('Enter');
    assert.strictEqual(await a.page.evaluate(() => selected), id);
    const rows = a.page.locator('#app-list'); assert.deepStrictEqual([await rows.getByRole('option').count(), await rows.getByRole('option', { selected: true }).getAttribute('data-id')], [4, id], 'a list with one selected app for screen readers');
    await a.page.fill('#search', 'nothing like this'); await a.page.waitForSelector('text=No app has this name.'); await a.page.focus('#search'); await a.page.keyboard.press('Escape');
    assert.strictEqual(await a.page.$$eval('#app-list .app-row', r => r.length), 4);
  });
  await check('right-click on an app: its menu, and Stop in it works', async () => {
    await a.proc.evaluate(({ Menu }) => { Menu.prototype.popup = function () { global.__t.menu = this; }; });
    const menu = async id => { await a.t(() => { global.__t.menu = null; }); await a.page.click(`#app-list li[data-id="${id}"]`, { button: 'right' }); return until(() => a.t(() => global.__t.menu && global.__t.menu.items.filter(i => i.type !== 'separator').map(i => i.label)), 'the menu'); };
    assert.deepStrictEqual(await menu('bot'), ['Launch', 'Check for updates', 'Open install folder', 'Open log', 'Clean up old versions', 'Repair...', 'Remove from library...']);
    await a.page.evaluate(() => window.api.launch('bot')); await run('bot');
    assert.strictEqual((await menu('bot'))[0], 'Stop');
    await a.t(() => { global.__t.menu.items[0].click(); }); await run('bot', false);
  });
  await check('an update that is asked for while the app closes waits for it, and is not lost', async () => {
    touch('tool', 'slow'); await a.page.evaluate(() => window.api.launch('tool')); await until(() => alive('tool'), 'Tool');
    const f = pack('Tool', '2.0', tmp);
    await a.page.evaluate(() => { window.api.stop('tool'); }); await until(async () => (await a.app('Tool')).busy, 'Stop to run');
    await a.page.evaluate(p => window.api.installUpdate('tool', p), f); await sleep(300);
    assert.ok((await a.app('Tool')).queued, 'waits in the queue'); assert.ok(!fs.existsSync(at('tool', 'new.txt')));
    await until(async () => (await a.app('Tool')).version === '2.0', 'the update', 15000); assert.ok(fs.existsSync(at('tool', 'new.txt')));
    await until(async () => !(await a.app('Tool')).busy, 'the end of the update');
  });
  if (IS_WIN) await check('an app that runs as administrator starts, is followed by its process, and Stop closes it', async () => { // the test PC asks no question (UAC is off there)
    await a.page.evaluate(() => window.api.saveApp('tool', { runAsAdmin: true })); const n = starts('tool').length;
    await a.page.evaluate(() => window.api.launch('tool')); await until(() => starts('tool').length === n + 1, 'its start', 20000); await until(() => alive('tool'), 'it to live'); await run('tool'); await sleep(5000); await run('tool'); assert.ok(!(await a.app('Tool')).runningOutside, 'started here');
    await a.page.evaluate(() => window.api.stop('tool')); await run('tool', false); await until(() => !alive('tool'), 'it to close', 2000); assert.strictEqual((await a.app('Tool')).error, '');
    await a.page.evaluate(() => window.api.saveApp('tool', { runAsAdmin: false }));
  });
  await check('a program added by hand is the app that waits in the library, never a second entry; one name is one app', async () => {
    const f = path.join(tmp, 'Remote Two' + (IS_WIN ? '.cmd' : '.sh')); fs.writeFileSync(f, '');
    assert.strictEqual(await a.page.evaluate(p => window.api.addFile(p), f), 'two');
    const two = (await a.state()).apps.filter(x => x.name === 'Remote Two'); assert.strictEqual(two.length, 1); assert.strictEqual(two[0].githubRepo, 'test/two');
    const other = path.join(tmp, 'other'); fs.mkdirSync(other); const g = path.join(other, path.basename(f)); fs.writeFileSync(g, '');
    const id = await a.page.evaluate(p => window.api.addFile(p), g), names = (await a.state()).apps.map(x => x.name);
    assert.ok(names.includes('Remote Two 2'), JSON.stringify(names));
    await a.page.evaluate(i => window.api.saveApp(i, { name: 'Tool' }), id); assert.ok(await a.app('Tool 2'));
    for (const i of [id, 'two']) await a.page.evaluate(x => window.api.removeApp(x), i);
  });
  await check('the guide follows what happens; its Install button is there as soon as the app can be installed', async () => {
    await a.page.click('#btn-guide'); await a.page.waitForSelector('text=2 apps are', { timeout: 1 }).catch(() => {});
    assert.match(await a.page.textContent('.guide-app'), /Remote One.*No setup found/);
    await a.page.evaluate(() => window.api.checkUpdates());
    await a.page.waitForSelector('.guide-app >> text=Install'); await a.shot('guide-live');
    await a.page.keyboard.press('Escape');
  });
  await check('"Update all" asks once for the apps that run, updates them one after another and starts them again', async () => {
    fs.rmSync(at('tool', 'slow')); for (const id of ['tool', 'bot']) { await a.page.evaluate(i => window.api.launch(i), id); await until(() => alive(id), id); }
    for (const n of ['Tool', 'Bot']) pack(n, '3.0', path.join(a.dir, 'Downloads'));
    await a.page.evaluate(() => window.api.checkUpdates()); await a.page.click('.tab[data-view="downloads"]');
    const asked = await a.t(() => global.__t.asked.length); await a.page.click('text=Update all');
    for (const n of ['Tool', 'Bot']) await until(async () => (await a.app(n)).version === '3.0', n + ' 3.0', 30000);
    const q = (await a.t(() => global.__t.asked)).slice(asked).filter(x => /running/.test(x.message)); assert.strictEqual(q.length, 1); assert.match(q[0].message, /^2 of these apps are running/);
    for (const id of ['tool', 'bot']) { await until(async () => !(await a.state()).apps.find(x => x.id === id).busy, id + ' to be ready'); await run(id); await a.page.evaluate(i => window.api.stop(i), id); await run(id, false); }
    await a.page.click('.tab[data-view="library"]');
  });
  await check('an automatic update that Windows asks about (administrator rights) waits until somebody is at the PC', async () => {
    const f = path.join(a.dir, 'Downloads', 'ToolSetup-9.0.exe'), ran = path.join(tmp, 'setup-9');
    if (IS_WIN) fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'whoami.exe'), f); else fs.writeFileSync(f, `#!/bin/sh\ntouch "${ran}"\n`, { mode: 0o755 });
    await a.t(({ powerMonitor }) => { const c = global.__launcher.core, { exeVersion, exeNeedsAdmin } = global.__core = { ...c }, mine = f => /ToolSetup/.test(f); global.__idle = 'idle';
      Object.assign(c, { exeVersion: f => mine(f) ? '9.0' : exeVersion(f), exeNeedsAdmin: f => mine(f) || exeNeedsAdmin(f) }); powerMonitor.getSystemIdleState = () => global.__idle; });
    await a.page.evaluate(() => window.api.saveSettings({ autoInstallUpdates: true })); await a.page.evaluate(() => window.api.checkUpdates());
    // the test PC has UAC off, so Windows asks nothing and the update starts at once: this "setup" ends with an error
    if (IS_WIN) await until(async () => /ended with code/.test((await a.app('Tool')).error), 'the setup', 20000);
    else {
      await sleep(1500); assert.ok((await a.app('Tool')).update, 'offered'); assert.ok(!fs.existsSync(ran), 'not started');
      await a.t(() => { global.__idle = 'active'; }); await a.page.evaluate(() => window.api.checkUpdates()); await until(() => fs.existsSync(ran), 'the setup');
    }
    await until(async () => !(await a.app('Tool')).busy, 'the end'); await a.t(() => { Object.assign(global.__launcher.core, global.__core); });
    fs.rmSync(f); fs.rmSync(path.join(a.data, 'setups', 'Tool', path.basename(f)), { force: true });
    await a.page.evaluate(() => window.api.saveSettings({ autoInstallUpdates: false })); await a.page.evaluate(() => window.api.checkUpdates());
  });
  await check('a library that cannot be saved says so at the top, and saves again as soon as it can', async () => {
    const block = path.join(a.data, 'library.json.tmp');
    await until(() => { try { fs.mkdirSync(block); return true; } catch { return false; } }, 'the save that runs now to end'); // it uses the same name for a moment
    await a.page.evaluate(() => window.api.saveApp('bot', { args: window.state?.x || '' + (Math.random() + '').slice(2, 6) }));
    await until(() => a.page.isVisible('text=Your library cannot be saved right now'), 'the notice', 12000); await a.shot('notice-save');
    fs.rmdirSync(block);
    await until(async () => !(await a.page.isVisible('#notice')), 'the notice to go away', 12000);
    const saved = JSON.parse(fs.readFileSync(path.join(a.data, 'library.json'), 'utf8')).apps.find(x => x.id === 'bot').args;
    assert.strictEqual(saved, (await a.app('Bot')).args); assert.ok(saved);
    await a.page.evaluate(v => window.api.saveApp('bot', { args: v }), bot.args);
  });
  await check('text that was typed is saved when the window goes to the tray', async () => {
    await a.page.click('#app-list li[data-id="tool"]'); await a.page.fill('#form [data-key="name"]', 'Tool typed');
    await a.proc.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide());
    await until(async () => (await a.app('Tool typed')), 'the new name');
    await a.proc.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show());
    await a.page.evaluate(() => window.api.saveApp('tool', { name: 'Tool' }));
  });
  if (!IS_WIN) await check('a launcher setup that is held back: the launcher stays, says why, and does not try again by itself', async () => { // Windows: self-update.js, with the real setup
    launcher = '98.0.0'; await a.page.evaluate(() => window.api.saveSettings({ autoInstallUpdates: true })); await a.page.evaluate(() => window.api.checkUpdates());
    await until(() => a.page.isVisible('text=The setup did not start'), 'the notice', 15000); await a.shot('notice-launcher');
    await a.page.evaluate(() => window.api.checkUpdates()); await sleep(1000);
    assert.strictEqual(fs.readFileSync(path.join(a.data, 'setup-ran'), 'utf8').trim(), 'ran', 'once'); // a second "ran" line: started again
    assert.strictEqual((await a.t(() => global.__launcher.state())).launcherUpdating, false);
    await a.page.click('#notice-btn'); // Try again: the user's own click
    const q = await until(async () => (await a.t(() => global.__t.asked)).find(x => /Update Simbah Launcher to 98\.0\.0/.test(x.message)), 'the question');
    assert.match(q.detail, /New: - Better things$/); await until(async () => fs.readFileSync(path.join(a.data, 'setup-ran'), 'utf8').trim() === 'ran\nran', 'the second try');
    await until(() => a.page.isVisible('text=The setup did not start'), 'the notice again', 15000);
  });
  if (!IS_WIN) await check('a launcher setup that works closes the launcher; running apps go on', async () => {
    fs.rmSync(at('bot', 'stopped'), { force: true }); await a.page.evaluate(() => window.api.launch('bot')); await until(() => alive('bot'), 'the bot');
    launcher = '99.0.0'; await a.page.evaluate(() => window.api.saveSettings({ autoInstallUpdates: false })); await a.page.evaluate(() => window.api.checkUpdates());
    await until(async () => (await a.state()).launcherUpdate?.version === '99.0.0', 'the update');
    const p = a.proc.process(); await a.page.click('#btn-self-update');
    await until(() => p.exitCode !== null, 'the launcher to close', 15000); await sleep(1700);
    assert.ok(alive('bot') && !fs.existsSync(at('bot', 'stopped')), 'the bot goes on'); touch('bot', 'quit'); await until(() => !alive('bot'), 'the bot to end'); fs.rmSync(at('bot', 'quit'));
    launcher = ''; a = await startPc('pc-a');
  });
  await check('Quit closes the running apps first, then the launcher', async () => {
    fs.rmSync(at('bot', 'stopped'), { force: true }); await a.page.evaluate(() => window.api.launch('bot')); await until(() => alive('bot'), 'the bot');
    await a.page.click('#app-list li[data-id="tool"]'); await a.page.fill('#form [data-key="args"]', '--typed last');
    const p = a.proc.process();
    await a.proc.evaluate(({ app }) => { setTimeout(() => app.quit(), 0); }).catch(() => {});
    await until(() => p.exitCode !== null, 'the launcher to close', 20000);
    assert.ok(fs.existsSync(at('bot', 'stopped')), 'asked to stop');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(a.data, 'library.json'), 'utf8')).apps.find(x => x.id === 'tool').args, '--typed last', 'what was typed last is saved');
    const log = fs.readFileSync(path.join(a.data, 'launcher.log'), 'utf8');
    for (const rx of [/Simbah Launcher [\d.]+ started/, /Bot started/, /Bot ended \(exit code 3\)/]) assert.match(log, rx);
  });

  await check('two PCs that change the library at the same time keep both changes; the same app from both is one app', async () => {
    const od = path.join(tmp, 'OneDrive'), f = path.join(od, 'Simbah Launcher', 'library-sync.json'), sync = { ...quiet, syncLibrary: true };
    fs.mkdirSync(od);
    const both = path.join(apps, 'both.exe'); // a program of its own, not node.exe: Python and node are many apps. One repo for two programs: they stay two apps
    if (IS_WIN) fs.copyFileSync(process.execPath, both); else fs.copyFileSync(tool.target, both);
    const c = await startPc('pc-c', { oneDrive: od, lib: { settings: sync, apps: [program('Shared', 'shared', { githubRepo: 'test/suite' }), program('Both', 'both-c', { target: both, addedAt: 5, githubRepo: 'test/suite' })] } });
    await until(() => fs.existsSync(f), 'the sync file');
    const d = await startPc('pc-d', { oneDrive: od, lib: { settings: sync, apps: [program('Both', 'both-d', { target: both, args: program('Both', 'both-c').args, addedAt: 9 })] } });
    await until(async () => (await d.state()).apps.map(x => x.id).sort().join() === 'both-c,shared', 'one "Both" on the second PC', 15000);
    assert.ok((await d.app('Both')).target, 'and it is still installed there');
    await until(async () => (await c.state()).apps.map(x => x.id).sort().join() === 'both-c,shared', 'and on the first', 15000);
    await Promise.all([c.page.evaluate(() => window.api.saveApp('shared', { args: '--from-c' })), d.page.evaluate(() => window.api.saveApp('shared', { stopSeconds: '33' }))]);
    for (const pc of [c, d]) await until(async () => { const s = await pc.app('Shared'); return s.args === '--from-c' && s.stopSeconds === '33'; }, 'both changes on ' + pc.name, 25000);
    // the window's page crashes: a new window with the same library, nothing is closed
    await c.proc.evaluate(({ BrowserWindow }) => { global.__w = BrowserWindow.getAllWindows()[0].id; BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer(); });
    const next = await until(() => c.proc.windows().find(w => w !== c.page && !w.isClosed()), 'a new window'); await next.waitForSelector('#app-list .app-row');
    await c.proc.close(); await d.proc.close();
  });
  await check('no errors in any window or main process', async () => { assert.deepStrictEqual(errorsSeen, []); });
  server.close();
  finish();
})().catch(e => { console.error(e); process.exit(2); });
