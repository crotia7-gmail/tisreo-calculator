// Build the zero-install client package: Node SEA single exe (embedded runtime) + page + asset pack + slim archive snapshot
// usage: npm run build:exe (dev machine needs Node>=20 and npm; postject fetched via npx)
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const ROOT = __dirname;
const REL = path.join(ROOT, 'release');
fs.mkdirSync(REL, { recursive: true });
fs.writeFileSync(path.join(ROOT, 'sea-config.json'), JSON.stringify({
  main: 'server.js', output: 'sea-prep.blob', disableExperimentalSEAWarning: true,
}, null, 2));
execSync('node --experimental-sea-config sea-config.json', { cwd: ROOT, stdio: 'inherit' });
const exe = path.join(REL, 'tisreo.exe');
fs.copyFileSync(process.execPath, exe);
execSync('npx --yes postject "' + exe + '" NODE_SEA_BLOB sea-prep.blob --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2', { cwd: ROOT, stdio: 'inherit' });
fs.copyFileSync(path.join(ROOT, 'index.html'), path.join(REL, 'index.html'));
for (const f of ['style.css', 'model.js', 'app.js']) fs.copyFileSync(path.join(ROOT, f), path.join(REL, f));
fs.copyFileSync(path.join(ROOT, 'assets.pack'), path.join(REL, 'assets.pack'));
fs.mkdirSync(path.join(REL, 'data'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'data', 'shaiyou_archive.json'), path.join(REL, 'data', 'shaiyou_archive.json'));
fs.writeFileSync(path.join(REL, 'README.txt'), [
  'Tisreo Contract Placement Calculator (client edition)',
  '',
  'Usage: double-click tisreo.exe; the browser opens at http://localhost:8642.',
  'No installation required: the Node runtime is embedded in the executable.',
  '',
  'Optional commands (run in cmd):',
  '  tisreo.exe --install-autostart   start hidden watchdog at logon',
  '  tisreo.exe --status              print server / save status',
  '  To stop: end the tisreo.exe processes in Task Manager.',
  '',
  'Notes:',
  '- Saves are created at data/heroes_data.json next to the exe and shared',
  '  by every browser on the same address.',
  '- The hero catalogue is a release-time snapshot (data/shaiyou_archive.json).',
  '  The in-app refresh button needs your own API credential file',
  '  (data/shaiyou_auth.json), which is not included.',
  '- The exe is unsigned: SmartScreen may warn about an unknown publisher;',
  '  verify the ZIP checksum against the release notes before running.',
  '- assets.pack contains game icons, portraits and Apple fonts for personal',
  '  use only; do not redistribute.',
].join('\r\n'), 'utf8');
console.log('release ready: ' + fs.readdirSync(REL).join(', '));
