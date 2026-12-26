// Tell me when it's done (lib/tell-when.mjs, lib/tell-when-routes.mjs, lib/live-agents.mjs's
// runState, the push service's `bell`; NEXT §199). Every item, run, name, device and key is
// invented; the board is a list here, the file is in a temp folder, the pushes go to the test's own
// fetch, and nothing touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, stat, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createTellWhen, cardHolds, bellWords, lengthOf, isBellPush, AGAIN_MS, TRIES_MAX, MAX_BELLS, KEEP_MS, BOARD_EVERY_MS, BELL_TAG, UPDATE_REF,
  ITEM_WORDS, BACK_WORDS, UPDATE_TROUBLE_WORDS, FALLBACK_WORDS
} from '../lib/tell-when.mjs';
import { createTellWhenRoutes, TELL_WHEN_PATH } from '../lib/tell-when-routes.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { runState, SETTLE_MS, LIVE_WINDOW_MS } from '../lib/live-agents.mjs';
import { pageAnswered } from '../lib/approval-wait.mjs';
import { createTranscriptParser } from '../lib/parse-transcript.mjs';
import { createTodoStore } from '../todos.mjs';
import { isQuiet } from '../lib/events.mjs';
import { payloadFor, ttlFor, ALERT_TTL_S, TOPICS } from '../lib/chat-push.mjs';
import { REPUSH_KINDS } from '../lib/repush.mjs';
import { pageConfig } from '../routes.mjs';
import { makePushEnv } from './helpers/push-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const RUN = n => String(n).padStart(16, '0');
const [A, B] = [ID(1), ID(2)];
const SECRET = 'Buy the MARKER boots';
const item = (id, over = {}) => ({ id, lane: 'idea', text: 'x', title: SECRET, ...over });
const T0 = new Date(2026, 4, 6, 13, 0).getTime();    // 1 PM on this machine's clock, whatever its zone
const NIGHT = new Date(2026, 4, 6, 23, 30).getTime();
const SEVEN = new Date(2026, 4, 7, 7, 0).getTime();
const agents = [{ key: 'lead', name: 'Lead' }, { key: 'maker', name: 'Maker' }];

// The parts a server is made of, over one file and one world, so that `start()` is a restart.
async function make(t, { devices = ['A phone', 'A tablet'], now = T0, answer = () => 201 } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bell-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const path = join(dir, 'data', 'tell-when.json');
  const state = { answer };
  const p = await makePushEnv({ answer: url => state.answer(url) });
  t.after(() => p.close());
  const dev = {};
  for (const name of devices) dev[name] = await p.device(name);
  const w = {
    todos: [item(A), item(B)], reads: 0, boardFails: false, diskFails: false, onPush: null, cards: false,
    // The live rows, and what the transcripts say of each run: null how while it goes on.
    rows: [{ id: RUN(1), agent: 'maker' }, { id: RUN(2), agent: 'lead' }, { id: RUN(3), agent: null }], runs: new Map([[RUN(1), { agent: 'maker', start: T0, how: null, at: T0 }]]), read: true,
    update: { offered: true, going: false, end: null, fresh: false }
  };
  const clock = { t: now };
  const logs = [];
  const start = async () => {
    const file = createReminderFile(path);
    const store = { ...file, write: async v => { if (w.diskFails) throw Object.assign(new Error('private words'), { code: 'ENOSPC' }); return file.write(v); } };
    await store.sweep();
    const s = createTellWhen({
      store, agents, now: () => clock.t, log: l => logs.push(l), quiet: at => isQuiet(at),
      board: async () => { w.reads++; if (w.boardFails) throw new Error('private words'); return { todos: w.todos }; },
      runs: () => (w.read ? { at: clock.t, stateOf: id => w.runs.get(id) ?? null } : null), liveRuns: () => w.rows, waits: () => w.cards,
      update: { offered: () => w.update.offered, going: () => w.update.going, endSince: at => (w.update.end !== null && w.update.end.at > at ? w.update.end.how : null), newSince: () => w.update.fresh },
      push: async (body, opts) => { await w.onPush?.(); return p.svc.bell(body, opts); },
      targets: () => p.env.devices.pushTargets()
    });
    await s.load();
    return s;
  };
  const on = (s, kind, ref) => s.set({ kind, ref, on: true });
  const off = (s, kind, ref) => s.set({ kind, ref, on: false });
  const got = (name = 'A phone') => dev[name].opened().map(o => o.notification);
  const words = name => got(name).map(n => n.body);
  const ends = (n, how, ms) => { w.runs.set(RUN(n), { agent: 'maker', start: T0, how, at: T0 + ms }); w.rows = w.rows.filter(r => r.id !== RUN(n)); };
  const file = async () => JSON.parse(await readFile(path, 'utf8'));
  const kept = async s => (await s.list()).bells.map(b => `${b.kind}${b.ended ? '+' : ''}`);
  return { w, clock, logs, start, on, off, got, words, ends, file, kept, path, p, dev, state };
}

// ---- a run ----

