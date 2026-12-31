// Whether a card's own push reached a counted device (`pushed` in data/approval-waits.json,
// board d7138927), which devices are counted (config's push.countedDevices), and how long the
// push service keeps a push that stands in for an alert's copy (Ultron's 12-21 M1). Every
// name, device and card is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePushEnv } from './helpers/push-env.mjs';
import { ttlFor, readCountedDevices, TOPICS, REPUSH_TOPICS, ALERT_TTL_S, APPROVAL_REPEAT_MS, LANDED_MAX } from '../lib/chat-push.mjs';
import { PUSH_TTL_S } from '../lib/webpush.mjs';
import { cardId, waitId, cardWaits, mergeCardWaits, pushedFor, createApprovalReminders, REMIND_FIRST_MS, REMIND_EVERY_MS } from '../lib/approval-wait.mjs';

const MIN = 60e3;
const LEAD = 'Inventlead';

// ---- how long a push is kept ----

test('M1: a push that can cover an alert, or replace one that can, is kept at least as long as the alert\'s copy', async () => {
  // What covers an alert's copy: an approval push (lib/alert-covered.mjs) and a limit warning
  // (collectors/notifier.mjs). A push under either's Topic takes its place while a phone is away.
  const covering = ['approval', 'limit'];
  const topics = covering.map(k => TOPICS[k]);
  for (const kind of Object.keys(TOPICS)) if (topics.includes(TOPICS[kind])) assert.ok(ttlFor(kind) >= ttlFor('alert-copy'), kind);
  for (const item of Object.keys(REPUSH_TOPICS)) if (topics.includes(REPUSH_TOPICS[item])) assert.ok(ttlFor('repush', { item }) >= ttlFor('alert-copy'), item);
  assert.equal(ttlFor('alert-copy'), ALERT_TTL_S);
  for (const kind of ['chat', 'offline', 'unknown']) assert.equal(ttlFor(kind), PUSH_TTL_S, kind);
  assert.equal(ttlFor('repush', { item: 'chat' }), PUSH_TTL_S);
  // What goes on the wire.
  const t = await makePushEnv();
  try {
    const phone = await t.device('A phone');
    const ttls = async send => { const n = phone.opened().length; await send(); await t.svc.idle(); return phone.opened().slice(n).map(p => p.headers.TTL); };
    const kept = [String(ALERT_TTL_S)];
    assert.deepEqual(await ttls(() => t.svc.alertCopy(null)), kept);
    assert.deepEqual(await ttls(() => t.card('aaaaa')), kept, 'approval');
    assert.deepEqual(await ttls(() => t.svc.limitWarning('Claude session at 80%, resets 5:30 pm')), kept, 'limit');
    assert.deepEqual(await ttls(() => t.svc.approvalReminder(`${LEAD} has waited 10 min on an approval card. Answer it in the Claude app or at the Mac mini.`)), kept, 'reminder');
    assert.deepEqual(await ttls(() => t.svc.resend('approval')), kept, 're-send');
  } finally { await t.close(); }
});

// ---- the counted devices ----

test('push.countedDevices: a list of device ids; anything else counts none and says so without quoting it', () => {
  const id = '0123456789abcdef';
  assert.deepEqual(readCountedDevices({ push: { subject: 'x', countedDevices: [id, 'fedcba9876543210', id] } }), { ids: [id, 'fedcba9876543210'], problems: [] });
  for (const config of [undefined, {}, { push: {} }, { push: { countedDevices: null } }, { push: { countedDevices: [] } }]) assert.deepEqual(readCountedDevices(config), { ids: [], problems: [] });
  for (const raw of [id, { a: id }, 7]) {
    const r = readCountedDevices({ push: { countedDevices: raw } });
    assert.deepEqual([r.ids, r.problems.length], [[], 1]);
  }
  const r = readCountedDevices({ push: { countedDevices: ["A phone's name", id.toUpperCase(), `${id}\n`, id] } });
  assert.deepEqual(r.ids, [id]);
  assert.match(r.problems[0], /^push\.countedDevices: 3 of its entries are not a device id/);
  assert.ok(!r.problems[0].includes('phone'));
});

// ---- a card's own push ----

