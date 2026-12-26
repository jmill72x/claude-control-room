// Not now on a Needs you card (src/lib/orbit/put-off.js; board f4d73848): the days it offers, what
// is out of the list, and the page's wiring. The desk's side is in orbit-answers.test.js, the
// server's in server/test/put-off.test.mjs. Every item and id is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanAway, isAway, splitAway, lastDay, dayChoices, inRange, shortDay, awayLine, dueOf } from '../src/lib/orbit/put-off.js';
import { questionText, NO_ANSWERS } from '../src/lib/orbit/answers.js';
import { waitingCards, waitingView } from '../src/lib/orbit/waiting.js';

const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const P = 'a'.repeat(64);
const NOW = new Date(2026, 4, 6, 9).getTime(); // a Wednesday
const item = (n, over = {}, ask = {}) => ({ id: ID(n), lane: 'idea', tag: 'Home', priority: 'P2', title: `Item ${n}`, text: 'x', ask: { kind: 'do', what: `Move shelf ${n}.`, ...ask }, ...over });
const entry = (n, until = '2026-05-09', over = {}) => ({ item: ID(n), shown: P, until, back: new Date(`${until}T07:00:00`).getTime(), due: '', priority: 'P2', ...over });
const list = (...items) => ({ today: '2026-05-06', hour: 7, days: 30, items });
const state = (raw, prints = {}) => ({ ...NO_ANSWERS, can: true, away: cleanAway(raw), prints });

test('the days: tomorrow, the next Saturday and Monday, each once with its date, and a date up to 30 days on', () => {
  const on = (today, t = {}) => dayChoices(t, { today, days: 30, items: {} });
  const words = c => c.quick.map(q => `${q.label} ${q.until} ${q.day}`);
  assert.deepEqual(words(on('2026-05-06')), ['Tomorrow 2026-05-07 Thu, May 7', 'Saturday 2026-05-09 Sat, May 9', 'Monday 2026-05-11 Mon, May 11']);
  assert.deepEqual([on('2026-05-06').min, on('2026-05-06').max], ['2026-05-07', '2026-06-05']);
  assert.deepEqual(words(on('2026-05-08')), ['Tomorrow 2026-05-09 Sat, May 9', 'Monday 2026-05-11 Mon, May 11'], 'a Friday: Saturday is tomorrow');
  assert.deepEqual(words(on('2026-05-09')), ['Tomorrow 2026-05-10 Sun, May 10', 'Monday 2026-05-11 Mon, May 11', 'Saturday 2026-05-16 Sat, May 16'], 'a Saturday: the next one');
  assert.deepEqual(words(on('2026-05-10')), ['Tomorrow 2026-05-11 Mon, May 11', 'Saturday 2026-05-16 Sat, May 16'], 'a Sunday');
  // Over both clock changes and the year's end.
  assert.deepEqual([words(on('2026-03-07'))[0], words(on('2026-10-31'))[0], words(on('2026-12-31'))[0]], ['Tomorrow 2026-03-08 Sun, Mar 8', 'Tomorrow 2026-11-01 Sun, Nov 1', 'Tomorrow 2027-01-01 Fri, Jan 1']);
  assert.equal(on('2026-10-20').max, '2026-11-19');
});

test('not offered on a P0 or on anything due today or overdue, and no day past the due date', () => {
  const on = t => dayChoices(t, { today: '2026-05-06', days: 30, items: {} });
  for (const t of [{ priority: 'P0' }, { due: '2026-05-06' }, { due: '2026-04-01' }, { due: '2026-05-07', ask: { time: '06:59' } }]) assert.equal(on(t), null, JSON.stringify(t));
  assert.deepEqual(on({ due: '2026-05-09' }).quick.map(q => q.label), ['Tomorrow', 'Saturday']);
  assert.deepEqual([on({ due: '2026-05-09' }).max, on({ due: '2026-05-09', ask: { time: '06:00' } }).max, on({ due: '2026-09-01' }).max], ['2026-05-09', '2026-05-08', '2026-06-05']);
  assert.deepEqual(on({ due: '2026-05-07' }).quick.map(q => q.until), ['2026-05-07'], 'due tomorrow: back that morning');
  assert.equal(dayChoices({}, null), null, 'a server from before it');
  const c = on({ due: '2026-05-09' });
  assert.deepEqual(['2026-05-06', '2026-05-07', '2026-05-09', '2026-05-10', '', 'x', '2026-05-32'].map(d => inRange(d, c)), [false, true, true, false, false, false, false]);
  assert.equal(lastDay({}, 'x', 30), null);
  assert.deepEqual([shortDay('2026-05-09'), shortDay('nope'), awayLine(4)], ['Sat, May 9', '', 'Put off · 4']);
});

