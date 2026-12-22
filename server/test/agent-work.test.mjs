import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAgentWork, taskLine, ROUTINE_WINDOW_MS, agentHours, HOURS_KEPT, FUTURE_MAX_MS } from '../lib/agent-work.mjs';
import * as live from '../lib/live-agents.mjs';
import { isHiddenCodePoint, hasHiddenChars } from '../lib/hidden-chars.mjs';

// The agent views (Orbit plan, Phase 3). An invented roster, invented jobs and
// invented runs: never a real agent, job or brief.
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const NOW = Date.parse('2026-08-12T15:00:00Z');
const roster = {
  agents: [{ key: 'atlas', name: 'Atlas' }, { key: 'forge', name: 'Forge' }, { key: 'quill', name: 'Quill' }, { key: 'relay', name: 'Relay' }],
  jobs: {
    'com.example.scan': { name: 'Weekly scan', owner: 'relay' },
    'com.example.audit': { name: 'Quarterly audit', owner: 'relay' },
    'com.example.digest': { name: 'Morning digest', owner: 'atlas' },
    'com.example.loose': { name: 'Unowned job' }
  }
};
const SCAN_DUE = NOW - 5 * HOUR;
const crons = [
  { label: 'com.example.scan', dueAt: [SCAN_DUE - 7 * DAY + 60e3, SCAN_DUE] },
  { label: 'com.example.audit', dueAt: [SCAN_DUE - 10 * MIN] },
  { label: 'com.example.digest', dueAt: [NOW - 7 * HOUR] }
];
const rec = (ago, tokens) => ({ ts: NOW - ago, tokens, model: 'claude-opus-5' });
const lead = { sessionId: 's-lead', subagent: false, meta: null, agentSetting: null, agentName: 'Atlas', records: [rec(2 * HOUR, 100), rec(30 * MIN, 50)] };
const sub = (sessionId, meta, records) => ({ sessionId, subagent: true, meta, agentSetting: null, agentName: null, records });
const top = (agentSetting, records, agentName = null) => ({ sessionId: `s-${Math.random()}`, subagent: false, meta: null, agentSetting, agentName, records });
const names = new Map([['s-lead', 'Atlas'], ['s-other', 'Someone else']]);
const build = (transcripts, extra = {}) => buildAgentWork({ transcripts, sessionNames: names, roster, crons, now: NOW, ...extra });

test('a subagent whose type is on the roster is that agent\'s run, timed from its first request', () => {
  const out = build([lead, sub('s-lead', { agentType: 'forge', description: 'Build the widget' }, [rec(90 * MIN, 1000), rec(80 * MIN, 500)])]);
  assert.equal(out.lead, 'atlas');
  assert.deepEqual(out.runs, [{ agent: 'forge', helper: false, direct: false, task: 'Build the widget', tokens: 1500, start: NOW - 90 * MIN, last: NOW - 80 * MIN, model: 'opus' }]);
  assert.deepEqual(out.agents.forge, { tokens7d: 1500, lastActivity: NOW - 80 * MIN });
});

test("any other subagent under the lead's session is a helper of the lead's; under anyone else's it is left out", () => {
  const helper = sub('s-lead', { agentType: 'general-purpose', description: 'Review the widget' }, [rec(70 * MIN, 300)]);
  const elsewhere = sub('s-other', { agentType: 'general-purpose', description: 'Not ours' }, [rec(60 * MIN, 7000)]);
  const orphan = sub('s-missing', { agentType: 'Explore', description: 'Parent unknown' }, [rec(60 * MIN, 8000)]);
  const out = build([lead, helper, elsewhere, orphan]);
  assert.deepEqual(out.runs, [{ agent: 'atlas', helper: true, direct: false, task: 'Review the widget', tokens: 300, start: NOW - 70 * MIN, last: NOW - 70 * MIN, model: 'opus' }]);
  assert.equal(out.agents.atlas.tokens7d, 100 + 50 + 300, "the lead's own session and its helpers");
  assert.equal(out.agents.atlas.lastActivity, NOW - 30 * MIN);
});

