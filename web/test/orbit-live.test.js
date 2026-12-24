// The live agents panel's logic (src/lib/orbit/live.js). Every agent, run and
// figure is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { liveRows, liveSummary, duration, quietWords, QUIET_MS, UNNAMED_SESSION, RUN_KINDS, KIND_MARKS, runKind, runKinds, kindLine, heldWords } from '../src/lib/orbit/live.js';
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
    key: 'abc', id: 'abc', stoppable: false, bell: true, agent: 'forge', name: 'Forge', kind: null, task: 'Build the widget', running: '12 min',
    model: 'Opus', tokens: '58K tokens', session: 'in Atlas', quiet: null, ok: false, answered: false
  });
});

test('a helper type, an unnamed session, a direct run and a missing brief each say so', () => {
  const rows = liveRows({ live: { runs: [
    run({ id: 'h', agent: null, type: 'general-purpose', session: null, task: null }),
    run({ id: 'd', agent: 'atlas', type: 'atlas', direct: true, session: null, task: null, model: 'mystery' })
  ] }, roster, now: NOW });
  assert.deepEqual([rows[0].name, rows[0].session, rows[0].task, rows[0].agent.index], ['general-purpose', `in ${UNNAMED_SESSION}`, NO_BRIEF, -1]);
  assert.deepEqual([rows[1].name, rows[1].session, rows[1].task, rows[1].model], ['Atlas', DIRECT_RUN.toLowerCase(), DIRECT_RUN, null]);
  assert.deepEqual(rows.map(r => r.bell), [false, false], 'no bell on a helper or on the lead');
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

// ---- builds and reviews (board 4a8037e0; the kinds are the server's, board 1defcada) ----

const crew = { agents: [{ key: 'atlas', name: 'Atlas' }, { key: 'forge', name: 'Forge' }, { key: 'quill', name: 'Quill' }, { key: 'judge', name: 'Judge' }] };
// Nothing stopped on a card (the 12-21 slice's `held`).
const NO_HELD = { build: 0, review: 0, since: null, names: { build: [], review: [] } };
const kinded = () => ({ runs: [
  run({ id: 'f1', agent: 'forge', kind: 'build', start: NOW - 30 * MIN }),
  run({ id: 'q1', agent: 'quill', kind: 'build', start: NOW - 5 * MIN }),
  run({ id: 'f2', agent: 'forge', kind: 'build', start: NOW - 50 * MIN }),
  run({ id: 'j1', agent: 'judge', kind: 'review', start: NOW - 8 * MIN }),
  run({ id: 'h1', agent: null, type: 'Explore', kind: 'other', start: NOW - 2 * MIN })
], more: 0 });

test('a run\'s kind is the server\'s word, one of three; anything else is no kind', () => {
  assert.deepEqual(RUN_KINDS, ['build', 'review', 'other']);
  for (const k of RUN_KINDS) assert.equal(runKind({ kind: k }), k);
  for (const v of [undefined, null, '', 'BUILD', 'builds', 1, true, {}, ['build']]) assert.equal(runKind({ kind: v }), null, String(v));
  assert.equal(runKind(null), null);
  assert.deepEqual(KIND_MARKS, { build: 'Build', review: 'Review' });
});

test('the Now tab marks a build and a review beside the name; any other run, and a server with no kinds, gets no mark', () => {
  const rows = liveRows({ live: { runs: [
    run({ id: 'b', kind: 'build' }), run({ id: 'r', kind: 'review' }), run({ id: 'o', kind: 'other' }), run({ id: 'n' }), run({ id: 'x', kind: 'Build' })
  ] }, roster, now: NOW });
  assert.deepEqual(rows.map(r => r.kind), ['Build', 'Review', null, null, null]);
});

test('runs counted by kind, with who builds and who reviews, each name once and the newest start first', () => {
  const k = runKinds(kinded(), crew);
  assert.deepEqual(k, { known: true, build: 3, review: 1, other: 1, names: { build: ['Quill', 'Forge'], review: ['Judge'] }, held: NO_HELD });
  // An agent the roster doesn't know goes by its key; a run with no agent by its type.
  const odd = runKinds({ runs: [run({ agent: 'ghost', kind: 'build' }), run({ agent: null, type: 'Plan', kind: 'review', start: NOW - 60 * MIN })] }, crew);
  assert.deepEqual(odd.names, { build: ['ghost'], review: ['Plan'] });
  // A row with no start is not drawn (liveRows), so it is not counted either.
  assert.equal(runKinds({ runs: [run({ kind: 'build' }), run({ kind: 'build', start: null })] }, crew).build, 1);
});

test('the kinds are not known while a row has none (an older server) or the list is cut; nothing running is known', () => {
  assert.equal(runKinds(null, crew), null);
  assert.equal(runKinds({ runs: 'nope' }, crew), null);
  const old = runKinds({ runs: [run({ kind: 'build' }), run({ id: 'n' })] }, crew);
  assert.equal(old.known, false);
  assert.equal(old.build, 0, 'no partial count');
  const firstUnknown = runKinds({ runs: [run({ id: 'n', start: NOW - MIN }), run({ kind: 'build' })] }, crew);
  assert.equal(firstUnknown.known, false, 'whichever row lacks it');
  const cut = runKinds({ ...kinded(), more: 2 }, crew);
  assert.equal(cut.known, false);
  assert.equal(cut.build, 0);
  assert.equal(runKinds({ ...kinded(), more: 0 }, crew).known, true);
  assert.equal(runKinds({ ...kinded(), more: 'x' }, crew).known, true, 'a more that is no number cuts nothing');
  assert.deepEqual(runKinds({ runs: [], more: 0 }, crew), { known: true, build: 0, review: 0, other: 0, names: { build: [], review: [] }, held: NO_HELD });
  assert.deepEqual(old.held, NO_HELD, 'not known holds nothing');
});

// ---- a build or review stopped on an approval card (board 4a8037e0, the 12-21 slice) ----

const wait =(row, ago) => ({ who: 'Atlas', run: null, tool: 'Bash', since: NOW - ago, row, chat: true });

test('runs stopped on a card are counted by kind, the oldest card kept, per agent and in all', () => {
  const k = runKinds(kinded(), crew, [wait('f2', 40 * MIN), wait('f1', 10 * MIN), wait('f1', 25 * MIN), wait('j1', 5 * MIN), wait('h1', 90 * MIN), wait(null, 120 * MIN), wait('gone', 200 * MIN)]);
  assert.equal(k.held.build, 2, 'two of Forge\'s runs; the helper, the lead\'s own card and a run that left are not counted');
  assert.equal(k.held.review, 1);
  assert.equal(k.held.since, NOW - 40 * MIN, 'the oldest card of a build or review, not the helper\'s');
  assert.deepEqual(k.held.names, { build: [{ name: 'Forge', since: NOW - 40 * MIN }], review: [{ name: 'Judge', since: NOW - 5 * MIN }] });
  // Order of the waits does not matter; the oldest still wins per run and per agent.
  const flipped = runKinds(kinded(), crew, [wait('f1', 10 * MIN), wait('f2', 40 * MIN), wait('f1', 25 * MIN)]);
  assert.deepEqual(flipped.held.names.build, [{ name: 'Forge', since: NOW - 40 * MIN }]);
  assert.equal(flipped.held.since, NOW - 40 * MIN);
  // No waits, waits that are no list, and waits with no row or no time hold nothing.
  for (const w of [undefined, [], 'nope', [wait('', MIN)], [{ row: 'f1', since: 'x' }], [null]]) assert.deepEqual(runKinds(kinded(), crew, w).held, NO_HELD, JSON.stringify(w));
  // A run with no id is matched by no card, not even one whose row is null (the lead's own).
  assert.deepEqual(runKinds({ runs: [run({ id: null, kind: 'build' }), run({ id: undefined, kind: 'build' })] }, crew, [wait(null, MIN), { since: NOW - MIN }]).held, NO_HELD);
  // One run with two cards: the older one counts, whichever comes last.
  for (const w of [[wait('q1', 30 * MIN), wait('q1', 2 * MIN)], [wait('q1', 2 * MIN), wait('q1', 30 * MIN)]]) {
    assert.deepEqual(runKinds(kinded(), crew, w).held.names.build, [{ name: 'Quill', since: NOW - 30 * MIN }]);
  }
  // A cut list is not known: nothing is said held either.
  assert.deepEqual(runKinds({ ...kinded(), more: 1 }, crew, [wait('f1', MIN)]).held, NO_HELD);
});

test('the band says a build or review is waiting on your OK, how long from the oldest card', () => {
  const one = { runs: [run({ id: 'b1', kind: 'build' })] };
  assert.equal(kindLine(runKinds(one, crew, [wait('b1', 40 * MIN)]), NOW), '1 build, waiting on your OK 40 min');
  const two = { runs: [run({ id: 'b1', kind: 'build' }), run({ id: 'b2', agent: 'quill', kind: 'build' })] };
  assert.equal(kindLine(runKinds(two, crew, [wait('b1', 40 * MIN), wait('b2', 3 * MIN)]), NOW), '2 builds, both waiting on your OK 40 min');
  assert.equal(kindLine(runKinds(two, crew, [wait('b2', 65 * MIN)]), NOW), '2 builds, 1 waiting on your OK 1 h 05 min');
  assert.equal(kindLine(runKinds(kinded(), crew, [wait('f1', 12 * MIN), wait('q1', MIN), wait('f2', MIN), wait('j1', 2 * MIN)]), NOW), '3 builds, 1 review, all waiting on your OK 12 min');
  assert.equal(kindLine(runKinds(kinded(), crew, [wait('j1', 2 * MIN)]), NOW), '3 builds, 1 review, 1 waiting on your OK 2 min');
  assert.equal(kindLine(runKinds(kinded(), crew, [wait('h1', 2 * MIN)]), NOW), '3 builds, 1 review', 'a helper on a card is not a build');
  assert.equal(kindLine(runKinds(one, crew, [wait('b1', 40 * MIN)])), '1 build', 'no clock, no wait words');
  assert.equal(heldWords(runKinds(one, crew, [wait('b1', 40 * MIN)]), NOW), 'waiting on your OK 40 min');
  assert.equal(heldWords(runKinds(one, crew), NOW), null);
  assert.equal(heldWords(null, NOW), null);
  assert.equal(heldWords({ known: false, held: { build: 1, review: 0, since: NOW } }, NOW), null);
  // The Now tab's subtitle counts as before: the rows themselves say which waits.
  assert.equal(liveSummary(one, crew), '1 running: 1 build');
});

test('the band draws a held build amber: the chip\'s dot and the Running row\'s dot and words', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/orbit/orbit.css', import.meta.url)), 'utf8');
  assert.match(css, /\n\.o-tone-warn \.o-hchip-dot \{ background: var\(--amber\); \}/);
  assert.match(css, /\n\.o-health-row\.o-tone-warn \.o-health-state \{ color: var\(--amber\); \}/);
  const band = readFileSync(fileURLToPath(new URL('../src/orbit/Now.jsx', import.meta.url)), 'utf8');
  assert.ok(band.includes('o-now-chip o-tone-${chip.tone}') && band.includes('o-health-row o-tone-${r.tone}'), 'both take the tone as a class');
});

test('the band\'s words: builds first, reviews when there are any, other runs left to the Now tab', () => {
  const words = (build, review, other = 0) => kindLine({ known: true, build, review, other, names: { build: [], review: [] } });
  assert.equal(words(2, 1), '2 builds, 1 review');
  assert.equal(words(1, 0, 4), '1 build');
  assert.equal(words(0, 2), 'no builds, 2 reviews');
  assert.equal(words(0, 0, 3), 'no builds');
  assert.equal(kindLine({ known: false, build: 0, review: 0, other: 0 }), null);
  assert.equal(kindLine(null), null);
  assert.equal(kindLine(runKinds(kinded(), crew)), '3 builds, 1 review');
});

test('the Now tab\'s subtitle says what the runs are when the server says it', () => {
  assert.equal(liveSummary(kinded(), crew), '5 running: 3 builds, 1 review, 1 other');
  assert.equal(liveSummary({ runs: [run({ kind: 'review' })], more: 0 }, crew), '1 running: 1 review');
  assert.equal(liveSummary({ runs: [run({ kind: 'other' }), run({ kind: 'other' })] }, crew), '2 running: 2 others');
  assert.equal(liveSummary({ runs: [run({ kind: 'build' }), run()], more: 0 }, crew), '2 running', 'an older server: as before');
  assert.equal(liveSummary({ ...kinded(), more: 3 }, crew), '8 running, 5 shown', 'a cut list: no kinds');
  assert.equal(liveSummary({ runs: [], more: 0 }, crew), 'none running');
});

test('the Now tab draws the mark beside the name, the card passes the roster to the subtitle, and the mark has its style', () => {
  const live = readFileSync(fileURLToPath(new URL('../src/orbit/Live.jsx', import.meta.url)), 'utf8');
  assert.ok(live.includes('<b className="o-live-name">{r.name}</b>\n                  {r.kind && <span className="o-live-kind">{r.kind}</span>}'));
  const agents = readFileSync(fileURLToPath(new URL('../src/orbit/Agents.jsx', import.meta.url)), 'utf8');
  assert.ok(agents.includes('`${liveSummary(live, roster)} · each minute`'));
  const css = readFileSync(fileURLToPath(new URL('../src/orbit/orbit.css', import.meta.url)), 'utf8');
  assert.match(css, /\.o-live-kind \{[^}]*background: var\(--chip-soft\); color: var\(--heading\); \}/);
});