test('a run that ends: one notification on each device, and never another', async t => {
  const m = await make(t);
  const s = await m.start();
  assert.equal((await m.on(s, 'run', RUN(1))).status, 200);
  for (let i = 0; i < 5; i++) { m.clock.t += MIN; await s.pass(); }
  assert.deepEqual([m.words(), m.words('A tablet')], [[], []]);
  m.ends(1, 'ended', 42 * MIN + 20e3);
  m.clock.t = T0 + 43 * MIN;
  for (let i = 0; i < 30; i++) { await s.pass(); m.clock.t += 10 * MIN; }
  for (const name of ['A phone', 'A tablet']) {
    const [n, ...rest] = m.got(name);
    assert.deepEqual([n.title, n.body, rest.length], ['JarvisOS', "Maker's run ended after 42 min.", 0]);
    assert.match(n.tag, BELL_TAG);
    assert.ok(n.navigate.endsWith('/#overview'));
  }
  assert.deepEqual([await m.kept(s), (await m.file()).bells], [[], []]);
});

test('ended with trouble, and one that went quiet: each says what the server knows, and no more', async t => {
  for (const [how, body] of [['trouble', "Maker's run ended with trouble after 1 h 5 min."], ['quiet', "Maker's run went quiet after 1 h 5 min, with no final answer."]]) {
    const m = await make(t);
    const s = await m.start();
    await m.on(s, 'run', RUN(1));
    m.ends(1, how, 65 * MIN);
    await s.pass();
    assert.deepEqual(m.words(), [body]);
  }
});

test('a silent run is not called quiet while a card may be what it waits on', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'run', RUN(1));
  m.w.cards = true;
  m.ends(1, 'quiet', 30 * MIN);
  await s.pass();
  assert.deepEqual([m.words(), await m.kept(s)], [[], ['run']]);
  m.ends(1, 'ended', 50 * MIN); // allowed, and it went on
  await s.pass();
  assert.deepEqual(m.words(), ["Maker's run ended after 50 min."]);
});

test('a command he just allowed holds "went quiet" as the open card did, and the real end is told', async t => {
  const RUN2 = RUN(2);
  assert.deepEqual([[], [{ row: RUN(1) }], [{ row: RUN2 }], [{ row: RUN2 }, { row: null }]].map(c => cardHolds(RUN(1), c)), [false, true, false, true]);
  // Both lists, or a card answered after 13 minutes ends the bell while its command runs.
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /\n {2}waits: id => \{ const at = Date\.now\(\); return cardHolds\(id, \[\.\.\.pageApprovalWaits\(at\), \.\.\.pageApprovalsAnswered\(at\)\]\); \},\n/);
  const answered = pageAnswered([{ who: 'Lead', run: 'Maker', tool: 'Bash', since: T0, requestId: 'abcde', own: false, answer: { at: T0 + 13 * MIN, how: 'allow' } }], { rowOf: () => RUN(1), refsOf: () => [{ sessionId: 's', agent: 'a1' }], pastOf: () => false });
  assert.equal(cardHolds(RUN(1), answered), true, JSON.stringify(answered));
});

test('the last bell told, and its file could not be written: written at the next look, so a restart tells it no second time', async t => {
  const m = await make(t);
  let s = await m.start();
  await m.on(s, 'run', RUN(1));
  m.ends(1, 'ended', 5 * MIN);
  m.w.onPush = async () => { m.w.onPush = null; m.w.diskFails = true; };
  await s.pass();
  assert.deepEqual([m.words().length, await m.kept(s), (await m.file()).bells.length], [1, [], 1]);
  m.w.diskFails = false;
  await s.pass();
  assert.deepEqual((await m.file()).bells, []);
  s = await m.start();
  await s.pass();
  assert.equal(m.words().length, 1);
});

test('a run outlives a restart, and is told once; one that ended while the server was down is told as it comes back', async t => {
  const m = await make(t);
  await m.on(await m.start(), 'run', RUN(1));
  let s = await m.start();
  m.w.read = false; // before the first look at the transcripts, nothing is known
  m.w.rows = [];
  await s.pass();
  m.w.read = true;
  await s.pass();
  assert.deepEqual([m.words(), await m.kept(s)], [[], ['run']]);
  m.ends(1, 'ended', 2 * HOUR); // and now the server is down
  m.clock.t = T0 + 3 * HOUR;
  s = await m.start();
  await s.pass();
  s = await m.start();
  await s.pass();
  assert.deepEqual(m.words(), ["Maker's run ended after 2 h."]);
});

test('a run the transcripts have no word of is waited for, never told as ended', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'run', RUN(1));
  m.w.runs.clear();
  m.w.rows = [];
  for (let i = 0; i < 20; i++) { m.clock.t += 10 * MIN; await s.pass(); }
  assert.deepEqual([m.words(), await m.kept(s)], [[], ['run']]);
});

