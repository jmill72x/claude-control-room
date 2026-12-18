// A run that waits on its own background command is live (board 6282899a). On 2026-12-01
// Vision's fence run started its test suite at 10:54 ET; Claude Code moved the call to the
// background after a subagent's 180 s, and at 10:57 the run ended its turn to wait for it.
// The live agents list dropped it (an `end_turn` reads as a final answer), and the idle
// wake-up at 11:06 said no agent run was live, while the suite ran until 11:09.
//
// The transcripts below copy the shapes and times of that run's lines (checked read-only
// on 12-01); every id, text, path and name is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseTranscript, parseTranscriptStream, noticeEnds, BACKGROUND_OPEN_MAX } from '../lib/parse-transcript.mjs';
import { buildLiveAgents, backgroundLive, BACKGROUND_MAX_MS, LIVE_WINDOW_MS } from '../lib/live-agents.mjs';
import { idleCheck } from '../lib/proactive.mjs';
import { collectSessions } from '../collectors/sessions.mjs';

const MIN = 60e3;
const T = iso => Date.parse(`2026-12-01T${iso}Z`);
const roster = { agents: [{ key: 'atlas', name: 'Atlas' }, { key: 'forge', name: 'Forge' }] };
const names = new Map([['s-lead', 'atlas']]);
const usage = { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 5 };
let n = 0;
const msgId = () => `msg_${++n}`;

const assistant = (iso, content, stop = 'tool_use') => ({ type: 'assistant', timestamp: `2026-12-01T${iso}Z`, sessionId: 's-lead', requestId: `req_${n + 1}`, message: { id: msgId(), role: 'assistant', model: 'claude-opus-5', stop_reason: stop, content, usage } });
const bash = (id, bg) => ({ type: 'tool_use', id, name: 'Bash', input: { command: 'run the suite', ...(bg ? { run_in_background: true } : {}) } });
const result = (iso, id, text, toolUseResult) => ({ type: 'user', timestamp: `2026-12-01T${iso}Z`, sessionId: 's-lead', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] }, ...(toolUseResult ? { toolUseResult } : {}) });
const notice = (task, status = 'completed') => `<task-notification>\n<task-id>${task}</task-id>\n<tool-use-id>toolu_x</tool-use-id>\n<output-file>/tmp/example/tasks/${task}.output</output-file>\n<status>${status}</status>\n<summary>Background command "Run the suite" ${status} (exit code 0)</summary>\n</task-notification>`;
const wake = (iso, ...tasks) => ({ type: 'user', timestamp: `2026-12-01T${iso}Z`, sessionId: 's-lead', isMeta: true, origin: { kind: 'task-notification' }, message: { role: 'user', content: `[SYSTEM NOTIFICATION - NOT USER INPUT]\nAn automated background-task event.\n\n${tasks.map(t => notice(t)).join('\n')}` } });
const queued = (iso, text) => ({ type: 'attachment', timestamp: `2026-12-01T${iso}Z`, sessionId: 's-lead', attachment: { type: 'queued_command', prompt: text, commandMode: 'task-notification' } });

