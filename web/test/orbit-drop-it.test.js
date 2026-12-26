// "Drop it" on a question (src/lib/orbit/drop-it.js, and the desk in answers.js): what is held and what
// goes, the ten seconds of Undo, and that no count and no line takes it for an answer. The clock and the
// requests are fakes; every item, id, name and word is invented. The server's half is in
// server/test/answers.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DROP, DROP_ON, UNDO_MS, DROPPING, DROP_DOES, DROPPED_SAID, ENDS_ANYWAY, URGENT_ANYWAY, dropWarning as warn } from '../src/lib/orbit/drop-it.js';
import { createAnswerDesk, questionsOf, questionText, answerView, answerFor, answerMark, cleanAnswer, isDropped, keptDrafts, unsentItems, QUESTION_CHANGED, QUESTION_HOLD_MS, DROPPED_BEFORE_CHANGE, ANSWERED_BEFORE } from '../src/lib/orbit/answers.js';
import { sha256Hex } from '../src/lib/orbit/chat.js';
import { cardWords } from '../src/lib/orbit/build.js';
import { needsOf } from '../src/lib/orbit/needs.js';
import { waitingView } from '../src/lib/orbit/waiting.js';
import { throughList, throughLabel } from '../src/lib/orbit/go-through.js';
import { startRun, runView, moveOn, dropIn, sentFrom } from '../src/lib/orbit/question-run.js';
import { outcomesView } from '../src/lib/orbit/outcomes.js';
import { picksList, openPicks, picksView } from '../src/lib/orbit/picks.js';
import { askMarks, askHere, DROPPED } from '../src/lib/orbit/ask-here.js';

const NOW = new Date(2026, 9, 21, 15, 10).getTime();
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const q = (n, ask = {}, extra = {}) => ({ id: ID(n), lane: 'idea', tag: 'Home', priority: 'P2', title: `Shelf ${n}`, text: 'x', ask: { kind: 'decide', what: 'Oak for the shelf?', why: 'The wall is bare.', where: 'here', ...ask }, ...extra });
const todo = (n, extra = {}) => q(n, { kind: 'do', what: 'Read the meter by the door.' }, extra);
const word = n => q(n, { kind: 'word', what: 'Say when.' });
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(ok => setImmediate(ok)); };
const refusal = (status, body = {}) => Object.assign(new Error(body.error ?? 'refused'), { status, body });
const newServer = () => ({ answers: [], sent: [], next: null, lost: null, knows: true });

async function page(items, server = newServer()) {
  const timers = [];
  const p = { items, now: NOW, server };
  p.desk = createAnswerDesk({
    api: {
      list: async () => ({ answers: server.answers, online: true, hidden: {}, steps: [], ...(server.knows ? { drop: true } : {}), putOff: { today: '2026-10-21', hour: 7, days: 30, items: [] } }),
      send: async body => {
        server.sent.push(body);
        await server.wait;
        if (server.next) { const err = server.next; server.next = null; throw err; }
        const had = server.answers.find(a => a.item === body.about.item && a.shown === body.about.shown);
        if (had && body.about.replaces !== had.id) throw refusal(409, { answered: true, answer: had });
        const id = `m_sent${String(server.sent.length).padStart(4, '0')}`;
        server.answers = [...server.answers.filter(a => a.item !== body.about.item), { id, item: body.about.item, shown: body.about.shown, at: body.composedAt, choice: body.about.choice ?? null, text: body.text || null, state: 'delivered', again: body.about.replaces !== undefined }];
        return { id };
      },
      putOff: async () => { throw new Error('not here'); }
    },
    clock: () => p.now, setTimer: (fn, ms) => timers.push({ fn, at: p.now + ms })
  });
  p.board = next => { p.items = next; p.desk.setQuestions(questionsOf(next)); };
  p.pass = async ms => { p.now += ms; for (const t of timers.splice(0)) { if (t.at <= p.now) t.fn(); else timers.push(t); } await settle(); };
  p.item = n => p.items.find(t => t.id === ID(n));
  p.view = n => answerView(p.desk.state, answerFor(p.item(n)), p.now);
  p.drop = n => p.desk.drop(answerFor(p.item(n)));
  p.cards = () => needsOf({ board: { todos: p.items, loaded: true, error: null, readAt: p.now }, answers: { state: p.desk.state }, roster: { agents: [], tagOwners: {} }, since: { failed: [], findings: [] }, now: p.now }).cards;
  p.panel = (how = {}) => waitingView(p.cards(), how);
  p.list = () => throughList(p.cards(), 'here', { answers: p.desk.state, now: p.now });
  p.board(items);
  await p.desk.load();
  return p;
}

