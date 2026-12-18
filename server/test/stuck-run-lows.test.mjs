// Ultron's two lows on the stuck-run fix (board 3af59c93, main dda495d).
// - L1 (board fab14fd3): a card the page had timed out stayed a wait after its run died,
//   up to the store's 7 days. A new channel session ends every open card, but a timed-out
//   one stays closable, and the old transcript still shows its thread held. Now a card
//   relayed before the current channel session began is no wait (cardWaits' `sessionAt`).
// - L2 (board 068c7504): a hooks wait that names no thread takes its tool from the newest
//   open card (server.mjs, cardToolHint), which may be another prompt's card. With the tool
//   required, the prompt's own card stayed unpaired and one prompt counted twice; and when
//   the wait kept for a pair changed (a mixed card that became a subagent's), the reminders
//   saw a new key and firstSchedule sent a 7th push. Now such a wait pairs by time alone,
//   and a pair's two ids share one reminder schedule (mergeCardWaits' `twin`).
// Every name, id and time here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  cardWaits, mergeCardWaits, approvalWaits, describeWait, threadPast, createApprovalReminders, toolLabel, waitId, REMIND_MAX, REMIND_FIRST_MS, REMIND_EVERY_MS
} from '../lib/approval-wait.mjs';
import { agentKey, createNeedsYouStore, checkNeedsYou } from '../lib/needs-you.mjs';
import { createAnsweredElsewhere } from '../lib/answered-elsewhere.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { idleCheck } from '../lib/proactive.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const LEAD = 'Inventlead';
const SID = 'a1b2c3d4-0000-4000-8000-0000000000bb';
const AGENT = 'a00000000000000d1';
const KEY = agentKey(AGENT);
const T0 = new Date(2026, 10, 30, 23, 6, 32).getTime();
const A = { pid: 5101, startedAt: T0 - HOUR };     // the lead's channel process that night
const B = { pid: 5102, startedAt: T0 + 13 * HOUR }; // the one after the lead was restarted
const HOLD = 12 * HOUR + 3 * MIN;
const typeOf = (sid, key) => (sid === SID && key === KEY ? 'inventrun' : null);
const rosterName = w => (w === 'inventrun' ? 'Inventrun' : null);
const sub = () => ({ sessionId: SID, agent: KEY });
const own = () => ({ sessionId: SID, agent: null });

// The subagent stopped at its Bash call at T0 and never wrote again; `mainOpen` the lead's own open calls.
const threadsAt = (main, mainOpen = []) => new Map([[SID, { main, agents: new Map([[KEY, T0 - 9e3]]), types: new Map([[KEY, 'inventrun']]), mainOpen, agentsOpen: new Map([[KEY, [{ name: 'Bash', at: T0 }]]]) }]]);

