// TEMPORARY: measures which way of starting a .bat shows no window on Windows. Removed before the merge.
const cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'probe-')), 'My App'); fs.mkdirSync(dir);
const bat = path.join(dir, 'tool.cmd'), mark = path.join(dir, 'mark.txt');
fs.writeFileSync(bat, '@echo hello %1 >> mark.txt\r\n@echo to the log\r\n@if "%2"=="quick" exit /b 7\r\n@ping -n 60 127.0.0.1 >nul\r\n');
const ps1 = path.join(dir, 'win.ps1');
fs.writeFileSync(ps1, `Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class W { delegate bool P(IntPtr h, IntPtr l); [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
public static List<string> L() { var r = new List<string>(); EnumWindows((h, l) => { if (IsWindowVisible(h)) { var t = new StringBuilder(200); GetWindowText(h, t, 200); var c = new StringBuilder(200); GetClassName(h, c, 200); r.Add(h + "|" + c + "|" + t); } return true; }, IntPtr.Zero); return r; } }
"@
[W]::L() | % { $_ }`);
const wins = () => cp.execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).filter(Boolean);
const pings = () => (cp.execFileSync('tasklist', ['/FI', 'IMAGENAME eq PING.EXE', '/NH'], { encoding: 'utf8' }).match(/ping\.exe/gi) || []).length;
const line = quick => `"${['"' + bat + '"', '"a b"', ...(quick ? ['quick'] : [])].join(' ')}"`;
const ps = (script, q) => ({ cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', script], env: { L_ARGS: '/d /s /c ' + line(q) } });
const V = {
  'now, window wanted': q => ({ cmd: 'cmd.exe', args: ['/d', '/s', '/c', line(q)], verbatim: true, show: true }),
  'now, in the background': q => ({ cmd: 'cmd.exe', args: ['/d', '/s', '/c', line(q)], verbatim: true }),
  'Start-Process Hidden': q => ps('$p=Start-Process cmd.exe -ArgumentList $env:L_ARGS -WindowStyle Hidden -PassThru; $null=$p.Handle; $p.WaitForExit(); exit $p.ExitCode', q),
  'Process CreateNoWindow': q => ps('$i=New-Object Diagnostics.ProcessStartInfo cmd.exe,$env:L_ARGS; $i.UseShellExecute=$false; $i.CreateNoWindow=$true; $p=[Diagnostics.Process]::Start($i); $p.WaitForExit(); exit $p.ExitCode', q),
  'Process ShellExecute Hidden': q => ps("$i=New-Object Diagnostics.ProcessStartInfo cmd.exe,$env:L_ARGS; $i.WindowStyle='Hidden'; $p=[Diagnostics.Process]::Start($i); $p.WaitForExit(); exit $p.ExitCode", q),
  'conhost --headless': q => ({ cmd: 'conhost.exe', args: ['--headless', 'cmd.exe', '/d', '/s', '/c', line(q)], verbatim: true }),
};
const start = (o, log) => { const out = fs.openSync(log, 'a'), t = Date.now(); const c = cp.spawn(o.cmd, o.args, { cwd: dir, detached: true, windowsVerbatimArguments: !!o.verbatim, windowsHide: !o.show, stdio: ['ignore', out, out], env: { ...process.env, ...o.env } }); fs.closeSync(out);
  c.done = new Promise(r => c.on('exit', code => r({ code, ms: Date.now() - t })).on('error', e => r({ err: e.message }))); return c; };
(async () => {
  console.log('start: ' + JSON.stringify(wins()));
  for (const [name, f] of Object.entries(V)) {
    fs.rmSync(mark, { force: true }); const log = path.join(dir, 'log.txt'); fs.writeFileSync(log, '');
    const before = new Set(wins()), c = start(f(false), log); await sleep(6000);
    const news = wins().filter(w => !before.has(w)), running = pings();
    cp.spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F']); await sleep(700);
    const left = pings(), text = fs.readFileSync(log, 'utf8'), marked = fs.existsSync(mark) && fs.readFileSync(mark, 'utf8').trim();
    const q = await Promise.race([start(f(true), log).done, sleep(12000).then(() => 'no exit')]);
    console.log(JSON.stringify({ name, newWindows: news, pingRuns: running, pingLeftAfterStop: left, marked, log: text.slice(0, 600), exit7: q }));
    if (left) cp.spawnSync('taskkill', ['/IM', 'PING.EXE', '/F']);
  }
})();
