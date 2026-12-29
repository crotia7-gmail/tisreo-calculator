'use strict';
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const { createAppServer, createPack, getStatus, validSave, autostartPath } = require(path.join(ROOT, 'server.js'));

function makeSavePayload(overrides = {}) {
  return Object.assign({
    fmtVer: 2,
    heroes: [
      { id: 1, name: '艾尔文', stars: 6, tags: [true, true, false, false, false, false, false, false, false, false, false, false], unit: [false, false, false, true, true, true, false, false], jobs: [3, 4, 5] },
    ],
    heroSeq: 2,
    assign: { I2: 1 },
    slotUnit: { I2: 5 },
    tagNames: ['主角光环', '光辉军团', '光之起源', '帝国之辉', '黑暗轮回', '公主联盟', '战略大师', '流星直击', '传说彼端', '时空枢纽', '超凡领域', '梦幻转生'],
    lockedSlots: [],
    plans: [],
    savedAt: 1700000000000,
  }, overrides);
}

function request(port, method, urlPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      method,
      path: urlPath,
      headers: Object.assign({
        Host: `127.0.0.1:${port}`,
        Origin: `http://127.0.0.1:${port}`,
      }, headers),
    }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', c => { raw += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch (e) {}
        resolve({ status: res.statusCode, headers: res.headers, raw, json });
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