test('a subagent with no meta file is left out, even under the lead\'s session', () => {
  const out = build([lead, sub('s-lead', null, [rec(60 * MIN, 900)])]);
  assert.deepEqual(out.runs, []);
  assert.equal(out.agents.atlas.tokens7d, 150);
});

test("the lead's own session counts towards the lead, but is not a run", () => {
  const out = build([lead]);
  assert.deepEqual(out.runs, []);
  assert.deepEqual(out.agents.atlas, { tokens7d: 150, lastActivity: NOW - 30 * MIN });
  const byKey = build([{ ...lead, agentName: '  ATLAS ' }]);
  assert.equal(byKey.agents.atlas.tokens7d, 150, 'the name is matched without case or spaces, or by key');
  assert.equal(build([{ ...lead, agentName: 'atlas' }]).agents.atlas.tokens7d, 150);
  assert.equal(build([{ ...lead, agentName: 'Atlas-Spike' }]).agents.atlas.tokens7d, 0, 'a different name is someone else');
});

test('a run started with --agent is that agent\'s, and takes its routine\'s name when it starts just after one fell due', () => {
  const routine = top('relay', [rec(5 * HOUR - 40e3, 4000)]);
  const later = top('relay', [rec(5 * HOUR - ROUTINE_WINDOW_MS - 60e3, 10)]);
  const early = top('relay', [rec(5 * HOUR + 60e3, 20)]);
  const out = build([routine, later, early]);
  const tasks = out.runs.map(r => [r.agent, r.task, r.tokens]);
  assert.ok(out.runs.every(r => r.direct === true && r.helper === false), 'a --agent run is direct, and nobody\'s helper');
  assert.deepEqual(tasks, [['relay', null, 10], ['relay', 'Weekly scan', 4000], ['relay', 'Quarterly audit', 20]],
    'the closest due time before the start wins; past the window there is none; a run that starts before the scan fell due is the audit, due 9 minutes earlier');
  assert.equal(out.agents.relay.tokens7d, 4030);
});

test("a routine's name comes only from the agent's own jobs", () => {
  const out = build([top('forge', [rec(5 * HOUR - 40e3, 5)])]);
  assert.equal(out.runs[0].task, null, 'forge owns no job, so the scan falling due says nothing about its run');
  const none = buildAgentWork({ transcripts: [top('relay', [rec(5 * HOUR - 40e3, 5)])], sessionNames: names, roster, crons: null, now: NOW });
  assert.equal(none.runs[0].task, null, 'no schedules read yet: no name, and no crash');
});

test('anything else is left out: an agent not on the roster, or a session with no agent', () => {
  const out = build([top('stranger', [rec(HOUR, 50)]), top(null, [rec(HOUR, 60)]), top(null, [rec(HOUR, 70)], 'Someone else')]);
  assert.deepEqual(out.runs, []);
  for (const key of ['atlas', 'forge', 'quill', 'relay']) assert.deepEqual(out.agents[key], { tokens7d: 0, lastActivity: null });
});

test('the last 7 days only: older runs drop out, and an older request does not count', () => {
  const old = sub('s-lead', { agentType: 'forge', description: 'Old work' }, [rec(8 * DAY, 999)]);
  const long = { ...lead, records: [rec(8 * DAY, 5000), rec(HOUR, 10)] };
  const out = build([old, long]);
  assert.deepEqual(out.runs, []);
  assert.equal(out.agents.forge.tokens7d, 0);
  assert.equal(out.agents.forge.lastActivity, NOW - 8 * DAY, 'its last activity is still known');
  assert.equal(out.agents.atlas.tokens7d, 10);
});