// The 12-01 run, from 10:54 to its handback at 11:09:37 ET (15:54 to 16:09:37Z).
const fenceRun = () => {
  n = 0;
  return [
    assistant('15:54:09.072', [bash('toolu_suite', false)]),
    result('15:57:09.705', 'toolu_suite', 'Command was moved to the background (ID: bsuite001) after running for 180s. Output is being written to: /tmp/example/tasks/bsuite001.output.',
      { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bsuite001', timedOutAfterMs: 180000, subagentCapApplied: true }),
    assistant('15:57:10.919', [{ type: 'text', text: 'Waiting for the suite runs.' }], 'end_turn'),
    wake('16:09:02.470', 'bsuite001'),
    assistant('16:09:04.641', [{ type: 'tool_use', id: 'toolu_read', name: 'Read', input: { file_path: '/tmp/example/tasks/bsuite001.output' } }]),
    result('16:09:04.803', 'toolu_read', '4,541 passed, 0 failed'),
    assistant('16:09:37.869', [{ type: 'tool_use', id: 'toolu_back', name: 'SubagentHandback', input: { message: 'done' } }]),
    result('16:09:38.023', 'toolu_back', '{"success":true}')
  ];
};

// The run as the sessions pass read it at `cut`: only the lines written by then.
const asOf = (lines, cut, extra = {}) => ({
  ...parseTranscript(lines.filter(l => Date.parse(l.timestamp) <= cut).map(l => JSON.stringify(l)).join('\n'), 'Code'),
  subagent: true, meta: { agentType: 'forge', description: 'Fence fixes', requestShape: 'background' },
  filePath: '/home/someone/.claude/projects/p/s-lead/subagents/agent-a1.jsonl', ...extra
});
const live = (t, now, extra = {}) => buildLiveAgents({ transcripts: [t], sessionNames: names, roster, now, ...extra });
const sessionsPanel = out => ({ status: 'ok', data: { liveAgents: out, unavailableRoots: [], unreadablePaths: [], unreadableRecent: 0 } });
const usagePanel = { status: 'ok', data: { limits: [{ label: 'Current session', pct: 12, resetsAt: null }, { label: 'Weekly · all models', pct: 40, resetsAt: null }] } };
const BOARD = [{ id: 'aa11aa11-0000-4000-8000-000000000001', text: 'Invented item', lane: 'idea', priority: 'P2' }];

test('12-01 replay: the run counts as live while its suite runs in the background, and the 11:06 wake-up counts it as a build', () => {
  const lines = fenceRun();
  const cut = T('16:06:09.471'); // the idle wake-up that went out
  const t = asOf(lines, cut);
  assert.equal(t.ended, true, 'its last assistant line ended the turn');
  assert.deepEqual(t.background, [{ kind: 'bash', at: T('15:57:09.705'), until: null }]);
  const out = live(t, cut);
  assert.equal(out.runs.length, 1);
  assert.deepEqual([out.runs[0].agent, out.runs[0].background, out.runs[0].last], ['forge', 1, T('15:57:10.919')]);
  // One build live is below the two the wake-up wants (board 1defcada, 12-17), so it goes,
  // counting this run as the one build.
  const found = idleCheck({ sessions: sessionsPanel(out), usage: usagePanel, todos: BOARD, now: cut });
  assert.deepEqual([found.state, found.fields.builds], ['idle', 1]);
  // Two such runs hold it.
  const two = live(t, cut, { transcripts: [t, { ...t, filePath: '/home/someone/.claude/projects/p/s-lead/subagents/agent-a2.jsonl' }] });
  assert.equal(idleCheck({ sessions: sessionsPanel(two), usage: usagePanel, todos: BOARD, now: cut }).state, 'running');
  // Without the child it would have been counted as no build, as on 12-01.
  const without = live({ ...t, background: [] }, cut);
  assert.deepEqual(without.runs, []);
  const none = idleCheck({ sessions: sessionsPanel(without), usage: usagePanel, todos: BOARD, now: cut });
  assert.deepEqual([none.state, none.fields.builds], ['idle', 0]);
});

test('12-01 replay: live through the whole wait, and past the 15-minute window', () => {
  const lines = fenceRun();
  for (const iso of ['15:57:11', '16:00:00', '16:06:09', '16:09:00']) {
    assert.equal(live(asOf(lines, T(iso)), T(iso)).runs.length, 1, iso);
  }
  // A wait longer than the window: the same lines read 40 minutes later, the suite still going.
  const late = T('15:57:10.919') + LIVE_WINDOW_MS + 25 * MIN;
  assert.equal(live(asOf(lines.slice(0, 3), late), late).runs[0].background, 1);
});

test('12-01 replay: it stops counting once the suite is done and the run has handed back', () => {
  const lines = fenceRun();
  // The notice is in: the child is over. The run picks up at once (16:09:04).
  const woken = asOf(lines, T('16:09:04.900'));
  assert.deepEqual(woken.background, []);
  assert.equal(live(woken, T('16:09:04.900')).runs[0].background, undefined, 'live as any working run, not for a child');
  const done = asOf(lines, T('16:10:00'));
  assert.deepEqual(live(done, T('16:10:00')).runs, []);
  assert.equal(idleCheck({ sessions: sessionsPanel(live(done, T('16:10:00'))), usage: usagePanel, todos: BOARD, now: T('16:10:00') }).state, 'idle');
});

test('both idle: a notice that ends the last child leaves a run that ended its turn not live', () => {
  const lines = fenceRun().slice(0, 4);
  const t = asOf(lines, T('16:09:03'));
  assert.equal(t.ended, true);
  assert.deepEqual(live(t, T('16:09:03')).runs, []);
});

test('a notice that comes mid-turn (an attachment line) ends its child too', () => {
  const lines = fenceRun().slice(0, 3);
  lines.push(queued('16:01:00.000', notice('bsuite001')));
  assert.deepEqual(asOf(lines, T('16:02')).background, []);
  assert.deepEqual(live(asOf(lines, T('16:02')), T('16:02')).runs, []);
});

test('one notice line can end several children; one still running keeps the run', () => {
  n = 0;
  const lines = [
    assistant('15:00:00.000', [bash('toolu_a', true), bash('toolu_b', true), bash('toolu_c', true)]),
    result('15:00:01.000', 'toolu_a', 'Command running in background with ID: ba.', { backgroundTaskId: 'ba' }),
    result('15:00:01.100', 'toolu_b', 'Command running in background with ID: bb.', { backgroundTaskId: 'bb' }),
    result('15:00:01.200', 'toolu_c', 'Command running in background with ID: bc.', { backgroundTaskId: 'bc' }),
    assistant('15:00:02.000', [{ type: 'text', text: 'Waiting.' }], 'end_turn'),
    wake('15:20:00.000', 'ba', 'bb')
  ];
  const t = asOf(lines, T('15:30'));
  assert.deepEqual(t.background.map(b => b.at), [T('15:00:01.200')]);
  assert.equal(live(t, T('15:30')).runs[0].background, 1);
});

test('a TaskStop ends its child; another tool that names a task_id does not', () => {
  n = 0;
  const base = () => [
    assistant('15:00:00.000', [bash('toolu_a', true)]),
    result('15:00:01.000', 'toolu_a', 'Command running in background with ID: ba.', { backgroundTaskId: 'ba' })
  ];
  const stopped = [...base(),
    assistant('15:01:00.000', [{ type: 'tool_use', id: 'toolu_stop', name: 'TaskStop', input: { task_id: 'ba' } }]),
    result('15:01:00.100', 'toolu_stop', '{"message":"Successfully stopped task: ba"}', { message: 'Successfully stopped task: ba', task_id: 'ba', task_type: 'local_bash' }),
    assistant('15:01:02.000', [{ type: 'text', text: 'Stopped.' }], 'end_turn')];
  assert.deepEqual(asOf(stopped, T('15:30')).background, []);
  const peeked = [...base(),
    assistant('15:01:00.000', [{ type: 'tool_use', id: 'toolu_peek', name: 'TaskOutput', input: { task_id: 'ba' } }]),
    result('15:01:00.100', 'toolu_peek', 'still running', { task_id: 'ba', task_type: 'local_bash' }),
    assistant('15:01:02.000', [{ type: 'text', text: 'Waiting.' }], 'end_turn')];
  assert.equal(asOf(peeked, T('15:30')).background.length, 1);
});

test('the row says `background` only once the run ended its turn to wait (board 0929e4a8): mid-turn, its silence may be a prompt', () => {
  n = 0;
  const started = [
    assistant('15:00:00.000', [bash('toolu_a', true)]),
    result('15:00:01.000', 'toolu_a', 'Command running in background with ID: ba.', { backgroundTaskId: 'ba' }),
    // A call of its own goes out and has no result yet: a long command, or a prompt on Jeff.
    assistant('15:00:05.000', [bash('toolu_b', false)])
  ];
  const mid = asOf(started, T('15:06'));
  assert.deepEqual([mid.ended, mid.background.length], [false, 1]);
  const row = live(mid, T('15:06')).runs[0];
  assert.equal(row.background, undefined, 'live, but not marked as waiting on a command');
  // Past the 15-minute window the child still keeps it live, still unmarked.
  assert.equal(live(mid, T('15:30')).runs.length, 1);
  assert.equal(live(mid, T('15:30')).runs[0].background, undefined);
  // The call returns and the run ends its turn: now it waits on its command and says so.
  const waiting = [...started, result('15:08:00.000', 'toolu_b', 'ok'), assistant('15:08:01.000', [{ type: 'text', text: 'Waiting.' }], 'end_turn')];
  assert.equal(live(asOf(waiting, T('15:30')), T('15:30')).runs[0].background, 1);
});

test('a monitor counts until its own timeout; a persistent one until the ceiling', () => {
  n = 0;
  const lines = (persistent) => [
    assistant('15:00:00.000', [{ type: 'tool_use', id: 'toolu_m', name: 'Monitor', input: { description: 'suite done' } }]),
    result('15:00:01.000', 'toolu_m', 'Monitor started (task bm, expires in 20m).', { taskId: 'bm', timeoutMs: 20 * MIN, persistent }),
    assistant('15:00:02.000', [{ type: 'text', text: 'Waiting.' }], 'end_turn')
  ];
  const once = asOf(lines(false), T('15:05'));
  assert.deepEqual(once.background, [{ kind: 'monitor', at: T('15:00:01'), until: T('15:20:01') }]);
  assert.equal(live(once, T('15:20:00')).runs.length, 1);
  assert.deepEqual(live(once, T('15:20:01')).runs, []);
  const kept = asOf(lines(true), T('15:05'));
  assert.equal(kept.background[0].until, null);
  assert.equal(live(kept, T('15:00:01') + BACKGROUND_MAX_MS - 1).runs.length, 1);
  assert.deepEqual(live(kept, T('15:00:01') + BACKGROUND_MAX_MS).runs, []);
});

test('a monitor whose own timeout is past the ceiling stops at the ceiling', () => {
  n = 0;
  const lines = [
    assistant('15:00:00.000', [{ type: 'tool_use', id: 'toolu_m', name: 'Monitor', input: { description: 'long watch' } }]),
    result('15:00:01.000', 'toolu_m', 'Monitor started (task bm).', { taskId: 'bm', timeoutMs: 5 * 60 * MIN, persistent: false }),
    assistant('15:00:02.000', [{ type: 'text', text: 'Waiting.' }], 'end_turn')
  ];
  const t = asOf(lines, T('15:05'));
  assert.equal(live(t, T('15:00:01') + BACKGROUND_MAX_MS - 1).runs.length, 1);
  assert.deepEqual(live(t, T('15:00:01') + BACKGROUND_MAX_MS).runs, []);
});

test('a notice in a user line\'s text blocks ends its child', () => {
  const lines = fenceRun().slice(0, 3);
  lines.push({ type: 'user', timestamp: '2026-12-01T16:01:00.000Z', sessionId: 's-lead', message: { role: 'user', content: [{ type: 'text', text: 'note' }, { type: 'text', text: notice('bsuite001', 'failed') }] } });
  assert.deepEqual(asOf(lines, T('16:02')).background, []);
});

test('server.mjs hands the collector\'s closed sessions to the live agents list', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../server.mjs', import.meta.url), 'utf8').replace(/\/\/[^\n]*/g, '');
  assert.match(src, /\{[^}]*\bclosedSessions\b[^}]*\}\s*=\s*await collectSessions\(/);
  assert.match(src, /buildLiveAgents\(\{[^}]*\bclosedSessions\b[^}]*\}\)/);
});

