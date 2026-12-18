import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLiveAgents, backgroundLive, LIVE_WINDOW_MS, MAX_LIVE, FUTURE_MAX_MS } from '../lib/live-agents.mjs';
import { parseTranscript, endsRun } from '../lib/parse-transcript.mjs';

// The live agents panel (war room slice 1). An invented roster, invented runs and
// invented briefs: never a real agent, path or prompt.
const MIN = 60e3;
const NOW = Date.parse('2026-08-12T15:00:00Z');
const roster = { agents: [{ key: 'atlas', name: 'Atlas' }, { key: 'forge', name: 'Forge' }, { key: 'quill', name: 'Quill' }] };
const rec = (ago, tokens, model = 'claude-opus-5') => ({ ts: NOW - ago, tokens, model });
const sub = (meta, records, extra = {}) => ({
  sessionId: 's-lead', subagent: true, meta, agentSetting: null, agentName: null, records,
  filePath: '/home/someone/.claude/projects/-home-someone-secret-project/s-lead/subagents/agent-a1.jsonl',
  lastLineTs: records.length ? Math.max(...records.map(r => r.ts)) : null, ended: false, ...extra
});
const names = new Map([['s-lead', 'atlas'], ['s-other', 'Side project']]);
const build = (transcripts, extra = {}) => buildLiveAgents({ transcripts, sessionNames: names, roster, now: NOW, ...extra });

test('a running subagent shows its agent, brief line, start, model, tokens and session', () => {
  const out = build([sub({ agentType: 'forge', description: 'Build the widget' }, [rec(20 * MIN, 1000, 'claude-sonnet-5'), rec(1 * MIN, 500)])]);
  assert.equal(out.windowMs, LIVE_WINDOW_MS);
  assert.equal(out.more, 0);
  assert.equal(out.runs.length, 1);
  const { id, ...rest } = out.runs[0];
  assert.match(id, /^[0-9a-f]{16}$/);
  assert.deepEqual(rest, { agent: 'forge', type: 'forge', kind: 'build', direct: false, task: 'Build the widget', session: 'Atlas', stoppable: false, start: NOW - 20 * MIN, last: NOW - MIN, tokens: 1500, model: 'opus' });
});

// Board 1defcada: the idle wake-up counts builds, so each row says its kind. A roster
// agent's subagent run is a build unless the roster lists the agent as a reviewer; the
// lead's own type, a helper not on the roster, and a --agent run of a non-reviewer (a
// routine's) are others.
test('each live run says its kind: build, review (the roster\'s reviewers) or other', () => {
  const withReviewer = { ...roster, reviewers: ['quill'] };
  const kinds = (transcripts, r = withReviewer) => buildLiveAgents({ transcripts, sessionNames: names, roster: r, now: NOW }).runs.map(x => [x.type, x.direct, x.kind]);
  const file = i => ({ filePath: `/home/someone/p/s-lead/subagents/agent-k${i}.jsonl` });
  const forge = sub({ agentType: 'forge', description: 'a build' }, [rec(MIN, 1)], file(1));
  const quill = sub({ agentType: 'Quill', description: 'a review, by its name' }, [rec(2 * MIN, 1)], file(2));
  const lead = sub({ agentType: 'atlas', description: 'the lead\'s type' }, [rec(3 * MIN, 1)], file(3));
  const explore = sub({ agentType: 'Explore', description: 'research' }, [rec(4 * MIN, 1)], { ...file(4), sessionId: 's-other' });
  const plan = sub({ agentType: 'Plan', description: 'research' }, [rec(5 * MIN, 1)], file(5));
  const direct = key => ({ sessionId: `s-${key}`, subagent: false, meta: null, agentSetting: key, agentName: null, records: [rec(6 * MIN, 70)], lastLineTs: NOW - 6 * MIN, ended: false, filePath: `/home/someone/p/s-${key}.jsonl` });
  assert.deepEqual(kinds([forge, quill, lead, explore, plan, direct('forge'), direct('quill')]), [
    ['forge', false, 'build'], ['Quill', false, 'review'], ['atlas', false, 'other'], ['Explore', false, 'other'], ['Plan', false, 'other'],
    ['forge', true, 'other'], ['quill', true, 'review']
  ]);
  // With no reviewers in config, a roster agent's run is a build.
  assert.equal(kinds([quill], roster)[0][2], 'build');
  assert.equal(kinds([quill], { ...roster, reviewers: 'quill' })[0][2], 'build', 'not a list');
  // Another session's build is a build: the count is every session's.
  assert.equal(kinds([sub({ agentType: 'forge', description: 'elsewhere' }, [rec(MIN, 1)], { ...file(6), sessionId: 's-other' })])[0][2], 'build');
});

