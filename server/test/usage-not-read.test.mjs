// "Claude usage readings have stopped" (board 4a8037e0): the usage reader failing twice in
// a row or more, from the cache's count (cache.mjs, failedRuns) through the alert
// (lib/usage-gate.mjs, staleAlert) to one push an outage under a cap
// (collectors/notifier.mjs). The registry, cache, alerts and notifier are the real ones;
// the reader, the clock and the senders are fakes, and every figure is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCache } from '../cache.mjs';
import { createRegistry } from '../collectors/registry.mjs';
import { runNotifier, entrySender, readLimitState, LIMIT_STATE } from '../collectors/notifier.mjs';
import { buildAlerts } from '../lib/alerts.mjs';
import { pushableFrom, prune, observableSources } from '../lib/push-alerts.mjs';
import { staleAlert, gateAlert, readGate, GATE_KIND, GATE_WORDS, NOT_READ_KEY } from '../lib/usage-gate.mjs';
import { NOT_READ_TEXT, NOT_READ_GAP_MS, NOT_READ_DAILY, mayTellNotRead, isLimitPush, WARNING_BODY, FULL_BODY, DAY_MS, DEVICE_RETRIES, DEVICE_RETRY_GAP_MS } from '../lib/limit-warnings.mjs';
import { BESIDE_MS, RUNS_MAX } from '../lib/let-finish.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';
import { ACKABLE_KINDS } from '../lib/acks.mjs';
import { realPanel } from './helpers/real-panel.mjs';

const T0 = new Date(2026, 11, 21, 17, 10).getTime();
const MIN = 60e3, POLL = 5 * MIN;
const PANEL = { limits: realPanel([]) };
const NOT_READ = { text: NOT_READ_TEXT, kind: GATE_KIND, key: NOT_READ_KEY };

// ---- the count ----

test('the cache counts failed runs in a row, says so from the second, and forgets them at the next good run', () => {
  const c = createCache();
  c.set('usage', PANEL, T0);
  assert.deepEqual(c.get('usage', T0), { data: PANEL, fetchedAt: T0, status: 'ok', error: null }, 'no field while it runs well');
  c.fail('usage', new Error('odd words'), T0);
  assert.deepEqual(c.get('usage', T0), { data: PANEL, fetchedAt: T0, status: 'stale', error: 'odd words' }, 'nor after one failure');
  c.fail('usage', new Error('odd words'), T0);
  assert.deepEqual(c.get('usage', T0), { data: PANEL, fetchedAt: T0, status: 'stale', error: 'odd words', failedRuns: 2 });
  c.fail('usage', new Error('odd words'), T0);
  assert.equal(c.snapshot(T0).usage.failedRuns, 3);
  c.set('usage', PANEL, T0);
  c.fail('usage', new Error('odd words'), T0);
  assert.equal('failedRuns' in c.get('usage', T0), false, 'a good run between two failures: not in a row');
  // Never read since the start: the same, on the unavailable shape.
  c.fail('credits', new Error('x'), T0);
  assert.deepEqual(c.get('credits', T0), { data: null, fetchedAt: null, status: 'unavailable', error: 'x' });
  c.fail('credits', new Error('x'), T0);
  assert.deepEqual(c.get('credits', T0), { data: null, fetchedAt: null, status: 'unavailable', error: 'x', failedRuns: 2 });
});

// ---- the alert ----

