// Shared by the smoke tests: checks, waiting, and "PCs" (a real launcher each, with its own data folder, Desktop and Downloads).
const { _electron: electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
const root = path.join(__dirname, '..', '..'), IS_WIN = process.platform === 'win32';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what, ms = 10000) => {
  for (const end = Date.now() + ms; ;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('Timed out waiting for ' + what); await sleep(100); }
};
// name: of the test (its temp folder); github: () => the address of the fake GitHub
function suite(name, github) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `launcher-${name}-`)), shots = process.env.SMOKE_SHOTS || tmp;
  const results = [], pcs = [], errorsSeen = [];
  async function check(title, fn) {
    const t0 = Date.now();
    try { await fn(); results.push(true); console.log(`ok   ${title} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
    catch (e) { results.push(false); console.log('FAIL ' + title + '\n     ' + String(e && e.stack || e).split('\n').slice(0, 25).join('\n     ')); for (const p of pcs) await p.evaluate(() => closeModal()).catch(() => {}); } // no open dialog for the next check
  }
  // One PC. oneDrive: a shared folder, or '' for none.
  async function startPc(pc, { lib, oneDrive = '', env: more = {} } = {}) {
    const dir = path.join(tmp, pc), data = path.join(dir, 'data');
    fs.mkdirSync(data, { recursive: true });
    for (const d of ['Desktop', 'Downloads', 'Documents']) fs.mkdirSync(path.join(dir, d), { recursive: true });
    if (lib) fs.writeFileSync(path.join(data, 'library.json'), JSON.stringify({ deleted: [], pending: {}, ...lib }));
    const env = { ...process.env, LAUNCHER_TEST: '1', LAUNCHER_HELD_SECS: '1', LAUNCHER_STALL_SECS: '3', LAUNCHER_DATA: data, LAUNCHER_GITHUB_API: github(), LAUNCHER_ONEDRIVE: oneDrive, OneDrive: '', OneDriveConsumer: '', OneDriveCommercial: '', ...more };
    delete env.ELECTRON_RUN_AS_NODE;
    const proc = await electron.launch({ executablePath: require(path.join(root, 'node_modules', 'electron')), args: [root, '--no-sandbox'], env });
    // the test's own folders, and no real dialogs: dialogs = what the next questions answer
    await proc.evaluate(({ app, dialog, shell }, d) => {
      for (const k of ['desktop', 'downloads', 'documents']) app.setPath(k, d[k]);
      global.__t = { asked: [], opened: [], shown: [], save: '', open: '', answer: 0 };
      dialog.showMessageBox = async (...a) => { global.__t.asked.push(a.at(-1)); return { response: global.__t.answer }; };
      dialog.showSaveDialog = async () => ({ canceled: !global.__t.save, filePath: global.__t.save });
      dialog.showOpenDialog = async () => ({ canceled: !global.__t.open, filePaths: [global.__t.open] });
      shell.openExternal = async u => { global.__t.opened.push(u); };
      shell.showItemInFolder = f => { global.__t.shown.push(f); };
    }, { desktop: path.join(dir, 'Desktop'), downloads: path.join(dir, 'Downloads'), documents: path.join(dir, 'Documents') });
    const page = await proc.firstWindow(); page.setDefaultTimeout(8000); pcs.push(page);
    page.on('pageerror', e => errorsSeen.push(pc + ' window: ' + e));
    page.on('console', m => { if (m.type() === 'error') errorsSeen.push(pc + ' window: ' + m.text()); });
    proc.process().stderr.on('data', d => { const t = String(d); if (/(Type|Reference|Range)Error|Unhandled/.test(t)) errorsSeen.push(pc + ' main: ' + t.trim()); });
    await page.waitForLoadState('domcontentloaded');
    await until(() => page.evaluate(() => typeof state === 'object' && !!state.version), pc + ' to draw', 15000);
    return { name: pc, dir, data, proc, page, state: () => page.evaluate(() => window.api.state()), t: fn => proc.evaluate(fn), set: v => proc.evaluate((_e, v) => Object.assign(global.__t, v), v),
      app: async n => (await page.evaluate(() => window.api.state())).apps.find(a => a.name === n),
      shot: f => page.screenshot({ path: path.join(shots, f + '.png') }) };
  }
  function finish() {
    const failed = results.filter(r => !r).length;
    console.log(`\n${results.length - failed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
  return { tmp, check, startPc, errorsSeen, finish };
}
module.exports = { root, IS_WIN, sleep, until, suite };
