// Answer one at a time (src/lib/orbit/question-run.js; NEXT §155), over the real answer desk
// and a pretend server. Every item, id and word is invented; the clock is this file's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RUN_MIN, runList, runView, startRun, closeRun, moveOn, sentFrom, putAway, lookBack, approvalLine, lineRoom, inSightBox, KEYBOARD_MIN } from '../src/lib/orbit/question-run.js';
import { createAnswerDesk, questionsOf, questionText, answerFor, answerView, QUESTION_HOLD_MS, SENT_BEFORE_CHANGE } from '../src/lib/orbit/answers.js';
import { waitingCards, waitingView } from '../src/lib/orbit/waiting.js';
import { splitAway } from '../src/lib/orbit/put-off.js';
import { placeFilter } from '../src/lib/orbit/places.js';

const NOW = new Date(2026, 9, 21, 15, 0).getTime();
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const q = (n, extra = {}, ask = {}) => ({ id: ID(n), lane: 'idea', tag: 'Home', priority: 'P2', title: `Question ${n}`, text: 'x', ask: { kind: 'decide', what: `Shelf ${n}: (a) oak or (b) pine?`, why: 'The order closes.', ...ask }, ...extra });
const step = (n, extra = {}, ask = {}) => q(n, extra, { kind: 'do', what: `Read meter ${n}.`, ...ask });
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(ok => setImmediate(ok)); };
const refusal = (status, body) => Object.assign(new Error('refused'), { status, body });

// A page: the board's items, the desk over a pretend server, and the run as QuestionRun.jsx
// moves it. `tap` is an answer button, `go` the button at the bottom.
async function page(items, filter = null) {
  const server = { steps: [], putOff: { today: '2026-10-21', hour: 7, days: 30, items: [] }, answers: [], sent: [], next: null, online: true, wait: null };
  const timers = [];
  const p = { items, filter, now: NOW, run: null, server };
  p.desk = createAnswerDesk({
    api: {
      list: async () => ({ answers: server.answers, online: server.online, hidden: {}, steps: server.steps, putOff: server.putOff }),
      putOff: async body => {
        server.putOff = { ...server.putOff, items: [...server.putOff.items.filter(e => e.item !== body.item), ...(body.until ? [{ item: body.item, shown: body.shown, until: body.until, back: new Date(`${body.until}T07:00:00`).getTime(), due: '', priority: 'P1' }] : [])] };
        return { ok: true, putOff: server.putOff };
      },
      send: async body => {
        server.sent.push(body);
        if (server.wait) await server.wait;
        if (server.next) { const err = server.next; server.next = null; throw err; }
        const id = `m_sent${String(server.sent.length).padStart(4, '0')}`;
        if (body.about.choice === 'steps') { server.steps = [{ id, item: body.about.item, shown: body.about.shown, at: p.now, choice: 'steps', state: 'delivered' }]; return { id }; }
        server.answers = [...server.answers.filter(a => a.item !== body.about.item), { id, item: body.about.item, shown: body.about.shown, at: p.now, choice: body.about.choice ?? null, text: body.text || null, state: 'delivered' }];
        return { id };
      }
    },
    clock: () => p.now, setTimer: (fn, ms) => timers.push({ fn, at: p.now + ms })
  });
  p.board = next => { p.items = next; p.desk.setQuestions(questionsOf(next)); };
  // What QuestionRun.jsx does when the desk marks the words on the screen as changed: up to
  // the top, the focus on the title, the second again.
  p.shown = () => { p.desk.hold(p.view().id); p.pass(QUESTION_HOLD_MS); };
  p.pass = ms => { p.now += ms; for (const t of timers.splice(0)) { if (t.at <= p.now) t.fn(); else timers.push(t); } };
  p.cards = () => waitingCards({ items: splitAway(p.items, p.desk.state, questionText, p.now).here, today: '2026-10-21', roster: { agents: [], tagOwners: {} }, toPushEnv: null, now: p.now });
  p.list = () => runList(p.cards(), { filter: p.filter, answers: p.desk.state, now: p.now });
  p.view = () => runView(p.run, p.cards(), { ...p.list(), answers: p.desk.state, now: p.now });
  p.titles = () => p.list().open.map(c => c.title);
  p.start = () => { p.run = startRun(p.run, p.list().open); };
  p.go = () => { p.run = moveOn(p.run, p.list().open, p.view().question); };
  p.send = async (how, id = p.view().id) => {
    const card = answerFor(p.items.find(t => t.id === id));
    const went = await p.desk.send(card, how);
    if (went) p.run = sentFrom(p.run, p.list().open, card.item, card.question, went.choice);
    await settle();
    return went;
  };
  p.tap = choice => p.send({ choice });
  p.off = async until => {
    const card = answerFor(p.items.find(t => t.id === p.view().id));
    const went = await p.desk.notNow(card, until);
    if (went) p.run = putAway(p.run, p.list().open, card.item, card.question);
    await settle();
    return went;
  };
  p.where = () => { const v = p.view(); return `${v.title} ${v.at}/${v.total}`; };
  p.board(items);
  await p.desk.load();
  return p;
}