test("which runs can have one: an agent's own, going now; never the lead's or a helper's", async t => {
  const m = await make(t);
  const s = await m.start();
  assert.deepEqual([(await m.on(s, 'run', RUN(2))).status, (await m.on(s, 'run', RUN(3))).status, (await m.on(s, 'run', RUN(9))).status], [409, 409, 409]);
  m.w.runs.set(RUN(1), { agent: 'maker', start: T0, how: 'ended', at: T0 }); // still on the list, already over
  assert.equal((await m.on(s, 'run', RUN(1))).status, 409);
  assert.deepEqual(await m.kept(s), []);
});

// ---- how a run stands, from its transcript ----

const line = (type, at, message, over = {}) => JSON.stringify({ type, timestamp: new Date(at).toISOString(), sessionId: 's', message, ...over });
const says = (at, stop, over = {}) => line('assistant', at, { id: `m${at}`, model: 'claude-x', stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 }, content: over.content ?? [] }, { requestId: `r${at}`, ...over.line });
function parsed(lines) {
  const p = createTranscriptParser();
  for (const l of lines) p.line(l);
  return { ...p.result(), filePath: '/x/agent-a.jsonl', subagent: true, meta: { agentType: 'maker' } };
}
const stands = (lines, now, closed = null) => runState(parsed(lines), { roster: { agents }, closedSessions: closed, now });

test('a final answer or a handback ends a run, a minute after the last word; a tool call does not', () => {
  const going = says(T0, 'tool_use');
  assert.equal(stands([going], T0 + 5 * MIN).how, null);
  const hand = says(T0 + MIN, 'tool_use', { content: [{ type: 'tool_use', id: 'h', name: 'SubagentHandback' }] });
  for (const last of [says(T0 + MIN, 'end_turn'), hand]) {
    const lines = [going, last, line('user', T0 + MIN + 200, { content: [{ type: 'tool_result', tool_use_id: 'h' }] })];
    assert.equal(stands(lines, T0 + MIN + 200 + SETTLE_MS - 1).how, null);
    assert.deepEqual(stands(lines, T0 + MIN + 200 + SETTLE_MS), { agent: 'maker', start: T0, how: 'ended', at: T0 + MIN });
  }
});

test('a run the API failed ended with trouble; a stopped one ended; a silent one is quiet', () => {
  const failed = says(T0 + MIN, 'stop_sequence', { line: { isApiErrorMessage: true } });
  assert.equal(stands([says(T0, 'tool_use'), failed], T0 + 5 * MIN).how, 'trouble');
  assert.equal(stands([failed, says(T0 + 2 * MIN, 'end_turn')], T0 + 5 * MIN).how, 'ended', 'it went on after that');
  const mark = line('user', T0 + MIN, { content: [{ type: 'text', text: '[Request interrupted by user]' }] });
  assert.equal(stands([says(T0, 'tool_use'), mark], T0 + 5 * MIN).how, 'ended');
  assert.deepEqual([stands([says(T0, 'tool_use')], T0 + LIVE_WINDOW_MS).how, stands([says(T0, 'tool_use')], T0 + LIVE_WINDOW_MS + 1).how], [null, 'quiet']);
  assert.equal(stands([says(T0, 'tool_use')], T0 + 2 * MIN, new Set(['s'])).how, 'ended', 'its session closed');
});

test('a run woken after its end is going again; one that waits on its own command has not ended', () => {
  const end = says(T0, 'end_turn');
  const woken = line('user', T0 + 10 * MIN, { content: 'go on' });
  assert.equal(stands([end, woken], T0 + 13 * MIN).how, null);
  const child = line('user', T0 - 1000, { content: [] }, { toolUseResult: { backgroundTaskId: 'b1' } });
  assert.equal(stands([says(T0 - 2000, 'tool_use'), child, end], T0 + 30 * MIN).how, null);
  // The most a child counts for is over: not at that moment, but a minute later.
  assert.equal(stands([says(T0 - 2000, 'tool_use'), child, end], T0 - 1000 + 2 * HOUR + 30e3).how, null);
  assert.equal(stands([says(T0 - 2000, 'tool_use'), child, end], T0 - 1000 + 2 * HOUR + SETTLE_MS).how, 'ended');
  assert.equal(runState(undefined, { roster: { agents } }), null);
});

const child = (at, id = 'b1') => line('user', at, { content: [] }, { toolUseResult: { backgroundTaskId: id } });
const hands = at => says(at, 'tool_use', { content: [{ type: 'tool_use', id: `h${at}`, name: 'SubagentHandback' }] });
const answers = (at, error) => line('user', at, { content: [{ type: 'tool_result', tool_use_id: `h${at - 100}`, is_error: error, content: 'x' }] });
const notice = at => line('user', at, { content: '<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n</task-notification>' });