test('a card\'s push counts once a counted device took it, for the cards open as it was queued and no later one', async () => {
  const codes = new Map();
  const t = await makePushEnv({ answer: url => codes.get(url) ?? 201 });
  try {
    const phone = await t.device('A phone');
    await t.device('A desk computer');
    const first = await t.card('aaaaa');
    assert.equal(t.svc.cardLanded(waitId(first)), false, 'still going');
    await t.svc.idle();
    assert.equal(t.svc.cardLanded(waitId(first)), false, 'both devices took it, and neither is counted');

    t.counted.push(phone.id);
    codes.set(phone.url, 429);
    await t.advance(APPROVAL_REPEAT_MS);
    const second = await t.card('bbbbb');
    await t.svc.idle();
    assert.equal(t.svc.cardLanded(waitId(second)), false, 'the phone refused it; the other device does not count');

    // The first is answered; the next card's push lands, and a tap on it shows the second too.
    codes.clear();
    await t.env.store.closePermissionsElsewhere({ ids: new Set(['aaaaa']) });
    await t.advance(APPROVAL_REPEAT_MS);
    const third = await t.card('ccccc');
    await t.svc.idle();
    codes.set(phone.url, 429);
    await t.advance(APPROVAL_REPEAT_MS);
    const fourth = await t.card('ddddd');
    await t.svc.idle();
    assert.deepEqual([first, second, third, fourth].map(w => t.svc.cardLanded(waitId(w))), [false, true, true, false], 'not the one closed before it, nor the one relayed after');
    codes.clear();
    assert.equal(t.svc.cardLanded(waitId({ ...third, since: third.since + 1 })), false, 'the same request id at another time is another card');
    // A chat message, a local alert, a project alert or a limit warning is no card's push.
    await t.advance(MIN);
    await t.env.store.append({ from: 'jarvis', kind: 'chat', text: 'hello', clientId: 'r1' });
    await t.svc.localAlert({ title: 'x', body: '', severity: 'critical' });
    await t.svc.projectAlert({ title: 'Builder: x', feed: true, severity: 'critical', tag: null });
    await t.svc.idle();
    assert.equal(t.svc.cardLanded(waitId(fourth)), false);
  } finally { await t.close(); }
});

test('a burst held by the 15 s cap is one push, and it is for every card held, each still open', async () => {
  const t = await makePushEnv();
  try {
    const phone = await t.device('A phone');
    t.counted.push(phone.id);
    const a = await t.card('aaaaa');
    await t.svc.idle();
    const held = [await t.card('bbbbb'), await t.card('ccccc'), await t.card('ddddd')];
    await t.svc.idle();
    assert.equal(phone.opened().length, 1);
    assert.deepEqual([a, ...held].map(w => t.svc.cardLanded(waitId(w))), [true, false, false, false], 'held is not told');
    await t.advance(1);
    assert.deepEqual(await t.env.store.closePermissionsElsewhere({ ids: new Set(['ddddd']) }), ['ddddd']);
    await t.advance(APPROVAL_REPEAT_MS);
    assert.equal(phone.opened().length, 2);
    assert.deepEqual(held.map(w => t.svc.cardLanded(waitId(w))), [true, true, false], 'one answered before the push went was not told of');
  } finally { await t.close(); }
});

test('a card relayed while an earlier card\'s push is still going is not covered by it', async () => {
  let free;
  const stall = new Promise(r => { free = () => r(201); });
  const t = await makePushEnv({ answer: () => stall });
  try {
    t.counted.push((await t.device('A phone')).id);
    const a = await t.card('aaaaa');
    t.env.clock.t += 1000; // not advance(): it waits for the push
    const b = await t.card('bbbbb');
    assert.equal(t.svc.cardLanded(waitId(a)), false, 'still going');
    free();
    await t.svc.idle();
    assert.deepEqual([a, b].map(w => t.svc.cardLanded(waitId(w))), [true, false]);
  } finally { free(); await t.close(); }
});

test('a card whose push the queue dropped is told by the next try', async () => {
  let free;
  const stall = new Promise(r => { free = () => r(201); });
  const t = await makePushEnv({ answer: () => stall, queue: { sendConcurrency: 1, sendQueueMax: 1 } });
  try {
    const phone = await t.device('A phone');
    t.counted.push(phone.id);
    // One in flight and one waiting: no room.
    const busy = [t.svc.alertCopy(null), t.svc.alertCopy(null)];
    const a = await t.card('aaaaa');
    assert.ok(t.logs.some(l => l.includes('a approval push to A phone was dropped')), t.logs.join('\n'));
    free();
    await Promise.all(busy);
    assert.equal(t.svc.cardLanded(waitId(a)), false);
    await t.advance(APPROVAL_REPEAT_MS);
    assert.equal(t.svc.cardLanded(waitId(a)), true);
  } finally { free(); await t.close(); }
});

