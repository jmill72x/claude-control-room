// A subagent's approval card left waiting is told to the lead, once (board 8057522c). On
// 2026-12-22 a run of the lead's sat on one card for 53 minutes at night while the lead went
// on saying it was working: the log had it, and nobody was told. Now a subagent's card open
// 10 minutes is one Control Room event (lib/approval-wait.mjs, stuckCards; lib/events.mjs,
// `cards`), at any hour, once across a restart, and never delivered once the card is
// answered. Its words say as of when, and which run it is or how many it may be (board
// 0f77afb8). Every name, id, command and time here is invented; the stores live in a temp
// folder, and nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, readFile, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatStore } from '../lib/chat-store.mjs';
import { createAnsweredElsewhere } from '../lib/answered-elsewhere.mjs';
import { cardWaits, mergeCardWaits, stuckCards, threadPast, waitId, cardId, STUCK_AFTER_MS, REMIND_FIRST_MS } from '../lib/approval-wait.mjs';
import {
  createEvents, readEventsConfig, isReservedSource, checkCard, cardText, keyHash, isQuiet, CARD_SOURCE, CARD_LEDGER, CARD_HOURLY, CARD_DAILY,
  CARD_KEEP_MS, PER_SOURCE_HOURLY, DAILY_TOTAL, EVENT_TTL_MS
} from '../lib/events.mjs';
import { toInbound } from '../lib/chat-socket.mjs';
import { runIds } from '../lib/live-agents.mjs';
import { agentKey } from '../lib/needs-you.mjs';
import { makePushEnv } from './helpers/push-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const LEAD = 'Inventlead';
const SID = 'a1b2c3d4-0000-4000-8000-0000000000aa';
const KEY = agentKey('a00000000000000c1');
// Another run of the same agent.
const KEY2 = agentKey('a00000000000000c2');
const runFile = id => `/home/someone/.claude/projects/-x/${SID}/subagents/agent-${id}.jsonl`;
const IDS = runIds(['a00000000000000c1', 'a00000000000000c2'].map(id => ({ subagent: true, sessionId: SID, filePath: runFile(id), records: [] })));
const ROW = IDS.get(SID).get(KEY), ROW2 = IDS.get(SID).get(KEY2);
const T0 = new Date(2026, 11, 22, 2, 44).getTime(); // local, in quiet hours
const CHANNEL = { pid: 4101, startedAt: T0 - HOUR };
const SECRET = 'rm -rf /srv/inventproject';

const textOf = which => `Waiting run: Inventrun's approval card rfotz (Bash) has gone unanswered for 10 min, since 02:44, as of 02:54. ${which} An answer on the page since then isn't in this line, and one given anywhere else shows only once the call ends, so the call may be running by now. This line is a status, not an answer to the card.`;
const TEXT = textOf(`The transcripts show one run it can be, row ${ROW}.`);

// ---- the server's parts, as server.mjs joins them ----

