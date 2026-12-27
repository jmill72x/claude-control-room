// Which of the session's limit lines ring a device (config's `limitWarnings.sessionPush`:
// lib/limit-warnings.mjs, sessionPushOf and rings; collectors/notifier.mjs). Two things are
// pinned: nothing else gets quieter (the weekly limits, the full line, the lead's event, the
// feed), and a step that rings nobody is owed to nobody, so no later pass sends it. The sends
// go through the server's own chain (entrySender, entryAlert, sendAlert, the count of alerts)
// with a stand-in for each way out. Every time is built in local time, every figure invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runNotifier, entrySender, LIMIT_STATE } from '../collectors/notifier.mjs';
import { sessionPushOf, rings, SESSION_PUSH, BACK_TEXT } from '../lib/limit-warnings.mjs';
import { pushableFrom } from '../lib/push-alerts.mjs';
import { loadConfig } from '../lib/config.mjs';
import { entryAlert, sendAlert } from '../notify.mjs';
import { createReached } from '../lib/reached.mjs';
import { realPanel } from './helpers/real-panel.mjs';

const at = (...parts) => new Date(...parts).getTime();
const iso = t => new Date(t).toISOString();
const W1 = at(2026, 10, 17, 17, 30), W2 = at(2026, 10, 17, 22, 30), WEEK = at(2026, 10, 23, 19, 0), WEEK2 = at(2026, 10, 30, 19, 0);
const S = 'Current session', A = 'Weekly · all models', F = 'Weekly · Fable';
const sess = (pct, reset = W1) => ({ label: S, pct, resetsAt: iso(reset) });
const week = (label, pct, reset = WEEK) => ({ label, pct, resetsAt: iso(reset) });
const FULL_S = 'Jarvis is at the session limit until 5:30 pm';
const FULL_W = 'Jarvis is at the weekly limit until Mon Nov 23, 7:00 pm';
const set = sessionPush => (sessionPush === undefined ? {} : { limitWarnings: { sessionPush } });
const YES = { tried: 2, reached: 2, missed: [] };
const MISS = { tried: 2, reached: 1, missed: ['b2'] };

// The notifier over one kept store. `off` is Discord switched off (the alert's device copy
// can go then). `pushes` are the limit's own, `copies` the alert's, `ntfy` the topics used,
// `posts` the feed's lines, `told` the alerts the lead's events got.
function rig({ config = {}, off = true, own = () => YES, store = {} } = {}) {
  const r = { config, store, pushes: [], copies: [], ntfy: [], posts: [], told: [], handed: [], logs: [], resets: 0, now: at(2026, 10, 17, 14, 0) };
  const kept = { read: async () => ({}), there: async () => false, setAside: async () => {}, write: async () => {} };
  const count = createReached({ store: kept, targets: () => [{ name: 'An iPhone' }], feeds: () => r.now, now: () => r.now, log: () => {} });
  r.count = () => { const { alerts, sent, none } = count.view(); return [alerts, sent, none]; };
  const send = count.limits(entrySender({
    log: l => r.logs.push(l),
    devices: async (message, opts) => { r.pushes.push([message, opts.only]); return own(r.pushes.length); },
    alert: entryAlert({
      topic: 'invented-topic', logError: () => {}, notSent: new Set(), tried: new Map(),
      send: a => sendAlert({
        ...a, log: () => {}, switchedOff: () => off,
        ntfy: async ({ topic }) => { if (topic) r.ntfy.push(a.message); return { sent: Boolean(topic) }; },
        discord: async ({ feed }) => { r.posts.push([a.message, feed]); return off ? { sent: false, skipped: true, kept: true } : { sent: true }; },
        devices: async () => { r.copies.push(a.message); return { delivered: true, push: 'on', tried: 1, reached: 1 }; },
        counter: a.counter === null ? null : count.server
      })
    })
  }));
  r.pass = (limits, { gap = 5 * 60e3, now = null } = {}) => {
    r.now = now ?? r.now + gap;
    return runNotifier({
      snapshot: { crons: { status: 'ok', data: [] }, ingestCrons: { status: 'ok', data: [] }, usage: { status: 'ok', data: { limits: realPanel(limits) } } },
      config: r.config, now: r.now, log: l => r.logs.push(l),
      readSent: async () => JSON.parse(JSON.stringify(r.store)), writeSent: async next => { r.store = JSON.parse(JSON.stringify(next)); },
      send,
      events: async alerts => { r.handed.push(alerts.map(a => a.key)); r.told.push(alerts.filter(a => a.kind === 'limit-step').map(a => a.text)); return {}; },
      limitReset: async () => { r.resets++; return { status: 'made' }; }
    });
  };
  r.rang = () => [...r.pushes.map(([m]) => m), ...r.copies, ...r.ntfy];
  r.owed = () => r.store[LIMIT_STATE]?.owed ?? {};
  return r;
}