test('the landed cards are kept to a bound, the newest of them', async () => {
  const t = await makePushEnv();
  try {
    const phone = await t.device('A phone');
    t.counted.push(phone.id);
    const waits = [];
    for (let i = 0; i <= LANDED_MAX; i++) {
      await t.advance(APPROVAL_REPEAT_MS);
      waits.push(await t.card(`c${String(i).padStart(4, '0')}`));
      await t.svc.idle();
      await t.advance(1);
      await t.env.store.closePermissionsElsewhere({ ids: new Set([waits.at(-1).requestId]) });
    }
    await t.svc.idle();
    assert.deepEqual([waits[0], waits[1], waits.at(-1)].map(w => t.svc.cardLanded(waitId(w))), [false, true, true]);
  } finally { await t.close(); }
});

// ---- the file's `pushed` ----

const T0 = 1_800_000_000_000;
const cardWait = (requestId, since = T0) => cardWaits([{ requestId, tool: 'Bash', relayedAt: since }], { threadsOf: () => [{ sessionId: 's1', agent: null }], leadName: LEAD })[0];
const hookWait = (since = T0 + 6e3) => ({ key: 'needs-you:one', who: LEAD, run: null, tool: 'Bash', since, own: true, thread: null });

test('pushedFor: a wait is tied to its own card, as itself or as its pair; with no card it is never pushed', () => {
  const landed = new Set([cardId({ requestId: 'aaaaa', relayedAt: T0 })]);
  const pushed = pushedFor({ cardLanded: id => landed.has(id), reminded: () => false });
  assert.equal(pushed(cardWait('aaaaa')), true);
  assert.equal(pushed(cardWait('bbbbb')), false, 'another card, though one of its tool landed');
  const [paired] = mergeCardWaits([hookWait()], [cardWait('aaaaa')]);
  assert.equal(paired.key, 'needs-you:one', 'the hooks\' wait is the one kept');
  assert.equal(pushed(paired), true);
  assert.equal(pushed(mergeCardWaits([hookWait()], [cardWait('bbbbb')])[0]), false);
  const anything = pushedFor({ cardLanded: () => true, reminded: () => true });
  assert.equal(anything(hookWait()), false, 'no card in the chat');
  assert.equal(anything({ ...hookWait(), twin: 'needs-you:two:7' }), false, 'a pair that is no card');
  assert.equal(pushedFor({ cardLanded: () => 'yes', reminded: () => 1 })(cardWait('aaaaa')), false, 'only true is yes');
});

test('a reminder that reached a counted device covers every card that was due, and no other; never read from its count', async () => {
  let answer = { tried: 2, reached: 2, counted: 1 };
  const reminders = createApprovalReminders({ push: async () => answer, log: () => {} });
  const pushed = pushedFor({ cardLanded: () => false, reminded: id => reminders.told(id) });
  const [a, b] = [cardWait('aaaaa'), cardWait('bbbbb', T0 + 1e3)];
  const late = cardWait('ccccc', T0 + 5 * MIN);
  const now = T0 + REMIND_FIRST_MS + 2e3;
  assert.equal((await reminders.step([a, b, late], now)).status, 'sent');
  assert.deepEqual([a, b, late].map(pushed), [true, true, false], '"and 1 more" was told of; one not due yet was not');
  // It stays until the wait ends, and a hooks wait that takes the card's place keeps it.
  const [paired] = mergeCardWaits([hookWait()], [cardWait('aaaaa')]);
  await reminders.step([paired, late], now + MIN);
  assert.deepEqual([paired, b].map(pushed), [true, false], 'b ended, and is forgotten');
  // The pair's hooks wait then pairs with another card: that card was not told of.
  const [other] = mergeCardWaits([hookWait()], [cardWait('ddddd')]);
  await reminders.step([other], now + 2 * MIN);
  assert.equal(pushed(other), false);

  // Reached devices that are not counted, or none: no.
  for (const r of [{ tried: 2, reached: 2, counted: 0 }, { tried: 2, reached: 2 }, { tried: 2, reached: 0, counted: 0 }]) {
    answer = r;
    const w = createApprovalReminders({ push: async () => answer, log: () => {} });
    await w.step([a], now);
    assert.equal(w.told(waitId(a)), false, JSON.stringify(r));
  }
  // After a restart the count starts at the reminders whose time has passed: not a push seen.
  answer = { tried: 2, reached: 2, counted: 2 };
  const restarted = createApprovalReminders({ push: async () => answer, log: () => {}, quiet: () => true });
  await restarted.step([a], T0 + REMIND_FIRST_MS + 2 * REMIND_EVERY_MS);
  assert.equal(restarted.told(waitId(a)), false);
});