test('runs are newest first, and an agent with no runs still has an entry', () => {
  const a = sub('s-lead', { agentType: 'forge', description: 'First' }, [rec(3 * HOUR, 1)]);
  const b = sub('s-lead', { agentType: 'quill', description: 'Second' }, [rec(2 * HOUR, 2)]);
  const c = top('relay', [rec(HOUR, 3)]);
  const out = build([a, c, b]);
  assert.deepEqual(out.runs.map(r => r.task ?? r.agent), ['relay', 'Second', 'First']);
  assert.deepEqual(Object.keys(out.agents), ['atlas', 'forge', 'quill', 'relay']);
});

test('with no roster there is no lead, no agent and no run', () => {
  const out = buildAgentWork({ transcripts: [lead], sessionNames: names, roster: { agents: [], jobs: {} }, crons, now: NOW });
  assert.deepEqual(out, { lead: null, leadModel: null, leadLast: null, leadOn: null, agents: {}, runs: [] });
});

test('leadOn: the model\'s whole id and Claude Code\'s version from the newest answer of the lead\'s own sessions, cleaned', () => {
  const on = (ago, model, version = '2.1.354') => ({ ...lead, answeredOn: { model, version, at: NOW - ago } });
  assert.equal(build([lead]).leadOn, null, 'no line with a model');
  assert.deepEqual(build([on(MIN, 'claude-opus-5-6')]).leadOn, { model: 'claude-opus-5-6', version: '2.1.354', at: NOW - MIN });
  for (const order of [[on(MIN, 'claude-opus-5-6'), on(HOUR, 'claude-fable-5-2')], [on(HOUR, 'claude-fable-5-2'), on(MIN, 'claude-opus-5-6')]]) assert.equal(build(order).leadOn.model, 'claude-opus-5-6');
  const run = { ...sub('s-lead', { agentType: 'forge', description: 'x' }, [rec(MIN, 1)]), answeredOn: { model: 'claude-haiku-5', version: '1.0', at: NOW } };
  assert.equal(build([lead, run]).leadOn, null, 'a run\'s is not the lead\'s');
  assert.equal(build([on(-MIN, 'claude-opus-5-6')]).leadOn.at, NOW, 'a minute ahead is now');
  assert.equal(build([on(-FUTURE_MAX_MS - 1, 'claude-opus-5-6')]).leadOn, null, 'further ahead is no time');
  assert.equal(build([on(MIN, 'x'.repeat(60))]).leadOn.model, `${'x'.repeat(39)}${String.fromCodePoint(0x2026)}`, 'cut at 40');
  assert.equal(build([on(MIN, `new${String.fromCodePoint(0x202e)} model${String.fromCharCode(10)}two`)]).leadOn.model, 'new model two');
  assert.equal(build([on(MIN, ' ')]).leadOn, null);
  for (const v of [null, 'latest', '2.1.354; x', '<b>2.1</b>', '2']) assert.equal(build([on(MIN, 'm', v)]).leadOn.version, null, String(v));
  assert.equal(build([on(MIN, 'm', '2.2.0-beta.1')]).leadOn.version, '2.2.0-beta.1');
});

test("a run's model is the family of its latest request; the lead's own session gives leadModel and leadLast", () => {
  const run = sub('s-lead', { agentType: 'forge', description: 'Switch models' }, [
    { ts: NOW - 50 * MIN, tokens: 10, model: 'claude-opus-5' },
    { ts: NOW - 40 * MIN, tokens: 10, model: 'claude-fable-5-2' },
    { ts: NOW - 45 * MIN, tokens: 10, model: 'claude-sonnet-4' }
  ]);
  const out = build([lead, run]);
  assert.equal(out.runs[0].model, 'fable', 'the latest request, not the last in the file');
  assert.equal(out.leadModel, 'opus');
  assert.equal(out.leadLast, NOW - 30 * MIN);
  const leadOnFable = { ...lead, records: [rec(2 * HOUR, 100), { ts: NOW - 10 * MIN, tokens: 1, model: 'claude-fable-5-2' }] };
  assert.equal(build([leadOnFable]).leadModel, 'fable');
  const twoLeadSessions = [{ ...leadOnFable, sessionId: 's-lead-new' }, { ...lead, sessionId: 's-lead-old' }];
  assert.equal(build(twoLeadSessions).leadModel, 'fable', 'the newest request across the lead\'s sessions, whichever file is read last');
  assert.equal(build(twoLeadSessions).leadLast, NOW - 10 * MIN);
  assert.equal(build([run]).leadModel, null, 'no lead session, no model');
  assert.equal(build([{ ...lead, records: [{ ts: NOW - MIN, tokens: 1, model: 'claude-mythos-1' }] }]).leadModel, 'other');
});

