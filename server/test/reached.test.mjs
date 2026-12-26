// How many alerts were sent to a device (lib/reached.mjs; docs/readme/discord-what-is-left.md). Every
// alert, name and time is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createReached, reachedOn, sumOf, SOURCES, RESULTS, SAME_MS, LATE_MS, SLACK_MS, GAP_MS, GAPS_MAX, REACHED_DAYS, MISSED_MAX, COUNT_MAX, REACHED_FILE_MAX_BYTES, ALWAYS, WRONG, NEWS } from '../lib/reached.mjs';
import { pushableFrom } from '../lib/push-alerts.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { alertKey, checkLocalAlert, createLocalAlerts, PUSH_PER_HOUR, PUSH_WAIT_MS } from '../lib/local-alerts.mjs';
import { INGEST_LOST_ALERT, startIngestSocket } from '../lib/ingest-socket.mjs';
import { createProjectAlerts, PROJECT_LIMITS } from '../lib/project-alerts.mjs';
import { entrySender } from '../collectors/notifier.mjs';
import { entryAlert, sendAlert } from '../notify.mjs';

const NOW = new Date(2031, 5, 18, 14).getTime(), MIN = 60e3, DAY = 24 * 3600e3;
const TITLE = 'The invented greenhouse is dark', BODY = 'Its lamp went out.';
function rig({ file = null, targets = [{ name: 'An iPhone' }] } = {}) {
  const r = { now: NOW, file, aside: 0, fails: false, logs: [], feeds: NOW, hears: () => true };
  r.store = {
    read: async () => structuredClone(r.file ?? {}), there: async () => r.file !== null, setAside: async () => { r.aside++; r.file = null; },
    write: async v => { if (r.fails) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); r.file = JSON.parse(JSON.stringify(v)); }
  };
  r.make = async () => { r.reached = createReached({ store: r.store, targets: () => targets, feeds: () => r.feeds, hears: () => r.hears(), now: () => r.now, log: l => r.logs.push(l) }); await r.reached.load(); return r; };
  r.nums = () => { const { off, since, whole, last, phone, gaps, stops, other, ...n } = r.reached.view(); return n; };
  // Time goes by with the server up: its timer signs every five minutes.
  r.wait = ms => { const end = r.now + ms; r.reached.ran(); while (r.now < end) { r.now = Math.min(end, r.now + 5 * MIN); r.reached.ran(); } };
  return r.make();
}
// `criticalNone` is what the test did not say of the critical ones.
const N = (o = {}) => ({ alerts: 0, sent: 0, ntfy: 0, held: 0, none: 0, critical: 0, criticalSent: 0, criticalNtfy: 0, criticalHeld: 0, criticalNone: (o.critical ?? 0) - (o.criticalSent ?? 0) - (o.criticalNtfy ?? 0) - (o.criticalHeld ?? 0), again: 0, late: 0, ...o });

// The real local alerts over a push that answers `took` of one device.
function local(r, { took = () => 1, ...opts } = {}) {
  let n = 0;
  const store = createLocalAlerts({ now: () => r.now, mono: () => r.now, log: () => {}, push: () => async () => { const t = await took(++n); return t === 'off' ? { tried: 0, reached: 0, off: true } : { tried: 1, reached: t }; }, onPushed: told => r.reached.landed(told.key, told.at), onOver: key => r.reached.cleared(key), ...opts });
  r.back = () => store.resolveDown(r.now);
  return (o = {}) => { const value = checkLocalAlert({ title: TITLE, body: BODY, ...o }).value; return r.reached.local(value, () => store.post(value)); };
}

