// "Used it all?" on the page (src/lib/orbit/filled.js, Filled.jsx; NEXT §208): the session's ring,
// and the day's line with its seven days. Every percent, time and count is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ringOf, cleanFilled, filledView, yesterdayOf, minutesWords, REASON_WORDS, RING_R } from '../src/lib/orbit/filled.js';
import { REASONS } from '../../server/lib/filled.mjs';
import { standView } from '../src/lib/orbit/stand.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const MIN = 60e3, HOUR = 60 * MIN;
const at = (h, m = 0, d = 11) => new Date(2031, 5, d, h, m).getTime(); // Wed, June 11
const NOW = at(14);
const CIRC = 2 * Math.PI * RING_R;

// ---- the ring ----

const payload = (l, status = 'ok') => ({ usage: { status, data: { limits: l === null ? [] : [{ label: 'Weekly · all models', pct: 70, resetsAt: null }, { label: 'Current session', resetsAt: new Date(at(16, 50)).toISOString(), ...l }] } } });
const answer = (h, age = 0) => ({ generatedAt: NOW - age, builds: { heading: h && { endsAt: at(16, 50), pct: 62, fullFrom: null, fullBy: null, ...h } } });
const ring = (l, h = null, o = {}) => ringOf({ payload: payload(l, o.status), answer: answer(h, o.age), now: o.now ?? NOW });

test('the ring: the percent in it, its end, and where it is heading, all in words', () => {
  const r = ring({ pct: 62 }, { low: 80, high: 80 });
  assert.deepEqual([r.state, r.center, r.words, r.label], ['on', '62%', 'Ends 4:50 PM, heading for 80%', 'Session 62% used. Ends 4:50 PM, heading for 80%.']);
  assert.ok(Math.abs(r.fill[0] - 0.62 * CIRC) < 0.1 && Math.abs(r.fill[1] - CIRC) < 0.1);
  assert.ok(Math.abs(r.reach[0] - 0.8 * CIRC) < 0.1);
  const words = (pct, h, o) => ring({ pct }, h, o).words;
  assert.equal(words(62, { low: 71, high: 93 }), 'Ends 4:50 PM, heading for 70% to 95%');
  assert.equal(words(62, { low: 100, high: 100, fullFrom: at(16), fullBy: at(16) }), 'Ends 4:50 PM, heading for 100%');
  assert.equal(words(62, { low: 81, high: 100, fullFrom: at(16), fullBy: null }), 'Ends 4:50 PM, heading for 80% to 100%');
  assert.equal(words(62, { low: 62.4, high: 62.4 }), 'Ends 4:50 PM, staying at about 62%');
  assert.equal(words(62, { low: 98.9, high: 98.9 }), 'Ends 4:50 PM, heading for 95%', '100% only when the server says it fills');
  assert.equal(words(97, { low: 98.9, high: 98.9 }), 'Ends 4:50 PM, staying at about 97%', 'never under what is used, nor heading for it');
  assert.equal(words(61, { low: 62.3, high: 62.3 }), 'Ends 4:50 PM, staying at about 61%', 'the nearest 5 is not above what is used');
  assert.equal(words(60, { low: 62.4, high: 62.4 }), 'Ends 4:50 PM, staying at about 60%');
  assert.equal(words(61, { low: 62.5, high: 62.5 }), 'Ends 4:50 PM, heading for 65%');
  assert.equal(words(62.9, null), 'Ends 4:50 PM');
  assert.equal(ring({ pct: 62.9 }).center, '62%');
  assert.equal(ring({ pct: 62 }).reach, null);
});

