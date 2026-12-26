// That Jarvis is down always reaches the owner, and a flood of such alerts can't ring all night
// (lib/local-alerts.mjs, 2026-12-25). One fake clock, fake timers and a fake push service: no
// socket, no real device. Every name here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkLocalAlert, createLocalAlerts, alertKey, DAY_MS, HOUR_MS, KEEP_MAX, PER_HOUR, PUSH_WAIT_MS, JARVIS_DOWN_RESERVE,
  DOWN_REPEAT_HOUR, DOWN_REPEAT_DAY, DOWN_PER_HOUR, DOWN_PER_DAY, HELD_CHECK_MS, HELD_RETRY_MS
} from '../lib/local-alerts.mjs';
import { RECOVER_LINE } from '../lib/recover-command.mjs';

const MIN = 60e3;
const T0 = new Date(2026, 10, 20, 9, 0).getTime();
const alert = o => checkLocalAlert(o).value;
const down = (over = {}) => alert({ title: 'Jarvis start failed', body: 'The first words.', severity: 'critical', kind: 'jarvis-down', ...over });
const other = (over = {}) => alert({ title: 'A job failed', severity: 'warning', kind: 'other', ...over });
const back = () => alert({ title: 'Jarvis is answering again', severity: 'info', kind: 'jarvis-back' });

// The store with a clock that only `run` moves, a due timer at a time. `w.reach` is what a push
// reaches of two devices; `w.send`, when set, answers instead. `rang` is every push that got there.
// `w.pad` and `w.phone`, once set, are an iPad and a counted phone: true while its pushes get
// there, null for a phone that isn't counted (any more). `w.skew` moves the wall clock alone.
function world({ acked = () => false } = {}) {
  const w = { t: T0, skew: 0, reach: 2, send: null, killed: false, tried: [], rang: [], padRang: [], told: [], logs: [], timers: [] };
  w.s = createLocalAlerts({
    now: () => w.t + w.skew, mono: () => w.t - T0, log: l => w.logs.push(l), killed: () => w.killed, isAcked: acked,
    push: () => (a, { countedOnly = false } = {}) => {
      w.tried.push([w.t - T0, a, countedOnly]);
      if (w.send) return w.send(a);
      if (w.phone !== undefined) {
        const pad = !countedOnly && w.pad === true, phone = w.phone === true;
        if (pad) w.padRang.push([w.t - T0, a]);
        if (phone) w.rang.push([w.t - T0, a]);
        return { tried: (countedOnly ? 0 : 1) + (w.phone === null ? 0 : 1), reached: pad + phone, ...(w.phone === null ? {} : { counted: Number(phone) }) };
      }
      if (w.reach > 0) w.rang.push([w.t - T0, a]);
      return { tried: 2, reached: w.reach };
    },
    onPushed: told => w.told.push(told),
    setTimer: (fn, ms) => { const x = { fn, at: w.t + ms, ms, unref() { this.unrefd = true; } }; w.timers.push(x); return x; },
    clearTimer: x => { w.timers = w.timers.filter(y => y !== x); }
  });
  w.held = () => w.timers.filter(x => x.ms !== PUSH_WAIT_MS);
  w.settle = async () => { for (let i = 0; i < 12; i++) await new Promise(ok => setImmediate(ok)); };
  w.run = async ms => {
    const end = w.t + ms;
    for (;;) {
      const next = w.timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      w.timers = w.timers.filter(x => x !== next);
      w.t = Math.max(w.t, next.at);
      next.fn();
      await w.settle();
    }
    w.t = end;
  };
  w.post = async v => (await w.s.post(v)).body;
  // The lead's own message in the chat, as server.mjs tells the store.
  w.leadWrote = (at = w.t + w.skew) => w.s.resolveDown(at, 'the lead wrote in the chat');
  return w;
}

