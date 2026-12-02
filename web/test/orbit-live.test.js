// The live agents panel's logic (src/lib/orbit/live.js). Every agent, run and
// figure is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { liveRows, liveSummary, duration, quietWords, QUIET_MS, UNNAMED_SESSION } from '../src/lib/orbit/live.js';
import { DIRECT_RUN, NO_BRIEF } from '../src/lib/orbit/agents.js';

const MIN = 60e3;
const NOW = new Date(2026, 9, 21, 15, 0).getTime();
const roster = { agents: [{ key: 'atlas', name: 'Atlas' }, { key: 'forge', name: 'Forge' }] };
const run = extra => ({ id: 'abc', agent: 'forge', type: 'forge', direct: false, task: 'Build the widget', session: 'Atlas', start: NOW - 12 * MIN, last: NOW - 10e3, tokens: 58_000, model: 'opus', ...extra });

test('duration reads as seconds, minutes, then hours and minutes', () => {
  assert.equal(duration(40e3), '40 s');
  assert.equal(duration(12 * MIN), '12 min');
  assert.equal(duration(65 * MIN), '1 h 05 min');
  assert.equal(duration(-5), '0 s');
});

test('a roster agent shows its name, brief line, time running, model, tokens and session', () => {
  const [row] = liveRows({ live: { runs: [run()] }, roster, now: NOW });
  assert.deepEqual({ ...row, agent: row.agent.key }, {
    key: 'abc', id: 'abc', stoppable: false, agent: 'forge', name: 'Forge', task: 'Build the widget', running: '12 min',
    model: 'Opus', tokens: '58K tokens', session: 'in Atlas', quiet: null, ok: false
  });
});

test('a helper type, an unnamed session, a direct run and a missing brief each say so', () => {
  const rows = liveRows({ live: { runs: [
    run({ id: 'h', agent: null, type: 'general-purpose', session: null, task: null }),
    run({ id: 'd', agent: 'atlas', type: 'atlas', direct: true, session: null, task: null, model: 'mystery' })
  ] }, roster, now: NOW });
  assert.deepEqual([rows[0].name, rows[0].session, rows[0].task, rows[0].agent.index], ['general-purpose', `in ${UNNAMED_SESSION}`, NO_BRIEF, -1]);
  assert.deepEqual([rows[1].name, rows[1].session, rows[1].task, rows[1].model], ['Atlas', DIRECT_RUN.toLowerCase(), DIRECT_RUN, null]);
});

test('a run silent for two minutes or more is marked quiet', () => {
  const [fresh, quiet] = liveRows({ live: { runs: [run({ id: 'a', last: NOW - QUIET_MS + 1000 }), run({ id: 'b', last: NOW - 6 * MIN })] }, roster, now: NOW });
  assert.equal(fresh.quiet, null);
  assert.equal(quiet.quiet, 'quiet 6 min');
});

test('a run waiting on its own background commands says so, counted from its last line, not "quiet" (board 0929e4a8)', () => {
  const rows = liveRows({ live: { runs: [
    run({ id: 'one', last: NOW - 12 * MIN, background: 1 }),
    run({ id: 'two', last: NOW - 65 * MIN, background: 2 }),
    run({ id: 'fresh', last: NOW - QUIET_MS + 1000, background: 1 }),
    run({ id: 'none', last: NOW - 6 * MIN, background: 0 }),
    run({ id: 'odd', last: NOW - 6 * MIN, background: 1.5 }),
    run({ id: 'text', last: NOW - 6 * MIN, background: '2' })
  ] }, roster, now: NOW });
  assert.deepEqual(rows.map(r => r.quiet), [
    'waiting on a command 12 min', 'waiting on 2 commands 1 h 05 min', null, 'quiet 6 min', 'quiet 6 min', 'quiet 6 min'
  ]);
  // A run with no last line counts from its start, as a quiet one does.
  const [noLast] = liveRows({ live: { runs: [run({ last: null, start: NOW - 20 * MIN, background: 1 })] }, roster, now: NOW });
  assert.equal(noLast.quiet, 'waiting on a command 20 min');
});

test('quietWords: the boundary is QUIET_MS, and nothing that is not a count reads as waiting', () => {
  assert.equal(quietWords(1, QUIET_MS - 1), null);
  assert.equal(quietWords(1, QUIET_MS), 'waiting on a command 2 min');
  assert.equal(quietWords(undefined, QUIET_MS), 'quiet 2 min');
  for (const v of [null, -1, NaN, Infinity, true, {}]) assert.equal(quietWords(v, 3 * MIN), 'quiet 3 min', String(v));
  assert.equal(quietWords(3, NaN), null);
});

test('the Now tab draws the row\'s mark in its chip, so the waiting words show where "quiet" did', () => {
  const jsx = readFileSync(fileURLToPath(new URL('../src/orbit/Live.jsx', import.meta.url)), 'utf8');
  assert.ok(jsx.includes('{r.quiet && <span className={r.ok ? \'o-live-quiet o-live-ok\' : \'o-live-quiet\'}>{r.quiet}</span>}'));
  // The meta line's pieces each move as one, so the longer chip doesn't strand "in".
  assert.ok(jsx.includes('<span className="o-live-piece">{piece}</span>'));
  const css = readFileSync(fileURLToPath(new URL('../src/orbit/orbit.css', import.meta.url)), 'utf8');
  assert.match(css, /\.o-live-piece \{ display: inline-block; max-width: 100%; \}/);
  assert.match(css, /\.o-live-quiet \{ display: inline-block; max-width: calc\(100% - 8px\); margin-left: 8px;/);
});

test('the summary counts the runs, and says when the list leaves some out', () => {
  assert.equal(liveSummary(null), 'none running');
  assert.equal(liveSummary({ runs: [] , more: 0 }), 'none running');
  assert.equal(liveSummary({ runs: [run()], more: 0 }), '1 running');
  assert.equal(liveSummary({ runs: [run(), run()], more: 3 }), '5 running, 2 shown');
});

test('rows without a start time, or a block that is not a list, give nothing', () => {
  assert.deepEqual(liveRows({ live: { runs: [run({ start: null })] }, roster, now: NOW }), []);
  assert.deepEqual(liveRows({ live: { runs: 'nope' }, roster, now: NOW }), []);
  assert.deepEqual(liveRows({ live: undefined, roster, now: NOW }), []);
});
