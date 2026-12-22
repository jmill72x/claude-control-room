// A card answered in JarvisOS waits on nobody (board 383b8656). On 2026-12-22 the lead asked
// for a Bash call at 11:26, it was allowed on the owner's phone at 11:42, and at 11:44 the page
// still said "waiting on your OK (Bash) 17 min. Answer it in Discord or the terminal.": the
// hooks' wait ends only with the call. And never the reverse: a prompt that may still wait is
// not read as answered. The real chat store, answered-elsewhere, answered-here and needs-you
// stores, put together as server.mjs does (its wiring is pinned at the end). Every name, id and
// time here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pageWaits, pageAnswered, cardWaits, mergeCardWaits, approvalWaits, threadTimes, threadPast, hasCardFor, describeWait, fileView, stuckCards, toolLabel, createApprovalReminders, reminderBody, STUCK_AFTER_MS } from '../lib/approval-wait.mjs';
import { runIds } from '../lib/live-agents.mjs';
import { agentKey, createNeedsYouStore, checkNeedsYou, needsYouAlerts, readSnapshot, OPENS_MAX } from '../lib/needs-you.mjs';
import { createAnsweredElsewhere } from '../lib/answered-elsewhere.mjs';
import { createAnsweredHere } from '../lib/answered-here.mjs';
import { createChatStore, VERDICT_FRESH_MS } from '../lib/chat-store.mjs';
import { bareAt, CLOSE_MS } from '../lib/wait-answers.mjs';
import { waitsCovered } from '../lib/alert-covered.mjs';
import { runsAtRisk, ownCallOf, createRecover } from '../lib/jarvis-recover.mjs';
import { morningWords } from '../lib/morning-words.mjs';
import { createHandler } from '../routes.mjs';
import { createCache } from '../cache.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const SEC = 1e3, MIN = 60e3, HOUR = 60 * MIN;
const LEAD = 'Inventlead';
const SID = 'a1b2c3d4-0000-4000-8000-0000000000aa';
const AGENT = 'a00000000000000c1', AGENT2 = 'a00000000000000c2';
const KEY = agentKey(AGENT), KEY2 = agentKey(AGENT2);
const T0 = new Date(2026, 11, 22, 11, 26, 38).getTime();
const CHANNEL = { pid: 4101, startedAt: T0 - HOUR };
const roster = { agents: [{ key: 'inventlead', name: LEAD }, { key: 'inventrun', name: 'Inventrun' }, { key: 'otherrun', name: 'Otherrun' }] };
const rosterName = w => roster.agents.find(a => a.key === String(w ?? '').toLowerCase())?.name ?? null;

// The server's parts over one chat folder. `open` is what each thread has running or asked, as
// its transcript shows it: [{ agent: null | AGENT | AGENT2, name, at }].
async function world({ dir = null, clock = { t: T0 }, prior = null } = {}) {
  const folder = dir ?? await mkdtemp(join(tmpdir(), 'after-allow-'));
  const store = createChatStore({ dir: folder, now: () => clock.t });
  await store.load();
  store.setPermissionHold(12 * HOUR + 3 * MIN);
  const w = { dir: folder, clock, store, open: [], saves: 0, marks: [], seq: 0, prior, mode: 'allow', discord: true };
  store.setRelayMode(() => w.mode);
  const pass = { threads: new Map(), ids: new Map() };
  const typeOf = (sid, key) => pass.threads.get(sid)?.types.get(key) ?? null;
  const past = r => threadPast(pass.threads, r) === true;
  const ae = createAnsweredElsewhere({ store, isLeadSession: id => id === SID, now: () => clock.t, log: () => {} });
  const here = createAnsweredHere({ store, refsOf: id => ae.refsOf(id), isLead: id => id === SID, waitParts: () => ({ leadName: LEAD, pastOf: past, typeOf, rosterName }) });
  let hint = null;
  const needsYou = createNeedsYouStore({
    whoFor: id => (id === SID ? LEAD : null), detailFor: (x, asks) => describeWait(x, asks, { typeOf, rosterName }), hintFor: () => hint?.() ?? null,
    onChange: () => { w.saves++; }, cardsFor: sid => here.cards(sid), bareFor: (sid, at) => here.bare(sid, at), markOk: ans => here.taken(ans), onAnswered: a => w.marks.push(a)
  });
  hint = () => { const c = store.openPermissions().filter(p => clock.t - p.relayedAt <= 2 * MIN).sort((a, b) => b.relayedAt - a.relayedAt)[0]; return c ? toolLabel(c.tool) : null; };
  store.subscribe(e => { if (e?.type === 'message') w.seq = e.message.seq; if (e?.type === 'verdict-taken') needsYou.settle(clock.t); else here.note(e); });
  const hasCard = hasCardFor({ waitThread: key => needsYou.permissionThread(key, clock.t), openCards: () => store.openPermissions(), canAllow: () => true, threadsOf: id => ae.threadsOf(id) });
  const refsOf = id => ae.refsOf(id) ?? here.refsOf(id) ?? null;
  const rowOf = r => pass.ids.get(r.sessionId)?.get(r.agent) ?? null;
  Object.assign(w, {
    needsYou, here,
    waits: () => mergeCardWaits(
      approvalWaits(needsYou.view(clock.t), LEAD, { threadOf: key => needsYou.permissionThread(key, clock.t) }),
      [...cardWaits(store.closablePermissions(), { threadsOf: id => ae.refsOf(id), pastOf: past, leadName: LEAD, typeOf, rosterName, sessionAt: store.permissionSessionAt }), ...here.untaken()]
    ),
    page: () => pageWaits(w.waits(), { view: needsYou.view(clock.t), leadName: LEAD, rowOf, refsOf, pastOf: past, threadOf: key => needsYou.permissionThread(key, clock.t), chatFor: x => hasCard(x), discord: () => w.discord }),
    answered: () => pageAnswered(here.list(needsYou.answered(clock.t)), { rowOf, refsOf: id => here.refsOf(id), pastOf: past }),
    file: () => fileView(w.waits(), clock.t, { hasCard }).waits,
    stuck: () => stuckCards(w.waits(), clock.t, { refsOf, pastOf: past, rowOf }),
    hasCard,
    hook: (event, extra = {}) => needsYou.record(checkNeedsYou({ session_id: SID, at: clock.t, hook_event_name: event, ...(event === 'Notification' ? { notification_type: 'permission_prompt' } : {}), ...extra }).value, clock.t),
    // The exact-command hook's report of a Bash prompt, card or none.
    report: () => here.noteReport(SID, clock.t),
    relay: (requestId, tool = 'Bash') => { if (tool === 'Bash') w.report(); return store.openPermission({ requestId, tool, description: 'Run secretcmd', inputPreview: '{"command":"secretcmd"}', relayedAt: clock.t }); },
    // Six seconds after the prompt shows, Claude Code's Notification.
    async prompt(requestId, { agent = null, tool = 'Bash' } = {}) { w.open.push({ agent, name: tool, at: clock.t }); await w.relay(requestId, tool); clock.t += 6 * SEC; w.hook('Notification'); },
    async tap(requestId, how = 'allow') { const r = await store.answerPermission(requestId, how, 'an invented phone'); assert.equal(r.ok, true, r.error); },
    // The channel has handed on everything up to the last message.
    ack: () => store.ack(w.seq),
    pass() {
      const file = agent => `/home/someone/.claude/projects/-x/${SID}${agent ? `/subagents/agent-${agent}` : ''}.jsonl`;
      const t = (agent, type) => {
        const mine = w.open.filter(o => o.agent === agent);
        const last = mine.length ? Math.max(...mine.map(o => o.at)) : T0 - MIN;
        return { sessionId: SID, subagent: agent !== null, meta: agent ? { agentType: type, description: 'd' } : null, agentSetting: null, agentName: agent ? null : LEAD, filePath: file(agent), records: [{ ts: last - 1, tokens: 1, model: 'claude-opus-5' }], lastLineTs: last, ended: false, openTools: mine.map(o => ({ name: o.name, at: o.at })) };
      };
      const list = [t(null), t(AGENT, 'inventrun'), t(AGENT2, 'otherrun')];
      pass.threads = threadTimes(list, clock.t);
      pass.ids = runIds(list, clock.t);
      if (w.prior) { needsYou.restore(w.prior, w.startedAt, clock.t); w.prior = null; }
      needsYou.confirm(pass.threads, clock.t);
      ae.pass({ threads: pass.threads, sessions: [SID], readAt: clock.t });
      here.pass({ read: pass.threads, sessions: [SID] });
    },
    row: agent => pass.ids.get(SID)?.get(agentKey(agent)) ?? null,
    // This server stops and another starts on the same folder, `ms` later.
    async restart({ ms = 5 * SEC, channel = CHANNEL } = {}) {
      const snap = JSON.parse(JSON.stringify(needsYou.snapshot(clock.t)));
      await store.flushPermissions();
      clock.t += ms;
      const next = await world({ dir: folder, clock, prior: snap });
      Object.assign(next, { startedAt: clock.t, open: w.open, seq: w.seq });
      if (channel) next.store.channelHello(channel);
      return next;
    },
    clean: () => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  });
  if (dir === null) store.channelHello(CHANNEL);
  return w;
}
const run = (name, fn) => test(name, async () => { const w = await world(); try { await fn(w); } finally { await w.clean(); } });
const minutes = (w, n) => { w.clock.t += n * MIN; };
// Nothing anywhere says that anyone waits.
const quiet = (w, why) => {
  assert.deepEqual(w.needsYou.view(w.clock.t), [], `${why}: the wait`);
  assert.deepEqual(w.page(), [], `${why}: the page`);
  assert.deepEqual(w.file(), [], `${why}: the answer watch's file`);
  assert.deepEqual(needsYouAlerts(w.needsYou.view(w.clock.t), w.clock.t + HOUR), [], `${why}: the alerts`);
  assert.deepEqual(w.stuck(), [], `${why}: the lead's event`);
};

