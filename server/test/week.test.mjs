// "The week in a minute" (lib/week.mjs, lib/week-routes.mjs; docs/readme/the-week-in-a-minute.md): when
// the card stands, what each number is made of, and what is left out. Every commit, answer, card and
// percent is invented. Nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SWAP_SAY } from '../lib/story-note.mjs';
import { createWeek, fullness, namesIn, tapsIn, weekAt, weekIdOf, weekLines, LOOKS_AT_ONCE, NAMES_SAID, NUMBERS_MIN, WEEK_ID } from '../lib/week.mjs';
import { createWeekRoutes, WEEK_PATH } from '../lib/week-routes.mjs';
import { createStarts } from '../lib/starts.mjs';
import { createCheckoutReader, PAGE_PATHS, SERVER_PATHS } from '../lib/heal-programs.mjs';
import { choiceRef, choiceSay } from '../lib/choice-note.mjs';
import { createSpeech, speakable } from '../lib/chat-speech.mjs';
import { TRY_ROWS } from '../lib/tried-text.mjs';
import { idOf } from '../lib/morning-words.mjs';
import { isMorningId, isWeekId, speechUrl } from '../../web/src/lib/orbit/speech.js';
import { makeChatEnv } from './helpers/chat-env.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
// June 2031: the 8th is a Sunday, and no clock changes near it.
const at = (d, h = 12, m = 0, s = 0) => new Date(2031, 5, d, h, m, s).getTime();
const FROM = at(1, 18), TO = at(8, 18), UNTIL = at(10, 0), WEEK = { before: new Date(2031, 4, 25, 18).getTime(), from: FROM, to: TO, until: UNTIL };
const sha = c => c.repeat(40);

// ---- when it stands ----

test('from Sunday at 6 PM until Monday is over, and at no other time', () => {
  for (const t of [at(8, 17, 59, 59), at(8, 0), at(7, 18), at(3), UNTIL, UNTIL + HOUR]) assert.equal(weekAt(t), null, new Date(t).toString());
  for (const t of [TO, TO + 1, at(8, 23, 59), at(9, 0), at(9, 12), at(9, 23, 59, 59), UNTIL - 1]) assert.deepEqual(weekAt(t), WEEK, new Date(t).toString());
});

test('over the New Year, and over both clock changes: always from Sunday 6 PM to Sunday 6 PM by the clock on the wall', () => {
  const was = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const t = (y, m, d, h) => new Date(y, m - 1, d, h).getTime();
    assert.deepEqual(weekAt(t(2027, 1, 3, 20)), { before: t(2026, 12, 20, 18), from: t(2026, 12, 27, 18), to: t(2027, 1, 3, 18), until: t(2027, 1, 5, 0) });
    // The clocks go forward on the card's own Sunday, and back on another's.
    const spring = weekAt(t(2027, 3, 14, 19)), autumn = weekAt(t(2027, 11, 7, 19));
    assert.deepEqual([spring.from, spring.to, (spring.to - spring.from) / HOUR], [t(2027, 3, 7, 18), t(2027, 3, 14, 18), 167]);
    assert.deepEqual([autumn.from, autumn.to, (autumn.to - autumn.from) / HOUR], [t(2027, 10, 31, 18), t(2027, 11, 7, 18), 169]);
    assert.deepEqual([(weekAt(t(2027, 3, 21, 18)).from - spring.to), weekAt(t(2027, 11, 14, 18)).from - autumn.to], [0, 0], 'no minute between two weeks, and none twice');
    assert.equal(weekAt(t(2027, 3, 21, 18)).before, spring.from, 'the week before is the one that was shown');
    assert.equal(weekAt(t(2027, 3, 14, 18) - 1), null);
    assert.equal(weekAt(t(2027, 11, 7, 18) - 1), null);
  } finally {
    if (was === undefined) delete process.env.TZ; else process.env.TZ = was;
  }
});

// ---- the restarts with something new ----

