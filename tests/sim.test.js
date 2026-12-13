// Headless checks of the simulation core. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ceilingRules, newRun, stats, weatherFx, makeCraft, newFlight, step, popBalloons, summaryOf, scoreFlight, settleFlight,
  quotaFor, openPack, PACKS, FIRST_PACKS, rollTunes, thermalSeg, G0, repeats, rerollShop, applyPurchase, offerPrice, rollMods,
  isStorm, grantPacks, flightStats, MODMAX, pickBoon, rollBoons, modSlots, dailySeed, clearContract, ONLINE_TIME, SIM_DT,
  craftCounts, flightCtx, dropRemovedMods, MODS, trickVal, coinAt, coinSalt, COINR, PART_R, distBonus, distMilestones, altBonus, flightCoins, landingShare,
  kick, speedSteps, groundY, pickStart, dropStage, bannerCoins, rollPacks, genShop, linkage, stagesOf, waitingEngines, stageFuel, rareWeights, RARE_W,
  SKILL, CONTENT_SKILLS, skillPoints, skillSpent, skillLeft, canSkill, buySkill, resetSkills, migrateSkills, rollStart, rerollCost, rerollShop as rerollShop2, modUnlocked, MODS as MODS2, clearContract as clearContract2,
} from '../client/src/sim.js';
import { makePilot } from '../client/src/pilot.js';
import { botFlight, planBot, BUILDS, cellsOf } from '../client/src/bots.js';

// 'c22 p32 w21 t23' -> cockpit at (2,2), prop at (3,2), wing at (2,1), tank at (2,3)
const T = { c: 'cockpit', p: 'prop', r: 'rocket', t: 'tank', w: 'wing', b: 'balloon', f: 'frame', j: 'joint', n: 'nose', s: 'banner' };
const layout = (s) => s.split(' ').map((x) => ({ type: T[x[0]], c: +x[1], r: +x[2] }));

function fly(cells, { tune = {}, mods = [], wx = null, stage = 0, ctl = () => ({ pitch: 0, throttle: 1 }) } = {}) {
  const st = stats(tune, mods, weatherFx(wx, stage));
  let K = makeCraft(layout(cells), st);
  const S = newFlight(K, st);
  while (!S.done) {
    step(S, K, st, 1 / 240, ctl(S));
    if (S.burst && !S.popped) K = popBalloons(S, K, st);
  }
  return { S, K };
}

test('the opening packs always hold a tank, a wing and an engine', () => {
  for (let i = 0; i < 500; i++) {
    const run = newRun(0, { bestStage: 0 });
    assert.deepEqual(run.cells, [{ c: 2, r: 2, type: 'cockpit' }]);
    assert.deepEqual(run.inv, {});
    assert.equal(run.packs.length, FIRST_PACKS);
    while (run.packs.length) openPack(run);
    assert.ok(run.inv.tank >= 1 && run.inv.wing >= 1 && (run.inv.prop || run.inv.rocket));
    assert.equal(Object.values(run.inv).reduce((a, b) => a + b, 0), FIRST_PACKS);
  }
});

test('a cheap first build can clear contract 1 hands-off', () => {
  const { S, K } = fly('c22 p32 w21 t23');
  assert.ok(S.landed, 'should land cleanly');
  const sc = scoreFlight(summaryOf(S, K), { mods: [], flightIdx: 0, cleared: 0, coins: 0, parts: 4, wings: 1, tanks: 1 });
  assert.ok(sc.total * 3 >= quotaFor(0, 0), `3 flights of ${sc.total} should reach ${quotaFor(0, 0)}`);
});

test('throttle scales fuel burn', () => {
  const full = fly('c22 p32 w21 t23', { ctl: () => ({ pitch: 0, throttle: 1 }) });
  const half = fly('c22 p32 w21 t23', { ctl: (S) => ({ pitch: 0, throttle: S.t < 5 ? 0.5 : 1 }) });
  assert.notEqual(Math.round(full.S.maxX), Math.round(half.S.maxX));
});

test('flight permits add a minute each, up to three, and stop being offered', () => {
  assert.equal(stats({}, [], weatherFx(null, 0)).flightTime, 120);
  assert.equal(stats({ time: 2 }, [], weatherFx(null, 0)).flightTime, 240);
  assert.equal(stats({ time: 9 }, [], weatherFx(null, 0)).flightTime, 300);
  const run = newRun(0, { bestStage: 0 });
  run.tune.time = 3;
  for (let i = 0; i < 200; i++) assert.ok(!rollTunes(run, 2, []).includes('time'));
});

test('gusts cannot be farmed for unlimited height', () => {
  const gf = (S) => Math.sin(S.x / 61 + 1.3) * Math.cos(S.t * 0.9 + S.x / 97);
  const { S } = fly('c22 p32 w21 w31 t23', { wx: 'gusts', stage: 7, tune: { prop: 3, light: 3 }, ctl: (S) => ({ pitch: gf(S) > 0 ? 1 : 0, throttle: 1 }) });
  assert.ok(S.maxY < 2000, `max altitude ${S.maxY.toFixed(0)} m`);
});

test('long, heavy flights stay finite', () => {
  const { S } = fly('c22 r12 t32 t42 w21 w31', { tune: { rocket: 6, fuel: 6 }, mods: ['afterburner', 'slipstream'], ctl: (S) => ({ pitch: S.t < 3 ? 1 : 0, throttle: 1 }) });
  for (const k of ['x', 'y', 'vx', 'vy', 'th']) assert.ok(Number.isFinite(S[k]), `${k} = ${S[k]}`);
});

test('reaching the quota clears the contract and opens a new shop', () => {
  const run = newRun(0, { bestStage: 0 });
  const meta = { bestStage: 0 };
  const f = { dist: quotaFor(0, 0), maxY: 50, maxV: 30, coins: 0, loops: 0, passes: 0, thermals: 0, landed: true, fuelFrac: 0 };
  const out = settleFlight(run, meta, f);
  assert.ok(out.cleared);
  assert.equal(run.stage, 1);
  assert.equal(run.phase, 'shop');
  assert.equal(run.packs.length, FIRST_PACKS + PACKS, 'unopened packs carry over, the next contract adds one');
});

test('thermals never out-lift gravity, at any Thermal Rider or Antigravity level', () => {
  for (let t = 0; t <= MODMAX; t++) for (let a = 0; a <= MODMAX; a++) {
    const lv = {}; if (t) lv.thermal = t; if (a) lv.antigrav = a;
    const st = stats({}, lv, weatherFx(null, 0));
    for (let k = 1; k < 200; k++) { const th = thermalSeg(k, st); if (th) assert.ok(th.str < G0 * st.grav, `thermal ${t} antigrav ${a}: ${th.str} vs ${G0 * st.grav}`); }
  }
});

test('repeated loops pay less each time', () => {
  assert.equal(repeats(1), 1);
  assert.ok(repeats(40) < 7, `40 loops count as ${repeats(40).toFixed(2)}`);
  const f = { dist: 1000, maxY: 50, maxV: 30, coins: 0, loops: 10, passes: 0, thermals: 0, landed: false, fuelFrac: 0 };
  assert.ok(scoreFlight(f, { mods: [], flightIdx: 1, cleared: 0, coins: 0, parts: 4, wings: 1, tanks: 1 }).mult < 1 + 10 * 0.5);
});

test('a balloon craft rises until its balloons burst instead of counting as stalled', () => {
  const { S } = fly('c22 b21 b31 b11 b41 f32 f12 f42', { tune: { balloon: 2 }, ctl: () => ({ pitch: 0, throttle: 0 }) });
  assert.ok(S.maxY > 1900, `max altitude ${S.maxY.toFixed(0)} m`);
});

test('a reroll is a whole new shop, sold slots included', () => {
  const run = newRun(0, { bestStage: 0 });
  run.coins = 100;
  for (const o of run.shop.parts) applyPurchase(run, 'part', o);
  assert.ok(run.shop.parts.every((o) => o.sold));
  rerollShop(run, { bestStage: 0 });
  assert.ok(run.shop.parts.every((o) => !o.sold) && run.shop.parts.length === 3);
  assert.equal(run.shop.tunes.filter((o) => o.sold).length, 0);
});

test('owned mods level up to MODMAX, cost more each level and need no new slot', () => {
  const run = newRun(0, { bestStage: 8 });
  run.coins = 100;
  const o = { id: 'third' };
  assert.ok(applyPurchase(run, 'mod', o));
  run.mods.push('a', 'b', 'c', 'd'); // fill the other slots
  const up = { id: 'third' }, p1 = offerPrice(run, 'mod', up);
  assert.ok(applyPurchase(run, 'mod', up));
  assert.equal(run.modLv.third, 2);
  assert.equal(offerPrice(run, 'mod', { id: 'third' }), p1 + 2);
  applyPurchase(run, 'mod', { id: 'third' });
  assert.equal(run.modLv.third, MODMAX);
  assert.equal(applyPurchase(run, 'mod', { id: 'third' }), false);
  run.mods.length = 1;
  for (let i = 0; i < 300; i++) assert.ok(!rollMods(run, { bestStage: 8 }, 3, []).includes('third'));
});