// Board b85ff845 (Ultron 11-19 N1): a lead request dated ahead of the clock was a time to
// come on the Now tab. Within the clocks' skew it is now; further ahead, no time at all.
test('b85ff845: the lead\'s last request is never in the future: within FUTURE_MAX_MS it is now, past it it is not read', () => {
  const ahead = ms => ({ ...lead, records: [rec(30 * MIN, 50), { ts: NOW + ms, tokens: 1, model: 'claude-fable-5-2' }] });
  assert.equal(FUTURE_MAX_MS, 5 * MIN);
  assert.equal(live.FUTURE_MAX_MS, FUTURE_MAX_MS, 'one bound for the live list and the lead');
  assert.deepEqual([build([ahead(MIN)]).leadLast, build([ahead(MIN)]).leadModel], [NOW, 'fable'], 'a minute ahead: now');
  assert.deepEqual([build([ahead(FUTURE_MAX_MS)]).leadLast, build([ahead(FUTURE_MAX_MS)]).leadModel], [NOW, 'fable'], 'the edge is read');
  assert.deepEqual([build([ahead(FUTURE_MAX_MS + 1)]).leadLast, build([ahead(FUTURE_MAX_MS + 1)]).leadModel], [NOW - 30 * MIN, 'opus'], 'past it: the request before');
  assert.deepEqual([build([ahead(365 * DAY)]).leadLast], [NOW - 30 * MIN]);
  const onlyAhead = { ...lead, records: [{ ts: NOW + DAY, tokens: 1, model: 'claude-opus-5' }] };
  assert.deepEqual([build([onlyAhead]).leadLast, build([onlyAhead]).leadModel], [null, null], 'nothing readable: none');
  // Two sessions: one a minute ahead (now) beats one ten minutes back; of two ahead, the
  // later-dated request gives the model, in either order of reading.
  assert.equal(build([{ ...ahead(MIN), sessionId: 's-a' }, { ...lead, sessionId: 's-b', records: [rec(10 * MIN, 1)] }]).leadLast, NOW);
  const sonnetLater = { ...lead, sessionId: 's-c', records: [{ ts: NOW + 2 * MIN, tokens: 1, model: 'claude-sonnet-4' }] };
  for (const order of [[{ ...ahead(MIN), sessionId: 's-a' }, sonnetLater], [sonnetLater, { ...ahead(MIN), sessionId: 's-a' }]])
    assert.deepEqual([build(order).leadLast, build(order).leadModel], [NOW, 'sonnet']);
});

