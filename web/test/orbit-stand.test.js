// "On the desk" (src/lib/orbit/stand.js, wake-lock.js, Stand.jsx; NEXT §200). Every item, agent, job
// and figure is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STAND_MS, STAND_PLACES, AGENTS_SHOWN, awakeLine, countView, nowView, sessionWords, standOver, standPlace, standStart, standView } from '../src/lib/orbit/stand.js';
import { AGAIN_MS, createWakeLock } from '../src/lib/orbit/wake-lock.js';
import { needsOf } from '../src/lib/orbit/needs.js';
import { nowFromPayload } from '../src/lib/orbit/now.js';
import { waitingView } from '../src/lib/orbit/waiting.js';
import { parseRoute, routeHash } from '../src/lib/orbit/page.js';
import { swipeTab } from '../src/lib/orbit/nav.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const MIN = 60e3, HOUR = 60 * MIN;
const at = (h, m = 0, day = 14) => new Date(2026, 9, day, h, m).getTime(); // Wed, Oct 14
const NOW = at(14);
const ROSTER = { agents: [{ key: 'lead', name: 'Inventlead', role: 'Lead' }, { key: 'quill', name: 'Quill', role: 'Builder' }, { key: 'fern', name: 'Fern', role: 'Reviewer' }], tagOwners: {} };
const TITLE = 'Paint the invented kite';
const TASK = 'Sand the invented mast';
const ask = (n, more = {}) => ({ id: `item-${n}`, title: `${TITLE} ${n}`, text: 'Made up.', lane: 'idea', tag: 'Kites', priority: 'P1', ask: { kind: 'decide', what: `Which ${TITLE}?` }, ...more });
const run = (agent, kind, more = {}) => ({ id: `r-${agent}-${kind}`, agent, type: agent, kind, task: TASK, start: NOW - 20 * MIN, last: NOW - MIN, tokens: 1000, ...more });
const payloadOf = ({ runs = [], work = [], waits = [], session = 'up', limits = [], usage = 'ok', crons = [], more = 0 } = {}) => ({
  alerts: [], acked: [], needsYou: [], approvalWaits: waits, toPush: { status: 'ok', data: { repos: [] } },
  health: { status: 'ok', data: { services: [{ kind: 'session', state: session, startedAt: NOW - 5 * HOUR }] } },
  sessions: { status: 'ok', data: { agentWork: { lead: 'lead', runs: work, leadLast: NOW }, liveAgents: { runs, more } } },
  usage: { status: usage, data: { limits } }, crons: { status: 'ok', data: crons },
  config: { status: 'ok', data: { roster: ROSTER, jobs: { 'test.friday': { name: 'Invented check' } } } }
});
const world = ({ todos = [], loaded = true, boardAt = NOW, payloadAt = NOW, now = NOW, since = 0, home = null, posts = null, ...p } = {}) => {
  const payload = payloadOf(p);
  const needs = needsOf({ board: { loaded, todos, readAt: boardAt }, payload, payloadAt, since, roster: ROSTER, now, home, posts });
  return { needs, payload, roster: ROSTER, chip: nowFromPayload({ payload, roster: ROSTER, now }), now, answer: null, fresh: { tone: 'ok', label: 'Updated just now' }, card: needs.card };
};
const count = w => countView(w.needs.cards, w.needs.age);

test('its address is a page of the Overview, and no other address is it', () => {
  assert.deepEqual(parseRoute('#stand'), { tab: 'overview', item: null, stand: true });
  for (const h of ['', '#overview', '#stands', '#stand/x', '#desk/stand', '#Stand']) assert.equal('stand' in parseRoute(h), false, h);
  assert.equal(routeHash(parseRoute('#stand')), '#overview');
});

// ---- the count ----

test('the count is Needs you\'s own number, in words', () => {
  assert.equal(count(world()).words, 'Nothing needs you.');
  assert.equal(count(world({ todos: [ask(1)] })).words, '1 thing needs you.');
  const w = world({ todos: [1, 2, 3].map(n => ask(n)) });
  assert.deepEqual(count(w), { n: 3, words: '3 things need you.', note: null });
  assert.equal(count(w).n, waitingView(w.needs.cards, { age: w.needs.age }).count);
});