async function startsOf(list, { on = true, last = list.at(-1) } = {}) {
  const s = createStarts({ on, store: { read: async () => ({ starts: list.slice(0, -1).map(([t, c]) => ({ at: t, commit: c })) }), write: async () => {} }, startedAt: last[0], log: () => {} });
  await s.note(last[1]);
  return s;
}

test('starts: each version that first ran in the week, with the one before it', async () => {
  const s = await startsOf([[at(1, 9), sha('a')], [at(1, 18), sha('b')], [at(2), sha('b')], [at(3), sha('c')], [at(4), sha('b')], [at(5), sha('c')], [at(6), sha('d')], [TO, sha('e')], [TO + 1, sha('f')]]);
  // The one at the week's first moment is the week before's; the same again, back, and forward again are no news.
  assert.deepEqual(s.firstRuns(FROM, TO), { state: 'ok', runs: [[sha('b'), sha('c')], [sha('c'), sha('d')], [sha('d'), sha('e')]] });
  assert.deepEqual((await startsOf([[at(1, 9), sha('a')], [at(1, 10), sha('b')]])).firstRuns(FROM, TO), { state: 'ok', runs: [] }, 'a week with no start');
});

test('starts that can\'t be told: none kept from before the week, a start with no commit, nothing read', async () => {
  const unread = { state: 'unread' };
  assert.deepEqual((await startsOf([[at(2), sha('a')], [at(3), sha('b')]])).firstRuns(FROM, TO), unread, 'the file began inside the week');
  assert.deepEqual((await startsOf([[at(1), sha('a')], [at(3), null]])).firstRuns(FROM, TO), unread);
  assert.deepEqual((await startsOf([[at(1), null], [at(3), sha('b')]])).firstRuns(FROM, TO), unread);
  assert.deepEqual((await startsOf([[at(1), sha('a')], [at(3), sha('b')], [TO + HOUR, null]])).firstRuns(FROM, TO), { state: 'ok', runs: [[sha('a'), sha('b')]] }, 'one after the week spoils nothing');
  assert.deepEqual(createStarts({ on: true, store: null, startedAt: 9 }).firstRuns(FROM, TO), unread, 'before the start is noted');
  assert.deepEqual((await startsOf([[at(1), sha('a')]], { on: false })).firstRuns(FROM, TO), { state: 'off' });
});

test('a commit that touches tests or notes alone is no news; git\'s cut answer is none at all', async () => {
  const asked = [];
  let out = '';
  const c = createCheckoutReader({ gitRead: 'g', repo: '/r', run: async (_, __, { args }) => { asked.push(args); return out; } });
  assert.equal(await c.news(sha('a'), sha('b')), false);
  assert.deepEqual(asked[0], ['diff', '--name-only', sha('a'), sha('b'), '--', ...SERVER_PATHS, ...PAGE_PATHS], 'docs/, bin/ and web/test/ are not asked for');
  for (const [files, news] of [['server/test/a.test.mjs\nserver/test/helpers/b.mjs\n', false], ['server/lib/a.mjs\nserver/test/a.test.mjs\n', true], ['web/src/orbit/A.jsx\n', true], ['server/testing.mjs\n', true]]) { out = files; assert.equal(await c.news(sha('a'), sha('b')), news, files); }
  out = 'server/test/a.test.mjs\n[git-read: output cut at 200000 characters]\n';
  await assert.rejects(c.news(sha('a'), sha('b')), { code: 'cut' });
  for (const bad of [[null, sha('b')], [sha('a'), 'HEAD']]) await assert.rejects(c.news(...bad), { code: 'not-a-commit' });
});

// ---- the taps ----

