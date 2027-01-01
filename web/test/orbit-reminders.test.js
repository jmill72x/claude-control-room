// Remind me (src/lib/orbit/reminders.js, RemindMe.jsx, useReminders.js; board 54b42be4): the times
// offered at each hour, the words, the desk, the cards in Needs you, and a tapped notification's
// address. The server's half is server/test/reminders.test.mjs. Every item is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  quickTimes, dayTime, lastAt, boxValue, pickedAt, pickProblem, isNight, cleanReminders, canRemind, reminderOf, dueReminders, goesTo, NO_DEVICE, NO_REMINDERS,
  itemOfRef, createReminderDesk, answersEnding, HOLD_MS, MAX_DAYS, NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR
} from '../src/lib/orbit/reminders.js';
import { waitingCards, waitingView } from '../src/lib/orbit/waiting.js';
import { splitAway } from '../src/lib/orbit/put-off.js';
import { runList } from '../src/lib/orbit/question-run.js';
import { beforeBedView } from '../src/lib/orbit/before-bed.js';
import { parseRoute, reminderHash } from '../src/lib/orbit/page.js';

const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
const MIN = 60e3, HOUR = 60 * MIN;
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const REF = n => String(n).padStart(16, '0');
const on = (h, mi = 0, d = 22) => new Date(2026, 11, d, h, mi).getTime(); // Dec 22, 2026, a Tuesday
const said = now => quickTimes(now).map(c => `${c.label}: ${dayTime(c.at)}`);

// ---- the times ----

test('the times read sensibly at every hour, the soonest first, and always with their day', () => {
  assert.deepEqual(said(on(14, 20)), ['In 1 hour: Tue, Dec 22, 3:20 PM', 'This evening: Tue, Dec 22, 7:00 PM', 'Tomorrow morning: Wed, Dec 23, 8:00 AM']);
  // This evening ends as a choice once it is no later than In 1 hour.
  assert.deepEqual(said(on(17, 59))[1], 'This evening: Tue, Dec 22, 7:00 PM');
  assert.deepEqual(said(on(18, 0)), ['In 1 hour: Tue, Dec 22, 7:00 PM', 'Tomorrow morning: Wed, Dec 23, 8:00 AM', 'Tomorrow evening: Wed, Dec 23, 7:00 PM']);
  assert.deepEqual(said(on(23, 0)), ['In 1 hour: Wed, Dec 23, 12:00 AM', 'Tomorrow morning: Wed, Dec 23, 8:00 AM', 'Tomorrow evening: Wed, Dec 23, 7:00 PM']);
  // After midnight "tomorrow morning" would be a day late: it is this one.
  assert.deepEqual(said(on(0, 30, 23)), ['In 1 hour: Wed, Dec 23, 1:30 AM', 'This morning: Wed, Dec 23, 8:00 AM', 'This evening: Wed, Dec 23, 7:00 PM']);
  assert.deepEqual(said(on(5, 0)), ['In 1 hour: Tue, Dec 22, 6:00 AM', 'This evening: Tue, Dec 22, 7:00 PM', 'Tomorrow morning: Wed, Dec 23, 8:00 AM']);
  for (let m = 0; m < 24 * 60; m++) {
    const now = on(0) + m * MIN + 31_000;
    const all = quickTimes(now);
    assert.equal(new Set(all.map(c => c.at)).size, 3, dayTime(now));
    assert.ok(all.every((c, i) => c.at > now && c.at % MIN === 0 && (i === 0 || c.at > all[i - 1].at)));
    assert.ok(all.find(c => c.label === 'In 1 hour').at > now + 59 * MIN);
  }
});

test('a picked time: the box and back, not in the past, 30 days at most, and nothing half typed', () => {
  const now = on(14, 20) + 5000;
  for (const t of [on(3, 7), on(23, 59), lastAt(now)]) assert.equal(pickedAt(boxValue(t)), t);
  for (const v of ['', null, undefined, '2026-12-22', '2026-12-2', 'soon']) assert.equal(pickedAt(v), null);
  assert.deepEqual([pickProblem(null, now), pickProblem(on(14, 20), now), pickProblem(on(14, 21), now), pickProblem(lastAt(now), now), pickProblem(lastAt(now) + MIN, now)],
    ['Pick a day and a time.', 'That time has passed.', null, null, `${MAX_DAYS} days ahead at most.`]);
  assert.equal(dayTime(lastAt(now)), 'Thu, Jan 21, 2:20 PM');
});

