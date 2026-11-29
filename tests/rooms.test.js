// Live rooms: the game server's Room object driven with fake sockets (no network). Elimination lives (0.18.3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/worker.js';

const sock = () => ({ msgs: [], send(s) { this.msgs.push(JSON.parse(s)); }, close() {} });
function room(t, names) {
  if (!t.mocked) { t.mock.timers.enable({ apis: ['setTimeout'] }); t.mocked = true; } // the flight time limit would keep the test running
  const R = new Room({}, {}); R.init('TEST');
  const ws = {}; for (const n of names) { ws[n] = sock(); R.onMessage(ws[n], { t: 'hello', id: n, name: n }); }
  return { R, ws, say: (n, m) => R.onMessage(ws[n], m) };
}
// everyone taps READY, then each pilot reports a score
function round(g, scores) {
  for (const n of Object.keys(scores)) if (g.R.room.players[n].alive && g.R.room.players[n].connected) g.say(n, { t: 'ready', ready: true, cells: [] });
  assert.equal(g.R.room.phase, 'flight');
  for (const [n, s] of Object.entries(scores)) if (g.R.room.players[n].alive && g.R.room.players[n].connected) g.say(n, { t: 'done', score: s });
  return g.R.room.results;
}
const lives = (g) => Object.fromEntries(Object.values(g.R.room.players).map((p) => [p.id, p.lives]));

test('elimination with 2 lives: the lower score loses a life, the second loss is out, the last pilot wins', (t) => {
  const g = room(t, ['ann', 'bob']);
  g.say('ann', { t: 'mode', mode: 'elim' }); g.say('ann', { t: 'lives', n: 2 }); g.say('ann', { t: 'start', mode: 'elim' });
  assert.deepEqual(lives(g), { ann: 2, bob: 2 });
  let res = round(g, { ann: 900, bob: 400 });
  assert.deepEqual(res.hit, ['bob']); assert.deepEqual(res.out, [], 'one life left: still flying');
  assert.equal(g.R.room.phase, 'build'); assert.deepEqual(lives(g), { ann: 2, bob: 1 });
  res = round(g, { ann: 300, bob: 800 });
  assert.deepEqual(res.hit, ['ann']); assert.deepEqual(lives(g), { ann: 1, bob: 1 });
  res = round(g, { ann: 500, bob: 500 });
  assert.deepEqual(res.hit, [], 'a tie at the cut costs nobody a life');
  res = round(g, { ann: 700, bob: 100 });
  assert.deepEqual(res.hit, ['bob']); assert.deepEqual(res.out, ['bob']);
  assert.equal(g.R.room.phase, 'over'); assert.equal(g.R.room.over.winner, 'ann');
  // the snapshot every phone gets carries the lives
  const st = g.ws.ann.msgs.filter((m) => m.t === 'state').pop().room;
  assert.equal(st.lives, 2); assert.deepEqual(st.players.map((p) => p.lives), [1, 0]);
});

test('elimination lives: 3 by default (an older app sends none), 1 plays as before, only the host sets them, never above 3', (t) => {
  const g = room(t, ['ann', 'bob', 'cy']);
  g.say('bob', { t: 'lives', n: 1 }); assert.equal(g.R.room.lives, 3, 'not the host');
  g.say('ann', { t: 'lives', n: 9 }); assert.equal(g.R.room.lives, 3);
  g.say('ann', { t: 'lives', n: 1 }); assert.equal(g.R.room.lives, 1);
  g.say('ann', { t: 'start', mode: 'elim' });
  const res = round(g, { ann: 900, bob: 400, cy: 600 });
  assert.deepEqual(res.out, ['bob'], 'one life: out at once, as before 0.18.3');
  const h = room(t, ['dee', 'eve']); h.say('dee', { t: 'start', mode: 'elim' });
  assert.deepEqual(lives(h), { dee: 3, eve: 3 });
});

test('elimination: a pilot who dropped out scores nothing in later rounds, not their last flight again', (t) => {
  const g = room(t, ['ann', 'bob', 'cy']);
  g.say('ann', { t: 'lives', n: 3 }); g.say('ann', { t: 'start', mode: 'elim' });
  round(g, { ann: 300, bob: 900, cy: 600 });
  g.R.onClose(g.ws.bob); // bob's phone goes away during the build
  const res = round(g, { ann: 500, cy: 400 });
  assert.equal(res.scores.find((s) => s.id === 'bob').score, 0);
  assert.deepEqual(res.hit, ['bob']);
});