// Ultron's 12-07 L6: past the lead's last request, a line dated further ahead than
// FUTURE_MAX_MS still set an agent's last activity, a run's start and last, and its tokens.
// Now it is no request anywhere in the views, as on the live list.
test('12-07 L6: a request dated past FUTURE_MAX_MS is no request: not an agent\'s activity, a run\'s times or tokens, or the lead\'s', () => {
  const far = { ts: NOW + FUTURE_MAX_MS + 1, tokens: 9000, model: 'claude-sonnet-4' };
  const edge = { ts: NOW + FUTURE_MAX_MS, tokens: 7, model: 'claude-opus-5' };
  const forge = sub('s-lead', { agentType: 'forge', description: 'Build the widget' }, [rec(90 * MIN, 1000), far]);
  const out = build([lead, forge]);
  assert.deepEqual(out.runs, [{ agent: 'forge', helper: false, direct: false, task: 'Build the widget', tokens: 1000, start: NOW - 90 * MIN, last: NOW - 90 * MIN, model: 'opus' }]);
  assert.deepEqual(out.agents.forge, { tokens7d: 1000, lastActivity: NOW - 90 * MIN });
  // Only the far line: no run at all, and nothing counted.
  const onlyFar = build([lead, sub('s-lead', { agentType: 'quill', description: 'x' }, [far])]);
  assert.deepEqual(onlyFar.runs, []);
  assert.deepEqual(onlyFar.agents.quill, { tokens7d: 0, lastActivity: null });
  // The lead's own session: its tokens and last activity leave the far line out too.
  const leadFar = build([{ ...lead, records: [...lead.records, far] }]);
  assert.deepEqual(leadFar.agents.atlas, { tokens7d: 150, lastActivity: NOW - 30 * MIN });
  // A --agent run, the same.
  const direct = build([lead, top('relay', [rec(20 * MIN, 5), far])]);
  assert.deepEqual([direct.runs[0].tokens, direct.runs[0].last, direct.runs[0].model], [5, NOW - 20 * MIN, 'opus']);
  // The edge is read, as on the live list.
  const atEdge = build([lead, sub('s-lead', { agentType: 'forge', description: 'y' }, [rec(10 * MIN, 1), edge])]);
  assert.deepEqual([atEdge.runs[0].tokens, atEdge.runs[0].last], [8, NOW + FUTURE_MAX_MS]);
});

test('a task line is one plain line: control and direction characters go, spaces close up, and it is cut at 120', () => {
  assert.equal(taskLine('  Build\u202e the\nwidget\t\u2066now\u0007 '), 'Build the widget now');
  assert.equal(taskLine('\u0085\u009f'), null);
  assert.equal(taskLine(42), null);
  const long = taskLine('word '.repeat(60));
  assert.equal([...long].length, 120);
  assert.ok(long.endsWith('…'));
  assert.equal(taskLine('Émoji 🙂 ok'), 'Émoji 🙂 ok');
});

test('a task line reaches the run cleaned', () => {
  const out = build([lead, sub('s-lead', { agentType: 'forge', description: 'Fix\u202ethe\n\nbuild' }, [rec(HOUR, 1)])]);
  // The direction mark between the two words goes with no gap (none was written there);
  // the two line breaks are one space.
  assert.equal(out.runs[0].task, 'Fixthe build');
});

// Board 5057beb8 (Ultron's 11-13 L1): the set is lib/hidden-chars.mjs's, not a list kept
// here. Built from code points, never typed characters.
test('a task line drops every hidden character of the one-line set: a line break becomes a space, the rest leave no gap', () => {
  const cp = c => String.fromCodePoint(c);
  // What the old list missed: zero-width space and joiner, the byte-order mark, a soft
  // hyphen, a tag character, a variation selector, the Arabic letter mark, the word
  // joiner, the Mongolian vowel separator.
  for (const c of [0x200b, 0x200d, 0xfeff, 0xad, 0xe0041, 0xfe0f, 0x61c, 0x2060, 0x180e]) {
    assert.equal(isHiddenCodePoint(c), true, `U+${c.toString(16)} is in the set`);
    assert.equal(taskLine(`co${cp(c)}operate`), 'cooperate', `U+${c.toString(16)} goes, no gap`);
  }
  // What breaks a line is a gap: C0, C1 (U+0085 is a line break to some readers), and
  // the line and paragraph separators.
  for (const c of [0x0a, 0x0d, 0x09, 0x1b, 0x85, 0x2028, 0x2029]) {
    assert.equal(taskLine(`line one${cp(c)}line two`), 'line one line two', `U+${c.toString(16)} is a space`);
  }
  // A lone surrogate (what a JSON escape of half a pair makes) goes too.
  assert.equal(taskLine(`a${String.fromCharCode(0xd800)}b`), 'ab');
  // Nothing of the set is left in any line, whatever went in.
  const all = [0x0a, 0x85, 0x2028, 0x200b, 0x202e, 0x2066, 0xe0041, 0xfe0f, 0xad].map(cp).join('x');
  assert.equal(hasHiddenChars(taskLine(`start ${all} end`)), false);
  assert.equal(taskLine(cp(0x200b) + cp(0xfeff)), null, 'only hidden characters: nothing is left');
  // An emoji built with a joiner loses the joiner, not its parts.
  assert.equal(taskLine(`${cp(0x1f469)}${cp(0x200d)}${cp(0x1f4bb)} ok`), `${cp(0x1f469)}${cp(0x1f4bb)} ok`);
});

