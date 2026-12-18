// The notifier's own retries (board 8481d564): an alert that was not sent is tried again
// at every five-minute pass, and these now read what the day-limited alerts learned in
// §106: a #pepper post that may have gone counts as sent (not posted again every five
// minutes while ntfy is down too), and the "not sent" line is said once for the alert
// until a send of it works. No real send: ntfy and the poster are fakes throughout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runNotifier, entrySender } from '../collectors/notifier.mjs';
import { entryAlert, sendAlert, NOTIFIER_FORGET_MS } from '../notify.mjs';
import * as notify from '../notify.mjs';
import { realPanel } from './helpers/real-panel.mjs';

const MIN = 60e3;
const T0 = Date.parse('2026-12-15T21:00:00Z');
const NOT_SENT_LINE = 'push: the #pepper copy of an alert was not sent (discord-post exited 3: Discord or the network failed)';
const MAYBE_LINE = 'push: an alert\'s #pepper copy may have posted (the poster failed after the request was out); it counts as sent, so it is not posted again';
const off = async () => ({ sent: false, reason: 'no topic configured' });

// One alert raised at every pass while `failing` (a job that failed), sent through the
// server's own chain: entrySender, then entryAlert, then sendAlert with fake channels.
const snapshotOf = failing => ({ crons: { status: 'ok', data: [{ name: 'backup', label: 'backup', ok: !failing, last: 'failed' }] }, ingestCrons: { status: 'ok', data: [] }, usage: { status: 'ok', data: { limits: realPanel([]) } } });
function rig({ discord, ntfy = off }) {
  const store = {};
  const lines = [];
  let posts = 0;
  const clock = { t: T0 };
  const job = { failing: true };
  const alert = entryAlert({
    topic: null, clock: () => clock.t, logError: l => lines.push(l), notSent: new Set(), tried: new Map(),
    send: args => sendAlert({ ...args, ntfy, discord: async m => { posts++; return discord(m); } })
  });
  const pass = () => runNotifier({
    snapshot: snapshotOf(job.failing), config: {}, now: clock.t,
    readSent: async () => store, writeSent: async next => { for (const k of Object.keys(store)) delete store[k]; Object.assign(store, next); },
    send: entrySender({ alert })
  });
  return { store, lines, clock, job, pass, posts: () => posts };
}

// Fails on 7bca294: entryAlert read only `sent`, so a maybe was posted again at every pass.
test('8481d564: a #pepper post that may have gone counts as sent for the notifier, said once; it is not posted again at the next passes', async () => {
  const r = rig({ discord: async () => ({ sent: false, reason: 'discord-post exited 3', maybe: true }) });
  const first = await r.pass();
  assert.equal(first.sent, 1, 'counted as sent');
  for (let k = 1; k <= 12; k++) { r.clock.t = T0 + k * 5 * MIN; assert.equal((await r.pass()).sent, 0); }
  assert.equal(r.posts(), 1, 'posted once in an hour of passes');
  assert.deepEqual(r.lines, [NOT_SENT_LINE, MAYBE_LINE]);
  // entryAlert's answer says so; only `true` is a maybe.
  const lines = [];
  const send = maybe => entryAlert({ topic: null, logError: l => lines.push(l), notSent: new Set(), tried: new Map(), send: args => sendAlert({ ...args, ntfy: off, discord: async () => ({ sent: false, reason: 'discord-post exited 3', maybe }) }) });
  const yes = await send(true)({ keys: ['k'], title: 'JarvisOS', message: 'm', feed: 'jarvis' });
  assert.deepEqual([yes.sent, yes.maybe], [true, true]);
  assert.equal(lines.at(-1), MAYBE_LINE.replace('#pepper', '#jarvis'), 'names the feed');
  for (const v of [false, 'yes', 1, undefined]) {
    const n = lines.length;
    const no = await send(v)({ keys: ['k'], title: 'JarvisOS', message: 'm' });
    assert.equal(no.sent, false, String(v));
    assert.equal(no.maybe, undefined, String(v));
    assert.ok(!lines.slice(n).includes(MAYBE_LINE), String(v));
  }
});