test('a drop is held ten seconds, then goes as a token with the question\'s print and no words', async () => {
  const p = await page([q(1), todo(2)]);
  assert.deepEqual([p.view(1).drop, p.view(2).drop, UNDO_MS], [true, true, 10_000]);
  for (const n of [1, 2]) {
    assert.equal(p.drop(n), true);
    const v = p.view(n);
    assert.deepEqual([v.mode, v.dropped, v.undo, v.line, v.tap, v.canAgain], ['answered', true, true, DROPPING, null, false]);
    await p.pass(UNDO_MS - 1);
    assert.equal(p.server.sent.length, n - 1, 'nothing has gone');
    const at = p.now - (UNDO_MS - 1);
    await p.pass(1);
    const { about, text, composedAt, confirmed } = p.server.sent[n - 1];
    assert.deepEqual([about, text, composedAt, confirmed], [{ item: ID(n), shown: await sha256Hex(questionText(p.item(n))), choice: DROP }, '', at, false]);
    const sent = p.view(n);
    assert.deepEqual([sent.dropped, sent.undo, sent.canAgain], [true, false, true]);
    assert.match(sent.line, /^Dropped 3:10 PM, waiting for Jarvis$/);
    assert.deepEqual(p.desk.state.dropping, {});
  }
});

test('Undo: nothing is sent, the question is open as it was, and its buttons wait a moment where Undo stood', async () => {
  const p = await page([q(1)]);
  p.drop(1);
  await p.pass(UNDO_MS - 1);
  p.desk.undoDrop(ID(1));
  assert.deepEqual([p.view(1).mode, p.view(1).hold, p.view(1).drop], ['ask', true, true]);
  assert.equal(p.drop(1), false, 'not in that moment');
  await p.pass(UNDO_MS);
  assert.deepEqual([p.server.sent, p.view(1).hold, p.view(1).note], [[], false, null]);
  // Dropped again after that, its own ten seconds count, and Undo is over once it is on its way.
  assert.equal(p.drop(1), true);
  await p.pass(UNDO_MS - 1);
  assert.equal(p.server.sent.length, 0);
  p.now += 1;
  let go;
  p.server.wait = new Promise(ok => { go = ok; });
  p.desk.flushDrops();
  assert.equal(p.view(1).undo, false);
  p.desk.undoDrop(ID(1));
  p.desk.flushDrops();
  await settle();
  assert.deepEqual([p.view(1).dropped, p.view(1).undo], [true, false], 'until the server has said what became of it');
  go();
  await settle();
  assert.deepEqual([p.server.sent.length, p.view(1).dropped], [1, true]);
});

test('while one is held nothing else of its card goes, and the token never goes by itself', async () => {
  const p = await page([q(1), q(2)]);
  const card = answerFor(p.item(1));
  await p.desk.send(card, { choice: DROP });
  assert.deepEqual([p.server.sent, p.view(1).mode], [[], 'ask'], 'only through its ten seconds');
  p.drop(1);
  p.desk.setDraft(ID(1), 'Cherry', 'Shelf 1');
  for (const how of [{ choice: 'yes' }, { choice: DROP }, { confirmed: true }, {}]) await p.desk.send(card, how);
  assert.equal(await p.desk.notNow(card, '2026-10-22'), false);
  assert.equal(p.drop(1), false);
  assert.deepEqual(p.server.sent, []);
  await p.desk.send(answerFor(p.item(2)), { choice: 'yes' });
  assert.equal(p.server.sent.length, 1, 'another card is its own');
  // Words that came into the box meanwhile stay with him, and never go along.
  await p.pass(UNDO_MS);
  assert.deepEqual([p.server.sent[1].text, p.view(1).dropped, p.view(1).kept], ['', true, { text: 'Cherry', note: ANSWERED_BEFORE }]);
  p.board([p.item(2)]);
  assert.deepEqual(keptDrafts(p.desk.state, []).map(k => k.text), ['Cherry']);
});