test('the setting: full when nothing is set; anything set that is none of the three is all', async () => {
  assert.deepEqual(SESSION_PUSH, ['all', 'full', 'none']);
  for (const v of SESSION_PUSH) assert.equal(sessionPushOf(set(v)), v);
  for (const none of [undefined, null, {}, { limitWarnings: undefined }, { limitWarnings: {} }]) assert.equal(sessionPushOf(none), 'full', JSON.stringify(none));
  for (const odd of ['Full', 'full ', '', 'off', 'toString', null, false, true, 0, ['full'], { full: true }]) assert.equal(sessionPushOf(set(odd)), 'all', JSON.stringify(odd));
  for (const odd of ['none', null, false, ['none'], 7]) assert.equal(sessionPushOf({ limitWarnings: odd }), 'all', JSON.stringify(odd));
  // A machine with no config.json, and the example's own value.
  assert.equal(sessionPushOf(await loadConfig('/nonexistent/invented/config.json')), 'full');
  assert.equal(sessionPushOf(JSON.parse(await readFile(new URL('../config.example.json', import.meta.url), 'utf8'))), 'full');
});

test('rings: only the session is ever left out, and only at the steps its value says', () => {
  const table = { all: [true, true, true], full: [false, false, true], none: [false, false, false] };
  for (const [v, want] of Object.entries(table)) {
    assert.deepEqual([80, 95, 100].map(step => rings(S, step, v)), want, v);
    for (const other of [A, F, 'Weekly · Current session', 'Monthly']) assert.deepEqual([90, 100].map(step => rings(other, step, v)), [true, true], `${v} ${other}`);
  }
  for (const v of [undefined, null, 'odd']) assert.deepEqual([80, 95, 100].map(step => rings(S, step, v)), [true, true, true]);
  // With no value given, an entry goes to the devices, as before there was a setting.
  assert.equal(pushableFrom([{ kind: 'limit-step', key: `limit-step:${S}:80:-`, text: 'x' }])[0].devices, true);
});

for (const off of [true, false]) {
  test(`what each value pushes, posts and tells the lead, a session going 80%, 95%, full (Discord ${off ? 'off' : 'on'})`, async () => {
    const lines = ['Claude session at 82%, resets 5:30 pm', 'Claude session at 96%, resets 5:30 pm', FULL_S];
    const want = { all: lines, full: [FULL_S], none: [] };
    for (const [config, rung] of [[set('all'), want.all], [set('full'), want.full], [set('none'), want.none], [{}, want.full], [set('sometimes'), want.all]]) {
      const r = rig({ config, off }), why = JSON.stringify(config);
      for (const pct of [82, 83, 96, 97, 100, 100]) await r.pass([sess(pct)]);
      assert.deepEqual(r.pushes, rung.map(m => [m, null]), why);
      assert.deepEqual(r.ntfy, rung, `${why}: ntfy rings a phone as well`);
      assert.deepEqual(r.copies, [], `${why}: nor by the alert's own device copy`);
      assert.deepEqual(r.posts, [[lines[0], 'pepper'], [lines[1], 'pepper'], [FULL_S, 'jarvis']], `${why}: the feed as ever, each once`);
      assert.deepEqual([r.told[0], r.told[2], r.told[4]], lines.map(l => [l]), `${why}: the lead's events get every one`);
      assert.deepEqual(r.count(), [rung.length, rung.length, 0], `${why}: the count of alerts has those that were to ring, and none as missed`);
      assert.deepEqual(r.owed(), {}, why);
    }
  });
}

