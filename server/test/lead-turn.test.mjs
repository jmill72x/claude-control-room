// "Jarvis is working" (lib/lead-turn.mjs): which hook events open and end a turn of the lead's own,
// whose never count, and what the chat's status and an open page get of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { noteTurn, noteActive, turnView, createLeadTurn, TURN_QUIET_MS, TURN_KEEP_MS, TURN_MAX_SESSIONS, TURN_AHEAD_MS } from '../lib/lead-turn.mjs';
import { checkNeedsYou, createNeedsYouStore } from '../lib/needs-you.mjs';
import { createTranscriptParser } from '../lib/parse-transcript.mjs';
import { threadTimes } from '../lib/approval-wait.mjs';
import { createIngestHandler } from '../routes.mjs';
import { createCache } from '../cache.mjs';
import { createChatRoutes } from '../lib/chat-routes.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createDeviceStore, COOKIE_NAME, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';

const T0 = new Date(2026, 11, 28, 9, 0).getTime();
const MIN = 60e3;
const NONE = { running: false, since: null, lastStepAt: null, steps: 0 };
// The hook's own JSON through the real check, so a turn is only ever made of what that keeps.
const hook = (event, at, extra = {}) => {
  const r = checkNeedsYou({ hook_event_name: event, session_id: 'lead-1', at, ...extra });
  assert.equal(r.ok, true, r.error);
  return r.value;
};
const step = (at, extra = {}) => hook('PostToolUse', at, { agent_id: null, tool_name: 'Bash', tool_input: { command: 'secret words' }, duration_ms: 500, ...extra });
function make({ lead = ['lead-1'] } = {}) {
  const c = { t: T0, leads: new Set(lead), told: 0 };
  c.turn = createLeadTurn({ isLead: id => c.leads.has(id), now: () => c.t });
  c.turn.subscribe(() => { c.told++; });
  // Each event comes in as it happens, unless `now` says later.
  c.send = (value, now = value.at) => { c.t = now; c.turn.note(value); return c.turn.view(); };
  return c;
}

test('a prompt opens a turn, its steps are counted, and Stop ends it', () => {
  const c = make();
  assert.deepEqual(c.turn.view(), NONE);
  assert.deepEqual(c.send(hook('UserPromptSubmit', T0)), { running: true, since: T0, lastStepAt: null, steps: 0 });
  assert.deepEqual(c.send(step(T0 + MIN)), { running: true, since: T0, lastStepAt: T0 + MIN, steps: 1 });
  assert.deepEqual(c.send(hook('PostToolUseFailure', T0 + 2 * MIN, { agent_id: null, tool_name: 'Read' })), { running: true, since: T0, lastStepAt: T0 + 2 * MIN, steps: 2 });
  assert.deepEqual(c.send(hook('Stop', T0 + 3 * MIN)), NONE);
  assert.deepEqual(c.send(hook('UserPromptSubmit', T0 + 4 * MIN)), { running: true, since: T0 + 4 * MIN, lastStepAt: null, steps: 0 }, 'the next turn counts from nothing');
  assert.equal(c.told, 3, 'opened, ended, opened: never a step');
});

test('the session\'s end, and the notice of a session at rest, end it too; a permission prompt does not', () => {
  for (const [event, extra, over] of [
    ['SessionEnd', {}, true], ['Notification', { notification_type: 'idle_prompt' }, true],
    ['Notification', { notification_type: 'permission_prompt' }, false], ['Notification', { notification_type: 'auth_success' }, false],
    ['PermissionRequest', { tool_name: 'Bash' }, false], ['SubagentStop', {}, false]
  ]) {
    const c = make();
    c.send(hook('UserPromptSubmit', T0));
    const v = c.send(hook(event, T0 + MIN, extra));
    assert.equal(v.running, !over, `${event} ${extra.notification_type ?? ''}`);
  }
});

test('a prompt in the middle of a turn leaves its start alone', () => {
  const c = make();
  c.send(hook('UserPromptSubmit', T0));
  c.send(step(T0 + MIN));
  assert.deepEqual(c.send(hook('UserPromptSubmit', T0 + 5 * MIN)), { running: true, since: T0, lastStepAt: T0 + MIN, steps: 1 });
});