async function world() {
  const dir = await mkdtemp(join(tmpdir(), 'stuck-run-lows-'));
  // The channel pings all along: each move of the clock notes it alive to the store it said
  // hello to (else the store ends its cards as the channel's, after 10 silent minutes).
  const clock = {
    at: T0 - 5 * MIN, heard: null,
    get t() { return this.at; },
    set t(v) { this.at = v; this.heard?.noteChannelAlive(v); }
  };
  const make = async () => {
    const store = createChatStore({ dir, now: () => clock.t, log: () => {} });
    await store.load();
    const real = createAnsweredElsewhere({ store, isLeadSession: id => id === SID, now: () => clock.t, log: () => {} });
    const seen = { threads: new Map() };
    const ae = { ...real, pass: args => { seen.threads = args.threads; return real.pass(args); } };
    const start = id => { const r = store.channelHello(id); store.setPermissionHold(HOLD); store.noteChannelAlive(clock.t); clock.heard = store; return r; };
    // server.mjs's cardToolHint: the newest open card relayed in the two minutes before.
    const hintFor = (sid, now) => {
      if (sid !== SID) return null;
      const card = store.openPermissions().filter(p => now - p.relayedAt <= 2 * MIN && p.relayedAt <= now + 5e3).sort((a, b) => b.relayedAt - a.relayedAt)[0];
      return card ? toolLabel(card.tool) : null;
    };
    // As server.mjs makes it: the view's tool from describeWait (the hint, with no ask).
    const needsYou = createNeedsYouStore({ whoFor: id => (id === SID ? LEAD : null), detailFor: (w, asks) => describeWait(w, asks, { typeOf, rosterName }), hintFor });
    // As server.mjs builds them (approvalWaitsNow, chatCardWaits).
    const waitsNow = now => mergeCardWaits(
      approvalWaits(needsYou.view(now), LEAD, { threadOf: key => needsYou.permissionThread(key, now) }),
      cardWaits(store.closablePermissions(), { threadsOf: id => ae.refsOf(id), pastOf: r => threadPast(seen.threads, r) === true, leadName: LEAD, typeOf, rosterName, sessionAt: store.permissionSessionAt }));
    const hook = body => needsYou.record(checkNeedsYou({ session_id: SID, at: clock.t, ...body }).value, clock.t);
    const open = (requestId, tool = 'Bash') => store.openPermission({ requestId, tool, description: 'd', inputPreview: '{"command":"ls"}', relayedAt: clock.t });
    return { store, ae, needsYou, waitsNow, hook, start, open };
  };
  return { dir, clock, make, clean: () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) };
}
const sessions = () => ({ status: 'ok', data: { liveAgents: { runs: [], more: 0, unplaced: 0 }, unavailableRoots: [], unreadablePaths: [], unreadableRecent: 0 } });
const usage = () => ({ status: 'ok', data: { limits: [{ label: 'Current session', pct: 5, resetsAt: null }, { label: 'Weekly · all models', pct: 17, resetsAt: new Date(T0 + 3 * DAY).toISOString() }] } });
const BOARD = [{ id: 'bb22bb22-0000-4000-8000-000000000001', text: 'an item', lane: 'idea', priority: 'P2' }];

// ---- L1 ----

test('L1 cardWaits: a card relayed before the current channel session began is no wait', () => {
  const cards = [
    { requestId: 'old01', tool: 'Bash', relayedAt: T0 - 1 },
    { requestId: 'edge1', tool: 'Bash', relayedAt: T0 },
    { requestId: 'new01', tool: 'Bash', relayedAt: T0 + MIN }
  ];
  const args = { threadsOf: () => [sub()], leadName: LEAD, typeOf, rosterName };
  assert.deepEqual(cardWaits(cards, { ...args, sessionAt: T0 }).map(w => w.requestId), ['edge1', 'new01'], 'relayed at the hello itself is this session\'s');
  // No hello yet (null), or anything that is not a time: nothing is dropped.
  for (const sessionAt of [null, undefined, 'T0', NaN]) assert.equal(cardWaits(cards, { ...args, sessionAt }).length, 3, String(sessionAt));
});