test('the evening it was found: two alerts of other jobs and a failed start had used the hour, and the next failed start goes', async () => {
  const w = world();
  assert.equal((await w.post(other({ title: 'A new place' }))).push, 'on');
  await w.run(10 * MIN);
  assert.equal((await w.post(other({ title: 'A new place', body: 'Again.' }))).push, 'on');
  await w.run(24 * MIN + 39e3);
  assert.deepEqual((await w.post(down())).devices, { tried: 2, reached: 2 });
  await w.run(8e3);
  assert.equal(w.leadWrote(), 1);
  await w.run(38e3);
  assert.deepEqual((await w.post(down({ body: 'Other words.' }))).devices, { tried: 2, reached: 2 });
  assert.equal(w.rang.length, 4);
});

test('one long outage, reminded at 1, 2, 3, 7 and 11 hours: every reminder goes, with no cap of its own title\'s', async () => {
  const w = world();
  const said = [];
  for (const h of [0, 1, 1, 1, 4, 4]) {
    await w.run(h * HOUR_MS);
    said.push((await w.post(down({ title: said.length ? 'Jarvis is still not answering' : 'Jarvis is not answering' }))).push);
  }
  assert.deepEqual(said, ['on', 'on', 'on', 'on', 'on', 'on']);
});

test('the two count apart: other alerts take none of jarvis-down\'s pushes, and a flood of jarvis-down none of theirs', async () => {
  const w = world();
  for (let i = 0; i < 20; i++) { await w.post(down({ title: `Down ${i}` })); await w.run(MIN); }
  assert.equal(w.rang.length, DOWN_REPEAT_HOUR);
  await w.run(HOUR_MS);
  const n = w.rang.length;
  assert.equal((await w.post(other())).push, 'on');
  assert.equal(w.rang.length, n + 1);
});

test('a flood of false alerts, each with its own title and cleared or called over in turn, rings twice an hour and eight times in the day', async () => {
  const w = world();
  for (let i = 0; i < DAY_MS / (5 * MIN); i++) {
    const title = `Jarvis is down, ${i}`;
    await w.post(down({ title }));
    if (i % 3 === 0) w.s.clear({ key: alertKey('jarvis-down', title) });
    if (i % 3 === 1) await w.post(back());
    await w.run(5 * MIN);
    assert.ok(w.rang.filter(([at, a]) => w.t - T0 - at < HOUR_MS && a.tail === RECOVER_LINE).length <= DOWN_REPEAT_HOUR);
  }
  assert.equal(w.rang.filter(([at, a]) => at < DAY_MS && a.tail === RECOVER_LINE).length, DOWN_REPEAT_DAY);
});

test('the first of a new outage goes ahead of the repeats, and only the lead\'s own message begins a new one', async () => {
  const w = world();
  assert.equal((await w.post(down({ title: 'a' }))).push, 'on');
  assert.equal((await w.post(down({ title: 'b' }))).push, 'on');
  assert.equal((await w.post(down({ title: 'c' }))).push, 'capped');
  // Neither a caller's clear, nor its jarvis-back, nor a message from before the last alert.
  w.s.clear({ key: alertKey('jarvis-down', 'c') });
  await w.post(back());
  assert.equal((await w.post(down({ title: 'd' }))).push, 'capped');
  w.leadWrote(w.t - 1);
  assert.equal((await w.post(down({ title: 'e' }))).push, 'capped');
  w.s.resolveDown(NaN);
  assert.equal((await w.post(down({ title: 'e2' }))).push, 'capped');
  w.leadWrote();
  assert.equal((await w.post(down({ title: 'f' }))).push, 'on', 'the third in the hour, as a first');
  assert.equal((await w.post(down({ title: 'g' }))).push, 'capped', 'and what follows it is a repeat');
  // A first over the hour's 3 waits for the hour, no longer.
  w.leadWrote();
  const fourth = await w.post(down({ title: 'h' }));
  assert.deepEqual([fourth.push, fourth.held, w.rang.filter(([, a]) => a.tail).length], ['capped', true, DOWN_PER_HOUR]);
  await w.run(HOUR_MS + HELD_CHECK_MS);
  assert.equal(w.rang.at(-1)[1].title, 'h');
});