run('12-22 replayed: allowed at 11:42, the wait is over everywhere at once, though the call runs on; its end takes the answer away too', async w => {
  await w.prompt('ozbmq');
  // Open: a card on the page, from the first moment (no sessions pass has tied the two yet).
  const [open] = w.page();
  assert.deepEqual(open, { who: LEAD, run: null, tool: 'Bash', since: T0 + 6 * SEC, cardSince: null, row: null, chat: true });
  assert.deepEqual(w.answered(), []);
  minutes(w, 1);
  w.pass();
  assert.equal(w.page()[0].cardSince, T0, 'the page can tell which card it is');
  minutes(w, 15);
  w.pass();
  assert.equal(w.page().length, 1, 'open, however long');
  const tapAt = w.clock.t;
  const saves = w.saves;
  await w.tap('ozbmq');
  await w.ack();
  assert.ok(w.saves > saves, 'on file at once: the call may restart this server');
  assert.equal(w.needsYou.snapshot(w.clock.t).waits[0].opens[0].ans.at, tapAt);
  assert.deepEqual(w.marks.map(a => [a.tool, a.run, a.how]), [['Bash', null, 'allow']]);
  for (const n of [0, 1, 2, 20]) {
    // A sessions pass a minute.
    for (let i = 0; i < n; i++) { minutes(w, 1); w.pass(); }
    quiet(w, `${n} min on`);
    assert.deepEqual(w.answered(), [{ who: LEAD, run: null, tool: 'Bash', since: T0 + 6 * SEC, at: tapAt, how: 'allow', row: null }]);
  }
  assert.equal(w.marks.length, 1, 'said once');
  // The call ends.
  w.open = [];
  w.hook('PostToolUse', { tool_name: 'Bash', duration_ms: 20 * MIN });
  quiet(w, 'over');
  assert.deepEqual(w.answered(), []);
  // The next prompt is a new wait.
  await w.prompt('nxtcd');
  assert.deepEqual(w.page().map(x => [x.tool, x.chat, x.answer]), [['Bash', true, undefined]]);
});

run('Deny: over at once as well, until the turn goes on', async w => {
  await w.prompt('ozbmq', { tool: 'Edit' });
  minutes(w, 3);
  await w.tap('ozbmq', 'deny');
  await w.ack();
  quiet(w, 'denied');
  assert.deepEqual(w.answered().map(a => [a.tool, a.how]), [['Edit', 'deny']]);
  w.open = [];
  w.clock.t += SEC;
  w.hook('Stop');
  assert.deepEqual(w.answered(), []);
});