test('the page gets no path, session id, cwd or prompt text', () => {
  const t = sub({ agentType: 'forge', description: 'Build the widget' }, [rec(MIN, 10)], { cwd: '/home/someone/secret-project', title: 'Secret title' });
  const text = JSON.stringify(build([t]));
  for (const leak of ['/home', 'secret', 's-lead', 'agent-a1', 'Secret title']) assert.equal(text.includes(leak), false, leak);
});

test('a run that ended, or wrote nothing within the window, is not live', () => {
  const ended = sub({ agentType: 'forge', description: 'Done' }, [rec(2 * MIN, 10)], { ended: true });
  const stale = sub({ agentType: 'quill', description: 'Gone quiet' }, [rec(LIVE_WINDOW_MS + MIN, 10)]);
  assert.deepEqual(build([ended, stale]).runs, []);
});

test('a line written after the last request (a tool result) keeps a quiet run live', () => {
  const t = sub({ agentType: 'forge', description: 'Long test' }, [rec(LIVE_WINDOW_MS + 5 * MIN, 10)], { lastLineTs: NOW - 3 * MIN });
  const [run] = build([t]).runs;
  assert.equal(run.last, NOW - 3 * MIN);
});

test('a subagent not on the roster shows its type; an unnamed session is null; no meta is left out', () => {
  const helper = sub({ agentType: 'general-purpose', description: 'Review it' }, [rec(MIN, 10)], { sessionId: 's-none' });
  const other = sub({ agentType: 'Explore', description: 'Look around' }, [rec(MIN, 10)], { sessionId: 's-other' });
  const bare = sub(null, [rec(MIN, 10)]);
  const runs = build([helper, other, bare]).runs;
  assert.deepEqual(runs.map(r => [r.agent, r.type, r.session]), [[null, 'general-purpose', null], [null, 'Explore', 'Side project']]);
});

test('a --agent run on the roster is a direct run; other top-level sessions are left out', () => {
  const direct = { sessionId: 's-d', subagent: false, meta: null, agentSetting: 'quill', agentName: null, records: [rec(4 * MIN, 70)], lastLineTs: NOW - MIN, ended: false };
  const lead = { sessionId: 's-lead', subagent: false, meta: null, agentSetting: null, agentName: 'atlas', records: [rec(MIN, 70)], lastLineTs: NOW, ended: false };
  const poll = { sessionId: 's-p', subagent: false, meta: null, agentSetting: null, agentName: null, records: [rec(MIN, 70)], lastLineTs: NOW, ended: false };
  const stranger = { ...direct, sessionId: 's-x', agentSetting: 'not-ours' };
  const runs = build([direct, lead, poll, stranger]).runs;
  assert.equal(runs.length, 1);
  assert.deepEqual([runs[0].agent, runs[0].direct, runs[0].task, runs[0].session], ['quill', true, null, null]);
});

const RLO = String.fromCodePoint(0x202e);
test('labels are one plain short line, newest run first, and the list is capped', () => {
  const odd = sub({ agentType: `evil${RLO}type-with-a-very-long-name-that-goes-on-and-on`, description: 'line one\nline two' }, [rec(MIN, 1)]);
  const [run] = build([odd]).runs;
  assert.equal(run.type.includes(RLO), false);
  assert.ok([...run.type].length <= 40);
  assert.equal(run.task, 'line one line two');
  const many = Array.from({ length: MAX_LIVE + 3 }, (_, i) => sub({ agentType: 'forge', description: `run ${i}` }, [rec((i + 1) * 10e3, 1)], { filePath: `f${i}` }));
  const out = build(many);
  assert.equal(out.runs.length, MAX_LIVE);
  assert.equal(out.more, 3);
  assert.equal(out.runs[0].task, 'run 0');
});

// The parser's part: the latest line's time, and whether the latest assistant line ended the run.
const line = (type, ts, message) => JSON.stringify({ type, sessionId: 's', timestamp: new Date(ts).toISOString(), ...(message ? { message } : {}) });
const usage = { input_tokens: 5, output_tokens: 5 };