test('with no build running it may end lower, and the ring says so, on On the desk too', () => {
  const words = (pct, h, builds) => ringOf({ payload: payload({ pct }), answer: answer(h), builds, now: NOW }).words;
  const h = { low: 80, high: 80 };
  assert.equal(words(62, h, 0), 'Ends 4:50 PM, heading for 80% or lower');
  assert.equal(words(62, { low: 71, high: 93 }, 0), 'Ends 4:50 PM, heading for 70% to 95% or lower');
  for (const builds of [1, null, undefined]) assert.equal(words(62, h, builds), 'Ends 4:50 PM, heading for 80%', `${builds}: only when it is known that none runs`);
  assert.equal(words(62, { low: 62.4, high: 62.4 }, 0), 'Ends 4:50 PM, staying at about 62%', 'it can\'t end under what is used');
  assert.equal(words(61, { low: 62.3, high: 62.3 }, 0), 'Ends 4:50 PM, staying at about 61%');
  assert.equal(words(97, { low: 98.9, high: 98.9 }, 0), 'Ends 4:50 PM, staying at about 97%');
  assert.equal(words(62, null, 0), 'Ends 4:50 PM');
  assert.equal(words(100, { pct: 100, low: 100, high: 100 }, 0), 'Full, ends 4:50 PM');
  const desk = build => standView({ needs: null, chip: { lead: { state: 'up', name: 'Inventlead' }, working: [], count: build, kinds: { known: true, build, review: 0, other: 0, names: { build: [], review: [] }, held: { build: 0, review: 0, names: { build: [], review: [] } } } }, roster: null, payload: payload({ pct: 62 }), answer: answer(h), fresh: null, card: null, now: NOW }).ring.words;
  assert.deepEqual([desk(0), desk(1)], ['Ends 4:50 PM, heading for 80% or lower', 'Ends 4:50 PM, heading for 80%']);
});

test('an old answer, a heading of another session or a time gone by says no heading', () => {
  const h = { low: 80, high: 80 };
  for (const [heading, o] of [[h, { age: 6 * MIN }], [{ ...h, endsAt: at(21) }, {}], [{ ...h, fullFrom: at(13, 59), fullBy: at(15) }, {}], [{ low: 'x', high: 80 }, {}]]) {
    const r = ring({ pct: 62 }, heading, o);
    assert.deepEqual([r.words, r.reach], ['Ends 4:50 PM', null]);
  }
});

test('full, none open and not read are three things, and only the first two are a reading', () => {
  const full = ring({ pct: 100 }, { pct: 100, low: 100, high: 100 });
  assert.deepEqual([full.center, full.words, full.fill[0] === full.fill[1], full.reach], ['100%', 'Full, ends 4:50 PM', true, null]);
  const said = r => [r.state, r.center, r.words, r.fill[0], r.reach];
  assert.deepEqual(said(ring({ pct: 0, resetsAt: null })), ['none', '–', 'No session is open', 0, null]);
  const unread = ['unread', '–', "The session can't be read now", 0, null];
  for (const r of [ring({ pct: 62 }, null, { status: 'stale' }), ring({ pct: 62 }, null, { status: 'unavailable' }), ring({ pct: null }), ring(null)]) assert.deepEqual(said(r), unread);
  assert.deepEqual(said(ring({ pct: 62 }, null, { now: at(16, 51) })), ['unread', '–', 'The session ended 4:50 PM; the next reading will say', 0, null]);
  assert.deepEqual(said(ring({ pct: 0 })), ['on', '0%', 'Ends 4:50 PM', 0, null], 'zero is said only when it was read');
  assert.equal(ringOf({ payload: null, now: NOW }), null);
  assert.equal(ringOf({ payload: {}, now: NOW }), null);
});

// ---- the line ----

const row = (day, sessions, idle = null, unread = 0) => ({ day, sessions, unread, idle });
const idle = (reasons, busy = 60, missing = 0) => ({ reasons, busy, missing });
const view = (days, day = '2031-06-11', o = {}) => filledView(cleanFilled({ builds: 2, history: true, days, ...o }), day, NOW);
const line = (...a) => view([row('2031-06-11', ...a)])?.line;