describe('Legacy save migration (applySave)', () => {
  const modelSrc = fs.readFileSync(path.join(ROOT, 'model.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const start = appSrc.indexOf('function applySave(d){');
  const end = appSrc.indexOf('\nasync function boot(){', start);
  const applySaveSrc = appSrc.slice(start, end);

  function runApplySave(input) {
    const ctx = vm.createContext({ Array, Set, Math, Object });
    vm.runInContext(modelSrc + '\nObject.assign(globalThis,{UNITS,TAG_NAMES,CIRCLES,SLOT_IDS,SLOT_CIRCLE});', ctx);
    ctx.tagNames = [...ctx.TAG_NAMES];
    ctx.heroes = [];
    ctx.heroSeq = 1;
    ctx.plans = [];
    ctx.slotUnit = {};
    ctx.assign = {};
    for (const s of ctx.SLOT_IDS) {
      ctx.slotUnit[s] = ctx.CIRCLES[ctx.SLOT_CIRCLE[s]].unitDef[s];
      ctx.assign[s] = null;
    }
    ctx.lockedSlots = new Set();
    ctx.renderResult = () => {};
    ctx.fillMissingJobs = () => {};
    vm.runInContext(applySaveSrc, ctx);
    const ok = ctx.applySave(structuredClone(input));
    return { ok, ctx };
  }

  it('migrates 9-unit arrays idempotently, short tag names, stars, and invalid placements', () => {
    const legacy = {
      // fmtVer omitted (old format)
      heroes: [
        // 9-length unit array: idx7=legacy assassin (true), idx8=flier (true) -> idx7=flier (true)
        { id: 1, name: '雪莉', stars: 0, tags: Array(12).fill(false), unit: [false, false, false, false, false, false, false, true, true] },
        // excluded hero still placed in save -> must be self-healed out of assign
        { id: 2, name: '利昂', stars: 9, tags: Array(12).fill(false), unit: [false, false, false, true, false, false, false, false], excluded: true },
        // valid hero placed on incompatible slot -> must be self-healed out of assign
        { id: 3, name: '拉娜', stars: 6, tags: Array(12).fill(false), unit: [true, false, false, false, false, false, false, false] },
      ],
      assign: { C1: 1, W6: 2, I2: 3 },
      slotUnit: { C1: 0, W6: 3, I2: 0 }, // untrusted in old fmtVer -> reset to game defaults (C1=fly(7), W6=cav(3), I2=inf(5))
      lockedSlots: ['C1', 'W6', 'I2'],
      tagNames: ['主角', '光辉', '起源', '帝国', '黑暗', '公主', '战略', '流星', '传说', '时空', '超凡', '转生'],
    };

    const { ok, ctx } = runApplySave(legacy);
    assert.equal(ok, true);
    // 9-unit migration removed legacy idx 7 and kept flier at idx 7
    assert.equal(ctx.heroes[0].unit.length, 8);
    assert.equal(ctx.heroes[0].unit[7], true);
    // Star clamping
    assert.equal(ctx.heroes[0].stars, 1);
    assert.equal(ctx.heroes[1].stars, 6);
    // Old fmtVer reset slotUnit to defaults -> C1=flier(7) matches 雪莉; I2=infantry(5) drops 拉娜; W6 drops excluded 利昂
    assert.equal(ctx.slotUnit.C1, 7);
    assert.equal(ctx.assign.C1, 1);
    assert.equal(ctx.assign.W6, null);
    assert.equal(ctx.assign.I2, null);
    assert.deepEqual([...ctx.lockedSlots], ['C1']);
    // Short tagNames migrated to full TAG_NAMES
    assert.deepEqual([...ctx.tagNames], [...ctx.TAG_NAMES]);

    // Idempotency: re-applying migrated state must preserve flier bit
    const again = runApplySave({
      fmtVer: 2,
      heroes: ctx.heroes,
      assign: ctx.assign,
      slotUnit: ctx.slotUnit,
      lockedSlots: [...ctx.lockedSlots],
      tagNames: ctx.tagNames,
    });
    assert.equal(again.ctx.heroes[0].unit.length, 8);
    assert.equal(again.ctx.heroes[0].unit[7], true);
    assert.equal(again.ctx.assign.C1, 1);
  });

  it('sanitizes malformed imports: invalid slotUnit, duplicate assign/ids, bad jobs, non-string tagNames', () => {
    const malformed = {
      fmtVer: 2,
      heroes: [
        { id: 5, name: 'H1', stars: 6, tags: [true], unit: [true, false, false, false, false, false, false, false], jobs: [0, 99, -1, 'x'], dropped: ['刺客', 123] },
        { id: 5, name: 'DupId', stars: 4, tags: Array(12).fill(false), unit: [true, false, false, false, false, false, false, false], jobs: 'bad' },
        { name: 'MissingId', stars: 5, tags: Array(12).fill(false), unit: [true, false, false, false, false, false, false, false], dropped: 'not-array' },
      ],
      heroSeq: 2, // smaller than maxId -> must be raised above maxId
      assign: { A1: 5, A2: 5 }, // duplicate placement across two slots -> second must be dropped
      slotUnit: { A1: 0, A2: -1, A3: '', B1: 1.5, B2: 99 }, // partial + invalid types
      tagNames: ['ok', 123, null, '', '', '', '', '', '', '', '', ''],
    };

    const { ok, ctx } = runApplySave(malformed);
    assert.equal(ok, true);
    // Unique positive integer IDs and safe heroSeq
    const ids = ctx.heroes.map(h => h.id);
    assert.equal(new Set(ids).size, 3);
    assert.ok(ids.every(id => Number.isSafeInteger(id) && id > 0));
    assert.ok(ctx.heroSeq > Math.max(...ids));
    // Sanitized jobs & dropped
    assert.deepEqual([...ctx.heroes[0].jobs], [0]);
    assert.deepEqual([...ctx.heroes[0].dropped], ['刺客']);
    assert.equal(ctx.heroes[1].jobs, undefined);
    assert.equal(ctx.heroes[2].dropped, undefined);
    // Invalid slotUnit entries fell back to defaults; valid A1=0 kept
    assert.equal(ctx.slotUnit.A1, 0);
    assert.equal(ctx.slotUnit.A2, 0);
    assert.equal(ctx.slotUnit.A3, 0);
    assert.equal(ctx.slotUnit.B1, 1);
    assert.equal(ctx.slotUnit.B2, 1);
    // Duplicate hero placement deduplicated
    assert.equal(ctx.assign.A1, 5);
    assert.equal(ctx.assign.A2, null);
    // Non-string tagNames rejected -> fallback to TAG_NAMES
    assert.deepEqual([...ctx.tagNames], [...ctx.TAG_NAMES]);

    // Edge cases: NaN/Infinity stars, null/primitive assign & slotUnit, malformed plans
    const edge = runApplySave({
      fmtVer: 2,
      heroes: [
        { id: 1, name: 'NaNStar', stars: Number.NaN, tags: [], unit: [] },
        { id: 2, name: 'InfStar', stars: Infinity, tags: [], unit: [] },
      ],
      assign: null,
      slotUnit: 'invalid',
      plans: [{ name: 'bad', names: null, units: null }, { name: 'ok', names: {}, units: {} }],
    });
    assert.equal(edge.ok, true);
    assert.equal(edge.ctx.heroes[0].stars, 1);
    assert.equal(edge.ctx.heroes[1].stars, 1);
    assert.equal(edge.ctx.plans.length, 1);
    assert.equal(edge.ctx.plans[0].name, 'ok');
  });
});

describe('HTTP API optimistic locking, backup recovery, security, and cross-platform status', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tisreo-test-'));
  const server = createAppServer({ root: tmpDir });
  let port = 0;

  after(() => new Promise(resolve => {
    server.close(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      resolve();
    });
  }));

  it('handles save lifecycle, 409 conflicts, automatic backups, and 422 damaged recovery', async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;

    // 1. Initial empty save
    const r0 = await request(port, 'GET', '/api/data');
    assert.equal(r0.status, 200);
    assert.equal(r0.json, null);

    // 2. First save with base=0 succeeds
    const v1 = makeSavePayload({ savedAt: 1700000001000 });
    const r1 = await request(port, 'POST', '/api/data?base=0', {
      headers: { 'Content-Type': 'application/json' },
      body: v1,
    });
    assert.equal(r1.status, 200);

    // 3. Stale base=0 conflicts with 409
    const stale = makeSavePayload({ savedAt: 1700000002000, heroSeq: 99 });
    const rConflict = await request(port, 'POST', '/api/data?base=0', {
      headers: { 'Content-Type': 'application/json' },
      body: stale,
    });
    assert.equal(rConflict.status, 409);

    // 4. Valid update creates a backup of v1
    const v2 = makeSavePayload({ savedAt: 1700000003000, heroSeq: 3 });
    const r2 = await request(port, 'POST', `/api/data?base=${v1.savedAt}`, {
      headers: { 'Content-Type': 'application/json' },
      body: v2,
    });
    assert.equal(r2.status, 200);

    const rBackups = await request(port, 'GET', '/api/backups');
    assert.equal(rBackups.status, 200);
    assert.equal(rBackups.json.length, 1);
    const backupId = rBackups.json[0].id;

    // 5. Restore with wrong If-Match fails with 409
    const rBadRestore = await request(port, 'POST', `/api/backups/${backupId}`, {
      headers: { 'If-Match': '"0"' },
    });
    assert.equal(rBadRestore.status, 409);

    // 6. Corrupt the main save file -> GET and POST return 422
    const saveFile = path.join(tmpDir, 'data', 'heroes_data.json');
    fs.writeFileSync(saveFile, '{corrupted json', 'utf8');

    const rDamagedGet = await request(port, 'GET', '/api/data');
    assert.equal(rDamagedGet.status, 422);
    assert.equal(rDamagedGet.json.damaged, true);

    const rDamagedPost = await request(port, 'POST', `/api/data?base=${v2.savedAt}`, {
      headers: { 'Content-Type': 'application/json' },
      body: makeSavePayload({ savedAt: 1700000004000 }),
    });
    assert.equal(rDamagedPost.status, 422);

    // 7. getStatus must not crash on damaged save or missing APPDATA
    const prevAppData = process.env.APPDATA;
    delete process.env.APPDATA;
    try {
      assert.equal(autostartPath(), null);
      const st = await getStatus(tmpDir, port);
      assert.equal(st.saveDamaged, true);
      assert.equal(st.autostart, false);
      assert.equal(st.server, `listening :${port}`);
    } finally {
      if (prevAppData !== undefined) process.env.APPDATA = prevAppData;
    }

    // 8. Recover damaged save via backup with If-Match: "damaged"
    const rRecover = await request(port, 'POST', `/api/backups/${backupId}`, {
      headers: { 'If-Match': '"damaged"' },
    });
    assert.equal(rRecover.status, 200);
    assert.equal(rRecover.json.heroSeq, v1.heroSeq);
    assert.ok(rRecover.json.savedAt > v1.savedAt);

    // Damaged raw file preserved alongside main save
    const dataFiles = fs.readdirSync(path.join(tmpDir, 'data'));
    assert.ok(dataFiles.some(f => /^damaged-\d+\.json$/.test(f)), 'Damaged file should be preserved');

    // 9. Security guards: /data/* returns 403, cross-origin POST returns 403,
    //    Host DNS-rebinding returns 403, Sec-Fetch-Site: cross-site returns 403
    const rData403 = await request(port, 'GET', '/data/heroes_data.json');
    assert.equal(rData403.status, 403);

    const rCors403 = await request(port, 'POST', `/api/data?base=${rRecover.json.savedAt}`, {
      headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' },
      body: makeSavePayload({ savedAt: rRecover.json.savedAt + 1000 }),
    });
    assert.equal(rCors403.status, 403);

    const rHost403 = await request(port, 'GET', '/api/data', {
      headers: { Host: 'evil.example' },
    });
    assert.equal(rHost403.status, 403);

    const rSite403 = await request(port, 'GET', '/api/data', {
      headers: { 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(rSite403.status, 403);

    // 10. Invalid payload returns 400; text/plain (sendBeacon path) succeeds
    const rBad400 = await request(port, 'POST', `/api/data?base=${rRecover.json.savedAt}`, {
      headers: { 'Content-Type': 'application/json' },
      body: { heroes: 'not-an-array' },
    });
    assert.equal(rBad400.status, 400);

    const beaconSave = makeSavePayload({ savedAt: rRecover.json.savedAt + 2000, heroSeq: 10 });
    const rBeacon = await request(port, 'POST', `/api/data?base=${rRecover.json.savedAt}`, {
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(beaconSave),
    });
    assert.equal(rBeacon.status, 200);

    // 11. Corrupt assets.pack (bad JSON & non-object JSON) does not crash or leak fd in getStatus()
    fs.writeFileSync(path.join(tmpDir, 'assets.pack'), Buffer.from('TLP1\x10\x00\x00\x00{bad-json'), 'binary');
    const stCorruptPack = await getStatus(tmpDir, port);
    assert.equal(stCorruptPack.packEntries, 0);

    const nonObjHead = Buffer.alloc(8);
    nonObjHead.write('TLP1', 0, 'ascii');
    nonObjHead.writeUInt32LE(3, 4);
    fs.writeFileSync(path.join(tmpDir, 'assets.pack'), Buffer.concat([nonObjHead, Buffer.from('123', 'utf8')]));
    const stNonObj = await getStatus(tmpDir, port);
    assert.equal(stNonObj.packEntries, 0);

    // 12. Pack build/load/read round-trip & validSave rejects array assign/slotUnit
    const packFiles = { root: tmpDir, pack: path.join(tmpDir, 'assets.pack') };
    const pack = createPack(packFiles);
    const sample = Buffer.from('hello-pack', 'utf8');
    const count = pack.build(new Map([['icons/test.png', sample]]));
    assert.equal(count, 1);
    assert.deepEqual(pack.read('icons/test.png'), sample);
    pack.close();

    assert.equal(validSave({ heroes: [], assign: [], slotUnit: {} }), false);
    assert.equal(validSave({ heroes: [], assign: {}, slotUnit: [] }), false);
  });
});

describe('Frontend markup consistency', () => {
  it('defines every static DOM id referenced by app.js in index.html', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
    const usedIds = [...new Set([...app.matchAll(/\$\('([^']+)'\)/g)].map(m => m[1]))];
    const dynamicIds = new Set(['placementChanges', 'btnPlanPreview', 'onlyChanges']);
    const missing = usedIds.filter(id => !htmlIds.has(id) && !dynamicIds.has(id));
    assert.deepEqual(missing, [], `Missing DOM ids in index.html: ${missing.join(', ')}`);
  });
});