test('a local alert: sent, held by a push limit, and to no device', async () => {
  const r = await rig(), post = local(r);
  r.reached.mark(NOW);
  const a = await post();
  assert.deepEqual([a.status, a.body.push, a.body.devices.reached], [200, 'on', 1], 'the answer is handed on as it was');
  assert.deepEqual(r.nums(), N({ alerts: 1, sent: 1 }));
  assert.equal((await post()).body.duplicate, true);
  assert.deepEqual(r.nums(), N({ alerts: 1, sent: 1 }), 'a duplicate is no second alert');
  for (let i = 0; i < PUSH_PER_HOUR; i++) await post({ title: `Another ${'abcdef'[i]}` });
  const v = r.reached.view();
  assert.ok(v.held >= 1 && v.sent + v.held === v.alerts && v.none === 0, JSON.stringify(v));
  assert.deepEqual([v.last.source, v.last.result, v.last.at, v.last.critical], ['mini', 'held', NOW, false]);

  const q = await rig(), none = local(q, { took: () => 0 });
  await none({ kind: 'jarvis-down' });
  assert.deepEqual(q.nums(), N({ alerts: 1, none: 1, critical: 1 }));
  assert.deepEqual(q.reached.view().last, { at: NOW, source: 'jarvis', critical: true, result: 'none' });
  for (const [opts, o] of [[{ took: () => 'off' }], [{ took: () => { throw new Error('x'); } }], [{ killed: () => true }], [{ push: () => null }]]) {
    const w = await rig(); await local(w, opts)(o);
    assert.deepEqual(w.nums(), N({ alerts: 1, none: 1 }), JSON.stringify(Object.keys(opts)));
  }
  const acked = await rig(); await local(acked, { isAcked: () => true })();
  assert.deepEqual(acked.nums(), N(), 'one he acknowledged is not sent on purpose');
});
test('past the intake (429) an alert was not sent, and says so', async () => {
  const r = await rig();
  await r.reached.local({ kind: 'other', severity: 'critical' }, async () => ({ status: 429, body: { key: 'k', shown: true } }));
  assert.deepEqual(r.nums(), N({ alerts: 1, held: 1, critical: 1, criticalHeld: 1 }));
});
test('tried again within the hour it is one alert, sent once a try works; later it was sent late', async () => {
  const r = await rig(), post = local(r, { took: n => (n >= 3 ? 1 : 0) });
  r.reached.mark(NOW);
  await post({ severity: 'critical' }); r.now += 15 * MIN; await post({ severity: 'critical' });
  assert.deepEqual(r.nums(), N({ alerts: 1, none: 1, critical: 1 }));
  r.now += 15 * MIN; await post({ severity: 'critical' });
  assert.deepEqual(r.nums(), N({ alerts: 1, sent: 1, critical: 1, criticalSent: 1 }));
  assert.equal(r.reached.view().last, null);
  await r.reached.settled();
  assert.deepEqual([r.file.missed, r.file.off.sums, Object.values(r.file.days)[0]], [[], { mini: { sent: 1 }, critical: { sent: 1 } }, { mini: { sent: 1 }, critical: { sent: 1 } }]);

  const late = await rig(), again = local(late, { took: n => (n >= 5 ? 1 : 0) });
  for (let i = 0; i < 5; i++) { await again(); late.now += 15 * MIN; }
  assert.deepEqual([late.nums(), late.reached.view().last], [N({ alerts: 1, sent: 1, late: 1 }), null], 'it came an hour late');
  late.wait(SAME_MS); await again();
  assert.deepEqual(late.nums(), N({ alerts: 2, sent: 2, late: 1 }), 'and then it is another alert');

  const apart = await rig(), never = local(apart, { took: () => 0 });
  await never(); apart.wait(LATE_MS); await never();
  assert.deepEqual(apart.nums(), N({ alerts: 2, none: 2 }), 'two hours with no try between them');
});
test('held back and sent more than an hour later: sent late, on the day it was raised, and never so for a critical one', async () => {
  // A script that tries once an hour, over the real limit: the two before it take the hour's pushes.
  const r = await rig(), post = local(r);
  till(r, at(18, 20)); await post({ title: 'One' }); await post({ title: 'Two' });
  r.wait(MIN); await post(); assert.equal(r.nums().held, 1); assert.equal(r.reached.proof(NOW).waits, true, 'until then it is a miss');
  r.wait(61 * MIN); assert.equal((await post()).body.push, 'on');
  assert.deepEqual([r.nums(), r.reached.view().last], [N({ alerts: 3, sent: 3, late: 1 }), null]);
  const { waits, miss, alerts, late } = r.reached.proof(NOW); assert.deepEqual([waits, miss, alerts, late], [false, null, 3, 1], 'and the days go on');
  await r.reached.settled(); assert.deepEqual([r.file.days['2031-06-18'], r.file.missed], [{ mini: { sent: 3 }, late: { sent: 1 } }, []]);
  await r.make(); assert.equal(r.reached.proof(NOW).late, 1, 'after a restart too');

  // Seven hours of tries, and on the next day.
  const q = await rig(), K = { source: 'mini', result: 'held', key: 'k' }; till(q, at(18, 19)); q.reached.note(K);
  for (let i = 0; i < 6; i++) { q.wait(65 * MIN); q.reached.note(K); }
  assert.deepEqual([q.nums(), q.reached.proof(NOW).miss.at], [N({ alerts: 1, held: 1 }), at(18, 19)]);
  q.reached.landed('k'); q.reached.landed('k'); await q.reached.settled(); assert.deepEqual([q.nums(), short(q), Object.keys(q.file.days)], [N({ alerts: 1, sent: 1, late: 1 }), [1, 1, 0, false, 0], ['2031-06-18']]);

  const later = async (o, wait, n) => { const x = await rig(); x.reached.note({ ...K, ...o }); x.wait(wait); x.reached.note({ ...K, result: 'sent', ...n }); return x.nums(); };
  assert.deepEqual(await later({}, LATE_MS - 1), N({ alerts: 1, sent: 1, late: 1 }));
  assert.deepEqual(await later({}, LATE_MS), N({ alerts: 2, sent: 1, held: 1 }), 'too long after its last try it is another');
  assert.deepEqual(await later({}, 70 * MIN, { result: 'ntfy' }), N({ alerts: 1, ntfy: 1, late: 1 }), 'late by ntfy');
  assert.deepEqual(await later({ result: 'ntfy' }, 50 * MIN), N({ alerts: 1, sent: 1 }));
  assert.deepEqual(await later({ result: 'ntfy' }, 70 * MIN), N({ alerts: 2, sent: 1, ntfy: 1 }), 'one that ntfy took was not missed');
  const t = await rig(); for (const [result, wait, critical] of [['ntfy', 40], ['ntfy', 40], ['sent', 0]]) { t.reached.note({ ...K, result, critical }); t.wait(wait * MIN); }
  assert.deepEqual(t.nums(), N({ alerts: 1, ntfy: 1 }), 'nor is it late when a device takes it too');
  const l = await rig(); l.reached.note(K); l.wait(70 * MIN); l.reached.note({ ...K, result: 'ntfy' }); l.reached.note({ ...K, result: 'sent', critical: true });
  assert.deepEqual(l.nums(), N({ alerts: 2, sent: 1, ntfy: 1, late: 1, critical: 1, criticalSent: 1 }), 'over once it was late');
  const p = await rig(); p.reached.note(K); p.wait(70 * MIN); p.reached.landed('k'); assert.deepEqual(p.nums(), N({ alerts: 1, sent: 1, late: 1 }), 'a slow push');
  assert.deepEqual(await later({ words: 'a' }, 70 * MIN, { words: 'b' }), N({ alerts: 2, sent: 1, held: 1 }), 'other words');
  assert.deepEqual(await later({ critical: true }, SAME_MS, { critical: true }), N({ alerts: 2, sent: 1, held: 1, critical: 2, criticalSent: 1, criticalHeld: 1 }), 'a critical one stays not sent');
  assert.deepEqual(await later({}, SAME_MS, { critical: true }), N({ alerts: 2, sent: 1, held: 1, critical: 1, criticalSent: 1 }), 'and one that became critical is another');
  const c = await rig(); c.reached.note({ ...K, critical: true }); for (let i = 0; i < 2; i++) { c.wait(40 * MIN); c.reached.note({ ...K, critical: true, result: i ? 'sent' : 'held' }); }
  assert.deepEqual([c.nums(), short(c)[3]], [N({ alerts: 1, held: 1, critical: 1, criticalHeld: 1 }), true], 'nor tried all the while');
});
test('a push still going at the answer turns to sent when a device takes it', async () => {
  const r = await rig();
  let go = null, fire = null;
  const post = local(r, { took: () => new Promise(ok => { go = ok; }), setTimer: (fn, ms) => { if (ms === PUSH_WAIT_MS) fire = fn; return null; }, clearTimer: () => {} });
  const p = post(); while (fire === null) await new Promise(ok => setImmediate(ok));
  fire();
  assert.equal((await p).body.push, 'pending');
  assert.deepEqual(r.nums(), N({ alerts: 1, none: 1 }));
  go(1); await new Promise(ok => setImmediate(ok));
  assert.deepEqual(r.nums(), N({ alerts: 1, sent: 1 }));
  r.reached.landed('local:other:never'); assert.deepEqual(r.nums(), N({ alerts: 1, sent: 1 }));
  // The same words again after that are another alert, sent or not.
  const { key } = (await p).body;
  r.reached.note({ source: 'mini', result: 'none', key });
  assert.deepEqual(r.nums(), N({ alerts: 2, sent: 1, none: 1 }));
  r.reached.landed(key, NOW - 1); assert.equal(r.nums().none, 1, 'a push begun before this one was another\'s');
  r.reached.landed(key); r.now += 2 * MIN; r.reached.note({ source: 'mini', result: 'sent', key });
  assert.deepEqual(r.nums(), N({ alerts: 3, sent: 3 }));
});
test('another alert of the same title hides no miss, and a warning that comes back critical is a critical one', async () => {
  const r = await rig(), post = local(r, { took: n => (n >= 2 ? 1 : 0) });
  await post(); r.now += MIN;
  await post({ body: 'Its door is open.' });
  assert.deepEqual(r.nums(), N({ alerts: 2, sent: 1, none: 1 }), 'the push told of before its answer is the second\'s own');
  assert.equal(r.reached.view().last.at, NOW);

  const up = await rig(), again = local(up, { took: n => (n >= 3 ? 1 : 0) });
  up.reached.mark(null); up.reached.mark(NOW);
  await again(); up.now += MIN; await again({ severity: 'critical' });
  assert.deepEqual([up.nums(), up.reached.view().last.critical], [N({ alerts: 1, none: 1, critical: 1 }), true]);
  up.now += MIN; await again();
  assert.deepEqual(up.nums(), N({ alerts: 1, sent: 1, critical: 1, criticalSent: 1 }), 'and stays one');
});

test('a project\'s alert: sent, over its limit, to nobody, and a duplicate', async () => {
  const r = await rig();
  let took = 1;
  const store = createProjectAlerts({ mono: () => r.now, log: () => {}, push: () => async () => ({ tried: 1, reached: took, took }) });
  const post = (ref, severity = 'warning') => { const v = { source: 'quill', name: 'Quill', title: 'The kiln is cold', severity, ref: String(ref).padStart(16, '0'), feed: true }; return r.reached.project(v, () => store.post(v)); };
  assert.deepEqual((await post(1)).devices, { tried: 1, reached: 1 });
  assert.equal((await post(1)).duplicate, true);
  took = 0; await post(2, 'critical');
  assert.deepEqual(r.nums(), N({ alerts: 2, sent: 1, none: 1, critical: 1 }));
  took = 1; await post(2, 'critical');
  assert.deepEqual(r.nums(), N({ alerts: 2, sent: 2, critical: 1, criticalSent: 1 }));
  const room = PROJECT_LIMITS.source[0].max - PROJECT_LIMITS.source[0].critical;
  for (let i = 0; i < room; i++) await post(10 + i);
  assert.ok(r.nums().held >= 1);
  assert.equal(r.reached.view().last.source, 'project');
});

