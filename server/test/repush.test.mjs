// Re-sends of pushes nobody opened (lib/repush.mjs; board a75fa56b): the config flag, the
// ledger's schedule, cap, quiet hours, rate limits and restart, what counts as
// acknowledged, the push service's re-send and its onPushed hook, the local alerts' hook
// and state, and server.mjs's wiring. Every name, key and time here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createECDH, randomBytes } from 'node:crypto';
import { makeChatEnv, openStream } from './helpers/chat-env.mjs';
import {
  createRepush, readRepushConfig, acknowledgedBy, REPUSH_BODIES, REPUSH_KINDS, ACK_WORDS, NO_TIER_WORDS,
  REPUSH_EVERY_MS, REPUSH_MAX, REPUSH_MISS_MAX, REPUSH_GAP_MS, REPUSH_PER_HOUR, REPUSH_PER_DAY,
  REPUSH_URGENT_RESERVE_HOUR, REPUSH_URGENT_RESERVE_DAY, REPUSH_KEY_PER_DAY, RESTART_HOLD_MS, ENTRY_KEEP_MS, ENTRIES_MAX, FILE_VERSION
} from '../lib/repush.mjs';
import { createSentStore } from '../lib/sent-store.mjs';
import { cardTag } from '../lib/card-notices.mjs';
import { cardId } from '../lib/approval-wait.mjs';
import { isQuiet } from '../lib/events.mjs';
import { createPushService, payloadFor, BODIES, ALERT_FALLBACK_TITLE } from '../lib/chat-push.mjs';
import { vapidKeys, newVapidKeys, decrypt, b64u } from '../lib/webpush.mjs';
import { REMINDER_TAIL } from '../lib/approval-wait.mjs';
import { createLocalAlerts, checkLocalAlert, alertKey } from '../lib/local-alerts.mjs';

const MIN = 60e3;
// Local times, so the quiet hours are the server's own in any timezone.
const NOON = new Date(2026, 11, 15, 12, 0).getTime();
const EVENING = new Date(2026, 11, 15, 22, 55).getTime();
const SEVEN = new Date(2026, 11, 16, 7, 0).getTime();
const K = n => `local:other:${String(n).padStart(12, '0')}`;

const memStore = (initial = {}) => {
  const s = { value: initial, writes: 0, fail: false };
  s.read = async () => s.value;
  s.write = async next => { if (s.fail) throw Object.assign(new Error('disk'), { code: 'ENOSPC' }); s.value = JSON.parse(JSON.stringify(next)); s.writes++; };
  return s;
};
const kit = ({ store = memStore(), reach = () => ({ tried: 2, reached: 2 }), ack = () => null, quiet = () => false, kinds = null } = {}) => {
  const logs = [];
  const sends = [];
  const r = createRepush({ store, send: async (kind, opts) => { sends.push({ kind, ...opts }); return reach(kind); }, acknowledged: async e => ack(e), quiet, log: l => logs.push(l), ...(kinds ? { kinds } : {}) });
  return { r, logs, sends, store };
};
// A step each minute from `base + from` to `base + to` minutes: [[minute, status]] for
// every step that did not answer "none".
async function run(r, base, from, to) {
  const out = [];
  for (let m = from; m <= to; m++) {
    const s = await r.step(base + m * MIN);
    if (s.status !== 'none') out.push([m, s.status]);
  }
  return out;
}
const span = (from, to, status) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, status]);

// ---- the config flag ----

test('readRepushConfig: off unless enabled is exactly true; kinds narrows what is re-sent; anything else is a problem line and off', () => {
  for (const config of [undefined, null, {}, { repush: null }, { repush: { enabled: false } }, { repush: {} }]) {
    assert.deepEqual(readRepushConfig(config), { on: false, kinds: [], problems: [] }, JSON.stringify(config));
  }
  assert.deepEqual(readRepushConfig({ repush: { enabled: true } }), { on: true, kinds: ['approval', 'chat', 'alert'], problems: [] });
  assert.deepEqual(readRepushConfig({ repush: { enabled: true, kinds: ['alert', 'approval'] } }), { on: true, kinds: ['approval', 'alert'], problems: [] });
  for (const [repush, words] of [
    [[], 'repush is not an object; re-sends stay off'],
    ['on', 'repush is not an object; re-sends stay off'],
    [{ enabled: 'true' }, 'repush.enabled must be true or false; re-sends stay off'],
    [{ enabled: 1 }, 'repush.enabled must be true or false; re-sends stay off'],
    [{ enabled: true, kinds: [] }, 'repush.kinds must be a list of approval, chat, alert; re-sends stay off'],
    [{ enabled: true, kinds: 'alert' }, 'repush.kinds must be a list of approval, chat, alert; re-sends stay off'],
    [{ enabled: true, kinds: ['alert', 'limit'] }, 'repush.kinds must be a list of approval, chat, alert; re-sends stay off']
  ]) {
    const got = readRepushConfig({ repush });
    assert.equal(got.on, false, JSON.stringify(repush));
    assert.deepEqual(got.kinds, []);
    assert.deepEqual(got.problems, [words]);
  }
  const extra = readRepushConfig({ repush: { enabled: true, everyMin: 1 } });
  assert.equal(extra.on, true);
  assert.deepEqual(extra.problems, ['repush.everyMin is not a setting (only "enabled" and "kinds"); it is ignored']);
});

test('the numbers: every 10 minutes, three times, and the three fixed lines are the whole of what a re-send says', () => {
  assert.equal(REPUSH_EVERY_MS, 10 * MIN);
  assert.equal(REPUSH_MAX, 3);
  assert.equal(REPUSH_GAP_MS, 2 * MIN);
  assert.deepEqual([REPUSH_PER_HOUR, REPUSH_PER_DAY, REPUSH_URGENT_RESERVE_HOUR, REPUSH_URGENT_RESERVE_DAY, REPUSH_KEY_PER_DAY], [6, 20, 2, 6, 6]);
  assert.equal(RESTART_HOLD_MS, 5 * MIN);
  assert.deepEqual(REPUSH_KINDS, ['approval', 'chat', 'alert']);
  assert.deepEqual(REPUSH_BODIES, { approval: 'An approval card is still waiting', chat: 'A message from Jarvis is still unread', alert: 'A local alert is still not acknowledged' });
  assert.ok(Object.isFrozen(REPUSH_BODIES) && Object.isFrozen(REPUSH_KINDS));
});

// ---- the schedule and the cap ----

test('an unopened push is sent again at 10, 20 and 30 minutes, then stops at the cap and says there is no Pushover tier', async () => {
  const t = kit();
  assert.equal(t.r.note({ kind: 'approval', at: NOON }), true);
  assert.deepEqual(await run(t.r, NOON, 0, 90), [[10, 'sent'], [20, 'sent'], [30, 'sent']]);
  assert.deepEqual(t.sends, [{ kind: 'approval', urgent: true }, { kind: 'approval', urgent: true }, { kind: 'approval', urgent: true }]);
  assert.equal(t.r.size(), 0);
  assert.deepEqual(t.logs, [
    'repush: re-send 1 of 3 for the approval card went to 2 of 2 devices',
    'repush: re-send 2 of 3 for the approval card went to 2 of 2 devices',
    'repush: re-send 3 of 3 for the approval card went to 2 of 2 devices',
    `repush: the approval card was re-sent 3 times and is still not opened; ${NO_TIER_WORDS}`
  ]);
  assert.match(NO_TIER_WORDS, /no Pushover tier/);
});