test('a helper\'s event and another session\'s never count', () => {
  const c = make();
  assert.deepEqual(c.send(step(T0, { agent_id: 'a1' })), NONE);
  assert.deepEqual(c.send(hook('UserPromptSubmit', T0, { session_id: 'other' })), NONE);
  assert.deepEqual(c.send(step(T0 + 1, { session_id: 'other' })), NONE);
  assert.equal(c.told, 0);
  c.send(hook('UserPromptSubmit', T0 + MIN));
  const before = c.send(step(T0 + 2 * MIN));
  for (const v of [step(T0 + 3 * MIN, { agent_id: 'a1' }), hook('Stop', T0 + 3 * MIN, { agent_id: 'a1' }), hook('SubagentStop', T0 + 3 * MIN, { agent_id: 'a1' }), hook('Stop', T0 + 3 * MIN, { session_id: 'other' }), step(T0 + 3 * MIN, { session_id: 'other' })]) {
    assert.deepEqual(c.send(v), before);
  }
  assert.deepEqual(c.send(hook('SessionEnd', T0 + 4 * MIN, { session_id: 'other' })), before);
  // A helper at work keeps no turn of the lead's alive.
  assert.deepEqual(c.send(step(T0 + 2 * MIN + TURN_QUIET_MS, { agent_id: 'a1' })), NONE);
});

test('the lead\'s session is asked by name as the answer is read, so one named later counts from then', () => {
  const c = make({ lead: [] });
  c.send(hook('UserPromptSubmit', T0));
  assert.deepEqual(c.turn.view(), NONE);
  c.leads.add('lead-1');
  assert.equal(c.turn.view().since, T0);
  const broken = createLeadTurn({ isLead: () => { throw new Error('x'); }, now: () => T0 });
  broken.note(hook('UserPromptSubmit', T0));
  assert.deepEqual(broken.view(), NONE);
  // Two sessions of his: the one that moved last.
  c.leads.add('lead-2');
  c.send(hook('UserPromptSubmit', T0 + MIN, { session_id: 'lead-2' }));
  assert.equal(c.turn.view().since, T0 + MIN);
  c.send(step(T0 + 2 * MIN));
  assert.equal(c.turn.view().since, T0);
});

test('ten minutes with no step is not known, never working; after such a silence the turn goes on with its start not known', () => {
  const c = make();
  c.send(hook('UserPromptSubmit', T0));
  c.t = T0 + TURN_QUIET_MS - 1;
  assert.equal(c.turn.view().running, true);
  c.t = T0 + TURN_QUIET_MS;
  assert.deepEqual(c.turn.view(), NONE);
  assert.deepEqual(c.send(step(T0 + 25 * MIN)), { running: true, since: null, lastStepAt: T0 + 25 * MIN, steps: 1 });
  // A prompt after such a silence is a new turn: the old one may have been broken off, which posts no Stop.
  assert.equal(c.send(hook('UserPromptSubmit', T0 + 36 * MIN)).since, T0 + 36 * MIN);
});

test('a step with no prompt: its start is known only after an end this server saw', () => {
  const c = make();
  assert.deepEqual(c.send(step(T0)), { running: true, since: null, lastStepAt: T0, steps: 1 }, 'the server started in the middle of a turn');
  c.send(hook('Stop', T0 + MIN));
  assert.equal(c.send(step(T0 + 5 * MIN, { duration_ms: 2 * MIN })).since, T0 + 3 * MIN, 'from when the step began');
  c.send(hook('Stop', T0 + 6 * MIN));
  assert.equal(c.send(step(T0 + 7 * MIN, { duration_ms: 30 * MIN })).since, T0 + 6 * MIN, 'never before the end of the one before');
});

test('posts out of order are read by their own times', () => {
  const c = make();
  c.send(hook('UserPromptSubmit', T0));
  c.send(hook('Stop', T0 + 2 * MIN));
  assert.deepEqual(c.send(step(T0 + 2 * MIN - 50), T0 + 2 * MIN + 50), NONE, 'a step of the turn that ended');
  assert.deepEqual(c.send(hook('UserPromptSubmit', T0 + MIN), T0 + 2 * MIN + 60), NONE);
  // A step before its prompt.
  c.send(step(T0 + 4 * MIN));
  assert.equal(c.send(hook('UserPromptSubmit', T0 + 3 * MIN), T0 + 4 * MIN + 10).since, T0 + 3 * MIN);
  // The next turn's prompt before the end of this one.
  c.send(hook('UserPromptSubmit', T0 + 6 * MIN));
  assert.equal(c.send(hook('Stop', T0 + 5 * MIN), T0 + 6 * MIN + 10).since, T0 + 6 * MIN);
  // An end from before the turn that runs.
  assert.equal(c.send(hook('Stop', T0 + 4.5 * MIN), T0 + 6 * MIN + 20).since, T0 + 6 * MIN);
});