test('with the lead writing between every two alerts: three an hour up to twelve in the day, then one an hour', async () => {
  const w = world();
  const perHour = [];
  for (let h = 0; h < 8; h++) {
    const before = w.rang.length;
    for (let i = 0; i < 6; i++) { await w.post(down({ title: `h${h} ${i}` })); w.leadWrote(); await w.run(10 * MIN); }
    perHour.push(w.rang.length - before);
  }
  assert.deepEqual(perHour, [3, 3, 3, 3, 1, 1, 1, 1]);
  assert.equal(perHour.slice(0, 4).reduce((a, b) => a + b), DOWN_PER_DAY);
});

test('a first that reached no device was none: the next is, whatever went before the outage', async () => {
  const w = world();
  await w.post(down({ title: 'a' })); await w.post(down({ title: 'b' }));
  w.leadWrote();
  w.reach = 0;
  assert.equal((await w.post(down({ title: 'c' }))).devices.reached, 0);
  w.reach = 2;
  assert.equal((await w.post(down({ title: 'd' }))).push, 'on');
});

test('one held back tells its caller it was not pushed, and goes as soon as there is room, late and saying so', async () => {
  const w = world();
  await w.post(down({ title: 'a' }));
  await w.run(20 * MIN);
  await w.post(down({ title: 'b' }));
  await w.run(5 * MIN);
  const key = alertKey('jarvis-down', 'c');
  assert.deepEqual(await w.post(down({ title: 'c' })), { ok: true, id: key.slice(-12), key, push: 'capped', devices: { tried: 0, reached: 0 }, held: true });
  assert.match(w.logs.at(-1), /taken; not pushed: over the limit for jarvis-down pushes; it goes when there is room, if it is still raised$/);
  await w.run(5 * MIN);
  await w.post(down({ title: 'd', body: 'The last words.' }));
  assert.deepEqual([w.held().length, w.held()[0].unrefd], [1, true], 'one timer, which never keeps the server up');
  await w.run(30 * MIN - 1);
  assert.equal(w.rang.length, 2, 'not before the first one\'s hour is over');
  await w.run(HELD_CHECK_MS);
  assert.equal(w.rang.length, 3);
  const [, a] = w.rang.at(-1);
  assert.deepEqual([a.title, a.body, a.severity, a.tail], ['d', 'Raised at 9:30 am, and nobody has said it is over. This push is late.\nThe last words.', 'critical', RECOVER_LINE], 'the one raised last');
  assert.deepEqual(w.told.at(-1), { key: alertKey('jarvis-down', 'd'), urgent: true, at: T0 + w.rang.at(-1)[0] });
  assert.match(w.logs.at(-1), /^local-alert: jarvis-down alert [0-9a-f]{12}, not pushed when it came, went to 2 of 2 devices$/);
  await w.run(3 * HOUR_MS);
  assert.equal(w.rang.length, 3, 'one says it for all that were held');
  assert.equal(w.held().length, 0, 'and nothing is looked at any more');
});