test('ceiling rules: pricier shop, a fourth storm, pricier rare packs, a shorter clock', () => {
  const meta = { bestStage: 0 };
  const r1 = newRun(1, meta), r2 = newRun(2, meta);
  assert.equal(offerPrice(r2, 'part', { t: 'wing' }), offerPrice(r1, 'part', { t: 'wing' }) + 1);
  assert.ok(!isStorm(4, 3) && isStorm(4, 4));
  // Difficulty 6 / 8 / 10: rare parts stay, the shop's rare pack costs 10% / 25% / 50% more
  { let rare = 0; for (let i = 0; i < 200; i++) { const r = newRun(6, meta, { seed: i }); r.packs = []; r.stage = 1; grantPacks(r); rare += r.packs.filter((t) => t.endsWith('+')).length + (r.shop.pack ? 1 : 0); } assert.ok(rare > 0); }
  const pk = (l) => offerPrice(newRun(l, meta), 'pack', {}); assert.deepEqual([5, 6, 7, 8, 10].map(pk), [8 + 1, 9 + 1, 9 + 1, 10 + 1, 12 + 1]);
  // the rules list shows the rare pack's current markup once
  assert.deepEqual(ceilingRules(8), ['Shop prices +1', 'Contract 5 has a storm too', 'Rare packs cost +25%', 'Storms hit harder']);
  assert.equal(ceilingRules(10).filter((t) => t.startsWith('Rare packs')).join(), 'Rare packs cost +50%');
  const r5 = newRun(5, meta); r5.packs = []; r5.stage = 1; grantPacks(r5); assert.equal(r5.packs.length, PACKS);
  assert.equal(flightStats(newRun(9, meta)).flightTime, 120);
  assert.equal(flightStats(newRun(10, meta)).flightTime, 90);
  // Difficulty weighs on the later contracts (0.15): contract 1 ×2 and contract 8 ×3.5 at Difficulty 10, and no top
  assert.equal(quotaFor(0, 10), 1000); assert.equal(quotaFor(7, 10), 238000); assert.equal(quotaFor(0, 20), 1500); assert.equal(quotaFor(7, 20), 408000);
  assert.ok(quotaFor(3, 10) / quotaFor(3, 0) < quotaFor(6, 10) / quotaFor(6, 0));
});

test('clearing a storm contract offers 2 storm rewards; picks apply and the slot reward comes once', () => {
  const meta = { bestStage: 0 };
  const run = newRun(0, meta);
  run.stage = 2; // contract 3 is a storm
  const f = { dist: quotaFor(2, 0), maxY: 50, maxV: 30, coins: 0, loops: 0, passes: 0, thermals: 0, landed: true, fuelFrac: 0 };
  settleFlight(run, meta, f);
  assert.equal(run.boonOffer.length, 2);
  run.boonOffer = [{ id: 'slot' }, { id: 'drag' }];
  assert.ok(pickBoon(run, 0));
  assert.equal(modSlots(run), 6);
  assert.equal(run.boonOffer, null);
  for (let i = 0; i < 200; i++) assert.ok(!rollBoons(run).some((o) => o.id === 'slot'));
  run.boonOffer = [{ id: 'drag' }, { id: 'coins' }];
  pickBoon(run, 0);
  assert.ok(Math.abs(flightStats(run).drag - 0.92) < 1e-9);
});

test('a seed fixes the run: same shop, packs and weather for everyone', () => {
  const a = newRun(0, { bestStage: 8 }, { seed: 12345 }), b = newRun(0, { bestStage: 8 }, { seed: 12345 });
  assert.deepEqual(a.shop, b.shop);
  assert.deepEqual(a.packs, b.packs);
  assert.deepEqual(a.weather, b.weather);
  rerollShop(a, { bestStage: 8 }); rerollShop(b, { bestStage: 8 });
  assert.deepEqual(a.shop, b.shop);
  const c = newRun(0, { bestStage: 8 }, { seed: 54321 });
  assert.notDeepEqual(a.packs.concat(a.shop.parts.map((o) => o.t)), c.packs.concat(c.shop.parts.map((o) => o.t)).concat(['x']));
});

test('daily puzzle: 100 coins, no storms, three flights then done', () => {
  const meta = { bestStage: 0 };
  const run = newRun(0, meta, { mode: 'daily', seed: dailySeed(1) });
  assert.equal(run.coins, 100);
  assert.deepEqual(Object.values(run.weather).filter(Boolean), []);
  const f = { dist: 900, maxY: 50, maxV: 30, coins: 0, loops: 0, passes: 0, thermals: 0, landed: true, fuelFrac: 0 };
  for (let i = 0; i < 2; i++) assert.ok(!settleFlight(run, meta, f).dailyDone);
  const out = settleFlight(run, meta, f);
  assert.ok(out.dailyDone && run.phase === 'done' && !out.cleared);
  assert.equal(run.score, run.log.reduce((t, l) => t + l.score, 0));
  assert.equal(dailySeed(5), dailySeed(5));
  assert.notEqual(dailySeed(5), dailySeed(6));
});

test('live rooms: the weather depends on the seed alone, the room clears contracts, flights are short', () => {
  const a = newRun(0, { bestStage: 0 }, { mode: 'team', seed: 777 }), b = newRun(0, { bestStage: 8 }, { mode: 'team', seed: 777 });
  assert.deepEqual(a.weather, b.weather);
  assert.equal(flightStats(a).flightTime, ONLINE_TIME);
  const f = { dist: 5000, maxY: 50, maxV: 30, coins: 0, loops: 0, passes: 0, thermals: 0, landed: true, fuelFrac: 0 };
  const out = settleFlight(a, {}, f);
  assert.ok(!out.cleared && a.stage === 0 && a.flight === 1, 'a big flight alone does not clear: the room decides');
  const coins = a.coins, c = clearContract(a, {}, {});
  assert.ok(c.cleared && a.stage === 1 && a.flight === 0 && a.phase === 'contract' && a.coins > coins && a.packs.length);
});

test('bots: every build is whole, a planned bot flight is reproducible and finishes inside the clock', () => {
  for (const [style, list] of Object.entries(BUILDS)) for (const code of list) { const K = makeCraft(cellsOf(code), stats({}, {}, weatherFx(null, 0))); assert.ok(!K.loose && !K.blocked, `${style} ${code}`); }
  for (let round = 0; round < 6; round++) for (let i = 0; i < 4; i++) {
    const once = () => { const b = planBot(botFlight(99, round, i, ONLINE_TIME)); let K = b.K; const S = newFlight(K, b.st); let n = 0;
      while (!S.done && n < 200000) { step(S, K, b.st, SIM_DT, b.ctl(S)); if (S.burst && !S.popped) K = popBalloons(S, K, b.st); n++; }
      return { b, S, sc: scoreFlight(summaryOf(S, K), b.ctx).total }; };
    const x = once(), y = once();
    assert.ok(x.S.done && x.S.t <= ONLINE_TIME + 1); assert.equal(x.sc, y.sc); assert.deepEqual(x.b.P, y.b.P);
  }
});

test('daily shops never offer Logbook', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const run = newRun(0, { bestStage: 8 }, { mode: 'daily', seed });
    for (let i = 0; i < 3; i++) { assert.ok(!run.shop.mods.some((o) => o.id === 'logbook')); rerollShop(run, { bestStage: 8 }); }
  }
  assert.ok(rollMods(newRun(0, { bestStage: 8 }), { bestStage: 8 }, 99, []).includes('logbook'));
});

test('telemetry: every flight logs a snapshot, and purchases, packs and rerolls are noted', () => {
  const meta = { bestStage: 8 }, run = newRun(0, meta, { seed: 4242 });
  while (run.packs.length) openPack(run);
  const o = run.shop.parts[0]; applyPurchase(run, 'part', o);
  rerollShop(run, meta);
  const f = { dist: 900, maxY: 60, maxV: 40, coins: 2, loops: 1, passes: 2, thermals: 0, landed: true, fuelFrac: 0.5 };
  settleFlight(run, meta, f);
  const s = run.log[0].s;
  assert.equal(s.cells, 'c22'); assert.equal(s.end, 'land'); assert.equal(s.maxV, 144);
  assert.equal(s.clock, 120); assert.equal(s.t, 0);
  settleFlight(run, meta, { ...f, landed: false, timeout: true, t: 120.4 });
  assert.equal(run.log[1].s.end, 'time'); assert.equal(run.log[1].s.t, 120);
  assert.ok(s.lines.some(([l]) => l === '2 low passes'));
  const kinds = run.ev.map((e) => e[0]);
  assert.deepEqual(kinds.filter((k) => !['pack', 'offer', 'startoffer'].includes(k)), ['buy', 'reroll']);
  // every shop notes the mods it offers (the first one and the reroll), and the run its starting pick
  assert.ok(kinds.filter((k) => k === 'offer').length >= 2); assert.equal(run.ev.find((e) => e[0] === 'offer').length, 3 + 3);
  assert.equal(kinds.filter((k) => k === 'startoffer').length, 1);
  assert.equal(kinds.filter((k) => k === 'pack').length, FIRST_PACKS);
});