run('no reminder, and none of the lead\'s waits holds the wake-up, once answered; a card that waits has both', async w => {
  const pushes = [];
  const reminders = createApprovalReminders({ push: async body => { pushes.push(body); return { delivered: 1 }; }, quiet: () => false, hasCard: w.hasCard, log: () => {} });
  await w.prompt('ozbmq');
  minutes(w, 11);
  await reminders.step(w.waits(), w.clock.t);
  assert.equal(pushes.length, 1);
  assert.match(pushes[0], /Answer it in Needs you in JarvisOS\.$/);
  assert.equal(w.waits().some(x => x.own), true);
  minutes(w, 5);
  await w.tap('ozbmq');
  // Between the tap and the channel's word: asked of nobody.
  minutes(w, 1);
  await reminders.step(w.waits(), w.clock.t);
  assert.deepEqual(w.file(), []);
  await w.ack();
  for (let i = 0; i < 60; i++) { minutes(w, 1); w.pass(); await reminders.step(w.waits(), w.clock.t); }
  assert.equal(pushes.length, 1, 'an hour of the call: no reminder');
  assert.equal(w.waits().some(x => x.own), false);
});

run('two cards at once, the first answered: the other still waits, from its own time, and is the one said', async w => {
  await w.prompt('firs1', { agent: AGENT });
  w.clock.t += 4 * SEC;
  await w.prompt('secd2', { agent: AGENT2, tool: 'Edit' });
  minutes(w, 1);
  w.pass();
  assert.deepEqual(w.page().map(x => [x.run, x.tool, x.chat]), [['Inventrun', 'Bash', true], ['Otherrun', 'Edit', true]]);
  await w.tap('firs1');
  await w.ack();
  for (const n of [0, 3]) {
    minutes(w, n);
    w.pass();
    assert.deepEqual(w.page().map(x => [x.run, x.tool, x.row, x.chat, x.answer]), [['Otherrun', 'Edit', w.row(AGENT2), true, undefined]], `${n} min on: one wait, no phantom beside it`);
    assert.deepEqual(w.answered().map(a => [a.run, a.tool, a.row]), [['Inventrun', 'Bash', w.row(AGENT)]]);
  }
  await w.tap('secd2', 'deny');
  await w.ack();
  quiet(w, 'both answered');
});

run('two cards at once, the second answered: the first still waits', async w => {
  await w.prompt('firs1', { agent: AGENT });
  w.clock.t += 4 * SEC;
  await w.prompt('secd2', { agent: AGENT2, tool: 'Edit' });
  minutes(w, 1);
  w.pass();
  await w.tap('secd2');
  await w.ack();
  assert.deepEqual(w.page().map(x => [x.run, x.tool]), [['Inventrun', 'Bash']]);
  assert.equal(w.needsYou.view(w.clock.t).length, 1, 'the hooks\' wait too');
});

run('two cards relayed before either prompt is named, one answered: still a wait until the other is', async w => {
  // Claude Code shows one prompt at a time: the second waits behind the first.
  w.open.push({ agent: null, name: 'Bash', at: w.clock.t }, { agent: AGENT, name: 'Bash', at: w.clock.t });
  await w.relay('firs1');
  await w.relay('secd2');
  w.clock.t += 6 * SEC;
  w.hook('Notification');
  minutes(w, 1);
  w.pass();
  await w.tap('firs1');
  await w.ack();
  assert.equal(w.needsYou.view(w.clock.t).length, 1, 'which of the two was meant can\'t be told, so it waits');
  assert.equal(w.page().length, 1, 'once');
  assert.equal(w.page()[0].chat, true);
  // The second one's own notice comes as it shows, over a minute after its card was relayed: too
  // long for it to be known as that card's, so it waits until its call ends (Ultron's M1).
  w.clock.t += 6 * SEC;
  w.hook('Notification');
  assert.equal(w.page().length, 1);
  const at = w.clock.t;
  await w.tap('secd2');
  await w.ack();
  assert.deepEqual(w.page().map(x => [x.since, x.chat, x.answer, x.noCard]), [[at, false, undefined, undefined]]);
  w.hook('PostToolUse', { tool_name: 'Bash', duration_ms: 5 });
  w.open = [];
  w.pass();
  quiet(w, 'its call ended');
});

// Ultron's M1: a prompt that never got a card, beside a subagent's card. `gap` is how long after
// that card it comes; `report` whether it is a Bash prompt, which the command hook reports.
for (const [name, gap, report] of [['a minute after the card, a tool nothing reports', MIN, false], ['at once after it, a Bash prompt', 2 * SEC, true]]) {
  run(`a prompt with no card is not answered by a subagent's card: ${name}`, async w => {
    const pushes = [];
    const reminders = createApprovalReminders({ push: async body => { pushes.push(body); return { delivered: 1 }; }, quiet: () => false, hasCard: w.hasCard, discord: () => w.discord, log: () => {} });
    await w.prompt('subcd', { agent: AGENT });
    // Another agent's call clears the whole wait, and with it the card's own notice.
    w.hook('PostToolUse', { tool_name: 'Read', duration_ms: 5 });
    assert.deepEqual(w.needsYou.view(w.clock.t), []);
    w.clock.t += gap;
    w.open.push({ agent: null, name: report ? 'Bash' : 'Edit', at: w.clock.t });
    if (report) w.report();
    w.clock.t += 6 * SEC;
    w.hook('Notification');
    const at = w.clock.t;
    w.pass();
    if (report) assert.deepEqual(w.page().map(x => [x.run, x.tool, x.chat, x.noCard]), [['Inventrun', 'Bash', true, undefined], [null, 'Bash', false, 'discord']], 'both are said, neither hidden behind the other');
    w.clock.t += 5 * SEC;
    await w.tap('subcd');
    await w.ack();
    assert.deepEqual(w.marks, [], 'nothing is marked answered');
    minutes(w, 1);
    w.pass();
    assert.deepEqual(w.page().filter(x => x.run === null).map(x => [x.since, x.chat, x.answer]), [[at, false, undefined]], 'the lead still waits');
    minutes(w, 11);
    w.pass();
    await reminders.step(w.waits(), w.clock.t);
    assert.equal(pushes.length, 1, 'and the reminders go on');
    if (report) assert.match(pushes[0], /Answer it in Discord, or in the terminal at the Mac mini\.$/);
    // Over a restart too.
    const n = await w.restart();
    n.pass();
    assert.deepEqual(n.page().filter(x => x.run === null).map(x => [x.since, x.noCard]), [[at, report ? 'discord' : undefined]]);
  });
}