test('a chat message and a local alert follow the same schedule, each in its own words in the log; one device is "1 device"', async () => {
  const chat = kit({ reach: () => ({ tried: 1, reached: 1 }) });
  chat.r.note({ kind: 'chat', at: NOON });
  assert.deepEqual(await run(chat.r, NOON, 0, 40), [[10, 'sent'], [20, 'sent'], [30, 'sent']]);
  assert.deepEqual(chat.sends[0], { kind: 'chat', urgent: false });
  assert.equal(chat.logs[0], 'repush: re-send 1 of 3 for the unread chat message went to 1 of 1 device');
  const alert = kit();
  alert.r.note({ kind: 'alert', key: K(7), urgent: true, at: NOON });
  assert.deepEqual(await run(alert.r, NOON, 0, 40), [[10, 'sent'], [20, 'sent'], [30, 'sent']]);
  assert.deepEqual(alert.sends[0], { kind: 'alert', urgent: true });
  assert.equal(alert.logs[0], 'repush: re-send 1 of 3 for local alert 000000000007 went to 2 of 2 devices');
});

test('note takes only a kind that is on, a key that fits it and a real time', () => {
  const t = kit();
  for (const bad of [undefined, {}, { kind: 'limit', at: NOON }, { kind: 'approval', key: 'chat', at: NOON }, { kind: 'alert', at: NOON }, { kind: 'alert', key: 'local:other:XYZ', at: NOON }, { kind: 'alert', key: `x${K(1)}`, at: NOON }, { kind: 'chat', at: NaN }, { kind: 'chat' }]) {
    assert.equal(t.r.note(bad), false, JSON.stringify(bad));
  }
  assert.equal(t.r.size(), 0);
  const only = kit({ kinds: ['approval'] });
  assert.equal(only.r.note({ kind: 'chat', at: NOON }), false);
  assert.equal(only.r.note({ kind: 'approval', at: NOON }), true);
  assert.equal(only.r.size(), 1);
});

test('an approval entry is always urgent; an alert is urgent only when its push said so, as of its latest push', () => {
  const t = kit();
  t.r.note({ kind: 'approval', urgent: false, at: NOON });
  t.r.note({ kind: 'alert', key: K(1), urgent: true, at: NOON });
  t.r.note({ kind: 'alert', key: K(2), at: NOON });
  t.r.note({ kind: 'chat', urgent: true, at: NOON });
  const urgent = () => Object.fromEntries(t.r.view().entries.map(e => [e.key, e.urgent]));
  assert.deepEqual(urgent(), { approval: true, [K(1)]: true, [K(2)]: false, chat: false });
  t.r.note({ kind: 'alert', key: K(1), urgent: false, at: NOON + MIN });
  t.r.note({ kind: 'approval', at: NOON + MIN });
  assert.deepEqual(urgent(), { approval: true, [K(1)]: false, [K(2)]: false, chat: false });
});

// ---- acknowledged ----

test('an acknowledged entry is dropped with no re-send; the log says why only when a re-send went', async () => {
  const early = kit({ ack: () => 'opened' });
  early.r.note({ kind: 'chat', at: NOON });
  assert.deepEqual(await run(early.r, NOON, 5, 40), []);
  assert.equal(early.r.size(), 0);
  assert.deepEqual(early.logs, []);
  assert.deepEqual(early.sends, []);

  let why = null;
  const later = kit({ ack: () => why });
  later.r.note({ kind: 'approval', at: NOON });
  assert.deepEqual(await run(later.r, NOON, 0, 12), [[10, 'sent']]);
  why = 'answered';
  assert.deepEqual(await run(later.r, NOON, 13, 40), []);
  assert.equal(later.r.size(), 0);
  assert.equal(later.logs.at(-1), `repush: the approval card needs no more re-sends after 1 (${ACK_WORDS.answered})`);
  assert.equal(later.sends.length, 1);
});

test('only one of the fixed reasons ends an entry: any other answer, or a check that throws, reads as not yet, and the cap still ends it', async () => {
  for (const ack of [() => 'maybe', () => true, () => 'constructor', () => { throw new Error('no'); }]) {
    const t = kit({ ack });
    t.r.note({ kind: 'chat', at: NOON });
    assert.deepEqual(await run(t.r, NOON, 0, 40), [[10, 'sent'], [20, 'sent'], [30, 'sent']]);
    assert.equal(t.r.size(), 0);
  }
  assert.deepEqual(Object.keys(ACK_WORDS), ['opened', 'seen', 'answered', 'acked', 'gone', 'off']);
});

test('the check is given a copy of the entry: its kind, key and last push', async () => {
  const seen = [];
  const t = kit({ ack: e => { seen.push(e); e.count = 99; return null; } });
  t.r.note({ kind: 'alert', key: K(3), at: NOON });
  await t.r.step(NOON + MIN);
  assert.deepEqual(seen, [{ kind: 'alert', key: K(3), urgent: false, since: NOON, lastAt: NOON, count: 99, misses: 0, nextAt: NOON + 10 * MIN }]);
  assert.equal(t.r.view().entries[0].count, 0);
});

test('acknowledgedBy: the Chat open on a device at or after the last push, no card left open, an alert acked, gone or switched off, or a device seen since', async () => {
  const devices = [{ id: 'a', lastSeenAt: NOON - MIN, push: true }, { id: 'b', lastSeenAt: null, push: true }];
  const streams = {};
  let cards = 1;
  let alert = null;
  const asked = [];
  const ack = acknowledgedBy({ devices: () => devices, lastStream: id => streams[id] ?? null, openCards: () => cards, alertState: async key => { asked.push(key); return alert; } });
  const chat = { kind: 'chat', key: 'chat', lastAt: NOON };
  const card = { kind: 'approval', key: 'approval', lastAt: NOON };
  const local = { kind: 'alert', key: K(1), lastAt: NOON };
  for (const e of [chat, card, local]) assert.equal(await ack(e), null, e.kind);
  // A stream that closed before the push is no look; one closed at or after it, or open now, is.
  streams.b = NOON - 1;
  for (const e of [chat, card, local]) assert.equal(await ack(e), null, e.kind);
  streams.b = NOON;
  for (const e of [chat, card, local]) assert.equal(await ack(e), 'opened', e.kind);
  streams.b = 'open';
  for (const e of [chat, card, local]) assert.equal(await ack(e), 'opened', e.kind);
  delete streams.b;
  // No card open: answered, whatever the streams say; a chat message has no such end.
  cards = 0;
  assert.equal(await ack(card), 'answered');
  assert.equal(await ack(chat), null);
  cards = 2;
  assert.equal(await ack(card), null);
  // An alert's own state comes first; a device's signed-in request since the push is a look.
  for (const state of ['gone', 'acked', 'off']) { alert = state; assert.equal(await ack(local), state); }
  alert = 'other';
  assert.equal(await ack(local), null);
  alert = null;
  devices[0].lastSeenAt = NOON - 1;
  assert.equal(await ack(local), null);
  devices[0].lastSeenAt = NOON;
  assert.equal(await ack(local), 'seen');
  assert.equal(await ack(chat), null, 'a page request is no look at the Chat');
  assert.equal(await ack(card), null);
  assert.ok(asked.every(k => k === K(1)));
  // A paired device that takes no push was never told, so its look is no look: a desktop
  // browser left on the Chat tab all day, or a hidden page asking for new messages.
  devices[0].lastSeenAt = NOON - MIN;
  for (const mac of [{ id: 'mac', lastSeenAt: NOON + MIN, push: false }, { id: 'mac', lastSeenAt: NOON + MIN }, { id: 'mac', lastSeenAt: NOON + MIN, push: 'yes' }, null]) {
    devices.push(mac);
    streams.mac = 'open';
    for (const e of [chat, card, local]) assert.equal(await ack(e), null, `${e.kind} ${JSON.stringify(mac)}`);
    streams.mac = NOON + MIN;
    for (const e of [chat, card, local]) assert.equal(await ack(e), null, `${e.kind} ${JSON.stringify(mac)}`);
    devices.pop();
  }
  delete streams.mac;
  // With no parts given nothing is acknowledged but a card (none is open).
  const bare = acknowledgedBy();
  assert.equal(await bare(chat), null);
  assert.equal(await bare(local), null);
  assert.equal(await bare(card), 'answered');
});

// ---- quiet hours ----