test('a night time is one a Sleep Focus is likely on, and the page\'s night is the server\'s', async () => {
  assert.deepEqual([21, 22, 23, 0, 3, 6, 7, 12].map(h => isNight(on(h))), [false, false, true, true, true, true, false, false]);
  const server = await import('../../server/lib/night.mjs');
  assert.deepEqual([NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR], [server.NIGHT_FROM_HOUR, server.NIGHT_UNTIL_HOUR]);
  for (let m = 0; m < 24 * 60; m++) assert.equal(isNight(on(0, m)), server.isNight(on(0, m)), dayTime(on(0, m)));
});

// ---- what the server says, and the desk ----

const LIST = (items = [], more = {}) => ({ days: 30, lost: null, to: ['A phone'], items: items.map(([n, at, over]) => ({ item: ID(n), at, ref: REF(n), due: false, told: false, trying: true, ...over })), ...more });

test('the server\'s list is checked field by field, and what the page can\'t have is not drawn', () => {
  for (const bad of [null, [], {}, { items: [] }, { items: {}, to: [] }]) assert.equal(cleanReminders(bad), null);
  const got = cleanReminders(LIST([[1, on(15)], [2, 'soon'], [3, on(15), { ref: '../x' }], [4, on(15), { item: 'odd' }]], { to: ['A phone', 7] }));
  assert.deepEqual([Object.keys(got.items), got.to], [[ID(1)], ['A phone']]);
  const state = { ...NO_REMINDERS, ...got, can: true };
  assert.equal(canRemind(state, { id: ID(9), lane: 'idea' }), true);
  for (const t of [{ id: ID(9), lane: 'done' }, { id: 'odd', lane: 'idea' }, { id: 7 }, null]) assert.equal(canRemind(state, t), false);
  for (const can of [null, false]) assert.deepEqual([canRemind({ ...state, can }, { id: ID(9) }), reminderOf({ ...state, can }, ID(1), on(16)), dueReminders({ ...state, can }, on(16)).size], [false, null, 0]);
  assert.equal(dueReminders(undefined, on(16)).size, 0);
});

test('a reminder is due by this clock, or by the server\'s word when this clock is behind', () => {
  const state = { ...NO_REMINDERS, ...cleanReminders(LIST([[1, on(15)], [2, on(20), { due: true }]])), can: true };
  assert.deepEqual([...dueReminders(state, on(15) - 1).keys()], [ID(2)]);
  assert.deepEqual([...dueReminders(state, on(15)).keys()], [ID(1), ID(2)]);
  assert.equal(itemOfRef(state, REF(2)), ID(2));
  assert.equal(itemOfRef(state, REF(5)), null);
});

test('with no device to go to, the times say so before he relies on one', () => {
  assert.match(goesTo({ to: [] }), /^No device gets notifications now/);
  assert.equal(goesTo({ to: [] }), NO_DEVICE);
  assert.equal(goesTo({ to: ['A phone'] }), 'It goes to A phone.');
  assert.equal(goesTo({ to: ['A phone', 'B', 'C'] }), 'It goes to A phone, B and C.');
  const jsx = read('RemindMe.jsx');
  assert.ok(jsx.indexOf('{goesTo(state)}') < jsx.indexOf('{quick.map('), 'above the times');
});

function desk(answers) {
  const sent = [], states = [], timers = [];
  const d = createReminderDesk({
    api: { list: async () => { const a = answers.list?.shift?.(); if (a instanceof Error) throw a; return { reminders: a }; }, send: async b => { sent.push(b); const a = await answers.send.shift(); if (a instanceof Error) throw a; return { ok: true, reminders: a }; } },
    onState: s => states.push(s), zone: () => 'America/New_York', setTimer: (fn, ms) => timers.push([fn, ms])
  });
  return { d, sent, states, timers };
}
const fail = (status, body) => Object.assign(new Error('x'), { status, body });

test('a tap sends the time, the zone and what the page showed; the buttons wait a moment after it', async () => {
  const { d, sent, timers } = desk({ list: [LIST([[1, on(15)]])], send: [LIST([[1, on(16)]]), LIST()] });
  await d.load();
  assert.equal(await d.save(ID(1), on(16)), true);
  assert.deepEqual(sent[0], { item: ID(1), at: on(16), zone: 'America/New_York', was: on(15) });
  assert.equal(await d.save(ID(1), null), false, 'the second tap of a double tap does nothing');
  assert.equal(timers[0][1], HOLD_MS);
  timers.shift()[0]();
  assert.equal(await d.save(ID(1), null), true);
  assert.deepEqual([sent[1].was, d.state().items], [on(16), {}]);
});