// The three prompts without a card in the service's log, by their times alone: what came in the
// minute before, the report, the Notification. In each, the lead's last card is over, and a card
// of a subagent's (not in the log) opens 9 s before the Notification and is allowed after it.
for (const [day, before] of [
  ['12-09 19:15:48', async w => { await w.prompt('befor'); w.clock.t += 9595; await w.tap('befor'); await w.ack(); w.clock.t += 8331; w.hook('PostToolUse'); w.clock.t += 5792; }],
  ['12-18 16:32:54', async w => { await w.relay('befor', 'Agent'); w.clock.t += 2672; await w.tap('befor'); await w.ack(); w.clock.t += 24; w.hook('PostToolUse'); w.clock.t += 42091; }],
  ['12-22 09:27:15', async w => { w.clock.t += MIN; }]
]) run(`the log, ${day}: the lead's Bash prompt with no card, 6 s after its report, is never read as answered`, async w => {
  await before(w);
  const marks = w.marks.length;
  await w.relay('subcd');
  w.clock.t += 2973;
  w.report();
  w.clock.t += 6033;
  w.hook('Notification');
  const at = w.clock.t;
  assert.equal(w.needsYou.permissionThread(w.needsYou.view(at)[0].key, at).noCard, true);
  w.clock.t += 4 * SEC;
  await w.tap('subcd');
  await w.ack();
  assert.equal(w.marks.length, marks);
  assert.deepEqual(w.page().filter(x => x.noCard).map(x => [x.since, x.tool, x.noCard]), [[at, 'Bash', 'discord']]);
});

test('which report has no card: one card goes with one report, within a second or two; times are all that is kept', () => {
  assert.equal(bareAt([T0], [T0 + 90], T0 + 6 * SEC), false);
  assert.equal(bareAt([T0 + 30], [T0], T0 + 6 * SEC), false);
  assert.equal(bareAt([T0], [], T0 + 6 * SEC), true);
  assert.equal(bareAt([T0], [T0 + 5 * SEC], T0 + 6 * SEC), true, 'another prompt\'s card');
  assert.equal(bareAt([T0, T0 + 500], [T0 + 90], T0 + 6 * SEC), true, 'two reports, one card');
  assert.equal(bareAt([T0, T0 + 500], [T0 + 90, T0 + 510], T0 + 6 * SEC), false);
  assert.equal(bareAt([T0], [], T0 + CLOSE_MS + 1), false, 'too long before');
  assert.equal(bareAt([], [], T0), false);
  const here = createAnsweredHere({ store: { requestStates: () => [] }, isLead: id => id === SID });
  here.noteReport('another-session', T0);
  assert.deepEqual([here.bare('another-session', T0 + SEC), here.bare(SID, T0 + SEC)], [false, false]);
  here.noteReport(SID, T0);
  assert.deepEqual([here.bare(SID, T0 + SEC), here.bare('another-session', T0 + SEC)], [true, false]);
});

run('a Bash card answered somewhere else had its card: the next prompt\'s card is still its own', async w => {
  await w.prompt('firs1');
  w.store.closePermissionsElsewhere({ ids: new Set(['firs1']) });
  assert.equal(w.store.permission('firs1').state, 'elsewhere');
  w.open = [];
  w.hook('PostToolUse', { tool_name: 'Bash', duration_ms: 5 });
  w.clock.t += SEC;
  await w.prompt('secd2');
  assert.deepEqual(w.page().map(x => [x.chat, x.noCard]), [[true, undefined]]);
  await w.tap('secd2');
  await w.ack();
  quiet(w, 'the second');
});

run('no card: said to be answered in Discord until that is switched off; an open card of any age is never "no card"', async w => {
  w.report();
  w.clock.t += 6 * SEC;
  w.hook('Notification');
  const id = () => w.page().map(x => [x.chat, x.noCard]);
  assert.deepEqual(id(), [[false, 'discord']]);
  w.discord = false;
  assert.deepEqual(id(), [[false, 'terminal']]);
  assert.equal(w.stuck().length, 0);
  const v = await world();
  try {
    await v.relay('queue');
    minutes(v, 10);
    v.hook('Notification');
    assert.ok(v.page().every(x => x.noCard === undefined), 'a card queued ten minutes behind another');
  } finally { await v.clean(); }
});

for (const [mode, how, taken] of [['allow', 'allow', true], ['allow', 'deny', true], ['deny', 'deny', true], ['deny', 'allow', false], ['off', 'deny', false], ['off', 'allow', false], ['unknown', 'allow', false]]) {
  run(`${how} acked while the channel's relay is "${mode}": ${taken ? 'taken' : 'dropped there, so not known to have arrived'}`, async w => {
    await w.prompt('ozbmq');
    minutes(w, 1);
    w.pass();
    await w.tap('ozbmq', how);
    const at = w.clock.t;
    w.mode = mode;
    await w.ack();
    w.mode = 'allow'; // Allowed again later: that answer is gone all the same.
    if (taken) { quiet(w, mode); assert.equal(w.answered().length, 1); return; }
    assert.deepEqual(w.page().map(x => x.answer), [{ at, how, state: 'unsure' }]);
    assert.deepEqual([w.answered(), w.marks], [[], []]);
    assert.equal(w.here.taken({ card: `card:ozbmq:${T0}`, at, how }), false, 'a mark that says so is not borne out');
    const n = await w.restart();
    n.pass();
    assert.deepEqual([n.page().map(x => x.answer?.state), n.answered()], [['unsure'], []]);
  });
}

run('a mark in the file that the chat log does not bear out is dropped at the start', async w => {
  await w.prompt('ozbmq');
  const n = await w.restart();
  const ans = { card: `card:ozbmq:${T0}`, at: T0 + 5 * SEC, how: 'allow', tool: 'Bash', run: null };
  n.prior.waits[0].opens = [{ at: T0 + 6 * SEC, hint: 'Bash', ans }];
  assert.deepEqual(readSnapshot(n.prior, n.startedAt, n.clock.t).waits[0].opens[0].ans, ans, 'its shape is good');
  n.pass();
  assert.equal(n.page().length, 1, 'the card is open, so it waits');
  assert.deepEqual([n.answered(), n.marks], [[], []]);
  // The right card with another time or another answer is not that answer.
  await n.tap('ozbmq');
  await n.ack();
  const good = n.needsYou.snapshot(n.clock.t).waits[0].opens[0].ans;
  assert.equal(n.here.taken(good), true);
  for (const bad of [{ ...good, at: good.at - 1 }, { ...good, how: 'deny' }, { ...good, card: 'card:ozbmq:1' }, null]) assert.equal(n.here.taken(bad), false, JSON.stringify(bad));
});

