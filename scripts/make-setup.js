// Builds dist-setup/SimbahLauncherSetup.exe from dist-setup/win-unpacked with installer/installer.nsi.
// Uses the NSIS that electron-builder downloads (Windows, Linux or macOS). Run after: electron-builder --win dir --x64
const path = require('path'), cp = require('child_process'), fs = require('fs');
const root = path.join(__dirname, '..');
const version = process.env.SETUP_VERSION || require(path.join(root, 'package.json')).version; // SETUP_VERSION, SETUP_OUT, SETUP_FAST (larger, built in seconds): the "next version" of test/smoke/self-update.js
(async () => {
  const src = path.join(root, 'dist-setup', 'win-unpacked');
  if (!fs.existsSync(path.join(src, 'Simbah Launcher.exe'))) throw new Error('Run "electron-builder --win dir --x64" first.');
  const nsis = await require('app-builder-lib/out/toolsets/windows').getMakeNsisPath();
  const out = process.env.SETUP_OUT || path.join(root, 'dist-setup', 'SimbahLauncherSetup.exe');
  cp.execFileSync(nsis.path, ['-V2', `-DVERSION=${version}`, `-DSRC=${src}`, `-DOUT=${out}`, `-DICON=${path.join(root, 'assets', 'icon.ico')}`, ...(process.env.SETUP_FAST ? ['-XSetCompressor /FINAL zlib'] : []),
    path.join(root, 'installer', 'installer.nsi')], { stdio: 'inherit', env: { ...process.env, ...(nsis.env || {}) } });
  console.log('Built ' + out + ' (' + version + ')');
})().catch(e => { console.error(e.message); process.exit(1); });
