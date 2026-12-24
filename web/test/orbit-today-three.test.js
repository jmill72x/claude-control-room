// The things for today (src/lib/orbit/today-three.js; NEXT §182), and the run they open
// (question-run.js, `only`), over the real answer desk and a pretend server. Everything is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickThree, threeView, THREE } from '../src/lib/orbit/today-three.js';
import { runList, runView, runName, startRun, againRun, onlyOf, closeRun, moveOn, sentFrom, RUN_MIN } from '../src/lib/orbit/question-run.js';
import { createAnswerDesk, questionsOf, questionText, answerFor, NO_ANSWERS } from '../src/lib/orbit/answers.js';
import { waitingCards } from '../src/lib/orbit/waiting.js';
import { splitAway } from '../src/lib/orbit/put-off.js';
import { takesThree, keepWhileReading } from '../src/lib/orbit/morning.js';
import { createReminderDesk, NO_REMINDERS } from '../src/lib/orbit/reminders.js';
import { OLD_MS, BACK_MS } from '../src/lib/orbit/awake.js';

const NOW = new Date(2026, 9, 21, 9, 0).getTime(); // a Wednesday
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const q = (n, extra = {}, ask = {}) => ({ id: ID(n), lane: 'idea', tag: 'Home', priority: 'P2', title: `Question ${n}`, text: 'x', ask: { kind: 'decide', what: `Shelf ${n}: (a) oak or (b) pine?`, ...ask }, ...extra });
const roster = { agents: [], tagOwners: {} };
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(ok => setImmediate(ok)); };

// The desk after one read of what `server` holds.
async function desk(items, server = {}) {
  const d = createAnswerDesk({ api: { list: async () => ({ answers: [], online: true, hidden: {}, steps: [], putOff: { today: '2026-10-21', days: 30, items: [] }, ...server }) }, clock: () => NOW, setTimer: () => {} });
  d.setQuestions(questionsOf(items));
  await d.load(); await settle();
  return d;
}
const print = async item => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(questionText(item)))).toString('hex');
const said = async (item, over = {}) => ({ id: `m_${item.id.slice(-8)}`, item: item.id, shown: await print(item), at: NOW - 60e3, choice: 'a', text: null, state: 'delivered', ...over });
const board = (todos, over = {}) => ({ todos, loaded: true, error: null, readAt: NOW - 1000, ...over });
const view = (todos, answers, over = {}) => threeView({ board: board(todos), answers, roster, since: NOW - 3600e3, now: NOW, ...over });
const titles = v => v.rows.map(r => r.title);

test('P0 first, then overdue or due within a week by the day, then P1; three at most, and nothing else', async () => {
  const items = [q(1), q(2, { priority: 'P1' }), q(3, { due: '2026-10-28' }), q(4, { priority: 'P3', due: '2026-10-19' }), q(5, { priority: 'P0' }), q(6, { priority: 'P1', due: '2026-10-29' }), q(7, { due: '2026-10-22' })];
  const { state } = await desk(items);
  assert.equal(THREE, 3);
  assert.deepEqual(titles(view(items, state)), ['Question 5', 'Question 4', 'Question 7']);
  assert.deepEqual(titles(view(items.filter(t => ![5, 4].includes(Number(t.id.slice(-2)))), state)), ['Question 7', 'Question 3', 'Question 2'], 'a week is seven days; past it the P1s follow');
  assert.deepEqual(titles(view([q(1), q(8, { priority: 'P3' }), q(9, { priority: undefined, due: '2026-10-30' })], state)), []);
  const p0 = [q(1, { priority: 'P0' }), q(2, { priority: 'P0', due: '2026-10-21' }), q(3, { priority: 'P0', lane: 'doing' }), q(4, { priority: 'P0' })];
  assert.deepEqual(titles(view(p0, state)), ['Question 2', 'Question 3', 'Question 1'], 'among the P0s the dated one, then the one being worked on, then the board\'s order');
  assert.deepEqual(titles(view([q(1, { priority: 'P0', lane: 'done' }), { ...q(2, { priority: 'P0' }), ask: undefined }], state)), [], 'only what is open and asks him');
});