test('endsRun: a final answer or SubagentHandback ends a run; any other tool call does not', () => {
  assert.equal(endsRun({ stop_reason: 'end_turn', content: [{ type: 'text' }] }), true);
  assert.equal(endsRun({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'SubagentHandback' }] }), true);
  assert.equal(endsRun({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'Bash' }] }), false);
  assert.equal(endsRun({ stop_reason: null, content: [{ type: 'thinking' }] }), false);
  assert.equal(endsRun(null), false);
});

test('the parser keeps the latest line time and whether the last assistant line ended the run', () => {
  const going = parseTranscript([
    line('assistant', NOW - 5 * MIN, { id: 'm1', usage, stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'Bash' }] }),
    line('user', NOW - 2 * MIN, { content: [{ type: 'tool_result' }] })
  ].join('\n'), 'Code');
  assert.equal(going.ended, false);
  assert.equal(going.lastLineTs, NOW - 2 * MIN);
  const done = parseTranscript([
    line('assistant', NOW - 5 * MIN, { id: 'm1', usage, stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'SubagentHandback' }] }),
    line('user', NOW - 4 * MIN, { content: [{ type: 'tool_result' }] })
  ].join('\n'), 'Code');
  assert.equal(done.ended, true);
  const resumed = parseTranscript([
    line('assistant', NOW - 9 * MIN, { id: 'm1', usage, stop_reason: 'end_turn', content: [{ type: 'text' }] }),
    line('assistant', NOW - 1 * MIN, { id: 'm2', usage, stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'Read' }] })
  ].join('\n'), 'Code');
  assert.equal(resumed.ended, false);
});

test('unplaced: live subagent runs in no named session, counted over all live runs; an old session named as the lead\'s does not place a new one\'s run (board 54b191ec, Ultron\'s M1)', () => {
  // s-lead is named (atlas); s-new, today's lead session before its name line, is not.
  const placed = sub({ agentType: 'forge', description: 'Build the widget' }, [rec(MIN, 10)]);
  const unnamed = sub({ agentType: 'forge', description: 'Build the widget' }, [rec(MIN, 10)], { sessionId: 's-new', filePath: '/home/someone/p/s-new/subagents/agent-b.jsonl' });
  const otherNamed = sub({ agentType: 'quill', description: 'Write it' }, [rec(MIN, 10)], { sessionId: 's-other', filePath: '/home/someone/p/s-other/subagents/agent-c.jsonl' });
  const direct = { sessionId: 's-d', subagent: false, meta: null, agentSetting: 'quill', agentName: null, records: [rec(MIN, 70)], lastLineTs: NOW, ended: false, filePath: '/home/someone/p/s-d.jsonl' };
  const ended = sub({ agentType: 'forge', description: 'Done' }, [rec(MIN, 10)], { sessionId: 's-new', ended: true, filePath: '/home/someone/p/s-new/subagents/agent-d.jsonl' });
  assert.equal(build([placed, otherNamed, direct]).unplaced, 0, 'named sessions and a direct run are placed');
  const out = build([placed, unnamed, otherNamed, direct, ended]);
  assert.equal(out.unplaced, 1, 'only the live run of the unnamed session; an ended one is not live');
  assert.deepEqual(out.runs.find(r => r.session === null)?.type, 'forge');
  assert.equal(build([unnamed], { sessionNames: new Map() }).unplaced, 1);
  // Counted over every live run, not only the MAX_LIVE sent.
  const many = Array.from({ length: MAX_LIVE + 3 }, (_, i) => sub({ agentType: 'forge', description: 'x' }, [rec(MIN + i, 10)], { sessionId: 's-new', filePath: `/home/someone/p/s-new/subagents/agent-${i}.jsonl` }));
  const big = build(many);
  assert.equal(big.runs.length, MAX_LIVE);
  assert.equal(big.unplaced, MAX_LIVE + 3);
  assert.equal(build([]).unplaced, 0);
});