test('quiet hours: a chat message or an ordinary alert due after 23:00 waits for 07:00 and goes then if still unopened; the log says so once', async () => {
  for (const item of [{ kind: 'chat' }, { kind: 'alert', key: K(1) }]) {
    const t = kit({ quiet: at => isQuiet(at) });
    t.r.note({ ...item, at: EVENING });
    const night = (SEVEN - EVENING) / MIN; // 22:55 to 07:00
    assert.deepEqual(await run(t.r, EVENING, 0, night + 25), [...span(10, night - 1, 'quiet'), [night, 'sent'], [night + 10, 'sent'], [night + 20, 'sent']], item.kind);
    assert.equal(t.logs.filter(l => l === 'repush: 1 re-send waits for the end of quiet hours').length, 1);
    assert.equal(t.sends.length, 3);
  }
});

test('quiet hours: an approval card and an urgent alert do not wait, and one acknowledged in the night never goes', async () => {
  for (const item of [{ kind: 'approval' }, { kind: 'alert', key: K(1), urgent: true }]) {
    const t = kit({ quiet: at => isQuiet(at) });
    t.r.note({ ...item, at: EVENING });
    assert.deepEqual(await run(t.r, EVENING, 0, 60), [[10, 'sent'], [20, 'sent'], [30, 'sent']], item.kind);
  }
  let why = null;
  const t = kit({ quiet: at => isQuiet(at), ack: () => why });
  t.r.note({ kind: 'chat', at: EVENING });
  t.r.note({ kind: 'alert', key: K(2), at: EVENING });
  assert.deepEqual(await run(t.r, EVENING, 0, 30), span(10, 30, 'quiet'));
  assert.equal(t.logs[0], 'repush: 2 re-sends wait for the end of quiet hours');
  why = 'opened';
  assert.deepEqual(await run(t.r, EVENING, 31, (SEVEN - EVENING) / MIN + 30), []);
  assert.deepEqual(t.sends, []);
});

// ---- rate limits ----

test('one re-send a step, the urgent one first, and never two within two minutes', async () => {
  const t = kit();
  t.r.note({ kind: 'chat', at: NOON });
  t.r.note({ kind: 'approval', at: NOON });
  assert.deepEqual(await run(t.r, NOON, 0, 40), [[10, 'sent'], [11, 'gap'], [12, 'sent'], [20, 'sent'], [22, 'sent'], [30, 'sent'], [32, 'sent']]);
  assert.deepEqual(t.sends.map(s => s.kind), ['approval', 'chat', 'approval', 'chat', 'approval', 'chat']);
});

test('the hour: six re-sends, two of them the urgent ones\' alone; what is due waits and the log says so once a spell', async () => {
  const t = kit();
  for (let n = 1; n <= 5; n++) t.r.note({ kind: 'alert', key: K(n), at: NOON });
  const first = await run(t.r, NOON, 0, 14);
  assert.deepEqual(first, [[10, 'sent'], [11, 'gap'], [12, 'sent'], [13, 'gap'], [14, 'sent']]);
  t.r.note({ kind: 'approval', at: NOON + 15 * MIN });
  assert.deepEqual(await run(t.r, NOON, 15, 72), [
    [15, 'gap'], [16, 'sent'], [17, 'gap'], ...span(18, 24, 'capped'),
    [25, 'sent'], [26, 'gap'], ...span(27, 34, 'capped'),
    [35, 'sent'], [36, 'gap'], ...span(37, 69, 'capped'),
    [70, 'sent'], [71, 'gap'], [72, 'sent']
  ]);
  assert.deepEqual(t.sends.map(s => s.kind), ['alert', 'alert', 'alert', 'alert', 'approval', 'approval', 'approval', 'alert']);
  assert.equal(t.logs.filter(l => l === 'repush: over the re-send limit (6 an hour, 20 a day); what is due waits').length, 3);
});

test('the day: twenty re-sends, six of them the urgent ones\' alone, counted from the file', async () => {
  const old = n => Array.from({ length: n }, (_, i) => ({ at: NOON - 2 * 60 * MIN - i * MIN, key: 'chat', urgent: false }));
  const t = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent: old(14) }) });
  assert.equal(await t.r.load(NOON), 0);
  t.r.note({ kind: 'chat', at: NOON });
  t.r.note({ kind: 'approval', at: NOON });
  assert.deepEqual(await run(t.r, NOON, 0, 31), [[10, 'sent'], [11, 'gap'], ...span(12, 19, 'capped'), [20, 'sent'], [21, 'gap'], ...span(22, 29, 'capped'), [30, 'sent'], [31, 'gap']]);
  assert.deepEqual(t.sends.map(s => s.kind), ['approval', 'approval', 'approval']);
  const under = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent: old(13) }) });
  await under.r.load(NOON);
  under.r.note({ kind: 'chat', at: NOON });
  assert.deepEqual(await run(under.r, NOON, 0, 21), [[10, 'sent'], ...span(20, 21, 'capped')]);
  const full = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent: old(20) }) });
  await full.r.load(NOON);
  full.r.note({ kind: 'approval', at: NOON });
  assert.deepEqual(await run(full.r, NOON, 0, 12), span(10, 12, 'capped'));
  // A day after it went, a re-send no longer counts.
  const aged = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent: Array.from({ length: 20 }, () => ({ at: NOON - 24 * 60 * MIN + 10 * MIN, key: 'chat', urgent: false })) }) });
  await aged.r.load(NOON);
  aged.r.note({ kind: 'chat', at: NOON });
  assert.deepEqual(await run(aged.r, NOON, 9, 10), [[10, 'sent']]);
});

test('one alert key gets at most six re-sends a day across its instances; past that its entry ends and the others go on', async () => {
  const sent = Array.from({ length: 6 }, (_, i) => ({ at: NOON - 3 * 60 * MIN - i * MIN, key: K(1), urgent: false }));
  const t = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent }) });
  await t.r.load(NOON);
  t.r.note({ kind: 'alert', key: K(1), at: NOON });
  t.r.note({ kind: 'alert', key: K(2), at: NOON });
  assert.deepEqual(await run(t.r, NOON, 0, 10), [[10, 'sent']]);
  assert.deepEqual(t.r.view().entries.map(e => e.key), [K(2)]);
  assert.equal(t.logs[0], `repush: local alert 000000000001 has had 6 re-sends in a day; ${NO_TIER_WORDS}`);
  const five = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent: sent.slice(0, 5) }) });
  await five.r.load(NOON);
  five.r.note({ kind: 'alert', key: K(1), at: NOON });
  assert.deepEqual(await run(five.r, NOON, 0, 21), [[10, 'sent']]);
  assert.equal(five.r.size(), 0);
  // An entry that ends this way is not "over the limit": nothing is left waiting.
  const alone = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent }) });
  await alone.r.load(NOON);
  alone.r.note({ kind: 'alert', key: K(1), at: NOON });
  assert.deepEqual(await run(alone.r, NOON, 0, 12), []);
  assert.equal(alone.logs.length, 1);
  assert.equal(alone.r.size(), 0);
  // The cap is an alert's: the one "chat" key is every message's, and has only the shared caps.
  const chat = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent: sent.map(s => ({ ...s, key: 'chat' })) }) });
  await chat.r.load(NOON);
  chat.r.note({ kind: 'chat', at: NOON });
  assert.deepEqual(await run(chat.r, NOON, 0, 10), [[10, 'sent']]);
});

// ---- misses, no devices, age ----

test('a re-send that reaches no device is tried again an interval later, three times, counts against no cap, and then stops', async () => {
  for (const reach of [() => ({ tried: 2, reached: 0 }), () => { throw new Error('network'); }]) {
    const t = kit({ reach });
    t.r.note({ kind: 'chat', at: NOON });
    assert.deepEqual(await run(t.r, NOON, 0, 60), [[10, 'missed'], [20, 'missed'], [30, 'missed']]);
    assert.equal(t.r.size(), 0);
    assert.deepEqual(t.r.view().sent, []);
    assert.equal(t.logs.at(-1), `repush: a re-send for the unread chat message reached no device 3 times; ${NO_TIER_WORDS}`);
    assert.equal(REPUSH_MISS_MAX, 3);
  }
  const t = kit({ reach: () => ({ tried: 2, reached: 0 }) });
  t.r.note({ kind: 'chat', at: NOON });
  await run(t.r, NOON, 0, 10);
  assert.deepEqual(t.logs, ['repush: a re-send for the unread chat message reached none of 2 devices; tried again in 10 min']);
});