test('a prompt or an end with a very old time moves no start', () => {
  for (const event of ['UserPromptSubmit', 'Stop']) for (const at of [0, T0 - TURN_QUIET_MS - 1]) {
    const c = make();
    c.send(hook('UserPromptSubmit', T0));
    assert.equal(c.send(hook(event, at), T0 + MIN).since, T0, `${event} ${at}`);
    const d = make(); // a turn whose start nobody saw
    d.send(step(T0));
    assert.deepEqual([d.send(hook(event, at), T0 + MIN).running, d.turn.view().since], [true, null], `${event} ${at}, no known start`);
  }
  const e = make(); // a second prompt in the turn is not its start either
  e.send(hook('UserPromptSubmit', T0)); e.send(hook('UserPromptSubmit', T0 + 5 * MIN));
  assert.equal(e.send(hook('Stop', 0), T0 + 6 * MIN).since, T0);
  const c = make();
  c.send(hook('Stop', T0 - 60 * MIN)); c.send(step(T0));
  assert.equal(c.send(hook('UserPromptSubmit', T0 - TURN_QUIET_MS - 500), T0 + 1).since, T0 - TURN_QUIET_MS - 500, 'ten minutes before the start is near enough');
});

test('a session that was killed in the middle of a turn is not heard over a newer one at rest', () => {
  const c = make({ lead: ['lead-1', 'lead-2'] });
  c.send(hook('UserPromptSubmit', T0));
  assert.deepEqual(c.send(hook('Stop', T0 + MIN, { session_id: 'lead-2' })), NONE);
  assert.equal(c.told, 2, 'an open page hears that too');
  c.t = T0 + 2 * MIN;
  assert.deepEqual(c.turn.view(), NONE);
  assert.equal(c.send(hook('UserPromptSubmit', T0 + 3 * MIN, { session_id: 'lead-2' })).since, T0 + 3 * MIN);
  // One from before a clock was set back hides nobody.
  c.send(hook('Stop', T0 + 90 * MIN));
  assert.equal(c.send(hook('UserPromptSubmit', T0 + 4 * MIN, { session_id: 'lead-2' })).running, true);
});

// ---- the hooks as they are in place today ----
// Their jq filter is {hook_event_name,session_id,notification_type,at:(now*1000|floor)}, on Notification, PostToolUse,
// UserPromptSubmit, Stop and SessionEnd: a step says neither its tool nor whose it is, a helper's included.
const today = (event, at, type = null) => {
  const r = checkNeedsYou(JSON.parse(`{"hook_event_name":"${event}","session_id":"lead-1","notification_type":${JSON.stringify(type)},"at":${at}}`));
  assert.equal(r.ok, true, r.error);
  return r.value;
};

test('today\'s hooks: at rest with helpers at work, their steps open nothing', () => {
  const c = make();
  c.send(today('UserPromptSubmit', T0));
  c.send(today('Stop', T0 + MIN));
  for (let m = 2; m < 40; m++) assert.deepEqual(c.send(today('PostToolUse', T0 + m * MIN)), NONE);
  assert.equal(c.told, 2);
  const fresh = make(); // a server that started since
  assert.deepEqual(fresh.send(today('PostToolUse', T0)), NONE);
});

test('today\'s hooks: hung in the middle of a turn with helpers at work, it is not working after ten minutes', () => {
  const c = make();
  c.send(today('UserPromptSubmit', T0));
  c.t = T0 + MIN; c.turn.active('lead-1', T0 + 50e3); // his last request
  for (let s = 65; s < 40 * 60; s += 20) {
    const at = T0 + s * 1000, v = c.send(today('PostToolUse', at));
    c.turn.active('lead-1', T0 + 50e3); // each pass reads the same time again
    assert.equal(v.running, at < T0 + 50e3 + TURN_QUIET_MS, `${s} s`);
  }
});

test('today\'s hooks: a real long turn says so to its end, by the requests in his own transcript', () => {
  const c = make();
  c.send(today('UserPromptSubmit', T0));
  for (let m = 1; m <= 45; m++) {
    c.send(today('PostToolUse', T0 + m * MIN));
    if (m % 4 === 0) c.turn.active('lead-1', T0 + m * MIN - 20e3);
    assert.deepEqual([c.turn.view().running, c.turn.view().since, c.turn.view().steps], [true, T0, 0], `${m} min`);
  }
  assert.equal(c.told, 1, 'a sign of life tells no page');
  assert.deepEqual(c.send(today('Stop', T0 + 46 * MIN)), NONE);
  c.turn.active('lead-1', T0 + 47 * MIN); c.t = T0 + 47 * MIN;
  assert.deepEqual(c.turn.view(), NONE, 'it opens none');
  // After one step of more than ten minutes the turn goes on, with no minutes.
  c.send(today('UserPromptSubmit', T0 + 60 * MIN));
  c.t = T0 + 75 * MIN;
  assert.deepEqual(c.turn.view(), NONE);
  c.turn.active('lead-1', T0 + 74 * MIN);
  assert.deepEqual(c.turn.view(), { running: true, since: null, lastStepAt: T0 + 74 * MIN, steps: 0 });
});