test('the weekly limits ring the same whatever the value: each at 90%, the all-models week when full', async () => {
  const seen = [];
  for (const v of ['all', 'full', 'none', undefined]) {
    const r = rig({ config: set(v) });
    await r.pass([sess(10), week(A, 89), week(F, 89)]);
    await r.pass([sess(10), week(A, 91), week(F, 92)]);
    await r.pass([sess(10), week(A, 100), week(F, 100)]);
    seen.push(r.pushes.map(([m]) => m));
  }
  assert.deepEqual(seen[0], ['Claude week (all models) at 91%, resets Mon 7:00 pm', 'Claude week (Fable) at 92%, resets Mon 7:00 pm', FULL_W]);
  for (const s of seen.slice(1)) assert.deepEqual(s, seen[0]);
});

test('a weekly warning a device missed is still tried again while the session is quiet', async () => {
  const r = rig({ own: n => (n === 1 ? MISS : YES) });
  await r.pass([sess(82), week(F, 91)]);
  await r.pass([sess(83), week(F, 91)]);
  await r.pass([sess(84), week(F, 91)]);
  assert.deepEqual(r.pushes, [['Claude week (Fable) at 91%, resets Mon 7:00 pm', null], ['Claude week (Fable) at 91%, resets Mon 7:00 pm', ['b2']]]);
});

test('a step that rings nobody is told and owed to nobody: later passes, a restart and the way to full send only the full line', async () => {
  let r = rig();
  await r.pass([sess(82)]);
  assert.ok(Object.keys(r.store).some(k => k.startsWith(`limit-step:${S}:80:`)), 'told');
  assert.deepEqual([r.store[LIMIT_STATE].told.length, r.owed()], [1, {}]);
  for (let i = 0; i < 5; i++) await r.pass([sess(84)]);
  assert.deepEqual([r.rang(), r.posts.length], [[], 1]);
  // A restart: the kept store and nothing else.
  r = rig({ store: r.store, own: n => (n === 1 ? MISS : YES) });
  r.now = at(2026, 10, 17, 14, 40);
  await r.pass([sess(85)]);
  await r.pass([sess(96)]);
  await r.pass([sess(97)]);
  assert.deepEqual(r.rang(), []);
  await r.pass([sess(100)]);
  await r.pass([sess(100)]);
  await r.pass([sess(100)]);
  assert.deepEqual(r.pushes, [[FULL_S, null], [FULL_S, ['b2']]], 'the full line is owed to the device it missed, as before');
});

test('what a release before this setting still owed a device for 80% or 95% is dropped, not sent after the restart', async () => {
  const before = rig({ config: set('all'), own: () => MISS });
  await before.pass([sess(82)]);
  assert.equal(Object.keys(before.owed()).length, 1, 'owed, under the old rule');
  const r = rig({ store: before.store });
  r.now = before.now;
  for (let i = 0; i < 4; i++) assert.equal((await r.pass([sess(84)])).retried, undefined, 'no later try is even made');
  assert.deepEqual([r.rang(), r.owed()], [[], {}]);
  // With the old rule kept it is still sent.
  const kept = rig({ config: set('all'), store: before.store });
  kept.now = before.now;
  await kept.pass([sess(84)]);
  assert.deepEqual(kept.pushes, [['Claude session at 84%, resets 5:30 pm', ['b2']]]);
});

