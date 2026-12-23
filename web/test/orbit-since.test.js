// Since you were last here (src/lib/orbit/since.js, Since.jsx, useSince.js; board f2de89a1).
// Times are built from local dates, so the tests hold in any time zone. All figures invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AWAY_MS, BACK_MS, NOTE_EVERY_MS, HERE_KEY, parseHere, hereAt, closed, serverNow, sinceWords, sinceView } from '../src/lib/orbit/since.js';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const NOW = new Date(2026, 9, 21, 7, 5).getTime(); // Wed 7:05 AM
const LEFT = new Date(2026, 9, 20, 23, 40).getTime(); // Tue 11:40 PM
const roster = { agents: [{ key: 'atlas', name: 'Atlas' }, { key: 'forge', name: 'Forge' }, { key: 'warden', name: 'Warden' }] };

// ---- the mark ----

test('a first visit sets the mark and shows nothing', () => {
  assert.deepEqual(hereAt(parseHere(null), NOW), { at: NOW, from: null });
  for (const bad of ['', '{', 'null', '7', '{"at":"x"}', '[]']) assert.equal(parseHere(bad), null, bad);
  assert.deepEqual(parseHere('{"at":5,"from":3}'), { at: 5, from: 3 });
  for (const from of ['"x"', '5', '9', 'null']) assert.deepEqual(parseHere(`{"at":5,"from":${from}}`), { at: 5, from: null });
});

test('two hours away is a stretch, over midnight as well; ten minutes, or a minute short of two hours, is none', () => {
  assert.deepEqual(hereAt({ at: LEFT, from: null }, NOW), { at: NOW, from: LEFT });
  assert.deepEqual(hereAt({ at: NOW - AWAY_MS, from: null }, NOW), { at: NOW, from: NOW - AWAY_MS });
  for (const ago of [10 * MIN, AWAY_MS - MIN]) assert.deepEqual(hereAt({ at: NOW - ago, from: null }, NOW), { at: NOW, from: null });
});

test('a stretch stays until he closes it or is away again, and a closed one does not come back', () => {
  const away = hereAt({ at: LEFT, from: null }, NOW);
  assert.deepEqual(hereAt(away, NOW + 30 * MIN), { at: NOW + 30 * MIN, from: LEFT });
  assert.deepEqual(hereAt(away, NOW + 3 * HOUR), { at: NOW + 3 * HOUR, from: NOW }, 'a new stretch, from when he was last here');
  const shut = parseHere(JSON.stringify(closed(away)));
  assert.deepEqual(hereAt(shut, NOW + 5 * MIN), { at: NOW + 5 * MIN, from: null });
});

test('two devices keep a mark each: the one he used last night says nothing, the other counts from its own', () => {
  const phone = { at: NOW - 10 * MIN, from: null }, mac = { at: LEFT, from: null };
  assert.equal(hereAt(phone, NOW).from, null);
  assert.equal(hereAt(mac, NOW).from, LEFT);
});

test('the clock set back starts over and shows nothing; a wobble of a few minutes is no set-back', () => {
  assert.deepEqual(hereAt({ at: NOW + DAY, from: LEFT }, NOW), { at: NOW, from: null });
  assert.deepEqual(hereAt({ at: NOW + BACK_MS + 1, from: LEFT }, NOW), { at: NOW, from: null });
  const mark = { at: NOW + BACK_MS, from: LEFT };
  assert.equal(hereAt(mark, NOW), mark);
});

test('being here is noted once a minute', () => {
  const mark = { at: NOW, from: null };
  assert.equal(hereAt(mark, NOW + NOTE_EVERY_MS - 1), mark);
  assert.equal(hereAt(mark, NOW + NOTE_EVERY_MS).at, NOW + NOTE_EVERY_MS);
});

test('the time is the server\'s, moved on by how long the page has had it; none before the first answer', () => {
  assert.equal(serverNow({ serverTime: NOW, receivedAt: 1000, now: 4000 }), NOW + 3000, 'whatever the device\'s own clock says');
  assert.equal(serverNow({ serverTime: NOW, receivedAt: 4000, now: 1000 }), NOW);
  assert.equal(serverNow({ serverTime: null, receivedAt: null, now: NOW }), null);
});