test('L1 over the real modules: a timed-out card of a dead run stops being a wait at the new channel session, not after 7 days', async () => {
  const w = await world();
  try {
    const s = await w.make();
    s.start(A);
    w.clock.t = T0;
    await s.open('ozbmr');
    w.clock.t += 40e3;
    s.ae.pass({ threads: threadsAt(w.clock.t - 2e3), sessions: [SID], readAt: w.clock.t });
    assert.deepEqual(s.waitsNow(w.clock.t).map(x => [x.requestId, x.run]), [['ozbmr', 'Inventrun']]);
    // The page's window ends (12 h 3 min): timed out, still closable, still a wait (Claude Code may still wait).
    w.clock.t = T0 + HOLD + MIN;
    s.ae.pass({ threads: threadsAt(w.clock.t - 2e3), sessions: [SID], readAt: w.clock.t });
    assert.equal(s.store.permission('ozbmr').state, 'expired');
    assert.equal(s.waitsNow(w.clock.t).length, 1);
    // The lead is restarted: the old process's channel says bye or a new one says hello.
    // Nothing writes to the old transcript again, so its thread still looks held.
    w.clock.t = B.startedAt + 5e3;
    s.start(B);
    s.ae.pass({ threads: threadsAt(T0 + HOLD), sessions: [SID], readAt: w.clock.t });
    assert.ok(s.store.closablePermissions().some(p => p.requestId === 'ozbmr'), 'the store still holds it as closable (the premise)');
    assert.deepEqual(s.waitsNow(w.clock.t), [], 'no wait once its channel process is gone');
    // So no reminder and no wake-up word for it, all week.
    for (const t of [w.clock.t + HOUR, T0 + 6 * DAY]) {
      w.clock.t = t;
      assert.ok(s.store.closablePermissions().some(p => p.requestId === 'ozbmr'), 'kept for the store\'s 7 days');
      const waits = s.waitsNow(t);
      assert.deepEqual(waits, []);
      assert.equal(idleCheck({ sessions: sessions(), usage: usage(), todos: BOARD, now: t, approvals: waits }).fields?.waitRun, undefined);
    }
    // A card of the new session is a wait as before.
    w.clock.t = B.startedAt + MIN;
    await s.open('qvnod');
    w.clock.t += 40e3;
    const fresh = new Map([[SID, { main: w.clock.t - 2e3, agents: new Map([[KEY, B.startedAt]]), types: new Map([[KEY, 'inventrun']]), mainOpen: [], agentsOpen: new Map([[KEY, [{ name: 'Bash', at: B.startedAt + MIN }]]]) }]]);
    s.ae.pass({ threads: fresh, sessions: [SID], readAt: w.clock.t });
    assert.deepEqual(s.waitsNow(w.clock.t).map(x => x.requestId), ['qvnod']);
  } finally { await w.clean(); }
});

test('L1: a restart of this server with the same channel process keeps that session\'s start, so its card is still a wait', async () => {
  const w = await world();
  try {
    const first = await w.make();
    first.start(A);
    const sessionAt = first.store.permissionSessionAt;
    w.clock.t = T0;
    await first.open('ozbms');
    await first.store.flushPermissions();
    // The Control Room restarts 30 minutes later; the channel process is the same.
    w.clock.t = T0 + 30 * MIN;
    const second = await w.make();
    const back = second.start(A);
    assert.equal(back.restored, 1);
    assert.equal(second.store.permissionSessionAt, sessionAt, 'the session goes on');
    assert.ok(sessionAt < T0);
    assert.deepEqual(second.store.settleRestored(new Map([['ozbms', true]])).opened, ['ozbms']);
    w.clock.t += 40e3;
    second.ae.pass({ threads: threadsAt(w.clock.t - 2e3), sessions: [SID], readAt: w.clock.t });
    assert.deepEqual(second.waitsNow(w.clock.t).map(x => [x.requestId, x.run]), [['ozbms', 'Inventrun']]);
  } finally { await w.clean(); }
});

// ---- L2 ----

test('L2 mergeCardWaits: a hooks wait that names no thread pairs by time alone, since its tool is only a hint', () => {
  const hooks = { key: 'needs-you:cccc', who: LEAD, run: null, tool: 'Read', since: T0 + 6e3, own: true, thread: null };
  const card = { key: 'card:qwerz', requestId: 'qwerz', who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, own: false, runs: ['Inventrun'] };
  const got = mergeCardWaits([hooks], [card]);
  assert.equal(got.length, 1, 'one prompt');
  assert.equal(got[0].key, 'card:qwerz');
  assert.equal(got[0].twin, waitId(hooks));
  // An own card near it with another tool: his, and the hooks' wait stays.
  const mine = { key: 'card:ownzz', requestId: 'ownzz', who: LEAD, run: null, tool: 'Edit', since: T0 + 1e3, own: true };
  assert.deepEqual(mergeCardWaits([hooks], [card, mine]).map(x => [x.key, x.twin ?? null]), [['card:qwerz', null], ['needs-you:cccc', waitId(mine)]]);
  // Still not past the window.
  assert.equal(mergeCardWaits([{ ...hooks, since: T0 + 2 * MIN + 1 }], [card]).length, 2);
});

