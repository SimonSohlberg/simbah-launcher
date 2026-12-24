// The text of a GitHub release: "What changed" from the top entry of SIMBAH-NOTES.md (the launcher shows its start in the
// update question). Usage: node scripts/release-notes.js [version]
const fs = require('fs'), path = require('path');
function releaseNotes(notes, version) {
  const top = String(notes).replace(/\r/g, '').split(/^## /m)[1] || '';
  const changed = top.includes(version) ? /^What changed:\n([\s\S]*?)(?=\n\n[A-Z]|$(?![\s\S]))/m.exec(top) : null;
  return (changed ? changed[1].trim() + '\n\n' : '') + 'Install: download SimbahLauncherSetup.exe and run it. It installs or updates and keeps your library and settings.\n';
}
module.exports = { releaseNotes };
if (require.main === module) {
  const root = path.join(__dirname, '..');
  process.stdout.write(releaseNotes(fs.readFileSync(path.join(root, 'SIMBAH-NOTES.md'), 'utf8'), process.argv[2] || require(path.join(root, 'package.json')).version));
}