test('back under the limit: full rings for it as before; none does not, but the lead still gets his event', async () => {
  const run = async (v, first, then) => { const r = rig({ config: set(v) }); await r.pass(first); r.pushes.length = 0; await r.pass(then, { now: W1 + 5 * 60e3 }); return r; };
  for (const v of ['all', 'full', undefined]) {
    const r = await run(v, [sess(100)], [sess(2, W2)]);
    assert.deepEqual([r.pushes, r.resets], [[[BACK_TEXT, null]], 1], v);
  }
  const quiet = await run('none', [sess(100)], [sess(2, W2)]);
  assert.deepEqual([quiet.rang(), quiet.resets, quiet.owed()], [[], 1, {}]);
  assert.equal(quiet.store[LIMIT_STATE].back, null);
  assert.match(quiet.logs.at(-1), /^push: back under the limit; no push, by limitWarnings\.sessionPush, the lead's event: made$/);
  // The week was full too: its back line goes.
  const r = rig({ config: set('none') });
  await r.pass([sess(100, WEEK - 3600e3), week(A, 100)], { now: WEEK - 2 * 3600e3 });
  await r.pass([sess(2, WEEK + 4 * 3600e3), week(A, 1, WEEK2)], { now: WEEK + 60e3 });
  assert.deepEqual([r.pushes.map(([m]) => m), r.resets], [['Jarvis is at the weekly limit until 7:00 pm', BACK_TEXT], 1]);
});

// A limit on its way past 100% by its reset (lib/alerts.mjs, `projection`).
const pace = (limit, projectedPct) => ({ ...limit, pace: { projectedPct } });
const isPace = m => /projected to reach/.test(m);

for (const off of [true, false]) {
  test(`the session's projection line rings only with all; its feed line and the lead's events stay (Discord ${off ? 'off' : 'on'})`, async () => {
    for (const [config, heard] of [[set('all'), true], [set('sometimes'), true], [set('full'), false], [{}, false], [set('none'), false]]) {
      const r = rig({ config, off }), why = JSON.stringify(config);
      const outs = [];
      for (const pct of [30, 35, 40]) outs.push(await r.pass([pace(sess(pct), 140)]));
      const lines = r.posts.filter(([m]) => isPace(m));
      assert.deepEqual(lines.map(([m, feed]) => [m.startsWith('Current session projected to reach 140% by reset'), feed]), [[true, 'pepper']], `${why}: in the feed, once`);
      assert.deepEqual([r.ntfy.length, r.copies.length, r.pushes.length], [heard ? 1 : 0, heard && off ? 1 : 0, 0], why);
      assert.ok(r.handed.every(keys => keys.includes(`projection:${S}`)), `${why}: the lead's events are handed it as ever`);
      assert.deepEqual(outs.map(o => [o.sent, o.retried, o.capped]), [[1, undefined, undefined], [0, undefined, undefined], [0, undefined, undefined]], `${why}: told once`);
      assert.deepEqual([r.owed(), r.count()], [{}, heard && off ? [1, 1, 0] : [0, 0, 0]], `${why}: owed to nobody, and none counted as missed`);
      // A restart with the session on its way to full: the full line is all that rings for it.
      const next = rig({ config, off, store: r.store });
      next.now = r.now;
      await next.pass([pace(sess(60), 150)]);
      assert.deepEqual([next.rang(), next.posts], [[], []], why);
    }
  });
}

test("the projection lines of the weekly limits, a model's own among them, ring the same whatever the value", async () => {
  for (const off of [true, false]) {
    const seen = [];
    for (const v of ['all', 'full', 'none', undefined]) {
      const r = rig({ config: set(v), off });
      await r.pass([sess(10), pace(week(A, 50), 130), pace(week(F, 60), 120)]);
      await r.pass([sess(10), pace(week(A, 51), 131), pace(week(F, 61), 121)]);
      seen.push([r.ntfy, r.copies, r.posts, r.count()]);
    }
    const [ntfy, copies, posts] = seen[0];
    assert.deepEqual([ntfy.length, copies.length, posts.length], [2, off ? 2 : 0, 2]);
    assert.deepEqual(ntfy.map(m => m.split(' projected')[0]), [A, F]);
    for (const s of seen.slice(1)) assert.deepEqual(s, seen[0]);
  }
});