test('a limit warning: its own push, the alert\'s copy, ntfy alone, and the later tries', async () => {
  const off = { discord: async () => ({ sent: false, skipped: true, kept: true }), switchedOff: () => true, log: () => {}, logError: () => {} };
  const one = async ({ push, ntfy = false, copy = false, entry = {} }) => {
    const r = await rig();
    let leg = push; r.leg = v => { leg = v; };
    const counter = o => r.reached.server(o);
    r.send = r.reached.limits(entrySender({ log: () => {}, devices: async () => leg, alert: entryAlert({ topic: null, logError: () => {}, send: a => sendAlert({ counter, ...a, ...off, ntfy: async () => ({ sent: ntfy }), devices: async () => ({ delivered: copy, push: 'on', tried: 1, reached: copy ? 1 : 0 }) }) }) }));
    r.entry = { keys: ['limit-step:Current session:80:-'], title: 'T', message: 'Claude session at 81%', devices: true, ...entry };
    r.out = await r.send(r.entry);
    return r;
  };
  const yes = { tried: 1, reached: 1, missed: [] }, no = { tried: 1, reached: 0, missed: ['ab'] };
  assert.deepEqual((await one({ push: yes })).nums(), N({ alerts: 1, sent: 1 }));
  assert.deepEqual((await one({ push: no, copy: true })).nums(), N({ alerts: 1, sent: 1 }), 'the copy, and one alert');
  assert.deepEqual((await one({ push: no, ntfy: true })).nums(), N({ alerts: 1, ntfy: 1 }));
  const r = await one({ push: no, entry: { message: 'Jarvis is at the session limit' } });
  assert.deepEqual(r.nums(), N({ alerts: 1, none: 1, critical: 1 }));
  assert.equal(r.reached.view().last.source, 'limit');
  r.now += 5 * MIN; r.leg(yes); await r.send({ ...r.entry, devicesOnly: true, only: ['ab'] });
  assert.deepEqual(r.nums(), N({ alerts: 1, sent: 1, critical: 1, criticalSent: 1 }));
  await r.send({ ...r.entry, devicesOnly: true, only: ['cd'] });
  assert.equal(r.nums().alerts, 1, 'a later try for one more device is no new alert');
  await r.send({ keys: [], message: 'Jarvis is back under the limit', devices: true, devicesOnly: true, only: null });
  assert.deepEqual(r.nums(), N({ alerts: 2, sent: 2, critical: 1, criticalSent: 1 }));
  // Any other alert of the notifier's is the server's own.
  await r.send({ keys: ['service:x'], title: 'T', message: 'A service is down' });
  assert.deepEqual([r.nums().alerts, r.reached.view().last.source], [3, 'server']);
});
test('the server\'s own: counted where the device leg ran, once however often it is tried, and never on Discord\'s account', async () => {
  const r = await rig();
  const send = o => sendAlert({ topic: null, title: TITLE, message: BODY, log: () => {}, logError: () => {}, counter: r.reached.server, ntfy: async () => ({ sent: false }), discord: async () => ({ sent: true }), switchedOff: () => true, devices: async () => ({ delivered: true }), ...o });
  await send({ switchedOff: () => false });
  await send({ covered: true });
  assert.deepEqual(r.nums(), N(), 'Discord on, or told by another push');
  await send();
  await send({ priority: 'high', ntfyTitle: NTFY.pairDevices, devices: async () => ({ delivered: false }), ntfy: async () => ({ sent: true }) });
  assert.deepEqual(r.nums(), N({ alerts: 2, sent: 1, ntfy: 1, critical: 1, criticalNtfy: 1 }));
  assert.equal(r.reached.view().last, null, 'ntfy took it');
  const bad = { logKey: 'tunnel:down', devices: async () => ({ delivered: false }) };
  await send(bad); await send(bad);
  assert.deepEqual(r.nums(), N({ alerts: 3, sent: 1, ntfy: 1, none: 1, critical: 1, criticalNtfy: 1 }));
  await send({ ...bad, ntfy: async () => ({ sent: true }) });
  assert.deepEqual(r.nums(), N({ alerts: 3, sent: 1, ntfy: 2, critical: 1, criticalNtfy: 1 }));
  const { critical, ntfy, criticalNtfy } = r.reached.proof(NOW); assert.deepEqual([critical, ntfy, criticalNtfy], [1, 2, 1]);
  assert.equal((await send({ counter: () => { throw new Error('x'); } })).sent, true, 'a count never fails an alert');
});
// The server's other titles: a wait, a number, a notice, or something smaller that is wrong. `limitFull` is
// counted by its own sender (limits), as critical. The acks', the board token's and the backup's test go
// another way and are not counted at all.
const ORDINARY = ['limitFull', 'credits', 'board', 'jobs', 'services', 'waiting', 'other', 'missedRuns', 'restartCard', 'restartNot', 'updateWaits', 'updatesByDayOff', 'ingestRefused', 'tunnel', 'cardWatch', 'chat',
  'boardTokenOff', 'boardTokenChanged', 'backupTest', 'ack', 'renew', 'ackPaused', 'verdictPaused'].map(k => NTFY[k]);