// ---------- 0.4 mods ----------
const flyWith = (cells, mods, ctl = () => ({ pitch: 0, throttle: 1 }), pop) => {
  const st = stats({}, mods, weatherFx(null, 0)); st.flightTime = 600; /* slow balloon climbs: test the mechanic, not the clock */ let K = makeCraft(layout(cells), st); const S = newFlight(K, st); let last = 0, lt = 0;
  while (!S.done) {
    if (pop && K.counts.balloon && !S.burst && S.t - lt > 5) { if (S.y - last < 20 && S.y > 200) S.burst = true; last = S.y; lt = S.t; }
    step(S, K, st, SIM_DT, ctl(S)); if (S.burst && !S.popped) K = popBalloons(S, K, st);
  }
  return { S, K, f: summaryOf(S, K) };
};
const BALLOON_GLIDER = 'c22 f32 f12 b11 b21 b31 w02';

test('every mod has a how-to line and three level values', () => {
  for (const [id, M] of Object.entries(MODS)) { assert.ok(M.how && M.how.length > 10, id); assert.equal(M.v.length, 3, id); }
});

test('Dive Bomber turns height into speed: Redline from a balloon dive, never more energy than the height gave', () => {
  const dive = (S) => ({ pitch: S.popped && S.y > 80 ? -1 : 0, throttle: 1 });
  const plain = flyWith(BALLOON_GLIDER, {}, dive, true).f, bomb = flyWith(BALLOON_GLIDER, { divebomb: 3, slipstream: 3 }, dive, true).f;
  assert.ok(plain.maxV * 3.6 < 300 && bomb.mach, `${plain.maxV * 3.6} -> ${bomb.maxV * 3.6} km/h`);
  // energy check: top speed stays below free fall from the highest point
  assert.ok(bomb.maxV < Math.sqrt(2 * G0 * bomb.maxY) + 30);
});

test('Hot-Air Burner lets balloons climb past where they stall, paid for with fuel', () => {
  const cells = 'c22 f32 f12 b11 b21 b31 w02 t23', go = (mods) => { const st = stats({}, mods, weatherFx(null, 0)); st.flightTime = 600; const K = makeCraft(layout(cells), st); const S = newFlight(K, st);
    while (!S.done && !S.burst) step(S, K, st, SIM_DT, { pitch: 0, throttle: 1 }); return S; };
  const a = go({ envelope: 1 }), b = go({ envelope: 1, burner: 3 });
  assert.ok(a.maxY < 2000 && b.maxY > 3500, `${a.maxY} -> ${b.maxY}`);
  assert.ok(b.fuel < a.fuel, 'the burner burns fuel');
});

test('Sailplane and Supercharger add distance; Booster gets rockets climbing', () => {
  const bg = (m) => flyWith(BALLOON_GLIDER, m, undefined, true).f.dist;
  assert.ok(bg({ sailplane: 3 }) > bg({}) * 1.15);
  const climb = (S) => { const g = Math.atan2(S.vy, S.vx) * 57.3, v = Math.hypot(S.vx, S.vy); return { pitch: S.fuel > 0 && v > 20 ? (g < 30 ? 1 : g > 40 ? -1 : 0) : 0, throttle: 1 }; };
  const pg = 'c22 f32 p42 w21 w31 t23';
  assert.ok(flyWith(pg, { supercharge: 3 }, climb).f.dist > flyWith(pg, {}, climb).f.dist * 1.3);
  const rc = 'c22 f32 t12 r02 w21 w31 t23 t33';
  assert.ok(flyWith(rc, { booster: 3 }, climb).f.maxY > flyWith(rc, {}, climb).f.maxY * 2);
});

test('Silent Flight, Balloon Bouquet, Carpenter and Understudy count the right things', () => {
  const cc = craftCounts(layout(BALLOON_GLIDER));
  assert.deepEqual([cc.engines, cc.balloons, cc.frames], [0, 3, 2]);
  const f = { dist: 1000, maxY: 50, maxV: 30, coins: 0, loops: 0, passes: 0, thermals: 0, landed: false, fuelFrac: 0 };
  const sc = scoreFlight(f, { lv: { silent: 1, bouquet: 1, carpenter: 1, understudy: 1 }, ...cc, empty: 1 });
  const lab = Object.fromEntries(sc.lines.map((l) => [l.label, l.v]));
  assert.equal(lab['Silent Flight'], 1.5); assert.equal(lab['Balloon Bouquet'], 0.6); assert.equal(lab.Carpenter, 0.3); assert.equal(lab.Understudy, 1.2);
  const withProp = scoreFlight(f, { lv: { silent: 1 }, ...craftCounts(layout('c22 p32 w21')) });
  assert.ok(!withProp.lines.some((l) => l.label === 'Silent Flight'));
  // carpenter frames weigh nothing
  const st0 = stats({}, {}, weatherFx(null, 0)), st1 = stats({}, { carpenter: 1 }, weatherFx(null, 0));
  assert.ok(makeCraft(layout('c22 f32 f42'), st1).m < makeCraft(layout('c22 f32 f42'), st0).m);
});

test('Hedgehopper and Frequent Flyer follow the flight and the run', () => {
  const f = (o) => ({ dist: 800, maxY: 25, maxV: 30, coins: 0, loops: 0, passes: 0, thermals: 0, landed: true, fuelFrac: 0, landX: 403, ...o });
  const lab = (fl, lv, ctx = {}) => Object.fromEntries(scoreFlight(fl, { lv, ...ctx }).lines.map((l) => [l.label, l.v]));
  assert.equal(lab(f({}), { hedgehop: 2 }).Hedgehopper, 2); assert.equal(lab(f({ maxY: 31 }), { hedgehop: 2 }).Hedgehopper, undefined);
  // the streak lives on the run: two landings, then a crash resets it
  const meta = { bestStage: 8 }, run = newRun(0, meta, { seed: 9 }); run.mods = ['flyer']; run.modLv = { flyer: 1 };
  settleFlight(run, meta, f({})); const out2 = settleFlight(run, meta, f({}));
  assert.equal(run.streak, 2); assert.ok(out2.sc.lines.some((l) => l.label === 'Frequent Flyer' && l.v === 0.2));
  settleFlight(run, meta, f({ landed: false, crashed: true })); assert.equal(run.streak, 0);
});

test('touch-and-gos and combos are detected in flight, and Fan Club counts at most 3 loops a flight', () => {
  const st = stats({}, {}, weatherFx(null, 0)), K = makeCraft(layout('c22 f32 p42 w21 w31 t23'), st), S = newFlight(K, st);
  Object.assign(S, { x: 100, y: 2.4, vx: 30, vy: -1.5, th: 0 });
  for (let i = 0; i < 1200 && !S.done; i++) step(S, K, st, SIM_DT, { pitch: S.touch || S.tgArm ? 1 : 0, throttle: 1 });
  assert.equal(S.touchgos, 1);
  const f = { dist: 500, maxY: 60, maxV: 30, coins: 0, loops: 10, passes: 0, thermals: 0, landed: false, fuelFrac: 0, combos: 2 };
  const lab = Object.fromEntries(scoreFlight(f, { lv: { fanclub: 1, showboat: 1 }, loopsRun: 10 }).lines.map((l) => [l.label, l.v]));
  assert.equal(lab['Fan Club'], 0.39); assert.equal(lab['2 combos'], 0.33);
});

test('altitude milestones are a landing bonus; Rubber Hull lets a wingless craft bounce to a stop and land', () => {
  const f = (o) => ({ dist: 100, maxY: 520, maxV: 30, coins: 0, loops: 0, passes: 0, thermals: 0, landed: false, fuelFrac: 0, ...o });
  const alt = (o) => scoreFlight(f(o), { lv: {} }).lines.find((l) => l.label.startsWith('Altitude'));
  assert.equal(alt({ landed: true }).v, 1000); assert.equal(alt({ crashed: true }), undefined); assert.equal(alt({}), undefined);
  for (const vx of [null, 0]) {
    const st = stats({}, { bounce: 1 }, weatherFx(null, 0)); let K = makeCraft(layout('c22 f32 f12 b11 b21 b31'), st); const S = newFlight(K, st);
    while (!S.done) { if (!S.burst && S.y >= 300) S.burst = true; step(S, K, st, SIM_DT, { pitch: 0, throttle: 1 }); if (S.burst && !S.popped) { K = popBalloons(S, K, st); if (vx === 0) S.vx = 0; } }
    assert.ok(S.landed && !S.crashed, 'Rubber Hull drop lands');
  }
  assert.equal(alt({ landed: true, maxY: 90 }), undefined);
});