test('one held back never goes once it is over, known, or said by another push', async () => {
  const held = async (opts) => {
    const w = world(opts);
    for (const title of ['a', 'b', 'c']) await w.post(down({ title }));
    assert.equal(w.rang.length, 2);
    return w;
  };
  const quiet = async (w, what) => { await w.run(3 * HOUR_MS); assert.equal(w.rang.filter(([, a]) => a.tail).length, 2, what); assert.equal(w.held().length, 0, what); };
  let w = await held(); w.leadWrote(); await quiet(w, 'the lead wrote');
  w = await held(); await w.post(back()); await quiet(w, 'a jarvis-back');
  w = await held(); w.s.clear({ key: alertKey('jarvis-down', 'c') }); await quiet(w, 'its caller cleared it');
  let ack = false;
  w = await held({ acked: () => ack }); ack = true; await quiet(w, 'he acknowledged it');
  // The kill file: nothing goes while it is there; taken away, it goes.
  w = await held(); w.killed = true;
  await w.run(HOUR_MS);
  assert.equal((await w.post(down({ title: 'c' }))).push, 'killed', 'raised again meanwhile');
  await w.run(HOUR_MS);
  assert.equal(w.rang.length, 2);
  w.killed = false;
  await w.run(HELD_CHECK_MS);
  assert.equal(w.rang.length, 3);
  // Over in the very moment it is looked at.
  let slow = null;
  w = await held({ acked: () => (slow ? new Promise(ok => { slow.ok = ok; }) : false) });
  slow = {};
  await w.run(HOUR_MS);
  assert.equal(typeof slow.ok, 'function', 'the look has begun');
  w.leadWrote();
  const { ok } = slow; slow = null; ok(false);
  await w.settle();
  await quiet(w, 'over while it was looked at');
  // Another one of the same outage went first.
  w = await held();
  w.t += HOUR_MS;
  assert.equal((await w.post(down({ title: 'e' }))).push, 'on');
  await w.run(3 * HOUR_MS);
  assert.deepEqual([w.rang.length, w.held().length], [3, 0], 'the old one is not dug up');
});

test('one refused by the intake is held too, and goes a minute on', async () => {
  const w = world();
  for (let i = 0; i < PER_HOUR - JARVIS_DOWN_RESERVE; i++) await w.post(other({ title: `job ${i}` }));
  await w.post(down({ title: 'a' })); await w.post(down({ title: 'b' }));
  w.leadWrote();
  const r = await w.s.post(down({ title: 'c' }));
  assert.deepEqual([r.status, r.body.held, r.body.shown], [429, true, true]);
  const o = await w.s.post(other({ title: 'one more' }));
  assert.deepEqual([o.status, 'held' in o.body], [429, false]);
  const n = w.rang.length;
  await w.run(HELD_CHECK_MS);
  assert.deepEqual([w.rang.length, w.rang.at(-1)[1].title], [n + 1, 'c']);
});

test('one that reached no device is tried again every ten minutes while it is raised, and rings once', async () => {
  const w = world();
  w.reach = 0;
  assert.deepEqual([(await w.post(down())).held, w.tried.length], [true, 1]);
  await w.run(HELD_RETRY_MS - 1);
  assert.equal(w.tried.length, 1);
  await w.run(1);
  assert.equal(w.tried.length, 2);
  assert.match(w.logs.at(-1), /reached no device; it is tried again$/);
  await w.run(HELD_RETRY_MS);
  assert.equal(w.tried.length, 3);
  w.reach = 1;
  await w.run(5 * HELD_RETRY_MS);
  assert.deepEqual([w.tried.length, w.rang.length, w.held().length], [4, 1, 0]);
  // The other kinds' callers try again themselves.
  const o = world(); o.reach = 0;
  assert.equal('held' in await o.post(other()), false);
  await o.run(HOUR_MS);
  assert.equal(o.tried.length, 1);
});

test('a push that is still going when the answer is due: once it gets there nothing is sent again; if it fails, it is', async () => {
  for (const reached of [2, 0]) {
    const w = world();
    let answer;
    w.send = () => new Promise(ok => { answer = ok; });
    const p = w.post(down());
    await w.settle();
    await w.run(PUSH_WAIT_MS);
    assert.deepEqual([(await p).push, (await p).held], ['pending', true]);
    answer({ tried: 2, reached });
    await w.settle();
    w.send = null;
    await w.run(HOUR_MS / 2);
    assert.equal(w.tried.length, reached ? 1 : 2);
  }
});