test('a miss does not use up the re-sends: one that then lands is re-send 1 of 3', async () => {
  let ok = false;
  const t = kit({ reach: () => (ok ? { tried: 1, reached: 1 } : { tried: 1, reached: 0 }) });
  t.r.note({ kind: 'approval', at: NOON });
  assert.deepEqual(await run(t.r, NOON, 0, 15), [[10, 'missed']]);
  ok = true;
  assert.deepEqual(await run(t.r, NOON, 16, 60), [[20, 'sent'], [30, 'sent'], [40, 'sent']]);
  assert.equal(t.logs[1], 'repush: re-send 1 of 3 for the approval card went to 1 of 1 device');
});

test('with no device to try nothing is counted and the entry waits; a day after its first push it is forgotten', async () => {
  for (const none of [{ tried: 0, reached: 0 }, null, { tried: 'two', reached: 2 }]) {
    const t = kit({ reach: () => none });
    t.r.note({ kind: 'chat', at: NOON });
    assert.deepEqual(await run(t.r, NOON, 0, 45), [[10, 'no-devices'], [20, 'no-devices'], [30, 'no-devices'], [40, 'no-devices']]);
    assert.equal(t.r.size(), 1);
    assert.deepEqual(t.logs, []);
    const e = t.r.view().entries[0];
    assert.deepEqual([e.count, e.misses], [0, 0]);
    assert.equal((await t.r.step(NOON + ENTRY_KEEP_MS - MIN)).status, 'no-devices');
    assert.equal((await t.r.step(NOON + ENTRY_KEEP_MS)).status, 'none');
    assert.equal(t.r.size(), 0);
    assert.equal(t.logs.at(-1), 'repush: the unread chat message is a day old; forgotten after 0 re-sends');
  }
});

test('a reached count above the tried count is the tried count; it is still one re-send', async () => {
  const t = kit({ reach: () => ({ tried: 1, reached: 5 }) });
  t.r.note({ kind: 'chat', at: NOON });
  assert.deepEqual(await t.r.step(NOON + 10 * MIN), { status: 'sent', kind: 'chat', tried: 1, reached: 1 });
});

// ---- a real push of the same item ----

test('a new push of the same item moves the next re-send an interval past it and keeps the count', async () => {
  const t = kit();
  t.r.note({ kind: 'approval', at: NOON });
  assert.deepEqual(await run(t.r, NOON, 0, 14), [[10, 'sent']]);
  t.r.note({ kind: 'approval', at: NOON + 15 * MIN });
  // An older push told late moves nothing back.
  t.r.note({ kind: 'approval', at: NOON + 5 * MIN });
  assert.deepEqual(await run(t.r, NOON, 15, 60), [[25, 'sent'], [35, 'sent']]);
  assert.equal(t.sends.length, REPUSH_MAX);
  assert.equal(t.r.size(), 0);
});

test('defer (an approval reminder) moves an entry that exists and never starts one', async () => {
  const t = kit();
  assert.equal(t.r.defer('approval', NOON), false);
  assert.equal(t.r.size(), 0);
  t.r.note({ kind: 'approval', at: NOON });
  assert.equal(t.r.defer('approval', NaN), false);
  assert.equal(t.r.defer('approval', NOON + 10 * MIN), true);
  assert.equal(t.r.view().entries[0].lastAt, NOON + 10 * MIN);
  // One told late moves nothing back.
  assert.equal(t.r.defer('approval', NOON + 2 * MIN), true);
  assert.equal(t.r.view().entries[0].lastAt, NOON + 10 * MIN);
  assert.deepEqual(await run(t.r, NOON, 10, 60), [[20, 'sent'], [30, 'sent'], [40, 'sent']]);
  // After the cap the entry is gone, so a later reminder starts nothing.
  assert.equal(t.r.defer('approval', NOON + 61 * MIN), false);
  assert.deepEqual(await run(t.r, NOON, 61, 120), []);
});

test('at most thirty entries: the one first pushed longest ago gives way', () => {
  const t = kit();
  for (let n = 1; n <= ENTRIES_MAX; n++) t.r.note({ kind: 'alert', key: K(n), at: NOON + (n === 4 ? -MIN : n) });
  assert.equal(t.r.size(), 30);
  t.r.note({ kind: 'chat', at: NOON + 99 });
  assert.equal(t.r.size(), 30);
  const keys = t.r.view().entries.map(e => e.key);
  assert.ok(!keys.includes(K(4)) && keys.includes('chat') && keys.includes(K(1)));
});

// ---- across a restart ----

test('a restart goes on from the file: nothing in the first five minutes, then one at a time, and three re-sends in all', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'repush-'));
  try {
    const path = join(dir, 'data', 'repush.json');
    const a = kit({ store: createSentStore(path) });
    assert.equal(await a.r.load(NOON), 0);
    a.r.note({ kind: 'approval', at: NOON });
    a.r.note({ kind: 'chat', at: NOON });
    assert.deepEqual(await run(a.r, NOON, 0, 12), [[10, 'sent'], [11, 'gap'], [12, 'sent']]);
    // The file: 0600, and kinds, keys, counts and times only.
    assert.equal((await stat(path)).mode & 0o077, 0);
    const text = await readFile(path, 'utf8');
    const file = JSON.parse(text);
    assert.deepEqual(Object.keys(file), ['v', 'entries', 'sent', 'ended']);
    assert.deepEqual(file.ended, { since: null, n: {} });
    assert.deepEqual(file.entries, [
      { kind: 'approval', key: 'approval', urgent: true, since: NOON, lastAt: NOON, count: 1, misses: 0, nextAt: NOON + 20 * MIN },
      { kind: 'chat', key: 'chat', urgent: false, since: NOON, lastAt: NOON, count: 1, misses: 0, nextAt: NOON + 22 * MIN }
    ]);
    assert.deepEqual(file.sent, [{ at: NOON + 10 * MIN, key: 'approval', urgent: true }, { at: NOON + 12 * MIN, key: 'chat', urgent: false }]);
    for (const words of Object.values(REPUSH_BODIES)) assert.ok(!text.includes(words));

    // The server is down from 12:12 to 12:25: both are overdue when it is back.
    const b = kit({ store: createSentStore(path) });
    assert.equal(await b.r.load(NOON + 25 * MIN), 2);
    assert.deepEqual(b.logs, ['repush: 2 unopened pushes carried over the restart; none is re-sent in the first 5 min']);
    assert.deepEqual(await run(b.r, NOON, 25, 60), [[30, 'sent'], [31, 'gap'], [32, 'sent'], [40, 'sent'], [42, 'sent']]);
    assert.deepEqual(b.sends.map(s => s.kind), ['approval', 'chat', 'approval', 'chat']);
    assert.equal(b.logs[1], 'repush: re-send 2 of 3 for the approval card went to 2 of 2 devices');
    assert.equal(a.sends.filter(s => s.kind === 'approval').length + b.sends.filter(s => s.kind === 'approval').length, REPUSH_MAX);
    assert.equal(a.sends.filter(s => s.kind === 'chat').length + b.sends.filter(s => s.kind === 'chat').length, REPUSH_MAX);
    assert.equal(b.r.size(), 0);
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')).entries, []);
    // One carried over says "1 unopened push"; an empty ledger says nothing.
    const c = kit({ store: memStore({ v: FILE_VERSION, entries: [file.entries[1]], sent: [] }) });
    assert.equal(await c.r.load(NOON + 25 * MIN), 1);
    assert.deepEqual(c.logs, ['repush: 1 unopened push carried over the restart; none is re-sent in the first 5 min']);
    const d = kit({ store: createSentStore(path) });
    assert.equal(await d.r.load(NOON + 70 * MIN), 0);
    assert.deepEqual(d.logs, []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a restored entry not yet due keeps its own time when that is later than the hold', async () => {
  const entry = { kind: 'chat', key: 'chat', urgent: false, since: NOON, lastAt: NOON, count: 0, misses: 0, nextAt: NOON + 10 * MIN };
  const t = kit({ store: memStore({ v: FILE_VERSION, entries: [entry], sent: [] }) });
  await t.r.load(NOON + MIN);
  assert.deepEqual(await run(t.r, NOON, 1, 12), [[10, 'sent']]);
  const held = kit({ store: memStore({ v: FILE_VERSION, entries: [entry], sent: [] }) });
  await held.r.load(NOON + 8 * MIN);
  assert.deepEqual(await run(held.r, NOON, 8, 14), [[13, 'sent']]);
});

