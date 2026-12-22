// What the Now tab says of another build (lib/build-room.mjs) and when the next builds' order
// changed (lib/next-order.mjs); board 93133dbf.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRoom } from '../lib/build-room.mjs';
import { idleCheck } from '../lib/proactive.mjs';
import { IDLE } from '../lib/proactive-text.mjs';
import { createNextOrder, orderOf } from '../lib/next-order.mjs';
import { createSentStore } from '../lib/sent-store.mjs';
import { realPanel } from './helpers/real-panel.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const now = new Date(2026, 11, 22, 13, 0).getTime();
const usage = (limits = []) => ({ status: 'ok', data: { limits: realPanel(limits) } });
const S = 'Current session', W = 'Weekly · all models';
const sessions = (kinds = [], more = {}) => ({ status: 'ok', data: { liveAgents: { runs: kinds.map((kind, i) => ({ id: String(i), kind })), more: 0, unplaced: 0 }, unavailableRoots: [], unreadableRecent: 0, ...more } });
const idle = { on: true, quietHours: false, state: 'idle' };
const room = (o = {}) => buildRoom({ sessions: sessions(), usage: usage(), idle, now, ...o });

test('the floor is the wake-up\'s own, and reviews are no builds', () => {
  assert.equal(room().floor, IDLE.builds);
  assert.equal(room({ sessions: sessions(['build', 'review', 'review']) }).enough, false);
  assert.equal(room({ sessions: sessions(['build', 'build']) }).enough, true);
  assert.equal(room({ sessions: { status: 'stale', data: null } }).enough, null);
});

test('nothing in the way: no hold, and the two limits with their bars', () => {
  const r = room({ usage: usage([{ label: S, pct: 41.7 }, { label: W, pct: 63 }]) });
  assert.equal(r.hold, null);
  assert.deepEqual(r.limits, { session: 41, week: 63, sessionBar: IDLE.sessionPct, weekBar: IDLE.weekPct });
});

test('a limit holds with two builds live too, where the wake-up\'s check stops at "running"', () => {
  const two = sessions(['build', 'build']);
  const high = usage([{ label: S, pct: 78, resetsAt: new Date(now + 2 * HOUR).toISOString() }]);
  assert.equal(idleCheck({ sessions: two, usage: high, todos: [], now }).state, 'running');
  const r = room({ sessions: two, usage: high });
  assert.equal(r.enough, true);
  assert.deepEqual(r.hold, { why: 'session', pct: 78, bar: IDLE.sessionPct, resetsAt: now + 2 * HOUR });
});

test('the all-models week holds with the reset of the one that is high; a model\'s own never', () => {
  const at = now + 40 * HOUR;
  const r = room({ usage: usage([{ label: W, pct: 91, resetsAt: at }]) });
  assert.deepEqual(r.hold, { why: 'week', pct: 91, bar: IDLE.weekPct, resetsAt: at });
  assert.equal(room({ usage: usage([{ label: 'Weekly · Fable', pct: 99 }]) }).hold, null);
  // Another model's higher week, with its own reset, never lends its time.
  assert.equal(room({ usage: usage([{ label: W, pct: 91, resetsAt: at }, { label: 'Weekly · Fable', pct: 99, resetsAt: at + 9 * HOUR }]) }).hold.resetsAt, at);
});

test('usage not read is that, never the last percent', () => {
  const r = room({ usage: { ...usage([{ label: S, pct: 99 }]), status: 'stale' } });
  assert.deepEqual(r.hold, { why: 'usage' });
  assert.equal(r.limits, null);
});

test('the lead\'s own card holds; a subagent\'s, or one answered with its answer on the way, does not', () => {
  const own = { who: 'Inventlead', since: now - MIN, own: true, tool: 'Bash' };
  assert.deepEqual(room({ approvals: [own] }).hold, { why: 'card', since: now - MIN, tool: 'Bash' });
  assert.deepEqual(room({ approvals: [own], sessions: sessions(['build', 'build']) }).hold.why, 'card');
  assert.equal(room({ approvals: [{ ...own, own: false, run: 'Quill' }] }).hold, null);
  assert.equal(room({ approvals: [{ ...own, answer: { state: 'sent' } }] }).hold, null);
});