test('a child with no notice stops counting at the ceiling (a session killed without its exit line)', () => {
  const t = asOf(fenceRun().slice(0, 3), T('16:00'));
  const start = T('15:57:09.705');
  assert.equal(live(t, start + BACKGROUND_MAX_MS - 1).runs.length, 1);
  assert.deepEqual(live(t, start + BACKGROUND_MAX_MS).runs, []);
});

test('a run whose session exited is not kept by its children', () => {
  const t = asOf(fenceRun().slice(0, 3), T('16:00'));
  assert.deepEqual(live(t, T('16:00'), { closedSessions: new Set(['s-lead']) }).runs, []);
  assert.equal(live(t, T('16:00'), { closedSessions: new Set(['s-other']) }).runs.length, 1);
  // A `--agent` run is its own session: its own exit line ends its children.
  const direct = { ...t, subagent: false, meta: null, agentSetting: 'forge', filePath: '/home/someone/.claude/projects/p/s-d.jsonl' };
  assert.equal(live(direct, T('16:00')).runs[0].direct, true);
  assert.deepEqual(live({ ...direct, closed: true }, T('16:00')).runs, []);
});

test('a handback or an interruption mark ends the run and its children', () => {
  const base = fenceRun().slice(0, 2);
  n = 10;
  const handedBack = [...base, assistant('15:58:00.000', [{ type: 'tool_use', id: 'toolu_back', name: 'SubagentHandback', input: { message: 'done' } }])];
  assert.deepEqual(asOf(handedBack, T('16:00')).background, []);
  const interrupted = [...base, { type: 'user', timestamp: '2026-12-01T15:58:00.000Z', sessionId: 's-lead', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } }];
  assert.deepEqual(asOf(interrupted, T('16:00')).background, []);
  // The mark keeps its 15 minutes, as before (the panel's safe side), but no longer.
  assert.equal(live(asOf(interrupted, T('16:00')), T('16:00')).runs[0].background, undefined);
  const after = T('15:58') + LIVE_WINDOW_MS + 1;
  assert.deepEqual(live(asOf(interrupted, T('16:00')), after).runs, []);
});