let made = 0;
const msg = (t, more) => ({ id: `m_test${String(++made).padStart(6, '0')}`, at: t, from: 'jeff', kind: 'chat', text: '', meta: null, ...more });
const answer = (t, item, choice = null, more = {}) => msg(t, { text: choice ? '' : 'Some words', meta: { about: { item, shown: 'e'.repeat(64), choice, ...more } } });
const button = (t, message, letter = 'a') => msg(t, { text: choiceSay(letter), meta: { ref: choiceRef({ message, sentAt: t - MIN, letter, shown: 'd'.repeat(64) }) } });
const story = (t, id, no, more = {}, text = 'A windy day') => msg(t, { text, meta: { ref: { type: 'story', id, no, swap: false, state: 'open', changed: false, more: false, part: 1, parts: 1, ...more } } });
const verdict = (t, behavior = 'allow') => msg(t, { kind: 'verdict', text: behavior, meta: { requestId: 'abcde', behavior, answeredAt: t } });
const thread = list => list.map((m, i) => ({ seq: i + 1, ...m }));
const old = () => msg(at(1, 9), { text: 'Hello' });
const ITEM = n => `aa45aa45-0000-4000-8000-00000000000${n}`;

test('questions: answered on their cards, with a button in Chat or as the question of the day, each once; what is no answer is not one', () => {
  const list = thread([
    old(), answer(FROM, ITEM(1), 'yes'), // the week before's last moment
    answer(at(2), ITEM(1), 'a'), answer(at(2, 13), ITEM(2)), answer(at(3), ITEM(3), 'done'),
    answer(at(3, 13), ITEM(2), 'b', { replaces: { id: 'm_test000002', at: at(2, 13), choice: null, words: true } }), // answered again
    answer(at(4), ITEM(4), 'steps'), answer(at(4), ITEM(5), 'drop'),
    button(at(5), 'm_lead000001'), button(at(5, 12, 1), 'm_lead000001', 'b'), button(at(5, 13), 'm_lead000002', 'b'),
    msg(at(5), { text: '(b)' }), msg(at(6), { from: 'jarvis', text: 'Hi' }),
    answer(TO, ITEM(6), 'no'), answer(TO + 1, ITEM(7), 'no')
  ]);
  assert.deepEqual(tapsIn(list, FROM, TO), { questions: 6, cards: 0 });
});

test('the question of the day: one however many messages its answer took; a swap, and a record that is not whole, are none', () => {
  const list = thread([
    old(), story(FROM, 'canoe', 1), // the week before's last moment
    story(at(2), 'kite', 2, { parts: 2 }), story(at(2, 13), 'kite', 2, { part: 2, parts: 2 }), story(at(3), 'kite', 2, { more: true, state: 'filed' }),
    story(at(3), 'lantern', 3), story(at(4), 'ladder', 4, { swap: true }, SWAP_SAY), story(at(4), 'ladder', 4, { state: 'lost' }), story(at(4), 'Not An Id', 5),
    story(TO, 'harbour', 6), story(TO + 1, 'meadow', 7)
  ]);
  assert.deepEqual(tapsIn(list, FROM, TO), { questions: 3, cards: 0 });
  // One whose id is another question's own never hides it.
  assert.deepEqual(tapsIn(thread([old(), button(at(2), 'm_lead000001'), story(at(3), 'm-lead000001', 1), answer(at(4), ITEM(1), 'a')]), FROM, TO), { questions: 3, cards: 0 });
});

test('approval cards: Allow and Deny alone, by when they were tapped', () => {
  const list = thread([old(), verdict(FROM), verdict(FROM + 1), verdict(at(3), 'deny'), verdict(TO), verdict(TO + 1), msg(at(4), { from: 'jarvis', kind: 'permission' }), msg(at(4), { from: 'system', kind: 'verdict', meta: { behavior: 'allow' } }), msg(at(4), { kind: 'verdict', meta: { behavior: 'maybe' } }), msg(at(4), { kind: 'verdict' })]);
  assert.deepEqual(tapsIn(list, FROM, TO), { questions: 0, cards: 3 });
});