test('load takes only what has the ledger\'s shape: a kind that is on, a key that fits, whole counts under the cap, real times', async () => {
  const good = { kind: 'alert', key: K(1), urgent: 'yes', since: NOON, lastAt: NOON, count: 2, misses: 9, nextAt: NOON + 10 * MIN, title: 'the secret folder' };
  const entries = [
    null, 'approval', [],
    { ...good, kind: 'limit' },
    { ...good, kind: 'approval' },
    { ...good, key: 'local:other:nothex' },
    { ...good, key: K(2), count: 3 },
    { ...good, key: K(3), count: -1 },
    { ...good, key: K(4), count: 1.5 },
    { ...good, key: K(5), since: null },
    { ...good, key: K(6), lastAt: 'x' },
    { ...good, key: K(7), nextAt: Infinity },
    good,
    { ...good, count: 0 },
    { kind: 'chat', key: 'chat', since: NOON, lastAt: NOON, count: 0, nextAt: NOON }
  ];
  const t = kit({ store: memStore({ v: FILE_VERSION, entries, sent: [null, { at: 'x', key: 'chat' }, { at: NOON, key: 7 }, { at: NOON, key: 'limit' }, { at: NOON, key: 'local:other:nothex' }, { at: NOON, key: 'constructor' }, { at: NOON - MIN, key: 'chat', urgent: 1, text: 'secret' }] }), kinds: ['approval', 'alert'] });
  assert.equal(await t.r.load(NOON), 1);
  assert.deepEqual(t.r.view(), {
    v: 1,
    entries: [{ kind: 'alert', key: K(1), urgent: false, since: NOON, lastAt: NOON, count: 2, misses: 3, nextAt: NOON + 10 * MIN }],
    sent: [{ at: NOON - MIN, key: 'chat', urgent: false }],
    ended: { since: null, n: {} }
  });
  for (const raw of [null, [], 'x', { v: 2, entries: [good] }, { entries: [good] }, { v: 1 }, { v: 1, entries: 'x', sent: 'y' }]) {
    const none = kit({ store: memStore(raw) });
    assert.equal(await none.r.load(NOON), 0, JSON.stringify(raw));
    assert.equal(none.r.size(), 0);
  }
  const broken = kit({ store: { read: async () => { throw new Error('no'); }, write: async () => {} } });
  assert.equal(await broken.r.load(NOON), 0);
});

test('an entry noted before the file is read wins over the file\'s; the file\'s sent list is kept to forty, newest', async () => {
  const mine = { kind: 'chat', key: 'chat', urgent: false, since: NOON, lastAt: NOON, count: 2, misses: 0, nextAt: NOON + 10 * MIN };
  const sent = Array.from({ length: 50 }, (_, i) => ({ at: NOON - (50 - i) * MIN, key: 'chat', urgent: false }));
  const t = kit({ store: memStore({ v: FILE_VERSION, entries: [mine], sent: [...sent.slice(25), ...sent.slice(0, 25)] }) });
  t.r.note({ kind: 'chat', at: NOON + MIN });
  assert.equal(await t.r.load(NOON + MIN), 0);
  assert.equal(t.r.view().entries[0].count, 0);
  assert.deepEqual(t.r.view().sent, sent.slice(10));
});

// ---- the clock, the file, one pass at a time ----

test('a clock set back never holds a re-send longer than one interval, and never opens a cap early', async () => {
  const t = kit();
  t.r.note({ kind: 'chat', at: NOON });
  const back = NOON - 60 * MIN;
  assert.deepEqual(await run(t.r, back, 0, 12), [[10, 'sent']]);
  const e = t.r.view().entries[0];
  assert.deepEqual([e.since, e.lastAt], [back, back]);

  const ahead = Array.from({ length: 6 }, () => ({ at: NOON + 30 * MIN, key: 'chat', urgent: true }));
  const c = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent: ahead }) });
  await c.r.load(NOON);
  c.r.note({ kind: 'approval', at: NOON - 10 * MIN });
  assert.deepEqual(await run(c.r, NOON, 0, 60), [[0, 'gap'], [1, 'gap'], ...span(2, 59, 'capped'), [60, 'sent']]);
});

test('the ledger is written only when it changed, and a write that fails is said once and tried again', async () => {
  const store = memStore();
  const t = kit({ store });
  await t.r.step(NOON);
  assert.equal(store.writes, 0);
  t.r.note({ kind: 'chat', at: NOON });
  await t.r.step(NOON + MIN);
  await t.r.step(NOON + 2 * MIN);
  assert.equal(store.writes, 1);
  store.fail = true;
  t.r.note({ kind: 'approval', at: NOON + 2 * MIN });
  await t.r.step(NOON + 3 * MIN);
  await t.r.step(NOON + 4 * MIN);
  assert.deepEqual(t.logs, ['repush: the ledger could not be written (ENOSPC); a restart would forget what is waiting']);
  assert.equal(store.value.entries.length, 1);
  store.fail = false;
  await t.r.step(NOON + 5 * MIN);
  assert.equal(store.value.entries.length, 2);
  assert.equal(store.writes, 2);
  store.fail = true;
  t.r.defer('approval', NOON + 5 * MIN);
  await t.r.step(NOON + 6 * MIN);
  assert.equal(t.logs.length, 2, 'a new failure after a good write is said again');
});

test('a second step while one is sending answers busy and sends nothing', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  let n = 0;
  const r = createRepush({ store: memStore(), send: async () => { n++; await gate; return { tried: 1, reached: 1 }; }, log: () => {} });
  r.note({ kind: 'chat', at: NOON });
  const first = r.step(NOON + 10 * MIN);
  await new Promise(res => setImmediate(res));
  const second = r.step(NOON + 10 * MIN);
  await new Promise(res => setImmediate(res));
  release();
  assert.deepEqual(await second, { status: 'busy' });
  assert.equal((await first).status, 'sent');
  assert.equal(n, 1);
  assert.equal((await r.step(NOON + 11 * MIN)).status, 'none');
});

test('an entry that gave way and was started again while its check was out is a new entry: the old one\'s end does not take it', async () => {
  let r = null;
  let once = false;
  const ack = async e => {
    if (e.kind !== 'chat' || once) return null;
    once = true;
    // Thirty newer entries push the chat's out; then a new message is pushed.
    for (let n = 1; n <= ENTRIES_MAX; n++) r.note({ kind: 'alert', key: K(n), at: NOON + MIN });
    r.note({ kind: 'chat', at: NOON + 2 * MIN });
    return 'opened';
  };
  r = createRepush({ store: memStore(), send: async () => ({ tried: 1, reached: 1 }), acknowledged: ack, log: () => {} });
  r.note({ kind: 'chat', at: NOON });
  await r.step(NOON + 2 * MIN);
  const chat = r.view().entries.find(e => e.key === 'chat');
  assert.deepEqual([chat?.since, chat?.count], [NOON + 2 * MIN, 0]);
  assert.deepEqual(r.view().ended, { since: null, n: {} }, 'and the old one is not counted as ended: nothing was dropped');
});