test('the alert is raised from the second failed run, with old numbers or none, in fixed words; the gate\'s own alerts are as they were', () => {
  const env = (status, failedRuns, data = PANEL) => ({ status, data, error: 'secret/path said no', ...(failedRuns === undefined ? {} : { failedRuns }) });
  for (const status of ['stale', 'unavailable']) {
    for (const n of [2, 3, 400]) assert.deepEqual(staleAlert(env(status, n)), NOT_READ, `${status} ${n}`);
    for (const n of [undefined, null, 0, 1, '2', 2.5, NaN]) assert.equal(staleAlert(env(status, n)), null, `${status} ${n}`);
  }
  assert.deepEqual(staleAlert(env('stale', 2, undefined)), NOT_READ, 'the notifier blanks a stale panel\'s data');
  assert.equal(staleAlert(env('ok', 2)), null);
  for (const none of [null, undefined, {}]) assert.equal(staleAlert(none), null);
  assert.equal(NOT_READ_KEY, 'usage:not-read');
  assert.equal(NOT_READ_TEXT, "Claude usage readings have stopped, so the usage numbers can't be trusted until they return. If the usage panel says a claude is still running, one more is tried after 30 minutes; if that hangs too, restart the JarvisOS server once. If the readings still don't return, the cause needs a look, not another restart. Never end a hung claude: that can sign every claude out");
  assert.deepEqual([BESIDE_MS, RUNS_MAX], [30 * MIN, 2], 'what the line says of a hung poll is what the reader does');
  assert.equal(GATE_WORDS[NOT_READ_KEY], NOT_READ_TEXT);
  // The idle gate reads the panel as before, and its alerts are not this one.
  assert.deepEqual([readGate(env('stale', 2)), gateAlert(env('stale', 2))], [{ state: 'not-read' }, null]);
  assert.deepEqual(buildAlerts({ usage: env('stale', 2) }, {}, T0).filter(a => a.kind === GATE_KIND), [NOT_READ]);
  assert.deepEqual(buildAlerts({ usage: env('stale') }, {}, T0), []);
  assert.deepEqual(buildAlerts({ usage: { status: 'ok', data: { limits: [] }, failedRuns: 2 } }, {}, T0).map(a => a.key), ['usage:no-session']);
  assert.equal(ACKABLE_KINDS.has(GATE_KIND), false, 'it can\'t be acknowledged: it goes when a reading comes back');
});

test('it goes to the paired devices, ntfy (a fixed title) and #pepper, by its key alone; the gate\'s other alerts reach no device', () => {
  assert.deepEqual(pushableFrom([{ ...NOT_READ, text: 'Weekly <panel words>' }]), [{ keys: [NOT_READ_KEY], title: 'JarvisOS', message: NOT_READ_TEXT, ntfyTitle: NTFY.other, devices: true }]);
  for (const key of Object.keys(GATE_WORDS).filter(k => k !== NOT_READ_KEY)) assert.equal('devices' in pushableFrom([{ text: 'x', kind: GATE_KIND, key }])[0], false, key);
  assert.equal('devices' in pushableFrom([{ text: NOT_READ_TEXT, kind: 'other', key: NOT_READ_KEY }])[0], false, 'another kind does not borrow it');
});

test('the devices\' push takes the exact line and no other, and is neither a step\'s nor a full line', () => {
  assert.equal(isLimitPush(NOT_READ_TEXT), true);
  for (const bad of [`${NOT_READ_TEXT}.`, `${NOT_READ_TEXT}\nmore`, ` ${NOT_READ_TEXT}`, NOT_READ_TEXT.toLowerCase(), 'Claude usage readings have stopped', { toString: () => NOT_READ_TEXT }]) assert.equal(isLimitPush(bad), false, String(bad));
  assert.ok(!WARNING_BODY.test(NOT_READ_TEXT) && !FULL_BODY.test(NOT_READ_TEXT), 'so no event is made of it as if it were a limit warning');
});

// ---- the cap ----

test('the cap: one telling in two hours, four in any 24', () => {
  assert.deepEqual([NOT_READ_GAP_MS, NOT_READ_DAILY], [2 * 3600e3, 4]);
  assert.equal(mayTellNotRead([], T0), true);
  assert.equal(mayTellNotRead(undefined, T0), true);
  assert.equal(mayTellNotRead([T0 - NOT_READ_GAP_MS + 1], T0), false);
  assert.equal(mayTellNotRead([T0 - NOT_READ_GAP_MS], T0), true);
  const four = [3, 6, 9, 12].map(h => T0 - h * 3600e3);
  assert.equal(mayTellNotRead(four, T0), false);
  assert.equal(mayTellNotRead([...four.slice(0, 3), T0 - DAY_MS], T0), true, 'one a day old does not count');
  assert.equal(mayTellNotRead([null, 'x', NaN], T0), true);
});