test('the questions are the panel\'s own, decisions and steps to take, in the panel\'s order: urgent and overdue first', async () => {
  const items = [q(1), q(2, { due: '2026-10-19' }), step(3, { priority: 'P0' }), q(4, { priority: 'P0' }), q(5, { due: '2026-10-21' }), q(6, { priority: 'P1' }), step(7),
    q(8, { id: 'an odd id' }), q(9, { lane: 'done' }), q(10, {}, { what: 'Move the bench?' })];
  const p = await page(items);
  assert.deepEqual(p.titles(), ['Question 3', 'Question 4', 'Question 2', 'Question 5', 'Question 6', 'Question 1', 'Question 7', 'Question 10']);
  const listed = waitingView(p.cards(), { all: true }).shown.map(c => c.title).filter(t => p.titles().includes(t));
  assert.deepEqual(p.titles(), listed, 'the order the panel has them in');
});

test('past the panel\'s first nine too; with a place picked that place\'s only, in its own list\'s order', async () => {
  const items = Array.from({ length: 14 }, (_, i) => q(i, {}, i % 2 ? { where: 'mini' } : {}));
  const all = await page(items);
  assert.equal(all.list().open.length, 14);
  const mini = await page([...items, q(20, { priority: 'P0' }), q(21, { due: '2026-10-20' }, { where: 'mini' }), step(22, {}, { where: 'mini' })], placeFilter('mini'));
  assert.deepEqual(mini.titles(), ['Question 21', ...[1, 3, 5, 7, 9, 11, 13, 22].map(n => `Question ${n}`)]);
  assert.deepEqual((await page(items, 'alerts')).titles(), [], 'no question on that tile\'s list');
  assert.equal(RUN_MIN, 2);
});

test('one that has its answer is not a question any more; no answers can be read here, no questions', async () => {
  const p = await page([q(1), q(2), q(3)]);
  p.start();
  await p.tap('a');
  assert.deepEqual(p.titles(), ['Question 2', 'Question 3']);
  const off = runList(p.cards(), { answers: { ...p.desk.state, can: false }, now: NOW });
  assert.deepEqual(off.open, []);
  assert.equal(runView(null, p.cards(), { ...p.list(), answers: p.desk.state, now: NOW }), null);
  assert.equal(runView(closeRun(p.run), p.cards(), { ...p.list(), answers: p.desk.state, now: NOW }), null);
});