test('a list never read is told from one still on its way; one read before stands', async () => {
  const { d } = desk({ list: [fail(500), LIST([[1, on(15)]]), fail(500), undefined] });
  assert.deepEqual([d.state().can, d.state().failed], [null, false]);
  await d.load(); assert.deepEqual([d.state().can, d.state().failed], [null, true]);
  await d.load(); assert.deepEqual([d.state().can, d.state().failed], [true, false]);
  await d.load(); assert.deepEqual([d.state().can, d.state().failed, Object.keys(d.state().items)], [true, false, [ID(1)]]);
  await d.load(); assert.deepEqual([d.state().can, d.state().failed], [false, true], 'an answer that is no list');
  const none = desk({ list: [fail(404)] }).d;
  await none.load(); assert.deepEqual([none.state().can, none.state().failed], [false, false], 'a server without them has none');
});

test('a double tap on one reminder leaves the next one alone, which moves up into its place', async () => {
  const { d, sent, states, timers } = desk({ list: [LIST([[1, on(15)], [2, on(15)], [3, on(15)]])], send: [LIST([[2, on(15)], [3, on(15)]]), fail(409, { error: 'No.' }), LIST([[3, on(15)]])] });
  await d.load();
  const first = d.save(ID(1), null);
  assert.equal(d.state().held, true, 'every button is off from the tap on');
  assert.equal(await d.save(ID(2), null), false, 'while the first is on its way');
  assert.equal(await first, true);
  assert.equal(await d.save(ID(2), null), false, 'and for a moment after it');
  assert.deepEqual([sent.length, Object.keys(d.state().items), d.state().held, timers[0][1]], [1, [ID(2), ID(3)], true, HOLD_MS]);
  timers.shift()[0]();
  assert.equal(d.state().held, false);
  assert.equal(await d.save(ID(2), null), false, 'refused');
  assert.equal(d.state().held, true, 'a refusal may bring another list, so it holds too');
  // Not now that went through is no reminder button: the hold does not stop it, and it holds the others.
  assert.equal(await d.end(ID(2), on(15)), true);
  timers.shift()[0]();
  assert.equal(d.state().held, true, 'the newer hold stands');
  timers.shift()[0]();
  assert.deepEqual([d.state().held, states.at(-1).held, Object.keys(d.state().items)], [false, false, [ID(3)]]);
  const jsx = read('RemindMe.jsx');
  assert.equal((jsx.match(/const off = state\.held;/g) ?? []).length, 3);
  assert.equal((jsx.match(/<button |<input /g) ?? []).length, (jsx.match(/disabled=\{off/g) ?? []).length, 'every button and the box');
});

test('the two buttons name the reminder, so that neither reads as an OK to what the item asks', () => {
  const jsx = read('RemindMe.jsx');
  assert.match(jsx, /onClick=\{\(\) => tap\(null\)\}>Clear reminder<\/button>/);
  assert.match(jsx, /onClick=\{\(\) => tap\(hour\)\}><b>Remind me in 1 hour<\/b> <span>\{dayTime\(hour\)\}<\/span><\/button>/);
  assert.doesNotMatch(jsx, />\s*OK\s*</);
});

test('refused: what is set now shows, with the server\'s words, and the old time is not lost', async () => {
  const { d } = desk({ list: [LIST([[1, on(15)]])], send: [fail(409, { error: 'This reminder was changed on another device. Look again.', reminders: LIST([[1, on(17)]]) })] });
  await d.load();
  assert.equal(await d.save(ID(1), null), false);
  assert.deepEqual([d.state().items[ID(1)].at, d.state().notes[ID(1)]], [on(17), 'Not saved: This reminder was changed on another device. Look again.']);
});

test('Not now ends the reminder he saw and no other: one moved meanwhile stands, and nothing is said of it', async () => {
  // Moved on this device's list before Not now went through: not even asked.
  const a = desk({ list: [LIST([[1, on(17)]])], send: [] });
  await a.d.load();
  assert.equal(await a.d.end(ID(1), on(15)), false);
  assert.deepEqual([a.sent, a.d.state().held, a.d.state().items[ID(1)].at], [[], false, on(17)]);
  // Moved on another device: the server refuses it by the time he saw, and the new one shows.
  const b = desk({ list: [LIST([[1, on(15)]])], send: [fail(409, { error: 'This reminder was changed on another device. Look again.', reminders: LIST([[1, on(17)]]) })] });
  await b.d.load();
  assert.equal(await b.d.end(ID(1), on(15)), false);
  assert.deepEqual([b.sent[0].at, b.sent[0].was, b.d.state().items[ID(1)].at, b.d.state().notes], [null, on(15), on(17), {}]);
  // One that did not go for another reason is said, as ever.
  const c = desk({ list: [LIST([[1, on(15)]])], send: [fail(500, { error: 'It could not be written.' })] });
  await c.d.load();
  await c.d.end(ID(1), on(15));
  assert.equal(c.d.state().notes[ID(1)], 'Not saved: It could not be written.');
});

test('a look is a read begun after it was asked for, and says when it could not be made', async () => {
  const waiting = [];
  const d = createReminderDesk({ api: { list: () => new Promise((ok, no) => { waiting.push({ ok, no }); }), send: async () => ({}) }, zone: () => 'UTC' });
  const tick = () => new Promise(ok => setTimeout(ok, 1));
  const load = d.load(), look = d.look();
  await tick();
  assert.equal(waiting.length, 1, 'the one under way first');
  waiting[0].ok({ reminders: LIST([[1, on(15)]]) });
  await load; await tick();
  assert.equal(waiting.length, 2, 'then its own');
  waiting[1].ok({ reminders: LIST() });
  assert.deepEqual((await look).items, {});
  const lost = d.look();
  await tick();
  waiting[2].no(new TypeError('Load failed'));
  assert.equal(await lost, null);
});

test('no answer: said, and read again, since it may have landed', async () => {
  const { d } = desk({ list: [LIST(), LIST([[1, on(16)]])], send: [new TypeError('Load failed')] });
  await d.load();
  await d.save(ID(1), on(16));
  await new Promise(ok => setTimeout(ok, 5));
  assert.deepEqual([d.state().notes[ID(1)], d.state().items[ID(1)].at], ['Not saved: The server did not answer.', on(16)]);
});

test('a read begun before a tap never puts the old list back, and one refused hides it all', async () => {
  let release;
  const sent = [];
  const d = createReminderDesk({ api: { list: () => new Promise(ok => { release = ok; }), send: async b => { sent.push(b); return { reminders: LIST([[1, on(16)]]) }; } }, zone: () => 'UTC', setTimer: fn => fn() });
  const first = d.load();
  await d.save(ID(1), on(16));
  release({ reminders: LIST() });
  await first;
  assert.equal(d.state().items[ID(1)].at, on(16));
  for (const status of [401, 403, 404]) {
    const x = desk({ list: [fail(status, null)], send: [] });
    await x.d.load();
    assert.equal(x.d.state().can, false, String(status));
  }
  const kept = desk({ list: [LIST([[1, on(15)]]), fail(500, null), new TypeError('Load failed')], send: [] });
  assert.deepEqual([await kept.d.load(), await kept.d.load(), await kept.d.load()], [true, false, false], 'and it says which reads went');
  assert.equal(Object.keys(kept.d.state().items).length, 1, 'a server that is restarting takes nothing away');
});

// ---- Needs you ----

const NOW = on(15);
const T = (n, over = {}) => ({ id: ID(n), lane: 'idea', priority: 'P2', tag: 'X', title: `Item ${n}`, text: 'Its longer words.', ask: null, ...over });
const ask = (over = {}) => ({ what: 'Pick one.', kind: 'decide', ...over });
const entry = { at: on(14, 55), ref: REF(1), due: true, told: true, trying: false };
const make = (items, reminded, more = {}) => waitingCards({ items, reminded: new Map(reminded.map(n => [ID(n), entry])), today: '2026-12-22', roster: { agents: [], tagOwners: {} }, now: NOW, ...more });

test('an item whose reminder has come leads the list, also one that asks nothing of him', () => {
  const items = [T(1, { ask: ask(), priority: 'P0' }), T(2, { ask: ask(), priority: 'P3' }), T(3, { priority: 'P3' }), T(4, { lane: 'done' }), T(5, { due: '2026-12-22', ask: ask() })];
  const cards = make(items, [2, 3, 4]);
  const view = waitingView(cards);
  assert.deepEqual(view.shown.map(c => c.itemId), [ID(2), ID(3), ID(1), ID(5)]);
  const [asked, plain] = view.shown;
  assert.deepEqual([asked.chip, asked.answer !== null, asked.noAsk], ['Reminder · Decide', true, undefined]);
  assert.deepEqual([plain.chip, plain.what, plain.answer, plain.later, plain.noAsk], ['Reminder', 'Its longer words.', null, null, true]);
  assert.deepEqual(waitingView(make(items, [])).shown.map(c => c.itemId), [ID(1), ID(5), ID(2)], 'and without one nothing is different');
});

test('it is never behind Show all, a tile\'s other cards or a picked place', () => {
  const many = Array.from({ length: 30 }, (_, i) => T(i + 10, { priority: 'P1', ask: ask({ where: 'here' }) }));
  const cards = make([...many, T(1, { priority: 'P3', ask: ask({ where: 'mini' }) }), T(2, { priority: 'P3' })], [1, 2]);
  assert.deepEqual(waitingView(cards).shown.slice(0, 2).map(c => c.itemId), [ID(1), ID(2)]);
  assert.deepEqual(waitingView(cards, { filter: 'place:here' }).elsewhere.map(c => c.itemId), [ID(1), ID(2)]);
  assert.equal(waitingView(cards, { filter: 'place:mini' }).shown[0].itemId, ID(1));
  assert.equal(waitingView(cards, { filter: 'decide' }).shown[0].itemId, ID(1));
});

test('one that asks nothing is at no place, in no run and in no count of asks', () => {
  const cards = make([T(1), T(2, { ask: ask() }), T(3, { ask: ask() })], [1]);
  assert.deepEqual(waitingView(cards).places, [], 'no row of places comes of it');
  const list = runList(cards, { answers: { can: false }, now: NOW });
  assert.deepEqual([list.boxless, list.words], [0, 0]);
  const placed = waitingView(make([T(1), T(2, { ask: ask({ where: 'here' }) })], [1])).places;
  assert.deepEqual(placed.filter(p => p.n > 0).map(p => [p.id, p.n]), [['here', 1]]);
});

test('long words are cut, and an item with only a title says nothing twice', () => {
  const [long] = make([T(1, { text: 'a'.repeat(5000) })], [1]).decide;
  assert.equal(long.what.length, 281);
  assert.equal(make([T(1, { text: '' })], [1]).decide[0].what, null);
});

test('put off with Not now, it shows all the same once its reminder has come; and Not now on it clears that, on the card and in the run', async () => {
  const t = T(1, { ask: ask() });
  const print = 'a'.repeat(64);
  const state = { can: true, prints: {}, away: { today: '2026-12-22', days: 60, items: { [ID(1)]: { shown: print, until: '2026-12-28', back: NOW + 6 * 24 * HOUR, due: '', priority: 'P2' } } } };
  assert.equal(splitAway([t], state, () => 'q', NOW).away.length, 1);
  const { here, away } = splitAway([t], state, () => 'q', NOW, new Map([[ID(1), entry]]));
  assert.deepEqual([here.length, away.length], [1, 0]);
  const did = [];
  let goes = true;
  const answers = { state: 'kept', notNow: async (card, until) => { did.push(['put off', card.item, until]); return goes; } };
  const asked = answersEnding(answers, new Map([[ID(1), entry]]), { end: id => { did.push(['end', id]); } });
  assert.equal(asked.state, 'kept');
  assert.deepEqual([await asked.notNow({ item: ID(1) }, '2026-12-23'), did], [true, [['put off', ID(1), '2026-12-23'], ['end', ID(1)]]]);
  did.length = 0;
  assert.equal(await asked.notNow({ item: ID(2) }, '2026-12-23'), true);
  goes = false;
  assert.equal(await asked.notNow({ item: ID(1) }, '2026-12-23'), false);
  assert.deepEqual(did.map(x => x[0]), ['put off', 'put off'], 'none on an item without one, or when it did not go');
  const panel = read('Waiting.jsx');
  assert.match(panel, /const asked = answers && answersEnding\(answers, reminded, reminders\);\n {2}const onCards = asked && \{ \.\.\.asked, notNow: async \(\.\.\.tap\) => \{ const went = await asked\.notNow\(/);
  assert.match(panel, /<QuestionRun [^\n]* answers=\{asked\}/);
  assert.match(panel, /<WaitCard [^\n]* answers=\{onCards\}/);
});

test('Before bed says what it said without one: a reminder comes by itself at its time', () => {
  // Its own view takes the board, the answers and the server's data, and no reminder.
  assert.equal(typeof beforeBedView, 'function');
  const src = readFileSync(new URL('../src/lib/orbit/before-bed.js', import.meta.url), 'utf8') + read('useBeforeBed.js') + read('BeforeBed.jsx');
  assert.equal(/reminders\.js|useReminders|\/api\/reminders/.test(src), false);
});

// ---- the address, the wiring ----

test('a tapped notification\'s address: Needs you, with the item\'s mark only, and any other text is the Overview', () => {
  assert.deepEqual(parseRoute('#reminder/0123456789abcdef'), { tab: 'overview', item: null, remind: '0123456789abcdef' });
  for (const h of ['#reminder/', '#reminder/0123456789ABCDEF', '#reminder/0123456789abcdef0', `#reminder/${ID(1)}`]) assert.deepEqual(parseRoute(h), { tab: 'overview', item: null });
  assert.equal(reminderHash('0123456789abcdef'), '#reminder/0123456789abcdef');
  for (const bad of [undefined, null, '../x', 'https://evil.example']) assert.equal(reminderHash(bad), null);
});

test('the wiring: on open items only, no fifth button in the board card\'s row, and nothing of it goes to the board or the chat', () => {
  const board = read('Board.jsx'), panel = read('Waiting.jsx'), app = read('OrbitApp.jsx'), jsx = read('RemindMe.jsx'), hook = read('useReminders.js');
  assert.equal((board.match(/<RemindMe /g) ?? []).length, 1);
  assert.match(board, /<RemindMe item=\{item\} reminders=\{reminders\} now=\{now\} label \/>\n {10}<Bell kind="item" refId=\{item\.id\} about="this item" offer=\{!done\} label \/>\n {10}\{draft && \(/);
  assert.match(jsx, /if \(!canRemind\(state, item\)\) return null;/);
  assert.match(panel, /\{card\.reminder && <RemindDue id=\{card\.itemId\}/);
  assert.match(panel, /keptDrafts\(answers\.state, \[\.\.\.every\.due, \.\.\.every\.decide\]\.filter\(c => !c\.noAsk\)/);
  assert.match(app, /useReminders\(\{ active: isOverview \|\| isBoard \|\| isChat, at: route\.tab \}\)/);
  assert.equal(/board\.save|update\(|sendAnswer|\/api\/(?!reminders)/.test(jsx + hook + readFileSync(new URL('../src/lib/orbit/reminders.js', import.meta.url), 'utf8')), false);
});

test('marked done on the Board, its card says that the reminder went with it, also once it is opened again', () => {
  const board = read('Board.jsx');
  assert.match(board, /finished = u\.lane === 'done' && t\.lane !== 'done';/);
  assert.match(board, /if \(ok && finished && reminderOf\(reminders\?\.state, id, now\) !== null\) \{\n\s*setWent\(w => \(\{ \.\.\.w, \[id\]: true \}\)\);\n\s*reminders\.look\(\);/);
  // Opened again before the server looked: the reminder is there still, so the line goes.
  assert.match(board, /reopened = u\.lane !== 'done' && t\.lane === 'done';/);
  assert.match(board, /if \(ok && reopened && went\[id\] === true\) \{\n\s*reminders\.look\(\)\.then\(state => \{ if \(state && reminderOf\(state, id, now\) !== null\) setWent\(w => \(\{ \.\.\.w, \[id\]: false \}\)\); \}\);/);
  assert.match(read('useReminders.js'), / look: desk\.look,/);
  assert.match(board, /\{went && \(done \|\| reminderOf\(reminders\?\.state, item\.id, now\) === null\) && <p className="o-note" role="status">\{WENT_LINE\}<\/p>\}/);
  assert.equal((board.match(/ went=\{went\[(t|focusItem)\.id\] === true\}/g) ?? []).length, 2, 'the lanes and the one opened by its address');
});

test('light and dark: only the page\'s and the card\'s own colours, and 16px in the date box', () => {
  const css = read('remind.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  assert.match(/\.o-remind-pick \{([^}]*)\}/.exec(css)[1], /font-size: 16px/);
  assert.match(css, /\.o-wcard-hot \.o-remind-pick \{ color-scheme: dark; \}/);
});