test('a run with no meta file that waits on a child counts in unplaced', () => {
  // 16:20: 23 minutes after its last line, past the window.
  const t = { ...asOf(fenceRun().slice(0, 3), T('16:20')), meta: null };
  const out = live(t, T('16:20'));
  assert.deepEqual([out.runs.length, out.unplaced], [0, 1]);
  assert.equal(live({ ...t, background: [] }, T('16:20')).unplaced, 0);
});

test('noticeEnds: an id needs a status in its own notice; running and pending end nothing', () => {
  assert.deepEqual(noticeEnds(notice('b1') + notice('b2', 'failed') + notice('b3', 'killed')), ['b1', 'b2', 'b3']);
  assert.deepEqual(noticeEnds(notice('b1', 'running') + notice('b2', 'pending')), []);
  // A notice with no status of its own must not borrow the next one's.
  assert.deepEqual(noticeEnds('<task-notification>\n<task-id>b1</task-id>\n</task-notification>' + notice('b2')), ['b2']);
  assert.deepEqual(noticeEnds('<task-notification><task-id>b1</task-id>' + notice('b2')), ['b2']);
  assert.deepEqual(noticeEnds('<task-notification><task-id>b1</task-id></task-notification> <status>completed</status>'), []);
  assert.deepEqual(noticeEnds('<task-notification><task-id>b1</task-id>' + 'x'.repeat(5000) + '<status>completed</status>'), []);
  for (const v of [undefined, null, 7, '', 'no notice here']) assert.deepEqual(noticeEnds(v), []);
});