test('a refused handback leaves its commands running: the run that then waits on one has not ended', () => {
  const start = [says(T0 - 2000, 'tool_use'), child(T0 - 1000), hands(T0), answers(T0 + 100, true)];
  const waiting = [...start, says(T0 + 5000, 'end_turn')];
  assert.equal(stands(waiting, T0 + 10 * MIN).how, null);
  // The live list and Restart Jarvis's warning read `background`, as before.
  assert.deepEqual([parsed(waiting).background, parsed(waiting).behind.length], [[], 1]);
  assert.equal(stands([...waiting, notice(T0 + 10 * MIN), says(T0 + 11 * MIN, 'end_turn')], T0 + 13 * MIN).how, 'ended');
  // Handed back again and taken, or stopped: over, whatever still runs.
  assert.equal(stands([...waiting, hands(T0 + MIN), answers(T0 + MIN + 100, false)], T0 + 3 * MIN).how, 'ended');
  assert.equal(stands([...waiting, line('user', T0 + MIN, { content: '[Request interrupted by user]' })], T0 + 3 * MIN).how, 'ended');
  assert.equal(stands([says(T0 - 2000, 'tool_use'), child(T0 - 1000), hands(T0), answers(T0 + 100, false)], T0 + 2 * MIN).how, 'ended', 'taken at once');
});

test('a run woken seconds after its end and thinking for minutes has not ended; one that then says nothing has', () => {
  for (const wake of [notice(T0 + 9000), line('user', T0 + 9000, { content: 'go on' })]) {
    assert.equal(stands([says(T0, 'end_turn'), wake], T0 + 4 * MIN).how, null);
    assert.equal(stands([says(T0, 'end_turn'), wake, says(T0 + 5 * MIN, 'end_turn')], T0 + 7 * MIN).how, 'ended');
    assert.equal(stands([says(T0, 'end_turn'), wake], T0 + 9000 + LIVE_WINDOW_MS + 1).how, 'ended');
  }
});

// ---- a board item ----

test('an item that reaches Done: told once, with a tap to that item and none of its words', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'item', A);
  m.w.todos = [item(A, { lane: 'doing' }), item(B, { lane: 'done' })];
  m.clock.t += BOARD_EVERY_MS;
  await s.pass();
  assert.deepEqual(m.words(), []);
  m.w.todos = [item(A, { lane: 'done' }), item(B, { lane: 'done' })];
  m.clock.t += BOARD_EVERY_MS;
  await s.pass();
  assert.deepEqual(m.words(), [ITEM_WORDS]);
  assert.ok(m.got()[0].navigate.endsWith(`/#board/${A}`));
  assert.ok(!/MARKER/.test(JSON.stringify([m.got(), m.logs, await m.file()])));
  assert.ok(!m.logs.some(l => l.includes(A)));
});

test('finished and opened again between two looks: told once; and never again when it is finished a second time', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'item', A);
  s.boardSaved([item(A, { lane: 'done' }), item(B)]);
  s.boardSaved([item(A), item(B)]);
  await s.list();
  await s.pass();
  s.boardSaved([item(A, { lane: 'done' }), item(B)]);
  await s.list();
  for (let i = 0; i < 5; i++) { m.clock.t += BOARD_EVERY_MS; await s.pass(); }
  assert.deepEqual(m.words(), [ITEM_WORDS]);
});

test('deleted or archived: it ends without a word, frees its place, and a board put back has it again', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'item', A);
  m.w.todos = [item(B)];
  m.clock.t += BOARD_EVERY_MS;
  await s.pass();
  assert.deepEqual([m.words(), await m.kept(s)], [[], []]);
  m.w.todos = [item(A), item(B)];
  m.clock.t += BOARD_EVERY_MS;
  await s.pass();
  assert.deepEqual(await m.kept(s), ['item']);
  m.w.todos = [item(B)];
  m.clock.t += KEEP_MS;
  await s.pass();
  assert.deepEqual([m.words(), (await m.file()).bells], [[], []]);
});

test("a board that can't be read: said once, and its bells wait; the other kinds go on", async t => {
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'item', A);
  await m.on(s, 'run', RUN(1));
  m.w.boardFails = true;
  m.ends(1, 'ended', 5 * MIN);
  for (let i = 0; i < 3; i++) { m.clock.t += BOARD_EVERY_MS; await s.pass(); }
  assert.deepEqual([m.words(), await m.kept(s)], [["Maker's run ended after 5 min."], ['item']]);
  assert.equal(m.logs.filter(l => /the board could not be read/.test(l)).length, 1);
});

test('a done or missing item can have none', async t => {
  const m = await make(t);
  m.w.todos = [item(A, { lane: 'done' })];
  const s = await m.start();
  assert.deepEqual([(await m.on(s, 'item', A)).status, (await m.on(s, 'item', B)).status], [409, 409]);
});

test("the board's store tells of each save, and a hook that throws fails none", async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bell-board-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const told = [];
  const store = createTodoStore(join(dir, 'todos.json'), { onSaved: list => { told.push(list.map(x => x.lane)); throw new Error('x'); } });
  await store.save([{ id: A, lane: 'idea', text: 'x' }]);
  await store.save([{ id: A, lane: 'done', text: 'x' }]);
  assert.deepEqual(told, [['idea'], ['done']]);
  assert.equal((await store.read())[0].lane, 'done');
});