test('an answer goes out as the card\'s own, says so, and the next question comes; back to it, and on again', async () => {
  const p = await page([q(1), q(2), q(3)]);
  p.start();
  assert.deepEqual([p.where(), p.view().phase, p.view().go, p.view().sent], ['Question 1 1/3', 'ask', 'Skip', null]);
  await p.tap('b');
  assert.equal(p.server.sent.length, 1);
  assert.deepEqual([p.server.sent[0].text, p.server.sent[0].about.item, p.server.sent[0].about.choice], ['', ID(1), 'b']);
  assert.deepEqual([p.where(), p.view().sent], ['Question 2 2/3', { line: 'Sent (b)', title: 'Question 1' }]);
  p.run = lookBack(p.run);
  let v = p.view();
  assert.deepEqual([v.phase, v.title, v.go, v.back, v.sent, v.question], ['answered', 'Question 1', 'Carry on', true, null, null]);
  // Answer again from there changes that answer and keeps his place.
  p.desk.again(ID(1));
  assert.deepEqual([p.view().phase, p.view().changed], ['ask', false], 'its words are the ones he answered');
  p.pass(QUESTION_HOLD_MS);
  await p.tap('a');
  assert.ok(p.server.sent[1].about.replaces, 'and says which answer it replaces');
  v = p.view();
  assert.deepEqual([v.phase, v.title, v.back], ['answered', 'Question 1', true]);
  p.go();
  assert.deepEqual([p.where(), p.view().sent.line, p.run.sent], ['Question 2 2/3', 'Sent (a)', 1]);
  // Typed words, with the lead away.
  p.server.online = false;
  await p.desk.load();
  p.desk.setDraft(ID(2), 'Neither, ask me in May.');
  await p.send();
  assert.deepEqual([p.where(), p.view().sent.line], ['Question 3 3/3', 'Sent, queued until Jarvis is back']);
});

test('a skip sends nothing and puts it at the back, on closing and starting again too', async () => {
  const p = await page([q(1), q(2), q(3)]);
  p.start();
  p.go();
  assert.equal(p.where(), 'Question 2 2/3');
  p.run = closeRun(p.run);
  p.start();
  assert.equal(p.where(), 'Question 2 1/3', 'what is still open, the skipped one last');
  await p.tap('a');
  p.go();
  assert.equal(p.where(), 'Question 1 3/3');
  p.go();
  const v = p.view();
  assert.deepEqual([v.phase, v.did, v.left, v.go], ['end', 'You answered 1 and skipped 2.', 2, null]);
  assert.equal(p.server.sent.length, 1);
  p.start();
  assert.equal(p.where(), 'Question 3 1/2', 'skipped before Question 1 was skipped again');
  assert.equal(moveOn(null, [], null), null);
});

test('back to the last answer from the end, and to the end again', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  await p.tap('a');
  await p.tap('a');
  assert.deepEqual([p.view().phase, p.view().left, p.view().did], ['end', 0, 'You answered 2.']);
  p.run = lookBack(p.run);
  assert.deepEqual([p.view().title, p.view().go], ['Question 2', 'Back to the end']);
  p.go();
  assert.equal(p.view().phase, 'end');
});

test('the board moves under him: the one he reads stays, and the count follows what is left', async () => {
  const p = await page([q(1), q(2), q(3), q(4)]);
  p.start();
  p.go();
  assert.equal(p.where(), 'Question 2 2/4');
  p.board([q(1), q(2), q(4), q(5), q(6, { priority: 'P0' })]);
  assert.equal(p.where(), 'Question 2 2/5', 'an urgent new one does not push in');
  p.go();
  assert.equal(p.where(), 'Question 6 3/5', 'it is next');
  // A new place label takes a question off a picked place\'s list, never off his screen.
  const at = await page([q(1, {}, { where: 'mini' }), q(2, {}, { where: 'mini' })], placeFilter('mini'));
  at.start();
  at.board([q(1, {}, { where: 'pi' }), q(2, {}, { where: 'mini' })]);
  assert.deepEqual([at.where(), at.view().phase], ['Question 1 1/2', 'ask']);
});