test('"nothing" is never said from a list that is loading, old, half read, or between two cards', () => {
  assert.deepEqual(count(world({ loaded: false })), { n: null, words: 'Checking…', note: null });
  assert.equal(countView(null, null).words, 'Checking…');
  const old = count(world({ boardAt: NOW - 10 * MIN }));
  assert.equal(old.n, null);
  assert.match(old.words, /^Your list isn't known: the board was last read at 1:50 PM\.$|^Your list isn't known: /);
  assert.match(count(world({ boardAt: NOW - 10 * MIN, since: NOW - 5000 })).words, /^Checking/);
  const w = world();
  assert.match(countView({ ...w.needs.cards, pushKnown: false }, w.needs.age).words, /not everything could be read/);
  assert.match(countView({ ...w.needs.cards, postsUnsure: true }, w.needs.age).words, /not everything could be read/);
  assert.equal(countView({ ...w.needs.cards, stillOpen: true }, w.needs.age).words, 'Checking…');
  const some = count(world({ todos: [ask(1)], boardAt: NOW - 10 * MIN }));
  assert.equal(some.n, 1);
  assert.match(some.note, /^This list is as of 1:50 PM/);
});

// ---- now, next, the session ----

test('Now: the builds and reviews with who is at them, then who works at all; no "no builds"', () => {
  const now = o => { const w = world(o); return nowView(w.chip, ROSTER, NOW); };
  const v = now({ runs: [run('quill', 'build'), run('quill', 'build', { id: 'r2' }), run('fern', 'review')], work: [run('quill', 'build')] });
  assert.equal(v.words, '2 builds, 1 review');
  assert.deepEqual(v.agents.map(a => [a.name, a.what, a.key]), [['Quill', 'building', 'quill'], ['Fern', 'reviewing', 'fern']]);
  assert.equal(now({ runs: [run('fern', 'review')] }).words, '1 review');
  assert.equal(now({ work: [run('quill', 'other')] }).words, '1 working');
  assert.equal(now({}).words, 'Nobody is working');
  assert.equal(now({ runs: [run('quill', 'build')], more: 2 }).words, 'Nobody is working', 'a cut list counts no builds');
  assert.deepEqual([now({ session: 'down' }).words, now({ session: 'down' }).tone], ['Inventlead is offline', 'bad']);
  assert.equal(nowView(null, ROSTER, NOW), null);
});

test('Now: a build stopped on a card says so, on its line and under its agent', () => {
  const w = world({ runs: [run('quill', 'build')], waits: [{ who: 'Quill', run: 'Quill', tool: 'Bash', since: NOW - 12 * MIN, row: 'r-quill-build', chat: false }] });
  const v = nowView(w.chip, ROSTER, NOW);
  assert.equal(v.words, '1 build, waiting on your OK 12 min');
  assert.equal(v.tone, 'warn');
  assert.deepEqual([v.agents[0].held, v.agents[0].what], [true, 'waits on you']);
});

test('Now: no more faces than fit, and the rest counted', () => {
  const names = Array.from({ length: 9 }, (_, i) => `Agent ${i}`);
  const chip = { lead: { state: 'up' }, kinds: null, count: 9, working: names.map(name => ({ name })) };
  const v = nowView(chip, ROSTER, NOW);
  assert.equal(v.agents.length, AGENTS_SHOWN);
  assert.equal(v.more, 9 - AGENTS_SHOWN);
});

test('the session: where it heads by the server, else its end from a current reading, else nothing', () => {
  const limits = [{ label: 'Current session', percent: 40, resetsAt: new Date(at(16, 50)).toISOString() }];
  const heading = { endsAt: at(16, 50), pct: 40, low: 60, high: 60, fullFrom: null, fullBy: null };
  const said = (o, answer = null) => { const w = world({ runs: [run('quill', 'build')], ...o }); return sessionWords({ ...w, answer }); };
  assert.equal(said({ limits }, { generatedAt: NOW, builds: { heading } }), "This session ends at 4:50 PM. At the last hour's pace it gets to about 60%.");
  assert.equal(said({ limits }, { generatedAt: NOW - 20 * MIN, builds: { heading } }), 'This session ends at 4:50 PM.', 'an old answer');
  assert.equal(said({ limits }, { generatedAt: NOW, builds: { heading: null } }), 'This session ends at 4:50 PM.');
  assert.equal(said({ limits, usage: 'stale' }), null);
  assert.equal(said({ limits: [{ ...limits[0], resetsAt: new Date(NOW - MIN).toISOString() }] }), null, 'a window that is over');
  assert.equal(said({}), null);
});