test('unplaced counts a live subagent run with no meta file, in any session, but never shows it; a quiet or ended one is not counted (Ultron\'s L1 on §28)', () => {
  const bare = sub(null, [rec(MIN, 10)]);
  const bareOther = sub(null, [rec(MIN, 10)], { sessionId: 's-other', filePath: '/home/someone/p/s-other/subagents/agent-e.jsonl' });
  const quiet = sub(null, [rec(LIVE_WINDOW_MS + MIN, 10)], { filePath: '/home/someone/p/s-lead/subagents/agent-f.jsonl' });
  const lateLine = sub(null, [rec(LIVE_WINDOW_MS + MIN, 10)], { filePath: '/home/someone/p/s-lead/subagents/agent-g.jsonl', lastLineTs: NOW - MIN });
  const done = sub(null, [rec(MIN, 10)], { ended: true, filePath: '/home/someone/p/s-lead/subagents/agent-h.jsonl' });
  const out = build([bare, bareOther, quiet, lateLine, done]);
  assert.deepEqual(out.runs, [], 'nothing to show without a meta file');
  assert.equal(out.unplaced, 3, 'the two live ones and the one whose later line keeps it live');
  assert.equal(build([quiet, done]).unplaced, 0);
});

// ---- board 5057beb8: Ultron's 11-13 lows on the panel ----

test('a line dated more than five minutes ahead is no time at all: it keeps no run live and counts nowhere (L2)', () => {
  assert.equal(FUTURE_MAX_MS, 5 * MIN);
  const ahead = ms => ({ ts: NOW + ms, tokens: 900, model: 'claude-haiku-5' });
  // A quiet run, long past the window, with one request dated next year: not live.
  const forged = sub({ agentType: 'forge', description: 'Forged' }, [rec(LIVE_WINDOW_MS + MIN, 10), ahead(365 * 24 * 60 * MIN)], { lastLineTs: NOW - LIVE_WINDOW_MS - MIN });
  assert.deepEqual(build([forged]).runs, []);
  // The same with only its latest line's time (a tool result) dated ahead.
  const forgedLine = sub({ agentType: 'forge', description: 'Forged line' }, [rec(LIVE_WINDOW_MS + MIN, 10)], { lastLineTs: NOW + 6 * MIN });
  assert.deepEqual(build([forgedLine]).runs, []);
  // Every request dated ahead: no run at all, and not counted as unplaced either.
  const allAhead = sub(null, [ahead(HOUR_AHEAD)], { lastLineTs: NOW + HOUR_AHEAD });
  assert.deepEqual([build([allAhead]).runs.length, build([allAhead]).unplaced], [0, 0]);
  // A run really going: the forged request gives it no start, last, tokens or model.
  const going = sub({ agentType: 'forge', description: 'Going' }, [rec(2 * MIN, 10), ahead(HOUR_AHEAD)], { lastLineTs: NOW + HOUR_AHEAD });
  const [run] = build([going]).runs;
  assert.deepEqual([run.start, run.last, run.tokens, run.model], [NOW - 2 * MIN, NOW - 2 * MIN, 10, 'opus']);
  // The edge: exactly five minutes ahead is a clock a little fast, and counts; a millisecond more does not.
  const edge = sub({ agentType: 'forge', description: 'Edge' }, [rec(LIVE_WINDOW_MS + MIN, 10)], { lastLineTs: NOW + FUTURE_MAX_MS });
  assert.equal(build([edge]).runs[0].last, NOW + FUTURE_MAX_MS);
  const past = sub({ agentType: 'forge', description: 'Edge' }, [rec(LIVE_WINDOW_MS + MIN, 10)], { lastLineTs: NOW + FUTURE_MAX_MS + 1 });
  assert.deepEqual(build([past]).runs, []);
  const edgeRec = sub({ agentType: 'forge', description: 'Edge' }, [rec(LIVE_WINDOW_MS + MIN, 10), ahead(FUTURE_MAX_MS)], { lastLineTs: null });
  assert.equal(build([edgeRec]).runs[0].tokens, 910);
  const pastRec = sub({ agentType: 'forge', description: 'Edge' }, [rec(LIVE_WINDOW_MS + MIN, 10), ahead(FUTURE_MAX_MS + 1)], { lastLineTs: null });
  assert.deepEqual(build([pastRec]).runs, []);
});
const HOUR_AHEAD = 60 * MIN;