test('no drop with words in the box, on another answer, in the first moment, or on an ask that waits on his own word', async () => {
  const p = await page([q(1), word(2), q(3)]);
  p.desk.setDraft(ID(1), 'Cherry', 'Shelf 1');
  assert.deepEqual([p.view(1).drop, p.view(1).later, p.drop(1)], [true, false, false]);
  p.desk.discard(ID(1));
  p.desk.hold(ID(1));
  assert.equal(p.drop(1), false);
  await p.pass(QUESTION_HOLD_MS);
  assert.equal(answerFor(p.item(2)), null);
  assert.equal(p.desk.drop(null), false);
  await p.desk.send(answerFor(p.item(3)), { choice: 'no' });
  await settle();
  assert.equal(p.drop(3), false);
  p.desk.again(ID(3));
  assert.deepEqual([p.view(3).drop, p.drop(3)], [false, false], 'Answer again is for an answer');
});

test('dropped on two devices it is dropped once, and says so on both; an answer there already stands', async () => {
  const server = newServer();
  const phone = await page([q(1), q(2)], server), pad = await page([q(1), q(2)], server);
  phone.drop(1); pad.drop(1);
  await phone.pass(UNDO_MS); await pad.pass(UNDO_MS);
  assert.equal(server.answers.length, 1);
  for (const p of [phone, pad]) assert.deepEqual([p.view(1).dropped, p.view(1).undo, p.view(1).lost, p.desk.state.notes, p.desk.state.dropping], [true, false, null, {}, {}]);
  phone.drop(2);
  await pad.desk.send(answerFor(pad.item(2)), { choice: 'yes' });
  await phone.desk.load();
  assert.deepEqual([phone.view(2).dropped, phone.view(2).tap], [false, 'Yes'], 'the Yes shows at once');
  await phone.pass(UNDO_MS);
  assert.deepEqual([phone.view(2).tap, phone.view(2).lost, server.answers.find(a => a.item === ID(2)).choice], ['Yes', 'Your Drop it was not sent.', 'yes']);
});

test('a question reworded while the drop is held is not dropped, and one reworded after it asks again', async () => {
  const p = await page([q(1), q(2)]);
  p.drop(1);
  p.board([q(1, { what: 'Pine for the shelf?' }), q(2)]);
  assert.deepEqual([p.view(1).mode, p.view(1).hold, p.view(1).reworded], ['ask', true, `${QUESTION_CHANGED} Your Drop it was not sent.`]);
  assert.deepEqual(p.desk.state.dropping, {});
  await p.pass(UNDO_MS);
  assert.deepEqual([p.server.sent, p.desk.state.dropping, unsentItems(p.desk.state)], [[], {}, [ID(1)]]);
  p.drop(2);
  await p.pass(UNDO_MS);
  assert.equal(p.view(2).dropped, true);
  p.board([p.item(1), q(2, { what: 'Pine for the shelf?' })]);
  p.desk.hold(ID(2));
  await p.pass(QUESTION_HOLD_MS);
  assert.deepEqual([p.view(2).mode, p.view(2).drop, isDropped(p.desk.state, answerFor(p.item(2)), p.now)], ['ask', true, false]);
});