test('the whole screen holds no item\'s title and no run\'s task; the next job has its time and name', () => {
  const w = world({ todos: [ask(1), ask(2, { priority: 'P0', due: '2026-10-14' })], runs: [run('quill', 'build')], work: [run('quill', 'build')], crons: [{ label: 'test.friday', nextRunAt: at(16, 45) }] });
  const v = standView(w);
  assert.deepEqual(v.next, { at: '4:45 PM', name: 'Invented check' });
  assert.doesNotMatch(JSON.stringify(v), /kite|mast|item-/i);
  assert.equal(v.clock, '2:00 PM');
  assert.equal(v.date, 'Wed 10-14');
  assert.equal(v.old, null);
  assert.equal(standView({ ...w, fresh: { tone: 'down', label: "Can't reach the server" } }).old, "Can't reach the server");
  assert.equal(standView({ ...w, fresh: { tone: 'stale', label: 'Updated 5 min ago · not current' } }).old, 'Updated 5 min ago · not current');
});

// ---- the night ----

test('dim from 10 PM to 7 AM, and lit for as long as a card is up; one that refused itself is a dim line', () => {
  const dim = (now, more = {}) => standView({ ...world({ now }), ...more, now }).dim;
  assert.deepEqual([at(21, 59), at(22), at(23, 30), at(3, 0, 15), at(6, 59, 15), at(7, 0, 15)].map(t => dim(t)), [false, true, true, true, true, false]);
  assert.equal(dim(at(23), { card: { key: 'x' } }), false);
  const ended = (now, refused) => { const v = standView({ ...world({ now }), refused, now }); return [v.dim, v.ended]; };
  assert.deepEqual(ended(at(23), [{}]), [true, 'A card refused itself.'], 'it stands until he taps it: no light until morning');
  assert.deepEqual(ended(at(23), [{}, {}]), [true, '2 cards refused themselves.']);
  assert.deepEqual(ended(NOW, [{}]), [false, null], 'by day it is the line with its buttons');
  assert.equal(dim(at(23), { card: null, refused: [] }), true, 'and dim again after it');
});

// ---- how long it stands, and where a tap goes ----

test('it ends itself after 12 hours, never under a card; a reload goes on with the same 12 hours', () => {
  const t0 = at(8);
  assert.equal(STAND_MS, 12 * HOUR);
  assert.equal(standOver(t0, t0 + STAND_MS - 1, null), false);
  assert.equal(standOver(t0, t0 + STAND_MS, null), true);
  assert.equal(standOver(t0, t0 + STAND_MS + HOUR, { key: 'x' }), false);
  assert.equal(standStart(String(t0), t0 + 3 * HOUR), t0);
  for (const kept of [null, '', 'x', '-5', '1e9', String(t0 + 4 * HOUR), String(t0 - 10 * HOUR), '99999999999999999999']) assert.equal(standStart(kept, t0 + 3 * HOUR), t0 + 3 * HOUR, String(kept));
});

test('a tap goes to the place it names, and anything else to the page as it is', () => {
  for (const p of STAND_PLACES) assert.equal(standPlace(p), p);
  for (const p of [undefined, null, 'page', 'constructor', '']) assert.equal(standPlace(p), 'page');
  const app = src('orbit/OrbitApp.jsx');
  assert.match(app, /if \(place === 'needs'\) \{ goSince\('asks'\); return; \}\n\s+if \(place === 'session'\) \{ goSince\('usage'\); return; \}\n\s+if \(place === 'now'\) setAgentsTab\('now'\);/);
  assert.match(src('orbit/Overview.jsx'), /id="o-schedule"/);
  assert.match(src('orbit/Agents.jsx'), /id="o-agents"/);
});

// ---- the wake lock ----

function rig({ answers = [], none = false } = {}) {
  const r = { shown: true, asked: 0, said: [], locks: [], timers: [] };
  const lockOf = () => { const l = { on: null, let: 0, released: false, addEventListener: (_, fn) => { l.on = fn; }, release: async () => { l.let += 1; l.released = true; l.on?.(); } }; r.locks.push(l); return l; };
  r.ctl = createWakeLock({
    request: none ? null : async () => { const a = answers[r.asked] ?? 'yes'; r.asked += 1; if (typeof a === 'object') await a.wait; if (a === 'no') throw new Error('NotAllowedError'); return lockOf(); },
    shown: () => r.shown, onState: s => r.said.push(s),
    setTimer: (fn, ms) => { r.timers.push({ fn, ms }); return r.timers.length; }, clearTimer: id => { if (r.timers[id - 1]) r.timers[id - 1].fn = null; }
  });
  r.tick = async () => { const due = r.timers.filter(t => t.fn); for (const t of due) { const fn = t.fn; t.fn = null; fn(); } await settle(); };
  return r;
}
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