test('since when: the time, with the day once it could be another day\'s, and the seven days when cut there', () => {
  assert.equal(sinceWords(LEFT, NOW), 'Since 11:40 PM');
  assert.equal(sinceWords(NOW - 20 * HOUR + 1, NOW), 'Since 11:05 AM');
  assert.equal(sinceWords(NOW - 20 * HOUR, NOW), 'Since Tuesday 11:05 AM');
  assert.equal(sinceWords(LEFT - 3 * DAY, NOW), 'Since Saturday 11:40 PM');
  assert.equal(sinceWords(LEFT, NOW, true), 'In the last 7 days');
});

// ---- the strip ----

const ok = (n, part = false, by = []) => ({ state: 'ok', n, part, by });
const UNREAD = { state: 'unread' };
const zero = { from: LEFT, to: NOW, builds: ok(0), reviews: ok(0), live: ok(0), jobs: ok(0), alerts: ok(0), asks: ok(0), session: { state: 'ok', pct: 4, part: false } };
const full = {
  ...zero, builds: ok(4, false, [{ agent: 'forge', n: 3 }, { agent: 'gone', n: 1 }]), reviews: ok(2, false, [{ agent: 'warden', n: 2 }]),
  live: ok(2), jobs: ok(1), alerts: ok(1), asks: ok(3), session: { state: 'ok', pct: 71, part: false }
};
const view = (answer, extra = {}) => sinceView({ answer, from: LEFT, now: NOW, roster, ...extra });

test('one line with what there is, and a row for each part with the place it opens', () => {
  const v = view(full);
  assert.equal(v.line, 'Since 11:40 PM: 4 builds and 2 reviews finished, 2 JarvisOS updates went live, 1 job failed, 1 new alert, 3 new questions, session peaked at 71%.');
  assert.deepEqual(v.rows.map(r => [r.key, r.to, r.sub]), [
    ['runs', 'runs', 'Forge 3, gone 1, Warden 2'], ['live', 'live', null], ['jobs', 'alerts', 'Not run clean since'], ['alerts', 'alerts', 'Still up'],
    ['asks', 'asks', 'Not answered yet'], ['session', 'usage', null]
  ]);
  assert.deepEqual([v.unchecked, v.at], [false, 'Counted at 7:05 AM.']);
  assert.equal(view({ ...zero, builds: ok(1, false, [{ agent: 'warden', n: 1 }]), reviews: ok(2, false, [{ agent: 'warden', n: 2 }]) }).rows[0].sub, 'Warden 3');
  assert.equal(view({ ...zero, builds: ok(1), live: ok(1), alerts: ok(2), asks: ok(1) }).line, 'Since 11:40 PM: 1 build finished, 1 JarvisOS update went live, 2 new alerts, 1 new question, session peaked at 4%.');
  assert.equal(view({ ...zero, reviews: ok(1), jobs: ok(2) }).line, 'Since 11:40 PM: 1 review finished, 2 jobs failed, session peaked at 4%.');
  assert.equal(view({ ...full, from: LEFT + DAY }).line.slice(0, 19), 'In the last 7 days:');
});

test('back on an earlier version is said, alone or after an update, and is no update', () => {
  const live = (n, back, part = false) => view({ ...zero, live: { ...ok(n, part), back } })?.line;
  assert.equal(live(0, true), 'Since 11:40 PM: JarvisOS went back to an earlier version, session peaked at 4%.');
  assert.equal(live(0, true, true), live(0, true));
  assert.equal(live(1, true), 'Since 11:40 PM: 1 JarvisOS update went live and a later one was taken back, session peaked at 4%.');
  assert.equal(live(0, undefined), undefined);
  assert.equal(view({ ...zero, live: { ...UNREAD, back: true } }).line, "Since 11:40 PM: session peaked at 4%, couldn't check what went live.");
});

test('nothing found and all of it checked is no strip, and the peak alone is no news', () => {
  assert.equal(view(zero), null);
  assert.equal(view({ ...zero, live: { state: 'off' }, session: { state: 'ok', pct: 99, part: true } }), null);
});