test('what waits on his own words comes right after the P0s, whatever its priority and without a date, as in the brief', async () => {
  const said = { kind: 'word', what: 'Release the gate.' };
  const items = [q(1, { priority: 'P1' }), q(2, { due: '2026-10-19' }), q(3, { priority: 'P3' }, said), q(4, { priority: 'P0' }), q(5, { priority: 'P2' }, said), q(6, { priority: 'P1', due: '2026-10-22' }, said)];
  const { state } = await desk(items);
  const v = view(items, state);
  assert.deepEqual(titles(v), ['Question 4', 'Question 6', 'Question 5']);
  assert.deepEqual(v.rows.map(r => [r.sub, r.how]), [['P0', 'answer'], ['Thu · needs your own words, in Chat', 'word'], ['needs your own words, in Chat', 'word']]);
  assert.deepEqual([v.go, v.ids], ['Answer 1 of these', [ID(4)]], 'named, with no answer here');
  const alone = view([q(3, { priority: 'P3' }, said), q(7), q(8, { priority: 'P3' })], state);
  assert.deepEqual([alone.head, titles(alone), alone.go, alone.note], ['1 thing for today', ['Question 3'], null, null], 'never "Nothing is left for today" while one waits');
  assert.equal(view([q(9, { priority: 'P1' }, said)], state).rows[0].sub, 'P1 · needs your own words, in Chat');
  const p0 = [q(1, { priority: 'P0', due: '2026-10-21' }), q(2, { priority: 'P0' }), q(3, { priority: 'P0' }, said)];
  assert.deepEqual(titles(view(p0, state)), ['Question 3', 'Question 1', 'Question 2'], 'and first among the P0s');
  assert.deepEqual(titles(view([q(1, { priority: 'P3', lane: 'done' }, said), q(2, { priority: 'P3' }, { ...said, what: '' })], state)), []);
});