test('L2 over the real modules: the hint taken from another card (denied on the page) no longer leaves the prompt counted twice, or held as the lead\'s', async () => {
  const w = await world();
  try {
    const s = await w.make();
    s.start(A);
    // T0 the subagent's Bash card; T0+2 s a card of the lead's own for Read.
    w.clock.t = T0;
    await s.open('subbb', 'Bash');
    w.clock.t += 2e3;
    await s.open('ownrr', 'Read');
    // T0+6 s the hooks' wait opens for the session (11-12 shape: no thread, no tool), its
    // hint the newest open card's: Read.
    w.clock.t = T0 + 6e3;
    s.hook({ hook_event_name: 'Notification', notification_type: 'permission_prompt' });
    assert.deepEqual(approvalWaits(s.needsYou.view(w.clock.t), LEAD, { threadOf: key => s.needsYou.permissionThread(key, w.clock.t) }).map(x => [x.tool, x.thread]), [['Read', null]], 'the hint is the wait\'s only tool');
    // The Read card is denied on the page: its tool never runs, so no hook ends the wait.
    w.clock.t += 4e3;
    await s.store.answerPermission('ownrr', 'deny', 'phone');
    // The next pass puts the Bash card on the subagent's thread.
    w.clock.t += 40e3;
    s.ae.pass({ threads: threadsAt(w.clock.t - 2e3), sessions: [SID], readAt: w.clock.t });
    const waits = s.waitsNow(w.clock.t);
    assert.deepEqual(waits.map(x => [x.key, x.run, x.own]), [['card:subbb', 'Inventrun', false]], 'one prompt, the subagent\'s');
    // So the wake-up says the card rather than holding for a prompt of the lead's that isn't there.
    w.clock.t = T0 + 20 * MIN;
    assert.equal(idleCheck({ sessions: sessions(), usage: usage(), todos: BOARD, now: w.clock.t, approvals: s.waitsNow(w.clock.t) }).state, 'idle');
  } finally { await w.clean(); }
});

// A mixed card (the lead's own Bash call running beside the subagent's prompt) pairs with
// the unnamed hooks wait, which is kept; once his call ends, the 11-12 hooks drop their wait
// (his PostToolUse) and the card stands alone as the subagent's, under its own key.
async function remindAcross(swapAt) {
  const hooks = { key: 'needs-you:dddd', who: LEAD, run: null, tool: 'Bash', since: T0 + 6e3, own: true, thread: null };
  const mixed = { key: 'card:mixzz', requestId: 'mixzz', who: LEAD, run: null, tool: 'Bash', since: T0, own: true, runs: ['Inventrun'] };
  const alone = { ...mixed, run: 'Inventrun', own: false };
  const bodies = [];
  const r = createApprovalReminders({ push: async b => { bodies.push(b); return { tried: 1, reached: 1 }; }, log: () => {} });
  for (let t = T0 + MIN; t <= T0 + 4 * HOUR; t += MIN) {
    const list = t < swapAt ? mergeCardWaits([hooks], [mixed]) : mergeCardWaits([], [alone]);
    await r.step(list, t);
  }
  return bodies;
}

test('L2: the wait kept for a pair changing late never adds a 7th reminder', async () => {
  // After all six went (10 to 160 minutes), before the schedule's end (190).
  const late = await remindAcross(T0 + 165 * MIN);
  assert.equal(late.length, REMIND_MAX, `six in all: ${late.length}`);
  // Midway: the count goes on where it was, at the same times.
  const mid = await remindAcross(T0 + 45 * MIN);
  assert.equal(mid.length, REMIND_MAX);
  assert.match(mid[2], /^Inventrun has waited 1 h 11 min /, 'the third at 71 minutes, the subagent\'s name once the card is his');
  assert.match(mid[1], /^Inventlead has waited 40 min /);
  assert.ok(REMIND_FIRST_MS + 5 * REMIND_EVERY_MS < 165 * MIN);
});