test('a post of the same alert while one is held is that one: held once, with the newer words', async () => {
  const w = world();
  for (const title of ['a', 'b', 'c']) await w.post(down({ title }));
  await w.run(10 * MIN);
  assert.equal((await w.post(down({ title: 'c', body: 'Newer.' }))).push, 'capped');
  await w.run(HOUR_MS);
  assert.equal(w.rang.length, 3);
  assert.match(w.rang.at(-1)[1].body, /^Raised at 9:10 am.*\nNewer\.$/);
});

test('a flood of other alerts does not push one that is held out of the list', async () => {
  const w = world();
  for (const title of ['a', 'b', 'c']) await w.post(down({ title }));
  for (let i = 0; i < KEEP_MAX + 5; i++) await w.post(other({ title: `job ${i}` }));
  const view = w.s.view(w.t);
  assert.deepEqual([view.length, view.filter(a => a.about === 'jarvis-down').map(a => a.text)], [KEEP_MAX, ['c']]);
  await w.run(HOUR_MS + HELD_CHECK_MS);
  assert.equal(w.rang.at(-1)[1].title, 'c');
});

// ---- twenty held, the counted phone, and the clock (the second round) ----

const HELD_WORDS = /, and nobody has said it is over\. This push is late\.\n/;
const withPhone = (over = {}) => Object.assign(world(), { pad: true, phone: false, ...over });

test('with twenty held, a new one of any kind is still shown, a refused one is held, and the oldest gives way', async () => {
  const w = world();
  w.reach = 0;
  // Ten are taken in an hour: twenty held need three hours of posts that reach nobody.
  for (let i = 0; i < KEEP_MAX; i++) { await w.post(down({ title: `Failed ${i}` })); if (i % 9 === 8) await w.run(HOUR_MS); }
  while ((await w.s.post(down({ title: `Failed ${KEEP_MAX - 1}` }))).status !== 429);
  const titles = () => w.s.view(w.t).map(a => a.text);
  assert.equal(titles().length, KEEP_MAX);
  const r = await w.s.post(down({ title: 'The new one' }));
  assert.deepEqual([r.status, r.body.shown, r.body.held, titles()[0], titles().includes('Failed 0'), titles().length], [429, true, true, 'The new one', false, KEEP_MAX]);
  const o = await w.s.post(other({ title: 'A job' }));
  assert.deepEqual([o.status, o.body.shown, titles()[0], titles()[1]], [429, true, 'A job', 'The new one']);
  w.reach = 2;
  await w.run(HOUR_MS);
  assert.equal(w.rang.at(-1)[1].title, 'The new one');
});

test('taken by the iPad and not by the counted phone, it is held: the phone is tried again, and the iPad does not ring again', async () => {
  const w = withPhone();
  const r = await w.post(down());
  assert.deepEqual([r.push, r.devices, r.held], ['on', { tried: 2, reached: 1 }, true], 'the answer still counts every device');
  assert.deepEqual((await w.post(down())), { ...r, duplicate: true }, 'a repeat hears the same');
  await w.run(DAY_MS / 4);
  assert.equal(w.padRang.length, 1);
  assert.ok(w.tried.length > 30 && w.tried.slice(1).every(([, , countedOnly]) => countedOnly), 'every ten minutes, the phone alone');
  assert.match(w.logs.at(-1), /^local-alert: jarvis-down alert [0-9a-f]{12}, not yet on a counted device, reached no device; it is tried again$/);
  w.phone = true;
  await w.run(HELD_RETRY_MS);
  assert.deepEqual([w.rang.length, w.padRang.length, w.held().length], [1, 1, 0]);
  assert.match(w.rang[0][1].body, HELD_WORDS);
  await w.run(HOUR_MS);
  assert.equal(w.rang.length, 1);
});