// A sure failure is still not sent, so the next pass tries it again; its line is said once
// until a send of it works. Fails on 7bca294 (the line at every pass).
test('8481d564: a sure failure is tried at every pass, its "not sent" line said once until a send works, then again at the next failure', async () => {
  const state = { up: false };
  const r = rig({ discord: async () => (state.up ? { sent: true, reason: null } : { sent: false, reason: 'discord-post exited 3' }) });
  for (let k = 0; k < 6; k++) { r.clock.t = T0 + k * 5 * MIN; assert.equal((await r.pass()).sent, 0); }
  assert.equal(r.posts(), 6, 'tried at every pass');
  assert.deepEqual(r.lines, [NOT_SENT_LINE], 'said once');
  state.up = true;
  r.clock.t += 5 * MIN;
  assert.equal((await r.pass()).sent, 1);
  assert.deepEqual(Object.keys(r.store), ['cron:launchd:backup']);
  // The job runs clean, then fails again: a new alert, and its failure is said again.
  r.job.failing = false;
  r.clock.t += 5 * MIN;
  await r.pass();
  assert.deepEqual(Object.keys(r.store), [], 'forgotten');
  r.job.failing = true;
  state.up = false;
  r.clock.t += 5 * MIN;
  assert.equal((await r.pass()).sent, 0);
  assert.deepEqual(r.lines, [NOT_SENT_LINE, NOT_SENT_LINE]);
});

test('8481d564: the notifier\'s log key is its entry\'s alert keys in any order; a key not tried for an hour is forgotten; an entry with no keys is said every time', async () => {
  const lines = [];
  const clock = { t: T0 };
  const notSent = new Set(), tried = new Map();
  const seen = [];
  const alert = entryAlert({ topic: null, clock: () => clock.t, logError: l => lines.push(l), notSent, tried, send: args => { seen.push(args.logKey); return sendAlert({ ...args, ntfy: off, discord: async () => ({ sent: false, reason: 'discord-post exited 3' }) }); } });
  await alert({ keys: ['cron:b:failed', 'cron:a:failed'], title: 'JarvisOS', message: 'm' });
  await alert({ keys: ['cron:a:failed', 'cron:b:failed'], title: 'JarvisOS', message: 'm' });
  assert.equal(lines.length, 1, 'one alert, whatever the order of its keys');
  assert.equal(seen[0], seen[1]);
  assert.equal(seen[0], 'notifier:cron:a:failed\ncron:b:failed');
  // Tried again 59 minutes on: still said already.
  clock.t = T0 + NOTIFIER_FORGET_MS - 1;
  await alert({ keys: ['cron:a:failed', 'cron:b:failed'], title: 'JarvisOS', message: 'm' });
  assert.equal(lines.length, 1);
  // Not tried for an hour (its alert went away and came back): said again, and the other is let go.
  await alert({ keys: ['x:y'], title: 'JarvisOS', message: 'm' });
  assert.equal(lines.length, 2);
  clock.t += NOTIFIER_FORGET_MS;
  await alert({ keys: ['cron:a:failed', 'cron:b:failed'], title: 'JarvisOS', message: 'm' });
  assert.equal(lines.length, 3, 'said again after an hour untried');
  assert.deepEqual([...tried.keys()], ['notifier:cron:a:failed\ncron:b:failed'], 'x:y, untried for an hour, is let go');
  assert.deepEqual([...notSent], ['notifier:cron:a:failed\ncron:b:failed']);
  assert.equal(NOTIFIER_FORGET_MS, 60 * MIN);
  // No keys, or keys that are not strings: no log key, so said every time, as before.
  for (const keys of [[], undefined, [7], 'k']) {
    const n = lines.length;
    await alert({ keys, title: 'JarvisOS', message: 'm' });
    await alert({ keys, title: 'JarvisOS', message: 'm' });
    assert.equal(lines.length, n + 2, String(keys));
    assert.equal(seen.at(-1), null);
  }
  // A clock that is no time forgets everything rather than keeping it for good.
  clock.t = NaN;
  await alert({ keys: ['z'], title: 'JarvisOS', message: 'm' });
  assert.deepEqual([...notSent], ['notifier:z']);
});

// The notifier's keys are its own: a long outage of many alerts never fills the set the
// three day-limited alerts use (notify.mjs NOT_SENT_MAX), whose lines would then be said
// at every try again.
test('8481d564: the notifier keeps its keys apart from the day-limited alerts\'', async () => {
  const lines = [];
  const down = async () => ({ sent: false, reason: 'discord-post exited 3' });
  const alert = entryAlert({ topic: null, logError: l => lines.push(l), send: args => sendAlert({ ...args, ntfy: off, discord: down }) });
  for (let i = 0; i < notify.NOT_SENT_MAX + 6; i++) await alert({ keys: [`k${i}`], title: 'JarvisOS', message: 'm' });
  const n = lines.length;
  for (let i = 0; i < 3; i++) await sendAlert({ topic: null, title: 'JarvisOS', message: 'm', ntfy: off, discord: down, logError: l => lines.push(l), logKey: 'tunnel:loopback:cf-ray' });
  assert.equal(lines.length, n + 1, 'the tunnel\'s line once: its set has room');
});