// ---- the update ----

test('a restart that lands, tapped or by the night: told by the server that came back, once', async t => {
  const m = await make(t);
  let s = await m.start();
  assert.equal((await m.on(s, 'update', UPDATE_REF)).status, 200);
  await s.pass();
  assert.deepEqual(m.words(), []);
  m.clock.t += MIN;
  m.w.update = { offered: false, going: true, end: null, fresh: true };
  s = await m.start();
  await s.pass();
  assert.deepEqual(m.words(), [], 'still being checked');
  m.w.update = { offered: false, going: false, end: { at: m.clock.t, how: 'healed' }, fresh: true };
  await s.pass();
  s = await m.start();
  await s.pass();
  assert.deepEqual(m.words(), [BACK_WORDS]);
});

test('a restart that ended with trouble says so; one by hand that brought a new commit is one too; an older end is none', async t => {
  for (const [update, body] of [[{ end: { at: T0 + 1, how: 'escalated' }, fresh: true }, [UPDATE_TROUBLE_WORDS]], [{ end: null, fresh: true }, [BACK_WORDS]], [{ end: { at: T0 - 1, how: 'healed' }, fresh: false }, []]]) {
    const m = await make(t);
    const s = await m.start();
    await m.on(s, 'update', UPDATE_REF);
    m.w.update = { offered: false, going: false, ...update };
    await s.pass();
    assert.deepEqual(m.words(), body);
  }
});

test('with no update card there is nothing to wait for', async t => {
  const m = await make(t);
  m.w.update.offered = false;
  assert.equal((await m.on(await m.start(), 'update', UPDATE_REF)).status, 409);
});

// ---- the night ----

test('what ends at night is told at 7, once, across a restart, also when the item was opened again', async t => {
  const m = await make(t, { now: NIGHT });
  let s = await m.start();
  await m.on(s, 'item', A);
  await m.on(s, 'run', RUN(1));
  m.ends(1, 'ended', 10 * HOUR);
  s.boardSaved([item(A, { lane: 'done' })]);
  await s.pass();
  s.boardSaved([item(A)]);
  assert.deepEqual([m.words(), await m.kept(s)], [[], ['item+', 'run+']]);
  s = await m.start();
  for (const at of [NIGHT + 3 * HOUR, SEVEN - 1]) { m.clock.t = at; await s.pass(); }
  assert.deepEqual(m.words(), []);
  m.clock.t = SEVEN;
  await s.pass();
  await s.pass();
  assert.deepEqual(m.words(), [ITEM_WORDS, "Maker's run ended after 10 h."]);
});

test('a morning with twenty of them: each goes, none is dropped', async t => {
  const m = await make(t, { now: NIGHT });
  m.w.todos = Array.from({ length: MAX_BELLS }, (_, i) => item(ID(i + 1)));
  const s = await m.start();
  for (const x of m.w.todos) assert.equal((await m.on(s, 'item', x.id)).status, 200);
  s.boardSaved(m.w.todos.map(x => ({ ...x, lane: 'done' })));
  m.clock.t = SEVEN;
  await s.pass();
  assert.deepEqual([m.words().length, new Set(m.got().map(n => n.tag)).size, m.words('A tablet').length], [20, 20, 20]);
});

// ---- the limits ----

test('the 21st is refused; one undone, ended or gone from the board makes room; the same one twice is one', async t => {
  const m = await make(t);
  m.w.todos = Array.from({ length: 25 }, (_, i) => item(ID(i + 1)));
  const s = await m.start();
  for (let i = 1; i <= MAX_BELLS; i++) assert.equal((await m.on(s, 'item', ID(i))).status, 200);
  assert.equal((await m.on(s, 'item', ID(1))).did, 'same');
  const no = await m.on(s, 'item', ID(21));
  assert.deepEqual([no.status, no.body.tellWhen.bells.length], [409, 20]);
  assert.match(no.body.error, /20 things/);
  assert.equal((await m.off(s, 'item', ID(1))).status, 200);
  assert.equal((await m.on(s, 'item', ID(21))).status, 200);
  m.w.todos = m.w.todos.filter(x => x.id !== ID(2));
  assert.equal((await m.on(s, 'item', ID(22))).status, 200);
  assert.equal((await m.on(s, 'item', ID(23))).status, 409);
});

test('an end seen in the night stands: a run woken after it is told with the first length', async t => {
  const m = await make(t, { now: NIGHT });
  const s = await m.start();
  await m.on(s, 'run', RUN(1));
  m.ends(1, 'ended', 11 * HOUR);
  await s.pass();
  m.ends(1, 'trouble', 14 * HOUR);
  await s.pass();
  m.clock.t = SEVEN;
  await s.pass();
  assert.deepEqual(m.words(), ["Maker's run ended after 11 h."]);
});

