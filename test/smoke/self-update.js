// Windows only, with the real setup (see .github/workflows/release.yml): the installed launcher finds a newer version on
// a fake GitHub, updates itself with the setup's window on the screen, and an app that runs goes on and is still
// restarted after a crash. Then an update in the tray (nothing is shown), and a setup on a full disk: the old launcher
// must come back.
// node test/smoke/self-update.js <installed "Simbah Launcher.exe"> <SimbahLauncherSetup.exe of version 99.0.0>
const { _electron: electron } = require('playwright');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), cp = require('child_process');
const assert = require('assert');
const { sleep, until } = require('./lib');
const [exe, setup] = process.argv.slice(2).map(f => path.resolve(f));
const data = path.join(process.env.APPDATA, 'Simbah Launcher'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-self-'));
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }, lines = f => read(f).trim().split(/\r?\n/).filter(Boolean);
const launchers = () => [...cp.execFileSync('tasklist', ['/FI', 'IMAGENAME eq Simbah Launcher.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' }).matchAll(/^"Simbah Launcher\.exe","(\d+)"/gm)].map(m => +m[1]);
// The titles of the windows on the screen: the setup's, and the launcher's
const titles = () => { const s = cp.execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-Process 'SimbahLauncherSetup','Simbah Launcher' -ErrorAction SilentlyContinue | ? { $_.MainWindowTitle } | % { $_.ProcessName + '=' + $_.MainWindowTitle }; exit 0"], { encoding: 'utf8' }); return { setup: /^SimbahLauncherSetup=(.*)/m.exec(s)?.[1].trim() || '', launcher: /^Simbah Launcher=/m.test(s) }; };
const reg = name => { try { return /REG_SZ\s+(.*)/.exec(cp.execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Simbah Launcher', '/v', name], { encoding: 'utf8' }))[1].trim(); } catch { return ''; } };
const kill = () => { try { cp.execFileSync('taskkill', ['/F', '/IM', 'Simbah Launcher.exe'], { stdio: 'ignore' }); } catch { /* none runs */ } };
let failed = 0;
async function check(title, fn) { const t0 = Date.now(); try { await fn(); console.log(`ok   ${title} (${Math.round((Date.now() - t0) / 1000)} s)`); } catch (e) { failed++; console.log(`FAIL ${title}\n     ${String(e && e.stack || e).split('\n').slice(0, 5).join('\n     ')}`); why(); } }
// after a failure: what the launcher logged, which processes run, and what is in its folders
function why() {
  const ls = d => { try { return fs.readdirSync(d).join(', '); } catch (e) { return e.code; } };
  console.log('--- launcher.log\n' + read(path.join(data, 'launcher.log')).slice(-2500) + '\n--- ' + data + ': ' + ls(data) + '\n--- downloads: ' + ls(path.join(data, 'downloads')) + '\n--- installed: ' + ls(path.dirname(exe)) + '\n--- progress: ' + read(at('progress.txt')));
  try { console.log(cp.execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | ? { $_.Name -match 'Simbah|cmd.exe|diskpart' } | % { '{0} <- {1} {2} {3}' -f $_.ProcessId,$_.ParentProcessId,$_.CreationDate,$_.CommandLine }"], { encoding: 'utf8' }).slice(0, 4000)); } catch (e) { console.log(String(e)); }
}

let looked = 0; // TEMPORARY
function look(name, on) {
  if (!on || (name !== 'min' && looked++ > 3)) return;
  const f = path.join(dir, 'look.jpg'), ps = path.join(dir, 'look.ps1');
  fs.writeFileSync(ps, `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n); [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int n);'; if ('${name}' -eq 'min') { Get-Process WindowsTerminal,conhost -ErrorAction SilentlyContinue | ? { $_.MainWindowHandle -ne 0 } | % { 'minimized ' + $_.ProcessName; [void][W.U]::ShowWindowAsync($_.MainWindowHandle, 6) }; exit 0 }; $t = New-Object System.Text.StringBuilder 300; [void][W.U]::GetWindowText([W.U]::GetForegroundWindow(), $t, 300); 'In front: ' + $t.ToString(); Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g = [System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${f}', [System.Drawing.Imaging.ImageFormat]::Jpeg)`);
  try { console.log(name + ': ' + cp.execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps], { encoding: 'utf8' }).trim()); if (name === 'min') return; const b = fs.readFileSync(f).toString('base64'); for (let i = 0, n = 0; i < b.length; i += 4000, n++) console.log(`LOOK ${name}${looked} ${n} ${b.slice(i, i + 4000)}`); } catch (e) { console.log(String(e).slice(0, 300)); }
}
// the app: counts its starts, says every second that it lives, and crashes when it is told to
const js = path.join(dir, 'bot.js'), at = n => path.join(dir, n), alive = () => Date.now() - Number(read(at('alive'))) < 3000;
fs.writeFileSync(js, `const fs = require('fs'), d = __dirname; fs.appendFileSync(d + '/starts.txt', 'continued=' + process.env.SIMBAH_SESSION_CONTINUED + '\\n');
setInterval(() => { fs.writeFileSync(d + '/alive', String(Date.now())); if (fs.existsSync(d + '/crash')) { fs.rmSync(d + '/crash'); process.exit(3); } if (fs.existsSync(d + '/quit')) process.exit(0); }, 500);`);

(async () => {
  const size = fs.statSync(setup).size, digest = 'sha256:' + crypto.createHash('sha256').update(fs.readFileSync(setup)).digest('hex');
  const server = http.createServer((req, res) => {
    const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url.startsWith('/users/')) return json([]);
    if (req.url === '/repos/SimonSohlberg/simbah-launcher/releases/latest') return json({ tag_name: 'v99.0.0', body: 'Test', assets: [{ name: 'SimbahLauncherSetup.exe', url: `http://127.0.0.1:${server.address().port}/setup`, size, digest }] });
    if (req.url === '/setup') { res.writeHead(200, { 'Content-Length': size }); return fs.createReadStream(setup).pipe(res); }
    json({}, 404);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  kill(); fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, 'library.json'), JSON.stringify({ settings: { guideSeen: true, syncLibrary: false }, deleted: [], pending: {}, apps: [{ id: 'bot', name: 'Bot', target: process.execPath, args: `"${js}"`, cwd: dir, autoRestart: true, runHidden: true, addedAt: 1 }] }));
  const env = { ...process.env, LAUNCHER_TEST: '1', LAUNCHER_GITHUB_API: `http://127.0.0.1:${server.address().port}` }; delete env.ELECTRON_RUN_AS_NODE;
  const proc = await electron.launch({ executablePath: exe, args: [], env }), page = await proc.firstWindow();
  await proc.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  const old = await proc.evaluate(() => process.pid);

  await check('the installed launcher updates itself from GitHub, starts again, and the app that runs goes on', async () => {
    await until(() => page.evaluate(() => typeof state === 'object' && !!state.version), 'the window', 20000);
    await page.evaluate(() => window.api.launch('bot')); await until(alive, 'the app', 15000);
    await until(() => page.isVisible('text=Update launcher to 99.0.0'), 'the update', 60000);
    look('min', true); await proc.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus()); await sleep(1500); look('before', true); // TEMPORARY
    const t0 = Date.now(); await page.click('#btn-self-update');
    await until(() => !launchers().includes(old), 'the old launcher to close', 60000); console.log(`     closed after ${Math.round((Date.now() - t0) / 1000)} s`);
    let shown = '', gap = 0; // gap: looks at the screen with neither the setup's window nor the launcher's on it
    await until(() => { const w = titles(); shown ||= w.setup; if (!w.setup && !w.launcher) gap++; look('setup', w.setup); return w.launcher && reg('DisplayVersion') === '99.0.0'; }, 'the new launcher', 120000); console.log(`     open again after ${Math.round((Date.now() - t0) / 1000)} s; the setup showed "${shown}", nothing on the screen ${gap} times`);
    assert.strictEqual(shown, 'Simbah Launcher Setup', 'the user sees what happens');
    await until(() => !titles().setup, 'the setup to close by itself', 10000);
    assert.ok(fs.existsSync(exe) && !fs.existsSync(path.dirname(exe) + '.old'), 'the old files are gone');
    assert.ok(alive(), 'the app goes on'); assert.strictEqual(lines(at('starts.txt')).length, 1, 'and was not started again');
  });
  await check('"Restart if it crashes" still works for that app: the new launcher did not start it itself', async () => {
    await until(() => (read(path.join(data, 'launcher.log')).match(/ started\r?\n?/g) || []).length >= 2, 'the log of the new launcher'); await sleep(8000); // time to find the app
    fs.writeFileSync(at('crash'), '');
    await until(() => lines(at('starts.txt')).length === 2, 'the second start', 30000).catch(e => { throw new Error(e.message + '\n' + read(path.join(data, 'launcher.log')).slice(-1500)); });
    assert.strictEqual(lines(at('starts.txt'))[1], 'continued=1', 'in the same session');
    fs.writeFileSync(at('quit'), ''); await sleep(1500);
  });
  await check('an update in the tray shows nothing, and the new launcher starts there', async () => {
    kill(); await sleep(1500); fs.writeFileSync(path.join(data, 'start-hidden.flag'), 'tray');
    let ended = false; cp.spawn(setup, ['/S', '/run'], { stdio: 'ignore' }).on('exit', () => { ended = true; });
    await until(() => { assert.deepStrictEqual(titles(), { setup: '', launcher: false }); return ended && launchers().length > 0; }, 'the launcher', 90000);
    for (const end = Date.now() + 5000; Date.now() < end;) assert.deepStrictEqual(titles(), { setup: '', launcher: false });
  });
  await check('a setup on a full disk: the version that was there comes back and starts', async () => {
    kill(); await sleep(1500);
    const vhd = at('small.vhdx'), dp = at('diskpart.txt'), home = 'T:\\Simbah Launcher', progress = at('progress.txt');
    const sizeOf = d => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? sizeOf(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0), mb = Math.round(sizeOf(path.dirname(exe)) / 1048576 * 1.5); // room for one version and a half
    fs.writeFileSync(dp, `create vdisk file="${vhd}" maximum=${mb} type=expandable\r\nselect vdisk file="${vhd}"\r\nattach vdisk\r\ncreate partition primary\r\nformat fs=ntfs quick\r\nassign letter=T\r\n`);
    cp.execFileSync('diskpart', ['/s', dp], { stdio: 'ignore' }); await until(() => fs.existsSync('T:\\'), 'the small disk', 30000);
    const run = () => cp.spawn(setup, [`/S /progress "${progress}" /D=${home}`], { windowsVerbatimArguments: true, stdio: 'ignore' });
    run(); await until(() => /100 Done/.test(read(progress)), 'the first install', 90000); await until(() => launchers().length, 'its launcher'); await sleep(3000);
    fs.rmSync(progress, { force: true }); fs.writeFileSync(path.join(home, 'old.txt'), 'the old version');
    const second = run(); // needs room for both versions: there is none
    await until(() => /100 (Done|Error)/.test(read(progress)), 'the second setup', 90000); console.log(`     ${mb} MB disk: ` + lines(progress).join(' | '));
    await until(() => fs.existsSync(path.join(home, 'old.txt')) && launchers().length > 0, 'the old launcher back', 30000).catch(e => { throw new Error(e.message + ' ' + fs.readdirSync('T:\\')); });
    assert.ok(!fs.existsSync(home + '.old')); second.kill(); // its message box waits for a click
    kill(); await sleep(1500); fs.writeFileSync(dp, `select vdisk file="${vhd}"\r\ndetach vdisk\r\n`); try { cp.execFileSync('diskpart', ['/s', dp], { stdio: 'ignore' }); } catch { /* the small disk is still in use: the test PC is thrown away */ }
  });
  server.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