test('reworded while he reads: said, held, and no button sends under the old words or the new until he has had a moment', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  const old = answerFor(q(1));
  p.board([q(1, {}, { what: 'Shelf 1, again: (a) steel or (b) none?' }), q(2)]);
  const v = p.view();
  assert.deepEqual([v.phase, v.title, v.changed, v.wait, v.card.what], ['ask', 'Question 1', true, true, 'Shelf 1, again: (a) steel or (b) none?']);
  assert.equal(await p.desk.send(old, { choice: 'a' }), undefined);
  assert.equal(await p.tap('a'), undefined);
  assert.equal(p.server.sent.length, 0);
  assert.equal(p.where(), 'Question 1 1/2');
  assert.equal(p.desk.state.reworded[ID(1)], true, 'what takes him to the top');
  p.pass(QUESTION_HOLD_MS);
  assert.equal(await p.tap('a'), undefined, 'not before he was taken there');
  p.shown();
  assert.deepEqual([p.view().changed, p.view().wait, p.desk.state.reworded], [true, false, {}], 'the line under the title stays');
  await p.tap('a');
  assert.deepEqual([p.server.sent.length, p.where()], [1, 'Question 2 2/2']);
  // And the one he looks back at.
  p.run = lookBack(p.run);
  assert.equal(p.view().changed, false);
  p.board([q(1, {}, { what: 'Third time: (a) tin or (b) none?' }), q(2)]);
  await p.desk.load();
  await settle();
  assert.deepEqual([p.view().phase, p.view().changed], ['ask', true]);
  // With words in the box too: the box's own line is down by the buttons, out of sight.
  p.go();
  p.desk.setDraft(ID(2), 'Half of it.');
  p.board([p.items[0], q(2, {}, { what: 'Shelf 2: (a) one or (b) two?' })]);
  assert.deepEqual([p.view().changed, answerView(p.desk.state, p.view().card.answer, p.now).note.text, p.desk.state.drafts[ID(2)]], [true, 'This question changed. Read it again.', 'Half of it.']);
});

test('reworded after he passed it: it comes up again, answered or skipped', async () => {
  const p = await page([q(1), q(2), q(3)]);
  p.start();
  await p.tap('a');
  p.go();
  p.board([q(1, {}, { what: 'And the back: (a) open or (b) closed?' }), q(2, {}, { what: 'Shelf 2: (a) oak, (b) pine or (c) wait?' }), q(3)]);
  await p.desk.load();
  await settle();
  assert.equal(p.where(), 'Question 3 3/5');
  p.go();
  assert.equal(p.view().title, 'Question 1');
  p.go();
  assert.equal(p.view().title, 'Question 2');
});

test('reworded while his answer was on its way, and the server took it: he stays and is told', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  let land;
  p.server.wait = new Promise(ok => { land = ok; });
  const sending = p.tap('a');
  await settle();
  assert.equal(p.view().wait, true, 'no skip while it is on its way');
  p.board([q(1, {}, { what: 'Shelf 1, again: (a) steel or (b) none?' }), q(2)]);
  land();
  assert.equal(await sending, undefined);
  assert.equal(p.where(), 'Question 1 1/2');
  assert.equal(answerView(p.desk.state, p.view().card.answer, p.now).note.text, SENT_BEFORE_CHANGE);
  p.board([q(2)]);
  assert.equal(p.view().gone, 'This question is no longer waiting on you. Your answer went to its earlier words.');
});

test('cleared before his tap got there: the lost tap is said though nothing was typed', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  p.server.next = refusal(409, { changed: true });
  await p.tap('a');
  p.board([q(2)]);
  assert.equal(p.view().gone, 'This question is no longer waiting on you. Your answer to it was not sent.');
});

