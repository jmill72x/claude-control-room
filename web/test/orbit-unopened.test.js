// A shorter Overview (src/lib/orbit/unopened.js, src/orbit/Unopened.jsx, useUnopened.js;
// docs/readme/a-shorter-overview.md): which panels fold, since when, and what brings one out. Every count
// and name here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agentsRed, ARRIVE_MS, cleanUsedDays, createUnopened, FOLD_DAYS, FOLDS, lineWords, OPEN_KEY, scheduleRed, sinceWords, TAPS_KEY, tryNew, unopened, UNOPENED_ON, VISIT_MS } from '../src/lib/orbit/unopened.js';
import { PANEL_MARKS, USED_NAMES } from '../src/lib/orbit/used.js';
import { FOLD_KEYS } from '../src/lib/orbit/home.js';
import { READY_LOW } from '../src/lib/orbit/ready.js';
import { createTally } from '../src/lib/orbit/used.js';
import { LOW_UNDER } from '../../server/lib/ready.mjs';
import { createCache } from '../../server/cache.mjs';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const pad = n => String(n).padStart(2, '0');
const dayOf = n => { const d = new Date(Date.UTC(2031, 4, n)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
// `n` days from 2031-05-01 on, each with a look at the Overview; `taps` { day of May: [panels] }.
const body = (n, taps = {}, names = [...USED_NAMES]) => ({ names, days: Array.from({ length: n }, (_, i) => ({ day: dayOf(i + 1), counts: { overview: 2, needs: 1, ...Object.fromEntries((taps[i + 1] ?? []).map(k => [k, 1])) } })) });
const plan = (n, { taps, today = dayOf(n + 1), mine, names } = {}) => unopened(cleanUsedDays(body(n, taps, names)), today, mine);
const ALL = ['tryonce', 'schedule', 'agents'];

// ---- which panels fold ----

test('thirteen days fold nothing; fourteen with zeros fold what may fold, since the first of them', () => {
  assert.equal(FOLD_DAYS, 14);
  for (let n = 0; n < 14; n++) assert.equal(plan(n), null, `${n} days`);
  assert.deepEqual(plan(14), { since: '2031-05-01', keys: ALL });
  assert.deepEqual(plan(20), { since: '2031-05-07', keys: ALL }, 'the last fourteen of them');
  // Today is not over: thirteen days and today are not fourteen.
  assert.equal(plan(14, { today: dayOf(14) }), null);
  assert.deepEqual(plan(15, { today: dayOf(15) }), { since: '2031-05-01', keys: ALL });
});

test('a tap keeps its panel out for the next fourteen days, and it folds again after them', () => {
  assert.deepEqual(plan(14, { taps: { 1: ['agents'] } }).keys, ['tryonce', 'schedule'], 'on the first of them');
  assert.deepEqual(plan(14, { taps: { 14: ['schedule'] } }).keys, ['tryonce', 'agents']);
  assert.deepEqual(plan(15, { taps: { 15: ['schedule'] }, today: dayOf(15) }).keys, ['tryonce', 'agents'], 'today');
  for (let n = 5; n < 19; n++) if (n >= 14) assert.ok(!plan(n, { taps: { 5: ['agents'] } }).keys.includes('agents'), `${n} days`);
  assert.ok(plan(19, { taps: { 5: ['agents'] } }).keys.includes('agents'), 'the fifteenth day after');
  assert.equal(plan(14, { taps: { 3: ALL } }), null, 'nothing left to fold, no line');
  // A tap made on this device counts before the count has it, unless its day is later than today.
  assert.deepEqual(plan(14, { mine: { agents: dayOf(15) } }).keys, ['tryonce', 'schedule']);
  assert.deepEqual(plan(20, { mine: { agents: dayOf(6) } }).keys, ALL, 'before the fourteen');
  assert.deepEqual(plan(14, { mine: { agents: '2039-01-01' } }).keys, ALL);
});

test('days without JarvisOS are not held against a panel', () => {
  const b = body(14);
  b.days = b.days.map((d, i) => (i > 6 ? { ...d, day: dayOf(i + 11) } : d));
  assert.deepEqual(unopened(cleanUsedDays(b), dayOf(30)), { since: '2031-05-01', keys: ALL });
  b.days.pop();
  assert.equal(unopened(cleanUsedDays(b), dayOf(30)), null);
});

test('only days on which he opened the Overview count toward the fourteen', () => {
  // Fourteen days in the Chat alone: he never had the panels before him.
  const chat = body(28);
  for (const d of chat.days.slice(5, 19)) d.counts = { chat: 4 };
  chat.days.length = 19;
  assert.equal(unopened(cleanUsedDays(chat), dayOf(20)), null, 'five looks in nineteen days');
  const later = body(28);
  for (const d of later.days.slice(5, 19)) d.counts = { chat: 4 };
  assert.deepEqual(unopened(cleanUsedDays(later), dayOf(29)), { since: '2031-05-01', keys: ALL }, 'five before and nine after');
  later.days[3].counts.overview = 0;
  assert.equal(unopened(cleanUsedDays(later), dayOf(29)), null, 'thirteen of them');
  // A tap counts on whichever day it was made.
  later.days[3].counts.overview = 1;
  later.days[10].counts.agents = 1;
  assert.deepEqual(unopened(cleanUsedDays(later), dayOf(29)).keys, ['tryonce', 'schedule']);
  // A count that has no such name folds nothing.
  assert.equal(unopened(cleanUsedDays({ names: [...USED_NAMES], days: body(20).days.map(d => ({ ...d, counts: { needs: 1 } })) }), dayOf(21)), null);
});

test('the count has the Overview for every way he gets there', () => {
  const ways = { 'the Home Screen, no address': '', 'its address': '#overview', 'an address nobody knows': '#/', 'a reminder\'s notification': '#reminder/0123456789abcdef', 'On the desk': '#stand' };
  for (const [way, hash] of Object.entries(ways)) {
    const sent = [];
    const tally = createTally({ send: async b => { sent.push(b.counts); } });
    tally.open(hash, { again: true });
    tally.flush({ last: true });
    assert.deepEqual(sent, [{ overview: 1 }], way);
  }
  // Without a tap: the page counts where it stands as it starts, as he comes back to it, and as the address changes.
  const js = src('orbit/used.js');
  assert.match(js, /const here = again => \{ if \(shown\(\)\) tally\.open\(window\.location\.hash, \{ again \}\); \};\n\s*here\(true\);\n\s*window\.addEventListener\('hashchange', \(\) => here\(false\)\);/);
  assert.match(js, /'visibilitychange', \(\) => \{ if \(shown\(\)\) here\(true\);/);
});

test('a clock set back, a count that is none, or a name the server does not count: as today', () => {
  assert.equal(plan(20, { today: dayOf(12) }), null);
  assert.equal(plan(20, { today: dayOf(19) }), null, 'by one day too');
  assert.deepEqual(plan(14, { names: ['overview', 'agents'] }).keys, ['agents']);
  assert.equal(plan(14, { names: ['overview', 'chat'] }), null);
  const day = { day: dayOf(1), counts: {} };
  for (const bad of [null, undefined, 7, 'x', [], {}, { names: [] }, { days: [] }, { names: 'x', days: [] }, { names: [], days: [null] }, { names: [], days: [{ day: 'May 1', counts: {} }] }, { names: [], days: [{ day: dayOf(1) }] }, { names: [], days: [day, day] }]) assert.equal(cleanUsedDays(bad), null, JSON.stringify(bad));
  assert.equal(unopened(null, dayOf(15)), null);
  const mixed = body(14);
  mixed.days.reverse();
  assert.equal(unopened(cleanUsedDays(mixed), dayOf(15)).since, '2031-05-01', 'in any order');
});

test('what may fold is counted, and nothing that is read, asks or warns is on the list', () => {
  assert.deepEqual(FOLDS.map(([k]) => k), ALL);
  assert.ok(Object.isFrozen(FOLDS) && FOLDS.every(Object.isFrozen));
  for (const [key] of FOLDS) assert.ok(PANEL_MARKS.some(([name]) => name === key), key);
  for (const never of ['needs', 'headsup', 'loops', 'morning', 'desks', 'usage']) assert.ok(!ALL.includes(never));
  // Every other part of the Overview is drawn as it was, by no word of the fold.
  const page = src('orbit/Overview.jsx');
  assert.deepEqual([...page.matchAll(/own\('(\w+)'\)/g)].map(m => m[1]).sort(), [...ALL].sort());
  assert.match(page, /homeSections\([^\n]*\n\s*<Unopened fold=\{fold\} panels=\{panels\} [^\n]*\/>\n\s*<RunbookFoot \/>/, 'the last thing but the run sheet\'s link');
});

test('the line, word for word', () => {
  const p = keys => ({ since: '2026-12-24', keys });
  assert.equal(lineWords(p(ALL), false), "3 more you haven't opened since Dec 24: New things to try, Today's schedule and Agents. Show them.");
  assert.equal(lineWords(p(['schedule', 'agents']), false), "2 more you haven't opened since Dec 24: Today's schedule and Agents. Show them.");
  assert.equal(lineWords(p(['agents']), false), "1 more you haven't opened since Dec 24: Agents. Show it.");
  assert.equal(lineWords(p(ALL), true), "Below: 3 you haven't opened since Dec 24. Fold them.");
  assert.equal(lineWords(p(['agents']), true), "Below: 1 you haven't opened since Dec 24. Fold it.");
  assert.deepEqual(['2027-01-07', '2027-09-30'].map(sinceWords), ['Jan 7', 'Sep 30']);
});

// ---- red or new ----

const NOW = new Date(2031, 4, 20, 15, 0).getTime();
const AT9 = new Date(2031, 4, 20, 9, 0).getTime();
const ok = data => ({ status: 'ok', data, error: null });

test('Today\'s schedule: a missed run, jobs that can\'t be read, a repair that did not hold', () => {
  const see = (more = {}, cron = {}) => scheduleRed({ crons: ok([{ label: 'kiln', dueAt: [AT9], lastRunAt: AT9 + 1000, ok: true, ...cron }]), jobs: {}, loops: { status: 'on' }, now: NOW, ...more });
  assert.equal(see(), false);
  assert.equal(see({}, { lastRunAt: AT9 - 9e6, ok: false }), true);
  assert.equal(see({}, { lastRunAt: AT9 - 9e6, ok: true }), false, 'late, and nothing failed');
  assert.equal(see({ crons: { status: 'stale', data: [], error: 'no answer' } }), true);
  assert.equal(see({ crons: { status: 'stale', data: [], error: null } }), true, 'old, with no error: its reader hangs');
  assert.equal(see({ crons: { status: 'unavailable', data: null, error: 'no answer' } }), true, 'the first reading failed');
  for (const crons of [undefined, { status: 'unavailable', data: null, error: null }]) assert.equal(see({ crons }), false, 'not read yet');
  const closed = outcome => ({ status: 'on', recent: [{ name: 'Kiln', outcome, at: NOW - 1e6 }] });
  assert.equal(see({ loops: closed('escalated') }), true);
  assert.equal(see({ loops: closed('healed') }), false);
  assert.equal(see({ loops: undefined }), false);
});

test('a reading that is old because its reader hangs is red, by the server\'s own answer', () => {
  const cache = createCache();
  const see = key => { const env = cache.get(key, Date.now() + 90 * 864e5); return [env.status, env.error, scheduleRed({ crons: env, jobs: {}, loops: undefined, now: NOW })]; };
  assert.deepEqual(see('crons').slice(1), [null, false], 'never read');
  cache.set('crons', []);
  assert.deepEqual(see('crons'), ['stale', null, true]);
});

test('New things to try: one that was added in the fourteen days', () => {
  const rows = [{ id: 'kite', since: '2031-05-06' }, { id: 'reed', since: '2031-04-01' }];
  const view = { rows: [{ id: 'kite' }] };
  assert.equal(tryNew(view, '2031-05-07', rows), false);
  assert.equal(tryNew(view, '2031-05-06', rows), true);
  assert.equal(tryNew({ rows: [{ id: 'reed' }] }, '2031-05-06', rows), false, 'only what he would see');
  assert.equal(tryNew(null, '2031-05-01', rows), false);
});

test('Agents: a card that waits, the line why nothing starts, a tap that is coming, a build that waits on his yes', () => {
  const list = (row = null, plan = { undo: false }) => ({ plan, rows: row ? [{ yes: false, no: false, pending: null, ...row }] : [] });
  const see = (more = {}) => agentsRed({ sessions: ok({}), waits: [], next: { tone: 'idle' }, coming: { problem: null }, comingLine: null, ready: { problem: null, data: { start: 2 } }, list: null, ...more });
  assert.equal(see(), false);
  assert.equal(see({ sessions: undefined }), false, 'not read yet');
  assert.doesNotMatch(src('orbit/Unopened.jsx'), /envelopeOf/, 'which has words for what was never sent');
  assert.equal(see({ list: list({}) }), false, 'builds that are ready by themselves');
  // The list ran low: its notification opens the Overview. Off, or never used, there is no list.
  assert.equal(READY_LOW, LOW_UNDER);
  for (const [start, low] of [[0, true], [1, true], [2, false], [5, false]]) {
    const ready = { problem: null, data: { start } };
    assert.equal(see({ ready, list: list() }), low, `${start} ready`);
    assert.equal(see({ ready, list: null }), false, `${start} ready, and no list`);
  }
  assert.equal(see({ ready: { problem: null, data: null } }), false, 'off');
  // Old with no error, and a folder of transcripts that can't be listed. A file that can't be read is said in the panel alone.
  assert.equal(see({ sessions: { status: 'stale', data: {}, error: null } }), true);
  assert.equal(see({ sessions: ok({ unavailableRoots: ['r1'], unreadablePaths: [] }) }), true);
  assert.equal(see({ sessions: ok({ unavailableRoots: [], unreadablePaths: ['p1'] }) }), false);
  assert.equal(see({ sessions: ok(null) }), false);
  const red = {
    sessions: { status: 'stale', data: {}, error: 'no answer' }, waits: [{ since: 1 }], next: { tone: 'warn' }, comingLine: { key: 'x' }, coming: { problem: 'x' }, ready: { problem: 'x' }
  };
  for (const [k, v] of Object.entries(red)) assert.equal(see({ [k]: v }), true, k);
  assert.equal(see({ waits: [{ since: 1, answer: { state: 'sent' } }] }), false, 'answered');
  for (const row of [{ yes: true }, { pending: { undo: true } }]) assert.equal(see({ list: list(row) }), true);
  assert.equal(see({ list: list(null, { undo: true }) }), true);
});

// ---- the keeper ----

const rig = ({ days = 14, taps, kept = {}, on, today = days + 1 } = {}) => {
  const w = { answer: body(days, taps), now: new Date(2031, 4, today, 12).getTime(), asked: 0, kept: new Map(Object.entries(kept)), wait: null, told: 0, timers: new Map() };
  w.desk = createUnopened({
    read: async () => { w.asked += 1; const a = w.answer; if (w.wait) await w.wait; if (a instanceof Error) throw a; return a; },
    store: () => ({ getItem: k => w.kept.get(k) ?? null, setItem: (k, v) => { w.kept.set(k, v); } }),
    setTimer: (fn, ms) => { const id = Symbol('t'); w.timers.set(id, { fn, ms }); return id; }, clearTimer: id => { w.timers.delete(id); },
    onState: () => { w.told += 1; }, now: () => w.now, ...(on === undefined ? {} : { on })
  });
  w.keys = () => { const { plan: p, out } = w.desk.get(); return (p?.keys ?? []).filter(k => !out.includes(k)); };
  return w;
};
const refused = status => Object.assign(new Error('no'), { status });

test('he comes to the Overview: the count is read and the panels fold; known already, they fold at once', async () => {
  const w = rig();
  assert.deepEqual(w.keys(), []);
  await w.desk.arrive();
  assert.deepEqual(w.keys(), ALL);
  w.desk.leave();
  w.wait = new Promise(() => {});
  w.desk.arrive();
  assert.deepEqual(w.keys(), ALL, 'before the new answer');
  assert.equal(w.told, 1, 'and nothing was drawn anew for the same answer');
});

test('nothing goes away under his finger: an answer after a touch waits for the next visit', async () => {
  const w = rig();
  let go; w.wait = new Promise(r => { go = r; });
  const first = w.desk.arrive();
  w.desk.touch();
  go(); await first;
  assert.deepEqual(w.keys(), []);
  w.desk.leave(); w.wait = null;
  w.desk.arrive();
  assert.deepEqual(w.keys(), ALL);
  // Each visit begins untouched: the fourteenth day may come between two of them.
  const x = rig({ days: 13, today: 15 });
  await x.desk.arrive(); x.desk.touch(); x.desk.leave();
  x.answer = body(14); await x.desk.arrive();
  assert.deepEqual(x.keys(), ALL);
});

test('nothing folds while he reads: an answer later than a moment after he came waits for the next visit', async () => {
  assert.equal(ARRIVE_MS, 1500);
  const w = rig();
  let go; w.wait = new Promise(r => { go = r; });
  const first = w.desk.arrive();
  assert.deepEqual([...w.timers.values()].map(t => t.ms), [ARRIVE_MS]);
  for (const t of w.timers.values()) t.fn(); // he has touched nothing
  go(); await first;
  assert.deepEqual([w.keys(), w.told], [[], 0]);
  w.desk.leave(); w.wait = null;
  w.desk.arrive();
  assert.deepEqual(w.keys(), ALL, 'kept, and there at once');
  assert.equal(w.timers.size, 1, 'the last visit\'s moment is not this one\'s');
  // A refusal that comes late moves nothing either.
  const x = rig();
  await x.desk.arrive(); x.desk.leave();
  x.wait = new Promise(r => { go = r; }); x.answer = refused(403);
  const second = x.desk.arrive();
  for (const t of x.timers.values()) t.fn();
  go(); await second;
  assert.deepEqual(x.keys(), ALL);
  x.desk.leave(); x.desk.arrive();
  assert.deepEqual(x.keys(), []);
});

test('a tap: the panel stays till the line is folded, and is out from then on, also after a reload', async () => {
  const w = rig();
  await w.desk.arrive();
  w.desk.tapped('schedule');
  for (const no of ['needs', 'usage', null, undefined, 'toString']) w.desk.tapped(no);
  assert.deepEqual(w.keys(), ALL);
  w.desk.folded();
  assert.deepEqual(w.keys(), ['tryonce', 'agents']);
  w.desk.leave();
  await w.desk.arrive();
  assert.deepEqual(w.keys(), ['tryonce', 'agents']);
  assert.deepEqual(JSON.parse(w.kept.get(TAPS_KEY)), { schedule: dayOf(15) }, 'a name and a day, no more');
  const again = rig({ kept: Object.fromEntries(w.kept) });
  await again.desk.arrive();
  assert.deepEqual(again.keys(), ['tryonce', 'agents']);
  for (const junk of ['no json', '7', '{"schedule":"soon"}', '{"schedule":"2031-05-1"}', 'null']) { const x = rig({ kept: { [TAPS_KEY]: junk } }); await x.desk.arrive(); assert.deepEqual(x.keys(), ALL, junk); }
});

test('a panel that is brought out stays out for the visit; a way to it from another tab brings it too', async () => {
  const w = rig();
  await w.desk.arrive();
  w.desk.bring('agents');
  for (const no of ['needs', undefined, 'constructor']) w.desk.bring(no);
  assert.deepEqual([w.keys(), w.desk.get().out], [['tryonce', 'schedule'], ['agents']]);
  // A look at something else for a minute is the same visit; a longer one is not.
  w.desk.hide(); w.now += VISIT_MS - 1; await w.desk.show();
  assert.deepEqual([w.keys(), w.asked], [['tryonce', 'schedule'], 1]);
  w.desk.hide(); w.now += VISIT_MS; await w.desk.show();
  assert.deepEqual([w.keys(), w.asked], [ALL, 2]);
  // Another tab ends the visit.
  w.desk.bring('agents');
  w.desk.leave();
  await w.desk.arrive();
  assert.deepEqual(w.keys(), ALL);
  w.desk.leave();
  w.desk.bring('agents');
  await w.desk.arrive();
  assert.deepEqual(w.keys(), ['tryonce', 'schedule']);
});

test('no count, an older server, not paired: as today. A stumble keeps what was read', async () => {
  for (const status of [401, 403, 404]) { const w = rig(); w.answer = refused(status); await w.desk.arrive(); assert.equal(w.desk.get().plan, null, String(status)); }
  for (const err of [refused(502), new TypeError('no net')]) {
    const w = rig(); w.answer = err;
    await w.desk.arrive();
    assert.equal(w.desk.get().plan, null);
    w.answer = body(14); await w.desk.arrive();
    w.answer = err; await w.desk.arrive();
    assert.deepEqual(w.keys(), ALL);
    w.answer = refused(403); await w.desk.arrive();
    assert.deepEqual(w.keys(), [], 'refused: it is not known any more');
  }
  const old = rig(); old.answer = '<html>'; await old.desk.arrive();
  assert.equal(old.desk.get().plan, null);
  const back = rig({ days: 20, today: 10 }); await back.desk.arrive();
  assert.equal(back.desk.get().plan, null, 'a clock set back');
  const broken = createUnopened({ read: async () => body(14), store: () => { throw new Error('blocked'); }, setTimer: () => 0, clearTimer: () => {}, now: () => new Date(2031, 4, 15, 12).getTime() });
  await broken.arrive(); broken.tapped('agents'); broken.folded();
  assert.deepEqual(broken.get().out, ['agents'], 'a browser that keeps nothing');
});

test('one constant turns it off: nothing is asked and nothing folds', async () => {
  assert.equal(UNOPENED_ON, true);
  const w = rig({ on: false });
  await w.desk.arrive(); w.desk.bring('agents'); w.desk.tapped('agents'); w.desk.hide(); w.now += 2 * VISIT_MS; await w.desk.show();
  assert.deepEqual([w.asked, w.told, w.desk.get(), w.kept.size, w.timers.size], [0, 0, { plan: null, out: [] }, 0, 0]);
  assert.match(src('lib/orbit/unopened.js'), /on = UNOPENED_ON \}\)/);
});

// ---- on the page ----

test('each way to a panel that may be folded brings it out first', () => {
  const app = src('orbit/OrbitApp.jsx'), over = src('orbit/Overview.jsx');
  assert.match(app, /if \(to === 'now'\) \{ setAgentsTab\('now'\); bringOut\('agents'\); \}\n\s*setTryAt\(to\);/);
  assert.match(app, /if \(to === 'runs'\) bringOut\('agents'\);/);
  assert.match(app, /bringOut\(\{ now: 'agents', next: 'schedule' \}\[place\]\);\n\s*requestAnimationFrame\(/);
  assert.match(over, /bringOut\('agents'\); setAgentsTab\?\.\('now'\); requestAnimationFrame\(/);
  // The Now chip's details: a run's Stop is a tap on this and one on Stop.
  assert.match(app, /<NowDetail chip=\{nowChip\} now=\{now\} id="o-now-detail" onRuns=\{\(\) => \{ setChip\(null\); goTry\('now'\); \}\} \/>/);
  assert.match(src('orbit/Now.jsx'), /<button type="button" className="o-unack o-now-go" onClick=\{onRuns\}>Show what is running<\/button>/);
  assert.match(src('orbit/orbit.css'), /\.o-unack \{\s*min-height: 44px/);
  // No other place in the app shell names one of the two sections.
  assert.equal(app.match(/'#?o-agents'/g).length, 2 + 1);
  assert.equal(app.match(/'#?o-schedule'/g).length, 1);
});

test('the line is a button that says whether it is open, in a net that shows the panels if it fails', () => {
  const jsx = src('orbit/Unopened.jsx');
  assert.match(jsx, /<Net kind="strip" fallback=\{<>\{all\}<\/>\}>/);
  assert.equal(jsx.match(/<button /g).length, 1);
  assert.match(jsx, /className="o-fold-toggle o-unopened" aria-expanded=\{open\} aria-controls=\{id\} aria-disabled=\{place\.held \|\| undefined\} onClick=\{\(\) => \{ if \(place\.free\(\)\) toggle\(\); \}\}>/);
  // A panel that comes out above it moves it: no tap for a second in its new place.
  assert.match(jsx, /const place = usePlace\(SETTLE_MS\);/);
  assert.match(jsx, /<button type="button" ref=\{place\.row\} className="o-fold-toggle o-unopened"/);
  for (const w of ['Try', 'Schedule', 'Agents']) assert.match(jsx, new RegExp(`\\{!open && keys\\.includes\\('\\w+'\\) && <${w}Watch `), 'watched only while it is folded');
  assert.match(src('orbit/orbit.css'), /\.o-fold-toggle \{[^}]*min-height: 44px/);
  assert.doesNotMatch(src('orbit/unopened.css').replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  assert.ok(![...Object.values(FOLD_KEYS), TAPS_KEY].includes(OPEN_KEY));
  assert.equal(src('orbit/useUnopened.js').match(/fetch\(/g).length, 1);
  assert.doesNotMatch(src('orbit/useUnopened.js'), /method:/);
});
