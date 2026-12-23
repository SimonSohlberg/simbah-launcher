// End-to-end smoke test: starts the real launcher (Electron) with a test library, a fake GitHub API and a fake app,
// then clicks through it like a user. Not part of `npm test` (needs the Electron binary and a display).
// Linux:  node node_modules/electron/install.js && xvfb-run -a node test/smoke/run.js
// Windows: node test/smoke/run.js
// Needs Playwright (npm i -g playwright, or the one on the PC). Exit code 0 = every check passed.
const { _electron: electron } = require('playwright');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const assert = require('assert');

const root = path.join(__dirname, '..', '..');
const IS_WIN = process.platform === 'win32';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-smoke-'));
const data = path.join(tmp, 'data'), apps = path.join(tmp, 'apps');
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(apps, { recursive: true });

// A fake app: prints a line, writes its live status where the launcher says, and exits when asked to stop.
const appJs = path.join(apps, 'demo-app.js');
fs.writeFileSync(appJs, `
const fs = require('fs');
console.log('demo app started ' + process.argv.slice(2).join(' '));
const st = process.env.SIMBAH_STATUS_FILE, stop = process.env.SIMBAH_STOP_FILE;
const beat = () => { if (st) fs.writeFileSync(st, JSON.stringify({ state: 'ok', text: 'Working on test jobs', updated: new Date().toISOString() })); };
beat(); setInterval(beat, 1000);
setInterval(() => { if (stop && fs.existsSync(stop)) { console.log('stop file seen'); process.exit(0); } }, 200);
process.on('SIGTERM', () => process.exit(0));
if (process.argv.includes('--crash')) setTimeout(() => { console.error('boom: test crash'); process.exit(3); }, 300);
`);
const node = process.execPath;
const launcherJson = JSON.stringify({ ultraStart: true, status: true, restart: true, gracefulStop: true, stopSeconds: 2 });
fs.writeFileSync(path.join(apps, 'simbah-launcher.json'), launcherJson);
// Linux: a small shell script starts node with the app. Windows: node.exe with the app as its launch option (a .cmd
// opens its own console window, so its log stays empty; features.js starts one).
const target = IS_WIN ? node : path.join(apps, 'demo.sh'), baseArgs = IS_WIN ? `"${appJs}"` : '';
if (!IS_WIN) { fs.writeFileSync(target, `#!/bin/sh\nexec "${node}" "${appJs}" "$@"\n`); fs.chmodSync(target, 0o755); }

// The fake setup the fake GitHub release offers (Linux: a script; it only has to exit 0). It writes no progress lines
// and runs longer than LAUNCHER_HELD_SECS: the launcher must say it has not started (an antivirus froze a real one).
const setupBody = IS_WIN ? null : Buffer.from('#!/bin/sh\nsleep 4\nexit 0\n');
const setupSha = setupBody && crypto.createHash('sha256').update(setupBody).digest('hex');
let slowDownload = false;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/users/SimonSohlberg/repos' || u.pathname === '/user/repos') return json([]);
  if (u.pathname === '/repos/SimonSohlberg/simbah-launcher/releases/latest') return json({ tag_name: 'v0.0.1', assets: [] });
  if (u.pathname === '/repos/test/remote-app/releases/latest') return json({ tag_name: 'v2.0.0', body: 'New things', assets: [
    { name: 'RemoteAppSetup.exe', url: `http://127.0.0.1:${port}/assets/1`, size: setupBody ? setupBody.length : 0, digest: setupSha ? 'sha256:' + setupSha : '' }] });
  if (u.pathname === '/assets/1') { res.writeHead(302, { Location: `http://127.0.0.1:${port}/dl/RemoteAppSetup.exe` }); return res.end(); }
  if (u.pathname === '/dl/RemoteAppSetup.exe') {
    if (slowDownload) return; // never answers: the launcher must not hang on it forever
    res.writeHead(200, { 'Content-Length': setupBody.length }); return res.end(setupBody);
  }
  res.writeHead(404); res.end('{}');
});
let port = 0;

const lib = {
  settings: { guideSeen: true, checkUpdatesOnStart: true, syncLibrary: false },
  apps: [
    { id: 'demo', name: 'Demo App', target, args: baseArgs, cwd: apps, addedAt: 1, stopSeconds: '2' },
    { id: 'remote', name: 'Remote App', target: '', githubRepo: 'test/remote-app', addedAt: 2 },
    { id: 'gone', name: 'Gone App', target: path.join(apps, 'missing.exe'), addedAt: 3 },
  ],
  deleted: [], pending: {},
};
fs.writeFileSync(path.join(data, 'library.json'), JSON.stringify(lib));