test('0.5 mods: Long Haul counts landed minutes, Magpie the coins of the run, Investor and Overachiever pay coins', () => {
  const f = (o) => ({ dist: 2000, maxY: 50, maxV: 30, coins: 4, loops: 0, passes: 0, thermals: 0, landed: true, fuelFrac: 0, t: 130, ...o });
  const lab = (fl, lv, ctx = {}) => Object.fromEntries(scoreFlight(fl, { lv, ...ctx }).lines.map((l) => [l.label, l.v]));
  assert.equal(lab(f({}), { longhaul: 1 })['Long Haul'], 0.6); assert.equal(lab(f({ landed: false, crashed: true }), { longhaul: 1 })['Long Haul'], undefined);
  assert.equal(lab(f({}), { magpie: 1 }, { coinsRun: 96 })['Magpie'], 2);
  const meta = { bestStage: 8 }, run = newRun(0, meta, { seed: 5 }); run.mods = ['investor', 'overachiever']; run.modLv = { investor: 1, overachiever: 2 };
  const coins0 = run.coins, out = settleFlight(run, meta, f({ dist: 3000 }));
  assert.ok(out.cleared && out.sc.total >= 3000);
  const invest = Math.min(8, Math.floor(out.sc.total / 1000)), over = Math.min(20, 2 * Math.floor((out.sc.total - 500) / 500 * 10));
  assert.equal(out.over, over);
  assert.equal(run.coins - coins0, 3 + 4 + invest + over + out.reward);
  assert.equal(run.coinsRun, 4);
});

test('rare parts: about 18% of later packs, rare packs in some shops, and each rare trait shows in the craft', () => {
  const meta = { bestStage: 8 };
  let rare = 0, n = 0, shops = 0;
  for (let i = 0; i < 400; i++) { const r = newRun(0, meta, { seed: 1000 + i }); r.packs = []; r.stage = 1; grantPacks(r); n += r.packs.length; rare += r.packs.filter((t) => /\+$|^(joint|nose|banner)$/.test(t)).length; if (r.shop.pack) shops++; }
  assert.ok(n === 400 && rare > 62 && rare < 90, `${rare} rare of ${n}`); // 72 expected; these seeds give 67 (57 at the old 15%) assert.ok(shops > 60 && shops < 150, `${shops} rare packs in 400 shops`);
  const run = newRun(0, meta, { seed: 3 }); run.coins = 50; run.shop.pack = { t: 'wing+' };
  assert.ok(applyPurchase(run, 'pack', run.shop.pack)); assert.equal(run.packs[run.packs.length - 1], 'wing+');
  const st = stats({}, {}, weatherFx(null, 0)), cell = (code, rare) => layout(code).map((c) => (rare.includes(c.type) ? { ...c, rare: 1 } : c));
  const a = makeCraft(layout('c22 f32 p42 w21 t23 b31'), st), b = makeCraft(cell('c22 f32 p42 w21 t23 b31', ['wing', 'tank', 'prop', 'balloon', 'frame']), st);
  assert.ok(b.m < a.m); assert.equal(b.wingLift, 1.3); assert.equal(b.balLift, 1.6); assert.equal(b.propPow, 1.4);
  assert.ok(Math.abs(b.fuelMax - (st.reserve + 1.8 * st.tankFuel)) < 1e-9); assert.equal(b.burstBonus, 1000);
});

test('trick values include storm rewards and match what scoreFlight pays (the in-flight pop-ups show them)', () => {
  const ctx = { lv: {}, boons: { thermal: 1, loop: 2, pass: 1, coin: 1 } };
  assert.ok(Math.abs(trickVal(ctx, 'thermal') - 0.2) < 1e-9);
  assert.ok(Math.abs(trickVal(ctx, 'loop') - 0.7) < 1e-9);
  assert.ok(Math.abs(trickVal(ctx, 'pass') - 0.35) < 1e-9);
  assert.ok(Math.abs(trickVal(ctx, 'coin') - 0.08) < 1e-9);
  assert.ok(Math.abs(trickVal({ lv: {} }, 'thermal') - 0.1) < 1e-9);
  const base = { dist: 100, maxY: 0, landed: false, crashed: false, thermals: 2, loops: 0, passes: 0, coins: 0 };
  const line = scoreFlight(base, ctx).lines.find(l => /thermal/.test(l.label));
  assert.equal(line.v, Math.round(repeats(2) * trickVal(ctx, 'thermal') * 100) / 100); // the second thermal pays less (0.15)
});

test('distance milestones: the altitude ladder at 5x the spacing, a landing bonus; Golden Parachute keeps a share in the air', () => {
  assert.equal(distMilestones(499), 0); assert.equal(distMilestones(500), 1); assert.equal(distMilestones(5000), 5); assert.equal(distMilestones(6250), 6);
  assert.equal(distBonus(5000), altBonus(1000)); assert.equal(distBonus(10000), altBonus(2000)); assert.equal(distBonus(5000), 2750);
  const f = { dist: 5000, maxY: 1000, landed: true, crashed: false, loops: 0, passes: 0, thermals: 0, coins: 0 };
  const base = s => s.lines.filter(l => l.t === 'b').reduce((t, l) => t + l.v, 0);
  assert.equal(base(scoreFlight(f, { lv: {} })), 5000 + 2750 + 2750);
  assert.equal(base(scoreFlight({ ...f, landed: false, crashed: true }, { lv: {} })), 5000);
  assert.equal(base(scoreFlight({ ...f, landed: false }, { lv: {} })), 5000);
  assert.equal(base(scoreFlight({ ...f, landed: false }, { lv: { parachute: 1 } })), 5000 + 550);
  assert.equal(base(scoreFlight({ ...f, landed: false, crashed: true }, { lv: { parachute: 3 } })), 5000);
  assert.equal(landingShare({ landed: false }, { lv: { parachute: 2 } }), 0.2);
});

test('0.12 coin mods: altitude and distance milestones on a landing, top speed, tricks, each capped', () => {
  const f = { dist: 3000, maxY: 300, maxV: 650 / 3.6, landed: true, loops: 2, passes: 1, thermals: 3, touchgos: 0 };
  assert.equal(flightCoins({}, f), 0);
  assert.equal(flightCoins({ skywriter: 1 }, f), 2);                    // 100 and 250 m
  assert.equal(flightCoins({ mileage: 1 }, f), 3);                      // 500, 1250, 2500 m
  assert.equal(flightCoins({ mileage: 1 }, { ...f, landed: false }), 0);
  assert.equal(flightCoins({ bounty: 1 }, f), 6);                       // 650 km/h: 10 full 50s over 150, capped at 6
  assert.equal(flightCoins({ bounty: 3 }, { ...f, maxV: 420 / 3.6 }), 5); // 420 km/h: 5 full 50s
  assert.equal(flightCoins({ tipjar: 1 }, { ...f, loops: 5 }), 6);      // 9 tricks, capped at 6
  assert.equal(flightCoins({ tipjar: 3 }, f), 6); assert.equal(flightCoins({ tipjar: 3 }, { ...f, loops: 14 }), 16); // 18 tricks, capped at 16
  const run = newRun(0, {}); run.mods = ['tipjar']; run.modLv = { tipjar: 3 };
  const before = run.coins, out = settleFlight(run, {}, { ...f, coins: 0, crashed: false, fuelFrac: 0, t: 30 });
  assert.equal(out.pay, 3 + 6); assert.ok(run.coins >= before + 9);
});

test('Understudy multiplies per empty slot; a removed mod (Bullseye) is taken out of a saved run and refunded', () => {
  const lab = ctx => Object.fromEntries(scoreFlight({ dist: 100, maxY: 0, landed: true, loops: 0, passes: 0, thermals: 0, coins: 0 }, ctx).lines.map(l => [l.label, l.v]));
  assert.equal(lab({ lv: { understudy: 1 }, empty: 4 }).Understudy, 2.07);
  assert.equal(lab({ lv: { understudy: 3 }, empty: 4 }).Understudy, 3.84);
  assert.equal(lab({ lv: { understudy: 1 }, empty: 0 }).Understudy, undefined);
  const run = newRun(0, {}); run.mods = ['bullseye', 'stunt']; run.modLv = { bullseye: 2, stunt: 1 }; run.coins = 10;
  run.shop = { parts: [], tunes: [], mods: [{ id: 'bullseye' }, { id: 'stunt' }] }; run.boonOffer = [{ id: 'upgrade', mod: 'bullseye' }, { id: 'coins' }];
  const refund = dropRemovedMods(run);
  assert.deepEqual(run.mods, ['stunt']); assert.equal(run.modLv.bullseye, undefined); assert.ok(refund > 2); assert.equal(run.coins, 10 + refund);
  assert.deepEqual(run.shop.mods.map(o => o.id), ['stunt']); assert.deepEqual(run.boonOffer.map(o => o.id), ['coins']);
  assert.equal(dropRemovedMods(run), 0);
});