run('a second card from the same run: a new wait, counted from its own start', async w => {
  await w.prompt('firs1', { agent: AGENT });
  minutes(w, 1);
  w.pass();
  await w.tap('firs1');
  await w.ack();
  quiet(w, 'the first');
  minutes(w, 4);
  // Its first call ended; no hook said so (a subagent's end comes late or not at all).
  w.open = [];
  const at = w.clock.t;
  await w.prompt('secd2', { agent: AGENT });
  assert.deepEqual(w.needsYou.view(w.clock.t).map(x => x.since), [at + 6 * SEC], 'never the first one\'s five minutes');
  minutes(w, 1);
  w.pass();
  assert.deepEqual(w.page().map(x => [x.run, x.since, x.chat]), [['Inventrun', at, true]]);
  assert.deepEqual(w.answered().filter(a => a.row !== null), [], 'the run\'s row says it waits, not that it was allowed');
  await w.tap('secd2');
  await w.ack();
  quiet(w, 'the second');
});

run('a prompt with no card of its own, behind one that was allowed: it waits, and the terminal is where', async w => {
  await w.prompt('firs1');
  minutes(w, 1);
  await w.tap('firs1');
  await w.ack();
  w.clock.t += 10 * SEC;
  w.hook('Notification'); // The relay was down: no card.
  const [left] = w.page();
  assert.deepEqual([left.since, left.chat, left.answer], [w.clock.t, false, undefined]);
  // Two notices and one card, the card allowed after both.
  const v = await world();
  try {
    await v.prompt('only1');
    v.clock.t += 20 * SEC;
    v.hook('Notification');
    await v.tap('only1');
    await v.ack();
    assert.equal(v.page().length, 1, 'one answer settles one prompt');
  } finally { await v.clean(); }
});

run('a prompt with no card, just after an allowed call ended, or while an old card still waits: neither card is taken for it', async w => {
  await w.prompt('firs1');
  w.clock.t += 5 * SEC;
  await w.tap('firs1');
  await w.ack();
  w.open = [];
  w.hook('PostToolUse', { tool_name: 'Bash', duration_ms: 100 });
  w.clock.t += 10 * SEC;
  w.hook('Notification');
  assert.deepEqual(w.page().map(x => [x.since, x.chat]), [[w.clock.t, false]], 'the card was answered before this prompt was told of');
  const v = await world();
  try {
    await v.prompt('old01', { agent: AGENT });
    v.hook('PostToolUse', { tool_name: 'Read', duration_ms: 5 }); // The live hooks lose a subagent's wait so.
    minutes(v, 1);
    v.pass();
    minutes(v, 60);
    v.hook('Notification');
    const at = v.clock.t;
    v.clock.t += 10 * SEC;
    await v.tap('old01');
    await v.ack();
    assert.deepEqual(v.needsYou.view(v.clock.t).map(x => x.since), [at], 'an hour-old card is not this prompt\'s');
  } finally { await v.clean(); }
});

run('a card just answered brings no reminder and no event to the lead; one not known to have arrived brings both', async w => {
  const pushes = [];
  const reminders = createApprovalReminders({ push: async body => { pushes.push(body); return { delivered: 1 }; }, quiet: () => false, hasCard: w.hasCard, log: () => {} });
  await w.prompt('ozbmq', { agent: AGENT });
  minutes(w, 1);
  w.pass();
  await reminders.step(w.waits(), w.clock.t);
  w.clock.t = T0 + STUCK_AFTER_MS - 10 * SEC;
  await w.tap('ozbmq');
  w.clock.t += MIN;
  await reminders.step(w.waits(), w.clock.t);
  assert.deepEqual([w.waits().length, pushes.length, w.stuck().length], [1, 0, 0]);
  minutes(w, 2);
  await reminders.step(w.waits(), w.clock.t);
  assert.deepEqual([pushes.length, w.stuck().length], [1, 1]);
  assert.match(pushes[0], /^Inventrun has waited .* Answer it in the terminal at the Mac mini\.$/);
  for (const x of w.waits()) assert.equal('card' in x, false, 'which card it is stays in the server');
});

run('the channel\'s process gone: its prompts went with it, answered or not, so no wait and no run is left of them', async w => {
  await w.prompt('firs1', { agent: AGENT });
  w.clock.t += 4 * SEC;
  await w.prompt('secd2', { agent: AGENT2, tool: 'Edit' });
  minutes(w, 1);
  w.pass();
  await w.tap('firs1');
  await w.ack();
  await w.tap('secd2');
  minutes(w, 3);
  assert.deepEqual([w.answered().map(a => a.run), w.here.untaken().map(x => x.run)], [['Inventrun'], ['Otherrun']]);
  w.store.channelHello({ pid: 4999, startedAt: w.clock.t });
  assert.deepEqual([w.here.runs(), w.here.untaken()], [[], []]);
});

test('a hooks wait that can be one card only pairs with that one, not with the nearest', () => {
  const h = { key: 'needs-you:aaaa', who: LEAD, run: null, tool: 'Bash', since: T0, own: true, thread: null, card: `card:sub01:${T0 - 100 * SEC}` };
  const sub = { key: 'card:sub01', requestId: 'sub01', who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0 - 100 * SEC, own: false, runs: ['Inventrun'] };
  const own = { key: 'card:own02', requestId: 'own02', who: LEAD, run: null, tool: 'Bash', since: T0 + 50 * SEC, own: true, runs: [] };
  const got = mergeCardWaits([h], [sub, own]);
  assert.deepEqual(got.map(w => [w.run, w.since, w.cardSince]), [['Inventrun', sub.since, sub.since], [null, own.since, own.since]]);
  assert.ok(got.every(w => !('card' in w)));
});

run('answered with the channel down: on its way, then not known to have arrived; never "answered"', async w => {
  await w.prompt('ozbmq', { agent: AGENT });
  minutes(w, 1);
  w.pass();
  const at = w.clock.t;
  await w.tap('ozbmq');
  assert.deepEqual(w.page().map(x => [x.run, x.answer]), [['Inventrun', { at, how: 'allow', state: 'sent' }]]);
  assert.deepEqual(w.answered(), []);
  assert.deepEqual(needsYouAlerts(w.needsYou.view(w.clock.t), w.clock.t + HOUR), []);
  // A live hook closes the hooks' wait on any call of the session: the run's is not lost.
  w.hook('PostToolUse', { tool_name: 'Read', duration_ms: 5 });
  assert.equal(w.page().length, 1);
  w.clock.t = at + VERDICT_FRESH_MS + 1;
  const late = [{ who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, cardSince: T0, row: w.row(AGENT), chat: false, answer: { at, how: 'allow', state: 'unsure' } }];
  assert.deepEqual(w.page(), late, 'the prompt may still wait, and only the terminal can take it');
  // The channel comes back and acks: it drops an answer that old.
  await w.ack();
  assert.deepEqual(w.page(), late);
  assert.deepEqual(w.answered(), []);
  assert.equal(w.file().length, 1);
  w.clock.t = T0 + STUCK_AFTER_MS + MIN;
  assert.equal(w.stuck().length, 1);
  // The run moves on (it was answered in the terminal).
  w.open = [{ agent: AGENT, name: 'Read', at: w.clock.t }];
  w.pass();
  assert.deepEqual(w.page(), []);
});