test('a thread that began inside the week, or lost a line in it, is not counted', () => {
  assert.equal(tapsIn(thread([verdict(at(2))]), FROM, TO), null);
  assert.equal(tapsIn([], FROM, TO), null);
  for (const none of [null, undefined, 'x']) assert.equal(tapsIn(none, FROM, TO), null);
  const list = thread([old(), msg(at(1, 10)), verdict(at(2)), verdict(at(3)), msg(TO + 1), msg(TO + 2), msg(TO + 3)]);
  const without = i => list.filter((_, n) => n !== i);
  assert.equal(tapsIn(without(2), FROM, TO), null, 'a line of the week');
  assert.equal(tapsIn(without(3), FROM, TO), null);
  assert.equal(tapsIn(without(4), FROM, TO), null, 'one lost on its last edge may have been in it');
  assert.deepEqual(tapsIn(without(5), FROM, TO), { questions: 0, cards: 2 }, 'a line lost after it');
  assert.deepEqual(tapsIn([{ ...old(), seq: 1 }, { ...list[1], seq: 7 }, ...list.slice(2).map((m, i) => ({ ...m, seq: 8 + i }))], FROM, TO), { questions: 0, cards: 2 }, 'or before it');
});

// ---- how full the sessions ended ----

const iso = t => new Date(t).toISOString();
const read = (t, pct, reset) => ({ t, limits: [{ label: 'Current session', pct, resetsAt: iso(reset) }] });
// Sessions of five hours one after another from `from` to `to`, each read every ten minutes and ending at `pct`.
function sessions(from, to, pct) {
  const out = [];
  for (let s = from, n = 0; s < to; s += 5 * HOUR, n++) {
    const end = s + 5 * HOUR, full = typeof pct === 'function' ? pct(n) : pct;
    for (let t = s + MIN; t < end && t <= to; t += 10 * MIN) out.push(read(t, Math.round((full * (t - s)) / (end - 9 * MIN - s)), end));
  }
  return out;
}
const TWO = () => [...sessions(WEEK.before - 5 * HOUR, FROM, 40), ...sessions(FROM + 6 * HOUR, TO, n => (n % 2 ? 60 : 80))];

test('the average of the sessions that ended in the week, and the week before\'s', () => {
  const got = fullness(TWO(), WEEK);
  assert.deepEqual(got, { pct: 70, was: 40 });
  assert.deepEqual(fullness([...TWO(), ...sessions(TO + MIN, TO + 30 * HOUR, 5)], WEEK), got, 'what came after it changes nothing on Monday');
});

test('the week before not read: this week stands alone; this week not read well enough: nothing', () => {
  const all = TWO();
  assert.deepEqual(fullness(all.filter(r => r.t > FROM - HOUR), WEEK), { pct: 70, was: null });
  assert.equal(fullness(all.filter(r => r.t > FROM + 7 * HOUR), WEEK), null, 'the readings began inside the week');
  assert.equal(fullness(all.filter(r => r.t < at(4) || r.t > at(5, 13)), WEEK), null, 'more than a day of it without a reading');
  assert.equal(fullness(all.filter(r => r.t < at(4) || r.t > at(4, 13)), WEEK)?.pct > 60, true, 'an hour is no matter');
  // Read, but never near its end: more than one in five like that and no average stands for the week.
  const cut = every => all.filter(r => { const end = Date.parse(r.limits[0].resetsAt); return r.t < FROM || end - r.t > 20 * MIN || Math.floor((end - FROM) / (5 * HOUR)) % every !== 0; });
  assert.deepEqual([1, 3].map(n => fullness(cut(n), WEEK)), [null, null]);
  assert.ok(fullness(cut(8), WEEK).pct > 60, 'one in eight is no matter');
  assert.equal(fullness([], WEEK), null);
  assert.equal(fullness([read(at(1, 9), 10, at(1, 14))], WEEK), null);
});

// ---- the new things ----