test('L2: when both halves of a pair already had a schedule, the one with more pushes sent goes on', async () => {
  const hooks = { key: 'needs-you:eeee', who: LEAD, run: null, tool: 'Bash', since: T0, own: true, thread: null };
  const card = { key: 'card:latez', requestId: 'latez', who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0 + 90e3, own: false };
  const bodies = [];
  const r = createApprovalReminders({ push: async b => { bodies.push(b); return { tried: 1, reached: 1 }; }, log: () => {} });
  // The hooks' wait alone for 45 minutes (two reminders), the card alone beside it from 41
  // (another prompt, as far as the list says), then the two seen as one at 46.
  for (let t = T0 + MIN; t <= T0 + 45 * MIN; t += MIN) await r.step(t >= T0 + 41 * MIN ? [hooks, card] : [hooks], t);
  assert.equal(bodies.length, 2);
  for (let t = T0 + 46 * MIN; t <= T0 + 4 * HOUR; t += MIN) await r.step([{ ...card, twin: waitId(hooks) }], t);
  assert.equal(bodies.length, REMIND_MAX, `the hooks' count went on: ${bodies.length}`);
  assert.equal(r.size(), 1, 'one schedule for the pair');
  // And a twin naming the wait itself is no second id.
  const self = createApprovalReminders({ push: async () => ({ tried: 1, reached: 1 }), log: () => {} });
  assert.equal((await self.step([{ ...hooks, twin: waitId(hooks) }], T0 + 11 * MIN)).status, 'sent');
  assert.equal(self.size(), 1);
});

// ---- a pair that breaks (board 560fbf92, Ultron's L-A on 068c7504) ----

// The subagent's card C at T0; the lead's own card A 35 s later, after the pass that judged
// C, so A is not a wait yet (threadsOf null); the 11-12 hooks' wait H for A's prompt at
// T0+41 s, no thread named. Each minute's list is the server's: H pairs with C by time (no
// card of the lead's is in the list). From `splitAt` the next pass has judged A his own,
// so H pairs with A and C stands alone. The pair's schedule is shared by all three ids from
// then on (the higher count wins, and C's id keeps the one it had). `endAt` drops one
// prompt: 'lead' his (H and A), 'sub' the subagent's (C).
async function remindSplit(splitAt, { end = null, endAt = Infinity } = {}) {
  const C = { key: 'card:subcc', requestId: 'subcc', who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, own: false, runs: ['Inventrun'] };
  const A = { key: 'card:ownaa', requestId: 'ownaa', who: LEAD, run: null, tool: 'Edit', since: T0 + 35e3, own: true, runs: [] };
  const H = { key: 'needs-you:hhhh', who: LEAD, run: null, tool: 'Bash', since: T0 + 41e3, own: true, thread: null };
  const pushes = [];
  const lists = [];
  const r = createApprovalReminders({ push: async body => { pushes.push(body); return { tried: 1, reached: 1 }; }, log: () => {} });
  for (let t = T0 + MIN; t <= T0 + 5 * HOUR; t += MIN) {
    const leadGone = end === 'lead' && t >= endAt, subGone = end === 'sub' && t >= endAt;
    const cards = [subGone ? null : C, t >= splitAt && !leadGone ? A : null].filter(Boolean);
    const list = mergeCardWaits(leadGone ? [] : [H], cards);
    const before = pushes.length;
    await r.step(list, t);
    if (pushes.length > before) lists.push({ min: (t - T0) / MIN, keys: list.map(w => w.key), body: pushes.at(-1) });
  }
  return { pushes, lists, size: r.size() };
}

