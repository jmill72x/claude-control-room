// Project alerts (lib/project-alerts.mjs; board 9d5a7f83): the route on the ingest socket,
// what it refuses, duplicates, the limits, the push itself, and server.mjs's wiring. The
// roster, the titles and the devices are invented, and nothing leaves the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { checkProjectAlert, createProjectAlerts, PROJECT_ALERT_ROUTE, PROJECT_ALERT_BODY_MAX, PROJECT_DEDUPE_MS, PROJECT_STALL_MS, PROJECT_WAIT_MS } from '../lib/project-alerts.mjs';
import { payloadFor, PROJECT_BODIES, PROJECT_TAG, ALERT_TTL_S } from '../lib/chat-push.mjs';
import { createIngestHandler } from '../routes.mjs';
import { makePushEnv } from './helpers/push-env.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const ROSTER = [{ key: 'chief', name: 'Chief of Staff' }, { key: 'builder', name: 'Builder' }, { key: 'writer', name: 'The Writer' }];
const ref = n => n.toString(16).padStart(16, '0');
const request = (extra = {}) => ({ source: 'builder', title: "Night's build (late), again", severity: 'warning', ref: ref(1), feed: true, ...extra });
const value = (extra = {}) => { const r = checkProjectAlert(request(extra), ROSTER); assert.equal(r.ok, true, r.error); return r.value; };
const TOOK = { tried: 2, reached: 2, took: 2 };
const devices = (tried, reached) => ({ tried, reached });

// The alerts with a clock and a push of the test's own; timers fire by hand.
const make = ({ push = async () => TOOK, killed = () => false } = {}) => {
  const clock = { t: 5e6 };
  const sent = [], logs = [], timers = [];
  const alerts = createProjectAlerts({
    push: () => (push === null ? null : alert => { sent.push(alert); return push(alert, sent.length); }), killed, mono: () => clock.t, log: l => logs.push(l),
    setTimer: (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; }, clearTimer: t => { t.fn = () => {}; }
  });
  return { alerts, clock, sent, logs, timers, post: extra => alerts.post(value(extra)) };
};

test('a request has exactly its five fields, each in its shape; the answer names the field and never what was in it', () => {
  assert.deepEqual(checkProjectAlert(request(), ROSTER), { ok: true, value: { source: 'builder', name: 'Builder', title: "Night's build (late), again", severity: 'warning', ref: ref(1), feed: true } });
  for (const title of ['A', 'a'.repeat(80)]) assert.equal(checkProjectAlert(request({ title }), ROSTER).ok, true);
  const bad = {
    source: ['chief', 'nobody', 'Builder', '', 7, null, ['builder'], '__proto__'],
    title: ['', ' lead', "'x", 'a'.repeat(81), 'Line\nbreak', 'Ends\n', 'Digits 7', 'https://x', 'Caf\u00e9', 'Semi; colon', 7, null, ['A title']],
    severity: ['urgent', 'Info', '', 1, null, ['info']],
    ref: ['0123456789abcde', '0123456789abcdef0', '0123456789ABCDEF', '0123456789abcdeg', `${ref(1)}\n`, 7, null],
    feed: ['true', 1, 0, null, 'MARKERVALUE']
  };
  for (const [field, values] of Object.entries(bad)) {
    for (const v of values) {
      const r = checkProjectAlert(request({ [field]: v }), ROSTER);
      assert.equal(r.ok, false, `${field} ${JSON.stringify(v)}`);
      assert.ok(r.error.startsWith(field), r.error);
      if (typeof v === 'string' && v.length > 6) assert.ok(!r.error.includes(v), r.error);
    }
    const { [field]: gone, ...rest } = request();
    void gone;
    assert.deepEqual(checkProjectAlert(rest, ROSTER), { ok: false, error: `${field} is missing` });
  }
  const extra = checkProjectAlert(request({ MARKERKEY: 1 }), ROSTER);
  assert.equal(extra.ok, false);
  assert.ok(!extra.error.includes('MARKERKEY'));
  for (const body of [null, [], 'x', 7]) assert.equal(checkProjectAlert(body, ROSTER).ok, false);
  for (const agents of [[], ROSTER.slice(0, 1), null]) assert.equal(checkProjectAlert(request(), agents).ok, false);
});

// ---- over the route ----

