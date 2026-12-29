'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const modelSrc = fs.readFileSync(path.join(ROOT, 'model.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

// Extract the pure scoring + optimizer block from app.js so tests run exact production code.
function extractBlock(startMarker, endMarker) {
  const s = appSrc.indexOf(startMarker);
  const e = appSrc.indexOf(endMarker, s);
  assert.ok(s >= 0 && e > s, `Failed to locate block ${startMarker} .. ${endMarker}`);
  return appSrc.slice(s, e);
}

function createOptimizerEnv({ heroes, assign, slotUnit, lockedSlots = [], priority = true }) {
  const scoringAndOpt = extractBlock('/* ================= scoring ================= */', '/* ================= rendering ================= */');
  const ctx = vm.createContext({
    Math,
    Date,
    Map,
    Set,
    Array,
    Object,
    Int8Array,
    Uint8Array,
    Uint16Array,
    Int16Array,
    Int32Array,
  });
  vm.runInContext(modelSrc + '\nObject.assign(globalThis,{UNITS,UNIT_ORDER,TAG_NAMES,CIRCLES,SLOT_IDS,SLOT_CIRCLE});', ctx);
  ctx.heroes = structuredClone(heroes);
  ctx.heroMap = new Map(ctx.heroes.map(h => [h.id, h]));
  ctx.heroById = id => ctx.heroMap.get(id) || null;
  ctx.wLine = () => 0.5;
  ctx.wStar = () => 0.1;
  ctx.lex = () => priority;
  ctx.lockedSlots = new Set(lockedSlots);
  ctx.slotUnit = {};
  for (const s of ctx.SLOT_IDS) ctx.slotUnit[s] = slotUnit?.[s] ?? ctx.CIRCLES[ctx.SLOT_CIRCLE[s]].unitDef[s];
  ctx.assign = {};
  for (const s of ctx.SLOT_IDS) ctx.assign[s] = assign?.[s] ?? null;
  vm.runInContext(scoringAndOpt, ctx);
  return ctx;
}

function makeHero(id, name, stars, campIndices, unitIndices, extra = {}) {
  const tags = Array(12).fill(false);
  for (const c of campIndices) tags[c] = true;
  const unit = Array(8).fill(false);
  for (const u of unitIndices) unit[u] = true;
  return Object.assign({ id, name, stars, tags, unit, jobs: [...unitIndices] }, extra);
}

function makePool(count) {
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const list = [];
  for (let i = 1; i <= count; i++) {
    const stars = 3 + Math.floor(rand() * 4); // 3..6
    const camps = new Set();
    const nCamps = 2 + Math.floor(rand() * 2);
    while (camps.size < nCamps) camps.add(Math.floor(rand() * 12));
    const units = new Set();
    const nUnits = 1 + Math.floor(rand() * 3);
    while (units.size < nUnits) units.add(Math.floor(rand() * 8));
    list.push(makeHero(i, `H${i}`, stars, [...camps], [...units]));
  }
  return list;
}