test('what could not be checked is named, alone too, and never a zero or all quiet', () => {
  const words = { builds: 'the builds', reviews: 'the reviews', live: 'what went live', jobs: 'the jobs', alerts: 'the alerts', asks: 'the questions', session: 'the session limit' };
  for (const [part, said] of Object.entries(words)) {
    const v = view({ ...zero, [part]: UNREAD });
    assert.ok(v.line.includes(`couldn't check ${said}`), part);
    assert.equal(v.unchecked, true);
    assert.doesNotMatch(v.line, /\b0\b|quiet|nothing/i);
    assert.ok(view({ ...zero, [part]: undefined }).line.includes(`couldn't check ${said}`), 'one the answer leaves out');
  }
  assert.equal(view({ ...full, reviews: UNREAD, jobs: UNREAD, asks: UNREAD, session: UNREAD }).line,
    "Since 11:40 PM: 4 builds finished, 2 JarvisOS updates went live, 1 new alert, couldn't check the reviews, the jobs, the questions and the session limit.");
  assert.equal(view({ ...zero, live: { state: 'off' }, jobs: ok(1) }).unchecked, false, 'not set up here is left out');
});

test('a count that may be short says so', () => {
  assert.equal(view({ ...zero, builds: ok(2, true), reviews: ok(1, true), live: ok(1, true), jobs: ok(3, true), session: { state: 'ok', pct: 71, part: true } }).line,
    'Since 11:40 PM: at least 2 builds and at least 1 review finished, at least 1 JarvisOS update went live, at least 3 jobs failed, session peaked at 71% or more.');
});

test('the whole read failing is said, and one still on its way shows nothing yet', () => {
  assert.deepEqual(view(null, { failed: true }), { line: "Since 11:40 PM: couldn't check what happened.", rows: [], unchecked: true, at: null });
  assert.equal(view(null), null);
});

// ---- how the page uses it ----

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');

test('the mark stays in this browser: only its own hook reads it, and only the start time is sent, in a header', () => {
  assert.equal(HERE_KEY, 'jos.since.here');
  assert.match(src('orbit/sinceApi.js'), /fetch\('\/api\/since', \{ cache: 'no-store', headers: \{ 'X-Since': String\(Math\.floor\(from\)\) \} \}\)/);
  const hook = src('orbit/useSince.js');
  assert.doesNotMatch(hook, /fetch\(|sendBeacon|POST/);
  assert.match(hook, /getSince\(from\)/);
  assert.match(hook, /if \(e\.key === HERE_KEY \|\| e\.key === null\) setFrom\(readMark\(\)\?\.from \?\? null\);/, 'another tab closed it');
  assert.match(hook, /if \(now === null \|\| document\.visibilityState !== 'visible'\) return;/, 'a page out of sight is nobody being here');
  for (const f of ['orbit/OrbitApp.jsx', 'orbit/Overview.jsx', 'orbit/Since.jsx']) assert.doesNotMatch(src(f), /HERE_KEY|jos\.since/);
});

test('every place a part opens is on the page, and nothing in the strip acts', () => {
  const app = src('orbit/OrbitApp.jsx');
  const ids = { runs: 'o-agents', live: 'o-whatslive', alerts: 'o-wait', asks: 'o-wait', usage: 'o-limits' };
  assert.deepEqual([...new Set(view(full).rows.map(r => r.to))].sort(), Object.keys(ids).sort());
  assert.ok(app.includes(`{ ${Object.entries(ids).map(([k, v]) => `${k}: '${v}'`).join(', ')} }[to]`));
  const page = ['Agents', 'Now', 'Waiting', 'Overview'].map(f => src(`orbit/${f}.jsx`)).join('\n');
  for (const id of new Set(Object.values(ids))) assert.match(page, new RegExp(`id="${id}"`));
  assert.match(app, /if \(to === 'runs'\) setAgentsTab\('recent'\);/);
  assert.match(app, /start: null, filter: to === 'alerts' \? 'alerts' : null, open: null, all: to === 'asks', run: closeRun\(s\.run\)/);
  assert.equal(src('orbit/Strip.jsx').match(/onClick=/g).length, 4, 'unfold, close, a part, check again');
  assert.match(src('orbit/Strip.jsx'), /className="o-since-close"[^\n]* onClick=\{onClose\}>/);
  for (const f of ['Since', 'Strip']) assert.doesNotMatch(src(`orbit/${f}.jsx`), /fetch|Api|Listen/);
  assert.match(src('orbit/Since.jsx'), /onClose=\{state\.close\} onAgain=\{view\.unchecked \? state\.again : null\}/);
  assert.match(src('orbit/Overview.jsx'), /\{away && <Since state=\{away\}[^\n]*\n\s*\{homeSections\(/, 'over everything else');
});