test('reworded while the drop is on its way: it is said, and the new question is open', async () => {
  const p = await page([q(1)]);
  p.drop(1);
  p.now += UNDO_MS;
  p.desk.flushDrops();
  p.board([q(1, { what: 'Pine for the shelf?' })]);
  assert.deepEqual([p.view(1).mode, p.view(1).hold], ['ask', true], 'the new words are not dropped, not even for that moment');
  await settle();
  assert.deepEqual([p.server.sent.length, p.view(1).mode, p.desk.state.notes[ID(1)].text], [1, 'ask', DROPPED_BEFORE_CHANGE]);
  // Changed on the board first: the server refuses it.
  const o = await page([q(1)]);
  o.drop(1);
  o.server.next = refusal(409, { error: QUESTION_CHANGED, changed: true });
  await o.pass(UNDO_MS);
  assert.deepEqual([o.view(1).mode, o.view(1).note.text], ['ask', `${QUESTION_CHANGED} Your Drop it was not sent.`]);
});

test('a drop that is not taken says so and the question stays; Try again sends that one, still with no words', async () => {
  const p = await page([q(1)]);
  p.drop(1);
  p.server.next = refusal(503);
  await p.pass(UNDO_MS);
  let v = p.view(1);
  assert.deepEqual([v.mode, v.unsent, v.note], ['ask', true, { text: 'Not dropped: the server did not answer.', action: 'Try again' }]);
  assert.equal(p.panel().total, 1, 'it counts again');
  assert.equal(p.drop(1), false, 'the one that waits comes first');
  p.desk.setDraft(ID(1), 'Cherry', 'Shelf 1');
  await p.desk.send(answerFor(p.item(1)), { confirmed: true });
  await settle();
  v = p.view(1);
  assert.deepEqual([p.server.sent.map(s => [s.about.choice, s.text, s.clientId === p.server.sent[0].clientId]), v.dropped, v.kept.text], [[[DROP, '', true], [DROP, '', true]], true, 'Cherry']);
  const o = await page([q(1)]);
  o.drop(1);
  o.server.next = refusal(400, { error: 'Drop it is off on this server' });
  await o.pass(UNDO_MS);
  assert.deepEqual(o.view(1).note, { text: 'Not dropped: Drop it is off on this server.', action: null });
});

test('the page put away or closed: what is held goes at once, in the very turn, and once', async () => {
  const p = await page([q(1), q(2)]);
  p.drop(1); p.drop(2);
  await settle();
  p.desk.flushDrops();
  await Promise.resolve();
  assert.deepEqual(p.server.sent.map(s => s.about.item), [ID(1), ID(2)]);
  await p.pass(UNDO_MS);
  assert.equal(p.server.sent.length, 2);
  p.desk.flushDrops();
  assert.equal(p.server.sent.length, 2);
  const hook = readFileSync(new URL('../src/orbit/useAnswers.js', import.meta.url), 'utf8');
  assert.match(hook, /const hidden = \(\) => \{ if \(document\.visibilityState === 'hidden'\) desk\.flushDrops\(\); \};\s*document\.addEventListener\('visibilitychange', hidden\);/, 'from the event, not from a redraw');
  assert.match(DROP_DOES, /undo it for ten seconds, or until you leave the page\.$/);
  assert.match(hook, /window\.addEventListener\('pagehide', desk\.flushDrops\);/);
  assert.match(readFileSync(new URL('../src/orbit/answersApi.js', import.meta.url), 'utf8'), /keepalive: body\.about\?\.choice === 'drop'/);
  // Nor does a new build take the page away under it.
  const o = await page([q(1)]);
  assert.equal(cardWords(o.desk.state), false);
  o.drop(1);
  assert.equal(cardWords(o.desk.state), true);
});

test('an older server: no button, and nothing goes', async () => {
  const server = { ...newServer(), knows: false };
  const p = await page([q(1), todo(2)], server);
  assert.deepEqual([p.view(1).drop, p.view(2).drop, p.drop(1), p.view(1).mode], [false, false, false, 'ask']);
  assert.equal(DROP_ON, true);
});