describe('Scoring and incremental delta equivalence', () => {
  it('computes shared camps, circle bonuses, and lex/total3 goals accurately', () => {
    const heroes = [
      makeHero(1, 'A', 6, [0, 1, 2], [0]),
      makeHero(2, 'B', 5, [0, 1, 3], [0]),
      makeHero(3, 'C', 4, [0, 4], [1]),
    ];
    // Composite edges: A1|A2, A1|B1, A2|B1
    const env = createOptimizerEnv({ heroes, assign: { A1: 1, A2: 2, B1: 3 }, priority: true });
    assert.equal(env.sharedCount(heroes[0], heroes[1]), 2);
    assert.equal(env.sharedCount(heroes[0], heroes[2]), 1);
    assert.equal(env.sharedCount(heroes[1], heroes[2]), 1);
    const d0 = env.circleDetail(env.assign, 0);
    // Lines: 2 + 1 + 1 = 4 -> 2.0%; Stars: 6 + 5 + 4 = 15 -> 1.5%; Total = 3.5%
    assert.equal(d0.lines, 4);
    assert.equal(d0.stars, 15);
    assert.ok(Math.abs(d0.bonus - 3.5) < 1e-9);
    const scLex = env.scoreAll(env.assign);
    assert.ok(Math.abs(scLex.goal - 35000) < 1e-9);
    assert.ok(Math.abs(scLex.total3 - 10.5) < 1e-9);

    env.lex = () => false;
    const scTotal = env.scoreAll(env.assign);
    assert.ok(Math.abs(scTotal.goal - 10.5) < 1e-9);
  });

  it('matches full recomputation across 400 random replace, swap, and transfer deltas', () => {
    const heroes = makePool(90);
    const env = createOptimizerEnv({ heroes });
    const m = env.buildSearchModel(null);
    const st = new Int16Array(m.N);
    const used = new Uint8Array(m.H);
    const cirT = new Int32Array(4);
    const checkSt = new Int16Array(m.N);
    const checkUsed = new Uint8Array(m.H);
    const checkCirT = new Int32Array(4);
    const dOut = new Int32Array(2);

    let changes = env.randomFillFast(m, st, used, cirT);

    const verifyExact = (label) => {
      const expectedChanges = env.initSearchState(m, st, checkSt, checkUsed, checkCirT);
      assert.equal(changes, expectedChanges, `${label}: incremental changes mismatch`);
      for (let c = 0; c < 4; c++) {
        assert.equal(cirT[c], checkCirT[c], `${label}: circle ${c} tenths mismatch`);
      }
      for (let i = 0; i < m.H; i++) {
        assert.equal(used[i], checkUsed[i], `${label}: used[${i}] mismatch`);
      }
    };
    verifyExact('initial');

    for (let step = 0; step < 400; step++) {
      const mode = step % 3;
      if (mode === 0) {
        // Single-slot replacement (including vacating to -1)
        const si = step % m.N;
        const cands = m.slotCands[si];
        let newH = -1;
        if (step % 5 !== 0) {
          for (let i = 0; i < cands.length; i++) {
            if (!used[cands[i]]) { newH = cands[i]; break; }
          }
        }
        const dT = env.deltaReplace(m, st, si, newH);
        const oldH = st[si];
        const os = m.origState[si];
        changes += (newH !== os ? 1 : 0) - (oldH !== os ? 1 : 0);
        if (oldH >= 0) used[oldH] = 0;
        st[si] = newH;
        if (newH >= 0) used[newH] = 1;
        cirT[m.slotCir[si]] += dT;
        verifyExact(`replace@${step}`);
      } else if (mode === 1) {
        // Swap between two filled slots (exercises both adjacent and non-adjacent pairs)
        const filled = [];
        for (let i = 0; i < m.N; i++) if (st[i] >= 0) filled.push(i);
        if (filled.length < 2) continue;
        const s1 = filled[step % filled.length];
        const s2 = filled[(step * 7 + 1) % filled.length];
        if (s1 === s2) continue;
        env.deltaSwap(m, st, s1, s2, dOut);
        const h1 = st[s1], h2 = st[s2], o1 = m.origState[s1], o2 = m.origState[s2];
        changes += ((h2 !== o1 ? 1 : 0) - (h1 !== o1 ? 1 : 0)) + ((h1 !== o2 ? 1 : 0) - (h2 !== o2 ? 1 : 0));
        st[s1] = h2; st[s2] = h1;
        cirT[m.slotCir[s1]] += dOut[0];
        cirT[m.slotCir[s2]] += dOut[1];
        verifyExact(`swap@${step}`);
      } else {
        // Pull + backfill transfer (adjacent and cross-circle)
        const filled = [];
        for (let i = 0; i < m.N; i++) if (st[i] >= 0) filled.push(i);
        if (!filled.length) continue;
        const s1 = filled[step % filled.length];
        const s2 = (s1 + 1 + (step % (m.N - 1))) % m.N;
        let h3 = -1;
        if (step % 4 !== 0) {
          const cands = m.slotCands[s1];
          for (let i = 0; i < cands.length; i++) {
            if (!used[cands[i]]) { h3 = cands[i]; break; }
          }
        }
        env.deltaTransfer(m, st, s1, s2, h3, dOut);
        const h1 = st[s1], h2 = st[s2], o1 = m.origState[s1], o2 = m.origState[s2];
        changes += ((h3 !== o1 ? 1 : 0) - (h1 !== o1 ? 1 : 0)) + ((h1 !== o2 ? 1 : 0) - (h2 !== o2 ? 1 : 0));
        if (h2 >= 0) used[h2] = 0;
        st[s2] = h1; st[s1] = h3;
        if (h3 >= 0) used[h3] = 1;
        cirT[m.slotCir[s1]] += dOut[0];
        cirT[m.slotCir[s2]] += dOut[1];
        verifyExact(`transfer@${step}`);
      }
    }
  });
});