test('of two entries due, the one due longer goes first', async () => {
  const t = kit();
  t.r.note({ kind: 'alert', key: K(1), at: NOON + MIN });
  t.r.note({ kind: 'alert', key: K(2), at: NOON });
  assert.deepEqual(await run(t.r, NOON, 11, 13), [[11, 'sent'], [12, 'gap'], [13, 'sent']]);
  assert.match(t.logs[0], /for local alert 000000000002 /);
  assert.match(t.logs[1], /for local alert 000000000001 /);
});

// ---- the push service ----

const ORIGIN = 'https://mini.example.ts.net';
const receiver = () => {
  const e = createECDH('prime256v1');
  e.generateKeys();
  const auth = b64u(randomBytes(16));
  return { priv: e.getPrivateKey(), auth, sub: { endpoint: `https://web.push.apple.com/${randomBytes(6).toString('hex')}`, expirationTime: null, keys: { p256dh: b64u(e.getPublicKey()), auth } } };
};
// A chat env with a push service whose fetch the test controls (chat-push-reminder.test.mjs's).
async function pushEnv({ status = () => 201, vapid = true, onPushed, gate = null, service = {} } = {}) {
  const holder = { svc: null };
  const lazy = { on: () => holder.svc?.on() ?? false, publicKey: () => holder.svc?.publicKey() ?? null, testHosts: null };
  const env = await makeChatEnv({ routes: { push: lazy, config: {} } });
  const sent = [];
  const logs = [];
  const keys = vapid ? { ...vapidKeys(newVapidKeys().privateKey), subject: 'mailto:owner@example.com' } : null;
  holder.svc = createPushService({
    devices: env.devices, store: env.store, socket: env.socket, lastStream: id => env.routes.lastStream(id), vapid: keys,
    now: env.now, log: l => logs.push(l), startedAt: env.clock.t,
    fetchImpl: async (url, init) => { sent.push({ url, init }); if (gate) await gate; return { status: status(url), arrayBuffer: async () => new ArrayBuffer(0) }; },
    setTimer: () => ({}), clearTimer: () => {}, checkMs: 3600e3,
    ...(onPushed ? { onPushed } : {}), ...service
  });
  const device = async name => {
    const r = receiver();
    const d = await env.pair(name);
    const res = await env.call({ method: 'POST', path: '/api/push/subscription', headers: { cookie: d.cookie, origin: `http://127.0.0.1:${env.port}` }, body: r.sub });
    assert.equal(res.status, 200, res.text);
    return { ...d, r };
  };
  const opened = d => sent.filter(x => x.url === d.r.sub.endpoint).map(x => ({ ...JSON.parse(decrypt({ body: x.init.body, uaPrivate: d.r.priv, authSecret: d.r.auth })), headers: x.init.headers }));
  const close = async () => { holder.svc.stop(); await env.close(); };
  return { env, svc: holder.svc, sent, logs, device, opened, close };
}
const jarvisSays = (env, text) => env.store.append({ from: 'jarvis', kind: 'chat', text, clientId: `r${randomBytes(4).toString('hex')}` });

test('a re-send\'s payload: the item\'s fixed line alone, where its first push went, and nothing of an alert\'s own words', () => {
  assert.deepEqual(payloadFor('repush', ORIGIN, { item: 'approval' }), { web_push: 8030, notification: { title: 'Jarvis', body: 'An approval card is still waiting', navigate: `${ORIGIN}/#chat`, app_badge: 1 } });
  assert.deepEqual(payloadFor('repush', ORIGIN, { item: 'chat' }), { web_push: 8030, notification: { title: 'Jarvis', body: 'A message from Jarvis is still unread', navigate: `${ORIGIN}/#chat/new`, app_badge: 1 } });
  assert.deepEqual(payloadFor('repush', ORIGIN, { item: 'alert', title: 'the secret folder', body: 'rm it' }), { web_push: 8030, notification: { title: ALERT_FALLBACK_TITLE, body: 'A local alert is still not acknowledged', navigate: `${ORIGIN}/#overview` } });
  for (const bad of [null, 'approval', {}, { item: 'limit' }, { item: 'constructor' }, { item: 'the secret folder' }]) {
    assert.deepEqual(payloadFor('repush', ORIGIN, bad).notification, { title: 'Jarvis', body: REPUSH_BODIES.chat, navigate: `${ORIGIN}/#chat/new`, app_badge: 1 }, JSON.stringify(bad));
  }
});

test('resend goes to every device at once, even one that is looking: an approval\'s urgent under its Topic, a chat\'s normal, an alert\'s as its entry says', async () => {
  const told = [];
  const t = await pushEnv({ onPushed: e => told.push(e) });
  try {
    const phone = await t.device('phone');
    const pad = await t.device('pad');
    const s = await openStream({ port: t.env.port, headers: { cookie: phone.cookie } });
    assert.deepEqual(await t.svc.resend('approval'), { tried: 2, reached: 2 });
    assert.deepEqual(await t.svc.resend('chat', { urgent: true }), { tried: 2, reached: 2 });
    assert.deepEqual(await t.svc.resend('alert'), { tried: 2, reached: 2 });
    assert.deepEqual(await t.svc.resend('alert', { urgent: true }), { tried: 2, reached: 2 });
    assert.deepEqual(await t.svc.resend('alert', { urgent: 'yes' }), { tried: 2, reached: 2 });
    for (const d of [phone, pad]) {
      const got = t.opened(d);
      assert.deepEqual(got.map(g => [g.notification.body, g.headers.Urgency, g.headers.Topic]), [
        [REPUSH_BODIES.approval, 'high', 'jos-approval'],
        [REPUSH_BODIES.chat, 'normal', 'jos-chat-re-send'],
        [REPUSH_BODIES.alert, 'normal', 'jos-re-alert'],
        [REPUSH_BODIES.alert, 'high', 'jos-re-alert'],
        [REPUSH_BODIES.alert, 'normal', 'jos-re-alert']
      ]);
    }
    assert.deepEqual(told, [], 'a re-send is not a push to count re-sends from');
    await s.close();
  } finally { await t.close(); }
});

test('resend refuses an item with no fixed line, reaches none with push off, and says how many a refused send missed', async () => {
  const t = await pushEnv();
  try {
    await t.device('phone');
    for (const bad of ['limit', 'offline', 'constructor', 'rm -rf the secret folder', '', null, undefined, 7, { toString: () => 'chat' }]) {
      assert.deepEqual(await t.svc.resend(bad), { tried: 0, reached: 0 });
    }
    assert.equal(t.sent.length, 0);
    assert.equal(t.logs.filter(l => l === 'push: a re-send for an item with no fixed line was not sent').length, 9);
    for (const l of t.logs) assert.ok(!l.includes('secret'));
  } finally { await t.close(); }
  const off = await pushEnv({ vapid: false });
  try {
    assert.deepEqual(await off.svc.resend('chat'), { tried: 0, reached: 0 });
    assert.deepEqual(off.logs, []);
  } finally { await off.close(); }
  const refused = await pushEnv({ status: () => 500 });
  try {
    await refused.device('phone');
    assert.deepEqual(await refused.svc.resend('chat'), { tried: 1, reached: 0 });
  } finally { await refused.close(); }
});

test('a re-send the send queue drops is tried and not reached', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const t = await pushEnv({ gate, service: { sendConcurrency: 1, sendQueueMax: 1 } });
  try {
    for (const name of ['phone', 'pad', 'watch']) await t.device(name);
    const going = t.svc.resend('chat');
    await new Promise(res => setImmediate(res));
    release();
    assert.deepEqual(await going, { tried: 3, reached: 2 });
    assert.ok(t.logs.some(l => /a repush push to \w+ was dropped$/.test(l)));
  } finally { await t.close(); }
});