test('new: the names on the Overview of what came in the week, the newest first; none he hid, none that is off', () => {
  const rows = [
    { id: 'aa', name: 'Old one', since: '2031-06-01' }, { id: 'bb', name: 'Check this {device}', since: '2031-06-02' }, { id: 'cc', name: 'Hidden', since: '2031-06-05' },
    { id: 'dd', name: 'Turned off', since: '2031-06-05' }, { id: 'ee', name: 'Bell', since: '2031-06-05' }, { id: 'ff', name: 'Desk', since: '2031-06-05' }, { id: 'gg', name: 'Today', since: '2031-06-08' }, { id: 'hh', name: 'Later', since: '2031-06-09' }
  ];
  const seen = { aa: {}, bb: {}, cc: { hidden: true }, ee: { iphone: 'worked' }, ff: {}, gg: {}, hh: {} };
  assert.deepEqual(namesIn(seen, FROM, TO, rows), ['Today', 'Bell', 'Desk', 'Check this device']);
  assert.deepEqual(namesIn(null, FROM, TO, rows), []);
  assert.deepEqual(namesIn({}, FROM, TO), []);
});

// ---- the words ----

test('a whole week, to the letter', () => {
  assert.deepEqual(weekLines({ updates: 12, taps: { questions: 9, cards: 14 }, full: { pct: 40, was: 30 }, names: ['Bell', 'Desk', 'Ring'] }), [
    'JarvisOS restarted with something new 12 times.',
    'You answered 9 questions on their cards, with a button in Chat or as the question of the day, and tapped Allow or Deny on 14 approval cards in JarvisOS.',
    'The sessions ended 40% full on average, up from 30% the week before.',
    'New: Bell, Desk and Ring.'
  ]);
});

test('one, none, down and the same are said as they are', () => {
  const say = x => weekLines({ updates: 1, taps: { questions: 1, cards: 1 }, full: { pct: 50, was: null }, names: [], ...x });
  assert.deepEqual(say(), ['JarvisOS restarted with something new once.', 'You answered 1 question on its card, with a button in Chat or as the question of the day, and tapped Allow or Deny on 1 approval card in JarvisOS.', 'The sessions ended 50% full on average.']);
  // A page built without a restart, and a card answered somewhere else, are not counted: neither line denies them.
  assert.equal(say({ updates: 0 })[0], 'JarvisOS did not restart with anything new.');
  assert.equal(say({ taps: { questions: 0, cards: 2 } })[1], 'You answered no question on its card, with a button in Chat or as the question of the day, and tapped Allow or Deny on 2 approval cards in JarvisOS.');
  assert.equal(say({ taps: { questions: 2, cards: 0 } })[1], 'You answered 2 questions on their cards, with a button in Chat or as the question of the day, and no approval card in JarvisOS.');
  assert.equal(say({ taps: { questions: 0, cards: 0 } })[1], 'You answered no question on its card, with a button in Chat or as the question of the day, and no approval card in JarvisOS.');
  assert.equal(say({ full: { pct: 50, was: 61 } })[2], 'The sessions ended 50% full on average, down from 61% the week before.');
  assert.equal(say({ full: { pct: 50, was: 50 } })[2], 'The sessions ended 50% full on average, the same as the week before.');
  assert.equal(say({ names: ['Bell'] })[3], 'New: Bell.');
  assert.equal(say({ names: ['A', 'B', 'C', 'D'] })[3], 'New, among others: A, B and C.', `${NAMES_SAID} at most, and it says there are more`);
});

test('what can\'t be read is left out; under three numbers there are no words, whatever is new', () => {
  const taps = { questions: 4, cards: 5 }, full = { pct: 40, was: 30 }, names = ['Bell'];
  assert.equal(NUMBERS_MIN, 3);
  assert.equal(weekLines({ updates: null, taps, full, names }).length, 3);
  assert.equal(weekLines({ updates: 2, taps, full: null, names }).length, 3);
  assert.equal(weekLines({ updates: 2, taps: null, full, names }), null, 'the week before\'s percent is no number of its own');
  assert.equal(weekLines({ updates: null, taps, full: null, names }), null);
  assert.equal(weekLines({ updates: null, taps: null, full: null, names }), null);
});

// ---- the whole of it ----