test('the day\'s line: each session\'s end, then the idle time and its reasons, the longest first', () => {
  assert.equal(line([30, 7, 88], idle({ nothing: 60, card: 120, week: 25 })), "Today's sessions ended at 30%, 7% and 88%. Fewer than two builds ran for 3 h 25 min: 2 h on a card, 1 h with nothing ready and 25 min on the weekly stop.");
  assert.equal(line([30], idle({ card: 5 })), "Today's session ended at 30%. Fewer than two builds ran for 5 min, on a card.");
  assert.equal(line([30], idle({})), "Today's session ended at 30%. At least two builds ran the whole time.");
  assert.equal(line([30], idle({}, 0, 0)), "Today's session ended at 30%.", 'nothing counted yet');
  assert.equal(line([30], idle({}, 60, 4)), "Today's session ended at 30%. At least two builds ran the whole time.");
  for (const missing of [5, 600]) assert.equal(line([30], idle({}, 60, missing)), `Today's session ended at 30%. ${missing === 5 ? '5 min' : '10 h'} weren't counted.`, 'with time not counted nobody knows that');
  assert.equal(view([row('2031-06-11', [30], idle({ card: 5 }))], '2031-06-11', { builds: 3 }).line, "Today's session ended at 30%. Fewer than three builds ran for 5 min, on a card.", 'by the server\'s own count');
  assert.equal(line([], idle({ room: 10 })), 'No session has ended today. Fewer than two builds ran for 10 min, with room, and no build started.');
  assert.equal(line([30], null), "Today's session ended at 30%.", 'with no count of the idle time, the session ends alone');
  assert.equal(view([row('2031-06-11', [1]), row('2031-06-10', [30, 40])], '2031-06-10').line, "Yesterday's sessions ended at 30% and 40%.");
});

test('what was not read is said, and is never a zero', () => {
  assert.equal(line([30, null]), "Today's sessions ended at 30% and one not read at its end.");
  assert.equal(line([null, 30, null]), "Today's sessions ended at 30% and 2 not read at their end.");
  assert.equal(line([null]), 'One session ended today, not read at its end.');
  assert.equal(line([], null, 200), "The session wasn't read for 3 h 20 min.", 'then "no session" is not known');
  assert.equal(line([30], idle({ card: 20 }, 0, 40), 90), "Today's session ended at 30%. The session wasn't read for 1 h 30 min. Fewer than two builds ran for 20 min, on a card. 40 min weren't counted.");
  assert.equal(line([30], idle({}, 0, 600)), "Today's session ended at 30%. 10 h weren't counted.", 'not "the whole time"');
  assert.equal(line([30], idle({ card: 20 }, 0, 4), 4), "Today's session ended at 30%. Fewer than two builds ran for 20 min, on a card.", 'less than one pass is the clocks\' own');
});

test('the reasons add up to the total: three by name, a fourth when it is the last, then the rest; a new one is among the others', () => {
  assert.equal(line([], idle({ card: 40, week: 30, session: 20, nothing: 10 })), 'No session has ended today. Fewer than two builds ran for 1 h 40 min: 40 min on a card, 30 min on the weekly stop, 20 min on a full session and 10 min with nothing ready.');
  assert.equal(line([], idle({ card: 40, week: 30, session: 20, nothing: 10, off: 5 })), 'No session has ended today. Fewer than two builds ran for 1 h 45 min: 40 min on a card, 30 min on the weekly stop, 20 min on a full session and 15 min for other reasons.');
  assert.equal(line([], idle({ card: 40, 'a reason of a later server': 5, other: 3, toString: 2 })), 'No session has ended today. Fewer than two builds ran for 50 min: 40 min on a card and 10 min for other reasons.');
  const all = Object.fromEntries(REASONS.map((r, i) => [r, (i + 1) * 7]));
  const text = view([row('2031-06-11', [], idle(all))]).rows[0].idle;
  const inMinutes = s => { const m = /^(?:(\d+) h ?)?(?:(\d+) min)?/.exec(s); return Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0); };
  const [total, parts] = /^Fewer than two builds ran for (.+?): (.+)\.$/.exec(text).slice(1);
  // Split where a new count starts, not at every "and" or comma in a reason's own words.
  assert.equal(parts.split(/(?:, | and )(?=\d)/).reduce((n, p) => n + inMinutes(p), 0), inMinutes(total));
  assert.equal(inMinutes(total), Object.values(all).reduce((a, b) => a + b, 0));
  for (const words of Object.values(REASON_WORDS)) assert.ok(text.includes(words), words);
});