test('it is in no count from the tap on, its card stays, and Undo brings it back', async () => {
  const p = await page([q(1), q(2), q(3, {}, { due: '2026-10-22' }), word(4)]);
  const counts = () => { const v = p.panel(); return [v.total, v.count, ...['due', 'decide'].map(id => v.tiles.find(t => t.id === id).n), v.places.find(x => x.id === 'here').n, p.list().open.length, throughLabel('here', p.list().open.length)]; };
  assert.deepEqual(counts(), [4, 4, 1, 2, 4, 3, 'Open: 3 questions you can answer here']);
  p.drop(1);
  assert.deepEqual(counts(), [3, 3, 1, 1, 3, 2, 'Open: 2 questions you can answer here']);
  assert.equal(p.panel().shown.length, 4, 'the card is there until Jarvis takes it off');
  assert.match(p.panel().showing, /^Showing all 3\. One more is here until Jarvis takes it off: you dropped it\.$/);
  p.desk.undoDrop(ID(1));
  assert.equal(counts()[0], 4);
  assert.equal(p.panel().showing, 'Showing all 4.');
  await p.pass(QUESTION_HOLD_MS);
  p.drop(1); p.drop(3);
  await p.pass(UNDO_MS);
  assert.deepEqual(counts(), [2, 2, 0, 1, 2, 1, 'Open: Needs you']);
  assert.match(p.panel({ filter: 'due' }).showing, /^Showing 0 due soon\. .* One more is here until Jarvis takes it off/);
  assert.equal(p.panel({ filter: 'due' }).empty, null);
  // An answered one counts until Jarvis has dealt with it, as ever.
  await p.desk.send(answerFor(p.item(2)), { choice: 'yes' });
  assert.equal(p.panel().total, 2);
});

test('in the run it stays with its Undo until he moves on, and the end says so, but not of one that is open again', async () => {
  const p = await page([q(1), q(2), q(3)]);
  let run = startRun(null, p.list().open);
  const view = () => runView(run, p.cards(), { ...p.list(), answers: p.desk.state, now: p.now });
  const drop = n => { p.drop(n); run = dropIn(run, ID(n)); };
  drop(1);
  assert.deepEqual([view().phase, view().id, view().go, view().after], ['answered', ID(1), 'Next', '2 more after this']);
  run = moveOn(run, p.list().open, view().question, view().asked);
  drop(2);
  run = moveOn(run, p.list().open, view().question, view().asked);
  assert.equal(view().id, ID(3));
  run = moveOn(run, p.list().open, view().question, view().asked);
  assert.equal(view().did, 'You skipped 1 and dropped 2.');
  p.desk.undoDrop(ID(2));
  assert.equal(view().did, 'You skipped 1 and dropped 1.');
  // Answered after all from the card in the run: one answer, and no drop.
  let one = dropIn(startRun(null, p.list().open), ID(2));
  one = sentFrom(one, [], ID(2), 'x', 'yes');
  assert.deepEqual([one.drops, one.sent], [[], 1]);
  assert.equal(dropIn(null, ID(1)), null);
});

test('no line of the page calls it an answer', async () => {
  const two = await page([1, 2].map(n => q(n, { what: 'Which? (a) oak (my pick), (b) pine' })));
  const both = openPicks(null, picksList(two.cards(), { answers: two.desk.state, now: two.now }));
  two.drop(1);
  await two.desk.send(answerFor(two.item(2)), { choice: 'a' });
  assert.equal(picksView(both, two.cards(), { answers: two.desk.state, now: two.now }).count, '2 decisions, 1 answered, 1 dropped');
  const p = await page([q(1, { what: 'Which? (a) oak (my pick), (b) pine' }), q(2)]);
  const rows = openPicks(null, picksList(p.cards(), { answers: p.desk.state, now: p.now }));
  p.drop(1);
  const row = () => picksView(rows, p.cards(), { answers: p.desk.state, now: p.now }).rows[0];
  assert.deepEqual([row().act, row().say], [null, [`${DROPPING}.`]]);
  const count = () => picksView(rows, p.cards(), { answers: p.desk.state, now: p.now }).count;
  assert.equal(count(), '1 decision, 1 dropped');
  await p.pass(UNDO_MS);
  assert.deepEqual(row().say, ['Dropped 3:10 PM, waiting for Jarvis.']);
  assert.equal(askMarks(p.items, p.desk.state, p.now).get(ID(1)), DROPPED);
  assert.equal(askHere(p.desk.state, ID(1), p.item(1), p.now).mode, 'answered');
  const m = about => ({ from: 'jeff', kind: 'chat', meta: { about: { item: ID(1), shown: 'a'.repeat(64), ...about } } });
  assert.deepEqual(answerMark(m({ choice: DROP })), { tap: 'Question dropped, no answer', again: false, asked: true });
  assert.equal(answerMark(m({ choice: 'yes' })).asked, false);
  // With a reply of his.
  const a = cleanAnswer({ ...p.server.answers[0], reply: { id: 'm_reply0001', seq: 9, at: NOW + 60e3, text: 'The offer ends Friday.' } });
  p.server.answers = [a];
  await p.desk.load();
  assert.match(p.view(1).line, /^Dropped 3:10 PM\. Jarvis replied 3:11 PM$/);
});