test('the kept state: tellings of the last day only, nothing odd, and no field when there is none', () => {
  const read = raw => readLimitState(raw, T0);
  assert.deepEqual(read({ notRead: [T0 - 1, T0 - DAY_MS, T0 + 1, 'x', null] }).notRead, [T0 - 1]);
  for (const raw of [null, {}, { notRead: 'x' }, { notRead: [T0 - DAY_MS] }]) assert.equal('notRead' in read(raw), false);
  assert.deepEqual(read({ owed: { [NOT_READ_KEY]: { passes: 1, missed: ['ab'], at: T0 - 1 }, 'usage:no-session': { passes: 1, missed: ['ab'], at: T0 - 1 } } }).owed, { [NOT_READ_KEY]: { passes: 1, missed: ['ab'], at: T0 - 1 } });
});

// ---- the whole way: the poll, the pass that follows it, what is sent ----

// \`run('gFFg')\`: one poll each five minutes, g a good one and F a failed one, each
// followed by the notifier's pass as server.mjs registers it.
function rig({ devices = async () => ({ tried: 1, reached: 1, missed: [] }), alert = async () => ({ sent: true }) } = {}) {
  const h = { now: T0, store: {}, devices: [], alerts: [], out: null, logs: [] };
  const realNow = Date.now;
  let good = true;
  const boot = () => {
    h.cache = createCache();
    h.registry = createRegistry(h.cache, { setInterval: () => 0, clearInterval: () => {} }, { log: () => {}, clock: () => h.now });
    h.registry.register('usage', async () => { if (!good) throw new Error('/usage: odd words'); return PANEL; }, POLL, { then: 'notifier', thenAfterFailure: true });
    h.registry.register('notifier', async () => {
      h.out = await runNotifier({
        snapshot: h.cache.snapshot(h.now), config: {}, now: h.now, log: l => h.logs.push(l),
        readSent: async () => h.store, writeSent: async next => { h.store = JSON.parse(JSON.stringify(next)); },
        send: entrySender({
          log: l => h.logs.push(l),
          alert: async e => { h.alerts.push([h.now, e.message]); return alert(e); },
          devices: async (body, opts) => { h.devices.push([h.now, body, opts.only]); return devices(h); }
        })
      });
      return h.out;
    }, 60 * MIN);
  };
  boot();
  h.boot = boot;
  h.run = async pattern => {
    for (const p of pattern) {
      good = p === 'g';
      Date.now = () => h.now;
      try {
        await h.registry.runOnce('usage');
        for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
      } finally { Date.now = realNow; }
      h.now += POLL;
    }
  };
  h.minutes = () => h.alerts.map(([t]) => (t - T0) / MIN);
  return h;
}

test('one failed poll says nothing; the second in a row is told at once, to all three places, and an outage once', async () => {
  const h = rig();
  await h.run('gFgFg');
  assert.deepEqual([h.alerts, h.devices], [[], []]);
  await h.run('F');
  assert.equal(h.alerts.length, 0);
  await h.run('F');
  const at = h.now - POLL;
  assert.deepEqual(h.alerts, [[at, NOT_READ_TEXT]], 'by the pass that follows the failed poll, not the notifier\'s own tick');
  assert.deepEqual(h.devices, [[at, NOT_READ_TEXT, null]]);
  await h.run('F'.repeat(300));
  assert.equal(h.alerts.length, 1, 'a day of it: still one');
  assert.equal(h.devices.length, 1);
});

test('a restart of the server in the middle of an outage tells nothing twice', async () => {
  const h = rig();
  await h.run('gFF');
  assert.equal(h.alerts.length, 1);
  h.boot();
  await h.run('FFFF');
  assert.equal(h.alerts.length, 1);
  assert.ok(Object.hasOwn(h.store, NOT_READ_KEY));
  // The key is kept while the panel can't be read, and forgotten by the next reading.
  assert.deepEqual(prune({ [NOT_READ_KEY]: 1 }, [], observableSources({ usage: { status: 'unavailable' } })), { [NOT_READ_KEY]: 1 });
  await h.run('g');
  assert.equal(Object.hasOwn(h.store, NOT_READ_KEY), false);
  // Down from the first poll after a start, with nothing kept: told at the second.
  const cold = rig();
  await cold.run('FF');
  assert.equal(cold.alerts.length, 1);
});