run('the lead\'s own card, answered and not taken: his wait stays, with what is known of the answer', async w => {
  await w.prompt('ozbmq');
  minutes(w, 2);
  await w.tap('ozbmq');
  const at = w.clock.t;
  assert.deepEqual(w.page().map(x => [x.chat, x.answer?.state]), [[false, 'sent']]);
  minutes(w, 3);
  assert.deepEqual(w.page().map(x => [x.chat, x.answer]), [[false, { at, how: 'allow', state: 'unsure' }]]);
  assert.equal(w.waits()[0].own, true, 'it holds the wake-up as before');
  // Answered at the terminal.
  w.hook('PostToolUse', { tool_name: 'Bash', duration_ms: 10 });
  w.open = [];
  w.pass();
  assert.deepEqual(w.page(), []);
});

run('acked by another channel process: the prompt it was for was not this process\'s, so nothing is said to be answered', async w => {
  await w.prompt('ozbmq');
  minutes(w, 1);
  await w.tap('ozbmq');
  w.store.channelHello({ pid: 4999, startedAt: w.clock.t });
  await w.ack();
  assert.equal(w.needsYou.view(w.clock.t).length, 1);
  assert.deepEqual(w.answered(), []);
});

run('a restart of this server while the allowed call runs: still answered', async w => {
  await w.prompt('ozbmq');
  minutes(w, 16);
  w.pass();
  await w.tap('ozbmq');
  await w.ack();
  const at = w.clock.t;
  const n = await w.restart();
  quiet(n, 'before its first pass');
  n.pass();
  quiet(n, 'after it');
  assert.deepEqual(n.answered(), [{ who: LEAD, run: null, tool: 'Bash', since: T0 + 6 * SEC, at, how: 'allow', row: null }]);
  // And with the mark lost, the chat log still knows that the channel took it.
  const m = await n.restart();
  for (const x of m.prior.waits) { delete x.opens[0].ans; }
  m.pass();
  quiet(m, 'from the log');
});

run('a subagent\'s card over a restart: open it waits, allowed its row says so', async w => {
  await w.prompt('firs1', { agent: AGENT });
  w.clock.t += 4 * SEC;
  await w.prompt('secd2', { agent: AGENT2, tool: 'Edit' });
  minutes(w, 1);
  w.pass();
  await w.tap('firs1');
  await w.ack();
  const n = await w.restart();
  n.pass();
  n.clock.t += MIN;
  n.pass();
  assert.deepEqual(n.page().map(x => [x.run, x.tool]), [['Otherrun', 'Edit']]);
  assert.deepEqual(n.answered().map(a => [a.run, a.row]), [['Inventrun', n.row(AGENT)]]);
});

run('a restart between the tap and the channel taking it: answered only once the same process takes it, in time', async w => {
  await w.prompt('ozbmq');
  minutes(w, 1);
  await w.tap('ozbmq');
  const n = await w.restart();
  n.pass();
  assert.deepEqual(n.page().map(x => x.answer?.state), ['sent']);
  await n.ack();
  quiet(n, 'the same process took it');

  for (const [why, how] of [['another process', { channel: { pid: 4999, startedAt: T0 + 2 * MIN } }], ['too late', { ms: VERDICT_FRESH_MS + SEC }]]) {
    const a = await world({ clock: { t: T0 } });
    try {
      await a.prompt('ozbmq');
      minutes(a, 1);
      await a.tap('ozbmq');
      const b = await a.restart(how);
      b.pass();
      await b.ack();
      assert.equal(b.needsYou.view(b.clock.t).length, 1, why);
      assert.deepEqual(b.answered(), [], why);
    } finally { await a.clean(); }
  }
});

run('a card that timed out on the page is still a wait, for the terminal; so is one closed with its channel, or a repeated id', async w => {
  await w.prompt('ozbmq', { agent: AGENT });
  minutes(w, 1);
  w.pass();
  w.clock.t = T0 + 12 * HOUR + 3 * MIN + 1;
  w.store.openPermissions();
  assert.deepEqual(w.page().map(x => [x.run, x.chat, x.answer]), [['Inventrun', false, undefined]]);
  assert.deepEqual(w.answered(), []);
  const v = await world();
  try {
    await v.prompt('ozbmq');
    await v.tap('ozbmq');
    await v.ack();
    quiet(v, 'answered');
    // The id again: nobody can answer that one here.
    v.clock.t += 10 * SEC;
    await v.prompt('ozbmq');
    assert.deepEqual(v.page().map(x => [x.since, x.chat]), [[v.clock.t, false]]);
  } finally { await v.clean(); }
});

run('an answer read from a store that throws, or for a session that is not the lead\'s, settles nothing', async w => {
  await w.prompt('ozbmq');
  await w.tap('ozbmq');
  await w.ack();
  const other = createNeedsYouStore({ cardsFor: () => { throw new Error('x'); } });
  other.record(checkNeedsYou({ session_id: SID, at: w.clock.t, hook_event_name: 'Notification', notification_type: 'permission_prompt' }).value, w.clock.t);
  assert.equal(other.view(w.clock.t).length, 1);
  assert.deepEqual(w.here.cards('another-session'), []);
  const broken = createAnsweredHere({ store: { requestStates: () => { throw new Error('x'); } }, isLead: () => true });
  assert.deepEqual([broken.cards(SID), broken.untaken(), broken.runs(), broken.list(null)], [[], [], [], []]);
});