test('coins: the same on every flight of a run, different between runs, shared by a seed', () => {
  const lay = salt => Array.from({ length: 60 }, (_, k) => { const c = coinAt(k + 1, salt); return c ? c.x + ':' + c.y.toFixed(1) : '-'; }).join(' ');
  const a = coinSalt(12345), b = coinSalt(98765);
  assert.equal(lay(a), lay(coinSalt(12345)));
  assert.notEqual(lay(a), lay(b));
  const n = salt => Array.from({ length: 400 }, (_, k) => coinAt(k + 1, salt)).filter(Boolean).length;
  assert.ok(Math.abs(n(a) - n(b)) < 40, 'about as many coins either way');
  const run = newRun(0, {}, { seed: 777 });
  assert.equal(flightStats(run).coinSalt, coinSalt(777));
});

test('engines push only for the fuel left: Dive Recycler refills no longer keep an empty plane cruising', () => {
  const dist = (mods) => fly('c22 t12 w21 p32', { mods, ctl: makePilot({ thr: 1, climb: 15 }) }).S.maxX;
  const plain = dist([]), recycled = dist(['recycler']);
  assert.ok(recycled > plain, 'the refill still helps');
  assert.ok(recycled < plain * 1.6, `Recycler ${Math.round(recycled)} m vs ${Math.round(plain)} m without (it was about 6x)`);
});

test('0.13 reworks: Greaser on top of the touchdown, Crash Test by impact speed, Speed Trap in 50 km/h steps, Piggy Bank per flight', () => {
  const f = (o) => ({ dist: 1000, maxY: 50, maxV: 30, coins: 0, loops: 0, passes: 0, thermals: 0, landed: true, fuelFrac: 0, ...o });
  const lab = (fl, lv, ctx = {}) => Object.fromEntries(scoreFlight(fl, { lv, ...ctx }).lines.map((l) => [l.label, l.v]));
  const g = lab(f({}), { greaser: 1 }); assert.equal(g['Clean touchdown'], 0.5); assert.equal(g['Greaser touchdown'], 1.15);
  assert.equal(lab(f({ landed: false, crashed: true, impactV: 310 / 3.6 }), { crashtest: 1 })['Crash Test'], 1.5);
  assert.equal(lab(f({ landed: false, crashed: true, impactV: 60 / 3.6 }), { crashtest: 3 })['Crash Test'], undefined);
  assert.equal(speedSteps({ maxV: 199 / 3.6 }), 0); assert.equal(speedSteps({ maxV: 260 / 3.6 }), 2);
  assert.equal(lab(f({ maxV: 260 / 3.6 }), { speedtrap: 1 })['Speed Trap'], 0.3);
  const meta = { bestStage: 8 }, run = newRun(0, meta, { seed: 3 }); run.mods = ['piggy']; run.modLv = { piggy: 1 }; run.coins = 20;
  const out = settleFlight(run, meta, f({ dist: 100 }));
  assert.equal(out.pay, 3 + 4); assert.equal(run.coins, 27);
});

test('0.13 mods: Engine Room, Mechanic, Hot Streak and Storm Chaser count the right things', () => {
  const f = (o) => ({ dist: 1000, maxY: 50, maxV: 30, coins: 0, loops: 0, passes: 0, thermals: 0, landed: true, fuelFrac: 0, ...o });
  const lab = (fl, lv, ctx = {}) => Object.fromEntries(scoreFlight(fl, { ...ctx, lv }).lines.map((l) => [l.label, l.v]));
  assert.equal(lab(f({}), { engineroom: 1 }, { engines: 2 })['Engine Room'], 0.6);
  assert.equal(lab(f({ hotT: 12.7 }), { hotstreak: 1 })['Hot Streak'], 1.2);
  assert.equal(lab(f({ hotT: 90 }), { hotstreak: 1 })['Hot Streak'], 3);
  const meta = { bestStage: 8 }, run = newRun(0, meta, { seed: 4 }); run.tune = { prop: 2, fuel: 3 };
  assert.equal(flightCtx(run).tunes, 5); assert.equal(lab(f({}), { mechanic: 1 }, flightCtx(run))['Mechanic'], 0.25);
  assert.equal(flightCtx(run).storm, false); run.stage = 2; assert.equal(flightCtx(run).storm, true);
  assert.equal(lab(f({}), { stormchaser: 1 }, flightCtx(run))['Storm Chaser'], 1.3);
  run.stage = 1; assert.equal(lab(f({}), { stormchaser: 1 }, flightCtx(run))['Storm Chaser'], undefined);
  // the Hot Streak clock runs only above 300 km/h
  const st = stats({}, {}, weatherFx(null, 0)), K = makeCraft(layout('c22 t12 w21 p32'), st), S = newFlight(K, st);
  Object.assign(S, { x: 100, y: 300, vx: 100, vy: 0, th: 0 });
  for (let i = 0; i < 120; i++) step(S, K, st, SIM_DT, { pitch: 0, throttle: 1 });
  assert.ok(S.hotT > 0.5 && S.hotT <= 1.01);
});

test('Ground Effect stretches a low glide; Slingshot kicks once along the nose', () => {
  // a pilot holding 6-8 m over the ground
  const low = () => { let nx = 0, cmd = 0; return (S) => { if (S.t >= nx) { nx = S.t + 0.2; const h = S.y - groundY(S.x); cmd = S.t < 0.6 ? 1 : h > 8 && S.vy > -3 ? -1 : h < 6 && S.vy < 1 ? 1 : 0; } return { pitch: cmd, throttle: 1 }; }; };
  const skim = (mods) => fly('c22 t12 w21 p32', { mods, ctl: low() }).S.maxX;
  assert.ok(skim(['groundeffect']) > skim([]) * 1.15);
  const st = stats({}, { sling: 1 }, weatherFx(null, 0)), K = makeCraft(layout('c22 f12 f32 w11 w21 w31'), st), S = newFlight(K, st);
  Object.assign(S, { vx: 20, vy: 0, th: 0 });
  assert.ok(kick(S, st)); assert.ok(Math.abs(S.vx - (20 + 15 * MODS.sling.v[0])) < 1e-9); assert.equal(kick(S, st), false);
  const st0 = stats({}, {}, weatherFx(null, 0)); assert.equal(kick(newFlight(K, st0), st0), false);
});

test('clearing early: every unused flight pays what the contract\'s flights paid on average, +2', () => {
  const meta = { bestStage: 8 }, run = newRun(0, meta, { seed: 6 }); run.mods = ['sponsor']; run.modLv = { sponsor: 3 };
  const f = { dist: 3000, maxY: 50, maxV: 30, coins: 5, loops: 0, passes: 0, thermals: 0, landed: true, fuelFrac: 0, t: 40 };
  const out = settleFlight(run, meta, f);
  assert.ok(out.cleared && out.unused === 2);
  assert.equal(out.perFlight, out.pay); assert.equal(out.reward, 6 + 2 * (out.pay + 2));
  assert.equal(run.cPay, 0);
});

test('0.15: thermals pay less on repeats, coins at two heights, a starting pick, Difficulty without a top', () => {
  // 40 thermals pay like 40 loops would: about 6.6 times the value, not 40 times
  const f = { dist: 5000, maxY: 60, landed: true, loops: 0, passes: 0, coins: 0, thermals: 40 };
  const th = scoreFlight(f, { lv: { thermal: 3 } }).lines.find((l) => /thermals ridden/.test(l.label));
  assert.ok(Math.abs(th.v - Math.round(repeats(40) * 0.6 * 100) / 100) < 1e-9 && th.v < 4.5, `${th.v}`);
  // coins: all in the low band near the ramp; from 400 m on some float above the low band's top
  const lowTop = (x) => 3 + 25 + Math.min(300, x * 0.03);
  let n = 0, above = 0, near = 0;
  for (let k = 1; k < 4000; k++) { const c = coinAt(k, 77); if (!c) continue; if (c.x <= 400) { near += c.y > lowTop(c.x) ? 1 : 0; continue; } n++; if (c.y > lowTop(c.x)) above++; }
  assert.equal(near, 0); assert.ok(above / n > 0.08 && above / n < 0.3, `${above} above the low band of ${n}`);
  // the starting pick: three Commons, or two Commons and an Uncommon after a run that cleared its first contract; never Rare
  for (let i = 0; i < 40; i++) {
    const a = newRun(0, { bestStage: 8 }, { seed: i }), b = newRun(0, { bestStage: 8, lastCleared: 1 }, { seed: i });
    assert.deepEqual(a.startOffer.map((id) => MODS[id].r), ['C', 'C', 'C']);
    assert.deepEqual(b.startOffer.map((id) => MODS[id].r), ['C', 'C', 'U']);
    assert.equal(new Set(b.startOffer).size, 3);
  }
  const run = newRun(0, { bestStage: 8 }, { seed: 9 }), id = run.startOffer[1];
  assert.ok(pickStart(run, 1)); assert.deepEqual(run.mods, [id]); assert.equal(run.modLv[id], 1); assert.equal(run.startOffer, null);
  assert.ok(!pickStart(run, 0));
  assert.equal(newRun(0, {}, { mode: 'daily', seed: 3 }).startOffer, undefined); // puzzles and rooms have none
  // winning at Difficulty 10 unlocks 11, and so on
  const meta = { bestStage: 8, level: 10 }, w = newRun(10, meta, { seed: 5 });
  w.stage = 7; const out = clearContract(w, meta);
  assert.ok(out.won); assert.equal(meta.level, 11);
});