test('"Your answers" says how to get the question back, wherever it stands now', async () => {
  const p = await page([q(1)]);
  p.drop(1);
  await p.pass(UNDO_MS);
  const base = p.server.answers[0];
  const row = (over, todos = p.items) => outcomesView({ ...p.desk.state, outcomes: { days: 7, count: 1, list: [{ ...base, on: 'board', ...over }] } }, todos, [], p.now).rows[0];
  const waits = row({ status: 'waiting' });
  assert.deepEqual([waits.said, waits.tap, waits.when], [DROPPED_SAID, null, 'Dropped 3:10 PM']);
  const yes = { ...base, id: 'm_yes00001', choice: 'yes', status: 'off', on: 'board' }, drop = { ...base, status: 'off', on: 'board' };
  const line = outcomes => outcomesView({ ...p.desk.state, outcomes: { days: 7, ...outcomes } }, p.items, [], p.now).line;
  assert.equal(line({ count: 2, dropped: 1, list: [yes, drop] }), 'Your answers · 1 this week · 1 dropped');
  assert.equal(line({ count: 60, dropped: 4, list: [yes, drop] }), 'Your answers · 56 this week · 4 dropped');
  assert.equal(line({ count: 2, list: [yes, drop] }), 'Your answers · 1 this week · 1 dropped', 'a server that does not count them');
  assert.equal(line({ count: 1, dropped: 7, list: [drop] }), 'Questions you dropped · 1 this week');
  assert.equal(line({ count: 1, list: [yes] }), 'Your answers · 1 this week');
  assert.match(waits.note, /To answer it after all, use the button on the card\.$/);
  assert.equal(row({ status: 'off' }).note, 'The item is still open on the board. To get the question back, tell Jarvis in the Chat tab to ask it again.');
  assert.equal(row({ status: 'off', on: null }, []).note, 'The item is no longer on the board.');
  for (const status of ['off', 'waiting']) assert.doesNotMatch(row({ status }).note, /answer to this|no reply/i);
  assert.match(row({ status: 'new' }).note, /new words, or another took its place/);
  assert.match(row({ status: 'waiting', choice: 'yes' }).note, /still on its card/);
});

test('answered after all: the button of Answer again, and the new answer names the drop it replaces', async () => {
  const p = await page([q(1)]);
  p.drop(1);
  await p.pass(UNDO_MS);
  p.desk.again(ID(1));
  await p.pass(QUESTION_HOLD_MS);
  assert.match(p.view(1).replacing.line, /replaces the one of 3:10 PM \(Drop it\)/);
  await p.desk.send(answerFor(p.item(1)), { choice: 'yes' });
  assert.deepEqual([p.server.sent[1].about.replaces, p.view(1).dropped, p.view(1).tap], [p.server.answers.length === 1 ? 'm_sent0001' : null, false, 'Yes']);
});