run('nothing of the card or the session reaches the page', async w => {
  await w.prompt('ozbmq', { agent: AGENT });
  minutes(w, 1);
  w.pass();
  const texts = [JSON.stringify([w.page(), w.needsYou.view(w.clock.t)])];
  await w.tap('ozbmq');
  texts.push(JSON.stringify([w.page(), w.answered(), w.needsYou.view(w.clock.t)]));
  await w.ack();
  assert.equal(w.answered().length, 1);
  texts.push(JSON.stringify([w.page(), w.answered()]));
  for (const text of texts) for (const leak of [SID, AGENT, KEY, KEY2, 'ozbmq', 'card:', 'requestId', '/home', 'secretcmd', 'invented phone']) assert.equal(text.includes(leak), false, leak);
  // The log's line of what became of it: an id, times and a yes or no.
  const month = (await readdir(w.dir)).find(f => f.endsWith('.jsonl'));
  const line = (await readFile(join(w.dir, month), 'utf8')).trim().split('\n').map(l => JSON.parse(l)).find(l => l.op === 'verdict');
  assert.deepEqual(Object.keys(line).sort(), ['at', 'id', 'op', 'relayedAt', 'taken']);
});

test('the §28 hooks name the tool: of two asks the answered one goes, by its tool and time', () => {
  const cards = [{ id: 'card:a:1', tool: 'Bash', label: 'Bash', run: null, relayedAt: T0 + 200, state: 'taken', answeredAt: T0 + MIN, how: 'allow' }];
  const store = createNeedsYouStore({ whoFor: () => LEAD, detailFor: (w, asks) => describeWait(w, asks), cardsFor: () => cards });
  const post = (event, extra) => store.record(checkNeedsYou({ session_id: SID, hook_event_name: event, ...extra }).value, extra.at);
  post('PermissionRequest', { at: T0, tool_name: 'Bash' });
  post('PermissionRequest', { at: T0 + SEC, tool_name: 'Edit', agent_id: AGENT });
  post('Notification', { at: T0 + 6 * SEC, notification_type: 'permission_prompt' });
  const now = T0 + 2 * MIN;
  assert.deepEqual(store.view(now).map(w => [w.tool, w.since]), [['Edit', T0 + SEC]]);
  assert.deepEqual(store.permissionThread(store.view(now)[0].key, now).asks, [{ agent: KEY, tool: 'Edit' }]);
  assert.deepEqual(store.answered(now).map(a => [a.since, a.ans.how]), [[T0, 'allow']]);
  // Over a restart, with the cards not read yet: the mark stays only on the chat log's word.
  for (const [markOk, left] of [[() => true, ['Edit']], [() => false, ['Bash']], [null, ['Bash']], [() => { throw new Error('x'); }, ['Bash']]]) {
    const next = createNeedsYouStore({ whoFor: () => LEAD, detailFor: (w, asks) => describeWait(w, asks), markOk });
    next.restore(JSON.parse(JSON.stringify(store.snapshot(now))), now, now);
    assert.deepEqual(next.view(now).map(w => w.tool), left);
  }
  post('PostToolUse', { at: now, tool_name: 'Bash', duration_ms: MIN - 200 });
  assert.deepEqual([store.view(now).length, store.answered(now).length], [1, 0], 'its call ended');
});

test('the file: a mark that is not one is none, a notice that is not one means one is missing, and more than are kept is never answered', () => {
  const at = T0 + MIN;
  const ans = { card: `card:ozbmq:${T0}`, at: T0 + 30 * SEC, how: 'allow', tool: 'Bash', run: null };
  const read = w => readSnapshot({ version: 1, at, waits: [{ sessionId: SID, since: T0, ...w }], asks: {} }, at, at).waits[0];
  assert.deepEqual(read({ opens: [{ at: T0, ans }] }), { sessionId: SID, since: T0, opens: [{ at: T0, ans }] });
  for (const bad of [{ ...ans, at: at + 1 }, { ...ans, how: 'yes' }, { ...ans, card: 'x' }, 'x', null]) assert.deepEqual(read({ opens: [{ at: T0, ans: bad }] }).opens, [{ at: T0 }], JSON.stringify(bad));
  assert.deepEqual(read({ opens: [{ at: T0, ans: { ...ans, run: '<img>', tool: 'rm -rf /' } }] }).opens[0].ans, { ...ans, tool: null });
  for (const opens of [[{ at: T0, ans }, { at: 'x' }], [], [{ at: at + 1 }]]) assert.equal(read({ opens }).crowded, true);
  assert.deepEqual(read({}), { sessionId: SID, since: T0 }, 'a file from before');
  // A crowded wait: its card taken, and still a wait.
  const store = createNeedsYouStore({ cardsFor: () => [{ id: 'card:a:1', tool: 'Bash', relayedAt: T0, state: 'taken', answeredAt: T0 + 5 * MIN, how: 'allow' }] });
  store.restore({ version: 1, at, waits: [{ sessionId: SID, since: T0, opens: [{ at: T0, ans }, { at: 'x' }] }], asks: {} }, at, at);
  assert.equal(store.view(at).length, 1);
  const many = createNeedsYouStore({ cardsFor: () => Array.from({ length: 40 }, (_, i) => ({ id: `card:a:${i}`, tool: 'Bash', relayedAt: T0, state: 'taken', answeredAt: T0 + 5 * MIN, how: 'allow' })) });
  for (let i = 0; i <= OPENS_MAX; i++) {
    many.record(checkNeedsYou({ session_id: SID, at: T0 + i, hook_event_name: 'Notification', notification_type: 'permission_prompt' }).value, T0 + i);
    assert.equal(many.view(T0 + i).length, i < OPENS_MAX ? 0 : 1, String(i));
  }
});

test('a wait whose answer is on its way asks for nothing in This morning', () => {
  const w = { who: LEAD, run: null, tool: 'Bash', since: T0, cardSince: T0, row: null, chat: false };
  const count = approvals => JSON.stringify(morningWords({ now: T0, waits: { approvals, sessions: [] } }) ?? null);
  assert.equal(count([{ ...w, answer: { at: T0, how: 'allow', state: 'sent' } }]), count([]));
  assert.notEqual(count([{ ...w, answer: { at: T0, how: 'allow', state: 'unsure' } }]), count([]));
});