test('what the server says is checked field by field; a list that is not whole hides nothing', () => {
  assert.equal(Object.keys(cleanAway(list(entry(1), entry(2))).items).length, 2);
  for (const bad of [null, undefined, [], 7, {}, { today: '2026-05-06', days: 30 }, { today: 'x', days: 30, items: [] }, { today: '2026-05-06', items: [] }]) assert.equal(cleanAway(bad), null);
  const odd = [null, 7, {}, entry(1, '2026-05-09', { shown: 'x' }), entry(1, '2026-02-30'), entry(1, '2026-05-09', { back: null }), entry(1, '2026-05-09', { due: null }), entry(1, '2026-05-09', { priority: undefined }), entry(1, '2026-05-09', { priority: 'P9' }), { ...entry(1), item: 7 }];
  assert.deepEqual(cleanAway(list(...odd)).items, {});
  assert.deepEqual(splitAway([item(1)], state(null), questionText, NOW).away, []);
  assert.equal(isAway(cleanAway(list()), { id: 'constructor', due: '' }, null, NOW), false);
  assert.equal(isAway({ items: Object.create({ [ID(1)]: entry(1) }) }, item(1), null, NOW), false, 'only an entry of its own');
  assert.equal(isAway(cleanAway(list()), { id: '__proto__' }, P, NOW), false);
});

test('put off: out of the count, the tiles, the places and the list, folded with its day; back at its moment, or at once when it changes', () => {
  const items = [item(1), item(2, {}, { where: 'mini' }), item(3, { due: '2026-05-10' }), item(4, { priority: 'P1' })];
  const see = (board, s, now = NOW) => {
    const { here, away } = splitAway(board, s, questionText, now);
    const v = waitingView(waitingCards({ items: here, today: '2026-05-06', roster: { agents: [], tagOwners: {} }, toPushEnv: null, now }));
    return { total: v.total, due: v.tiles.find(t => t.id === 'due').n, decide: v.tiles.find(t => t.id === 'decide').n, places: v.places.length, empty: v.empty, away: away.map(a => `${a.title} ${a.until}`) };
  };
  assert.deepEqual(see(items, state(list())), { total: 4, due: 1, decide: 3, places: see(items, state(list())).places, empty: null, away: [] });
  assert.ok(see(items, state(list())).places > 0);
  const s = state(list(entry(2, '2026-05-11'), entry(3, '2026-05-09', { due: '2026-05-10' })));
  assert.deepEqual(see(items, s), { total: 2, due: 0, decide: 2, places: 0, empty: null, away: ['Item 3 2026-05-09', 'Item 2 2026-05-11'] });
  assert.equal(see(items, s, new Date(2026, 4, 9, 6, 59, 59).getTime()).total, 2);
  assert.deepEqual(see(items, s, new Date(2026, 4, 9, 7).getTime()).away, ['Item 2 2026-05-11']);
  const changed = (n, over, ask) => items.map(t => (t.id === ID(n) ? { ...t, ...over, ask: { ...t.ask, ...ask } } : t));
  assert.deepEqual(['P0', 'P1', 'P2', 'P3', undefined].map(priority => see(changed(2, { priority }), s).total), [3, 3, 2, 2, 2]);
  assert.equal(see(changed(2, { due: '2026-05-20' }), s).total, 3);
  assert.equal(see(changed(3, { due: '2026-05-08' }), s).total, 3);
  assert.equal(see(changed(3, {}, { time: '10:00' }), s).total, 3);
  assert.equal(see(changed(3, { due: undefined }), s).total, 2, 'its date taken off is no reason to be back');
  // By its hash: known and the same, known and another, not known yet.
  const q = questionText(items[1]);
  assert.deepEqual([P, 'b'.repeat(64), null].map(p => see(items, { ...s, prints: { [q]: p } }).total), [2, 3, 2]);
  assert.deepEqual(see(changed(2, { lane: 'done' }), s).away, ['Item 3 2026-05-09']);
  assert.deepEqual(see(items, { ...s, can: false }).away, []);
  assert.equal(dueOf(changed(3, {}, { time: '10:00' })[2]), '2026-05-10 10:00');
});