test('a season never visits the same town name twice', async () => {
  const { townOf } = await import('../client/src/fiction.js');
  for (let seed = 1; seed < 400; seed++) {
    const names = Array.from({ length: 8 }, (_, i) => townOf(seed, i).town);
    assert.equal(new Set(names).size, 8, `seed ${seed}: ${names.join(', ')}`);
  }
  assert.equal(townOf(7, 3), townOf(7, 3)); // cached: the same object every frame
});

test('a tuning for a part type is offered when only its rare variant is owned', () => {
  const run = newRun(0, { bestStage: 8 }, { seed: 11 });
  run.inv = { 'rocket+': 1, 'prop+': 1, 'wing+': 1, 'balloon+': 1 };
  const seen = new Set();
  for (let i = 0; i < 60; i++) for (const k of rollTunes(run, 9, [])) seen.add(k);
  for (const k of ['rocket', 'prop', 'wing', 'balloon']) assert.ok(seen.has(k), k);
  run.inv = { tank: 2 };
  const none = new Set(); for (let i = 0; i < 30; i++) for (const k of rollTunes(run, 9, [])) none.add(k);
  for (const k of ['rocket', 'prop', 'wing', 'balloon']) assert.ok(!none.has(k), k);
});

test('Crash Test keeps the landing bonus on a crash, its mult is capped by level; frames are a rarer pack pull', () => {
  const f = { dist: 3000, maxY: 1200, maxV: 200, coins: 0, loops: 0, passes: 0, thermals: 0, landed: false, crashed: true, impactV: 2000 / 3.6 };
  const lines = (lv) => Object.fromEntries(scoreFlight(f, { lv }).lines.map((l) => [l.label, l.v]));
  const without = lines({}), with1 = lines({ crashtest: 1 }), with3 = lines({ crashtest: 3 });
  assert.equal(without['Altitude 1000 m'], undefined); // a crash without the mod keeps nothing
  assert.equal(with1['Altitude 1000 m'], altBonus(1200)); assert.equal(with1['Distance 2500 m'], distBonus(3000));
  assert.equal(with1['Crash Test'], 3); assert.equal(with3['Crash Test'], 8); // 2000 km/h: 20 steps, capped at 3 / 8
  assert.equal(lines({ crashtest: 2 })['Crash Test'], 5);
  assert.equal(lines({ crashtest: 1, parachute: 3 })['Altitude 1000 m'], altBonus(1200)); // Golden Parachute is for flights that end in the air
  const run = newRun(0, { bestStage: 8 }, { seed: 21 }); let frames = 0, n = 0;
  for (let i = 0; i < 3000; i++) { run.packs = []; run.stage = 1; grantPacks(run); for (const t of run.packs) { n++; if (t.startsWith('frame')) frames++; } }
  assert.ok(frames / n > 0.12 && frames / n < 0.19, `${frames} frames of ${n}`); // weight 2 of 12.5: 16%
});


test('parts branch: the cockpit can stand anywhere; the craft connects from wherever it is', () => {
  const st = stats({}, []);
  const K = makeCraft(layout('c41 f51 p61 w40 t42'), st);
  assert.equal(K.loose, 0);
  assert.equal(K.counts.prop, 1);
  // the cargo (Cargo Run) rides in the cockpit, wherever that is
  const Kc = makeCraft(layout('c41 f51 p61 w40 t42'), { ...st, cargo: 1 });
  const ck = Kc.parts.find((p) => p.type === 'cockpit');
  assert.ok(Math.abs(Kc.cargoPos.x - ck.lx) < 1e-9 && Math.abs(Kc.cargoPos.y - ck.ly) < 1e-9);
  // parts that only touch the old cockpit square (2,2) are loose now
  assert.equal(makeCraft(layout('c41 w32'), st).loose, 1);
});

test('parts branch: DROP sheds the outermost breakaway joint and what hangs on it; fuel and speed carry on', () => {
  const st = stats({}, []);
  // cockpit (2,2), prop in front, wing above; behind it a joint (1,2) carrying a rocket (0,2) and a tank below the joint
  let K = makeCraft(layout('c22 p32 w21 j12 r02 t13'), st);
  assert.equal(K.loose, 0);
  const S = newFlight(K, st);
  S.vx = 50; S.vy = 5; S.fuel = K.fuelMax;
  const fuelMax0 = K.fuelMax, m0 = K.m;
  const out = dropStage(S, K, st);
  assert.ok(out);
  K = out.K;
  assert.deepEqual(out.dropped.map((p) => p.type).sort(), ['joint', 'rocket', 'tank']);
  assert.equal(K.counts.rocket, 0);
  assert.equal(K.counts.joint, 0);
  assert.equal(K.loose, 0);
  assert.ok(K.m < m0 && K.fuelMax < fuelMax0);
  assert.ok(S.fuel <= K.fuelMax + 1e-9, 'fuel is capped by the tanks that stay');
  assert.equal(S.vx, 50);
  assert.equal(S.drops, 1);
  assert.equal(dropStage(S, K, st), null, 'no joints left: nothing to drop');
  // two stages in a row: the joint farther from the cockpit goes first
  const K2 = makeCraft(layout('c22 p32 w21 j12 j02 t13 t01'), st);
  const S2 = newFlight(K2, st);
  const a = dropStage(S2, K2, st);
  assert.deepEqual(a.dropped.map((p) => p.type).sort(), ['joint', 'tank']);
  assert.equal(a.K.counts.joint, 1);
  const b = dropStage(S2, a.K, st);
  assert.deepEqual(b.dropped.map((p) => p.type).sort(), ['joint', 'tank']);
  assert.equal(S2.drops, 2);
  // a flight with a drop halfway still ends, and the summary counts the drop
  let Kf = makeCraft(layout('c22 p32 w21 j12 r02 t13'), st);
  const Sf = newFlight(Kf, st);
  while (!Sf.done) {
    step(Sf, Kf, st, 1 / 240, { pitch: 0, throttle: 1, rocket: Sf.t < 3 });
    if (Sf.t > 3 && !Sf.drops) Kf = dropStage(Sf, Kf, st).K;
  }
  assert.equal(summaryOf(Sf, Kf).drops, 1);
});

test('parts branch: a nose cone cuts drag only with nothing in front; a banner pays 1 coin per 500 m, at most 6', () => {
  const st = stats({}, []);
  assert.equal(makeCraft(layout('r12 c22 n32 w21'), st).noseDrag, 0.85);
  assert.equal(makeCraft(layout('r12 c22 n32 f21 n31 w11'), st).noseDrag, 0.85, 'two cones still cut 15%, not 30%');
  assert.equal(makeCraft(layout('r12 c22 n32 f42 w21'), st).noseDrag, 1, 'something in front blocks it');
  assert.equal(makeCraft(layout('r12 c22 w21'), st).noseDrag, 1);
  // same glide from the same push: the cone flies farther
  const glide = (code) => { const K = makeCraft(layout(code), st), S = newFlight(K, st); S.vx = 60; S.y = 80;
    while (!S.done) step(S, K, st, 1 / 240, { pitch: 0, throttle: 0 }); return S.x; };
  assert.ok(glide('f12 c22 n32 w21 w11') > glide('f12 c22 f32 w21 w11'));
  // banner coins: capped at 6 (a flight of 9 km would be 18 without the cap), only with a banner aboard
  assert.equal(bannerCoins({ banners: 1, dist: 2600 }), 5);
  assert.equal(bannerCoins({ banners: 2, dist: 9000 }), 6);
  assert.equal(bannerCoins({ banners: 0, dist: 9000 }), 0);
  assert.equal(flightCoins({}, { banners: 1, dist: 1200, landed: true, maxY: 0, maxV: 0 }), 2);
  const K = makeCraft(layout('s12 c22 p32 w21'), st);
  assert.equal(K.loose, 0);
  assert.equal(summaryOf(newFlight(K, st), K).banners, 1);
  assert.ok(glide('f12 c22 n32 w21 w11 s02') < glide('f12 c22 n32 w21 w11'), 'the banner drags');
  // a stage that is still bolted on another way does not fall
  const Kb = makeCraft(layout('c22 p32 w21 j12 t13 t23'), st);
  assert.equal(dropStage(newFlight(Kb, st), Kb, st).dropped.length, 1);
});