test('the restart sheet: a run let go is still a run a restart ends, and is not said to wait', () => {
  const ROW = '0123456789abcdef', ROW2 = 'fedcba9876543210';
  const panel = { status: 'ok', data: { liveAgents: { runs: [{ id: ROW, agent: 'inventrun', session: LEAD, start: T0, last: T0 }], more: 0, unplaced: 0 }, unavailableRoots: [], unreadablePaths: [] } };
  const answered = (row, run) => ({ who: LEAD, run, tool: 'Bash', since: T0, at: T0 + MIN, how: 'allow', row, answered: true });
  const { runs } = runsAtRisk(panel, roster, [answered(ROW, 'Inventrun'), answered(ROW2, 'Otherrun')]);
  assert.deepEqual(runs, [{ id: ROW, name: 'Inventrun', last: T0 }, { id: ROW2, name: 'Otherrun', last: T0 + MIN }]);
  // The lead's own call is no run; the sheet says it apart (Ultron's L4).
  const own = extra => ({ ...answered(null, null), ...extra });
  assert.deepEqual(runsAtRisk(panel, roster, [own()]), { known: true, runs: [{ id: ROW, name: 'Inventrun', last: T0 }] });
  assert.deepEqual(ownCallOf(roster, [own(), own({ tool: 'Edit', at: T0 + 3 * MIN }), answered(ROW, 'Inventrun')]), { tool: 'Edit', at: T0 + 3 * MIN });
  assert.deepEqual(ownCallOf(roster, [own({ tool: '<img>' })]), { tool: null, at: T0 + MIN });
  for (const no of [own({ how: 'deny' }), own({ answered: undefined }), own({ who: 'Someone' }), own({ run: 'a subagent' }), own({ at: null }), null]) assert.equal(ownCallOf(roster, [no]), null, JSON.stringify(no));
  assert.deepEqual([ownCallOf(roster, null), ownCallOf(null, [own()])], [null, null]);
  // In the status the sheet reads; one whose waits can't be read says nothing of it.
  const view = approvalWaits => createRecover({ home: tmpdir(), dir: join(tmpdir(), 'after-allow-none'), stepUp: { pendingFor: () => null, has: () => false }, enabled: true, log: () => {}, roster, liveAgents: () => panel, approvalWaits }).view(T0);
  assert.deepEqual(view(() => [own()]).ownCall, { tool: 'Bash', at: T0 + MIN });
  for (const none of [() => [], () => { throw new Error('x'); }, null]) assert.equal('ownCall' in view(none), false);
});

test('a prompt with no card: the words of its reminder, and the notifier never takes another\'s push for it', () => {
  const at = T0 + 12 * MIN;
  const body = (w, o) => reminderBody([{ who: LEAD, run: null, since: T0, ...w }], at, o);
  assert.equal(body({ noCard: true }, { discord: true }), `${LEAD} has waited 12 min on an approval card. Answer it in Discord, or in the terminal at the Mac mini.`);
  assert.equal(body({ noCard: true }, { discord: false }), `${LEAD} has waited 12 min on an approval card. Answer it in the terminal at the Mac mini.`);
  assert.equal(body({}, { discord: true }), `${LEAD} has waited 12 min on an approval card. Answer it in the terminal at the Mac mini.`, 'its card ended: not Discord');
  const covered = noCard => waitsCovered({
    waitThread: () => ({ sessionId: SID, asks: [], hint: 'Bash', since: T0 + 6 * SEC, ...(noCard ? { noCard } : {}) }), openCards: () => [{ requestId: 'subcd', tool: 'Bash', relayedAt: T0 }],
    canAllow: () => true, threadsOf: () => [{ sessionId: SID, agent: KEY }], reachedSince: () => true
  })({ keys: ['needs-you:x'] });
  assert.deepEqual([covered(false), covered(true)], [true, false]);
});

const SERVE = { host: 'mini.example.ts.net', origin: 'https://mini.example.ts.net' };
async function dashboard(parts) {
  const handler = createHandler({
    cache: createCache(), ...parts, log: l => parts.logs?.push(l),
    todos: { readState: async () => ({ todos: [], revision: null }), save: async l => ({ todos: l, revision: null }) },
    config: { warnThreshold: 85, showAlertBanner: true, present: true, allowedHosts: ['mini.example.ts.net'] }
  });
  const req = { method: 'GET', url: '/api/dashboard', socket: { remoteAddress: '127.0.0.1' }, headers: { ...SERVE }, on(evt, fn) { if (evt === 'end') fn(); return req; }, unpipe() {}, pause() {} };
  let body = '';
  await handler(req, { writeHead() {}, end: b => { body = b; } });
  return JSON.parse(body);
}

test('/api/dashboard sends approvalsAnswered beside the waits; none set, or one that throws, leaves it out and the waits in', async () => {
  const list = [{ who: LEAD, run: null, tool: 'Bash', since: T0, at: T0 + MIN, how: 'allow', row: null }];
  assert.deepEqual((await dashboard({ approvalWaits: () => [], approvalsAnswered: () => list })).approvalsAnswered, list);
  assert.equal('approvalsAnswered' in await dashboard({ approvalWaits: () => [] }), false);
  const logs = [];
  const got = await dashboard({ approvalWaits: () => [], approvalsAnswered: () => { throw new Error('x'); }, logs });
  assert.deepEqual([got.approvalWaits, 'approvalsAnswered' in got, logs.length], [[], false, 1]);
});

test('server.mjs is put together as here', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  for (const part of [
    '  cardsFor: sid => answeredHere?.cards(sid) ?? [],\n',
    '  bareFor: (sid, at) => answeredHere?.bare(sid, at) ?? false,\n',
    '  markOk: ans => answeredHere?.taken(ans) ?? false,\n',
    '  answeredHere?.noteReport(value?.sessionId, Date.now());\n  return approvals?.noteExact(value) ?? \'off\';\n',
    '  chatStore.setRelayMode(() => approvals.channelRelay);\n',
    '  chatFor: w => pageHasCard(w),\n  discord: () => !discordFeedsOff()\n});',
    'chat?.lastStream(id) ?? null }), discord: () => !discordFeedsOff() });',
    "  chatStore.subscribe(e => { if (e?.type === 'verdict-taken') needsYou.settle(Date.now()); else answeredHere.note(e); });\n",
    '  try { answeredHere?.pass({ read: threadsNow, sessions: leadSessions }); }',
    '...answeredHere.untaken()];\n',
    'pageAnswered(answeredHere?.list(needsYou.answered(now)) ?? [], {',
    '  approvalsAnswered: now => pageApprovalsAnswered(now),\n',
    'refsOf: id => answeredElsewhere?.refsOf(id) ?? answeredHere?.refsOf(id) ?? null,'
  ]) assert.ok(src.includes(part), part);
  assert.ok(src.indexOf('try { answeredElsewhere?.pass(') < src.indexOf('try { answeredHere?.pass('));
});

guardLivePort(test, assert);