test('the wake lock: granted, and let go when the screen closes', async () => {
  const r = rig();
  r.ctl.start(); await settle();
  assert.deepEqual([r.ctl.get(), r.asked], ['on', 1]);
  r.ctl.seen(); await settle();
  assert.equal(r.asked, 1, 'one lock is enough');
  r.ctl.stop(); await settle();
  assert.deepEqual([r.locks[0].let, r.ctl.get(), r.timers.filter(t => t.fn).length], [1, 'asking', 0]);
});

test('the wake lock: the page hides, it goes; the page is back, it is asked for again', async () => {
  const r = rig();
  r.ctl.start(); await settle();
  r.shown = false; r.locks[0].on(); await settle();
  assert.equal(r.ctl.get(), 'asking');
  await r.tick(); r.ctl.seen(); await settle();
  assert.equal(r.asked, 1, 'nothing is asked while it is hidden');
  r.shown = true; r.ctl.seen(); await settle();
  assert.deepEqual([r.ctl.get(), r.asked, r.said.includes('none')], ['on', 2, false]);
});

test('the wake lock: refused or taken back says so, and is asked for each minute', async () => {
  const r = rig({ answers: ['no', 'no', 'yes', 'yes'] });
  r.ctl.start(); await settle();
  assert.equal(r.ctl.get(), 'none');
  assert.equal(r.timers.at(-1).ms, AGAIN_MS);
  await r.tick();
  assert.deepEqual([r.ctl.get(), r.asked], ['none', 2]);
  await r.tick();
  assert.deepEqual([r.ctl.get(), r.asked], ['on', 3]);
  r.locks[0].on(); await settle();
  assert.equal(r.ctl.get(), 'none', 'a low battery took it');
  await r.tick();
  assert.equal(r.ctl.get(), 'on');
});

test('the wake lock: none in this browser; and one that comes after the screen closed is let go', async () => {
  const none = rig({ none: true });
  none.ctl.start(); await settle();
  assert.deepEqual([none.ctl.get(), none.timers.filter(t => t.fn).length], ['none', 0]);
  let go;
  const late = rig({ answers: [{ wait: new Promise(ok => { go = ok; }) }] });
  late.ctl.start(); late.ctl.seen(); await settle();
  assert.equal(late.asked, 1, 'one ask at a time');
  late.ctl.stop(); late.ctl.start(); await settle();
  assert.equal(late.ctl.get(), 'on');
  go(); await settle();
  assert.deepEqual([late.locks.length, late.locks.map(l => l.let), late.ctl.get()], [2, [0, 1], 'on'], 'the first ask\'s own lock, not the one in use');
});

test('the line about the screen is only what is so', () => {
  assert.equal(awakeLine('on', at(8)), 'This screen stays on until 8:00 PM.');
  assert.equal(awakeLine('none', at(8)), 'This screen will sleep as usual.');
  assert.equal(awakeLine('asking', at(8)), null);
});

// ---- the page's part ----

test('the card on it is Needs you\'s own, with its guards; the screen sends nothing and shows no title', () => {
  const stand = src('orbit/Stand.jsx');
  assert.match(stand, /<HomeCard key=\{card\.key\} card=\{card\} own=\{needs\.beside\.own\} home=\{home\} now=\{now\} rest=\{\(\) => heading\.current\} \/>/);
  assert.match(stand, /if \(held \|\| e\.target\.closest\('\.o-stand-ask'\)\) return;/, 'a tap on the card never leaves');
  assert.match(stand, /useHeld\(`\$\{card \? `\$\{card\.key\} \$\{card\.gone\} \$\{card\.p\.view\}` : ''\} \$\{v\.dim\}`, SETTLE_MS\)/);
  for (const f of ['orbit/Stand.jsx', 'orbit/useWakeLock.js', 'lib/orbit/stand.js', 'lib/orbit/wake-lock.js']) assert.doesNotMatch(src(f), /fetch\(|EventSource|useChat|verdict|approvalTitle|\.title\b|\.task\b|\.text\b|dangerouslySetInnerHTML/, f);
  const app = src('orbit/OrbitApp.jsx');
  assert.match(app, /\{onStand && <Stand needs=\{needs\} chip=\{nowChip\}/);
  assert.match(app, /\{isOverview && <StandButton \/>\}/, 'on every device');
  assert.match(app, /window\.location\.replace\('#overview'\)/, 'Back does not return to it');
  assert.match(stand, /data-noswipe=""/);
  assert.equal(swipeTab({ tab: 'overview', startX: 200, dx: -100, dy: 0, ms: 100, width: 390 }), 'board', '(which it would do otherwise)');
});