const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');

test('only a board item\'s card has Not now; its days are off when the card is, and everything that counts takes the list without them', () => {
  const jsx = read('PutOff.jsx'), box = read('AnswerBox.jsx'), panel = read('Waiting.jsx');
  assert.match(box, /\{!view\.replacing && \(\n {8}<div className="o-later-two">\n {10}<NotNow card=\{card\} view=\{view\} answers=\{answers\} \/>\n {10}<DropIt key=\{card\.answer\.question\} card=\{card\} view=\{view\} answers=\{answers\} now=\{now\} \/>\n {8}<\/div>\n {6}\)\}\n {6}<JarvisReply reply=\{view\.reply\} \/>\n {4}<\/div>\n {2}\);\n\}/, 'on an open question, never an answered one');
  assert.equal((box.match(/<NotNow /g) ?? []).length, 1);
  for (const f of ['HomeCard.jsx', 'Finding.jsx', 'Acks.jsx', 'MachineAsk.jsx', 'Waiting.jsx']) assert.equal(/<NotNow|notNow\(card/.test(read(f)), false, f);
  assert.equal((jsx.match(/onClick=\{\(\) => put\(/g) ?? []).length, 2);
  assert.match(jsx, /disabled=\{!view\.later\} onClick=\{\(\) => put\(c\.until\)\}/);
  assert.match(jsx, /disabled=\{!view\.later \|\| !inRange\(day, choices\)\} onClick=\{\(\) => put\(day\)\}/);
  assert.match(jsx, /if \(away === null\) return <p className="o-answer-note">\{card\.answer\.task \? 'Done, Send me the steps and Not now come' : 'Not now comes'\} \{NO_NOT_NOW\}<\/p>;/);
  assert.match(readFileSync(new URL('../src/lib/orbit/needs.js', import.meta.url), 'utf8'), /const \{ here, away \} = splitAway\(board\.todos, answers\?\.state, questionText, now, reminded\);\s*const cards = waitingCards\(\{\s*items: here,/);
  // The whole list twice more: for the titles of what he answered (outcomes.js) and for what Ask Jarvis
  // takes along from a pick's row (Picks.jsx). Neither counts a card.
  assert.equal((panel.match(/board\.todos/g) ?? []).length, 2);
  assert.match(panel, /<PicksScreen [^\n]* items=\{board\.todos\}/);
  assert.match(panel, /<Outcomes view=\{answers \? outcomesView\(answers\.state, board\.todos, away\.map\(a => a\.item\), now\) : null\}/);
  assert.match(panel, /\{answers && <PutOffList away=\{away\} answers=\{answers\} line=\{awayLine\} \/>\}/);
  assert.equal(/setTimeout|setInterval|localStorage|sessionStorage|fetch\(/.test(jsx), false, 'kept on the server alone');
});

test('light and dark: only the page\'s and the card\'s own colours, and 16px in the date box', () => {
  const css = read('put-off.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  assert.match(/\.o-later-date \{([^}]*)\}/.exec(css)[1], /font-size: 16px/);
  // The date box's own icon follows the page (.o-main says dark), and the dark card on a light one.
  assert.equal(/color-scheme: light/.test(css), false);
  assert.match(css, /\.o-wcard-hot \.o-later-date \{ color-scheme: dark; \}/);
  assert.match(css, /prefers-reduced-motion/);
});