test('an item back on the board can be tapped at once; one undone on its way is not tried again where it was missed', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'item', A);
  m.w.todos = [item(B)];
  m.clock.t += BOARD_EVERY_MS;
  await s.pass();
  m.w.todos = [item(A), item(B)];
  assert.deepEqual((await m.on(s, 'item', A)).body.tellWhen.bells.map(b => b.ref), [A]);
  s.boardSaved([item(A, { lane: 'done' }), item(B)]);
  let n = 0;
  m.state.answer = () => (n++ === 0 ? 201 : 503);
  m.w.onPush = async () => { m.w.onPush = null; await m.off(s, 'item', A); };
  await s.pass();
  m.state.answer = () => 201;
  const sent = m.p.sent.length;
  for (let i = 0; i < 5; i++) { m.clock.t += HOUR; await s.pass(); }
  assert.equal(m.p.sent.length, sent);
});

test("a card list that can't be read counts as a card: a silent run waits", async t => {
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'run', RUN(1));
  Object.defineProperty(m.w, 'cards', { get() { throw new Error('private words'); } });
  m.ends(1, 'quiet', 30 * MIN);
  await s.pass();
  assert.deepEqual([m.words(), await m.kept(s)], [[], ['run']]);
});

test('after 7 days it goes without a word', async t => {
  assert.equal(KEEP_MS, 7 * DAY);
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'run', RUN(1));
  m.clock.t = T0 + KEEP_MS - 1;
  await s.pass();
  assert.deepEqual(await m.kept(s), ['run']);
  m.clock.t = T0 + KEEP_MS;
  await s.pass();
  assert.deepEqual([m.words(), await m.kept(s)], [[], []]);
});

test('undone: nothing is told, also with its push on the way, and also at night after the end', async t => {
  const m = await make(t, { now: NIGHT });
  const s = await m.start();
  await m.on(s, 'item', A);
  s.boardSaved([item(A, { lane: 'done' })]);
  assert.equal((await m.off(s, 'item', A)).status, 200);
  assert.equal((await m.off(s, 'item', A)).did, 'same');
  m.clock.t = SEVEN;
  await s.pass();
  assert.deepEqual(m.words(), []);
  await m.on(s, 'item', B);
  s.boardSaved([item(B, { lane: 'done' })]);
  m.state.answer = () => 503;
  m.w.onPush = async () => { m.w.onPush = null; await m.off(s, 'item', B); };
  await s.pass();
  m.state.answer = () => 201;
  for (let i = 0; i < 5; i++) { m.clock.t += HOUR; await s.pass(); }
  assert.equal(m.p.sent.length, 2, 'the one try that was on its way, to two devices');
});

test('odd requests are refused, and a tap that can\'t be saved changes nothing', async t => {
  const m = await make(t);
  const s = await m.start();
  for (const body of [null, [], {}, { kind: 'run', ref: RUN(1) }, { kind: 'x', ref: A, on: true }, { kind: 'item', ref: '7', on: true }, { kind: 'run', ref: A, on: true }, { kind: 'update', ref: 'other', on: true }, { kind: 'item', ref: A, on: 1 }, { kind: 'item', ref: A, on: true, text: 'x' }]) {
    assert.equal((await s.set(body)).status, 400, JSON.stringify(body));
  }
  m.w.diskFails = true;
  await assert.rejects(m.on(s, 'item', A));
  m.w.diskFails = false;
  assert.deepEqual(await m.kept(s), []);
  await m.on(s, 'item', A);
  m.w.diskFails = true;
  await assert.rejects(m.off(s, 'item', A));
  assert.deepEqual(await m.kept(s), ['item']);
});

// ---- the devices ----

test('a device that missed it is tried alone, and the other is not rung again', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'run', RUN(1));
  m.ends(1, 'ended', MIN);
  m.state.answer = url => (url === m.dev['A phone'].url ? 500 : 201);
  await s.pass();
  assert.deepEqual([m.p.sent.length, await m.kept(s)], [2, []]);
  m.clock.t += AGAIN_MS[0] - 1; await s.pass();
  assert.equal(m.p.sent.length, 2);
  m.state.answer = () => 201;
  m.clock.t += 1; await s.pass();
  assert.deepEqual(m.p.sent.map(x => x.url === m.dev['A phone'].url), [true, false, true]);
  for (let i = 0; i < 20; i++) { m.clock.t += 10 * MIN; await s.pass(); }
  assert.equal(m.p.sent.length, 3);
});

test('no device took it: tried again on a schedule that ends, across restarts, and said once', async t => {
  const m = await make(t, { devices: ['A phone'], answer: () => 503, now: SEVEN });
  let s = await m.start();
  await m.on(s, 'run', RUN(1));
  m.ends(1, 'ended', MIN);
  await s.pass();
  for (const [i, wait] of AGAIN_MS.entries()) {
    m.clock.t += wait - 1; await s.pass();
    assert.equal(m.p.sent.length, i + 1, `try ${i + 2} waits its time`);
    m.clock.t += 1; await s.pass();
    assert.equal(m.p.sent.length, i + 2);
  }
  s = await m.start();
  for (let i = 0; i < 5; i++) { m.clock.t += HOUR; await s.pass(); }
  assert.deepEqual([m.p.sent.length, (await m.file()).bells, m.logs.filter(l => /nobody was told/.test(l)).length], [TRIES_MAX, [], 1]);
});