test('cleared or answered on another device while he reads: it says so, takes nothing, and Next goes on', async () => {
  const p = await page([q(1), q(2), q(3), q(4)]);
  p.start();
  p.board([q(2), q(3), q(4)]);
  let v = p.view();
  assert.deepEqual([v.phase, v.title, v.card, v.gone, v.go, v.at, v.total], ['gone', 'Question 1', null, 'This question is no longer waiting on you.', 'Next', 1, 4]);
  p.go();
  assert.deepEqual([p.where(), p.run.skips], ['Question 2 2/4', 0]);
  p.server.answers = [{ id: 'm_other0001', item: ID(2), shown: (await import('node:crypto')).createHash('sha256').update(answerFor(q(2)).question).digest('hex'), at: p.now, choice: 'b', text: null, state: 'delivered' }];
  await p.desk.load();
  v = p.view();
  assert.deepEqual([v.phase, v.go, v.sent, v.at], ['answered', 'Next', null, 2]);
  p.go();
  assert.equal(p.where(), 'Question 3 3/4');
  // With words typed, and a tap the server refused: both are said.
  p.desk.setDraft(ID(3), 'Half of it.');
  p.server.next = refusal(409, { changed: true });
  assert.equal(await p.tap('a'), undefined);
  assert.equal(p.where(), 'Question 3 3/4');
  p.board([q(4)]);
  assert.equal(p.view().gone, 'This question is no longer waiting on you. Your answer to it was not sent. What you typed is kept in Needs you.');
  // The last one he answered, cleared since: what Jarvis does with an answer.
  p.go();
  await p.tap('b');
  p.board([]);
  p.run = lookBack(p.run);
  assert.equal(p.view().gone, 'Your answer was sent, and the question is off your list.');
});

test('a send that fails, or that somebody else\'s answer beat, stays on its question', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  p.server.next = new Error('offline');
  assert.equal(await p.tap('a'), undefined);
  assert.equal(p.where(), 'Question 1 1/2');
  assert.equal(answerView(p.desk.state, p.view().card.answer, p.now).note.action, 'Try again');
  // The card\'s own Try again sends what was held, and then it goes on.
  await p.send({ confirmed: true });
  assert.deepEqual([p.where(), p.view().sent.line, p.server.sent[0].clientId === p.server.sent[1].clientId], ['Question 2 2/2', 'Sent (a)', true]);
  p.server.next = refusal(409, { answered: true });
  assert.equal(await p.tap('a'), undefined);
  assert.equal(p.where(), 'Question 2 2/2');
});

test('an answer that lands after he closed, or on a question he has left, moves nothing', async () => {
  const p = await page([q(1), q(2), q(3)]);
  p.start();
  const [open, card] = [p.list().open, answerFor(q(1))];
  const closed = closeRun(p.run);
  assert.equal(sentFrom(closed, open, card.item, card.question, 'a'), closed);
  p.go();
  const run = p.run;
  assert.equal(sentFrom(run, open, card.item, card.question, 'a'), run);
  const back = lookBack({ ...run, last: { id: ID(3), title: 'x', choice: 'a' } });
  assert.equal(sentFrom(back, open, ID(2), 'q', 'a'), back, 'nor while he looks back');
  assert.equal(lookBack(run), run, 'nothing sent, nothing to look back at');
});

test('a device that stops being able to answer: said, and Skip still goes on', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  const v = runView(p.run, p.cards(), { open: [], steps: 0, answers: { ...p.desk.state, can: false }, now: NOW });
  assert.deepEqual([v.phase, v.go, v.title], ['off', 'Skip', 'Question 1']);
});

test('the desk\'s hold: no tap for a second on a question that has just come up, then as before', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  p.desk.hold(ID(1));
  assert.deepEqual([p.view().wait, answerView(p.desk.state, p.view().card.answer, p.now).hold], [true, true]);
  assert.equal(await p.tap('a'), undefined);
  p.pass(QUESTION_HOLD_MS - 1);
  assert.equal(await p.tap('a'), undefined);
  assert.equal(p.server.sent.length, 0);
  p.pass(1);
  assert.equal(p.view().wait, false);
  await p.tap('a');
  assert.equal(p.server.sent.length, 1);
});