test('parts branch: breakaway joints, nose cones and banners are rare parts: only rare pulls and rare packs give them', () => {
  const NEW = /^(joint|nose|banner)$/;
  let rarePulls = 0, newPulls = 0;
  for (let i = 0; i < 4000; i++) for (const t of rollPacks(false)) {
    assert.ok(!/^(joint|nose|banner)\+$/.test(t), t);
    if (t.endsWith('+') || NEW.test(t)) rarePulls++;
    if (NEW.test(t)) newPulls++;
  }
  assert.ok(newPulls > 0 && newPulls < rarePulls, 'some rare pulls are the new parts');
  for (let i = 0; i < 2000; i++) for (const t of rollPacks(false, false)) assert.ok(!NEW.test(t), 'never from a plain pull');
  const meta = { bestStage: 8 }, run = newRun(0, meta);
  let packs = 0;
  for (let i = 0; i < 400; i++) {
    const sh = genShop(run, meta);
    for (const o of sh.parts) assert.ok(!NEW.test(o.t), 'the shop never sells them as plain parts');
    if (sh.pack && NEW.test(sh.pack.t)) packs++;
  }
  assert.ok(packs > 0, 'the rare parts pack can hold one');
});

test('parts branch: an engine blocked by a stage starts once that stage is dropped (a booster uncovers the next engine)', () => {
  const st = stats({}, []);
  // a rocket behind the cockpit; its exhaust square holds a tank that hangs on a joint (above it, through two frames)
  const code = 'c32 r22 f31 f21 j11 t12 w41 t33';
  let K = makeCraft(layout(code), st);
  assert.equal(K.loose, 0);
  assert.equal(K.counts.rocket, 0, 'blocked at launch');
  assert.deepEqual(stagesOf(layout(code)).map((s) => s.sort()), [['1,1', '1,2']]);
  assert.deepEqual([...waitingEngines(layout(code))], [['2,2', 1]], 'the bench knows it starts at DROP 1');
  const S = newFlight(K, st);
  const o = dropStage(S, K, st);
  assert.equal(o.K.counts.rocket, 1, 'fires after the drop');
  // an engine that falls with the stage that blocks it never starts; a blocker that never falls keeps it blocked
  const same = layout('c32 f22 j12 r11 t02 t01'); // the rocket and the tank behind it are both on the stage
  assert.equal(makeCraft(same, st).blocked, 1);
  assert.equal(waitingEngines(same).size, 0);
  assert.equal(makeCraft(layout('c22 f32 p42 f52'), st).blocked, 1);
  assert.equal(waitingEngines(layout('c22 f32 p42 f52')).size, 0, 'nothing drops: stays blocked');
});

test('parts branch: the fuel notches are what each DROP leaves, so a drop at the notch wastes nothing', () => {
  const st = stats({}, []);
  const cells = layout('c22 p32 w21 j12 j02 t11 t03 t23'); // each joint carries one tank; one tank stays
  let K = makeCraft(cells, st);
  const notches = stageFuel(cells, st);
  assert.equal(notches.length, 2);
  assert.ok(notches[0] < K.fuelMax && notches[1] < notches[0]);
  const S = newFlight(K, st);
  S.fuel = notches[0];
  K = dropStage(S, K, st).K;
  assert.equal(K.fuelMax, notches[0]);
  assert.equal(S.fuel, notches[0], 'dropped at the notch: nothing lost');
  assert.deepEqual(stageFuel(K.cells, st), [notches[1]]);
});

test('parts branch: equally far breakaway joints drop together in one press', () => {
  const st = stats({}, []);
  // a pod above and a pod below the cockpit, each on a joint one bolt away; then an outer joint behind
  const cells = layout('c22 p32 j21 t20 j23 t24 f12 j02 t01');
  const stages = stagesOf(cells);
  assert.deepEqual(stages.map((s) => s.sort()), [['0,1', '0,2'], ['2,0', '2,1', '2,3', '2,4']]);
  let K = makeCraft(cells, st);
  const S = newFlight(K, st);
  K = dropStage(S, K, st).K;
  K = dropStage(S, K, st).K;
  assert.equal(K.counts.joint, 0);
  assert.equal(S.drops, 2, 'the two pods went in one press');
});

test('parts branch: every copy of a rare part you own makes a rare pull of it less likely; Copper Tanks keep their odds', () => {
  const inv = { nose: 2, banner: 1, joint: 3, 'wing+': 5, 'frame+': 5, 'prop+': 2, 'rocket+': 1, 'tank+': 6, wing: 9 };
  const w = rareWeights(inv);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' vs ' + b);
  near(w.nose, RARE_W.nose * 0.25);
  near(w.banner, RARE_W.banner * 0.5);
  near(w.joint, RARE_W.joint * 0.8 ** 3);
  near(w['wing+'], RARE_W['wing+'] * 0.8 ** 5);
  near(w['frame+'], RARE_W['frame+'] * 0.8 ** 5);
  near(w['prop+'], RARE_W['prop+'] * 0.81);
  near(w['rocket+'], RARE_W['rocket+'] * 0.9);
  near(w['tank+'], RARE_W['tank+'], 'not on the list');
  near(w['balloon+'], RARE_W['balloon+'], 'none owned');
  assert.ok(rareWeights({ nose: 80 }).nose > 0, 'never zero');
  // in the run: a shop's rare pack with 5 Balsa Frames owned gives one far less often than with none
  const meta = { bestStage: 8 }, count = (frames) => { const run = newRun(0, meta, { seed: 7 }); run.inv['frame+'] = frames; let n = 0, all = 0;
    for (let i = 0; i < 3000; i++) { const sh = genShop(run, meta); if (sh.pack) { all++; if (sh.pack.t === 'frame+') n++; } } return n / all; };
  const none = count(0), five = count(5);
  assert.ok(none > 0.06 && five < none * 0.5, none + ' then ' + five);
});

test('room bots: every build has each square once, nothing loose or blocked, and the later rounds fly a nose cone', () => {
  const st = stats({}, []);
  for (const [style, list] of Object.entries(BUILDS)) list.forEach((code, i) => {
    const cells = cellsOf(code), keys = cells.map((c) => c.c + ',' + c.r);
    assert.equal(new Set(keys).size, keys.length, style + ' ' + i + ' uses a square twice');
    const K = makeCraft(cells, st);
    assert.equal(K.loose + K.blocked, 0, style + ' ' + i);
    if (i >= 3 && !(style === 'balloon' && i === 5)) assert.equal(K.counts.nose, 1, style + ' ' + i + ' has its nose cone');
  });
});

test('build grid arrows: the thrust and balloon centres are weighted as the flight pushes (Brass Propeller 1.4, Zeppelin Cell 1.6)', () => {
  const st = stats({}, {}, weatherFx(null, 0));
  const K = makeCraft([
    { type: 'cockpit', c: 2, r: 2 }, { type: 'frame', c: 3, r: 2 }, { type: 'frame', c: 3, r: 1 }, { type: 'frame', c: 3, r: 3 },
    { type: 'prop', c: 4, r: 1, rare: 1 }, { type: 'prop', c: 4, r: 3 },
    { type: 'balloon', c: 2, r: 1, rare: 1 }, { type: 'balloon', c: 3, r: 0 },
  ], st);
  const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, m + ': ' + a + ' vs ' + b);
  // on the grid (rows count down from the top): the line runs where the forces balance out
  near(K.com.y - K.propLine, (1.4 * 1.5 + 3.5) / 2.4, 'prop thrust centre, closer to the brass one');
  near(K.com.x + K.balLine, (1.6 * 2.5 + 3.5) / 2.6, 'balloon lift centre, closer to the Zeppelin Cell');
  assert.equal(K.rocketLine, null); assert.equal(makeCraft([{ type: 'cockpit', c: 2, r: 2 }], st).balLine, null);
});

test('coins: any part collects a coin it touches, not only the centre of mass (0.20)', () => {
  const st = stats({}, {}, weatherFx(null, 0));
  // a long L: cockpit top right, frames along the top and down the left side, a tank at the bottom left
  const cells = [{ type: 'cockpit', c: 6, r: 0 }, ...[5, 4, 3, 2, 1, 0].map((c) => ({ type: 'frame', c, r: 0 })),
    ...[1, 2, 3].map((r) => ({ type: 'frame', c: 0, r })), { type: 'tank', c: 0, r: 4 }];
  const K = makeCraft(cells, st), tank = K.parts.find((p) => p.type === 'tank');
  assert.ok(Math.hypot(tank.lx, tank.ly) > COINR + 0.5, 'the tank sits well outside the centre\'s pickup circle');
  let k = 1, cn; while (!(cn = coinAt(k, 0))) k++;
  const fly = (dx) => { const S = newFlight(K, st); S.th = 0; S.w = 0; S.vx = 40; S.vy = 0; S.x = cn.x - tank.lx - 0.4; S.y = cn.y - tank.ly + dx; S.t = 1;
    step(S, K, st, 1 / 60, { throttle: 0, pitch: 0, boost: false }); return S.coins; };
  assert.equal(fly(0), 1, 'the tank flies through the coin');
  assert.equal(fly(PART_R + 0.6), 0, 'a coin more than PART_R off every part and far from the centre is missed');
});