test('no device gets notifications: a tap is refused with the reason, not promised', async t => {
  const m = await make(t, { devices: [] });
  const r = await m.on(await m.start(), 'item', A);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /None of your devices/);
});

test('a server killed while the push is on its way: again at the start, under the same tag, never lost', async t => {
  const m = await make(t, { devices: ['A phone'] });
  const s = await m.start();
  await m.on(s, 'run', RUN(1));
  m.ends(1, 'ended', MIN);
  // The old process: its push landed, and it never got to write that down.
  const seen = await new Promise((resolve, reject) => { m.w.onPush = async () => { m.w.onPush = null; const f = await m.file(); m.w.diskFails = true; resolve(f); }; m.pass = s.pass(); m.pass.catch(reject); });
  await m.pass;
  assert.deepEqual([seen.bells[0].tries, seen.bells[0].end.how], [1, 'ended'], 'the try is on disk before the push goes');
  m.w.diskFails = false;
  const next = await m.start();
  await next.pass();
  await next.pass();
  const tags = m.got().map(n => n.tag);
  assert.deepEqual(tags, [tags[0], tags[0]]);
  assert.deepEqual((await m.file()).bells, []);
});

// ---- the words, the push and the file ----

test('the words: fixed shapes, a name and a length at most; anything else goes as the plain line', () => {
  assert.deepEqual([30e3, MIN, 59 * MIN + 59e3, HOUR, 26 * HOUR + 5 * MIN, NaN].map(lengthOf), ['under a minute', '1 min', '59 min', '1 h', '26 h 5 min', 'under a minute']);
  for (const how of ['ended', 'trouble', 'quiet']) for (const ms of [0, MIN, 90 * MIN, 500 * HOUR]) for (const name of ['Maker', "O'Neil Two", null]) {
    const body = bellWords({ kind: 'run', end: { how, ms }, name });
    assert.ok(isBellPush(body), body);
    assert.ok(!/succe|done|finish/i.test(body), body);
  }
  for (const odd of ['', 'x', `Maker's run ended after ${SECRET}.`, `${SECRET}\nMaker's run ended after 1 min.`, "Maker's run ended after 1 min. Tap here", null, {}]) {
    const n = payloadFor('bell', 'https://mini.example.ts.net', { body: odd, tag: 'jos-chat', item: '../x' }).notification;
    assert.deepEqual(n, { title: 'JarvisOS', body: FALLBACK_WORDS, navigate: 'https://mini.example.ts.net/#overview' });
  }
});

test('its own kind: normal urgency, no Topic, kept as long as an alert, no badge, and no part of the re-sends', async t => {
  assert.equal(ttlFor('bell'), ALERT_TTL_S);
  assert.ok(!Object.hasOwn(TOPICS, 'bell') && !REPUSH_KINDS.includes('bell'));
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'item', A);
  s.boardSaved([item(A, { lane: 'done' })]);
  await s.list();
  await s.pass();
  const { headers } = m.p.sent[0].init;
  assert.deepEqual([headers.Urgency, headers.Topic, headers.TTL, m.got()[0].app_badge], ['normal', undefined, String(ALERT_TTL_S), undefined]);
});

test('the file: 0600, a kind, an id and times, no temp files', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.on(s, 'run', RUN(1));
  assert.equal((await stat(m.path)).mode & 0o777, 0o600);
  const { v, bells: [b] } = await m.file();
  assert.deepEqual([v, b], [1, { id: b.id, kind: 'run', ref: RUN(1), agent: 'maker', at: T0, end: null, tries: 0 }]);
  assert.deepEqual(await readdir(join(m.path, '..')), ['tell-when.json']);
});

test('a damaged file stops nothing: what can be read is kept, and the old one is set aside', async t => {
  const good = { id: RUN(5), kind: 'item', ref: A, at: T0, end: null, tries: 0 };
  const files = [['cut short', '{"v":1,"bells":[{', 0], ['another version', JSON.stringify({ v: 2, bells: [good] }), 0], ['too long', ' '.repeat(70_000), 0],
    ...[{ kind: 'x' }, { ref: 'x' }, { id: 'x' }, { at: 'soon' }, { tries: -1 }, { end: 5 }, { end: { how: 'back', at: 1 } }, { kind: 'run', ref: RUN(1) }].map(bad => [JSON.stringify(bad), JSON.stringify({ v: 1, bells: [good, { ...good, ref: B, ...bad }] }), 1])];
  for (const [what, text, left] of files) {
    const m = await make(t, { devices: [] });
    await mkdir(join(m.path, '..'), { recursive: true });
    await writeFile(m.path, text);
    const s = await m.start();
    assert.equal((await s.list()).bells.length, left, what);
    assert.equal(await readFile(`${m.path}.damaged`, 'utf8'), text);
    assert.equal(m.logs.filter(l => /could not be read/.test(l)).length, 1);
    await m.start();
    assert.equal(m.logs.length, 1, 'and it is said once');
  }
});