test('none is picked before his reminders are read, and a line says when they can\'t be', async () => {
  const items = [q(1, { priority: 'P0' }), q(2, { priority: 'P1' })];
  const { state } = await desk(items);
  const early = view(items, state, { reminders: NO_REMINDERS });
  assert.deepEqual([early.busy, early.rows, early.go, early.note], [true, [], null, null]);
  const answers = [new Error('x'), { reminders: { items: [], to: [] } }, new Error('x')];
  const d = createReminderDesk({ api: { list: async () => { const a = answers.shift(); if (a instanceof Error) throw a; return a; } } });
  await d.load();
  const failed = view(items, state, { reminders: d.state() });
  assert.deepEqual([failed.busy, titles(failed), failed.go, failed.note], [false, ['Question 1', 'Question 2'], 'Answer these 2', "Your reminders couldn't be read, so one you set aside until later may be here."]);
  assert.match(view([], state, { reminders: d.state() }).note, /^Nothing is left for today/);
  const old = view(items, state, { reminders: d.state(), board: board(items, { readAt: NOW - OLD_MS - 60e3 }), since: NOW - BACK_MS - 1 });
  assert.match(old.note, /so this may have changed\. Your reminders couldn't be read/);
  await d.load(); assert.equal(view(items, state, { reminders: d.state() }).note, null);
  await d.load(); assert.equal(view(items, state, { reminders: d.state() }).note, null, 'the list read before stands');
  assert.equal(view(items, state, { reminders: { ...NO_REMINDERS, can: false } }).busy, false, 'a server without them');
});

test('one he answered on another device is not offered, one he answers again neither; its old answer to other words does not count', async () => {
  const items = [q(1, { priority: 'P0' }), q(2, { priority: 'P0' }), q(3, { priority: 'P1' })];
  const d = await desk(items, { answers: [await said(items[0])] });
  assert.deepEqual(titles(view(items, d.state)), ['Question 2', 'Question 3']);
  d.again(items[0].id);
  assert.deepEqual(titles(view(items, d.state)), ['Question 2', 'Question 3']);
  const other = await desk(items, { answers: [await said(items[0], { shown: 'b'.repeat(64) })] });
  assert.deepEqual(titles(view(items, other.state)), ['Question 1', 'Question 2', 'Question 3']);
});

test('one he put off with Not now is not offered until its morning', async () => {
  const items = [q(1, { priority: 'P1' }), q(2, { priority: 'P1' })];
  const back = new Date(2026, 9, 23, 7, 0).getTime();
  const d = await desk(items, { putOff: { today: '2026-10-21', days: 30, items: [{ item: items[0].id, shown: await print(items[0]), until: '2026-10-23', back, due: '', priority: 'P1' }] } });
  assert.deepEqual(titles(view(items, d.state)), ['Question 2']);
  assert.deepEqual(titles(view(items, d.state, { now: back, board: board(items, { readAt: back }), since: back })), ['Question 1', 'Question 2']);
});

test('one with a reminder still to come is not offered, nor one whose steps he asked for until Jarvis replies', async () => {
  const items = [q(1, { priority: 'P1' }), q(2, { priority: 'P1' }, { kind: 'do', what: 'Read the meter.' })];
  const { state } = await desk(items);
  const reminders = at => ({ can: true, items: { [items[0].id]: { at, ref: 'r', due: false } }, to: [], notes: {} });
  assert.deepEqual(titles(view(items, state, { reminders: reminders(NOW + 60e3) })), ['Question 2']);
  assert.deepEqual(titles(view(items, state, { reminders: reminders(NOW - 60e3) })), ['Question 1', 'Question 2']);
  const steps = await said(items[1], { choice: 'steps' });
  assert.deepEqual(titles(view(items, (await desk(items, { steps: [steps] })).state)), ['Question 1']);
  const reply = { ids: ['m_reply0001'], at: NOW - 30e3, text: 'First, open the door.', cut: false, more: 0 };
  const after = pickThree({ items, answers: { ...state, steps: { [items[1].id]: { ...steps, reply } }, outcomes: {} }, roster, now: NOW });
  assert.equal(after.length, 2, 'his again once the steps are here');
});

test('nothing is picked before both the board and his answers are read, and none at all where he can\'t answer', async () => {
  const items = [q(1, { priority: 'P0' })];
  const { state } = await desk(items);
  const waiting = view(items, NO_ANSWERS);
  assert.deepEqual([waiting.busy, waiting.rows, waiting.go, waiting.note], [true, [], null, null]);
  const early = view(items, state, { board: board([], { loaded: false, readAt: null }) });
  assert.deepEqual([early.busy, early.rows, early.go], [true, [], null]);
  const failed = view(items, { ...NO_ANSWERS, failed: true });
  assert.deepEqual([failed.busy, failed.rows, failed.go], [false, [], null]);
  assert.match(failed.note, /^What you have answered couldn't be read/);
  assert.match(view(items, state, { board: board([], { loaded: false, readAt: null, error: 'Could not load the board: 502' }) }).note, /^The board couldn't be read/);
  assert.equal(view(items, { ...state, can: false }), null);
  assert.equal(view(items, null), null);
});

test('an old board says when it was read, beside the rows and in place of "nothing"', async () => {
  const items = [q(1, { priority: 'P0' })];
  const { state } = await desk(items);
  const readAt = NOW - OLD_MS - 60e3, since = NOW - BACK_MS - 1;
  assert.match(view(items, state, { board: board(items, { readAt }), since }).note, /^The board was last read 8:5\d AM, so this may have changed\.$/);
  assert.match(view([], state, { board: board([], { readAt }), since }).note, /^Not known: the board was last read 8:5\d AM\.$/);
  assert.equal(view(items, state).note, null);
  assert.equal(view([], state).note, 'Nothing is left for today. Anything else that waits is in Needs you.');
});

test('the words: how many, when and where, and what waits on his own words has no answer here', async () => {
  const items = [q(1, { priority: 'P0', due: '2026-10-21' }, { time: '16:00', where: 'mini' }), q(2, { due: '2026-10-20' }, { kind: 'word', what: 'Release the gate.' }), q(3, { priority: 'P1' })];
  const { state } = await desk(items);
  const v = view(items, state);
  assert.equal(v.head, '3 things for today');
  assert.deepEqual(v.rows.map(r => [r.sub, r.how, r.hot]), [['P0 · Today 4 PM · At the mini', 'answer', true], ['Overdue Tue 10-20 · needs your own words, in Chat', 'word', true], ['P1', 'answer', false]]);
  assert.equal(v.go, 'Answer 2 of these');
  assert.deepEqual(v.ids, [ID(1), ID(3)]);
  assert.deepEqual([view([items[0], items[2]], state).head, view([items[0], items[2]], state).go], ['2 things for today', 'Answer these 2']);
  assert.deepEqual([view([items[0]], state).head, view([items[0]], state).go], ['1 thing for today', 'Answer it']);
  assert.deepEqual([view([items[1]], state).go, view([items[1]], state).ids], [null, []]);
  const odd = q(4, { id: 'an odd id', priority: 'P0' });
  assert.deepEqual([view([odd], state).rows[0].sub, view([odd], state).go], ['P0 · only on the board', null]);
  const four = [...items, q(5, { priority: 'P0' }), q(6, { priority: 'P0' })];
  assert.equal(view(four, state).go, 'Answer these 3');
});

// ---- the run it opens ----

const cardsOf = (items, state) => waitingCards({ items: splitAway(items, state, questionText, NOW).here, today: '2026-10-21', roster, toPushEnv: null, now: NOW });
const run = (items, state, r) => { const cards = cardsOf(items, state), list = runList(cards, { filter: 'decide', answers: state, now: NOW, only: onlyOf(r) }); return { list, v: runView(r, cards, { ...list, answers: state, now: NOW }) }; };

test('Answer these 3 opens a run of those alone, in their order, whatever is picked behind it', async () => {
  const items = [...Array.from({ length: 6 }, (_, i) => q(10 + i, { priority: 'P1' })), q(1, { priority: 'P0' }), q(2, { due: '2026-10-20' })];
  const { state } = await desk(items);
  const three = view(items, state);
  let r = startRun(null, three.open, three.ids);
  let { list, v } = run(items, state, r);
  assert.deepEqual([v.title, v.where, v.name, list.next], ['Question 1', 'For today · 1 of 3', 'For today, one at a time', null]);
  assert.deepEqual(list.open.map(c => c.title), ['Question 1', 'Question 2', 'Question 10']);
  for (const t of ['Question 2', 'Question 10']) { r = moveOn(r, list.open, v.question); ({ list, v } = run(items, state, r)); assert.equal(v.title, t); }
  r = moveOn(r, list.open, v.question); ({ list, v } = run(items, state, r));
  assert.deepEqual([v.phase, v.where, v.did, v.still, v.left], ['end', 'For today · The end', 'You skipped 3.', '3 of these are still open.', 3]);
  const more = againRun(r, list.open);
  assert.deepEqual([onlyOf(more), run(items, state, more).v.where], [three.ids, 'For today · 1 of 3'], 'another round is of the same ones');
  assert.deepEqual(runList(cardsOf(items, state), { answers: state, now: NOW, only: [...three.ids].reverse() }).open.map(c => c.title), ['Question 10', 'Question 2', 'Question 1'], 'in the order he saw, not the panel\'s');
  const closed = closeRun(r);
  assert.equal(onlyOf(closed), null);
  const all = runList(cardsOf(items, state), { answers: state, now: NOW, only: onlyOf(closed) });
  assert.equal(all.open.length, 8, 'and the panel\'s own button has every question again');
  assert.equal(run(items, state, againRun(closed, all.open)).v.where, '1 of 7', 'the picked tile\'s, as before');
  assert.equal(runName(null), 'Answer one at a time');
  assert.equal(RUN_MIN, 2);
});

test('one answered on another device meanwhile does not come up, and the end counts what else waits', async () => {
  const items = [q(1, { priority: 'P0' }), q(2, { priority: 'P0' }), q(3, { priority: 'P0' }), q(4), q(5)];
  const before = await desk(items);
  const three = view(items, before.state);
  let r = startRun(null, three.open, three.ids);
  const { state } = await desk(items, { answers: [await said(items[1]), await said(items[0])] });
  const now = run(items, state, r);
  r = sentFrom(r, now.list.open, ID(1), answerFor(items[0]).question, 'a');
  assert.equal(run(items, state, r).v.title, 'Question 3', 'past the second, which has its answer');
  const done = await desk(items, { answers: await Promise.all(items.slice(0, 3).map(t => said(t))) });
  r = moveOn(r, run(items, done.state, r).list.open, null);
  const end = run(items, done.state, r).v;
  assert.deepEqual([end.phase, end.still, end.left], ['end', 'None of these is open now. 2 more wait in Needs you.', 0]);
});

// ---- the wiring ----

const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
test('the button only opens the run, with the ones he saw; it is on This morning, and not on the card that is only Stop', () => {
  const jsx = src('TodayThree.jsx');
  assert.equal((jsx.match(/onClick/g) ?? []).length, 1);
  assert.match(jsx, /onClick=\{\(\) => today\.onAnswer\(view\)\}/);
  assert.match(jsx, /From the board now, not from the brief\./);
  assert.match(src('OrbitApp.jsx'), /onAnswer: \(\{ open, ids \}\) => \{\n {4}setWaiting\(s => \(\{ \.\.\.s, start: null, filter: null, open: null, all: false, run: startRun\(s\.run, open, ids\), picks: pausePicks\(s\.picks\) \}\)\);\n {4}go\(\{ tab: 'overview' \}\);\n {2}\} \}\);/);
  // On the way from Chat to the run both are read again: another device may have answered one.
  for (const f of ['useAnswers.js', 'useReminders.js']) assert.match(src(f), /\}, \[desk, active, visible, at\]\);/, f);
  assert.match(src('Waiting.jsx'), /only: onlyOf\(state\.run\) \}\)/);
  assert.match(src('Waiting.jsx'), /next === 'again' \? againRun\(s\.run, list\.open\)/);
  assert.match(src('Morning.jsx'), /\{takesThree\(view\) && <TodayThree \/>\}/);
  assert.equal(takesThree(keepWhileReading(null, 'w_0123456789abcdef')), false);
  assert.equal(takesThree({ id: 'x' }), true);
});