test('thin air: a propeller plane gets one alert once its props run in air below 60% (0.20)', () => {
  const events = (wx) => { const st = stats({}, [], weatherFx(wx, 3)), K = makeCraft(layout('c22 f32 p42 w21 t23'), st), S = newFlight(K, st), seen = [];
    let n = 0; while (!S.done && n < 240 * 20) { step(S, K, st, 1 / 240, { pitch: 0, throttle: 1 }); seen.push(...S.events); S.events.length = 0; n++; } return seen.filter((e) => e === 'thin').length; };
  assert.equal(events('thin'), 1, 'the Thin Air storm: once, not every step');
  assert.equal(events(null), 0, 'low flight in normal air: no alert');
});

test('skills: points come from progress already in the save, and an old save turns into skills it can afford', () => {
  assert.equal(skillPoints({}), 0);
  assert.equal(skillPoints({ bestStage: 2 }), 1, 'clearing 2 contracts');
  assert.equal(skillPoints({ bestStage: 6 }), 3, 'clearing 2, 4 and 6');
  assert.equal(skillPoints({ bestStage: 8, level: 1, wins: 1 }), 6, 'a first win adds 3');
  assert.equal(skillPoints({ bestStage: 8, level: 2, wins: 5 }), 3 + 6 + 3, 'two first wins and three repeats');
  for (const [m, has] of [[{ bestStage: 4, runs: 3 }, ['mods1']], [{ bestStage: 6, runs: 5 }, ['mods1', 'mods2']], [{ bestStage: 8, level: 1, wins: 1, runs: 9 }, ['mods1', 'mods2', 'mods3']]]) {
    migrateSkills(m);
    for (const id of has) assert.equal(m.skills[id], 1, id);
    assert.equal(m.skills.nose, 2, 'a player keeps the 0.17 parts as a gift');
    assert.ok(skillLeft(m) >= 0 && skillPoints(m) >= has.reduce((t, id) => t + SKILL[id].cost, 0), 'the points always cover the mods they had');
  }
  const fresh = { runs: 0, bestStage: 0 };
  migrateSkills(fresh);
  assert.deepEqual(fresh.skills, {}, 'a brand-new player starts with nothing');
  assert.equal(migrateSkills(fresh), false, 'only once');
  // a win without a recorded Difficulty: 4 points for 6 points of mods; the shortfall becomes gifts, never a debt
  const short = { bestStage: 8, wins: 1, level: 0, runs: 4 };
  migrateSkills(short);
  assert.ok(short.skills.mods1 && short.skills.mods2 && short.skills.mods3, 'keeps every mod it had');
  assert.ok(skillSpent(short) <= skillPoints(short), 'spent ' + skillSpent(short) + ' of ' + skillPoints(short));
});

test('skills: bought top down with points, a reset gives the points back and keeps gifts', () => {
  const meta = { bestStage: 6, runs: 2, skills: { nose: 2 } }; // 3 points
  assert.ok(!canSkill(meta, 'mods2'), 'the branch goes top down');
  assert.ok(buySkill(meta, 'mods1') && buySkill(meta, 'mods2'));
  assert.equal(skillLeft(meta), 0);
  assert.ok(!buySkill(meta, 'pick4'), 'no points left');
  assert.ok(buySkill(meta, 'joint') === false && skillLeft(meta) === 0);
  resetSkills(meta);
  assert.deepEqual(meta.skills, { nose: 2 });
  assert.equal(skillLeft(meta), 3);
});

test('skills: a new player has the locked mods and the 0.17 parts out of the pools until bought', () => {
  const meta = { bestStage: 0, skills: {} };
  assert.ok(!modUnlocked('afterburner', meta) && modUnlocked('stunt', meta));
  assert.ok(modUnlocked('afterburner', { bestStage: 0, skills: { mods1: 1 } }), 'Speed mods opens it');
  assert.ok(modUnlocked('afterburner', { bestStage: 8 }), 'an old save without skills keeps the old rule');
  const w = rareWeights({}, {});
  assert.ok(!('nose' in w) && !('banner' in w) && !('joint' in w) && 'wing+' in w);
  assert.ok('nose' in rareWeights({}, { nose: 1 }) && 'nose' in rareWeights({}), 'bought, or no skills at all: in');
});

test('skills: a run keeps the skills it started with; one bought mid-run counts from the next run', () => {
  const meta = { bestStage: 3, wins: 0, level: 0, skills: {} };
  const speed = (run) => { const seen = new Set(); for (let i = 0; i < 80; i++) { rerollShop2(run, meta); for (const o of run.shop.mods) seen.add(o.id); } return seen.has('afterburner') || seen.has('ramscoop'); };
  const run = newRun(0, meta, { seed: 11 });
  meta.bestStage = 4; assert.ok(buySkill(meta, 'mods1'));
  assert.ok(!speed(run), 'not in the run that was going when it was bought');
  assert.ok(speed(newRun(0, meta, { seed: 12 })), 'in the next one');
});

test('skills: a clear says how many points it earned (milestones once, a win at a new Difficulty 3, again 1)', () => {
  const clear = (meta, stage, mode) => { const run = newRun(0, meta, { seed: 3, mode }); run.stage = stage; run.score = 1e9; return clearContract2(run, meta, {}).points; };
  const meta = { bestStage: 1, wins: 0, level: 0, skills: {} };
  assert.equal(clear(meta, 1), 1, 'second contract cleared the first time');
  assert.equal(clear(meta, 1), 0, 'not twice');
  assert.equal(clear(meta, 2), 0, 'third: no milestone');
  meta.bestStage = 7; assert.equal(clear(meta, 7), 3, 'a win unlocks Difficulty 1');
  assert.equal(clear(meta, 7), 1, 'another win at Difficulty 0');
  assert.equal(clear({ bestStage: 1, skills: {} }, 1, 'daily'), 0, 'daily puzzles earn none');
});

test('skills: every buff does what it says, only in a main run', () => {
  const all = Object.fromEntries(Object.keys(SKILL).map((id) => [id, 1]));
  const base = newRun(0, { bestStage: 8, skills: { ...CONTENT_SKILLS } }, { seed: 5 }), full = newRun(0, { bestStage: 8, skills: all }, { seed: 5 });
  assert.equal(full.coins, base.coins + 3, 'Pocket money');
  assert.equal(full.startOffer.length, 4, 'Four to pick');
  const r = (id) => MODS2[id].r;
  assert.ok(full.startOffer.some((id) => r(id) === 'U') && full.startOffer.some((id) => r(id) === 'R'), 'Uncommon and Rare start: ' + full.startOffer.map(r));
  // Uncommon start adds to the Uncommon a cleared first contract gives, or it would do nothing for most players
  const uOf = (sk) => newRun(0, { bestStage: 8, lastCleared: 1, skills: sk }, { seed: 5 }).startOffer.filter((id) => r(id) === 'U').length;
  assert.equal(uOf({ ...CONTENT_SKILLS, pick4: 1 }), 1);
  assert.equal(uOf({ ...CONTENT_SKILLS, pick4: 1, pickU: 1 }), 2, 'one more');
  // Rare start draws from every Rare, not only the unlocked ones (only Magpie without the Mods branch)
  const rares = new Set();
  for (let i = 0; i < 40; i++) rares.add(newRun(0, { bestStage: 0, skills: { pick4: 1, pickU: 1, pack5: 1, pickR: 1 } }, { seed: 50 + i }).startOffer.find((id) => r(id) === 'R'));
  assert.ok(rares.size > 3, [...rares].join(', '));
  assert.equal(base.startOffer.length, 3);
  assert.equal(full.packs.length, base.packs.length + 1, 'Fifth pack');
  assert.equal(full.shop.mods.length, 4, 'Wide shop');
  assert.equal(rerollCost(full), 0, 'Free reroll');
  rerollShop2(full, { bestStage: 8, skills: all });
  assert.equal(rerollCost(full), 3, 'only the first');
  assert.equal(modSlots(full), 6, 'Sixth mod slot');
  full.score = 1e9; full.packs = []; clearContract2(full, { bestStage: 8, skills: all }, {});
  assert.equal(full.packs.length, 2, 'Double packs');
  // Rare stock: the shop's rare parts pack about twice as often
  const often = (sk) => { let n = 0; for (let i = 0; i < 600; i++) { const run = newRun(0, { bestStage: 8, skills: sk }, { seed: 900 + i }); if (run.shop.pack) n++; } return n; };
  const a = often({ ...CONTENT_SKILLS }), b = often({ ...CONTENT_SKILLS, rare2: 1 });
  assert.ok(b > a * 1.6 && b < a * 2.4, a + ' then ' + b);
  // daily puzzles: no buffs, whatever the player owns (newRun gives every non-main run the content skills)
  const d = newRun(0, { bestStage: 8, skills: all }, { seed: 5, mode: 'daily' }), d0 = newRun(0, { bestStage: 8, skills: { ...CONTENT_SKILLS } }, { seed: 5, mode: 'daily' });
  assert.equal(d.coins, 100);
  assert.deepEqual(d.skills, CONTENT_SKILLS);
  assert.equal(d.packs.length, d0.packs.length, 'no Fifth pack');
  assert.equal(d.shop.mods.length, 3, 'no Wide shop');
});