// ---- the route ----

test("the route: a paired device with the owner's login, from the page itself, a small body, and no Shortcut key", async t => {
  const m = await make(t, { now: Date.now() });
  const s = await m.start();
  const logs = [];
  const routes = createTellWhenRoutes({ tellWhen: s, devices: m.p.env.devices, login: 'owner@example.test', log: l => logs.push(l) });
  const call = async ({ method = 'GET', headers = {}, body = null } = {}) => {
    const { Readable } = await import('node:stream');
    const req = Object.assign(Readable.from(body === null ? [] : [Buffer.from(JSON.stringify(body))]), {
      method, url: TELL_WHEN_PATH, socket: { encrypted: false },
      headers: { host: 'mini.example.ts.net', cookie: m.dev['A phone'].cookie, 'tailscale-user-login': 'owner@example.test', ...(method === 'POST' ? { 'content-type': 'application/json', origin: 'http://mini.example.ts.net' } : {}), ...headers }
    });
    let status = null, text = '';
    const res = { headersSent: false, writeHead: (c, h) => { status = c; res.headers = h; return res; }, setHeader() {}, end: b => { text = String(b ?? ''); } };
    await routes.handler(req, res);
    return { status, headers: res.headers, body: JSON.parse(text) };
  };
  const set = { kind: 'item', ref: A, on: true };
  assert.deepEqual([(await call({ headers: { cookie: '' } })).status, (await call({ headers: { 'tailscale-user-login': 'x@example.test' } })).status], [401, 403]);
  for (const headers of [{ cookie: '' }, { 'tailscale-user-login': undefined }, { origin: 'https://evil.example' }, { 'content-type': 'text/plain' }, { authorization: 'Bearer x' }]) {
    const r = await call({ method: 'POST', headers, body: set });
    assert.ok(r.status >= 400 && r.status < 500, `${JSON.stringify(headers)} ${r.status}`);
  }
  assert.equal((await call({ method: 'POST', body: { ...set, pad: 'x'.repeat(600) } })).status, 413);
  assert.equal((await call({ method: 'DELETE' })).status, 405);
  assert.deepEqual((await call()).body, { tellWhen: { max: 20, to: 2, bells: [] } });
  const r = await call({ method: 'POST', body: set });
  assert.deepEqual([r.status, r.body.tellWhen.bells, r.headers['Cache-Control']], [200, [{ kind: 'item', ref: A, ended: false }], 'no-store']);
  m.w.diskFails = true;
  const failed = await call({ method: 'POST', body: { ...set, on: false } });
  assert.deepEqual([failed.status, /private/.test(JSON.stringify([failed, logs]))], [500, false]);
  assert.ok(logs.includes('tell-when: a bell set on a board item by A phone'));
  assert.ok(!logs.some(l => l.includes(A)));
  assert.deepEqual([routes.owns(TELL_WHEN_PATH), routes.owns(`${TELL_WHEN_PATH}/x`)], [true, false]);
});

test('server.mjs: read before it listens, told once the push is set up, never in the dashboard; it writes no board and says nothing to the lead', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const at = s => { const i = src.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('await bellsFile.sweep();') < at('await tellWhen.load();') && at('await tellWhen.load();') < at('server.listen(PORT'));
  assert.ok(at('bellPush = (body, opts) => push.bell(body, opts);') < at('  bellsPass();'));
  assert.match(src, /setInterval\(bellsPass, BELLS_PASS_MS\)\.unref\(\);/);
  assert.match(src, /quiet: at => isQuiet\(at\)\n\}\);\nawait tellWhen\.load\(\);/);
  assert.match(src, /createTodoStore\(TODOS_PATH, \{ onSaved: list => tellWhen\?\.boardSaved\(list\) \}\)/);
  assert.match(src, /const tellWhenRoutes = createTellWhenRoutes\(\{ tellWhen, devices: chatDevicesForFeed, login: chatSettings\.on \? chatSettings\.login : null \}\);/);
  assert.ok(at("if (tellWhenRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return tellWhenRoutes.handler(req, res);") < at("if (req.url.startsWith('/api/')) return api(req, res);"));
  // Nothing else in the server reads a bell: declared, told of a save, made, loaded, routed, looked at,
  // and asked by "Jarvis owes you" how a run or an update stands (lib/owes.mjs).
  assert.equal(src.replace(/^\s*\/\/.*$/gm, '').match(/tellWhen\b/g).length, 7);
  assert.match(src, /createOwes\(\{[^\n]* ends: tellWhen,/);
  const open = (await readFile(new URL('../routes.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/tell-when|tellWhen/.test(open) && !/tellWhen/.test(JSON.stringify(pageConfig({ tellWhen: 1 }, null))));
  const lib = (await readFile(new URL('../lib/tell-when.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/chatStore|append|events|\.save\(|todos\.write|title|\.text\b/i.test(lib));
});

guardLivePort(test, assert);