test('the server\'s own "Jarvis is down" is critical at any priority: over an hour late it stays a miss', async () => {
  const [entry] = pushableFrom([{ key: 'service:session:quill', kind: 'service', text: 'x' }]), down = async wait => {
    const r = await rig(); let up = false; till(r, at(18, 20));
    const send = entryAlert({ topic: null, notSent: new Set(), tried: new Map(), clock: () => r.now, send: o => { assert.equal(o.priority, undefined, 'sent as before'); return sendAlert({ ...o, log: () => {}, logError: () => {}, counter: r.reached.server, ntfy: async () => ({ sent: false }), discord: async () => ({ sent: false }), switchedOff: () => true, devices: async () => ({ delivered: up }) }); } });
    for (let t = 0; t < wait; t += 5) { await send(entry); r.wait(5 * MIN); }
    up = true; await send(entry); return r;
  };
  assert.equal(entry.ntfyTitle, NTFY.leadDown);
  const r = await down(70), { waits, miss } = r.reached.proof(NOW);
  assert.deepEqual([r.nums(), waits, miss], [N({ alerts: 1, none: 1, critical: 1 }), true, { at: at(18, 20), source: 'server', critical: true, result: 'none' }]);
  const soon = await down(30); assert.deepEqual([soon.nums(), short(soon)[2]], [N({ alerts: 1, sent: 1, critical: 1, criticalSent: 1 }), 1], 'one that comes counts as the critical one');
});
test('once its script cleared an alert, the next with the same words is another', async () => {
  const r = await rig(), post = local(r, { took: n => (n >= 2 ? 1 : 0) }); till(r, at(18, 20));
  const { key } = (await post()).body; r.wait(30 * MIN); r.reached.cleared('local:other:never'); r.reached.cleared(key); r.wait(45 * MIN); await post();
  assert.deepEqual([r.nums(), r.reached.proof(NOW).waits], [N({ alerts: 2, sent: 1, none: 1 }), true], 'nobody was told of the first');
  r.reached.landed(key); assert.equal(r.nums().none, 1, 'nor by a later push of the second');
  // Failed again after the clear: tried on, it is the second one that turns to sent.
  const K = { source: 'mini', result: 'held', key: 'k' }, two = await rig();
  two.reached.note(K); two.reached.cleared('k'); two.wait(MIN); two.reached.note(K); two.wait(MIN); two.reached.note({ ...K, result: 'sent' });
  assert.deepEqual([two.nums(), two.reached.view().last.at], [N({ alerts: 2, sent: 1, held: 1 }), NOW]);
  // Its own push that was still going at the clear did come, and one begun after it is no word of the first.
  const slow = async at => { const s = await rig(); s.reached.note(K); s.wait(MIN); s.reached.cleared('k'); s.wait(MIN); s.reached.cleared('k'); s.reached.landed('k', at); return s.nums(); };
  assert.deepEqual([await slow(NOW), (await slow(NOW + MIN)).held], [N({ alerts: 1, sent: 1 }), 1]);
  // Cleared while a post of it has no answer: a retry that arrives was the first one's, and one that does not is over.
  const during = async (before, took) => {
    const s = await rig(); let go; const answer = push => ({ status: 200, body: { key: KEY, push, devices: { reached: push === 'on' ? 1 : 0 } } }), value = { kind: 'other', title: TITLE, body: BODY };
    if (before) { await s.reached.local(value, async () => answer('capped')); s.wait(MIN); }
    const p = s.reached.local(value, () => new Promise(ok => { go = ok; })); s.wait(MIN); s.reached.cleared(KEY); go(answer(took)); await p;
    const first = s.nums(); s.wait(MIN); await s.reached.local(value, async () => answer('on')); return [first, s.nums()];
  }, KEY = alertKey('other', TITLE);
  assert.deepEqual(await during(true, 'on'), [N({ alerts: 1, sent: 1 }), N({ alerts: 2, sent: 2 })]);
  assert.deepEqual(await during(false, 'capped'), [N({ alerts: 1, held: 1 }), N({ alerts: 2, sent: 1, held: 1 })]);
  // Jarvis is back, by his own message or a script's word: the next "Jarvis is down" is another.
  for (const back of [(r, post) => post({ kind: 'jarvis-back', severity: 'info', title: 'Inventlead is back' }), r => r.back()]) {
    const d = await rig(); let up = 0; const say = local(d, { took: () => up }); await say({ kind: 'jarvis-down' });
    d.wait(20 * MIN); await back(d, say); up = 1; d.wait(30 * MIN); await say({ kind: 'jarvis-down' });
    const { criticalSent, criticalNone } = d.nums(); assert.deepEqual([criticalSent, criticalNone], [1, 1]);
  }
});
test('while no script\'s alert can get in there is no sign of the count: the day does not count, whatever else is sent', async () => {
  // The real watch of the ingest socket, over a file that goes.
  const r = await rig(); let there = true; const said = [], server = { once() {}, on() {} }, id = { dev: 1n, ino: 2n };
  const socket = startIngestSocket({ path: 'x', handler: null, listen: async () => ({ server, problems: [], identity: id }), lstatSync: () => { if (!there) throw new Error('x'); return { ...id, isSocket: () => true }; }, onOff: async (_, words) => { said.push(words); }, log: () => {}, logError: () => {} });
  r.hears = () => socket.check();
  r.reached.ran(); assert.deepEqual([said, socket.on], [[], false], 'asked before it is on: no alert, and it goes on starting'); await socket.done;
  till(r, at(19, 10)); assert.deepEqual([short(r), said], [[1, 0, 0, false, 0], []], 'a good socket stays on, however often it is asked');
  there = false; r.wait(5 * MIN); assert.deepEqual([said, r.reached.proof(NOW).lost], [[INGEST_LOST_ALERT], 0], 'noticed by the count\'s own look');
  for (let i = 0; i < 12; i++) { r.wait(5 * MIN); r.reached.note({ source: 'server', critical: true, result: 'sent' }); }
  const p = r.reached.proof(NOW); assert.deepEqual([p.clean, p.critical, p.lost, p.today, p.stop, said.length], [1, 0, 1, true, { from: at(19, 10), to: r.now }, 1], 'the server\'s own alerts are no sign');
  // Mended by a restart, two days on.
  till(r, at(21, 9)); await r.reached.settled(); r.hears = () => { throw new Error('not made yet'); }; await r.make(); r.hears = () => true;
  till(r, at(22, 9)); const q = r.reached.proof(NOW); assert.deepEqual([q.clean, q.critical, q.lost, q.stop], [1, 0, 3, { from: at(19, 10), to: at(21, 9) }]);
});
test('of the server\'s own only one that says something is wrong is critical: not the switch\'s own, nor a release\'s', async () => {
  const critical = async o => { const r = await rig(); await sendAlert({ topic: null, title: TITLE, message: BODY, priority: 'high', log: () => {}, logError: () => {}, counter: r.reached.server, ntfy: async () => ({ sent: false }), discord: async () => ({ sent: false }), switchedOff: () => true, devices: async () => ({ delivered: true }), ...o }); assert.equal(r.nums().sent, 1); return r.reached.proof(NOW).critical; };
  for (const ntfyTitle of WRONG) { assert.equal(await critical({ ntfyTitle }), 1, ntfyTitle); assert.equal(await critical({ ntfyTitle, priority: 'default' }), 0, ntfyTitle); }
  for (const ntfyTitle of ALWAYS) for (const priority of ['default', 'high']) assert.equal(await critical({ ntfyTitle, priority }), 1, ntfyTitle);
  for (const ntfyTitle of [...NEWS, ...ORDINARY, null, 'A title nobody knows']) assert.equal(await critical({ ntfyTitle }), 0, String(ntfyTitle));
  // Every title there is, in one list and only one: a new one is decided on here.
  assert.deepEqual([...ALWAYS, ...WRONG, ...NEWS, ...ORDINARY].sort(), Object.values(NTFY).sort());
  assert.deepEqual([ALWAYS.includes(NTFY.leadDown), NEWS.includes(NTFY.discordOff), NEWS.includes(NTFY.release)], [true, true, true]);
  // Every place that sends at high, so that a new one is decided on. (The backup's test goes to a topic of its own.)
  const files = (await readdir(new URL('..', import.meta.url), { recursive: true })).filter(f => f.endsWith('.mjs') && !/^(test|node_modules)\//.test(f)), found = {};
  for (const f of files) { const n = (await readFile(new URL(`../${f}`, import.meta.url), 'utf8')).match(/priority: ['"](high|urgent|max)['"]/g)?.length; if (n) found[f] = n; }
  assert.deepEqual(found, { 'lib/backup-topic.mjs': 1, 'lib/heal-missed.mjs': 1, 'lib/heal-restart.mjs': 1, 'server.mjs': 5 });
});
test('a repeat is counted for an alert that a device took again, and for nothing else', async () => {
  const r = await rig();
  assert.deepEqual(await r.reached.resent('alert', Promise.resolve({ tried: 1, reached: 1 })), { tried: 1, reached: 1 });
  await r.reached.resent('alert', Promise.resolve({ tried: 1, reached: 0 }));
  await r.reached.resent('chat', Promise.resolve({ tried: 1, reached: 1 }));
  await assert.rejects(r.reached.resent('alert', Promise.reject(new Error('x'))));
  assert.deepEqual(r.nums(), N({ again: 1 }));
});

test('since the switch: from zero, whole, gone when Discord is back, and new with a new switch day', async () => {
  const r = await rig(), post = local(r);
  await post();
  assert.deepEqual([r.reached.view().off, r.nums().alerts], [false, 1]);
  r.reached.mark(null); r.reached.mark(NOW);
  assert.deepEqual([r.reached.view().off, r.reached.view().whole, r.reached.view().since, r.nums()], [true, true, NOW, N()]);
  r.wait(2 * SAME_MS); await post(); r.reached.mark(NOW);
  assert.equal(r.nums().alerts, 1);
  await r.reached.settled(); await r.make();
  r.reached.mark(NOW);
  assert.deepEqual([r.reached.view().whole, r.nums().alerts], [true, 1], 'across a restart');
  r.reached.mark(null); assert.equal(r.reached.view().off, false);
  r.wait(DAY); r.reached.mark(r.now);
  assert.deepEqual([r.reached.view().whole, r.nums().alerts], [true, 0]);
});

// ---- the days before the switch ----

const SENT = { source: 'mini', result: 'sent' }, LOST = { source: 'jarvis', critical: true, result: 'none' };
const at = (d, h = 0, m = 0) => new Date(2031, 5, d, h, m).getTime(); // NOW is June 18, 14:00
const till = (r, when) => r.wait(when - r.now);
const short = (r, since = NOW) => { const p = r.reached.proof(since); return [p.clean, p.alerts, p.critical, p.waits, p.lost]; };
test('the seven days: each counts when it is over, the first is the one the feeds left on', async () => {
  const r = await rig();
  assert.deepEqual(r.reached.proof(NOW), { clean: 0, alerts: 0, critical: 0, ntfy: 0, criticalNtfy: 0, late: 0, waits: false, miss: null, lost: 0, stop: null, today: false });
  r.reached.note(SENT); r.reached.note({ ...LOST, result: 'ntfy' });
  assert.deepEqual([short(r), r.reached.proof(NOW).ntfy], [[0, 2, 1, false, 0], 1], 'by ntfy alone is sent too');
  till(r, at(18, 23, 55)); assert.equal(short(r)[0], 0);
  till(r, at(19)); assert.equal(short(r)[0], 1);
  await r.reached.settled(); await r.make(); // an update
  till(r, at(24, 23, 55)); assert.equal(short(r)[0], 6);
  till(r, at(25)); assert.deepEqual(short(r), [7, 2, 1, false, 0]);
  for (const since of [null, undefined, NaN, 0, r.now + 1]) assert.equal(r.reached.proof(since), null, String(since));
  assert.equal(createReached({ store: null }).proof(NOW), null, 'no count is no proof');
  r.reached.mark(null); assert.equal(short(r, at(24, 9))[0], 1, 'the feeds put back and moved again: from there');
});
test('a day the count did not run the whole of does not count, and another takes its place', async () => {
  const r = await rig(); r.reached.note(SENT);
  till(r, at(19, 23)); r.now = at(20, 7);
  // Seen before any look of the timer's, and the same after it.
  for (let i = 0; i < 2; i++) { const p = r.reached.proof(NOW); assert.deepEqual([p.clean, p.lost, p.today, p.stop], [1, 2, true, { from: at(19, 23), to: at(20, 7) }]); r.reached.ran(); }
  await r.reached.settled(); await r.make();
  till(r, at(21, 9)); assert.deepEqual([short(r), r.reached.proof(NOW).today], [[1, 1, 0, false, 2], false]);
  till(r, at(27)); assert.equal(short(r)[0], 7);
  // A doubt with no times, on a day that has one already, adds nothing.
  const q = await rig(); for (let i = 0; i < 3; i++) await q.reached.local(null, async () => ({ status: 200, body: {} }));
  await q.reached.settled(); assert.deepEqual([q.file.doubts, short(q)[4]], [[{ from: NOW, to: NOW }], 1]);
});
test('an alert that was not sent begins the days anew tomorrow, also when the count stops later that day', async () => {
  const r = await rig(); r.reached.note(SENT); till(r, at(20, 10));
  assert.equal(short(r)[0], 2);
  r.reached.note(LOST); r.reached.note({ source: 'mini', result: 'held' });
  const miss = { at: at(20, 10), source: 'jarvis', critical: true, result: 'none' };
  assert.deepEqual([short(r), r.reached.proof(NOW).miss], [[0, 0, 0, true, 0], miss], 'the critical one of that day is named');
  r.now = at(20, 12); r.reached.ran();
  assert.deepEqual([short(r), r.reached.proof(NOW).miss], [[0, 0, 0, true, 0], miss]);
  await r.reached.settled(); await r.make();
  till(r, at(21, 9)); r.reached.note(SENT); assert.deepEqual([short(r), r.reached.proof(NOW).miss], [[0, 1, 0, false, 0], miss]);
  till(r, at(28)); assert.equal(short(r)[0], 7);
  // Sent after all within the hour: nothing was lost.
  const q = await rig(); till(q, at(20, 10)); q.reached.note({ ...LOST, key: 'k' }); assert.equal(short(q)[3], true);
  q.wait(10 * MIN); q.reached.landed('k'); assert.deepEqual(short(q), [2, 1, 1, false, 0]);
  // One from before the feeds left is none of theirs.
  const b = await rig(); b.reached.note(LOST); b.wait(MIN); assert.equal(short(b, NOW + 1)[3], false);
});
test('the first day\'s numbers begin when the feeds left, not at midnight', async () => {
  const r = await rig(); r.feeds = null; r.now = at(18, 9); await r.make(); r.reached.note(SENT); r.reached.note(SENT); r.reached.note(LOST);
  till(r, NOW); r.feeds = NOW; assert.deepEqual(short(r), [0, 0, 0, false, 0], 'of that morning neither what was sent nor what was not');
  r.wait(MIN); r.reached.note(SENT); assert.deepEqual([short(r), r.nums().sent], [[0, 1, 0, false, 0], 3]);
  await r.reached.settled(); await r.make(); r.feeds = null; r.reached.note(SENT); r.feeds = NOW; // the switch not read yet
  r.reached.note({ source: 'jarvis', critical: true, result: 'sent' }); assert.deepEqual(short(r), [0, 2, 1, false, 0], 'across a restart');
  till(r, at(19, 8)); r.reached.note(SENT); assert.deepEqual(short(r), [1, 3, 1, false, 0], 'the next days are whole');
  await r.reached.settled(); assert.deepEqual(r.file.left, { at: NOW, sums: { mini: { sent: 1 }, jarvis: { sent: 1 }, critical: { sent: 1 } } });
  // Put back and moved again on the same day: from there.
  r.feeds = r.now; r.wait(MIN); r.reached.note(SENT); assert.deepEqual(short(r, r.feeds), [0, 1, 0, false, 0]);
  // A file that has no such numbers, and one whose numbers are not ones.
  await r.reached.settled(); const { left, ...old } = r.file, bare = await rig({ file: old }); bare.now = r.now; assert.deepEqual([bare.aside, short(bare, r.feeds)[1]], [0, 0]);
  for (const bad of [null, {}, { at: 'x', sums: {} }, { at: NOW, sums: { mini: 3 } }]) assert.equal((await rig({ file: { ...old, ran: NOW, left: bad } })).aside, 1, JSON.stringify(bad));
  const deaf = createReached({ store: r.store, now: () => NOW, feeds: () => { throw new Error('x'); }, log: () => {} }); deaf.note(SENT); assert.equal(deaf.view().sent, 1, 'a switch that can\'t be read takes no alert\'s count');
});
test('a day whose own numbers hold a miss is never clean, also when the list of misses is full', async () => {
  const burst = r => { for (let i = 0; i < MISSED_MAX; i++) r.reached.note({ source: 'mini', result: 'none', key: `b${i}` }); r.wait(MIN); for (let i = 0; i < MISSED_MAX; i++) r.reached.landed(`b${i}`); };
  const r = await rig(); till(r, at(20, 10)); r.reached.note(LOST); till(r, at(27, 10)); burst(r); await r.reached.settled();
  assert.deepEqual([r.file.missed, short(r)], [[], [6, MISSED_MAX, 0, false, 0]], 'the 20th is out of the list and still counts');
  assert.deepEqual(r.reached.proof(NOW).miss, { at: null, source: null, critical: true, result: null }, 'when it was is not known any more');
  await r.make(); assert.equal(short(r)[0], 6, 'after a restart too'); till(r, at(28)); assert.equal(short(r)[0], 7);
  const b = await rig(); b.feeds = null; b.reached.note(LOST); till(b, at(19, 9)); b.feeds = b.now; b.reached.note(SENT);
  assert.deepEqual([short(b, b.feeds), b.reached.proof(b.feeds).miss], [[0, 1, 0, false, 0], null], 'one from the day before the feeds left is none of theirs');
  // On the first day the same, from when the feeds left.
  const d = await rig(); d.reached.note({ source: 'mini', result: 'held' }); d.wait(MIN); burst(d);
  assert.deepEqual([short(d)[3], d.reached.proof(NOW).miss.critical, d.reached.view().last], [true, false, null]);
});
test('a count newer than the feeds\' switch begins the day after its own first, whatever its file was', async () => {
  const p = r => { const v = r.reached.proof(NOW - 2 * DAY); return [v.waits, v.miss, v.clean]; };
  const r = await rig(); assert.deepEqual(p(r), [true, null, 0]);
  till(r, at(20, 1)); assert.deepEqual(p(r), [false, null, 1]);
  const bad = await rig({ file: { v: 9 } }); assert.deepEqual(p(bad), [true, null, 0], 'set aside');
  // From before these fields: what it began with, and a doubt it had moves that.
  const old = { v: 1, started: NOW - DAY, ran: NOW - MIN, off: null, days: {}, missed: [] };
  const o = await rig({ file: old }); assert.deepEqual([p(o), o.aside], [[false, null, 0], 0]);
  await o.reached.ran(); await o.reached.settled(); assert.deepEqual([o.file.first, o.file.doubts], [NOW - DAY, []]);
  for (const over of [{ first: 'x', doubts: [] }, { first: NOW }, { doubts: [] }, { first: NOW, doubts: [{ from: 2, to: 1 }] }, { first: NOW, doubts: [{ from: 'x', to: 1 }] }, { first: NOW, doubts: Array(REACHED_DAYS + 1).fill({ from: 1, to: 1 }) }]) assert.equal((await rig({ file: { ...old, ...over } })).aside, 1, JSON.stringify(over).slice(0, 60));
});
test('a clock that was ahead leaves nothing in the future, and the doubts have a bound', async () => {
  const r = await rig(); r.now = at(30, 9); r.reached.ran(); r.reached.note(LOST);
  r.now = at(18, 15); r.reached.ran(); await r.reached.settled();
  assert.deepEqual([r.reached.proof(NOW).miss.at, r.file.doubts.every(d => d.to <= r.now), Object.keys(r.file.days)], [r.now, true, []]);
  till(r, at(26)); assert.deepEqual(short(r), [7, 0, 0, false, 0]);
  // A count that began while the clock was ahead.
  const early = await rig({ file: { v: 1, started: at(30), first: at(30), ran: at(30), off: null, days: {}, missed: [], doubts: [] } });
  assert.equal(early.aside, 0); till(early, at(20, 1)); assert.deepEqual(short(early), [1, 0, 0, false, 1], 'the day it was put right is lost, and no more');
  const q = await rig(); for (let i = 0; i < REACHED_DAYS + 9; i++) { q.now += DAY; q.reached.ran(); }
  await q.reached.settled(); assert.deepEqual([q.file.doubts.length, q.file.first > NOW, (await q.make(), q.aside)], [REACHED_DAYS, true, 0]);
  assert.equal(short(q)[0], 0);
});
test('one held back that goes just after a stop before the switch is counted under its own name', async () => {
  const r = await rig(); r.reached.note({ source: 'jarvis', result: 'held', critical: true, key: 'k' });
  r.now += GAP_MS + MIN; r.reached.landed('k'); await r.reached.settled();
  assert.deepEqual([r.nums(), r.file.days], [N({ alerts: 1, sent: 1, critical: 1, criticalSent: 1 }), { '2031-06-18': { jarvis: { sent: 1 }, critical: { sent: 1 } } }]);
});
test('after a sleep an open page is not told "all" before the timer looks', async () => {
  const r = await counting(); r.now += GAP_MS; assert.equal(whole(r), true);
  r.now += 1; assert.equal(whole(r), false);
  const before = await rig(); before.now += 2 * GAP_MS; assert.equal(whole(before), true, 'before the switch it is no claim');
});
test('the count began after the switch, or its file was damaged or lost: never whole', async () => {
  const at = async (when, seenOn = true) => { const r = await rig(); if (seenOn) r.reached.mark(null); r.reached.mark(when); return r.reached.view().whole; };
  assert.deepEqual([await at(NOW - SLACK_MS - 1), await at(NOW - SLACK_MS), await at(NOW, false)], [false, true, false], 'late, in time, and never seen with Discord on');
  const good = { v: 1, started: NOW - DAY, ran: NOW - MIN, off: { at: NOW - 5, whole: true, gaps: [], stops: 0, other: false, sums: { mini: { sent: 2 } } }, days: { '2031-06-18': { mini: { sent: 2 } } }, missed: [] };
  const ok = await rig({ file: good }); assert.deepEqual([ok.nums().sent, ok.aside], [2, 0]);
  const M = { at: NOW, source: 'mini', critical: false, result: 'none' };
  for (const [why, over] of Object.entries({
    version: { v: 2 }, started: { started: 'x' }, days: { days: [] }, day: { days: { x: {} } }, bucket: { days: { '2031-06-18': { mini: 3 } } }, number: { days: { '2031-06-18': { mini: { sent: -1 } } } },
    big: { days: { '2031-06-18': { mini: { sent: COUNT_MAX + 1 } } } }, off: { off: { at: NOW } }, sums: { off: { ...good.off, sums: { again: 'x' } } }, gaps: { off: { ...good.off, gaps: undefined } },
    turned: { off: { ...good.off, stops: 1, gaps: [{ from: NOW, to: NOW - 1 }] } }, many: { off: { ...good.off, stops: 9, gaps: Array(GAPS_MAX + 1).fill({ from: 1, to: 2 }) } }, few: { off: { ...good.off, gaps: [{ from: 1, to: 2 }] } }, why: { off: { ...good.off, other: 1 } }, missed: { missed: [{ ...M, result: 'sent' }] }, none: { missed: undefined }
  })) {
    const r = await rig({ file: { ...good, ...over } });
    assert.equal(r.aside, 1, why);
    r.reached.mark(NOW - 5);
    assert.deepEqual([r.reached.view().whole, r.nums().alerts], [false, 0], `${why}: not whole, though the switch was a moment ago`);
    // Back on and off again with a count that works: whole.
    r.reached.mark(null); r.reached.mark(NOW); assert.equal(r.reached.view().whole, true, why);
  }
  // Damaged while Discord was on, and found so by the first look: the switch day after it is whole.
  assert.match((await rig({ file: { v: 9 } })).logs[0], /set aside/);
});
// A count since the switch with one alert sent, saved.
async function counting() {
  const r = await rig();
  r.reached.mark(null); r.reached.mark(NOW); r.reached.note({ source: 'mini', result: 'sent' });
  await r.reached.settled();
  assert.deepEqual([r.reached.view().whole, r.file.ran], [true, NOW]);
  return r;
}
const whole = r => r.reached.view().whole;
test('a stretch when the count did not run: an update changes nothing, a night or some days end "all" for good', async () => {
  const r = await counting();
  r.now += 5 * MIN; r.reached.ran(); await r.reached.settled();
  assert.equal(r.file.ran, r.now, 'its sign is written with no alert to count');
  r.now += MIN; await r.make(); r.reached.ran(); r.reached.mark(NOW); await r.reached.settled();
  assert.equal(whole(r), true, 'an update');
  r.now += GAP_MS; await r.make();
  assert.equal(whole(r), true, 'just within');
  for (const [why, by] of [['a night', 9 * 3600e3], ['just past', GAP_MS + 1], ['a clock put back', -GAP_MS - 1]]) {
    const n = await counting(); n.now += by; await n.make(); n.reached.ran(); n.reached.mark(NOW);
    assert.deepEqual([whole(n), n.nums().sent], [false, 1], why);
    await n.reached.settled(); n.now += MIN; await n.make(); n.reached.mark(NOW);
    assert.equal(whole(n), false, `${why}: it does not come back`);
    n.reached.mark(null); n.reached.mark(n.now); assert.equal(whole(n), true, `${why}: until a new switch day`);
  }
  const old = await counting(); delete old.file.ran; await old.make(); assert.equal(whole(old), false, 'a file that does not say');
  // The same with the server up: its timer stood still, or the clock jumped.
  assert.equal(GAP_MS, 15 * MIN);
  const still = await counting(); for (let i = 0; i < 3; i++) { still.now += GAP_MS; still.reached.ran(); assert.equal(whole(still), true); }
  still.now += GAP_MS + 1; still.reached.ran(); assert.equal(whole(still), false);
});
test('the first few stops are kept with their times, across restarts, and any other doubt is told apart', async () => {
  const why = r => { const { gaps, stops, other } = r.reached.view(); return [gaps.map(g => [(g.from - NOW) / MIN, (g.to - NOW) / MIN]), stops, other]; };
  const r = await counting();
  assert.deepEqual(why(r), [[], 0, false]);
  r.now += 20 * MIN; await r.make(); r.reached.ran(); r.reached.mark(NOW);
  assert.deepEqual([whole(r), why(r)], [false, [[[0, 20]], 1, false]], 'a reboot of twenty minutes, once');
  for (let i = 0; i < GAPS_MAX; i++) { r.wait(10 * MIN); r.now += 30 * MIN; r.reached.ran(); }
  assert.deepEqual(why(r), [[[0, 20], [30, 60], [70, 100]], 4, false]);
  await r.reached.settled(); await r.make();
  assert.deepEqual(why(r)[1], 4, 'kept');
  await r.reached.local(null, async () => ({ status: 200, body: {} }));
  assert.deepEqual(why(r).slice(1), [4, true]);
  const back = await counting(); back.now -= 9 * 3600e3; back.reached.ran();
  assert.deepEqual(why(back), [[], 0, true], 'a clock put back has no times to show');
  const late = await rig(); late.reached.mark(NOW); assert.deepEqual(why(late), [[], 0, true]);
  late.reached.mark(null); late.reached.mark(NOW + 1); assert.deepEqual(why(late), [[], 0, false], 'and a new switch day begins with none');
});
test('an alert that comes before the timer\'s look does not hide the stop', async () => {
  for (const act of [r => r.reached.note({ source: 'mini', result: 'sent' }), r => r.reached.resent('alert', Promise.resolve({ reached: 1 }))]) {
    const r = await counting(); r.now += GAP_MS + 1; await act(r); await r.reached.settled(); r.now += MIN; await r.make();
    assert.deepEqual([whole(r), r.reached.view().stops], [false, 1]);
  }
  // Nor does the switch being looked at, by an open page: that writes the old sign.
  const q = await rig(); q.reached.mark(null); q.now += GAP_MS + 1; q.reached.mark(q.now); await q.reached.settled();
  assert.equal(q.file.ran, NOW);
  q.reached.ran(); assert.equal(whole(q), false);
});
test('an alert\'s call that throws is a doubt, and is thrown on', async () => {
  const boom = async () => { throw Object.assign(new Error('its own words'), { code: 'EBOOM' }); };
  for (const call of [r => r.reached.local({ kind: 'other', title: 'x' }, boom), r => r.reached.project({ source: 'quill', ref: 'a' }, boom), r => r.reached.limits(boom)({ devices: true, message: 'x' })]) {
    const r = await counting();
    await assert.rejects(call(r), /its own words/);
    assert.deepEqual([whole(r), r.reached.view().other, r.nums().sent, r.logs], [false, true, 1, ['reached: an alert could not be counted (EBOOM)']]);
  }
  const logs = [], none = createReached({ store: null, log: l => logs.push(l) });
  await assert.rejects(none.project({}, boom), /its own words/); assert.deepEqual(logs, []);
});
test('one held back that goes over an hour after its last try stays not sent, and leaves no entry with no name', async () => {
  const r = await rig(); r.reached.mark(null); r.reached.mark(NOW);
  r.reached.note({ source: 'jarvis', result: 'held', critical: true, key: 'k' });
  r.wait(SAME_MS); r.reached.landed('k'); await r.reached.settled();
  assert.deepEqual([r.nums(), r.file.off.sums], [N({ alerts: 1, held: 1, critical: 1, criticalHeld: 1 }), { jarvis: { held: 1 }, critical: { held: 1 } }]);
  const q = await rig(); q.reached.note({ source: 'jarvis', result: 'held', critical: true, key: 'k' });
  q.wait(SAME_MS - 1); q.reached.landed('k');
  assert.deepEqual(q.nums(), N({ alerts: 1, sent: 1, critical: 1, criticalSent: 1 }));
});
test('before the switch, one still failing across a stop is counted in the days that begin', async () => {
  const r = await rig(); r.reached.mark(null);
  r.reached.note({ source: 'server', result: 'none', key: 'k' });
  r.now += 20 * MIN; r.reached.note({ source: 'server', result: 'none', key: 'k' });
  assert.deepEqual(r.nums(), N({ alerts: 1, none: 1 }));
  const off = await counting(); off.reached.note({ source: 'server', result: 'none', key: 'k' });
  off.now += 20 * MIN; off.reached.note({ source: 'server', result: 'sent', key: 'k' });
  assert.deepEqual(off.nums(), N({ alerts: 2, sent: 2 }), 'since the switch it is still the one it was');
});
test('before the switch such a stretch begins the days anew', async () => {
  const r = await rig(); r.reached.mark(null); r.reached.note({ source: 'mini', result: 'sent' }); await r.reached.settled();
  r.now += MIN; await r.make(); assert.deepEqual([r.reached.view().since, r.nums().alerts], [NOW, 1]);
  r.now += 3 * 3600e3; await r.make();
  assert.deepEqual([r.reached.view().since, r.nums().alerts], [r.now, 0], 'the same day\'s earlier part is out too');
  r.reached.mark(null); r.reached.mark(r.now); assert.equal(whole(r), true, 'the switch after it is a real one');
  const q = await rig(); q.reached.mark(null); q.reached.note({ source: 'mini', result: 'sent' }); await q.reached.settled();
  q.now += MIN; await q.make(); q.reached.mark(q.now); assert.equal(whole(q), true, 'and so is one made during an update');
});
test('a switch day lost or moved is not a new one: never whole, whatever the file says', async () => {
  const r = await counting(); r.reached.note({ source: 'mini', result: 'none' }); await r.reached.settled();
  r.now += MIN; await r.make(); r.reached.ran(); r.reached.mark(r.now);
  assert.deepEqual([whole(r), r.reached.view().since], [false, r.now], 'after a restart');
  const up = await counting(); up.now += MIN; up.reached.mark(up.now); assert.equal(whole(up), false, 'and with the server up');
});
test('a refused write and then a restart: the old file is not taken for the whole', async () => {
  const r = await counting(); r.fails = true;
  r.reached.note({ source: 'mini', result: 'none' }); await r.reached.settled();
  assert.deepEqual([r.file, r.aside, whole(r), r.nums().none], [null, 1, true, 1], 'in memory it is all there');
  r.fails = false; r.now += MIN; await r.make(); r.reached.mark(NOW);
  assert.equal(whole(r), false);
  const back = await counting(); back.fails = true; back.reached.note({ source: 'mini', result: 'none' }); await back.reached.settled();
  back.fails = false; back.now += MIN; back.reached.ran(); await back.reached.settled(); await back.make(); back.reached.mark(NOW);
  assert.deepEqual([whole(back), back.nums().none], [true, 1], 'written again before the restart');
});
test('an alert that could not be counted ends "all"', async () => {
  const r = await counting();
  await r.reached.local(null, async () => ({ status: 200, body: { push: 'on' } }));
  assert.equal(whole(r), false);
  await r.reached.settled(); assert.equal(r.file.off.whole, false);
});
test('an alert that was failing at the switch and goes on failing is counted after it too', async () => {
  const r = await rig(); r.reached.mark(null);
  r.reached.note({ source: 'server', result: 'none', key: 'server x' }); r.now += MIN; r.reached.mark(r.now);
  r.reached.note({ source: 'server', result: 'none', key: 'server x' });
  assert.deepEqual(r.nums(), N({ alerts: 1, none: 1 }));
});
test('a name from a newer server is skipped, and the rest counts', async () => {
  const r = await rig({ file: { v: 1, started: NOW - DAY, ran: NOW, off: null, days: { '2031-06-18': { mini: { sent: 2, later: 4 }, kite: { sent: 9 } } }, missed: [{ at: NOW, source: 'kite', critical: false, result: 'none' }] } });
  assert.deepEqual([r.nums(), r.reached.view().last, r.aside], [N({ alerts: 2, sent: 2 }), null, 0]);
  r.reached.note({ source: 'limit', result: 'sent' }); await r.reached.settled();
  assert.deepEqual([r.file.days, r.file.missed], [{ '2031-06-18': { mini: { sent: 2 }, limit: { sent: 1 } } }, []]);
});
test('before the switch: the last 14 days, or since the count began', async () => {
  const day = (m, d) => `2031-0${m}-${String(d).padStart(2, '0')}`;
  const r = await rig({ file: { v: 1, started: NOW - 40 * DAY, ran: NOW, off: null, days: { [day(6, 4)]: { mini: { sent: 1 } }, [day(6, 5)]: { mini: { sent: 2 } }, [day(6, 18)]: { limit: { none: 4 } } }, missed: [{ at: NOW - 30 * DAY, source: 'mini', critical: false, result: 'none' }] } });
  assert.deepEqual([r.nums(), r.reached.view().since, r.reached.view().last], [N({ alerts: 6, sent: 2, none: 4 }), new Date(2031, 5, 5).getTime(), null]);
  const fresh = await rig(); fresh.now += DAY; assert.equal(fresh.reached.view().since, NOW);
});
test('the devices are called an iPhone or an iPad only when each of them is', async () => {
  const phone = async targets => (await rig({ targets })).reached.view().phone;
  assert.deepEqual([await phone([{ name: 'An iPhone' }, { name: "Quill's iPad" }]), await phone([{ name: 'An iPhone' }, { name: 'A laptop' }]), await phone([]), await phone(null)], [true, false, false, false]);
  // One sent while a laptop got them too, and the laptop is gone since.
  const targets = [{ name: 'An iPhone' }, { name: 'A laptop' }], r = await rig({ targets });
  r.reached.mark(null); r.reached.mark(NOW); r.reached.note({ source: 'mini', result: 'none' }); targets.pop();
  assert.equal(r.reached.view().phone, true, 'nothing was sent to it');
  targets.push({ name: 'A laptop' }); r.reached.note({ source: 'mini', result: 'sent' }); targets.pop();
  assert.equal(r.reached.view().phone, false);
  await r.reached.settled(); await r.make(); assert.equal(r.reached.view().phone, false, 'after a restart too');
  r.reached.mark(null); r.reached.mark(NOW + 1); assert.equal(r.reached.view().phone, true);
});

test('names and numbers: nothing of an alert is in the file or the log, and the file has a bound', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'reached-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'reached.json'), logs = [];
  let now = NOW;
  const reached = createReached({ store: createReminderFile(path, { maxBytes: REACHED_FILE_MAX_BYTES }), now: () => now, log: l => logs.push(l) });
  await reached.load();
  const r = { reached, get now() { return now; } };
  await local(r, { took: () => 0 })({ kind: 'jarvis-down' }); await reached.settled();
  const text = await readFile(path, 'utf8');
  assert.equal(/greenhouse|lamp|local|other|warning/.test(text), false, text);
  assert.deepEqual([logs, (await stat(path)).mode & 0o777], [[], 0o600]);
  reached.mark(now);
  for (let d = 0; d < REACHED_DAYS + 5; d++) { for (const source of SOURCES) for (const result of RESULTS) reached.note({ source, result, critical: true }); now += DAY; }
  await reached.settled();
  const v = JSON.parse(await readFile(path, 'utf8'));
  assert.deepEqual([Object.keys(v.days).length, v.missed.length], [REACHED_DAYS, MISSED_MAX]);
  assert.ok((await stat(path)).size * 1.5 < REACHED_FILE_MAX_BYTES, String((await stat(path)).size));
  // A link in its place is not followed, and is no count.
  await rm(path); await writeFile(join(dir, 'other.json'), JSON.stringify(v)); await symlink(join(dir, 'other.json'), path);
  const other = createReached({ store: createReminderFile(path, { maxBytes: REACHED_FILE_MAX_BYTES }), now: () => now, log: l => logs.push(l) });
  await other.load(); other.mark(v.off.at);
  assert.deepEqual([other.view().whole, other.view().alerts, logs.length], [false, 0, 1]);
  await other.settled();
});
test('a disk that takes no write: said once, counted on in memory', async () => {
  const r = await rig(); r.fails = true;
  r.reached.note({ source: 'mini', result: 'sent' }); r.reached.note({ source: 'mini', result: 'sent' }); await r.reached.settled();
  assert.deepEqual([r.nums().sent, r.logs.length, r.file], [2, 1, null]);
  assert.match(r.logs[0], /ENOSPC/);
});
test('a fault in the count never reaches the alert', async () => {
  const r = await rig();
  for (const answer of [null, {}, { status: 200 }, { status: 503, body: {} }]) assert.equal(await r.reached.local({ kind: 'other' }, async () => answer), answer);
  assert.equal(await r.reached.local(null, async () => 'x'), 'x');
  await assert.rejects(r.reached.local({}, async () => { throw new Error('its own'); }), /its own/);
});

test('switched off by config: handed on, nothing counted, and no file', async () => {
  assert.deepEqual([undefined, {}, { retire: {} }, { retire: { count: true } }, { retire: { count: false } }, { retire: { off: true } }].map(reachedOn), [true, true, true, true, false, false]);
  const reached = createReached({ store: null });
  await reached.load(); reached.mark(NOW); reached.note({ source: 'mini', result: 'sent' });
  assert.equal(reached.view(), null);
  assert.equal(await reached.local({ kind: 'other', severity: 'info' }, async () => 7), 7);
  assert.deepEqual(await reached.limits(async e => ({ e }))({ devices: true, message: 'x' }), { e: { devices: true, message: 'x' } });
  assert.deepEqual(await reached.resent('alert', Promise.resolve({ reached: 1 })), { reached: 1 });
});
test('the server: one count over the five, before any of them can send', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  for (const line of [
    "const reachedFile = reachedOn(config) ? createReminderFile(join(HERE, 'data', 'reached.json'), { maxBytes: REACHED_FILE_MAX_BYTES }) : null;",
    'await reached.load();\nsetAlertCounter(reached.server);',    'count: reachedFile === null ? null : reached, saidMs: reachedFile === null ? RETIRE_DAY_MS : SAID_FOR_MS,',
    'reached.landed(told.key, told.at);',
    'feeds: () => { const v = discordSwitchView(); return v?.on === true ? v.since : null; }, hears: () => ingestOk(), log: line => console.log(oneLine(line)) });\nawait reached.load();',
    "tell: async fields => (events && !events.killed() && retireReads.channel?.()?.connected === true ? events.discord('counted', fields) : { status: 'away' }) });",
    'setInterval(retirePass, RETIRE_PASS_MS).unref();'
  ]) assert.equal(src.split(line).length, 2, line);
  assert.ok(src.indexOf('setAlertCounter(reached.server)') < src.indexOf("registry.register('notifier'") && src.indexOf('setAlertCounter(reached.server)') < src.indexOf('const localAlerts ='));
  assert.equal(/reached\.json|createReached/.test(await readFile(new URL('../routes.mjs', import.meta.url), 'utf8')), false);
  assert.deepEqual(sumOf([]), N());
});