test('a background child dated more than five minutes ahead keeps no run live (L2)', () => {
  const t = { background: [{ at: NOW + 6 * MIN }], closed: false, subagent: true, sessionId: 's-lead' };
  assert.equal(backgroundLive(t, NOW, null), 0);
  assert.equal(backgroundLive({ ...t, background: [{ at: NOW + FUTURE_MAX_MS }] }, NOW, null), 1, 'the edge counts');
  assert.equal(backgroundLive({ ...t, background: [{ at: NOW - MIN }, { at: NOW + HOUR_AHEAD }] }, NOW, null), 1, 'only the real one');
  // Through the panel: ended its turn, wrote nothing for an hour, and its one child is dated tomorrow.
  const waiting = sub({ agentType: 'forge', description: 'Waiting' }, [rec(60 * MIN, 10)], { ended: true, background: [{ at: NOW + 24 * 60 * MIN }] });
  assert.deepEqual(build([waiting]).runs, []);
});

test('past the cap, the lead\'s session\'s runs and the roster\'s come before another session\'s helpers, and the list stays newest first (L4)', () => {
  // Twenty-two helpers of another terminal, all newer than ours.
  const theirs = Array.from({ length: MAX_LIVE + 2 }, (_, i) => sub({ agentType: 'general-purpose', description: `theirs ${i}` }, [rec(MIN + i * 1e3, 1)], { sessionId: 's-other', filePath: `/home/someone/p/s-other/subagents/agent-t${i}.jsonl` }));
  // Ours, all older: a roster agent's run in the lead's session, a helper in the lead's
  // session, a roster agent's run in another session, and a direct roster run.
  const inLead = sub({ agentType: 'forge', description: 'ours: roster in lead' }, [rec(10 * MIN, 1)], { filePath: '/home/someone/p/s-lead/subagents/agent-o1.jsonl' });
  const helper = sub({ agentType: 'general-purpose', description: 'ours: helper in lead' }, [rec(11 * MIN, 1)], { filePath: '/home/someone/p/s-lead/subagents/agent-o2.jsonl' });
  const rosterElsewhere = sub({ agentType: 'quill', description: 'ours: roster elsewhere' }, [rec(12 * MIN, 1)], { sessionId: 's-other', filePath: '/home/someone/p/s-other/subagents/agent-o3.jsonl' });
  const direct = { sessionId: 's-d', subagent: false, meta: null, agentSetting: 'quill', agentName: null, records: [rec(13 * MIN, 70)], lastLineTs: NOW - MIN, ended: false, filePath: '/home/someone/p/s-d.jsonl' };
  const out = build([...theirs, inLead, helper, rosterElsewhere, direct]);
  assert.equal(out.runs.length, MAX_LIVE);
  assert.equal(out.more, 6);
  const tasks = out.runs.map(r => r.task ?? 'direct');
  for (const ours of ['ours: roster in lead', 'ours: helper in lead', 'ours: roster elsewhere', 'direct']) assert.ok(tasks.includes(ours), ours);
  // The other sixteen are the newest of theirs, and the whole list is newest first.
  assert.deepEqual(tasks.slice(0, MAX_LIVE - 4), Array.from({ length: MAX_LIVE - 4 }, (_, i) => `theirs ${i}`));
  assert.deepEqual(out.runs.map(r => r.start), out.runs.map(r => r.start).sort((a, b) => b - a));
  // No private mark of the choice reaches the page.
  assert.deepEqual(Object.keys(out.runs.at(-1)).sort(), ['agent', 'direct', 'id', 'kind', 'last', 'model', 'session', 'start', 'stoppable', 'task', 'tokens', 'type']);
  // More of ours than fit: the newest of ours, none of theirs.
  const manyOurs = Array.from({ length: MAX_LIVE + 1 }, (_, i) => sub({ agentType: 'forge', description: `ours ${i}` }, [rec(5 * MIN + i * 1e3, 1)], { filePath: `/home/someone/p/s-lead/subagents/agent-m${i}.jsonl` }));
  const full = build([...theirs, ...manyOurs]);
  assert.deepEqual(full.runs.map(r => r.task), Array.from({ length: MAX_LIVE }, (_, i) => `ours ${i}`));
  // At the cap or under it nothing is reordered: plain newest first.
  const few = build([...theirs.slice(0, 3), inLead]);
  assert.deepEqual(few.runs.map(r => r.task), ['theirs 0', 'theirs 1', 'theirs 2', 'ours: roster in lead']);
});