// ---- agentHours: the transcripts' side of the OpenTelemetry cross-check (lib/otel.mjs) ----

const hours = (transcripts, extra = {}) => agentHours({ transcripts, sessionNames: names, roster, now: NOW, ...extra });
const hourOf = t => Math.floor(t / HOUR) * HOUR;

test('agentHours counts each agent by the hour by exactly the agent views\' rules', () => {
  const runs = [
    lead,
    sub('s-lead', { agentType: 'forge', description: 'Build' }, [rec(90 * MIN, 1000)]),
    sub('s-lead', { agentType: 'general-purpose', description: 'Help' }, [rec(70 * MIN, 300)]),
    sub('s-other', { agentType: 'general-purpose', description: 'Not ours' }, [rec(60 * MIN, 7000)]),
    sub('s-lead', null, [rec(60 * MIN, 9)]),
    top('quill', [rec(3 * HOUR, 40)]),
    top(null, [rec(3 * HOUR, 11)], 'Someone else')
  ];
  const out = hours(runs);
  const view = build(runs);
  // Every agent's 7-day total here is the agent views' own.
  for (const a of roster.agents) {
    const sum = Object.values(out.byAgent[a.key]).reduce((x, y) => x + y, 0);
    assert.equal(sum, view.agents[a.key].tokens7d, a.key);
  }
  assert.deepEqual(out.byAgent.forge, { [hourOf(NOW - 90 * MIN)]: 1000 });
  // 13:00 holds the helper's 300 (13:50) and the lead's own 100 (13:00); 14:00 the lead's 50.
  assert.deepEqual(out.byAgent.atlas, { [hourOf(NOW - 2 * HOUR)]: 400, [hourOf(NOW - 30 * MIN)]: 50 });
  assert.deepEqual(out.byAgent.relay, {});
  // `all` holds every Claude Code transcript, the ones the views leave out too.
  const all = Object.values(out.all).reduce((x, y) => x + y, 0);
  assert.equal(all, 150 + 1000 + 300 + 7000 + 9 + 40 + 11);
});

test('agentHours leaves Cowork out of `all`, and keeps only its window of hours', () => {
  const cowork = { ...top(null, [rec(HOUR, 500)]), surface: 'Cowork' };
  const old = top('quill', [rec(HOURS_KEPT * HOUR, 7), rec(10 * MIN, 5)]);
  const future = top('quill', [rec(-10 * MIN, 3)]);
  const out = hours([cowork, old, future]);
  assert.deepEqual(out.all, { [hourOf(NOW - 10 * MIN)]: 5 });
  assert.deepEqual(out.byAgent.quill, { [hourOf(NOW - 10 * MIN)]: 5 });
  // The oldest hour kept is HOURS_KEPT - 1 before the current one.
  const edge = top('quill', [rec(NOW - (hourOf(NOW) - (HOURS_KEPT - 1) * HOUR), 2)]);
  assert.equal(hours([edge]).byAgent.quill[hourOf(NOW) - (HOURS_KEPT - 1) * HOUR], 2);
});

test('agentHours with no roster has no agents, and still counts `all`', () => {
  const out = hours([top(null, [rec(HOUR, 8)])], { roster: { agents: [] } });
  assert.deepEqual(out.byAgent, {});
  assert.deepEqual(out.all, { [hourOf(NOW - HOUR)]: 8 });
});