test('onPushed hears of an approval, a chat and a reminder push that reached a device, with its time; never of one that failed; a hook that throws fails no push', async () => {
  const told = [];
  const t = await pushEnv({ onPushed: e => told.push(e) });
  try {
    const phone = await t.device('phone');
    const at = t.env.clock.t;
    await t.env.store.openPermission({ requestId: 'abcde', tool: 'Bash', description: 'd', inputPreview: '' });
    await t.svc.idle();
    assert.deepEqual(told, [{ kind: 'approval', at }]);
    t.env.clock.t += 3 * MIN;
    await jarvisSays(t.env, 'hello');
    await t.svc.idle();
    assert.deepEqual(told.at(-1), { kind: 'chat', at: at + 3 * MIN });
    t.env.clock.t += 7 * MIN;
    assert.deepEqual(await t.svc.approvalReminder(`Inventlead has waited 10 min on an approval card. ${REMINDER_TAIL}`), { tried: 1, reached: 1, counted: 0 });
    assert.deepEqual(told.at(-1), { kind: 'reminder', at: at + 10 * MIN });
    assert.equal(told.length, 3);
    assert.equal(t.opened(phone).length, 3);
  } finally { await t.close(); }

  const failing = [];
  const bad = await pushEnv({ status: () => 500, onPushed: e => failing.push(e) });
  try {
    await bad.device('phone');
    await bad.env.store.openPermission({ requestId: 'abcde', tool: 'Bash', description: 'd', inputPreview: '' });
    await jarvisSays(bad.env, 'hello');
    await bad.svc.idle();
    assert.deepEqual(await bad.svc.approvalReminder(`Inventlead has waited 10 min on an approval card. ${REMINDER_TAIL}`), { tried: 1, reached: 0, counted: 0 });
    assert.deepEqual(failing, []);
  } finally { await bad.close(); }

  const thrower = await pushEnv({ onPushed: () => { throw new Error('hook'); } });
  try {
    const phone = await thrower.device('phone');
    await thrower.env.store.openPermission({ requestId: 'abcde', tool: 'Bash', description: 'd', inputPreview: '' });
    await jarvisSays(thrower.env, 'hello');
    await thrower.svc.idle();
    assert.deepEqual(await thrower.svc.approvalReminder(`Inventlead has waited 10 min on an approval card. ${REMINDER_TAIL}`), { tried: 1, reached: 1, counted: 0 });
    assert.deepEqual(thrower.opened(phone).map(g => g.notification.body).slice(0, 2).sort(), [BODIES.approval, BODIES.chat].sort());
  } finally { await thrower.close(); }
});

// The parts joined as server.mjs joins them: the push service's hook feeds the ledger, the
// ledger sends through the service, and the chat's own records say what was opened.
test('end to end: a card nobody opens is pushed again 10 minutes on in the fixed words; opening the Chat ends it; a reminder moves it and starts none', async () => {
  let ledger = null;
  const t = await pushEnv({ onPushed: told => (told.kind === 'reminder' ? ledger?.defer('approval', told.at) : ledger?.note(told)) });
  try {
    const logs = [];
    ledger = createRepush({
      store: memStore(), log: l => logs.push(l),
      send: (kind, opts) => t.svc.resend(kind, opts),
      acknowledged: acknowledgedBy({ devices: () => t.env.devices.list().filter(d => !d.revokedAt), lastStream: id => t.env.routes.lastStream(id), openCards: () => t.env.store.openPermissions().length })
    });
    const phone = await t.device('phone');
    const t0 = t.env.clock.t;
    // The channel's hold, as the live one gives it: the page can answer the card for hours.
    t.env.store.setPermissionHold(12 * 60 * MIN);
    // A reminder with no entry starts none.
    await t.svc.approvalReminder(`Inventlead has waited 10 min on an approval card. ${REMINDER_TAIL}`);
    assert.equal(ledger.size(), 0);
    await t.env.store.openPermission({ requestId: 'abcde', tool: 'Bash', description: 'rm -rf the secret folder', inputPreview: 'secret' });
    await t.svc.idle();
    assert.equal(ledger.size(), 1);
    assert.equal((await ledger.step(t0 + 9 * MIN)).status, 'none');
    t.env.clock.t = t0 + 10 * MIN;
    assert.deepEqual(await ledger.step(t.env.clock.t), { status: 'sent', kind: 'approval', tried: 1, reached: 1 });
    const got = t.opened(phone).at(-1);
    assert.deepEqual(got.notification, { title: 'Jarvis', body: REPUSH_BODIES.approval, navigate: '/#chat', app_badge: 1, tag: cardTag(t.env.store.openPermissions().map(cardId)) });
    assert.equal(got.headers.Urgency, 'high');
    // A reminder at 15 minutes moves the next re-send to 25.
    t.env.clock.t = t0 + 15 * MIN;
    await t.svc.approvalReminder(`Inventlead has waited 15 min on an approval card. ${REMINDER_TAIL}`);
    assert.equal((await ledger.step(t0 + 20 * MIN)).status, 'none');
    assert.equal(ledger.view().entries[0].nextAt, t0 + 25 * MIN);
    // The Chat opened on the phone: no more.
    t.env.clock.t = t0 + 21 * MIN;
    const s = await openStream({ port: t.env.port, headers: { cookie: phone.cookie } });
    assert.equal((await ledger.step(t0 + 25 * MIN)).status, 'none');
    assert.equal(ledger.size(), 0);
    assert.equal(logs.at(-1), `repush: the approval card needs no more re-sends after 1 (${ACK_WORDS.opened})`);
    for (const l of logs) assert.ok(!l.includes('secret') && !l.includes('Bash'));
    await s.close();
  } finally { await t.close(); }
});

test('end to end: a card the page can no longer answer (its window ended) gets no re-send', async () => {
  let ledger = null;
  const t = await pushEnv({ onPushed: told => ledger?.note(told) });
  try {
    const logs = [];
    ledger = createRepush({
      store: memStore(), log: l => logs.push(l),
      send: (kind, opts) => t.svc.resend(kind, opts),
      acknowledged: acknowledgedBy({ devices: () => t.env.devices.list().filter(d => !d.revokedAt), lastStream: id => t.env.routes.lastStream(id), openCards: () => t.env.store.openPermissions().length })
    });
    const phone = await t.device('phone');
    const t0 = t.env.clock.t;
    await t.env.store.openPermission({ requestId: 'abcde', tool: 'Bash', description: 'd', inputPreview: '' });
    await t.svc.idle();
    assert.equal(ledger.size(), 1);
    // With no hold from the channel the page's window is ten minutes.
    t.env.clock.t = t0 + 10 * MIN;
    assert.equal((await ledger.step(t.env.clock.t)).status, 'none');
    assert.equal(ledger.size(), 0);
    assert.equal(t.opened(phone).length, 1);
  } finally { await t.close(); }
});

test('end to end: an unread message is re-sent while no device looks at the Chat', async () => {
  let ledger = null;
  const t = await pushEnv({ onPushed: told => (told.kind === 'reminder' ? ledger?.defer('approval', told.at) : ledger?.note(told)) });
  try {
    ledger = createRepush({
      store: memStore(), log: () => {},
      send: (kind, opts) => t.svc.resend(kind, opts),
      acknowledged: acknowledgedBy({ devices: () => t.env.devices.list().filter(d => !d.revokedAt), lastStream: id => t.env.routes.lastStream(id), openCards: () => t.env.store.openPermissions().length })
    });
    const phone = await t.device('phone');
    const t0 = t.env.clock.t;
    await jarvisSays(t.env, 'the secret plan');
    await t.svc.idle();
    assert.deepEqual(ledger.view().entries.map(e => [e.kind, e.urgent, e.lastAt]), [['chat', false, t0]]);
    t.env.clock.t = t0 + 10 * MIN;
    assert.equal((await ledger.step(t.env.clock.t)).status, 'sent');
    const got = t.opened(phone).at(-1);
    assert.equal(got.notification.body, REPUSH_BODIES.chat);
    assert.equal(got.headers.Urgency, 'normal');
    assert.equal(got.headers.Topic, 'jos-chat-re-send');
  } finally { await t.close(); }
});

// ---- the local alerts ----