test('the page has words for each of the server\'s reasons, and for no other', () => {
  assert.deepEqual(Object.keys(REASON_WORDS), [...REASONS]);
  assert.doesNotMatch(Object.values(REASON_WORDS).join(), /75|97|\d/, 'no number of a stop that may change');
  assert.deepEqual([0, 59, 60, 61, 125].map(minutesWords), ['0 min', '59 min', '1 h', '1 h 1 min', '2 h 5 min']);
});

test('a tap shows seven days, today first, each with its own words, and what a build is', () => {
  const days = Array.from({ length: 8 }, (_, i) => row(`2031-06-${String(11 - i).padStart(2, '0')}`, [10 + i], idle({ card: 10 + i })));
  const v = view(days);
  assert.deepEqual(v.rows.map(r => r.name), ['Today', 'Yesterday', 'Mon 6/9', 'Sun 6/8', 'Sat 6/7', 'Fri 6/6', 'Thu 6/5']);
  assert.deepEqual([v.rows[2].sessions, v.rows[2].idle], ['The session ended at 12%.', 'Fewer than two builds ran for 12 min, on a card.']);
  assert.equal(v.foot, 'Reviews and helpers are not counted as builds.');
  assert.match(view(days, '2031-06-11', { history: false }).foot, /could not be read or written whole/);
  assert.equal(view([row('2031-06-11', [1]), row('2031-06-08', [])]).rows[1].sessions, 'No session ended.');
});

test('no answer, a day not kept or one that makes no sense shows nothing', () => {
  assert.equal(filledView(null, '2031-06-11', NOW), null);
  assert.equal(view([row('2031-06-10', [1])]), null);
  for (const body of [null, [], {}, { builds: 2 }, { days: [] }, { builds: '2', days: [] }]) assert.equal(cleanFilled(body), null);
  const bad = [row('x', []), row('2031-06-11', ['30']), row('2031-06-11', [-1]), row('2031-06-11', [], null, -1), row('2031-06-11', [], idle({ card: 'x' })), row('2031-06-11', [], idle({ card: 1.5 })), { ...row('2031-06-11', []), idle: undefined }, null];
  assert.deepEqual(cleanFilled({ builds: 2, history: true, days: bad }).days, []);
  assert.equal(yesterdayOf(at(0, 5)), '2031-06-10');
  assert.equal(yesterdayOf(new Date(2031, 0, 1, 8).getTime()), '2030-12-31');
});

// ---- where they stand ----

test('On the desk has the ring by day and the words of before when only the end is known', () => {
  const v = standView({ needs: null, chip: null, roster: null, payload: payload({ pct: 62 }), answer: null, card: null, now: NOW });
  assert.equal(v.ring.center, '62%');
  assert.match(src('orbit/Stand.jsx'), /v\.ring && !\(v\.ring\.state === 'unread' && v\.session\) \? <SessionRing ring=\{v\.ring\} \/>/);
});

test('the line is for the evening hours and This morning, reads one route, and sends nothing', () => {
  assert.match(src('orbit/Overview.jsx'), /\{bed && <FilledLine day=\{bed\.night\} now=\{now\} card cardCount=\{payload\?\.cardCount\} \/>\}/);
  assert.match(src('orbit/Morning.jsx'), /\{takesThree\(view\) && <FilledLine day=\{yesterdayOf\(now\)\} now=\{now\} cardCount=\{cardCount\} \/>\}/);
  assert.match(src('orbit/UpNext.jsx'), /<SessionRing ring=\{ring\}>\{v\.heading\}<\/SessionRing>/);
  const code = src('orbit/Filled.jsx');
  assert.deepEqual(code.match(/fetch\([^)]*/g), ["fetch('/api/filled', { cache: 'no-store', signal: AbortSignal.timeout(10_000"]);
  assert.doesNotMatch(code, /method:|localStorage|Notification/);
  assert.doesNotMatch(src('orbit/filled.css'), /#[0-9a-f]{3,8}\b|rgb/i, 'only the page\'s own colours');
});