test('a phone that can\'t be reached never makes the iPad ring past the limits, nor waits for its room', async () => {
  const w = withPhone();
  for (let i = 0; i < DAY_MS / 2 / (5 * MIN); i++) { await w.post(down({ title: `Down ${i}` })); await w.run(5 * MIN); }
  assert.equal(w.padRang.length, DOWN_REPEAT_DAY);
  // The iPad's have used the day of repeats. The phone, once there, is told within ten minutes.
  w.phone = true;
  await w.run(HELD_RETRY_MS);
  assert.equal(w.rang.length, 1);
  await w.run(HOUR_MS);
  assert.deepEqual([w.rang.length, w.held().length], [1, 0]);
});

test('a phone told of the outage once has no first left, and one that is missed later is tried under the repeats\' limits', async () => {
  const w = withPhone({ phone: true });
  await w.post(down({ title: 'a' }));
  await w.run(MIN);
  w.phone = false;
  assert.equal((await w.post(down({ title: 'b' }))).held, true);
  w.phone = true;
  await w.run(HELD_RETRY_MS + 5 * MIN);
  assert.equal(w.rang.length, 1, 'two went in the hour');
  await w.run(HOUR_MS);
  assert.deepEqual([w.rang.length, w.padRang.length], [2, 2]);
});

test('what the iPad took neither ends the others that are held nor makes the next outage the phone\'s alone', async () => {
  const w = withPhone();
  await w.post(down({ title: 'a' }));
  await w.run(5 * MIN);
  await w.post(down({ title: 'b' }));
  // The look at ten minutes was for "b", which the iPad has had: said again, it is a duplicate.
  await w.run(6 * MIN);
  assert.equal(w.tried.length, 3);
  assert.equal((await w.post(down({ title: 'b' }))).duplicate, true);
  w.s.clear({ key: alertKey('jarvis-down', 'b') });
  w.phone = true;
  await w.run(HELD_RETRY_MS);
  assert.deepEqual(w.rang.map(([, a]) => a.title), ['a']);
  const v = withPhone();
  await v.post(down({ title: 'a' }));
  await v.run(MIN);
  v.leadWrote();
  v.pad = false;
  await v.post(down({ title: 'c' }));
  v.pad = true;
  await v.run(HELD_RETRY_MS);
  assert.deepEqual(v.padRang.map(([, a]) => a.title), ['a', 'c']);
});

test('with no counted device any device is enough, from the start or once the phone counts no more', async () => {
  const w = withPhone({ phone: null });
  const r = await w.post(down());
  assert.deepEqual([r.devices.reached, 'held' in r], [1, false]);
  await w.run(DAY_MS / 4);
  assert.deepEqual([w.tried.length, w.held().length], [1, 0]);
  const v = withPhone();
  await v.post(down());
  await v.run(HELD_RETRY_MS);
  v.phone = null;
  await v.run(DAY_MS / 4);
  assert.deepEqual([v.tried.length, v.padRang.length, v.held().length], [3, 1, 0]);
  assert.match(v.logs.at(-1), /stops: no device is counted now$/);
});

test('held and on no device yet, and the phone counts no more: it goes to any device, within the limits', async () => {
  const w = withPhone();
  await w.post(down({ title: 'a' })); await w.run(MIN);
  await w.post(down({ title: 'b' })); await w.run(MIN);
  assert.equal((await w.post(down({ title: 'c' }))).push, 'capped');
  w.phone = null;
  await w.run(HELD_RETRY_MS);
  assert.deepEqual([w.padRang.length, w.held().length], [2, 1], 'the hour\'s two went: it waits for room');
  assert.ok(w.logs.some(l => /goes to any device next: none is counted now$/.test(l)));
  await w.run(HOUR_MS);
  assert.deepEqual([w.padRang.map(([, a]) => a.title), w.held().length], [['a', 'b', 'c'], 0]);
  // The phone is back by then and misses it: from there on the phone alone again.
  const v = withPhone();
  await v.post(down({ title: 'a' })); await v.run(MIN); await v.post(down({ title: 'b' })); await v.run(MIN); await v.post(down({ title: 'c' }));
  v.phone = null; await v.run(HELD_RETRY_MS); v.phone = false;
  await v.run(3 * HOUR_MS);
  assert.equal(v.padRang.length, 3);
  assert.equal(v.tried.at(-1)[2], true);
});