const alertValue = (over = {}) => checkLocalAlert({ title: 'The invented job failed', body: 'MARKER details', severity: 'warning', kind: 'other', ...over }).value;
const alerts = ({ reach = () => ({ tried: 2, reached: 2 }), onPushed, isAcked = () => false, killed = () => false } = {}) => {
  const c = { t: NOON };
  const s = createLocalAlerts({ now: () => c.t, mono: () => c.t, log: () => {}, push: () => reach, isAcked, killed, ...(onPushed ? { onPushed } : {}) });
  return { c, s };
};

test('local alerts tell onPushed of each push that reached a device: its key, whether it is urgent and when; never an info alert, a jarvis-back one or one that reached nobody', async () => {
  const told = [];
  const a = alerts({ onPushed: e => told.push(e) });
  await a.s.post(alertValue());
  assert.deepEqual(told, [{ key: alertKey('other', 'The invented job failed'), urgent: false, at: NOON }]);
  a.c.t += MIN;
  await a.s.post(alertValue({ title: 'Disk nearly full', severity: 'critical' }));
  assert.deepEqual(told.at(-1), { key: alertKey('other', 'Disk nearly full'), urgent: true, at: NOON + MIN });
  await a.s.post(alertValue({ title: 'Jarvis failed to start', kind: 'jarvis-down' }));
  assert.deepEqual(told.at(-1), { key: alertKey('jarvis-down', 'Jarvis failed to start'), urgent: true, at: NOON + MIN });
  assert.equal(told.length, 3);

  const quiet = [];
  const b = alerts({ onPushed: e => quiet.push(e) });
  await b.s.post(alertValue({ severity: 'info' }));
  await b.s.post(alertValue({ title: 'Jarvis is answering again', kind: 'jarvis-back' }));
  assert.deepEqual(quiet, []);
  const missed = [];
  const m = alerts({ onPushed: e => missed.push(e), reach: () => ({ tried: 2, reached: 0 }) });
  await m.s.post(alertValue());
  const off = alerts({ onPushed: e => missed.push(e), reach: () => ({ off: true, tried: 0, reached: 0 }) });
  await off.s.post(alertValue());
  assert.deepEqual(missed, []);
  const thrower = alerts({ onPushed: () => { throw new Error('hook'); } });
  const r = await thrower.s.post(alertValue());
  assert.deepEqual([r.status, r.body.push, r.body.devices], [200, 'on', { tried: 2, reached: 2 }]);
});

test('pushState: gone when not raised, cleared or an info alert; acked under an active ack; off with the kill file; else null', async () => {
  let acked = false;
  let killed = false;
  const asked = [];
  const a = alerts({ isAcked: async alert => { asked.push(alert); return acked; }, killed: () => killed });
  const key = alertKey('other', 'The invented job failed');
  for (const none of [key, undefined, null, 7, 'local:other:000000000000']) assert.equal(await a.s.pushState(none), 'gone');
  await a.s.post(alertValue());
  asked.length = 0;
  assert.equal(await a.s.pushState(key), null);
  assert.deepEqual(asked.map(x => [x.key, x.kind, x.since]), [[key, 'local', NOON]]);
  killed = true;
  assert.equal(await a.s.pushState(key), 'off');
  acked = true;
  assert.equal(await a.s.pushState(key), 'acked');
  acked = false;
  killed = false;
  // A check that throws reads as "no", as in post.
  const broken = alerts({ isAcked: async () => { throw new Error('no file'); }, killed: () => { throw new Error('no folder'); } });
  await broken.s.post(alertValue());
  assert.equal(await broken.s.pushState(key), null);
  // Posted again as info: a notice now.
  a.c.t += 11 * MIN;
  await a.s.post(alertValue({ severity: 'info' }));
  assert.equal(await a.s.pushState(key), 'gone');
  await a.s.post(alertValue());
  assert.equal(await a.s.pushState(key), null);
  a.s.clear({ key });
  assert.equal(await a.s.pushState(key), 'gone');
  // Forgotten a day after it was last raised.
  await a.s.post(alertValue({ title: 'Another invented job' }));
  const other = alertKey('other', 'Another invented job');
  a.c.t += 24 * 60 * MIN - 1;
  assert.equal(await a.s.pushState(other), null);
  a.c.t += 1;
  assert.equal(await a.s.pushState(other), 'gone');
});

// ---- the wiring ----

// server.mjs starts `claude -p` and can't run in a test.
test('server.mjs: made whenever push is on, sending only while its switch is on; the hooks feed the one ledger; the file is data/repush.json', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /import \{ createRepush, readRepushConfig, acknowledgedBy, REPUSH_EVERY_MS, REPUSH_MAX, REPUSH_KILL_FILE, REPUSH_KINDS, FILE_MAX_BYTES as REPUSH_FILE_MAX_BYTES \} from '\.\/lib\/repush\.mjs';/);
  assert.match(src, /let repush = null;\nconst repushSettings = readRepushConfig\(config\);\nfor \(const problem of repushSettings\.problems\) console\.error\(`config: \$\{problem\}`\);/);
  // The ledger is set in one place, after its file was read. The switch is asked at each use
  // (lib/switches.mjs), never read here at start: config only says the default and the kinds.
  assert.deepEqual(src.match(/\brepush = [^;]+;/g), ['repush = null;', 'repush = ledger;']);
  const block = src.slice(src.indexOf('\n  if (vapid) {\n    const repushFile'), src.indexOf("} else if (switches.get('repush') === 'on') {"));
  assert.ok(block.length > 0);
  assert.match(block, /createSentStore\(join\(HERE, 'data', 'repush\.json'\), \{ maxBytes: REPUSH_FILE_MAX_BYTES \}\)/);
  assert.match(block, /kinds: switchDefaults\.repush === 'on' \? repushSettings\.kinds : REPUSH_KINDS,\s*enabled: \(\) => switches\.get\('repush'\) === 'on',\s*send: \(kind, opts\) => reached\.resent\(kind, push\.resend\(kind, opts\)\),\s*quiet: at => isQuiet\(at\),\s*killed: killSwitch\(join\(stateDir, REPUSH_KILL_FILE\), \{ name: REPUSH_KILL_FILE \}\),/);
  assert.match(block, /acknowledged: acknowledgedBy\(\{\s*devices: \(\) => chatDevices\.list\(\)\.filter\(d => !d\.revokedAt\),\s*lastStream: id => chat\?\.lastStream\(id\) \?\? null,\s*openCards: \(\) => chatStore\.openPermissions\(\)\.filter\(p => !push\.isShort\(p\)\)\.length,[^\n]*\s*alertState: key => localAlerts\.pushState\(key\)\s*\}\)/);
  assert.match(block, /await ledger\.load\(Date\.now\(\)\);\s*repush = ledger;/);
  // One timer: the ledger's pass comes after the reminders' step, in the same tick, and
  // nowhere else (a reminder due that minute moves the entry first).
  assert.ok(!block.includes('setInterval'));
  assert.deepEqual(src.match(/\b(?:repush|ledger)\??\.step\(/g), ['repush.step(']);
  const tick = src.slice(src.indexOf('try { await approvalReminders.step(waits, now); }'));
  assert.match(tick.slice(0, tick.indexOf('}, 60e3).unref();')), /if \(repush\) try \{ await repush\.step\(now\); \} catch \(err\) \{ console\.error\(`repush: the step failed/);
  assert.match(src, /onEvent: chatEvents, onPushed: told => \(told\.kind === 'reminder' \? repush\?\.defer\('approval', told\.at\) : repush\?\.note\(told\)\) \}\);/);
  assert.match(src, /onPushed: told => \{ reached\.landed\(told\.key, told\.at\); repush\?\.note\(\{ kind: 'alert', \.\.\.told \}\); \},\s*onOver: key => reached\.cleared\(key\)\s*\}\);/);
});

test('the ledger\'s file is under server/data, which git ignores', async () => {
  const ignore = await readFile(new URL('../../.gitignore', import.meta.url), 'utf8');
  assert.ok(ignore.split('\n').includes('server/data/'));
});
