// Build the zero-install client package: Node SEA single exe (embedded runtime) + page + asset pack + slim archive snapshot
// usage: npm run build:exe (dev machine needs Node>=20; Node>=25.5 uses native --build-sea, older Node falls back to postject)
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync, execSync } = require('child_process');

const ROOT = __dirname;
const SENTINEL_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

// Parse minimal PE32/PE32+ header fields needed to strip Authenticode signatures and recompute CheckSum.
function readPeInfo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x40 || buf.readUInt16LE(0) !== 0x5a4d) return null;
  const pe = buf.readUInt32LE(0x3c);
  if (pe < 0x40 || pe + 24 > buf.length || buf.readUInt32LE(pe) !== 0x00004550) return null;
  const numSections = buf.readUInt16LE(pe + 6);
  const optSize = buf.readUInt16LE(pe + 20);
  const opt = pe + 24;
  if (opt + optSize > buf.length || optSize < 96) return null;
  const magic = buf.readUInt16LE(opt);
  if (magic !== 0x10b && magic !== 0x20b) return null;
  const is64 = magic === 0x20b;
  const ddCountOff = opt + (is64 ? 108 : 92);
  const ddOff = opt + (is64 ? 112 : 96);
  if (ddOff > opt + optSize) return null;
  const ddCount = buf.readUInt32LE(ddCountOff);
  const hasCertDir = ddCount > 4 && ddOff + 40 <= opt + optSize;
  const certDirOff = hasCertDir ? ddOff + 32 : -1;
  const certOffset = hasCertDir ? buf.readUInt32LE(certDirOff) : 0;
  const certSize = hasCertDir ? buf.readUInt32LE(certDirOff + 4) : 0;
  const secStart = opt + optSize;
  if (secStart + numSections * 40 > buf.length) return null;
  let maxSectionRawEnd = secStart + numSections * 40;
  for (let i = 0; i < numSections; i++) {
    const s = secStart + i * 40;
    const rawSize = buf.readUInt32LE(s + 16);
    const rawPtr = buf.readUInt32LE(s + 20);
    if (rawSize > 0 && rawPtr + rawSize > maxSectionRawEnd) maxSectionRawEnd = rawPtr + rawSize;
  }
  return {
    pe,
    opt,
    is64,
    checksumOff: opt + 64,
    checksum: buf.readUInt32LE(opt + 64),
    certDirOff,
    certOffset,
    certSize,
    maxSectionRawEnd,
  };
}

// Standard Windows PE CheckSumMappedFile algorithm (16-bit carry-folded sum skipping CheckSum field + file length).
function peChecksum(buf) {
  const info = readPeInfo(buf);
  if (!info) throw new Error('Not a valid PE binary');
  const csumOff = info.checksumOff;
  let sum = 0;
  for (let i = 0; i < buf.length; i += 2) {
    if (i === csumOff || i === csumOff + 2) continue;
    sum += i + 1 < buf.length ? buf.readUInt16LE(i) : buf[i];
    sum = (sum & 0xffff) + (sum >>> 16);
  }
  sum = (sum & 0xffff) + (sum >>> 16);
  return (sum + buf.length) >>> 0;
}

// Strip Authenticode Certificate Table before/after SEA injection so new .rsrc sections never overlap stale cert pointers.
function stripPeSignature(buf) {
  const info = readPeInfo(buf);
  if (!info) return Buffer.from(buf);
  let out = Buffer.from(buf);
  if (info.certDirOff >= 0 && (info.certOffset || info.certSize)) {
    if (info.certOffset >= info.maxSectionRawEnd && info.certOffset + info.certSize === out.length) {
      out = out.subarray(0, info.certOffset);
    }
    out.writeUInt32LE(0, info.certDirOff);
    out.writeUInt32LE(0, info.certDirOff + 4);
  }
  out.writeUInt32LE(peChecksum(out), info.checksumOff);
  return out;
}

function finalizePe(filePath) {
  const raw = fs.readFileSync(filePath);
  if (!readPeInfo(raw)) return null;
  const clean = stripPeSignature(raw);
  const verified = readPeInfo(clean);
  if (verified.certOffset !== 0 || verified.certSize !== 0) {
    throw new Error('Failed to clear PE Certificate Table');
  }
  fs.writeFileSync(filePath, clean);
  return verified;
}

function supportsNativeBuildSea(nodeExec = process.execPath) {
  try {
    return execFileSync(nodeExec, ['--help'], { encoding: 'utf8' }).includes('--build-sea');
  } catch (e) {
    return false;
  }
}

function packageFiles(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const name = prefix + entry.name;
    if (entry.isDirectory()) return packageFiles(path.join(dir, entry.name), name + '/');
    if (!entry.isFile()) throw new Error('Unexpected package entry: ' + name);
    return [name];
  }).sort();
}