test('L-A mergeCardWaits: the hooks wait pairs with the subagent\'s card, then with the lead\'s own once that card is judged', () => {
  const C = { key: 'card:subcc', requestId: 'subcc', who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, own: false, runs: ['Inventrun'] };
  const A = { key: 'card:ownaa', requestId: 'ownaa', who: LEAD, run: null, tool: 'Edit', since: T0 + 35e3, own: true, runs: [] };
  const H = { key: 'needs-you:hhhh', who: LEAD, run: null, tool: 'Bash', since: T0 + 41e3, own: true, thread: null };
  assert.deepEqual(mergeCardWaits([H], [C]).map(w => [w.key, w.twin ?? null]), [['card:subcc', waitId(H)]], 'pass 1: one prompt, the subagent\'s');
  assert.deepEqual(mergeCardWaits([H], [C, A]).map(w => [w.key, w.twin ?? null]), [['card:subcc', null], ['needs-you:hhhh', waitId(A)]], 'pass 2: two prompts, H stands for A');
  // A never judged (threadsOf [] for it, so cardWaits leaves it out): H stays paired with C,
  // and the lead's prompt shows as the subagent's (NEXT §67b).
  assert.equal(cardWaits([{ requestId: 'ownaa', tool: 'Edit', relayedAt: T0 + 35e3 }], { threadsOf: () => [], leadName: LEAD }).length, 0);
});

test('L-A: when the pair breaks, the subagent\'s card still gets exactly six reminders, none doubled or lost', async () => {
  const MINUTES = [10, 40, 70, 100, 130, 160];
  // The break before the first reminder, between two, just after one, and after the sixth.
  for (const split of [3, 25, 41, 45, 100.5, 165]) {
    const { pushes, lists, size } = await remindSplit(T0 + split * MIN);
    assert.equal(pushes.length, REMIND_MAX, `split at ${split}: ${pushes.length} pushes`);
    assert.deepEqual(lists.map(x => x.min), MINUTES, `split at ${split}: one push at each of C's times`);
    // Every push carries C: alone (or as the pair) before the break, with H beside it after.
    for (const x of lists) {
      assert.ok(x.keys.includes('card:subcc'), `split at ${split}, ${x.min} min: C in the list`);
      if (x.min >= split) {
        assert.deepEqual(x.keys, ['card:subcc', 'needs-you:hhhh']);
        assert.match(x.body, /^Inventrun has waited (?:\d+ min|\d+ h(?: \d+ min)?) on an approval card\.(?: Stopped since [^.]+\.)? 1 more card is waiting too\./, `split at ${split}, ${x.min} min: both prompts in one push`);
      } else assert.match(x.body, /^Inventrun has waited (?:\d+ min|\d+ h(?: \d+ min)?) on an approval card\.(?: Stopped since [^.]+\.)? Answer/);
    }
    assert.equal(size, 1, `split at ${split}: one schedule left over the three ids`);
  }
});

test('L-A: after the break, either prompt answered leaves the other\'s count where it was', async () => {
  // The lead's prompt answered at 55 min: C goes on, 70 to 160, alone.
  const lead = await remindSplit(T0 + 25 * MIN, { end: 'lead', endAt: T0 + 55 * MIN });
  assert.deepEqual(lead.lists.map(x => x.min), [10, 40, 70, 100, 130, 160]);
  assert.deepEqual(lead.lists.slice(2).map(x => x.keys), Array(4).fill(['card:subcc']));
  // The subagent's answered at 55 min: H (for A) goes on with the same count, no fresh six.
  const sub = await remindSplit(T0 + 25 * MIN, { end: 'sub', endAt: T0 + 55 * MIN });
  assert.deepEqual(sub.lists.map(x => x.min), [10, 40, 70, 100, 130, 160]);
  assert.deepEqual(sub.lists.slice(2).map(x => x.keys), Array(4).fill(['needs-you:hhhh']));
  assert.match(sub.lists[2].body, /^Inventlead has waited 1 h 9 min /);
});