const results = [];
async function check(name, fn) {
  try { await fn(); results.push(['ok', name]); console.log('ok   ' + name); }
  catch (e) { results.push(['FAIL', name, e]); console.log('FAIL ' + name + '\n     ' + (e && e.stack || e).toString().split('\n').slice(0, 4).join('\n     ')); }
}
const until = async (fn, ms = 10000, what = 'condition') => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('Timed out waiting for ' + what); await new Promise(r => setTimeout(r, 100)); }
};

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  const env = { ...process.env, LAUNCHER_TEST: '1', LAUNCHER_HELD_SECS: '2', LAUNCHER_STALL_SECS: '3', LAUNCHER_DATA: data, LAUNCHER_GITHUB_API: `http://127.0.0.1:${port}`, LAUNCHER_ONEDRIVE: '', OneDrive: '', OneDriveConsumer: '', OneDriveCommercial: '' };
  delete env.ELECTRON_RUN_AS_NODE;
  const electronPath = require(path.join(root, 'node_modules', 'electron'));
  const appProc = await electron.launch({ executablePath: electronPath, args: [root, '--no-sandbox'], env });
  const mainErrors = [];
  appProc.process().stderr.on('data', d => { const t = String(d); if (/Error|TypeError|ReferenceError|Unhandled/.test(t) && !/GPU|dbus|Fontconfig|libva|vaInit|DevTools|gl_|viz_|angle|ozone|sandbox/i.test(t)) mainErrors.push(t.trim()); });
  const page = await appProc.firstWindow();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') pageErrors.push(m.text()); });
  await page.waitForSelector('#app-list li', { timeout: 15000 });

  await check('library shows every app', async () => {
    const names = await page.$$eval('#app-list .row-name', els => els.map(e => e.textContent));
    assert.deepStrictEqual([...names].sort(), ['Demo App', 'Gone App', 'Remote App']);
  });
  await check('not installed apps come last', async () => {
    const names = await page.$$eval('#app-list .row-name', els => els.map(e => e.textContent));
    assert.strictEqual(names[0], 'Demo App');
  });
  await check('simbah-launcher.json turns on Ultra Start, status, restart', async () => {
    await page.click('#app-list li[data-id="demo"]');
    await until(() => page.$('button.big.ultra'), 15000, 'ULTRA START button');
  });
  await check('Remote App can be installed from its GitHub release', async () => {
    await page.click('#app-list li[data-id="remote"]');
    await until(() => page.$('#hero button.big.update'), 15000, 'INSTALL button');
  });
  await check('missing program file: Launch shows a clear error, no crash', async () => {
    await page.click('#app-list li[data-id="gone"]');
    await appProc.evaluate(({ ipcMain }) => 0); // main is alive
    await page.evaluate(() => window.api.launch('gone'));
    await until(async () => /Not installed on this PC/.test(await page.textContent('#hero')), 5000, 'error text');
  });
  await check('Launch, live status, double-click Launch starts it once, Stop with the stop file', async () => {
    await page.click('#app-list li[data-id="demo"]');
    await page.evaluate(() => Promise.all([window.api.launch('demo'), window.api.launch('demo')]));
    await until(async () => /Running/.test(await page.textContent('#hero')), 10000, 'Running');
    await until(async () => /Working on test jobs/.test(await page.textContent('#hero')), 10000, 'live status');
    const log = fs.readFileSync(path.join(data, 'logs', 'demo.log'), 'utf8');
    assert.strictEqual((log.match(/demo app started/g) || []).length, 1, 'started once: ' + log);
    await page.evaluate(() => Promise.all([window.api.stop('demo'), window.api.stop('demo')]));
    await until(async () => /Ready/.test(await page.textContent('#hero')), 15000, 'Ready after Stop');
    assert.match(fs.readFileSync(path.join(data, 'logs', 'demo.log'), 'utf8'), /stop file seen/);
    assert.ok(!fs.existsSync(path.join(data, 'control', 'Demo App.stop')), 'stop file removed');
  });
  await check('a renamed app still gets its stop file under the name it was started with', async () => {
    await page.evaluate(() => window.api.launch('demo'));
    await until(async () => /Working on test jobs/.test(await page.textContent('#hero')), 10000, 'live status');
    await page.evaluate(() => window.api.saveApp('demo', { name: 'Demo Renamed' }));
    await until(async () => /Demo Renamed/.test(await page.textContent('#hero')), 5000, 'new name');
    await until(async () => /Working on test jobs/.test(await page.textContent('#hero')), 5000, 'status still found');
    await page.evaluate(() => window.api.stop('demo'));
    await until(async () => /Ready/.test(await page.textContent('#hero')), 15000, 'Ready after Stop');
    assert.match(fs.readFileSync(path.join(data, 'logs', 'demo.log'), 'utf8'), /stop file seen/, 'graceful stop reached the app');
    await page.evaluate(() => window.api.saveApp('demo', { name: 'Demo App' }));
  });
  await check('Ultra Start passes --ultra', async () => {
    await page.evaluate(() => window.api.launch('demo', { ultra: true }));
    await until(async () => /Running \(Ultra\)/.test(await page.textContent('#hero')), 10000, 'Running (Ultra)');
    assert.match(fs.readFileSync(path.join(data, 'logs', 'demo.log'), 'utf8'), /--ultra/);
    await page.evaluate(() => window.api.stop('demo'));
    await until(async () => /Ready/.test(await page.textContent('#hero')), 15000, 'Ready');
  });
  await check('a crash shows the exit code and the last line the app printed', async () => {
    await page.evaluate(b => window.api.saveApp('demo', { args: b + ' --crash' }), baseArgs);
    await page.evaluate(() => window.api.launch('demo'));
    await until(async () => /Exited with code 3\. boom: test crash/.test(await page.textContent('#hero')), 10000, 'crash text');
    await page.evaluate(b => window.api.saveApp('demo', { args: b }), baseArgs);
  });
  await check('empty name is refused (keeps a usable name)', async () => {
    await page.evaluate(() => window.api.saveApp('demo', { name: '   ' }));
    const s = await page.evaluate(() => window.api.state());
    assert.ok(s.apps.find(a => a.id === 'demo').name.length > 0);
    await page.evaluate(() => window.api.saveApp('demo', { name: 'Demo App' }));
  });
  await check('GitHub repo pasted as a URL is kept as owner/repo', async () => {
    await page.evaluate(() => window.api.saveApp('gone', { githubRepo: 'https://github.com/test/other-app.git' }));
    const s = await page.evaluate(() => window.api.state());
    assert.strictEqual(s.apps.find(a => a.id === 'gone').githubRepo, 'test/other-app');
    await page.evaluate(() => window.api.saveApp('gone', { githubRepo: '' }));
  });
  if (!IS_WIN) await check('Install downloads the setup with progress and runs it; a setup that never reports says so', async () => {
    await page.click('#app-list li[data-id="remote"]');
    const seen = [];
    page.on('console', m => seen.push(m.text()));
    await page.evaluate(() => { window.__busy = []; window.api.onProgress((id, p) => { if (id === 'remote') { window.__busy.push(p && p.label); if (p && p.held) window.__held = p; } }); });
    await page.evaluate(() => window.api.installApp('remote'));
    await until(async () => (await page.evaluate(() => window.__busy.length)) > 0, 10000, 'install to start');
    await until(async () => { const s = await page.evaluate(() => window.api.state()); const r = s.apps.find(a => a.id === 'remote'); return !r.busy && !r.queued && !r.active; }, 30000, 'install to end');
    const labels = await page.evaluate(() => [...new Set(window.__busy)]);
    assert.ok(labels.some(l => /^Downloading Remote App 2\.0\.0/.test(l || '')), 'downloaded: ' + JSON.stringify(labels));
    assert.ok(labels.some(l => /^Updating Remote App/.test(l || '')), 'ran the setup: ' + JSON.stringify(labels));
    const held = await page.evaluate(() => window.__held);
    assert.ok(held && held.canStop && held.percent === null && /^Not started after \d+ s/.test(held.detail), 'no progress lines: said so and offered Stop setup: ' + JSON.stringify(held));
    const s = await page.evaluate(() => window.api.state());
    const r = s.apps.find(a => a.id === 'remote');
    assert.ok(!r.error || (!IS_WIN && /could not find its program/.test(r.error)), 'no other error: ' + r.error); // Linux: no registry to find it in
    assert.ok(!fs.existsSync(path.join(data, 'downloads', 'RemoteAppSetup.exe')), 'download removed after install');
  });
  if (!IS_WIN) await check('a download that never answers gives up (stall timeout) and the queue goes on', async () => {
    slowDownload = true;
    assert.match(await page.textContent('#hero'), /could not find its program/, 'the last install said where it stands');
    assert.ok(fs.existsSync(path.join(data, 'setups', 'Remote App', 'RemoteAppSetup.exe')), 'the setup is kept for a later Install');
    fs.rmSync(path.join(data, 'setups', 'Remote App'), { recursive: true, force: true }); // so Install has to download again
    await page.evaluate(() => window.api.checkUpdates('remote'));
    const ok = await page.evaluate(() => window.api.installApp('remote'));
    let last = null;
    await until(async () => { const s = await page.evaluate(() => window.api.state()); last = s.apps.find(a => a.id === 'remote'); return /download stopped|timed out|connection/i.test(last.error || ''); }, 80000, 'stall error').catch(async e => { throw new Error(e.message + ' installApp=' + ok + ' state=' + JSON.stringify({ e: last.error, b: last.busy, q: last.queued, act: last.active, inst: last.installFile, chk: last.checked }) + ' progress=' + JSON.stringify(await page.evaluate(() => window.__busy.slice(-6))) + ' main=' + JSON.stringify(await appProc.evaluate(() => { const L = global.__launcher; return { ...L.state(), queue: L.queue, busy: [...L.busy], inst: [...L.installable.keys()] }; }))); });
    slowDownload = false;
  });
  await check('Remove from library stops a running app first (no app left running without a Stop button)', async () => {
    await appProc.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); }); // "Remove" in the question
    await page.click('#app-list li[data-id="demo"]');
    await page.evaluate(() => window.api.launch('demo'));
    await until(async () => /Working on test jobs/.test(await page.textContent('#hero')), 10000, 'running');
    assert.strictEqual(await page.evaluate(() => window.api.removeApp('demo')), true);
    const left = await appProc.evaluate(() => ({ running: global.__launcher.running.has('demo'), app: !!global.__launcher.db().apps.find(a => a.id === 'demo') }));
    assert.deepStrictEqual(left, { running: false, app: false });
    assert.match(fs.readFileSync(path.join(data, 'logs', 'demo.log'), 'utf8'), /stop file seen/, 'closed the normal way');
  });
  await check('at the smallest size (900x600) nothing wraps or scrolls; Settings keeps keyboard focus inside', async () => {
    await appProc.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 600));
    await page.waitForTimeout(300);
    const m = await page.evaluate(() => ({ top: document.querySelector('.topbar').getBoundingClientRect().height, status: document.querySelector('.statusbar').getBoundingClientRect().height, scroll: document.documentElement.scrollHeight - innerHeight }));
    assert.ok(m.top <= 45 && m.status <= 34 && m.scroll <= 0, JSON.stringify(m));
    await page.screenshot({ path: path.join(process.env.SMOKE_SHOTS || tmp, 'small-window.png') }); // SMOKE_SHOTS=<folder> keeps it
    await page.click('#btn-settings');
    const f = await page.evaluate(() => ({ inCard: document.querySelector('#modal-card').contains(document.activeElement), inert: document.querySelector('.topbar').inert, toggle: !!document.querySelector('#modal-card .toggle input') && getComputedStyle(document.querySelector('#modal-card .toggle input')).display !== 'none' }));
    assert.deepStrictEqual(f, { inCard: true, inert: true, toggle: true });
    await page.keyboard.press('Escape');
    assert.strictEqual(await page.evaluate(() => document.querySelector('.topbar').inert), false);
  });
  await check('no errors in the window', async () => { assert.deepStrictEqual(pageErrors, []); });
  await check('no errors in the main process', async () => { assert.deepStrictEqual(mainErrors, []); });
  await check('library.json is valid and has a backup', async () => {
    JSON.parse(fs.readFileSync(path.join(data, 'library.json'), 'utf8'));
    assert.ok(fs.existsSync(path.join(data, 'library.json.bak')));
  });

  await appProc.close().catch(() => {});
  server.close();
  const failed = results.filter(r => r[0] === 'FAIL');
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