// Ultron's 12-15 low 3 on §108 (board 96a87bdb): a maybe counts as sent, but sendFeedAlert
// had already put its log key in the "said" set, so the next sure failure of that alert
// (raised again within the hour) logged nothing. A maybe now lets the key go, for the
// notifier and for the day-limited alerts alike. Fails on 19f20ce.
test('96a87bdb low 3: after a maybe, the next sure failure of the same alert is said again', async () => {
  const state = { maybe: true };
  const r = rig({ discord: async () => ({ sent: false, reason: 'discord-post exited 3', ...(state.maybe ? { maybe: true } : {}) }) });
  assert.equal((await r.pass()).sent, 1);
  // The job runs clean, then fails again ten minutes later, and this time nothing went.
  r.job.failing = false;
  r.clock.t += 5 * MIN;
  await r.pass();
  r.job.failing = true;
  state.maybe = false;
  r.clock.t += 5 * MIN;
  assert.equal((await r.pass()).sent, 0);
  assert.deepEqual(r.lines, [NOT_SENT_LINE, MAYBE_LINE, NOT_SENT_LINE]);

  // The day-limited alerts (sendAlertOrThrow with its own logKey) likewise.
  const lines = [];
  const notSent = new Set();
  const base = { topic: null, title: 'JarvisOS', message: 'm', ntfy: off, logError: l => lines.push(l), notSent, logKey: 'tunnel:loopback:cf-ray' };
  const maybe = await notify.sendAlertOrThrow({ ...base, discord: async () => ({ sent: false, reason: 'discord-post exited 3', maybe: true }) });
  assert.equal(maybe.maybe, true);
  assert.deepEqual([...notSent], [], 'the key is let go');
  await assert.rejects(notify.sendAlertOrThrow({ ...base, discord: async () => ({ sent: false, reason: 'discord-post exited 3' }) }), { code: 'ENOTSENT' });
  assert.deepEqual(lines, [NOT_SENT_LINE, MAYBE_LINE, NOT_SENT_LINE]);
  // With no key, no key is let go.
  assert.deepEqual([...notSent], ['tunnel:loopback:cf-ray']);
  await notify.sendAlertOrThrow({ ...base, logKey: null, discord: async () => ({ sent: false, reason: 'discord-post exited 3', maybe: true }) });
  assert.deepEqual([...notSent], ['tunnel:loopback:cf-ray']);
});

// Ultron's 12-17 L2 on board d89ab36f: the board token's #pepper half (server.mjs) called
// sendFeedAlert alone, so a `maybe` left `board-token-off` in the "said" set and the next
// removal's sure failure logged nothing. sendFeedAlertOnce lets the key go, as mayHaveGone
// does. Fails on b2af8da (no such export; and server.mjs's feed half used sendFeedAlert).
test('d89ab36f L2: sendFeedAlertOnce lets a maybe\'s key go and says so; the next sure failure is said again', async () => {
  const lines = [];
  const notSent = new Set();
  const maybePost = async () => ({ sent: false, reason: 'discord-post exited 3', maybe: true });
  const down = async () => ({ sent: false, reason: 'discord-post exited 3' });
  const up = async () => ({ sent: true, reason: null });
  const base = { title: 'JarvisOS', message: 'm', logError: l => lines.push(l), notSent, logKey: 'board-token-off' };
  const r = await notify.sendFeedAlertOnce({ ...base, discord: maybePost });
  assert.deepEqual(r, { sent: false, reason: 'discord-post exited 3', maybe: true }, 'sendFeedAlert\'s own answer, maybe and all');
  assert.deepEqual([...notSent], [], 'the key is let go');
  await notify.sendFeedAlertOnce({ ...base, discord: down });
  assert.deepEqual(lines, [NOT_SENT_LINE, MAYBE_LINE, NOT_SENT_LINE]);
  // A sure failure keeps its key (said once until a send works), as sendFeedAlert does.
  assert.deepEqual([...notSent], ['board-token-off']);
  await notify.sendFeedAlertOnce({ ...base, discord: down });
  assert.equal(lines.length, 3);
  // A post that went: the key goes, and nothing more is said.
  assert.deepEqual(await notify.sendFeedAlertOnce({ ...base, discord: up }), { sent: true, reason: null });
  assert.deepEqual([...notSent], []);
  assert.equal(lines.length, 3);
  // With no key: the maybe line, and no key in the set.
  await notify.sendFeedAlertOnce({ ...base, logKey: null, discord: maybePost });
  assert.deepEqual(lines.slice(3), [NOT_SENT_LINE, MAYBE_LINE]);
  assert.deepEqual([...notSent], []);
  // The other keys in the set are left alone.
  notSent.add('board-token-changed');
  await notify.sendFeedAlertOnce({ ...base, discord: maybePost });
  assert.deepEqual([...notSent], ['board-token-changed']);
});