test('the approval cards that wait, one line; none, no line', () => {
  assert.equal(approvalLine({ alerts: [{ approval: false }, {}], openCard: 0 }), null);
  assert.equal(approvalLine({ alerts: [], openCard: 1, stillOpen: true }), 'An approval card is waiting.');
  assert.equal(approvalLine({ alerts: [], openCard: 0, stillOpen: true }), 'An approval card is waiting.');
  assert.equal(approvalLine({ alerts: [{ approval: true }, { approval: true }], openCard: 1 }), '3 approval cards are waiting.');
});

test('that line keeps its room when the approval card is gone, until another question comes up', () => {
  let room = lineRoom(null, 'ask 1', null);
  assert.equal(room, null, 'no card, no room');
  room = lineRoom(room, 'ask 1', 'An approval card is waiting.');
  assert.deepEqual(room, { key: 'ask 1', text: 'An approval card is waiting.', gone: false });
  room = lineRoom(room, 'ask 1', null);
  assert.deepEqual(room, { key: 'ask 1', text: 'An approval card is waiting.', gone: true });
  assert.deepEqual(lineRoom(room, 'ask 1', null), room, 'drawn again, the same');
  assert.equal(lineRoom(room, 'ask 1', '2 approval cards are waiting.').gone, false);
  assert.equal(lineRoom(room, 'ask 2', null), null);
});

test('a keyboard over the page: the screen fits what is in sight; none, or a zoomed page, and it fills the page', () => {
  assert.deepEqual(inSightBox({ height: 508.4, offsetTop: 40.2, scale: 1 }, 844), { top: 40, height: 508 });
  assert.equal(inSightBox({ height: 844, offsetTop: 0, scale: 1 }, 844), null);
  assert.equal(inSightBox({ height: 844 - KEYBOARD_MIN + 1, offsetTop: 0, scale: 1 }, 844), null, 'a browser bar is no keyboard');
  assert.equal(inSightBox({ height: 422, offsetTop: 0, scale: 2 }, 844), null);
  assert.equal(inSightBox({ height: 508, offsetTop: -3, scale: 1 }, 844).top, 0);
  for (const odd of [undefined, null, { height: 0, offsetTop: 0, scale: 1 }]) assert.equal(inSightBox(odd, 844), null);
});

// ---- the page's wiring, read from the source ----

test('a step to take: Done goes on to the next, Send me the steps stays on the card, and Skip leaves it for later', async () => {
  const p = await page([step(1), step(2), q(3)]);
  p.start();
  let card = answerView(p.desk.state, p.view().card.answer, p.now);
  assert.deepEqual([p.where(), card.done, card.steps, card.yesNo, p.view().go], ['Question 1 1/3', true, true, false, 'Skip']);
  assert.equal(await p.tap('steps'), undefined);
  card = answerView(p.desk.state, p.view().card.answer, p.now);
  assert.deepEqual([p.where(), card.done, card.steps, typeof card.asked], ['Question 1 1/3', true, false, 'string']);
  await p.tap('done');
  assert.deepEqual([p.where(), p.view().sent], ['Question 2 2/3', { line: 'Sent Done', title: 'Question 1' }]);
  p.go();
  await p.tap('a');
  assert.deepEqual([p.view().phase, p.view().did, p.view().left], ['end', 'You answered 2 and skipped 1.', 1]);
  p.start();
  assert.equal(p.where(), 'Question 2 1/1');
});