const quietLog = () => { const lines = []; return { lines, log: l => lines.push(l) }; };
async function world({ clock = TO, list = [[at(1, 9), sha('a')], [at(2), sha('b')], [at(3), sha('c')], [at(4), sha('d')]], ...over } = {}) {
  const w = { t: clock, asked: [], ...quietLog() };
  const s = await startsOf(list);
  w.messages = thread([old(), answer(at(2), ITEM(1), 'yes'), verdict(at(3)), verdict(at(4), 'deny')]);
  w.parts = {
    starts: s, news: async (a, b) => { w.asked.push([a[0], b[0]]); return b !== sha('c'); },
    messages: () => w.messages, history: () => ({ ok: true, readings: TWO() }), tried: async () => Object.fromEntries(TRY_ROWS.map(r => [r.id, {}])), ...over
  };
  w.week = createWeek({ ...w.parts, now: () => w.t, log: w.log });
  return w;
}
const LINES = ['JarvisOS restarted with something new 2 times.', 'You answered 1 question on its card, with a button in Chat or as the question of the day, and tapped Allow or Deny on 2 approval cards in JarvisOS.', 'The sessions ended 70% full on average, up from 40% the week before.'];

test('Sunday before six there is nothing and nothing is read; at six the card; the same until Monday is over', async () => {
  const w = await world({ clock: TO - 1 });
  assert.equal(await w.week.make(), null);
  assert.deepEqual(w.asked, []);
  w.t = TO;
  const got = await w.week.make();
  assert.deepEqual(got, { id: weekIdOf(got.text), from: FROM, to: TO, until: UNTIL, answers: true, lines: LINES, text: `The week up to Sunday, June 8th. ${LINES.join(' ').replaceAll('%', ' percent')} That’s it.` });
  assert.match(got.id, WEEK_ID);
  w.t = UNTIL - 1;
  // What he does on Sunday night and on Monday is the next week's.
  w.messages = [...w.messages, { ...answer(TO + HOUR, ITEM(2), 'no'), seq: 5 }, { ...verdict(at(9)), seq: 6 }];
  assert.deepEqual(await w.week.make(), got);
  w.t = UNTIL;
  assert.equal(await w.week.make(), null);
  assert.deepEqual(w.lines, []);
});

test('a restart of the server on Sunday evening, onto a new version, changes no word', async () => {
  const w = await world({ clock: TO + 5 * MIN });
  const before = await w.week.make();
  const after = await world({ clock: TO + HOUR, list: [[at(1, 9), sha('a')], [at(2), sha('b')], [at(3), sha('c')], [at(4), sha('d')], [TO + 30 * MIN, sha('e')]] });
  assert.deepEqual(await after.week.make(), before);
  assert.equal(await after.week.text(before.id), before.text, 'and the voice goes on by the same id');
  // Down at six, and up again only on Monday: the card is there from then on.
  const late = await world({ clock: at(9, 8), list: [[at(1, 9), sha('a')], [at(2), sha('b')], [at(3), sha('c')], [at(4), sha('d')], [at(9, 7), sha('e')]] });
  assert.deepEqual(await late.week.make(), before);
});

test('each source missing or damaged costs its own number alone, and is said once in fixed words', async () => {
  const boom = () => { throw Object.assign(new Error('/private/x boom'), { code: 'EACCES' }); };
  const without = async (over, gone, logged = 1) => {
    const w = await world(over);
    const got = await w.week.make();
    assert.deepEqual(got.lines, LINES.filter((_, i) => i !== gone), Object.keys(over)[0]);
    await w.week.make();
    assert.equal(w.lines.length, logged, w.lines.join('\n'));
    assert.doesNotMatch(w.lines.join('\n'), /private|boom/);
    return got;
  };
  await without({ news: boom }, 0);
  await without({ news: null }, 0, 0);
  await without({ starts: { firstRuns: boom } }, 0);
  await without({ starts: { firstRuns: () => ({ state: 'unread' }) } }, 0, 0);
  await without({ starts: { firstRuns: () => ({ state: 'off' }) } }, 0, 0);
  await without({ history: boom }, 2);
  await without({ history: () => ({ ok: false, readings: TWO() }) }, 2, 0);
  await without({ history: () => ({ ok: true, readings: [] }) }, 2, 0);
  assert.deepEqual((await (await world({ tried: boom })).week.make()).lines, LINES, 'the names are no number');
  for (const messages of [boom, () => null, () => []]) assert.equal(await (await world({ messages })).week.make(), null, 'without the chat two are left');
});

