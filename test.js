'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const vm = require('node:vm');
const { spawn, execFileSync } = require('node:child_process');

const ROOT = __dirname;

function loadEngine() {
  const modelSrc = fs.readFileSync(path.join(ROOT, 'model.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const coreEnd = appSrc.indexOf('/* ================= rendering ================= */');
  assert.ok(coreEnd > 0, 'rendering delimiter not found in app.js');
  const coreSrc = appSrc.slice(0, coreEnd);

  const elements = {
    lexMode: { checked: true },
  };
  const sandbox = {
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    Int8Array,
    Int16Array,
    Int32Array,
    Uint8Array,
    Uint16Array,
    Number,
    String,
    Boolean,
    document: {
      getElementById: id => elements[id] || { checked: false },
      addEventListener: () => {},
      createElement: () => ({}),
    },
    __setState(next) {
      if (next.heroes) sandbox._setHeroes(next.heroes);
      if (next.assign) sandbox._setAssign(next.assign);
      if (next.lockedSlots) sandbox._setLocked(next.lockedSlots);
      if (next.lex != null) elements.lexMode.checked = Boolean(next.lex);
    },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(modelSrc, ctx, { filename: 'model.js' });
  vm.runInContext(coreSrc + `
    this._setHeroes = list => { heroes = list; heroMap = new Map(heroes.map(h => [h.id, h])); };
    this._setAssign = map => { SLOT_IDS.forEach(s => { assign[s] = map[s] ?? null; }); };
    this._setLocked = set => { lockedSlots = new Set(set); };
    this._getState = () => ({ CIRCLES, SLOT_IDS, SLOT_CIRCLE, UNITS, slotUnit, assign, heroes, lockedSlots });
    this._api = { circleDetail, scoreAll, sharedCount, optimize };
  `, ctx, { filename: 'app.js' });
  return ctx;
}

function makeHero(id, name, stars, camps, units, extra = {}) {
  const tags = Array(12).fill(false);
  for (const c of camps) tags[c] = true;
  const unit = Array(8).fill(false);
  for (const u of units) unit[u] = true;
  return { id, name, stars, tags, unit, ...extra };
}

function assertValidAssignment(state, outAssign, origAssign, locked, circleId) {
  const { SLOT_IDS, SLOT_CIRCLE, slotUnit, heroes } = state;
  const byId = new Map(heroes.map(h => [h.id, h]));
  const seen = new Set();
  for (const s of SLOT_IDS) {
    const id = outAssign[s];
    if (locked.has(s) || (circleId !== null && SLOT_CIRCLE[s] !== circleId)) {
      assert.equal(id, origAssign[s], `slot ${s} must remain unchanged`);
    }
    if (id == null) continue;
    assert.ok(!seen.has(id), `hero ${id} placed more than once`);
    seen.add(id);
    const h = byId.get(id);
    assert.ok(h, `hero ${id} exists`);
    if (!locked.has(s) && (circleId === null || SLOT_CIRCLE[s] === circleId)) {
      assert.ok(!h.excluded, `excluded hero ${h.name} placed in ${s}`);
      assert.ok(h.unit[slotUnit[s]], `hero ${h.name} ineligible for ${s}`);
    }
  }
}

test('scoring computes lines, stars, lex goal and total3 accurately', () => {
  const ctx = loadEngine();
  const h1 = makeHero(1, '法师A', 6, [0, 1], [0]); // Mage, camps 0,1
  const h2 = makeHero(2, '法师B', 5, [0, 1, 2], [0]); // Mage, camps 0,1,2 -> 2 shared with h1
  const h3 = makeHero(3, '僧侣C', 4, [0], [1]); // Priest, camp 0 -> 1 shared with h1 and h2
  ctx.__setState({
    heroes: [h1, h2, h3],
    assign: { A1: 1, A2: 2, B1: 3 },
    lockedSlots: [],
    lex: true,
  });
  const { circleDetail, scoreAll } = ctx._api;
  const { assign } = ctx._getState();
  const c0 = circleDetail(assign, 0);
  // Edges in Circle 0 among {A1, A2, B1}: A1|A2 (2 lines), A1|B1 (1 line), A2|B1 (1 line) => 4 lines
  // Stars: 6 + 5 + 4 = 15 => bonus = 4*0.5 + 15*0.1 = 3.5
  assert.equal(c0.lines, 4);
  assert.equal(c0.stars, 15);
  assert.ok(Math.abs(c0.bonus - 3.5) < 1e-9);
  const sc = scoreAll(assign);
  assert.ok(Math.abs(sc.total3 - 10.5) < 1e-9);
  assert.ok(Math.abs(sc.goal - 35000) < 1e-6);
});

test('optimizer enforces global uniqueness, locks, exclusions, and single-circle isolation', () => {
  const ctx = loadEngine();
  // Build a realistic 70-hero pool covering all 8 unit types and varied camps.
  const pool = [];
  let seq = 1;
  for (let i = 0; i < 70; i++) {
    const u1 = i % 8;
    const u2 = (i * 3 + 1) % 8;
    const c1 = i % 12;
    const c2 = (i * 5 + 2) % 12;
    const c3 = (i * 7 + 4) % 12;
    pool.push(makeHero(seq++, `H${i}`, (i % 6) + 1, [c1, c2, c3], [u1, u2], {
      excluded: i % 17 === 0,
    }));
  }
  const initial = { A1: pool[1].id, W1: pool[2].id };
  // Ensure pool[1] has Mage (0) and pool[2] has Priest (1) for locked slots.
  pool[1].unit[0] = true;
  pool[1].excluded = false;
  pool[2].unit[1] = true;
  pool[2].excluded = false;

  const locked = new Set(['A1']);
  ctx.__setState({ heroes: pool, assign: initial, lockedSlots: locked, lex: true });
  const { optimize, scoreAll } = ctx._api;
  const state = ctx._getState();

  // Four-circle optimization (lex mode)
  const resAll = optimize(null, 250);
  assertValidAssignment(state, resAll.assign, state.assign, locked, null);
  assert.ok(resAll.evaluations > 20000, `expected fast incremental throughput, got ${resAll.evaluations}`);
  assert.ok(scoreAll(resAll.assign).total3 > scoreAll(state.assign).total3);

  // Single-circle optimization on Circle 1 (Wood) must leave Circles 0, 2, 3 untouched.
  ctx.__setState({ heroes: pool, assign: resAll.assign, lockedSlots: locked, lex: false });
  const before = { ...ctx._getState().assign };
  const resWood = optimize(1, 150);
  assertValidAssignment(ctx._getState(), resWood.assign, before, locked, 1);
});

test('optimizer moves a dual-class hero from workshop to composite via relocate+backfill on a full board', () => {
  const ctx = loadEngine();
  const state = ctx._getState();
  const pool = [];
  let id = 1;
  // Create 28 baseline heroes (1 per slot) with camp 11 (low synergy with camp 0).
  const initial = {};
  for (const s of state.SLOT_IDS) {
    const u = state.slotUnit[s];
    const h = makeHero(id++, `Base_${s}`, 3, s.startsWith('A') || s.startsWith('B') || s.startsWith('C') ? [0] : [11], [u]);
    pool.push(h);
    initial[s] = h.id;
  }
  // Put a 6★ superstar (camps 0,1,2,3; BOTH Priest(1) and Mage(0)) in Wood W1 (Priest),
  // while A2 (Composite center Mage) currently holds a pure Mage (cannot move to W1!).
  // Also provide a 6★ bench Priest for W1.
  const star = makeHero(id++, 'SuperDual', 6, [0, 1, 2, 3], [0, 1]);
  const benchPriest = makeHero(id, 'BenchPriest', 6, [11], [1]);
  // Give A1, A3, B1, B2, B3 camps [0,1,2,3] so placing SuperDual in A2 gains huge Composite lines.
  for (const s of ['A1', 'A3', 'B1', 'B2', 'B3']) {
    const h = pool.find(x => x.id === initial[s]);
    h.tags[1] = h.tags[2] = h.tags[3] = true;
  }
  pool.push(star, benchPriest);
  initial.W1 = star.id;

  ctx.__setState({ heroes: pool, assign: initial, lockedSlots: [], lex: true });
  const beforeC0 = ctx._api.circleDetail(ctx._getState().assign, 0).bonus;
  const res = ctx._api.optimize(null, 200);
  assertValidAssignment(ctx._getState(), res.assign, ctx._getState().assign, new Set(), null);
  const afterC0 = ctx._api.circleDetail(res.assign, 0).bonus;
  assert.ok(afterC0 > beforeC0 + 2, `expected SuperDual relocated into Composite (${beforeC0} -> ${afterC0})`);
  assert.equal(res.assign.A2, star.id);
});

test('optimizer tie-break preserves existing placement when bonuses are identical', () => {
  const ctx = loadEngine();
  const h1 = makeHero(1, 'A', 6, [0, 1], [0]);
  const h2 = makeHero(2, 'B', 6, [0, 1], [0]);
  ctx.__setState({ heroes: [h1, h2], assign: { A1: 1 }, lockedSlots: [], lex: true });
  const res = ctx._api.optimize(0, 80);
  assert.equal(res.assign.A1, 1);
});

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForServer(port) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/data`);
      if (r.ok || r.status === 422) return;
    } catch (e) {}
    await new Promise(rs => setTimeout(rs, 50));
  }
  throw new Error('server failed to start');
}

test('server API enforces origin, optimistic concurrency, backups, and damaged-save recovery', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tisreo-test-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, PORT: String(port), TISREO_DATA_DIR: dataDir, NO_BROWSER: '1' };
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js'), '--serve'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(port);

    // Static page & security guards
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);

    const blockedData = await fetch(`${base}/data/heroes_data.json`);
    assert.equal(blockedData.status, 403);

    const badOrigin = await fetch(`${base}/api/data?base=0`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' },
      body: '{}',
    });
    assert.equal(badOrigin.status, 403);

    // Initial GET -> null
    const r0 = await fetch(`${base}/api/data`);
    assert.equal(r0.status, 200);
    assert.equal(await r0.json(), null);

    // Save v1
    const v1 = {
      fmtVer: 2,
      heroes: [makeHero(1, '艾尔文', 6, [0, 1], [5])],
      heroSeq: 2,
      assign: { I2: 1 },
      slotUnit: { I2: 5 },
      lockedSlots: [],
      plans: [],
      savedAt: 1000,
    };
    const p1 = await fetch(`${base}/api/data?base=0`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify(v1),
    });
    assert.equal(p1.status, 200);

    // Save v2 -> creates backup of v1
    const v2 = { ...v1, assign: { I2: null }, savedAt: 2000 };
    const p2 = await fetch(`${base}/api/data?base=1000`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify(v2),
    });
    assert.equal(p2.status, 200);

    // Stale write based on 1000 -> 409 conflict
    const stale = await fetch(`${base}/api/data?base=1000`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ ...v1, savedAt: 3000 }),
    });
    assert.equal(stale.status, 409);

    // Backup list has v1
    const backups = await (await fetch(`${base}/api/backups`)).json();
    assert.equal(backups.length, 1);
    assert.equal(backups[0].savedAt, 1000);

    // Corrupt main save -> GET /api/data returns 422, status reports damaged
    fs.writeFileSync(path.join(dataDir, 'heroes_data.json'), '{broken json', 'utf8');
    const damagedRes = await fetch(`${base}/api/data`);
    assert.equal(damagedRes.status, 422);

    const statusOut = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'server.js'), '--status'], { env, encoding: 'utf8' }));
    assert.equal(statusOut.saveStatus, 'damaged');
    assert.equal(statusOut.server, `listening :${port}`);

    // Restore backup over damaged save -> succeeds and preserves damaged-*.json
    const restoreRes = await fetch(`${base}/api/backups/${backups[0].id}`, {
      method: 'POST',
      headers: { Origin: base, 'If-Match': '"damaged"' },
    });
    assert.equal(restoreRes.status, 200);
    const restored = await restoreRes.json();
    assert.equal(restored.assign.I2, 1);
    assert.ok(fs.readdirSync(dataDir).some(f => f.startsWith('damaged-') && f.endsWith('.json')));
  } finally {
    child.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