test('a sign of life is a time of this turn, and nothing odd', () => {
  const open = noteTurn(null, today('UserPromptSubmit', T0), T0);
  for (const at of [undefined, null, NaN, -Infinity, 'x', T0, T0 - 1, T0 + MIN + TURN_AHEAD_MS + 1]) assert.equal(noteActive(open, at, T0 + MIN), open, String(at));
  assert.equal(noteActive(open, T0 + MIN + 1000, T0 + MIN).lastAt, T0 + MIN, 'a little ahead counts as now');
  assert.equal(noteActive(null, T0, T0), null);
  const over = noteTurn(open, today('Stop', T0 + MIN), T0 + MIN);
  assert.equal(noteActive(over, T0 + 2 * MIN, T0 + 2 * MIN), over, 'a turn that ended');
  const off = createLeadTurn({ isLead: () => true, now: () => T0, on: false });
  off.active('lead-1', T0);
  assert.equal(off.view(), null);
});

test('the time in his own transcript: a helper\'s requests, a finished background run\'s hand-back and Claude Code\'s own error line do not move it', () => {
  const at = m => new Date(T0 + m * MIN).toISOString();
  const usage = { input_tokens: 5, output_tokens: 5 };
  const asked = (m, id, extra = {}) => ({ type: 'assistant', sessionId: 'lead-1', timestamp: at(m), requestId: id, message: { id, role: 'assistant', model: 'invented', content: [], usage }, ...extra });
  const read = (path, subagent, lines) => { const p = createTranscriptParser('cli'); for (const l of lines) p.line(JSON.stringify(l)); return { ...p.result(), filePath: path, subagent }; };
  const own = [asked(1, 'r1')], helper = [asked(1, 'h1')];
  const main = () => threadTimes([read('/x/lead-1.jsonl', false, own), read('/x/lead-1/subagents/agent-a1.jsonl', true, helper)], T0 + 60 * MIN).get('lead-1').main;
  assert.equal(main(), T0 + MIN);
  helper.push(asked(20, 'h2'));
  own.push({ type: 'user', sessionId: 'lead-1', timestamp: at(21), message: { role: 'user', content: '<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n</task-notification>' } });
  own.push({ type: 'attachment', sessionId: 'lead-1', timestamp: at(22), attachment: { type: 'queued_command', prompt: '<task-notification><task-id>a1</task-id></task-notification>' } });
  own.push({ type: 'user', sessionId: 'lead-1', timestamp: at(23), toolUseResult: { usage, totalTokens: 10 }, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'x' }] } });
  own.push(asked(24, 'e1', { isApiErrorMessage: true, message: { id: 'e1', role: 'assistant', model: '<synthetic>', content: [], usage: { input_tokens: 0, output_tokens: 0 } } }));
  assert.equal(main(), T0 + MIN);
  own.push(asked(25, 'r2'));
  assert.equal(main(), T0 + 25 * MIN);
});

test('a clock set back: what was read before it is not known, and the next event starts over', () => {
  const c = make();
  c.send(hook('UserPromptSubmit', T0));
  c.t = T0 - TURN_AHEAD_MS;
  assert.equal(c.turn.view().running, true);
  c.t = T0 - 60 * MIN;
  assert.deepEqual(c.turn.view(), NONE);
  assert.deepEqual(c.send(step(T0 - 59 * MIN)), { running: true, since: null, lastStepAt: T0 - 59 * MIN, steps: 1 });
  // A time ahead of this clock counts as now.
  assert.equal(c.send(hook('UserPromptSubmit', T0 + 90 * MIN, { session_id: 'lead-1' }), T0).since, T0);
});

test('it keeps an hour of at most fifty sessions, and nothing but times and a count', () => {
  const c = make();
  c.send(step(T0));
  assert.deepEqual(Object.keys(noteTurn(null, step(T0), T0)).sort(), ['endedAt', 'lastAt', 'lastStepAt', 'open', 'promptAt', 'since', 'steps']);
  assert.ok(!JSON.stringify(noteTurn(null, step(T0), T0)).includes('Bash'));
  for (let i = 0; i < TURN_MAX_SESSIONS; i++) c.send(hook('UserPromptSubmit', T0 + 1, { session_id: `s${i}` }));
  assert.deepEqual(c.turn.view(), NONE, 'the oldest went');
  const d = make();
  d.send(hook('Stop', T0));
  d.send(hook('UserPromptSubmit', T0 + TURN_KEEP_MS, { session_id: 'other' }));
  assert.equal(d.send(step(T0 + TURN_KEEP_MS + 1, { duration_ms: 1 })).since, null, 'its end is forgotten, so the start is not known');
  assert.deepEqual(turnView(null, T0), NONE);
});