test('a week with no start says so, and asks git nothing', async () => {
  const w = await world({ list: [[at(1, 9), sha('a')], [at(1, 10), sha('b')]] });
  assert.equal((await w.week.make()).lines[0], 'JarvisOS did not restart with anything new.');
  assert.deepEqual(w.asked, []);
});

test('git is asked once for each version, a few at a time, by two pages at once too; one that failed is asked again', async () => {
  const many = Array.from({ length: 14 }, (_, i) => [at(2, 1 + i), String.fromCharCode(97 + (i % 6)).repeat(39) + i.toString(16).slice(-1)]);
  let busy = 0, most = 0, fail = true;
  const asked = [];
  const news = async (a, b) => { asked.push(b); most = Math.max(most, ++busy); await new Promise(ok => setTimeout(ok, 2)); busy--; if (fail && b === many[9][1]) throw new Error('no'); return true; };
  const w = await world({ list: [[at(1, 9), sha('9')], ...many], news });
  const [a, b] = await Promise.all([w.week.make(), w.week.make()]);
  assert.deepEqual([a, a.lines.length], [b, 2]);
  assert.equal(new Set(asked).size, asked.length, 'no version twice');
  assert.equal(most, LOOKS_AT_ONCE);
  fail = false;
  assert.equal((await w.week.make()).lines[0], 'JarvisOS restarted with something new 14 times.');
  assert.ok(asked.length <= 15, String(asked.length));
  const n = asked.length;
  await w.week.make();
  assert.equal(asked.length, n, 'what is known is kept');
});

test('the words by their id: the ones handed out, else made anew; no other id, and none once it is over', async () => {
  const w = await world();
  const { id, text } = await w.week.make();
  assert.ok(isWeekId(id) && !isMorningId(id) && speechUrl(id) === `/api/chat/speech/${id}`, 'the page knows it, and not as This morning\'s');
  assert.notEqual(idOf(text), id);
  assert.equal(await (await world()).week.text(id), text, 'asked for before a page asked for the card');
  for (const other of ['k_0000000000000000', `${id}0`, id.toUpperCase(), null, 7, idOf(text)]) assert.equal(await w.week.text(other), null, String(other));
  w.t = UNTIL;
  assert.equal(await w.week.text(id), null);
});

test('about half a minute at its longest, and nothing in it is a command to `say`', () => {
  const lines = weekLines({ updates: 999, taps: { questions: 999, cards: 999 }, full: { pct: 100, was: 100 }, names: namesIn(Object.fromEntries(TRY_ROWS.map(r => [r.id, {}])), 0, at(1)) });
  const text = lines.join(' ');
  assert.ok(text.split(/\s+/).length < 90, text);
  assert.ok(speakable(text).includes('approval cards'));
  assert.doesNotMatch(text, /[[\]<>{}]/);
});

// ---- the route, and the Mac's voice over it ----