test('with no device to take a push, one that is held goes on being tried', async () => {
  const w = world();
  w.send = () => ({ tried: 0, reached: 0 });
  assert.equal((await w.post(down())).held, true);
  await w.run(HOUR_MS);
  assert.ok(w.tried.length > 5);
  w.send = () => ({ tried: 0, reached: 0, off: true });
  await w.run(HOUR_MS);
  w.send = null;
  await w.run(HELD_RETRY_MS);
  assert.equal(w.rang.length, 1);
});

test('push turned off while only the phone is tried ends nothing', async () => {
  const w = withPhone();
  await w.post(down());
  w.send = () => ({ tried: 0, reached: 0, off: true });
  await w.run(HOUR_MS);
  w.send = null; w.phone = true;
  await w.run(HELD_RETRY_MS);
  assert.equal(w.rang.length, 1);
});

test('a push of the last outage that gets there late leaves the one held for this outage', async () => {
  const w = world();
  let answer;
  w.send = () => new Promise(ok => { answer = ok; });
  const p = w.post(down({ title: 'old' }));
  await w.settle();
  await w.run(PUSH_WAIT_MS);
  await p;
  w.leadWrote();
  w.send = null; w.reach = 0;
  assert.equal((await w.post(down({ title: 'new' }))).held, true);
  answer({ tried: 2, reached: 2 });
  await w.settle();
  w.reach = 2;
  await w.run(HELD_RETRY_MS);
  assert.deepEqual(w.rang.map(([, a]) => a.title), ['new']);
});

test('the clock set back in an outage: the lead\'s message still ends it, and one held does not ring', async () => {
  const w = world();
  for (const title of ['a', 'b', 'c']) await w.post(down({ title }));
  w.skew = -3 * HOUR_MS;
  await w.run(MIN);
  assert.equal(w.leadWrote(), 3);
  await w.run(2 * HOUR_MS);
  assert.equal(w.rang.length, 2);
  // And its first is a first; a message from before an alert, or before its repeat, ends nothing.
  await w.post(down({ title: 'd' }));
  await w.run(MIN);
  await w.post(down({ title: 'e' }));
  await w.run(MIN);
  assert.equal((await w.post(down({ title: 'e' }))).duplicate, true);
  assert.equal(w.leadWrote(w.t + w.skew - 30e3), 1, '"d" alone');
  assert.equal((await w.post(down({ title: 'f' }))).push, 'capped', 'no new outage by that message');
  w.leadWrote();
  assert.equal((await w.post(down({ title: 'g' }))).push, 'on');
  await w.run(MIN);
  await w.post(back());
  assert.deepEqual(w.s.view().filter(a => a.about === 'jarvis-down'), [], 'a jarvis-back ends them too');
});

test('a late push more than twelve hours old names the day', async () => {
  for (const [wait, words] of [[12 * HOUR_MS, 'Raised at 9:00 am, and'], [13 * HOUR_MS, 'Raised on Friday at 9:00 am, and']]) {
    const w = world();
    w.reach = 0;
    await w.post(down());
    await w.run(wait - HELD_RETRY_MS);
    w.reach = 2;
    await w.run(HELD_RETRY_MS);
    assert.ok(w.rang[0][1].body.startsWith(words), w.rang[0][1].body);
  }
});

test('that Jarvis is down is never only a notice: info is raised to warning, for this kind alone', () => {
  assert.deepEqual([down({ severity: 'info' }).severity, down().severity, down({ severity: undefined }).severity], ['warning', 'critical', 'warning']);
  assert.deepEqual([other({ severity: 'info' }).severity, back().severity], ['info', 'info']);
});