function buildRelease() {
  const hostBuf = fs.readFileSync(process.execPath);
  if (!readPeInfo(hostBuf)) {
    throw new Error('build:exe requires a Windows PE Node executable');
  }
  const output = path.join(ROOT, 'release');
  const WORK = fs.mkdtempSync(path.join(ROOT, '.sea-work-'));
  const REL = fs.mkdtempSync(path.join(ROOT, '.release-stage-'));
  try {
    const exe = path.join(REL, 'tisreo.exe');
    const baseExe = path.join(WORK, 'node-unsigned.exe');
    fs.writeFileSync(baseExe, stripPeSignature(hostBuf));

    const cfgPath = path.join(WORK, 'sea-config.json');
    if (supportsNativeBuildSea()) {
      fs.writeFileSync(cfgPath, JSON.stringify({
        main: path.join(ROOT, 'server.js'),
        output: exe,
        executable: baseExe,
        disableExperimentalSEAWarning: true,
      }, null, 2));
      execFileSync(process.execPath, ['--build-sea', cfgPath], { cwd: ROOT, stdio: 'inherit' });
    } else {
      const blobPath = path.join(WORK, 'sea-prep.blob');
      fs.writeFileSync(cfgPath, JSON.stringify({
        main: path.join(ROOT, 'server.js'),
        output: blobPath,
        disableExperimentalSEAWarning: true,
      }, null, 2));
      execFileSync(process.execPath, ['--experimental-sea-config', cfgPath], { cwd: ROOT, stdio: 'inherit' });
      fs.copyFileSync(baseExe, exe);
      execSync(`npx --yes postject "${exe}" NODE_SEA_BLOB "${blobPath}" --sentinel-fuse ${SENTINEL_FUSE}`, { cwd: ROOT, stdio: 'inherit' });
    }
    if (!finalizePe(exe)) {
      throw new Error('Generated tisreo.exe is not a valid Windows PE binary');
    }

    fs.copyFileSync(path.join(ROOT, 'index.html'), path.join(REL, 'index.html'));
    for (const f of ['style.css', 'model.js', 'app.js']) fs.copyFileSync(path.join(ROOT, f), path.join(REL, f));
    fs.copyFileSync(path.join(ROOT, 'assets.pack'), path.join(REL, 'assets.pack'));
    fs.mkdirSync(path.join(REL, 'data'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'data', 'shaiyou_archive.json'), path.join(REL, 'data', 'shaiyou_archive.json'));
    fs.writeFileSync(path.join(REL, 'README.txt'), [
      'Tisreo Contract Placement Calculator v' + require('./package.json').version + ' (client edition)',
      '',
      'Usage: double-click tisreo.exe; the browser opens at http://localhost:8642.',
      'No installation required: the Node runtime is embedded in the executable.',
      'Requires 64-bit Windows 10/11.',
      '',
      'Optional commands (run in cmd):',
      '  tisreo.exe --install-autostart   start hidden watchdog at logon',
      '  tisreo.exe --status              print server / save status',
      '  To stop: end the tisreo.exe processes in Task Manager.',
      '',
      'Notes:',
      '- Saves are created at data/heroes_data.json next to the exe and shared',
      '  by every browser on the same address.',
      '- History: data/backups/ keeps up to 20 previous saves. Restore from My layouts.',
      '- Upgrade: close old tabs, stop the old executable, extract into a new folder,',
      '  and copy your save and backup history into the new data folder.',
      '- The hero catalogue is a release-time snapshot (data/shaiyou_archive.json).',
      '  The in-app refresh button needs your own API credential file',
      '  (data/shaiyou_auth.json), which is not included.',
      '- The exe is unsigned: SmartScreen or antivirus may warn about an unknown',
      '  publisher; verify the ZIP checksum against the release notes before running.',
      '- assets.pack contains game icons, portraits and Apple fonts for personal',
      '  use only; do not redistribute.',
    ].join('\r\n'), 'utf8');

    const expected = ['README.txt', 'app.js', 'assets.pack', 'data/shaiyou_archive.json',
      'index.html', 'model.js', 'style.css', 'tisreo.exe'];
    const cleanPackage = dir => packageFiles(dir).join('\n') === expected.join('\n');
    if (!cleanPackage(REL)) throw new Error('Unexpected files in staged release');
    // A previous test run may have created saves. Never delete or redistribute them.
    if (fs.existsSync(output)) {
      if (cleanPackage(output)) fs.rmSync(output, { recursive: true });
      else {
        const previous = path.join(ROOT, 'data', `previous-release-${Date.now()}`);
        fs.mkdirSync(path.dirname(previous), { recursive: true });
        fs.renameSync(output, previous);
        console.log('Previous release preserved at ' + previous);
      }
    }
    fs.renameSync(REL, output);
    console.log('release ready: ' + packageFiles(output).join(', '));
  } finally {
    fs.rmSync(WORK, { recursive: true, force: true });
    if (fs.existsSync(REL)) fs.rmSync(REL, { recursive: true, force: true });
  }
}

if (require.main === module) buildRelease();

module.exports = { readPeInfo, peChecksum, stripPeSignature, finalizePe, supportsNativeBuildSea, buildRelease };