test('GET /api/week: to a paired device of the owner\'s alone, uncached, read only; a failure is fixed words', async t => {
  const e = await makeChatEnv();
  t.after(() => e.close());
  const w = await world(), said = [];
  let week = w.week;
  const mine = createWeekRoutes({ week: { make: () => week.make() }, speech: () => ({ voice: 'Test voice' }), devices: e.devices, login: 'owner@example.com', log: l => said.push(l) });
  e.extra.push(async (req, res) => (mine.owns(new URL(req.url, 'http://x').pathname) ? (await mine.handler(req, res), true) : false));
  const { cookie } = await e.pair('Test phone');
  const owner = { 'x-forwarded-for': '100.64.0.9', 'x-forwarded-host': 'mini.example-tailnet.ts.net', 'x-forwarded-proto': 'https', 'tailscale-user-login': 'owner@example.com' };
  const ask = (headers, method = 'GET') => e.call({ method, path: WEEK_PATH, headers });
  const r = await ask({ ...owner, cookie });
  assert.deepEqual([r.status, r.json, r.headers['cache-control']], [200, { week: await w.week.make(), speech: { voice: 'Test voice' } }, 'no-store']);
  w.t = TO - 1;
  assert.deepEqual((await ask({ ...owner, cookie })).json, { week: null, speech: { voice: 'Test voice' } });
  for (const [headers, status] of [[owner, 401], [{ ...owner, cookie: 'cr_device=forged' }, 401], [{ ...owner, 'tailscale-user-login': 'someone@example.com', cookie }, 403], [{ cookie }, 403]]) assert.equal((await ask(headers)).status, status);
  assert.equal((await ask({ ...owner, cookie }, 'DELETE')).status, 405);
  assert.deepEqual(['/api/week', '/api/week/', '/api/weeks'].map(mine.owns), [true, false, false]);
  assert.deepEqual(said, []);
  week = { make: async () => { throw new Error('/private/board boom'); } };
  assert.deepEqual([(await ask({ ...owner, cookie })).json, said.length], [{ error: 'internal error' }, 1]);
  assert.doesNotMatch(said[0], /private|boom/);
});

test('the Mac reads the card\'s words by their id, keeps no audio of them on disk and names no device', async t => {
  const w = await world(), { id, text } = await w.week.make();
  const cache = await mkdtemp(join(tmpdir(), 'week-speech-')), calls = [], lines = [];
  let e = null;
  const speech = createSpeech({
    store: { get: x => e.store.get(x) }, morning: async () => null, week: w.week.text, dir: join(cache, 'c'), voice: 'Evan (Enhanced)', log: l => lines.push(l),
    run: async (_, args) => {
      if (args[0] === '-v') return 'Evan (Enhanced)     en_US    # Hello! My name is Evan.\n';
      calls.push(await readFile(args[args.indexOf('-f') + 1], 'utf8'));
      await writeFile(args[args.indexOf('-o') + 1], Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from('ftypM4A '), Buffer.alloc(60, 7)]));
      return '';
    }
  });
  e = await makeChatEnv({ routes: { speech } });
  t.after(async () => { speech.stop(); await e.close(); await rm(cache, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  await speech.start(); await speech.refresh();
  lines.length = 0;
  const { cookie } = await e.pair('Test phone');
  const get = x => fetch(`http://127.0.0.1:${e.port}/api/chat/speech/${x}`, { headers: { cookie } }).then(r => r.status);
  assert.deepEqual([await get(id), await get(id), await get('k_0000000000000000'), await get(id.replace('k_', 'w_'))], [200, 200, 404, 404]);
  assert.deepEqual(calls, [speakable(text)], 'one render, held in memory');
  assert.deepEqual(lines, []);
});

// ---- the wiring ----

test('server.mjs: from the starts, git, the chat, the usage history and the new things; behind the Feed\'s rule; no push, no timer, no file', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const make = src.slice(src.indexOf('const week = createWeek({'), src.indexOf('const weekRoutes = createWeekRoutes({'));
  for (const s of ['starts,', '? (from, to) => ', '.news(from, to) : null', 'messages: () => chatStoreForFind?.newest(chatStoreForFind.size) ?? null,', 'history: from => ({ ok: history.status().ok, readings: history.recent(from) }),', 'tried: async () => (await tried.list()).rows']) assert.ok(make.includes(s), s);
  assert.ok(src.includes('const weekRoutes = createWeekRoutes({ week, speech: () => speech?.info() ?? null, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });'));
  const routed = src.indexOf("if (weekRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return weekRoutes.handler(req, res);");
  assert.ok(routed > 0 && routed < src.indexOf("if (req.url.startsWith('/api/')) return api(req, res);"));
  assert.ok(src.includes('morning: morning.text, week: id => week.text(id),'));
  const own = await readFile(new URL('../lib/week.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(own, /setInterval|sendAlert|notify\(|node:fs|child-process/);
});