// One server's life on `dir`: the chat store, answered-elsewhere and the events module.
async function serverOn(dir, clock) {
  const logs = [];
  const store = createChatStore({ dir: join(dir, 'chat'), now: () => clock.t, log: () => {} });
  await store.load();
  store.channelHello(CHANNEL);
  store.setPermissionHold(12 * HOUR + 3 * MIN);
  store.noteChannelAlive(clock.t);
  const ae = createAnsweredElsewhere({ store, isLeadSession: id => id === SID, now: () => clock.t, log: () => {} });
  let seen = new Map(), stopped = new Map();
  let beforeAppend = null;
  const shown = new Proxy(store, {
    get(target, k) {
      if (k === 'append' && beforeAppend) return async m => { await beforeAppend(m); return target.append(m); };
      const v = target[k];
      return typeof v === 'function' ? v.bind(target) : v;
    }
  });
  const ledgerPath = join(dir, 'events.json'), killSwitchPath = join(dir, 'events-off');
  const events = createEvents({ store: shown, ledgerPath, killSwitchPath, clock: () => clock.t, log: l => logs.push(l), setTimer: () => 0 });
  await events.load();
  const waits = () => mergeCardWaits([], cardWaits(store.closablePermissions(), {
    threadsOf: id => ae.refsOf(id), pastOf: r => threadPast(seen, r) === true, leadName: LEAD,
    typeOf: (sid, key) => seen.get(sid)?.types.get(key) ?? 'inventrun', rosterName: w => ({ inventrun: 'Inventrun', otherrun: 'Otherrun' })[w] ?? null, sessionAt: store.permissionSessionAt
  }));
  return {
    store, ae, events, logs, waits, ledgerPath, killSwitchPath,
    pass: (threads, ended = new Map()) => { seen = threads; stopped = ended; store.noteChannelAlive(clock.t); return ae.pass({ threads, sessions: [SID], stopped: ended, readAt: clock.t }); },
    // The minute's step.
    step: () => {
      ae.searchAgain(clock.t);
      return events.cards(stuckCards(waits(), clock.t, {
        refsOf: id => ae.refsOf(id), pastOf: r => threadPast(seen, r, stopped.get(r.sessionId)) === true, rowOf: r => IDS.get(r.sessionId)?.get(r.agent) ?? null
      }));
    },
    open: (requestId, extra = {}) => store.openPermission({ requestId, tool: 'Bash', description: `delete it: ${SECRET}`, inputPreview: JSON.stringify({ command: SECRET }), relayedAt: clock.t, ...extra }),
    eventsOf: () => store.list({ after: 0, limit: 100 }).filter(m => m.kind === 'event'),
    onAppend: fn => { beforeAppend = fn; }
  };
}
async function world(t) {
  const dir = await mkdtemp(join(tmpdir(), 'stuck-card-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const clock = { t: T0 };
  return { dir, clock, server: () => serverOn(dir, clock) };
}
// The lead's session: a subagent stopped at a call written at T0, the lead's own thread at `main`.
const threads = (main, { sub = [{ name: 'Bash', at: T0 }], own = [] } = {}) =>
  new Map([[SID, { main, agents: new Map([[KEY, T0 - 9e3]]), types: new Map([[KEY, 'inventrun']]), mainOpen: own, agentsOpen: new Map([[KEY, sub]]) }]]);
// Minute by minute to `until`, each with a sessions pass and the step; the counts made.
async function minutes(w, s, until, shape = {}) {
  let made = 0;
  while (w.clock.t + MIN <= until) {
    w.clock.t += MIN;
    s.pass(threads(w.clock.t - 2e3, shape));
    made += (await s.step()).made;
  }
  return made;
}
const due = (n, since = T0) => ({ card: `card:aaaa${'bcdefghijkmnopqrstuvwxyz'[n]}:${since}`, id: `aaaa${'bcdefghijkmnopqrstuvwxyz'[n]}`, run: 'Inventrun', tool: 'Bash', since });

// ---- which cards are due ----

test('stuckCards: a subagent\'s card from ten minutes on, by the card\'s own time; never the lead\'s own, never a wait with no card', () => {
  assert.equal(STUCK_AFTER_MS, 10 * MIN);
  assert.equal(STUCK_AFTER_MS, REMIND_FIRST_MS, 'when the owner\'s first reminder is due');
  const card = { key: 'card:rfotz', requestId: 'rfotz', who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, own: false };
  const one = [{ card: `card:rfotz:${T0}`, id: 'rfotz', run: 'Inventrun', tool: 'Bash', since: T0, runs: null, row: null }];
  assert.deepEqual(stuckCards(mergeCardWaits([], [card]), T0 + 10 * MIN), one);
  assert.deepEqual(stuckCards(mergeCardWaits([], [card]), T0 + 10 * MIN - 1), []);
  assert.equal(one[0].card, cardId({ requestId: 'rfotz', relayedAt: T0 }), 'the id the store\'s card goes by');
  // The hooks' wait kept for the pair (it names the run): the card's id and time all the same.
  const hooks = { key: 'needs-you:aa', who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0 + 6e3, own: false, thread: 'sub' };
  const [pair] = mergeCardWaits([hooks], [card]);
  assert.equal(pair.twin, waitId(card));
  assert.deepEqual(stuckCards([pair], T0 + 10 * MIN), one);
  // The lead's own card, and one that may be his.
  assert.deepEqual(stuckCards(mergeCardWaits([], [{ ...card, own: true, run: null }]), T0 + HOUR), []);
  assert.deepEqual(stuckCards([{ ...pair, own: undefined }, { ...pair, own: true }], T0 + HOUR), []);
  // A hooks wait whose card is gone (answered on the page) or was never there.
  assert.deepEqual(stuckCards(mergeCardWaits([hooks], []), T0 + HOUR), []);
  assert.deepEqual(stuckCards([{ ...hooks, cardSince: T0 }], T0 + HOUR), [], 'a card\'s time with no card\'s id');
  for (const junk of [null, undefined, 'x', [null, 7, {}, { own: false }, { ...pair, cardSince: 'x' }]]) assert.deepEqual(stuckCards(junk, T0 + HOUR), []);
});

// ---- which run it is ----

test('stuckCards: how many runs the card may be, and the row of the one when it is one', () => {
  const card = { key: 'card:rfotz', requestId: 'rfotz', who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, own: false };
  const list = mergeCardWaits([], [card]);
  const sub = (agent, sessionId = SID) => ({ sessionId, agent, name: 'Bash', toolAt: T0 });
  const rowOf = r => IDS.get(r.sessionId)?.get(r.agent) ?? null;
  const got = (refs, extra = {}) => stuckCards(list, T0 + 10 * MIN, { refsOf: id => (id === 'rfotz' ? refs : null), rowOf, ...extra }).map(c => [c.runs, c.row]);
  assert.deepEqual(got([sub(KEY)]), [[1, ROW]]);
  assert.deepEqual(got([sub(KEY), sub(KEY2)]), [[2, null]], 'two runs of one name: no row');
  assert.deepEqual(got([sub(KEY), sub(KEY), sub(KEY2)]), [[2, null]], 'one run twice is one');
  assert.deepEqual(got([sub(KEY), sub(KEY, 'another')]), [[2, null]], 'the same id in another session is another run');
  // One past its call: the other's row.
  assert.deepEqual(got([sub(KEY), sub(KEY2)], { pastOf: r => r.agent === KEY }), [[1, ROW2]]);
  assert.deepEqual(got([sub(KEY)], { pastOf: () => true }), [], 'every one past it: none waits');
  // Not known: no threads, the lead's own among them, or a part that throws.
  for (const refs of [null, [], 'x', [null, 7, { agent: KEY }]]) assert.deepEqual(got(refs), refs?.length === 3 ? [] : [[null, null]], JSON.stringify(refs));
  assert.deepEqual(got([sub(KEY), sub(null)]), [[null, null]]);
  assert.deepEqual(got([sub(null)]), [[null, null]]);
  const boom = () => { throw new Error('x'); };
  assert.deepEqual(got([sub(KEY)], { refsOf: boom }), [[null, null]]);
  assert.deepEqual(got([sub(KEY)], { pastOf: boom, rowOf: boom }), [[1, null]]);
  for (const row of [undefined, 7, `/x/${ROW}`, ROW.toUpperCase() + 'A', runFile('a00000000000000c1')]) assert.deepEqual(got([sub(KEY)], { rowOf: () => row }), [[1, null]], String(row));
});

test('the row is the one the lead\'s stop-match.mjs makes from the run\'s transcript path', () => {
  assert.equal(ROW, createHash('sha256').update(runFile('a00000000000000c1')).digest('hex').slice(0, 16));
  assert.notEqual(ROW, ROW2);
});

test('two live runs of one name: the event says one of 2, never a row; and the row once the other is past its call or stopped', async t => {
  const pair = (now, { first = [{ name: 'Bash', at: T0 }] } = {}) => new Map([[SID, {
    main: now - 2e3, agents: new Map([[KEY, T0 - 9e3], [KEY2, T0 - 8e3]]), types: new Map([[KEY, 'inventrun'], [KEY2, 'inventrun']]),
    mainOpen: [], agentsOpen: new Map([[KEY, first], [KEY2, [{ name: 'Bash', at: T0 + 1e3 }]]])
  }]]);
  const run = async (from, shape, ended) => {
    const w = await world(t), s = await w.server();
    await s.open('rfotz');
    for (let i = 1; i <= 10; i++) { w.clock.t = T0 + i * MIN; s.pass(pair(w.clock.t, i >= from ? shape : {}), i >= from ? ended : undefined); await s.step(); }
    assert.equal(s.eventsOf().length, 1);
    return s.eventsOf()[0].text;
  };
  const both = await run(99);
  assert.equal(both, textOf('The waiting run is one of 2 runs it may be; the server can\'t say which.'));
  assert.ok(!both.includes(ROW) && !both.includes(ROW2));
  assert.equal(await run(5, { first: [] }), textOf(`The transcripts show one run it can be, row ${ROW2}.`));
  assert.equal(await run(5, {}, new Map([[SID, new Map([[KEY, T0 + 4 * MIN]])]])), textOf(`The transcripts show one run it can be, row ${ROW2}.`), 'a stopped run is not one it may be');
});

// ---- the words ----

// As the transcripts show them: each run's open Bash call at `at`, or none.
const runsAt = (main, { one = T0, two = null, twoType = 'inventrun', sid = SID } = {}) => new Map([[sid, {
  main, agents: new Map([[KEY, T0 - 9e3], [KEY2, T0 - 9e3]]), types: new Map([[KEY, 'inventrun'], [KEY2, twoType]]), mainOpen: [],
  agentsOpen: new Map([[KEY, one === null ? [] : [{ name: 'Bash', at: one }]], [KEY2, two === null ? [] : [{ name: 'Bash', at: two }]]])
}]]);

test('a second run\'s call line that lands after the card\'s first pass is counted when the event is made: one of 2, and by no name when their names differ (board 66075dc2)', async t => {
  for (const [what, twoType, run] of [['two of one name', 'inventrun', 'Inventrun'], ['another agent\'s', 'otherrun', 'a subagent']]) {
    const w = await world(t);
    const s = await w.server();
    await s.open('rfotz');
    const minute = async shape => { w.clock.t += MIN; s.pass(runsAt(w.clock.t - 2e3, { twoType, ...shape })); return (await s.step()).made; };
    await minute({});
    for (let i = 0; i < 8; i++) assert.equal(await minute({ two: T0 + 2e3 }), 0);
    assert.equal(s.ae.refsOf('rfotz').length, 1, 'under ten minutes nothing is searched again');
    assert.equal(await minute({ two: T0 + 2e3 }), 1);
    assert.equal(s.ae.refsOf('rfotz').length, 2);
    assert.equal(s.eventsOf()[0].text, textOf('The waiting run is one of 2 runs it may be; the server can\'t say which.').replace('Inventrun', run), what);
  }
});

test('searchAgain: ten minutes on, over the last pass only; what it can\'t judge it leaves', async t => {
  const w = await world(t);
  const s = await w.server();
  assert.doesNotThrow(() => s.ae.searchAgain(w.clock.t), 'before any pass');
  await s.open('rfotz');
  w.clock.t += MIN;
  s.pass(runsAt(w.clock.t));
  const refs = s.ae.refsOf('rfotz');
  s.pass(runsAt(w.clock.t, { two: T0 }));
  s.ae.searchAgain(T0 + STUCK_AFTER_MS - 1);
  assert.deepEqual(s.ae.refsOf('rfotz'), refs);
  s.ae.searchAgain(T0 + STUCK_AFTER_MS);
  assert.deepEqual(s.ae.refsOf('rfotz').map(r => r.agent), [KEY, KEY2]);
  // One run's newer call takes its older one's place: a run is counted once.
  s.pass(runsAt(w.clock.t, { one: T0 + 2e3, two: T0 }));
  s.ae.searchAgain(T0 + STUCK_AFTER_MS);
  assert.deepEqual(s.ae.refsOf('rfotz').map(r => [r.agent, r.toolAt]), [[KEY, T0 + 2e3], [KEY2, T0]]);
  // A run whose transcript the last pass didn't read is not gone.
  const unread = runsAt(w.clock.t, { two: T0 });
  unread.get(SID).agents.delete(KEY);
  unread.get(SID).agentsOpen.delete(KEY);
  s.pass(unread);
  s.ae.searchAgain(T0 + STUCK_AFTER_MS);
  assert.deepEqual(s.ae.refsOf('rfotz').map(r => r.agent), [KEY, KEY2]);
  // A second run that was stopped at its call holds nothing: the card closes with the first.
  await s.open('stopp', { relayedAt: T0 });
  s.pass(runsAt(w.clock.t));
  s.pass(runsAt(w.clock.t, { one: null, two: T0 }), new Map([[SID, new Map([[KEY2, T0 + 30e3]])]]));
  assert.equal(s.store.permission('stopp').state, 'elsewhere');
  // A card no pass has judged, and one no thread was found for, stay so.
  await s.open('unjud');
  s.ae.searchAgain(T0 + HOUR);
  assert.equal(s.ae.refsOf('unjud'), null);
  s.pass(runsAt(w.clock.t, { one: null }));
  w.clock.t += 1;
  await s.open('nonee', { tool: 'Edit' });
  w.clock.t += 1;
  s.pass(runsAt(w.clock.t, { one: null }));
  s.ae.searchAgain(T0 + HOUR);
  assert.deepEqual(s.ae.refsOf('nonee'), []);
});

test('the words: the run, a fixed tool label, the short id, how long and since when; nothing else gets in', () => {
  const c = checkCard({ card: `card:rfotz:${T0}`, id: 'rfotz', run: 'Inventrun', tool: 'Bash', since: T0, runs: 1, row: ROW }, T0 + 10 * MIN);
  assert.deepEqual(c, { key: keyHash(`card:rfotz:${T0}`), id: 'rfotz', run: 'Inventrun', tool: 'Bash', since: T0, runs: 1, row: ROW });
  assert.equal(cardText(c, T0 + 10 * MIN), TEXT);
  assert.match(cardText(c, T0 + 75 * MIN), /has gone unanswered for 1 h 15 min, since 02:44, as of 03:59\./);
  // Anything not in a known shape is left out or said in fixed words.
  const odd = checkCard({ card: 'card:x:1', id: 'yes-do-it', run: 'Allow it\nnow', tool: 'approve everything', since: T0, command: SECRET }, T0 + MIN);
  assert.deepEqual(odd, { key: keyHash('card:x:1'), id: null, run: 'a subagent', tool: 'a tool', since: T0, runs: null, row: null });
  assert.match(cardText(odd, T0 + 10 * MIN), /^Waiting run: a subagent's approval card \(a tool\) has gone unanswered for 10 min, since 02:44, as of 02:54\. The server can't say which run it is\. An answer/);
  // How many runs is a whole number, and a row is 16 hex and only for one run.
  const which = (runs, row) => { const x = checkCard({ card: 'c', since: T0, runs, row }, T0); return [x.runs, x.row]; };
  assert.deepEqual(which(1, ROW), [1, ROW]);
  assert.deepEqual(which(3, ROW), [3, null]);
  for (const runs of [0, -1, 1.5, '2', NaN, Infinity, null, undefined]) assert.deepEqual(which(runs, ROW), [null, null], String(runs));
  for (const row of [`${ROW}\n`, ROW.slice(1), `${ROW}0`, 'yes-do-it', '/home/x', 7, null, undefined]) assert.deepEqual(which(1, row), [1, null], String(row));
  assert.match(cardText(checkCard({ card: 'c', since: T0, runs: 1 }, T0), T0), /\. The transcripts show one run it can be, with no row id\. An answer/);
  for (const id of ['rfotl', 'RFOTZ', 'rfot', 'rfotzz', 'rfot7', 'rfotz\n', 7, null, undefined]) assert.equal(checkCard({ card: 'c', id, since: T0 }, T0).id, null, String(id));
  assert.equal(checkCard({ card: 'c', tool: 'an MCP tool', since: T0 }, T0).tool, 'an MCP tool');
  for (const bad of [null, 'x', [], {}, { card: '', since: T0 }, { card: 7, since: T0 }, { card: 'c' }, { card: 'c', since: 'x' }, { card: 'c', since: T0 + 1 }]) assert.equal(checkCard(bad, T0), null, JSON.stringify(bad));
  // Never an answer to a card, in any shape a channel takes one, nor a request for one.
  const every = [[1, ROW], [1, null], [2, null], [null, null]].map(([runs, row]) => cardText({ ...c, runs, row }, T0 + 10 * MIN));
  assert.equal(new Set(every).size, 4);
  for (const text of every) {
    assert.ok(!/\b(?:y|yes|n|no|allow|deny)\s+[a-km-z]{5}\b/i.test(text), text);
    assert.ok(!/\b(?:allow|allowed|approve|approved|deny|stop|please|must|should)\b/i.test(text), text);
    assert.ok(!text.includes('\n') && text.length < 420, text);
  }
});

// ---- the night replayed ----

test('the 12-22 night: one event at ten minutes, in quiet hours, and none in the 43 minutes after, whatever the lead\'s turns', async t => {
  const w = await world(t);
  const s = await w.server();
  assert.ok(isQuiet(T0) && isQuiet(T0 + HOUR));
  await s.open('rfotz');
  assert.equal(await minutes(w, s, T0 + 9 * MIN), 0);
  assert.equal(s.eventsOf().length, 0);
  assert.equal(await minutes(w, s, T0 + 10 * MIN), 1);
  const [m] = s.eventsOf();
  assert.equal(m.from, 'system');
  assert.equal(m.text, TEXT);
  assert.deepEqual(m.meta.event, { v: 1, source: 'card', type: 'heads-up', count: 1, keys: [], live: false, card: keyHash(`card:rfotz:${T0}`) });
  assert.ok(!JSON.stringify(m).includes('inventproject') && !JSON.stringify(m).includes('delete it'), 'nothing of the request');
  const line = toInbound(m, { eventOk: x => s.events.deliverable(x) });
  assert.deepEqual([line.type, line.source, line.event, line.text, line.count], ['event', 'card', 'heads-up', TEXT, 1]);
  assert.deepEqual(s.logs, ['events: one made for the lead: a subagent\'s card left waiting (rfotz, Inventrun, 10 min)']);
  for (let i = 0; i < 4; i++) {
    assert.equal(s.ae.note({ event: 'Stop', sessionId: SID, at: w.clock.t }), 0, 'the card stays open at the lead\'s Stop');
    assert.equal(await minutes(w, s, w.clock.t + 10 * MIN), 0);
  }
  assert.equal(s.store.permission('rfotz').state, 'open');
  assert.equal(s.eventsOf().length, 1);
});

test('answered on the page, its thread moved on, or the lead\'s own: no event', async t => {
  const w = await world(t);
  const s = await w.server();
  await s.open('aaaab');
  await minutes(w, s, T0 + 9 * MIN);
  await s.store.answerPermission('aaaab', 'allow', 'A phone');
  // The allowed call runs on for a long time: still no event.
  assert.equal(await minutes(w, s, T0 + 40 * MIN), 0);

  const past = await world(t), p = await past.server();
  await p.open('aaaac');
  await minutes(past, p, T0 + 9 * MIN);
  assert.equal(await minutes(past, p, T0 + 30 * MIN, { sub: [] }), 0);
  assert.equal(p.store.permission('aaaac').state, 'elsewhere');

  // The lead's own prompt; then one that may be his until his own call has its result.
  const his = await world(t), h = await his.server();
  await h.open('aaaad');
  assert.equal(await minutes(his, h, T0 + 30 * MIN, { sub: [], own: [{ name: 'Bash', at: T0 }] }), 0, 'nothing at all for his own');
  const either = await world(t), e = await either.server();
  await e.open('aaaae');
  const both = new Map([[SID, { main: T0 - 5e3, agents: new Map([[KEY, T0 - 9e3]]), types: new Map(), mainOpen: [{ name: 'Bash', at: T0 }], agentsOpen: new Map([[KEY, [{ name: 'Bash', at: T0 }]]]) }]]);
  for (let i = 1; i <= 15; i++) { either.clock.t = T0 + i * MIN; e.pass(both); assert.equal((await e.step()).made, 0); }
  assert.equal(await minutes(either, e, T0 + 16 * MIN), 1, 'his call ended: the card is the subagent\'s');
  assert.match(e.eventsOf()[0].text, /for 16 min, since 02:44, as of 03:00\. The transcripts show one run it can be, row /);
});

// ---- the delivery ----

test('delivered only while that card still waits, under two hours, with the kill switch off', async t => {
  const w = await world(t);
  const s = await w.server();
  await s.open('rfotz');
  await minutes(w, s, T0 + 10 * MIN);
  const [m] = s.eventsOf();
  assert.equal(s.events.deliverable(m), true);
  assert.equal(s.events.deliverable({ ...m, meta: { event: { ...m.meta.event, card: keyHash(`card:rfotz:${T0 + 1}`) } } }), false, 'the same id at another time is another card');
  assert.equal(s.events.deliverable({ ...m, meta: { event: { ...m.meta.event, card: undefined } } }), false);
  await writeFile(s.killSwitchPath, '');
  assert.equal(s.events.deliverable(m), false);
  await unlink(s.killSwitchPath);
  const at = w.clock.t;
  w.clock.t = m.at + EVENT_TTL_MS;
  s.store.noteChannelAlive(w.clock.t);
  assert.equal(s.events.deliverable(m), false);
  w.clock.t = at;
  // Another card is open; this one is answered: not delivered late.
  await s.open('aaaab');
  await s.store.answerPermission('rfotz', 'deny', 'A phone');
  assert.equal(s.events.deliverable(m), false);
  // A store that can't say is a no.
  const blind = createEvents({ store: {}, clock: () => w.clock.t });
  assert.equal(blind.deliverable(m), false);
});

// ---- a restart ----

test('a restart tells a card no second time, and one that crossed ten minutes meanwhile is told once', async t => {
  const w = await world(t);
  const one = await w.server();
  await one.open('rfotz');
  w.clock.t += 5 * MIN;
  await one.open('aaaab', { relayedAt: w.clock.t });
  const two = { sub: [{ name: 'Bash', at: T0 }, { name: 'Bash', at: T0 + 5 * MIN }] };
  assert.equal(await minutes(w, one, T0 + 10 * MIN, two), 1);
  await one.store.flushPermissions();
  // Down for eight minutes; the same channel process says hello to the new server.
  w.clock.t += 8 * MIN;
  const next = await w.server();
  const [m] = next.eventsOf();
  assert.deepEqual(next.store.restoringPermissions().map(p => p.requestId), ['rfotz', 'aaaab'], 'held until a pass judges them');
  assert.equal(next.events.deliverable(m), true, 'an event the channel had not taken still goes');
  assert.deepEqual(await next.step(), { made: 0, held: 0, off: 0, failed: 0 });
  assert.equal(await minutes(w, next, w.clock.t + 30 * MIN, two), 1);
  assert.deepEqual(next.eventsOf().map(x => /card (\w+) \(/.exec(x.text)[1]), ['rfotz', 'aaaab']);
  assert.equal(next.store.permission('rfotz').state, 'open');
});

test('the ledger has the card before the event is stored, so a server stopped in between tells it never, not twice', async t => {
  const w = await world(t);
  const s = await w.server();
  let atAppend = null;
  s.onAppend(async () => { atAppend = JSON.parse(await readFile(s.ledgerPath, 'utf8')); });
  assert.equal((await s.events.cards([due(0, T0 - 10 * MIN)])).made, 1);
  assert.deepEqual(Object.keys(atAppend.cards), [keyHash(due(0, T0 - 10 * MIN).card)]);
  // And the hour's count holds across a restart too.
  assert.deepEqual(JSON.parse(await readFile(s.ledgerPath, 'utf8')).made, [{ source: CARD_LEDGER, at: T0 }]);
  // A store that refuses it leaves the card untold, in memory and on disk: the next minute tries again.
  s.onAppend(() => { throw Object.assign(new Error('refused'), { code: 'EFAKE' }); });
  assert.deepEqual(await s.events.cards([due(1), due(2)]), { made: 0, held: 0, off: 0, failed: 2 }, 'one that fails does not cost the next its try');
  assert.equal(s.logs.at(-1), 'events: a waiting card\'s event failed (EFAKE); it is tried again at the next pass');
  assert.equal(Object.keys(JSON.parse(await readFile(s.ledgerPath, 'utf8')).cards).length, 1);
  s.onAppend(null);
  assert.equal((await s.events.cards([due(1), due(1)])).made, 1, 'one card twice in a list is one event');
  // A ledger someone broke loses only what is no time.
  await writeFile(s.ledgerPath, JSON.stringify({ v: 1, cards: { a: T0, b: 'x', c: null } }));
  assert.deepEqual((await s.events.load()).cards, { a: T0 });
});

test('a told card is forgotten only after the chat store has forgotten it', async t => {
  const w = await world(t);
  const s = await w.server();
  assert.ok(CARD_KEEP_MS > 7 * DAY);
  await s.events.cards([due(0)]);
  w.clock.t = T0 + CARD_KEEP_MS - 1;
  assert.equal((await s.events.cards([due(0)])).made, 0);
  w.clock.t += 1;
  await s.events.cards([]);
  assert.deepEqual(s.events.ledger.cards, {});
});

// ---- the limits ----

test('the kill switch: nothing made, held or counted, and the card is told once it goes', async t => {
  const w = await world(t);
  const s = await w.server();
  await writeFile(s.killSwitchPath, '');
  assert.deepEqual(await s.events.cards([due(0)]), { made: 0, held: 0, off: 1, failed: 0 });
  assert.equal(s.events.ledger.suppressed.n, 0);
  assert.deepEqual(s.events.ledger.cards, {});
  assert.equal(s.eventsOf().length, 0);
  await unlink(s.killSwitchPath);
  assert.equal((await s.events.cards([due(0)])).made, 1);
});

test('six an hour and 24 a day, of its own: held past that and told when there is room, never at anyone else\'s cost', async t => {
  const w = await world(t);
  const s = await w.server();
  assert.equal(CARD_HOURLY, PER_SOURCE_HOURLY);
  const seven = Array.from({ length: 7 }, (_, i) => due(i));
  assert.deepEqual(await s.events.cards(seven), { made: 6, held: 1, off: 0, failed: 0 });
  w.clock.t += MIN;
  assert.deepEqual(await s.events.cards(seven), { made: 0, held: 1, off: 0, failed: 0 });
  assert.equal(s.logs.filter(l => l.includes('held back by its caps')).length, 1, 'said once');
  w.clock.t = T0 + HOUR;
  assert.equal((await s.events.cards(seven)).made, 1);
  // Its day: 24, whatever the hours.
  s.events.ledger.made = Array.from({ length: CARD_DAILY }, (_, i) => ({ source: CARD_LEDGER, at: T0 - 20 * HOUR + i * 30 * MIN }));
  w.clock.t = T0 + 2 * MIN;
  assert.equal((await s.events.cards([due(8)])).held, 1);
  s.events.ledger.made.pop();
  assert.equal((await s.events.cards([due(8)])).made, 1);
  // Two dozen cards take none of the job failures' day, and a full day of those takes none of theirs.
  const failed = n => [{ text: 'x', kind: 'cron', key: `cron:launchd:com.example.j${n}`, since: T0, exit: 1 }];
  s.events.ledger.made = [...Array.from({ length: DAILY_TOTAL - 1 }, () => ({ source: 'launchd', at: T0 - 5 * HOUR })), ...Array.from({ length: CARD_DAILY - 1 }, () => ({ source: CARD_LEDGER, at: T0 - 5 * HOUR }))];
  assert.equal((await s.events.fromAlerts(failed(1), { observable: new Set(['cron:launchd']) })).made, 1);
  assert.equal((await s.events.cards([due(9)])).made, 1);
});

test('no device is pushed for it', async () => {
  const t = await makePushEnv();
  try {
    const phone = await t.device('A phone');
    const events = createEvents({ store: t.env.store, clock: t.env.now, log: () => {} });
    const since = t.env.clock.t - 10 * MIN;
    assert.equal((await events.cards([due(0, since)])).made, 1);
    await t.svc.idle();
    await t.advance(HOUR);
    assert.equal(phone.opened().length, 0);
  } finally { await t.close(); }
});

// ---- the names are the server's own, and the wiring ----

test('no socket source may be named card or card-anything', async () => {
  const r = readEventsConfig({ events: { sources: { card: { title: 'A' }, 'card-waiting': { title: 'B' }, cards: { title: 'C' } } } });
  assert.deepEqual([...r.sources.keys()], ['cards']);
  assert.equal(r.problems.length, 2);
  for (const n of [CARD_SOURCE, CARD_LEDGER]) assert.equal(isReservedSource(n), true, n);
});

test('server.mjs offers the merged waits each minute, before the reminders and without waiting on them', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
  // Before the waits are read, which name the run by the same threads (board 66075dc2).
  assert.match(src, /answeredElsewhere\?\.searchAgain\(now\);\s*const waits = approvalWaitsNow\(now\);/);
  assert.match(src, /const waits = approvalWaitsNow\(now\);\s*events\.cards\(stuckCards\(waits, now, stuckParts\)\)\.catch\([^\n]*\);\s*try \{ await approvalReminders\.step\(waits, now\); \}/);
  assert.equal(src.match(/events\.cards\(/g).length, 1);
  assert.match(src, /const stuckParts = \{\s*refsOf: id => answeredElsewhere\?\.refsOf\(id\) \?\? answeredHere\?\.refsOf\(id\) \?\? null,\s*pastOf: r => threadPast\(threadsNow, r, endedNow\.get\(r\.sessionId\)\) === true,\s*rowOf: r => runIdsNow\.get\(r\.sessionId\)\?\.get\(r\.agent\) \?\? null,\s*kindOf: id => \{ const p = chatStore\.openPermissions\(\)\.find\(q => q\.requestId === id\); return p \? cardLines\.plainKindOf\(p\) : null; \}\s*\};/);
  assert.match(src, /\n {2}runIdsNow = runIds\(transcripts, now\);\n {2}endedNow = ended;\n/);
});

guardLivePort(test, assert);