test('Not now goes on to the next, is no skip, and the question stays out until its morning; put off elsewhere, it says so', async () => {
  const p = await page([q(1), step(2), q(3), q(4)]);
  p.start();
  assert.equal(await p.off('2026-10-24'), true);
  assert.deepEqual([p.where(), p.run.skips, p.run.away, p.view().sent, p.server.sent.length], ['Question 2 2/4', 0, 1, null, 0]);
  await p.tap('done');
  p.go();
  // Put off on another device while he reads it, with words typed here.
  p.desk.setDraft(ID(4), 'Half of it.');
  p.server.putOff = { ...p.server.putOff, items: [...p.server.putOff.items, { item: ID(4), shown: (await import('node:crypto')).createHash('sha256').update(questionText(q(4))).digest('hex'), until: '2026-10-26', back: new Date(2026, 9, 26, 7).getTime(), due: '', priority: 'P1' }] };
  await p.desk.load();
  assert.deepEqual([p.view().phase, p.view().gone, p.view().go], ['gone', 'This question was put off until Mon, Oct 26. What you typed was not sent. It is kept in Needs you.', 'Next']);
  p.go();
  assert.deepEqual([p.view().phase, p.view().did, p.view().left], ['end', 'You answered 1, skipped 1 and put off 1.', 1]);
  p.start();
  assert.deepEqual(p.titles(), ['Question 3']);
  p.now = new Date(2026, 9, 24, 7).getTime();
  assert.deepEqual(p.titles(), ['Question 1', 'Question 3']);
  assert.equal(putAway(p.run, p.list().open, ID(1), 'x'), p.run, 'one that is not on the screen moves nothing');
  assert.equal(putAway(closeRun(p.run), [], ID(3), 'x').open, false);
});

const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');

test('one way to send: the card\'s own box over the desk, and nothing in the run makes a request or picks an answer', () => {
  const jsx = read('QuestionRun.jsx');
  const lib = readFileSync(new URL('../src/lib/orbit/question-run.js', import.meta.url), 'utf8');
  assert.equal((jsx.match(/answers\.send\(/g) ?? []).length, 1);
  assert.match(jsx, /const went = await answers\.send\(card, how\);\s*if \(went\) setRun\(run => sentFrom\(/);
  assert.match(jsx, /const went = await answers\.notNow\(card, until\);\s*if \(went\) setRun\(run => putAway\(/);
  assert.match(jsx, /<AnswerBox card=\{card\} answers=\{box\} now=\{now\} \/>/);
  for (const code of [jsx, lib]) assert.doesNotMatch(code.replace(/^\s*\/\/.*$/gm, ''), /fetch\(|answersApi|chatApi|choice: '|confirmed|onKeyDown|onTouch|onPointer|swipe|localStorage|sessionStorage|dangerouslySetInnerHTML/i);
  assert.doesNotMatch(jsx, /\.focus\(\)|autoFocus/, 'the focus goes to the title alone');
  assert.match(jsx, /if \(id !== null\) hold\(id\);[\s\S]{0,120}title\.current\?\.focus\(/);
  assert.match(jsx, /const reworded = answers\.state\.reworded\[id\] === true;/);
  assert.match(jsx, /body\.current\.scrollTop = 0;[\s\S]{0,80}\}, \[phase, id, back, reworded, hold\]\);/, 'and new words take him to the top');
  assert.match(jsx, /room\.current = lineRoom\(room\.current, `\$\{phase\} \$\{id\} \$\{back\}`, approvals\);/);
  assert.match(jsx, /disabled=\{view\.wait\} onClick=\{\(\) => setRun\(run => moveOn\(/);
  assert.match(jsx, /key=\{id \?\? 'end'\}/, 'a button is never the last question\'s one again');
});

test('the way in, and what is behind the run', () => {
  const panel = read('Waiting.jsx');
  assert.match(panel, /\{list\.open\.length >= RUN_MIN && \(\s*<button type="button" ref=\{start\}/);
  assert.match(panel, /const setRun = next => setState\(s => \(\{ \.\.\.s, open: null, run: /, 'no card is open behind it');
  assert.match(panel, /\{card && !running && <HomeCard /, 'the approval card comes back held');
  assert.match(panel, /const pick = id => setState\(s => \(\{ \.\.\.s, filter:/, 'a picked tile forgets no skip');
  const css = read('question-run.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'only the page\'s own colours, light and dark');
});