test('what only stops the wake-up is marked so, and a limit goes before it', () => {
  const night = new Date(2026, 11, 22, 23, 0).getTime();
  const quiet = { ...idle, quietHours: true };
  assert.deepEqual(room({ idle: null }).hold, { why: 'off', asks: false });
  assert.deepEqual(room({ idle: { ...idle, on: false } }).hold, { why: 'off', asks: false });
  assert.deepEqual(room({ stopped: true }).hold, { why: 'stopped', asks: false });
  assert.deepEqual(room({ idle: quiet, now: night }).hold, { why: 'quiet', asks: false, from: 22, until: 7 });
  assert.equal(room({ idle: quiet }).hold, null);
  assert.equal(room({ now: night }).hold, null, 'nights on in config: no quiet hours for builds');
  assert.deepEqual(room({ sessions: sessions([], { unreadableRecent: 1 }) }).hold, { why: 'runs', asks: false });
  assert.deepEqual(room({ idle: { ...idle, state: 'no-work' } }).hold, { why: 'no-work', asks: false });
  assert.equal(room({ stopped: true, usage: usage([{ label: S, pct: 80 }]) }).hold.why, 'session');
});

test('when it last asked, and when it may again, only while nothing holds it', () => {
  const waiting = { ...idle, state: 'waiting', lastSentAt: now - 10 * MIN, nextAt: now + 50 * MIN };
  const r = room({ idle: waiting });
  assert.deepEqual([r.askedAt, r.askAgainAt], [now - 10 * MIN, now + 50 * MIN]);
  const held = room({ idle: waiting, stopped: true });
  assert.deepEqual([held.askedAt, held.askAgainAt], [null, null]);
  assert.equal(room({ idle: { ...waiting, nextAt: now - 1 } }).askAgainAt, null);
});

test('no title, id or name of the board or a run is in it', () => {
  const r = room({ approvals: [{ who: 'Inventlead', since: now, own: true }], orderAt: now - HOUR });
  assert.doesNotMatch(JSON.stringify(r), /Inventlead/);
  assert.equal(r.orderAt, now - HOUR);
});

// ---- the order's one time ----

async function order(t) {
  const dir = await mkdtemp(join(tmpdir(), 'next-order-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const e = { path: join(dir, 'next-order.json'), board: '[]', now: 1000 };
  e.make = () => createNextOrder({ readBoard: async () => { if (e.board === null) throw new Error('gone'); return e.board; }, store: createSentStore(e.path), clock: () => e.now, log: () => {} });
  return e;
}
const board = (...marks) => JSON.stringify(marks.map(([id, next, lane = 'idea']) => ({ id, lane, next, title: `Invented ${id}` })));

test('the first look has no time; a change of the order has the time it was seen', async t => {
  const e = await order(t);
  e.board = board(['a', 1]);
  const o = e.make();
  await o.pass();
  assert.equal(o.at(), null);
  e.now = 2000; e.board = board(['a', 2], ['b', 1]);
  await o.pass();
  assert.equal(o.at(), 2000);
  e.now = 3000; await o.pass();
  assert.equal(o.at(), 2000, 'the same order keeps its time');
});

test('a restart keeps the time, and the file holds one hash and one time', async t => {
  const e = await order(t);
  const a = e.make(); await a.pass();
  e.now = 2000; e.board = board(['a', 1]); await a.pass();
  e.now = 9000;
  const b = e.make(); await b.pass();
  assert.equal(b.at(), 2000);
  const text = await readFile(e.path, 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ['at', 'order']);
  assert.doesNotMatch(text, /Invented/);
});

test('an edited title, another place in the list and a done item change nothing; a board not read neither', async t => {
  const e = await order(t);
  assert.equal(orderOf(JSON.parse(board(['a', 1], ['b', 2]))), orderOf([{ id: 'b', next: 2, title: 'x' }, { id: 'z', next: 1, lane: 'done' }, { id: 'c' }, null, { id: 'a', next: 1 }]));
  e.board = board(['a', 1]);
  const o = e.make(); await o.pass();
  e.now = 2000;
  for (const bad of [null, '{', '{}']) { e.board = bad; await o.pass(); }
  assert.equal(o.at(), null);
});

test('server.mjs: the page\'s part goes with the check\'s view, behind its device check, and never in the dashboard', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /createProactiveRoutes\(\{\n {2}view: \(\) => \{ const check = proactive\.view\(\); return \{ \.\.\.check, builds: buildRoomNow\(check\) \}; \},/);
  assert.equal(src.match(/buildRoomNow\(/g).length, 1);
  assert.match(src, /stopped: proactiveOff\(\) \|\| idleOff\(\), orderAt: nextOrder\.at\(\)/);
  assert.match(src, /\n {4}nextOrder\.pass\(\);\n {4}setInterval\(\(\) => nextOrder\.pass\(\), PROACTIVE_EVERY_MS\)\.unref\(\);/);
  assert.doesNotMatch(await readFile(new URL('../routes.mjs', import.meta.url), 'utf8'), /build-room|next-order/);
});