test('at most BACKGROUND_OPEN_MAX children are kept, the newest; odd ids are skipped', () => {
  n = 0;
  const lines = [assistant('15:00:00.000', [bash('toolu_a', true)])];
  for (let i = 0; i < BACKGROUND_OPEN_MAX + 3; i++) lines.push(result(`15:00:${String(10 + i).padStart(2, '0')}.000`, 'toolu_a', 'started', { backgroundTaskId: `b${i}` }));
  lines.push(result('15:00:50.000', 'toolu_a', 'started', { backgroundTaskId: '' }));
  lines.push(result('15:00:51.000', 'toolu_a', 'started', { backgroundTaskId: 'x'.repeat(65) }));
  const t = asOf(lines, T('15:01'));
  assert.equal(t.background.length, BACKGROUND_OPEN_MAX);
  assert.equal(t.background[0].at, T('15:00:13'));
  assert.equal(t.background.at(-1).at, T(`15:00:${10 + BACKGROUND_OPEN_MAX + 2}`));
});

test('backgroundLive reads only well-formed children', () => {
  const now = T('16:00');
  const t = { subagent: true, sessionId: 's', background: [null, { at: 'x' }, { at: Infinity }, { at: now - MIN, until: now - 1 }, { at: now - MIN, until: null }] };
  assert.equal(backgroundLive(t, now, null), 1);
  for (const v of [null, {}, { background: 'x' }]) assert.equal(backgroundLive(v, now, null), 0);
});

