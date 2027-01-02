'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const { readPeInfo, peChecksum, stripPeSignature } = require(path.join(ROOT, 'build-exe.js'));

function makeFakePe({ is64 = true, sectionRaw = Buffer.alloc(64, 0xaa), cert = null, extraTrailing = null } = {}) {
  const peOff = 0x80;
  const optSize = is64 ? 240 : 224;
  const secOff = peOff + 24 + optSize;
  const secRawPtr = 0x200;
  const secEnd = secRawPtr + sectionRaw.length;
  const certOff = cert ? secEnd : 0;
  const certLen = cert ? cert.length : 0;
  const total = secEnd + certLen + (extraTrailing ? extraTrailing.length : 0);
  const buf = Buffer.alloc(total);

  buf.writeUInt16LE(0x5a4d, 0); // MZ
  buf.writeUInt32LE(peOff, 0x3c);
  buf.writeUInt32LE(0x00004550, peOff); // PE\0\0
  buf.writeUInt16LE(1, peOff + 6); // NumberOfSections
  buf.writeUInt16LE(optSize, peOff + 20);

  const opt = peOff + 24;
  buf.writeUInt16LE(is64 ? 0x20b : 0x10b, opt);
  buf.writeUInt32LE(16, opt + (is64 ? 108 : 92)); // NumberOfRvaAndSizes
  const certDirOff = opt + (is64 ? 112 : 96) + 32;
  buf.writeUInt32LE(certOff, certDirOff);
  buf.writeUInt32LE(certLen, certDirOff + 4);

  // Single section header
  buf.write('.text', secOff, 'ascii');
  buf.writeUInt32LE(sectionRaw.length, secOff + 8);
  buf.writeUInt32LE(0x1000, secOff + 12);
  buf.writeUInt32LE(sectionRaw.length, secOff + 16);
  buf.writeUInt32LE(secRawPtr, secOff + 20);
  sectionRaw.copy(buf, secRawPtr);

  if (cert) cert.copy(buf, certOff);
  if (extraTrailing) extraTrailing.copy(buf, secEnd + certLen);
  buf.writeUInt32LE(peChecksum(buf), opt + 64);
  return buf;
}

describe('build-exe PE signature stripping and checksum', () => {
  it('strips trailing Authenticode certificate table and updates PE CheckSum', () => {
    const cert = Buffer.alloc(48, 0x55);
    const signed = makeFakePe({ cert });
    const before = readPeInfo(signed);
    assert.equal(before.certOffset, 0x240);
    assert.equal(before.certSize, 48);

    const stripped = stripPeSignature(signed);
    assert.equal(stripped.length, 0x240);
    const after = readPeInfo(stripped);
    assert.equal(after.certOffset, 0);
    assert.equal(after.certSize, 0);
    assert.equal(after.checksum, peChecksum(stripped));
  });

  it('clears overlapping certificate directory without truncating section data', () => {
    const malformed = makeFakePe({ sectionRaw: Buffer.alloc(128, 0xbb) });
    const info = readPeInfo(malformed);
    // Simulate postject overwriting cert area with a new section while leaving stale cert pointers.
    malformed.writeUInt32LE(0x200, info.certDirOff);
    malformed.writeUInt32LE(64, info.certDirOff + 4);

    const fixed = stripPeSignature(malformed);
    assert.equal(fixed.length, malformed.length);
    const after = readPeInfo(fixed);
    assert.equal(after.certOffset, 0);
    assert.equal(after.certSize, 0);
    assert.equal(after.checksum, peChecksum(fixed));
  });

  it('handles PE32 (32-bit) binaries and non-PE buffers safely', () => {
    const pe32 = makeFakePe({ is64: false, cert: Buffer.alloc(32, 0x33) });
    const stripped = stripPeSignature(pe32);
    const after = readPeInfo(stripped);
    assert.equal(after.is64, false);
    assert.equal(after.certOffset, 0);
    assert.equal(after.certSize, 0);
    assert.equal(after.checksum, peChecksum(stripped));

    const notPe = Buffer.from('not a pe file');
    assert.equal(readPeInfo(notPe), null);
    assert.deepEqual(stripPeSignature(notPe), notPe);
  });

  if (process.platform === 'win32') {
    it('matches the real node.exe PE CheckSum when populated on Windows', () => {
      const nodeBuf = fs.readFileSync(process.execPath);
      const info = readPeInfo(nodeBuf);
      assert.ok(info);
      if (info.checksum !== 0) assert.equal(info.checksum, peChecksum(nodeBuf));
      else assert.ok(peChecksum(nodeBuf) > 0);
    });
  }
});