test('a second outage within two hours waits for the cap: told once it has lasted that long, not at all when it ends first', async () => {
  const h = rig();
  await h.run('gFFFgFF');               // told at 10 min; down again from 25
  assert.deepEqual(h.minutes(), [10]);
  assert.equal(h.out.capped, 1);
  await h.run('g');
  await h.run('F'.repeat(24));          // down from 40 min on
  assert.deepEqual(h.minutes(), [10, 130], 'two hours after the first');
  assert.equal(h.devices.length, 2);
});

test('a reader that fails twice and recovers, all day long, is told four times', async () => {
  const h = rig();
  await h.run('gFF'.repeat(DAY_MS / POLL / 3));
  assert.equal(h.alerts.length, NOT_READ_DAILY);
  assert.equal(h.devices.length, NOT_READ_DAILY);
  const m = h.minutes();
  for (let i = 1; i < m.length; i++) assert.ok(m[i] - m[i - 1] >= NOT_READ_GAP_MS / MIN, m.join());
  await h.run('gFF'.repeat(4));
  assert.equal(h.alerts.length, NOT_READ_DAILY + 1, 'and once more when the first is a day old');
});

test('a device it missed is tried again, that one alone and a few times, with no second alert; the outage\'s end ends that', async () => {
  const h = rig({ devices: async () => ({ tried: 2, reached: 1, missed: ['ab12'] }) });
  await h.run('gFF');
  assert.equal(h.devices.length, 1);
  await h.run('F'.repeat(10));
  assert.deepEqual(h.devices.slice(1).map(d => d[2]), Array(DEVICE_RETRIES).fill(['ab12']));
  assert.ok(POLL >= DEVICE_RETRY_GAP_MS);
  assert.equal(h.alerts.length, 1);
  assert.equal(h.store[LIMIT_STATE].owed[NOT_READ_KEY], undefined);
  const over = rig({ devices: async () => ({ tried: 2, reached: 1, missed: ['ab12'] }) });
  await over.run('gFFggg');
  assert.equal(over.devices.length, 1, 'the readings are back: nothing more is said');
  assert.deepEqual(over.store[LIMIT_STATE].owed, {});
  assert.equal(over.store[LIMIT_STATE].notRead.length, 1, 'the telling is kept for the cap');
});

test('nothing landed anywhere: told by the next pass, and it counts toward the cap only then', async () => {
  let up = false;
  const h = rig({ devices: async () => { if (!up) throw new Error('down'); return { tried: 1, reached: 1, missed: [] }; }, alert: async () => ({ sent: up }) });
  await h.run('gFF');
  assert.equal(h.store[LIMIT_STATE]?.notRead, undefined);
  up = true;
  await h.run('FF');
  assert.deepEqual(h.minutes(), [10, 15]);
  assert.equal(h.store[LIMIT_STATE].notRead.length, 1);
});

// ---- the registry's option ----

test('thenAfterFailure is asked for: without it a failed run is followed by nothing, and a loop is refused all the same', async () => {
  const lines = [];
  const r = createRegistry(createCache(), undefined, { log: l => lines.push(l) });
  let after = 0;
  r.register('after', async () => { after++; }, POLL);
  const bad = async () => { throw new Error('no'); };
  r.register('plain', bad, POLL, { then: 'after' });
  r.register('odd', bad, POLL, { then: 'after', thenAfterFailure: 'yes' });
  r.register('asked', bad, POLL, { then: 'after', thenAfterFailure: true });
  r.register('self', bad, POLL, { then: 'self', thenAfterFailure: true });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  for (const [name, n] of [['plain', 0], ['odd', 0], ['self', 0], ['asked', 1]]) {
    await r.runOnce(name);
    await tick();
    assert.equal(after, n, name);
  }
  assert.ok(lines.some(l => /self then self would loop/.test(l)));
});