test('off: nothing is kept and the status has no turn', () => {
  const off = createLeadTurn({ isLead: () => true, now: () => T0, on: false });
  off.note(hook('UserPromptSubmit', T0));
  assert.equal(off.view(), null);
});

const LOGIN = 'owner@example.test';
test('through the real routes: a posted prompt and step reach the status and an open page, and Stop turns it back', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lt-'));
  const store = createChatStore({ dir: join(dir, 'chat') }); await store.load();
  const devices = createDeviceStore({ path: join(dir, 'devices.json') }); await devices.load();
  const paired = await devices.start('ipad');
  await devices.approve(paired.code);
  const cookie = `${COOKIE_NAME}=${(await devices.status(`${PAIR_COOKIE_NAME}=${paired.pairToken}`)).token}`;
  const turn = createLeadTurn({ isLead: id => id === 'lead-1' });
  const socket = { status: () => ({ channelConnected: true, lastHeartbeatAt: Date.now(), helloAt: 1 }) };
  const chat = createChatRoutes({ store, devices, socket, config: { chat: { login: LOGIN } }, log: () => {}, turn });
  const ingest = createIngestHandler({ cache: createCache(), needsYou: createNeedsYouStore(), log: () => {}, onMoved: v => { turn.note(v); return 0; } });
  const server = createServer((req, res) => (chat.owns(new URL(req.url, 'http://x').pathname) ? chat.handler(req, res) : ingest(req, res)));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const stop = new AbortController();
  t.after(async () => { stop.abort(); server.closeAllConnections(); await new Promise(r => server.close(r)); await rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { cookie, 'Tailscale-User-Login': LOGIN };
  const status = async () => (await fetch(`${base}/api/chat/status`, { headers })).json();
  const post = async body => assert.equal((await fetch(`${base}/api/ingest/needs-you`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: 'lead-1', ...body }) })).status, 200);
  assert.deepEqual((await status()).turn, NONE);
  const res = await fetch(`${base}/api/chat/stream`, { headers, signal: stop.signal });
  assert.equal(res.status, 200);
  let text = '';
  (async () => { for await (const b of res.body) text += Buffer.from(b).toString(); })().catch(() => {});
  const seen = () => [...text.matchAll(/event: status\ndata: (.*)\n/g)].map(m => JSON.parse(m[1]).turn.running);
  const until = async want => { for (let i = 0; i < 200 && JSON.stringify(seen()) !== JSON.stringify(want); i++) await new Promise(r => setTimeout(r, 10)); assert.deepEqual(seen(), want); };
  await until([false]);
  const at = Date.now();
  await post({ hook_event_name: 'UserPromptSubmit', at });
  await until([false, true]);
  await post({ hook_event_name: 'PostToolUse', agent_id: null, tool_name: 'Bash', tool_input: { command: 'secret words' }, at: at + 1 });
  await post({ hook_event_name: 'PostToolUse', tool_name: 'Bash', agent_id: 'a1', at: at + 2 });
  const s = await status();
  assert.deepEqual([s.state, s.turn.running, s.turn.since, s.turn.steps], ['online', true, at, 1]);
  assert.deepEqual(Object.keys(s.turn), ['running', 'since', 'lastStepAt', 'steps']);
  assert.ok(!JSON.stringify(s).includes('secret'));
  await post({ hook_event_name: 'Stop', at: Date.now() + 1 });
  await until([false, true, false]);
  assert.deepEqual((await status()).turn, NONE);
});

test('server.mjs: the turn counts only the lead\'s session by name, hears every event of the ingest socket, and goes to the chat', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.ok(src.includes('const leadTurn = createLeadTurn({ isLead: id => LEAD_NAME !== null && (sessionAgents.get(id) ?? null) === LEAD_NAME });'));
  assert.match(src, /const onMoved = value => \{\n  try \{ leadTurn\.note\(value\); \} catch /, 'a failure of it never keeps a card open');
  assert.match(src, /for \(const sid of leadSessions\) try \{ leadTurn\.active\(sid, threadsNow\.get\(sid\)\?\.main\); \} catch /);
  assert.match(src, /chat = createChatRoutes\(\{ store: chatStore, [^\n]*\bturn: leadTurn, /);
});