test('closed: the exit line counts only as the last line; the stream reads it the same', async () => {
  const lines = [...fenceRun().slice(0, 3), { type: 'last-prompt', sessionId: 's-lead' }, { type: 'cost-state', sessionId: 's-lead', totalCostUSD: 0 }];
  const text = lines.map(l => JSON.stringify(l)).join('\n') + '\n';
  assert.equal(parseTranscript(text, 'Code').closed, true);
  const resumed = text + JSON.stringify(assistant('17:00:00.000', [{ type: 'text', text: 'back' }], 'end_turn')) + '\n';
  assert.equal(parseTranscript(resumed, 'Code').closed, false);
  assert.equal(parseTranscript(text + 'not json\n\n', 'Code').closed, true, 'an unreadable line changes nothing');
  const streamed = await parseTranscriptStream([Buffer.from(text)], 'Code');
  assert.deepEqual([streamed.closed, streamed.background], [true, parseTranscript(text, 'Code').background]);
});

test('the collector names the sessions that exited, from every top-level file', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ccr-bg-'));
  try {
    const project = join(root, '-home-example-p');
    await mkdir(join(project, 's-sub', 'subagents'), { recursive: true });
    const line = (sid, iso, extra = {}) => JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString().slice(0, 11) + iso, sessionId: sid, requestId: `r-${sid}-${iso}`, message: { id: `m-${sid}-${iso}`, stop_reason: 'end_turn', content: [], usage }, ...extra });
    const exit = sid => JSON.stringify({ type: 'cost-state', sessionId: sid });
    await writeFile(join(project, 's-done.jsonl'), [line('s-done', '00:00:01Z'), exit('s-done')].join('\n') + '\n');
    await writeFile(join(project, 's-back.jsonl'), [line('s-back', '00:00:01Z'), exit('s-back'), line('s-back', '00:00:02Z')].join('\n') + '\n');
    await writeFile(join(project, 's-quiet.jsonl'), [JSON.stringify({ type: 'agent-name', agentName: 'atlas', sessionId: 's-quiet' }), exit('s-quiet')].join('\n') + '\n');
    // A subagent's file never names its session closed (none carries the exit line; a
    // stray one there is not the lead's).
    await writeFile(join(project, 's-sub', 'subagents', 'agent-a.jsonl'), [line('s-sub', '00:00:03Z'), exit('s-sub')].join('\n') + '\n');
    const out = await collectSessions({ roots: [{ root, surface: 'Code' }] });
    assert.deepEqual([...out.closedSessions].sort(), ['s-done', 's-quiet']);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