test('the route: a proxy, a cross-origin post, a wrong type, a body over 1 KB and a bad one are refused; a good one is answered 200, a capped one too', async () => {
  const logs = [];
  let word = 'on';
  const got = [];
  const deps = { log: l => logs.push(l), cache: { set() {} }, projectAgents: ROSTER, onProjectAlert: async v => { got.push(v); return { ok: true, push: word, devices: devices(0, 0) }; } };
  const serve = async (over, run) => {
    const server = createServer(createIngestHandler({ ...deps, ...over }));
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const post = async (body, headers = {}) => {
      const res = await fetch(`http://127.0.0.1:${server.address().port}${PROJECT_ALERT_ROUTE}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
      return { status: res.status, text: await res.text() };
    };
    try { await run(post); } finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
  };
  await serve({}, async post => {
    assert.equal((await post(request(), { 'x-forwarded-for': '100.64.0.9' })).status, 403);
    assert.deepEqual(logs, ['project-alert: refused a post that came through a proxy (x-forwarded-for)']);
    assert.equal((await post(request(), { origin: 'https://evil.example' })).status, 403);
    assert.equal((await post(request(), { 'content-type': 'text/plain' })).status, 415);
    const pad = n => { const s = JSON.stringify(request()); return s + ' '.repeat(n - s.length); };
    assert.equal((await post(pad(PROJECT_ALERT_BODY_MAX + 1))).status, 413);
    assert.equal((await post('{"title": "MARKER')).status, 400);
    const bad = await post(request({ title: 'MARKER 7' }));
    assert.equal(bad.status, 400);
    assert.ok(!bad.text.includes('MARKER') && bad.text.includes('title'));
    assert.equal(got.length, 0, 'nothing refused went on');
    assert.equal((await post(pad(PROJECT_ALERT_BODY_MAX))).status, 200);
    word = 'capped';
    const capped = await post(request());
    assert.deepEqual([capped.status, JSON.parse(capped.text)], [200, { ok: true, push: 'capped', devices: { tried: 0, reached: 0 } }]);
    assert.equal(got[1].name, 'Builder');
  });
  await serve({ onProjectAlert: null }, async post => assert.equal((await post(request())).status, 503));
  await serve({ projectAgents: null }, async post => assert.equal((await post(request())).status, 503));
});

// ---- what a post does ----

test('a push that went is answered with what it reached; the title carries the agent\'s name, and the log none of the words', async () => {
  const m = make({ push: async () => ({ tried: 2, reached: 1, took: 1 }) });
  assert.deepEqual(await m.post(), { ok: true, push: 'on', devices: devices(2, 1) });
  assert.equal(m.sent.length, 1);
  const { tag, ...alert } = m.sent[0];
  assert.deepEqual(alert, { title: "Builder: Night's build (late), again", feed: true, severity: 'warning' });
  assert.match(tag, PROJECT_TAG);
  assert.deepEqual(m.logs, ['project-alert: builder warning: on, 1 of 2 devices']);
  await m.post({ ref: ref(2) });
  await m.post({ source: 'writer' });
  assert.equal(new Set(m.sent.map(s => s.tag)).size, 3, 'a tag for each source and ref');
});

test('killed, push off and a push that threw answer 0, and the same alert is tried again after each', async () => {
  let off = true;
  const m = make({ killed: () => off });
  assert.deepEqual(await m.post(), { ok: true, push: 'killed', devices: devices(0, 0) });
  assert.equal(m.sent.length, 0);
  off = false;
  assert.equal((await m.post()).push, 'on');
  off = true;
  assert.deepEqual(await m.post(), { ok: true, push: 'killed', devices: devices(0, 0) }, 'the kill file comes before the duplicate');
  assert.equal((await make({ killed: () => { throw new Error('x'); } }).post()).push, 'killed', 'unknown reads as on');
  assert.deepEqual(await make({ push: null }).post(), { ok: true, push: 'off', devices: devices(0, 0) });
  const flaky = make({ push: async (alert, n) => { if (n === 1) return { tried: 0, reached: 0, off: true }; if (n === 2) throw new Error('secret words'); return n === 3 ? { tried: 2, reached: 0, took: 0 } : TOOK; } });
  assert.deepEqual([await flaky.post(), await flaky.post(), await flaky.post(), await flaky.post()].map(r => [r.push, r.devices.reached, r.duplicate]), [['off', 0, undefined], ['failed', 0, undefined], ['on', 0, undefined], ['on', 2, undefined]]);
  assert.ok(!flaky.logs.join().includes('secret words'));
});

test('a duplicate within ten minutes answers its push\'s own word and counts, with no second push; another source or ref is its own alert', async () => {
  const m = make();
  await m.post();
  m.clock.t += PROJECT_DEDUPE_MS - 1;
  assert.deepEqual(await m.post({ title: 'Other words', severity: 'info' }), { ok: true, push: 'on', devices: devices(2, 2), duplicate: true });
  assert.equal(m.sent.length, 1);
  await m.post({ source: 'writer' });
  await m.post({ ref: ref(2) });
  assert.equal(m.sent.length, 3);
  m.clock.t += 1;
  assert.equal((await m.post()).duplicate, undefined, 'ten minutes from the push');
  assert.equal(m.sent.length, 4);
});

test('an alert that can wait never stands for a louder one with the same words: that one is pushed, and then stands for both', async () => {
  for (const loud of ['warning', 'critical']) {
    const m = make();
    await m.post({ severity: 'info' });
    assert.equal((await m.post({ severity: 'info' })).duplicate, true);
    assert.deepEqual(await m.post({ severity: loud }), { ok: true, push: 'on', devices: devices(2, 2) }, loud);
    for (const severity of ['info', loud, 'warning']) assert.equal((await m.post({ severity })).duplicate, true, `${severity} after ${loud}`);
    assert.deepEqual(m.sent.map(a => a.severity), ['info', loud]);
    assert.equal(m.sent[0].tag, m.sent[1].tag, 'it takes the quiet one\'s place on the lock screen');
  }
  // Nor while the quiet one is still on its way.
  let land;
  const m = make({ push: (a, n) => (n === 1 ? new Promise(ok => { land = () => ok(TOOK); }) : Promise.resolve(TOOK)) });
  const quiet = m.post({ severity: 'info' });
  assert.equal((await m.post({ severity: 'critical' })).push, 'on');
  land();
  assert.equal((await quiet).push, 'on');
});

test('a push still going after 15 s, or asked for again meanwhile, is pending with 0; once it lands its duplicates answer what it reached', async () => {
  let land;
  const m = make({ push: () => new Promise(r => { land = r; }) });
  const first = m.post();
  assert.deepEqual(await m.post(), { ok: true, push: 'pending', devices: devices(0, 0) });
  assert.equal(m.timers[0].ms, PROJECT_WAIT_MS);
  assert.ok(PROJECT_WAIT_MS <= 15e3);
  m.timers[0].fn();
  assert.deepEqual(await first, { ok: true, push: 'pending', devices: devices(0, 0) });
  assert.equal(m.sent.length, 1);
  land(TOOK);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(await m.post(), { ok: true, push: 'on', devices: devices(2, 2), duplicate: true });
  assert.equal(m.sent.length, 1);
});

test('a push only a device not counted took answers 0 every time, and is not pushed again', async () => {
  const m = make({ push: async () => ({ tried: 0, reached: 0, took: 1 }) });
  assert.deepEqual(await m.post(), { ok: true, push: 'on', devices: devices(0, 0) });
  assert.deepEqual(await m.post(), { ok: true, push: 'on', devices: devices(0, 0), duplicate: true });
  assert.equal(m.sent.length, 1);
});

// ---- the limits ----

test('one source: 6 an hour and 15 a day, the last 2 and 4 kept for critical; critical may use them all', async () => {
  let n = 0;
  const run = async (m, severity, count, extra = {}) => { const out = []; for (let i = 0; i < count; i++) out.push((await m.post({ severity, ref: ref(++n), ...extra })).push); return out.filter(w => w === 'on').length; };
  const m = make();
  assert.equal(await run(m, 'warning', 6), 4);
  assert.equal(await run(m, 'info', 1), 0);
  assert.equal(await run(m, 'critical', 4), 2, 'the two kept');
  assert.equal(m.sent.length, 6, 'a capped one sends nothing');
  const only = make();
  assert.equal(await run(only, 'critical', 8), 6, 'reserved, not a ceiling');
  // The day: four an hour until 11 warnings, then only critical, to 15.
  const day = make();
  let went = 0;
  for (let h = 0; h < 5; h++) { went += await run(day, 'warning', 4); day.clock.t += HOUR; }
  assert.equal(went, 11);
  assert.equal(await run(day, 'critical', 6), 4);
  day.clock.t += 19 * HOUR;
  assert.equal(await run(day, 'warning', 6), 4, 'the first hour\'s have left the day');
});

test('all sources together: 10 an hour, 3 of them kept for critical, and 30 a day, 6 kept', async () => {
  const agents = [ROSTER[0], ...['one', 'two', 'three', 'four', 'five', 'six'].map(key => ({ key, name: 'An agent' }))];
  const m = make();
  let n = 0;
  const post = (source, severity) => m.alerts.post(checkProjectAlert(request({ source, severity, ref: ref(++n) }), agents).value).then(r => r.push);
  const hour = [];
  for (const source of ['one', 'two', 'three']) for (let i = 0; i < 4; i++) hour.push(await post(source, 'warning'));
  assert.deepEqual(hour.map(w => w === 'on'), [...Array(7).fill(true), ...Array(5).fill(false)]);
  assert.deepEqual([await post('four', 'critical'), await post('four', 'critical'), await post('five', 'critical'), await post('six', 'critical')], ['on', 'on', 'on', 'capped']);
  // Three more hours of 7, 7 and what is left of the day's 24.
  let went = 7;
  for (let h = 0; h < 3; h++) {
    m.clock.t += HOUR;
    for (const source of ['one', 'two', 'three', 'four', 'five', 'six']) for (let i = 0; i < 2; i++) if (await post(source, 'info') === 'on') went++;
  }
  assert.equal(went, 7 + 7 + 7 + 3, '24 of the 30');
  m.clock.t += HOUR;
  const last = [];
  for (const source of ['one', 'two', 'three', 'five', 'six']) last.push(await post(source, 'critical'));
  assert.deepEqual(last, ['on', 'on', 'on', 'capped', 'capped'], '30 in all, three critical having gone in the first hour');
});

test('a slot is taken before the push starts and held while it goes; a push nobody took, a duplicate and a pending repeat use none', async () => {
  const lands = [];
  const m = make({ push: () => new Promise(r => lands.push(r)) });
  const going = [1, 2, 3, 4, 5].map(i => m.post({ ref: ref(i) }));
  assert.equal((await going[4]).push, 'capped', 'all five at once: four slots');
  await new Promise(r => setImmediate(r)); // each has asked which post it is about, and its push has begun
  assert.equal(lands.length, 4);
  for (const land of lands) land({ tried: 2, reached: 0, took: 0 });
  await Promise.all(going);
  const again = make({ push: async () => ({ tried: 2, reached: 0, took: 0 }) });
  for (let i = 1; i <= 40; i++) assert.equal((await again.post({ ref: ref(i) })).push, 'on', 'an outage uses nothing up');
  const dup = make();
  for (let i = 1; i <= 4; i++) await dup.post({ ref: ref(i) });
  for (let i = 0; i < 20; i++) assert.equal((await dup.post({ ref: ref(1) })).duplicate, true, 'never capped');
  assert.equal((await dup.post({ ref: ref(9) })).push, 'capped');
});

test('L1: a push with no answer for 2 minutes stops counting against the limits; one a device took after all counts again; it is still not pushed twice', async () => {
  const lands = [];
  const m = make({ push: () => new Promise(r => lands.push(r)) });
  const settled = () => new Promise(r => setImmediate(r));
  const post = i => { const p = m.post({ ref: ref(i) }); m.timers.forEach(t => t.fn()); return p; };
  for (let i = 1; i <= 4; i++) assert.equal((await post(i)).push, 'pending');
  m.clock.t += PROJECT_STALL_MS - 1;
  assert.equal((await post(5)).push, 'capped', 'four still going');
  m.clock.t += 1;
  assert.equal((await post(1)).push, 'pending', 'the same alert while its first try hangs');
  assert.equal(m.sent.length, 4, 'and it was not pushed again');
  assert.equal((await post(5)).push, 'pending', 'the four hung ones no longer count');
  assert.equal(m.sent.length, 5);
  // Three of the four land after all, and take their slots back; the fourth reached nobody.
  for (const i of [0, 1, 2]) lands[i](TOOK);
  lands[3]({ tried: 2, reached: 0, took: 0 });
  await settled();
  assert.equal((await post(6)).push, 'capped', 'three that landed and one still going');
  // The day's limit too: a day of hung pushes uses none of it up.
  const day = make({ push: () => new Promise(() => {}) });
  for (let i = 1; i <= 40; i++) {
    const p = day.post({ ref: ref(i) }); day.timers.forEach(t => t.fn());
    assert.equal((await p).push, 'pending', String(i));
    day.clock.t += PROJECT_STALL_MS;
  }
});

test('what sends nothing is logged once a minute for each source, severity and word', async () => {
  const m = make({ killed: () => true });
  for (let i = 0; i < 5; i++) await m.post();
  await m.post({ severity: 'critical' });
  assert.equal(m.logs.length, 2);
  m.clock.t += MIN;
  await m.post();
  assert.equal(m.logs.length, 3);
});

// ---- the push ----

test('the push: the checked title and one of two fixed lines, a tap to the Feed, its own tag; nothing else of what it is given', () => {
  const tag = `jos-project-${ref(7)}`;
  const site = 'https://mini.example.ts.net';
  assert.deepEqual(payloadFor('project', site, { title: 'Builder: A title', feed: true, severity: 'critical', tag, body: 'MARKER' }), { web_push: 8030, notification: { title: 'Builder: A title', body: PROJECT_BODIES.feed, navigate: `${site}/#feed`, tag } });
  assert.equal(PROJECT_BODIES.feed, 'Details are in the Feed tab in JarvisOS.');
  assert.equal(PROJECT_BODIES.partial, 'Its details are not all in the Feed. Ask Jarvis for the rest.');
  for (const feed of [false, undefined, 'true']) assert.equal(payloadFor('project', site, { title: 'x', feed }).notification.body, PROJECT_BODIES.partial);
  assert.equal('tag' in payloadFor('project', site, { title: 'x', tag: 'jos-approval' }).notification, false);
});

test('to every device at any hour: urgent but for info, no Topic, kept six hours; only a counted device is in the counts', async () => {
  const t = await makePushEnv();
  try {
    const phone = await t.device('A phone');
    const desk = await t.device('A desk computer');
    const send = severity => t.svc.projectAlert({ title: 'Builder: A title', feed: true, severity, tag: `jos-project-${ref(1)}` });
    assert.deepEqual(await send('info'), { tried: 0, reached: 0, took: 2 }, 'none listed: none counted');
    t.counted.push(phone.id, 'f'.repeat(16));
    assert.deepEqual(await send('warning'), { tried: 1, reached: 1, took: 2 });
    await send('critical');
    for (const d of [phone, desk]) {
      assert.deepEqual(d.opened().map(p => [p.headers.Urgency, p.headers.TTL, p.headers.Topic]), [['normal', String(ALERT_TTL_S), undefined], ['high', String(ALERT_TTL_S), undefined], ['high', String(ALERT_TTL_S), undefined]]);
      assert.equal(d.opened()[0].notification.title, 'Builder: A title');
    }
  } finally { await t.close(); }
  const off = await makePushEnv({ vapid: false });
  try { assert.deepEqual(await off.svc.projectAlert({ title: 'x' }), { tried: 0, reached: 0, took: 0, off: true }); } finally { await off.close(); }
});

// ---- server.mjs ----

// server.mjs starts `claude -p` and can't run in a test.
test('server.mjs: the ingest socket\'s handler alone takes project alerts, behind the local alerts\' kill file, from the roster loaded at start', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.match(src, /handler: createIngestHandler\(\{[^}]*\bonProjectAlert, projectAgents: roster\.agents \}\)/);
  assert.equal(src.match(/\bonProjectAlert\b/g).length, 2, 'the definition and the socket\'s handler');
  assert.match(src, /\nconst projectAlerts = createProjectAlerts\(\{ push: \(\) => projectAlertPush, killed: localAlertsKilled, findPost \}\);\n/);
  assert.match(src, /\nconst onProjectAlert = value => reached\.project\(value, \(\) => projectAlerts\.post\(value\)\);\n/);
  assert.match(src, /\n {2}projectAlertPush = alert => push\.projectAlert\(alert\);\n/);
  assert.match(src, /const counted = readCountedDevices\(config\);\n {2}for \(const problem of counted\.problems\) console\.error\(`config: \$\{problem\}`\);/);
  assert.match(src, /createPushService\(\{[^\n]*\bcountedDevices,/);
});