describe('Optimizer constraints and search quality', () => {
  it('enforces global exclusivity, class eligibility, exclusions, and slot locks', () => {
    const heroes = makePool(80);
    // Guarantee specific heroes for locked slots and an excluded powerhouse
    heroes[0] = makeHero(1, 'LockedMage', 6, [0, 1, 2, 3], [0]);
    heroes[1] = makeHero(2, 'LockedCav', 5, [0, 1, 2], [3]);
    heroes[2] = makeHero(3, 'ExcludedOP', 6, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [0, 1, 2, 3, 4, 5, 6, 7], { excluded: true });

    const env = createOptimizerEnv({
      heroes,
      assign: { A1: 1, S1: 2, A2: 3 },
      lockedSlots: ['A1', 'S1'],
      priority: true,
    });
    const res = env.optimize(null, 180);
    assert.equal(res.assign.A1, 1, 'Locked slot A1 must keep its hero');
    assert.equal(res.assign.S1, 2, 'Locked slot S1 must keep its hero');

    const seen = new Set();
    for (const s of env.SLOT_IDS) {
      const id = res.assign[s];
      if (id == null) continue;
      assert.ok(!seen.has(id), `Hero ${id} placed twice`);
      seen.add(id);
      const h = env.heroById(id);
      assert.ok(h, `Hero ${id} exists`);
      assert.ok(!h.excluded, `Excluded hero ${h.name} must never be placed`);
      assert.ok(h.unit[env.slotUnit[s]], `Hero ${h.name} must match slot ${s} class`);
    }
  });

  it('keeps other circles untouched during single-circle optimization', () => {
    const heroes = makePool(70);
    heroes[0] = makeHero(1, 'OtherCircleHero', 6, [0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5, 6, 7]);
    const env = createOptimizerEnv({
      heroes,
      assign: { A1: 1 },
      priority: true,
    });
    const res = env.optimize(1, 120); // Wood circle only
    assert.equal(res.assign.A1, 1, 'Composite slot A1 must remain untouched');
    for (const s of env.CIRCLES[1].slots) {
      assert.notEqual(res.assign[s], 1, 'Wood circle must not steal hero placed in Composite');
    }
  });

  it('resolves full-board cross-circle bottleneck via pull + backfill when direct swap is illegal', () => {
    // 28 slots filled; hero H_BRIDGE sits in Wood W1 (priest) and also has mage class + strong synergy with Composite.
    // Composite A1 holds H_WEAK_MAGE (mage only, NOT priest), so direct A1<->W1 swap is illegal.
    // Bench hero H_BENCH_PRIEST (priest) can backfill W1, allowing H_BRIDGE to move W1->A1!
    const heroes = [];
    const assign = {};
    let id = 1;
    // Build a deterministic 28-slot board using distinct non-overlapping camps for non-target slots
    for (const c of [0, 1, 2, 3]) {
      const envTmp = createOptimizerEnv({ heroes: [] });
      for (const s of envTmp.CIRCLES[c].slots) {
        const u = envTmp.CIRCLES[c].unitDef[s];
        if (s === 'A1') {
          heroes.push(makeHero(id, 'WeakMage', 1, [11], [0])); // mage only, no shared camps with Composite
        } else if (s === 'W1') {
          heroes.push(makeHero(id, 'BridgeHero', 6, [0, 1, 2], [0, 1])); // priest + mage, huge synergy with A2/B1!
        } else if (c === 0) {
          heroes.push(makeHero(id, `Comp_${s}`, 5, [0, 1, 2], [u])); // shares 3 camps with BridgeHero!
        } else {
          heroes.push(makeHero(id, `Fill_${s}`, 4, [9], [u]));
        }
        assign[s] = id++;
      }
    }
    const bridgeId = assign.W1;
    const benchPriestId = id;
    heroes.push(makeHero(benchPriestId, 'BenchPriest', 5, [9], [1])); // priest only, fits W1 perfectly

    const env = createOptimizerEnv({ heroes, assign, priority: true });
    const before = env.scoreAll(env.assign);
    const res = env.optimize(null, 150);
    const after = env.scoreAll(res.assign);

    assert.ok(after.per[0].bonus > before.per[0].bonus + 2.0, 'Composite bonus must jump after pulling BridgeHero');
    assert.equal(res.assign.A1, bridgeId, 'BridgeHero should be pulled into A1');
    assert.equal(res.assign.W1, benchPriestId, 'BenchPriest should backfill W1');
  });

  it('escapes a Composite-circle local optimum in lex mode via dual-temperature annealing', () => {
    // Construct a 10-slot Composite-only puzzle (lock the other 18 slots empty) with two competing faction clusters:
    // Cluster X (camp 0): starts on board in A1..A3, B1..B3, C1..C4 with moderate synergy (1 shared camp per edge).
    // Cluster Y (camps 1,2,3): sits on bench with 3 shared camps per edge, but replacing any 1 hero drops score first!
    // To switch from Cluster X to Cluster Y, SA must accept temporary dips in Circle 0!
    const env0 = createOptimizerEnv({ heroes: [] });
    const otherSlots = env0.SLOT_IDS.filter(s => env0.SLOT_CIRCLE[s] !== 0);
    const heroes = [];
    const assign = {};
    let id = 1;
    for (const s of env0.CIRCLES[0].slots) {
      const u = env0.CIRCLES[0].unitDef[s];
      // Cluster X: camp 0 + camp 4 (2 shared camps among X), 5 stars
      heroes.push(makeHero(id, `X_${s}`, 5, [0, 4], [u]));
      assign[s] = id++;
    }
    for (const s of env0.CIRCLES[0].slots) {
      const u = env0.CIRCLES[0].unitDef[s];
      // Cluster Y: camps 1,2,3 (3 shared camps among Y, 0 shared with X!), 6 stars
      heroes.push(makeHero(id, `Y_${s}`, 6, [1, 2, 3], [u]));
      id++;
    }
    const env = createOptimizerEnv({ heroes, assign, lockedSlots: otherSlots, priority: true });
    // Run annealFast directly starting from the Cluster-X local trap!
    const m = env.buildSearchModel(null);
    const stats = { evals: 0 };
    const st = new Int16Array(m.N);
    const used = new Uint8Array(m.H);
    const cirT = new Int32Array(4);
    const ch = env.initSearchState(m, m.startState, st, used, cirT);
    const trapGoal = env.evalSearchGoal(cirT, ch, null, true);

    const sa = env.annealFast(m, m.startState, 400, null, true, stats);
    assert.ok(sa.goal > trapGoal, `Lex-mode anneal must escape Circle 0 local trap (${sa.goal} > ${trapGoal})`);
  });

  it('optimizes in total3 (!lex) mode and preserves locked slots even with simulated classes', () => {
    const heroes = makePool(80);
    // Simulate a joint-replacement call where locked A1 holds a hero without mage enabled in current mode.
    heroes[0] = makeHero(1, 'SimLocked', 6, [0, 1, 2], [1]); // priest only, locked on A1 (mage)
    const env = createOptimizerEnv({
      heroes,
      assign: { A1: 1 },
      lockedSlots: ['A1'],
      priority: false,
    });
    const res = env.optimize(null, 150);
    assert.equal(res.assign.A1, 1, 'Locked slot must stay intact during joint/total3 optimization');
    const sc = env.scoreAll(res.assign);
    assert.ok(sc.total3 > 20, `Total3 mode should produce strong placements, got ${sc.total3}`);
    const seen = new Set();
    for (const s of env.SLOT_IDS) {
      const id = res.assign[s];
      if (id == null) continue;
      assert.ok(!seen.has(id), `Hero ${id} duplicated in !lex mode`);
      seen.add(id);
      if (s !== 'A1') assert.ok(env.heroById(id).unit[env.slotUnit[s]], `Unlocked slot ${s} class mismatch`);
    }
  });

  it('short-circuits immediately on empty pool, all-locked board, and single unlocked slot', () => {
    // 1. Empty pool: must not spin for full ms
    const emptyEnv = createOptimizerEnv({ heroes: [], priority: true });
    const t0 = Date.now();
    const emptyRes = emptyEnv.optimize(null, 2000);
    assert.ok(Date.now() - t0 < 200, 'Empty pool should short-circuit without spinning CPU');
    assert.equal(emptyRes.evaluations, 0);

    // 2. All slots locked
    const allLocked = createOptimizerEnv({
      heroes: [makeHero(1, 'Solo', 6, [0], [0])],
      assign: { A1: 1 },
      lockedSlots: emptyEnv.SLOT_IDS,
      priority: true,
    });
    const lockedRes = allLocked.optimize(null, 500);
    assert.equal(lockedRes.evaluations, 0);
    assert.equal(lockedRes.assign.A1, 1);

    // 3. Single unlocked slot chooses highest-star eligible hero
    const singleUnlocked = createOptimizerEnv({
      heroes: [
        makeHero(1, 'LowStar', 3, [0], [0]),
        makeHero(2, 'HighStar', 6, [0], [0]),
      ],
      assign: { A1: 1 },
      lockedSlots: emptyEnv.SLOT_IDS.filter(s => s !== 'A1'),
      priority: true,
    });
    const oneRes = singleUnlocked.optimize(null, 80);
    assert.equal(oneRes.assign.A1, 2);
  });

  it('achieves high incremental search throughput (>10k evals in 200ms)', () => {
    const heroes = makePool(120);
    const env = createOptimizerEnv({ heroes, priority: true });
    const res = env.optimize(null, 200);
    assert.ok(res.evaluations > 10000, `Expected >10k evaluations in 200ms, got ${res.evaluations}`);
  });

  it('runs cleanly inside the exact serialized Web Worker bundle', () => {
    const heroes = makePool(50);
    const env = createOptimizerEnv({ heroes, priority: true });
    const wStart = appSrc.indexOf('function createSearchWorker(){');
    const wEnd = appSrc.indexOf('\nconst jobModes=', wStart);
    assert.ok(wStart >= 0 && wEnd > wStart);
    let capturedSource = null;
    env.Blob = function MockBlob(parts) { capturedSource = parts.join(''); };
    env.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
    env.Worker = function MockWorker() { return { ok: true }; };
    vm.runInContext(appSrc.slice(wStart, wEnd), env);
    env.createSearchWorker();
    assert.ok(typeof capturedSource === 'string' && capturedSource.includes('optimize('));

    let posted = null;
    const workerCtx = vm.createContext({
      Math,
      Date,
      Map,
      Set,
      Array,
      Object,
      Int8Array,
      Uint8Array,
      Uint16Array,
      Int16Array,
      Int32Array,
      self: {
        onmessage: null,
        postMessage(msg) { posted = msg; },
      },
    });
    vm.runInContext(capturedSource, workerCtx);
    workerCtx.self.onmessage({
      data: {
        heroes,
        assign: env.assign,
        slotUnit: env.slotUnit,
        lockedSlots: new Set(),
        CIRCLES: env.CIRCLES,
        SLOT_IDS: env.SLOT_IDS,
        SLOT_CIRCLE: env.SLOT_CIRCLE,
        circleId: null,
        ms: 60,
        priority: true,
      },
    });
    assert.ok(posted && posted.evaluations > 1000, 'Worker bundle should execute optimize and post result');

    // Also test classEval message path inside the same worker bundle
    const progressEvents = [];
    let evalDone = null;
    workerCtx.self.postMessage = (msg) => {
      if (msg.type === 'progress') progressEvents.push(msg);
      else if (msg.type === 'done') evalDone = msg.data;
    };
    const untrained = makeHero(999, 'UntrainedDual', 6, [0, 1, 2, 3, 4, 5], [], { jobs: [0, 7] });
    workerCtx.self.onmessage({
      data: {
        type: 'classEval',
        heroes: [...heroes, untrained],
        assign: env.assign,
        slotUnit: env.slotUnit,
        lockedSlots: new Set(),
        CIRCLES: env.CIRCLES,
        SLOT_IDS: env.SLOT_IDS,
        SLOT_CIRCLE: env.SLOT_CIRCLE,
        priority: true,
        tasks: [{ heroId: 999, units: [0, 7] }],
        baseMs: 60,
        lineMs: 60,
      },
    });
    assert.ok(progressEvents.length >= 3, 'classEval worker should emit baseline + per-line progress');
    assert.ok(evalDone && evalDone.results.length === 2, 'classEval worker should return 2 line results');
  });

  it('evaluates untrained multi-class hero lines independently against optimal baseline', () => {
    // Build a deterministic board where Composite (A1..C4) is full of camp-0/1 4-star heroes,
    // and Wood (W1..W6) is full of camp-2/3 4-star heroes.
    // An untrained 6-star hero has 2 jobs: mage (0) and cavalry (3), with camps 0/1/4/5 (huge Composite synergy, weak Wood).
    // Unlocking mage (0) should yield a much larger Composite/total3 gain than cavalry (3)!
    const env0 = createOptimizerEnv({ heroes: [] });
    const heroes = [];
    const assign = {};
    let id = 1;
    for (const c of [0, 1, 2, 3]) {
      for (const s of env0.CIRCLES[c].slots) {
        const u = env0.CIRCLES[c].unitDef[s];
        const camps = c === 0 ? [0, 1] : [2, 3];
        heroes.push(makeHero(id, `Base_${s}`, 4, camps, [u]));
        assign[s] = id++;
      }
    }
    const rookieId = id;
    // Untrained: all units false, jobs = [0 (mage), 3 (cavalry)]
    heroes.push(makeHero(rookieId, 'Rookie', 6, [0, 1, 4, 5], [], { jobs: [0, 3] }));

    const env = createOptimizerEnv({ heroes, assign, priority: true });
    const out = env.evaluateClassLines([{ heroId: rookieId, units: [0, 3] }], 80, 100);
    assert.equal(out.results.length, 2);
    const mageRes = out.results.find(r => r.unit === 0);
    const cavRes = out.results.find(r => r.unit === 3);
    // Hero's unit flags must remain clean (unmutated) after evaluation
    assert.equal(env.heroes.find(h => h.id === rookieId).unit.some(Boolean), false);
    assert.equal(mageRes.improved, true, 'Unlocking mage line should improve Composite');
    assert.ok(mageRes.dCompTenths > 0, `Mage line should raise Composite bonus, got ${mageRes.dCompTenths}`);
    assert.ok(mageRes.dGoal > cavRes.dGoal, 'Mage line should outrank cavalry line for Composite synergy');

    // Also test a weak untrained hero that loses bonus on every class line:
    // Both lines MUST still force deployment and report signed losses for comparison!
    const weakId = rookieId + 1;
    // 1-star hero with camp 2 (matches Wood/Stone/Iron, zero synergy in Composite):
    // Flier (7) mostly sits in Composite (C1..C4) + Iron I1 (camp 2 matches Iron),
    // while Infantry (5) sits in Iron I2..I3 (camp 2 matches Iron).
    // Give her camp 2 + 3 (matches Stone/Wood/Iron) vs camp 11 (zero synergy):
    // Lancer (4) is only in Stone (S5..S6, 2 edges each -> smaller loss) vs Mage (0) in Wood (W4..W5, 4 edges each) / Composite.
    heroes.push(makeHero(weakId, 'WeakRookie', 1, [11], [], { jobs: [4, 5] }));
    const envWeak = createOptimizerEnv({ heroes, assign, priority: true });
    const outWeak = envWeak.evaluateClassLines([{ heroId: weakId, units: [4, 5] }], 80, 120);
    assert.equal(outWeak.results.length, 2);
    for (const r of outWeak.results) {
      assert.ok(r.placedSlot !== null, `Weak hero line ${r.unit} must still be forced onto a slot`);
      assert.equal(r.assign[r.placedSlot], weakId, 'Result assignment must actually place the hero');
      assert.ok(r.dTotal3Tenths < 0, `Expected negative delta for 1-star no-synergy hero, got ${r.dTotal3Tenths}`);
    }
    // Lancer (S5/S6: degree 3) loses less than Infantry (I2/I3: degree 4) on uniform camp-[2,3] 4-star boards!
    const lanceRes = outWeak.results.find(r => r.unit === 4);
    const infRes = outWeak.results.find(r => r.unit === 5);
    assert.ok(lanceRes.dTotal3Tenths > infRes.dTotal3Tenths, `Lancer (${lanceRes.dTotal3Tenths}) should lose less than Infantry (${infRes.dTotal3Tenths})`);

    // Edge cases: all slots of a class locked -> placedSlot: null, dGoal: null; empty tasks; lockedSlots restored.
    const lockedLancer = createOptimizerEnv({ heroes, assign, lockedSlots: ['S5', 'S6'], priority: true });
    const outNoSlot = lockedLancer.evaluateClassLines([{ heroId: weakId, units: [4] }], 50, 50);
    assert.equal(outNoSlot.results.length, 1);
    assert.equal(outNoSlot.results[0].placedSlot, null);
    assert.equal(outNoSlot.results[0].dGoal, null);
    assert.deepEqual([...lockedLancer.lockedSlots].sort(), ['S5', 'S6']);

    const outEmpty = lockedLancer.evaluateClassLines([], 50, 50);
    assert.equal(outEmpty.results.length, 0);
  });

  it('keeps UNIT_ORDER as an exact permutation of 0..UNITS.length-1', () => {
    const env = createOptimizerEnv({ heroes: [] });
    assert.equal(env.UNIT_ORDER.length, env.UNITS.length);
    assert.deepEqual([...env.UNIT_ORDER].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
  });
});