test('one line more where it names a sign-in or an end, always on an urgent one, and none elsewhere', () => {
  const dropWarning = card => warn(card, NOW);
  const card = (what, over = {}) => ({ title: 'Shelf', what, why: null, later: { due: null }, ...over });
  for (const s of ['Sign in again?', 'The login is old. Log in at the mini?', 'It expires soon', 'The pass runs out', 'Renew it?', 'A new password?', 'Decide by Friday', 'Offer ends 11-30', 'before the end, by 3 March', 'The order closes Friday.', 'until tomorrow', 'By Jan 14', 'By 14 Jan.', 'The gate comes on 14 January', 'On Oct 30 it closes', '2027-01-14, the gate', 'The gate, 1/14/2027', 'On Friday', 'Paint on November the third', 'A security matter', 'The token', 'Oak by today?', 'Oak by Fri', 'Before Tues.', 'until Wed', 'On Sat, or later?', 'Paint in January', 'The gate, January 2027', 'Is the 14th good?', 'On the 2nd', 'The gate, 12/30', '1/14 at the gate', 'Gate 6/21.', 'A 11/8 visit']) assert.equal(dropWarning(card(s)), ENDS_ANYWAY, s);
  assert.equal(dropWarning(card('Oak?', { why: 'The key lapses.' })), ENDS_ANYWAY);
  assert.equal(dropWarning(card('Oak?', { later: { due: '2026-10-30' } })), ENDS_ANYWAY);
  for (const s of ['Oak or pine?', 'A bench by the pond?', 'Two signs, in blue?', 'Logs in the shed?', 'Read it before the walk?', 'You may paint it', 'March to the pond', 'A 1/2 inch board', 'A 1/2 board', '3/4 oak', 'A 5/16 screw', 'A 12/16 mix', 'A 11/32 in bit', '1/20" thick', 'Open 24/7', 'A 13/40 share', 'Sunny by the pond', 'A bench by monument wall', 'Before sunset?', 'Satin or matt?', 'Wedge it before the frame', 'In marching order', 'On holiday or not?', 'The janitor']) assert.equal(dropWarning(card(s)), null, s);
  assert.equal(dropWarning(null), null);
  for (const later of [{ priority: 'P0', due: null }, { priority: 'P2', due: '2026-10-21' }, { priority: 'P2', due: '2026-10-20' }]) assert.equal(dropWarning(card('Oak or pine?', { later })), URGENT_ANYWAY);
  assert.equal(dropWarning(card('Oak or pine?', { later: { priority: 'P1', due: null } })), null);
  assert.match(ENDS_ANYWAY, /may name a date, a sign-in or a security matter/);
});

test('the button asks first, waits a moment, and is on no approval card', () => {
  const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  const jsx = read('DropIt.jsx');
  assert.equal((jsx.match(/answers\.drop\(/g) ?? []).length, 1);
  assert.match(jsx, /const fresh = useHeld\(open, SETTLE_MS, \{ first: false \}\);/);
  assert.match(jsx, /disabled=\{fresh \|\| !view\.later\} onClick=\{\(\) => answers\.drop\(card\.answer\)\}>Drop it<\/button>/);
  assert.match(jsx, /onClick=\{\(\) => setOpen\(true\)\}>Drop it<\/button>/);
  assert.match(jsx, /const warning = dropWarning\(card, now\);/);
  for (const f of ['Chat.jsx', 'HomeCard.jsx', 'Finding.jsx', 'YourWord.jsx', 'Waiting.jsx', 'MachineAsk.jsx']) assert.doesNotMatch(read(f), /DropIt|answers\.drop/, f);
  assert.match(read('AskHere.jsx'), /drop: card => place\.free\(\) && answers\.drop\(card\)/);
  assert.match(read('QuestionRun.jsx'), /const went = answers\.drop\(card\);\s*if \(went\) setRun\(run => dropIn\(run, card\.item\)\);/);
  assert.match(read('AnswerBox.jsx'), /\{view\.undo && [^\n]*onClick=\{\(\) => answers\.undoDrop\(item\)\}>Undo<\/button>/);
  assert.match(read('AnswerBox.jsx'), /\{!view\.dropped && \(view\.tap \|\| view\.words\) && \(/);
});
