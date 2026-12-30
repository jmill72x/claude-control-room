// An answer on a Needs you card (src/lib/orbit/answers.js; board 06cc2ce3): what a card can
// take, what goes out, and every state the card shows. The clock, the hash and the requests
// are fakes or the real sha256; every item, id, name and word is invented. The server's side
// of the same rules is server/test/answers.test.mjs.
import { test } from 'node:test';
import { REF_TEXT_MAX } from '../src/lib/orbit/ask-about.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  QUESTION_CHANGED, QUESTION_HOLD_MS, SENT_BEFORE_CHANGE, ANSWERS_POLL_MS, ANSWER_MAX, NO_ANSWERS, KEPT_GONE, unsentItems, KEPT_AWAY, STEPS_BEFORE_CHANGE,
  questionText, askChoices, answerFor, questionsOf, cleanAnswer, cleanHidden, hiddenWords, lostTap, answerBody, tapWord, answeredLine, answerMark, answerView, keptDrafts, createAnswerDesk
} from '../src/lib/orbit/answers.js';
import { sha256Hex, STALE_SEND_MS } from '../src/lib/orbit/chat.js';
import { clock } from '../src/lib/orbit/page.js';
import { waitingCards } from '../src/lib/orbit/waiting.js';
import { splitAway } from '../src/lib/orbit/put-off.js';

const NOW = new Date(2026, 11, 21, 22, 42).getTime();
const MIN = 60e3;
const A = '0a1b2c3d-1111-4222-8333-444455556666';
const B = '0a1b2c3d-1111-4222-8333-777788889999';
const decide = (over = {}) => ({ id: A, lane: 'idea', text: 'Pick the plan for the spare shelf. It has waited a week.', title: 'Pick the shelf plan', tag: 'Home', ask: { kind: 'decide', what: 'Which one: (a) oak, (b) pine or (c) leave it?', why: 'The order closes Friday.' }, ...over });
const task = (over = {}) => ({ id: B, lane: 'doing', text: 'Read the meter and say the number.', ask: { kind: 'do', what: 'Read the meter by the door.' }, ...over });
// A decision whose ask lists no choices: the one kind of card with Yes and No.
const plain = (over = {}) => decide({ ask: { kind: 'decide', what: 'Order the oak shelf?', why: 'The order closes Friday.' }, ...over });
const refusal = (status, body = {}) => Object.assign(new Error(body.error ?? `HTTP ${status}`), { status, body });
const tick = () => new Promise(ok => setImmediate(ok));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };

// A desk over a pretend server: `server.answers` is what GET /api/answers lists, `server.next`
// what the next send comes back with (an error to throw, or nothing for a 200). The clock
// and the timers are this file's: `pass(ms)` moves the clock and runs what came due.
// `putOff` is what it says is put off; with `old` it is a server from before Done and Not now.
const TODAY = '2026-12-21';
const away = (...items) => ({ today: TODAY, hour: 7, days: 30, items });
const awayEntry = (t, until, over = {}) => ({ item: t.id, shown: createHash('sha256').update(questionText(t)).digest('hex'), until, back: new Date(`${until}T07:00:00`).getTime(), due: '', priority: t.priority ?? '', ...over });
function make({ answers = [], online = true, items = [decide(), task()], hidden = {}, steps = [], putOff = away(), old = false } = {}) {
  const server = { steps, putOff, puts: [], answers, online, hidden, next: null, sent: [], lists: 0, listFail: null, hold: null, ids: 0 };
  const t = { now: NOW };
  const states = [];
  const timers = [];
  let ids = 0, changed = 0;
  const desk = createAnswerDesk({
    api: {
      list: async () => { server.lists += 1; if (server.listFail) throw server.listFail; return { answers: server.answers, online: server.online, hidden: server.hidden, ...(old ? {} : { steps: server.steps, putOff: server.putOff }) }; },
      putOff: async body => {
        server.puts.push(body);
        if (server.hold) await server.hold;
        if (server.next) { const err = server.next; server.next = null; throw err; }
        server.putOff = away(...server.putOff.items.filter(e => e.item !== body.item), ...(body.until === null ? [] : [{ item: body.item, shown: body.shown, until: body.until, back: new Date(`${body.until}T07:00:00`).getTime(), due: '', priority: 'P1' }]));
        return { ok: true, putOff: server.putOff };
      },
      send: async body => {
        server.sent.push(body);
        if (server.hold) await server.hold;
        if (server.next) { const err = server.next; server.next = null; throw err; }
        const id = `m_sent${String(server.ids += 1).padStart(4, '0')}`;
        if (body.about.choice === 'steps') { server.steps = [...server.steps, { id, item: body.about.item, shown: body.about.shown, at: t.now, choice: 'steps', text: null, state: 'queued' }]; return { id, seq: server.ids }; }
        server.answers = [...server.answers.filter(a => a.item !== body.about.item), { id, item: body.about.item, shown: body.about.shown, at: t.now, choice: body.about.choice ?? null, text: body.text.trim() ? body.text : null, state: 'queued', device: 'A phone', again: body.about.replaces !== undefined }];
        return { id, seq: server.ids };
      }
    },
    clock: () => t.now, newId: () => `c_${(ids += 1)}`, onState: s => states.push(s), onChanged: () => { changed += 1; },
    setTimer: (fn, ms) => { timers.push({ fn, at: t.now + ms }); }
  });
  desk.setQuestions(questionsOf(items));
  const pass = ms => { t.now += ms; for (const x of timers.splice(0)) { if (x.at <= t.now) x.fn(); else timers.push(x); } };
  // He taps "Show the new words" and waits out the second after it.
  const reread = (item = A) => { desk.hold(item); pass(QUESTION_HOLD_MS); };
  return { desk, server, t, states, timers, pass, reread, changedCount: () => changed, card: item => answerFor(item), view: item => answerView(desk.state, answerFor(item), t.now) };
}

// ---- what a card can take ----

test('a decision gets its choices, or Yes and No when it lists none; a task gets Done and Send me the steps; an id the server won\'t name gets nothing', () => {
  // Yes to "(a) oak, (b) pine or (c) leave it?" would say none of the three: no Yes, no No.
  assert.deepEqual(answerFor(decide()), { item: A, question: questionText(decide()), yesNo: false, choices: [{ letter: 'a', label: 'oak' }, { letter: 'b', label: 'pine' }, { letter: 'c', label: 'leave it?' }], task: false });
  assert.deepEqual(answerFor(plain()), { item: A, question: questionText(plain()), yesNo: true, choices: [], task: false });
  assert.deepEqual(answerFor(task()), { item: B, question: questionText(task()), yesNo: false, choices: [], task: true });
  assert.deepEqual(answerFor(task({ ask: { kind: 'do', what: '(a) this (b) that' } })).choices, [], 'a task has no lettered choices, as on the server');
  assert.deepEqual(answerFor(decide({ ask: { kind: 'decide', what: 'Go ahead?' } })).choices, []);
  for (const what of ['Only (a) here?', 'See (b), then (a)']) assert.equal(answerFor(decide({ ask: { kind: 'decide', what } })).yesNo, true, 'no list of choices');
  for (const what of ['(a) x (b) y', 'Yes or no: (a) go, (b) wait']) assert.equal(answerFor(decide({ ask: { kind: 'decide', what } })).yesNo, false);
  for (const id of ['7', 7, 'plain-words-here', '', null, undefined]) assert.equal(answerFor(decide({ id })), null);
  assert.equal(answerFor(decide({ ask: null })), null);
  assert.equal(answerFor(null), null);
  assert.deepEqual(questionsOf([decide(), decide({ id: 'x' }), task({ lane: 'done' }), { id: B }, null]), { [A]: questionText(decide()) }, 'not a finished item, an odd id or one with no ask');
  assert.deepEqual(Object.keys(questionsOf([decide(), task()])).sort(), [A, B].sort());
  assert.deepEqual(questionsOf(null), {});
});

test('each board card in Needs you carries what it can take, Due soon and Decide or do alike', () => {
  const cards = waitingCards({ items: [decide(), task({ due: '2026-12-22' }), decide({ id: 'odd id', title: 'Odd' })], today: '2026-12-21', roster: { agents: [], tagOwners: {} }, toPushEnv: undefined });
  assert.deepEqual(cards.due.map(c => [c.itemId, c.answer?.item, c.answer?.yesNo]), [[B, B, false]]);
  assert.deepEqual(cards.decide.map(c => [c.itemId, c.answer?.item ?? null, c.answer?.choices.length ?? null]), [[A, A, 3], ['odd id', null, null]]);
});

test('choices: in order from (a), and the label is cut for the button, never sent', () => {
  assert.deepEqual(askChoices('(a) keep it, or (b) drop it'), [{ letter: 'a', label: 'keep it' }, { letter: 'b', label: 'drop it' }]);
  assert.deepEqual(askChoices('See (b), then (a)'), []);
  assert.deepEqual(askChoices(undefined), []);
  const body = answerBody({ item: A, shown: 'f'.repeat(64), clientId: 'c_1', at: NOW, text: '', choice: 'b' });
  assert.deepEqual(body, { clientId: 'c_1', text: '', replyTo: null, attachmentIds: [], composedAt: NOW, confirmed: false, about: { item: A, shown: 'f'.repeat(64), choice: 'b' } });
  assert.deepEqual(answerBody({ item: A, shown: 'f'.repeat(64), clientId: 'c_1', at: NOW, text: 'Pine.' }, { confirmed: true }).about, { item: A, shown: 'f'.repeat(64) });
  assert.equal(answerBody({ item: A, shown: 'f'.repeat(64), clientId: 'c_1', at: NOW, text: 'Pine.' }, { confirmed: true }).confirmed, true);
  // An Answer again says which answer it replaces, by that answer's message id and no more.
  assert.deepEqual(answerBody({ item: A, shown: 'f'.repeat(64), clientId: 'c_1', at: NOW, text: '', choice: 'no', replaces: 'm_abcdef12' }).about, { item: A, shown: 'f'.repeat(64), choice: 'no', replaces: 'm_abcdef12' });
  assert.deepEqual([lostTap('yes'), lostTap('no'), lostTap('b'), lostTap(null), lostTap('oak')], ['Your Yes was not sent.', 'Your No was not sent.', 'Your (b) was not sent.', null, null]);
  assert.deepEqual([tapWord('yes'), tapWord('no'), tapWord('c'), tapWord(null), tapWord('oak'), tapWord('g')], ['Yes', 'No', '(c)', null, null, null]);
});

// ---- the states of a card ----

test('before the first read, and on a device that can\'t read answers, a card has no box', async () => {
  const { desk, server, view } = make();
  assert.equal(answerView(NO_ANSWERS, answerFor(decide()), NOW), null);
  assert.equal(view(decide()), null);
  for (const status of [401, 403, 404]) {
    server.listFail = refusal(status);
    await desk.load();
    assert.equal(desk.state.can, false, String(status));
    assert.equal(view(decide()), null);
  }
  // Any other failure keeps what is shown and says so; the next good read brings the box.
  server.listFail = refusal(502);
  await desk.load();
  assert.deepEqual([desk.state.can, desk.state.failed], [false, true]);
  server.listFail = null;
  await desk.load();
  assert.deepEqual([desk.state.can, desk.state.failed], [true, false]);
  assert.deepEqual(view(decide()), { mode: 'ask', draft: '', busy: false, hold: false, hidden: 0, yesNo: false, choices: answerFor(decide()).choices, canSend: false, done: false, steps: false, asked: null, reply: null, later: true, typed: false, drop: false, reworded: null, unsent: false, replacing: null, note: null });
  // A read that fails once the box is there leaves the box, and what was read, alone.
  server.listFail = refusal(502);
  await desk.load();
  assert.deepEqual([desk.state.can, desk.state.failed, view(decide()).mode], [true, true, 'ask']);
  server.listFail = null;
  assert.equal(answerView(desk.state, null, NOW), null, 'a card with nothing to take');
});

test('type and Send: his words, the item and the hash of the question shown; then "Answered 10:42 PM, waiting for Jarvis"', async () => {
  const { desk, server, view, card } = make();
  await desk.load();
  desk.setDraft(B, 'It reads 4812.', 'Read the meter');
  assert.deepEqual([view(task()).draft, view(task()).canSend], ['It reads 4812.', true]);
  await desk.send(card(task()));
  assert.deepEqual(server.sent, [{ clientId: 'c_1', text: 'It reads 4812.', replyTo: null, attachmentIds: [], composedAt: NOW, confirmed: false, about: { item: B, shown: await sha256Hex(questionText(task())) } }]);
  const v = view(task());
  assert.deepEqual([v.mode, v.line, v.tap, v.words, v.kept, v.queued], ['answered', `Answered ${clock(NOW)}, waiting for Jarvis`, null, 'It reads 4812.', null, false]);
  assert.match(v.line, /^Answered 10:42 PM, waiting for Jarvis$/);
  assert.deepEqual([desk.state.drafts, desk.state.titles, desk.state.busy, desk.state.notes], [{}, {}, {}, {}]);
  await settle();
  assert.equal(server.lists, 2, 'read again after the send');
  assert.equal(view(task()).mode, 'answered');
  assert.equal(view(decide()).mode, 'ask', 'the other card is its own');
});

test('Send with nothing typed does nothing; a button sends at once, with anything typed', async () => {
  const { desk, server, view, card } = make();
  await desk.load();
  await desk.send(card(decide()));
  desk.setDraft(A, '   ');
  await desk.send(card(decide()));
  assert.equal(server.sent.length, 0);
  assert.equal(view(decide()).canSend, false);
  desk.setDraft(A, 'Stain it dark.');
  await desk.send(card(decide()), { choice: 'b' });
  assert.deepEqual([server.sent[0].text, server.sent[0].about.choice], ['Stain it dark.', 'b']);
  const sent = JSON.stringify(server.sent[0]);
  for (const boardWord of ['pine', 'oak', 'shelf', 'Friday']) assert.equal(sent.includes(boardWord), false, `the board's "${boardWord}" is never sent`);
  const v = view(decide());
  assert.deepEqual([v.mode, v.tap, v.words], ['answered', '(b)', 'Stain it dark.']);
  // Yes with no words.
  const two = make({ items: [plain(), task()] });
  await two.desk.load();
  await two.desk.send(two.card(plain()), { choice: 'yes' });
  assert.deepEqual([two.server.sent[0].text, two.server.sent[0].about.choice], ['', 'yes']);
  assert.deepEqual([two.view(plain()).tap, two.view(plain()).words], ['Yes', null]);
});

test('only a button the card draws sends: no Yes or No where choices are listed, no letter where none are, no tap on a task', async () => {
  const { desk, server, card, view } = make();
  await desk.load();
  desk.setDraft(A, 'With words.');
  for (const choice of ['yes', 'no', 'd', 'f', 'oak', 'approve']) await desk.send(card(decide()), { choice });
  for (const choice of ['yes', 'a']) await desk.send(card(task()), { choice });
  const two = make({ items: [plain()] });
  await two.desk.load();
  for (const choice of ['a', 'b', 'maybe']) await two.desk.send(two.card(plain()), { choice });
  assert.deepEqual([server.sent, two.server.sent], [[], []]);
  assert.deepEqual([view(decide()).mode, view(decide()).draft, view(decide()).note], ['ask', 'With words.', null], 'and nothing typed is lost');
  await desk.send(card(decide()), { choice: 'c' });
  await two.desk.send(two.card(plain()), { choice: 'no' });
  assert.deepEqual([server.sent[0].about.choice, two.server.sent[0].about.choice], ['c', 'no']);
});

test('the question changed: the fixed words, his typed words kept, the board read again, and the next send carries the new hash', async () => {
  const { desk, server, view, card, changedCount, reread, t } = make();
  await desk.load();
  desk.setDraft(A, 'Oak, and stain it.', 'Pick the shelf plan');
  server.next = refusal(409, { error: QUESTION_CHANGED, changed: true });
  await desk.send(card(decide()));
  const v = view(decide());
  assert.deepEqual([v.mode, v.draft, v.busy, v.canSend], ['ask', 'Oak, and stain it.', false, true]);
  assert.deepEqual(v.note, { text: 'This question changed. Read it again.', action: null });
  assert.equal(changedCount(), 1);
  // The board comes back with the new wording; the box still holds his words, the note
  // stays, and the buttons wait a moment.
  const next = decide({ ask: { kind: 'decide', what: 'Oak or pine?', why: 'New price.' } });
  desk.setQuestions(questionsOf([next, task()]));
  const held = answerView(desk.state, answerFor(next), t.now);
  assert.deepEqual([held.draft, held.hold, held.canSend, held.note.text], ['Oak, and stain it.', true, false, QUESTION_CHANGED]);
  reread();
  await desk.send(answerFor(next));
  assert.deepEqual([server.sent[1].about.shown, server.sent[1].text], [await sha256Hex(questionText(next)), 'Oak, and stain it.']);
  assert.notEqual(server.sent[1].clientId, server.sent[0].clientId);
  assert.notEqual(server.sent[1].about.shown, server.sent[0].about.shown);
  assert.equal(answerView(desk.state, answerFor(next), t.now).mode, 'answered');
  // A tap refused the same way is named: it did not go, and the next one is his to make.
  const two = make({ items: [plain()] });
  await two.desk.load();
  two.server.next = refusal(409, { error: QUESTION_CHANGED, changed: true });
  await two.desk.send(two.card(plain()), { choice: 'yes' });
  assert.deepEqual(two.view(plain()).note, { text: 'This question changed. Read it again. Your Yes was not sent.', action: null });
  assert.equal(two.changedCount(), 1);
  await two.desk.send(two.card(plain()), { confirmed: true });
  assert.equal(two.server.sent.length, 1, 'nothing is held to send again');
  assert.equal(two.view(plain()).note.text, 'This question changed. Read it again. Your Yes was not sent.');
  // The board comes back with the new words while he has typed some: the Yes stays named.
  two.desk.setDraft(A, 'In oak.');
  two.desk.setQuestions(questionsOf([reworded]));
  assert.equal(answerView(two.desk.state, answerFor(reworded), two.t.now).note.text, 'This question changed. Read it again. Your Yes was not sent.');
});

// ---- a send belongs to the question it was made for (Ultron's 12-22 read) ----

const reworded = plain({ ask: { kind: 'decide', what: 'Order the oak shelf and burn the old one?', why: 'The order closes Friday.' } });

test('retry of a held tap after the question changed: the tap is dropped and named, and nothing is sent', async () => {
  const { desk, server, view, reread, t } = make({ items: [plain()] });
  await desk.load();
  server.next = refusal(409, { stale: true, composedAt: NOW });
  await desk.send(answerFor(plain()), { choice: 'yes' });
  assert.equal(view(plain()).note.action, 'Send now', 'a Yes, held for his tap');
  // The lead rewrites the ask while that Yes is held.
  desk.setQuestions(questionsOf([reworded]));
  const v = answerView(desk.state, answerFor(reworded), t.now);
  assert.deepEqual(v.note, { text: 'This question changed. Read it again. Your Yes was not sent.', action: null });
  assert.deepEqual([v.hold, v.canSend, v.draft], [true, false, '']);
  // Send now is no longer drawn; a tap that reaches it anyway, now or later, sends nothing.
  await desk.send(answerFor(reworded), { confirmed: true });
  reread();
  await desk.send(answerFor(reworded), { confirmed: true });
  assert.equal(server.sent.length, 1);
  assert.equal(answerView(desk.state, answerFor(reworded), t.now).note.text, 'This question changed. Read it again. Your Yes was not sent.');
  // A new Yes is a new message, for the words shown now.
  await desk.send(answerFor(reworded), { choice: 'yes' });
  assert.deepEqual([server.sent[1].about.shown, server.sent[1].about.choice, server.sent[1].confirmed], [await sha256Hex(questionText(reworded)), 'yes', false]);
  assert.notEqual(server.sent[1].clientId, server.sent[0].clientId);
  assert.notEqual(server.sent[1].about.shown, server.sent[0].about.shown);

  // The card shows the new words before the desk was told (his finger was on Send now).
  const two = make({ items: [plain()] });
  await two.desk.load();
  two.server.next = new TypeError('Load failed');
  await two.desk.send(answerFor(plain()), { choice: 'no' });
  assert.equal(two.view(plain()).note.action, 'Try again');
  await two.desk.send(answerFor(reworded), { confirmed: true });
  const v2 = answerView(two.desk.state, answerFor(reworded), two.t.now);
  assert.deepEqual([two.server.sent.length, v2.note.text, v2.hold], [1, 'This question changed. Read it again. Your No was not sent.', true]);

  // The item's ask was cleared and it came back asking something else (two saves, his card still
  // open): a change like any other. The held tap is dropped, and nothing goes unread.
  const three = make({ items: [plain()] });
  await three.desk.load();
  three.server.next = refusal(409, { stale: true, composedAt: NOW });
  await three.desk.send(answerFor(plain()), { choice: 'yes' });
  three.desk.setQuestions({});
  three.desk.setQuestions(questionsOf([reworded]));
  const back = answerView(three.desk.state, answerFor(reworded), NOW);
  assert.deepEqual([back.reworded, back.hold], ['This question changed. Read it again. Your Yes was not sent.', true]);
  three.pass(MIN);
  for (const how of [{ confirmed: true }, { choice: 'yes' }]) await three.desk.send(answerFor(reworded), how);
  assert.equal(three.server.sent.length, 1);
  three.reread();
  assert.deepEqual(answerView(three.desk.state, answerFor(reworded), NOW).note, { text: 'This question changed. Read it again. Your Yes was not sent.', action: null });
  await three.desk.send(answerFor(reworded), { confirmed: true });
  assert.equal(three.server.sent.length, 1);
  // The same button tapped anew there is a new message for the new words, never the held one.
  const five = make({ items: [plain()] });
  await five.desk.load();
  five.server.next = refusal(409, { stale: true, composedAt: NOW });
  await five.desk.send(answerFor(plain()), { choice: 'yes' });
  five.desk.setQuestions({});
  five.desk.setQuestions(questionsOf([reworded]));
  five.reread();
  await five.desk.send(answerFor(reworded), { choice: 'yes' });
  assert.deepEqual(five.server.sent.map(b => [b.clientId, b.about.shown, b.about.choice]), [['c_1', await sha256Hex(questionText(plain())), 'yes'], ['c_2', await sha256Hex(questionText(reworded)), 'yes']]);
  // Cleared and asked anew in the same words: nothing to read again. And with no tap or words of his.
  const six = make({ items: [plain()] });
  await six.desk.load();
  six.desk.setQuestions({});
  six.desk.setQuestions(questionsOf([plain()]));
  assert.deepEqual([six.view(plain()).hold, six.view(plain()).reworded], [false, null]);
  six.desk.setQuestions({});
  six.desk.setQuestions(questionsOf([task()]));
  six.desk.setQuestions(questionsOf([reworded, task()]));
  assert.equal(answerView(six.desk.state, answerFor(reworded), NOW).reworded, QUESTION_CHANGED);
  assert.equal(six.view(task()).reworded, null, 'a card seen for the first time is no change');
});

test('retry of typed words after the question changed: the words stay in the box, nothing is sent until he sends them himself', async () => {
  const next = task({ ask: { kind: 'do', what: 'Read the meter by the gate, not the door.' } });
  const { desk, server, view, reread, t } = make();
  await desk.load();
  desk.setDraft(B, 'It reads 4812.', 'Read the meter');
  server.next = new TypeError('Load failed');
  await desk.send(answerFor(task()));
  assert.equal(view(task()).note.action, 'Try again');
  desk.setQuestions(questionsOf([decide(), next]));
  let v = answerView(desk.state, answerFor(next), t.now);
  assert.deepEqual([v.draft, v.hold, v.canSend], ['It reads 4812.', true, false]);
  assert.deepEqual(v.note, { text: 'This question changed. Read it again.', action: null }, 'no tap to name');
  await desk.send(answerFor(next), { confirmed: true });
  await desk.send(answerFor(next));
  assert.equal(server.sent.length, 1, 'held: not Try again, not Send');
  reread(B);
  await desk.send(answerFor(next), { confirmed: true });
  assert.equal(server.sent.length, 1, 'Try again has nothing left to send');
  v = answerView(desk.state, answerFor(next), t.now);
  assert.deepEqual([v.draft, v.hold, v.canSend], ['It reads 4812.', false, true]);
  await desk.send(answerFor(next));
  assert.deepEqual([server.sent[1].text, server.sent[1].about, server.sent[1].confirmed], ['It reads 4812.', { item: B, shown: await sha256Hex(questionText(next)) }, false]);
  assert.notEqual(server.sent[1].clientId, server.sent[0].clientId);
  assert.equal(view(decide()).hold, false, 'the other card was never held');

  // A tap sent with words: the tap is dropped and named, the words stay, and Send sends the words alone.
  const two = make({ items: [plain()] });
  await two.desk.load();
  two.desk.setDraft(A, 'But in pine.');
  two.server.next = refusal(409, { stale: true, composedAt: NOW });
  await two.desk.send(answerFor(plain()), { choice: 'yes' });
  two.desk.setQuestions(questionsOf([reworded]));
  const v2 = answerView(two.desk.state, answerFor(reworded), two.t.now);
  assert.deepEqual([v2.draft, v2.note.text], ['But in pine.', 'This question changed. Read it again. Your Yes was not sent.']);
  two.reread();
  await two.desk.send(answerFor(reworded), { confirmed: true });
  assert.equal(two.server.sent.length, 1);
  await two.desk.send(answerFor(reworded));
  assert.deepEqual([two.server.sent[1].text, two.server.sent[1].about.choice], ['But in pine.', undefined], 'his words, and no Yes');
});

test('a question that changes on an open card sends nothing until he has been shown the new words, and for a second after', async () => {
  assert.equal(QUESTION_HOLD_MS, 1000);
  const { desk, server, view, pass, t, timers } = make({ items: [plain(), task()] });
  await desk.load();
  desk.setQuestions(questionsOf([plain(), task()]));
  assert.deepEqual([view(plain()).hold, timers.length], [false, 0], 'the same questions again hold nothing');
  desk.setQuestions(questionsOf([reworded, task()]));
  const v = answerView(desk.state, answerFor(reworded), t.now);
  assert.deepEqual([v.hold, v.canSend, v.note, view(task()).hold], [true, false, null, false], 'nothing of his was lost');
  assert.deepEqual([v.reworded, v.unsent, view(task()).reworded], ['This question changed. Read it again.', false, null], 'and still the card says so');
  desk.setDraft(A, 'Words typed while held.');
  assert.equal(answerView(desk.state, answerFor(reworded), t.now).canSend, false);
  for (const opts of [{ choice: 'yes' }, { choice: 'no' }, {}]) await desk.send(answerFor(reworded), opts);
  // Scrolled down at the buttons he may not know: time alone never brings them back.
  pass(60 * MIN);
  for (const opts of [{ choice: 'yes' }, {}]) await desk.send(answerFor(reworded), opts);
  const later = answerView(desk.state, answerFor(reworded), t.now);
  assert.deepEqual([server.sent.length, later.hold, later.canSend, later.reworded, later.draft], [0, true, false, 'This question changed. Read it again.', 'Words typed while held.']);
  desk.hold(A);
  assert.equal(answerView(desk.state, answerFor(reworded), t.now).reworded, null);
  pass(QUESTION_HOLD_MS - 1);
  await desk.send(answerFor(reworded), { choice: 'yes' });
  assert.deepEqual([server.sent.length, answerView(desk.state, answerFor(reworded), t.now).hold], [0, true]);
  pass(1);
  assert.deepEqual([answerView(desk.state, answerFor(reworded), t.now).hold, answerView(desk.state, answerFor(reworded), t.now).canSend], [false, true]);
  await desk.send(answerFor(reworded), { choice: 'yes' });
  assert.deepEqual([server.sent.length, server.sent[0].about.shown, server.sent[0].text], [1, await sha256Hex(questionText(reworded)), 'Words typed while held.']);

  // A second change after he was shown the first asks for him again, and a second showing
  // starts the wait again: the first one's timer lifts nothing early.
  const two = make({ items: [plain()] });
  await two.desk.load();
  two.desk.setQuestions(questionsOf([reworded]));
  two.desk.hold(A);
  two.pass(600);
  two.desk.setQuestions(questionsOf([plain()]));
  assert.notEqual(two.view(plain()).reworded, null);
  two.desk.hold(A);
  two.pass(600);
  assert.equal(two.view(plain()).hold, true);
  await two.desk.send(answerFor(plain()), { choice: 'yes' });
  assert.equal(two.server.sent.length, 0);
  two.pass(400);
  assert.equal(two.view(plain()).hold, false);

  // The tap lands on a card that already shows the new words (the desk hears of it from the tap).
  const three = make({ items: [plain()] });
  await three.desk.load();
  await three.desk.send(answerFor(reworded), { choice: 'yes' });
  assert.deepEqual([three.server.sent.length, answerView(three.desk.state, answerFor(reworded), NOW).hold], [0, true]);
  three.reread();
  await three.desk.send(answerFor(reworded), { choice: 'yes' });
  assert.equal(three.server.sent.length, 1);
  // A card seen for the first time is held by nothing.
  const four = make({ items: [] });
  await four.desk.load();
  await four.desk.send(answerFor(plain()), { choice: 'no' });
  assert.equal(four.server.sent.length, 1);
  // Words typed and not yet sent when it changes: they stay, and he is told to read again.
  const five = make({ items: [plain()] });
  await five.desk.load();
  five.desk.setDraft(A, 'Yes, in oak.');
  five.desk.setQuestions(questionsOf([reworded]));
  const v5 = answerView(five.desk.state, answerFor(reworded), five.t.now);
  assert.deepEqual([v5.draft, v5.note, v5.hold, v5.unsent], ['Yes, in oak.', { text: QUESTION_CHANGED, action: null }, true, false]);
  assert.equal(five.server.sent.length, 0);
  five.reread();
  assert.deepEqual([five.desk.state.drafts[A], answerView(five.desk.state, answerFor(reworded), five.t.now).canSend], ['Yes, in oak.', true], 'his words are still there');
});

test('a clock set back during a hold does not leave the buttons off, and one set forward does not free them early', async () => {
  for (const jump of [-60 * MIN, 60 * MIN]) {
    const { desk, server, view, timers, t } = make({ items: [plain()] });
    await desk.load();
    desk.hold(A);
    t.now += jump;
    await desk.send(answerFor(plain()), { choice: 'yes' });
    assert.deepEqual([server.sent.length, view(plain()).hold], [0, true], 'the second is not over');
    for (const x of timers.splice(0)) x.fn();
    assert.equal(view(plain()).hold, false);
    await desk.send(answerFor(plain()), { choice: 'yes' });
    assert.equal(server.sent.length, 1);
  }
});

test('a send that did not go is marked, for the closed card and the list; words typed and never sent are not', async () => {
  const after = async (err, { draft = null, how = { choice: 'yes' } } = {}) => {
    const e = make({ items: [plain(), task()] });
    await e.desk.load();
    if (draft) e.desk.setDraft(A, draft);
    e.server.next = err;
    await e.desk.send(answerFor(plain()), how);
    return e;
  };
  for (const err of [new TypeError('Load failed'), refusal(500, {}), refusal(401, {}), refusal(400, {}), refusal(409, { stale: true, composedAt: NOW }), refusal(409, { changed: true })]) {
    const e = await after(err);
    assert.deepEqual([e.view(plain()).unsent, unsentItems(e.desk.state)], [true, [A]], String(err.status));
  }
  // It goes at last, or he discards it: no longer.
  const e = await after(new TypeError('Load failed'), { draft: 'In oak.', how: {} });
  await e.desk.send(answerFor(plain()), { confirmed: true });
  assert.deepEqual([e.server.sent.length, unsentItems(e.desk.state)], [2, []]);
  const f = await after(new TypeError('Load failed'));
  f.desk.discard(A);
  assert.deepEqual([f.view(plain()).unsent, unsentItems(f.desk.state)], [false, []]);
  // The question changes on a send held for a retry, and on one already refused: still not sent.
  for (const err of [new TypeError('Load failed'), refusal(400, {})]) {
    const g = await after(err, { draft: 'In oak.' });
    g.desk.setQuestions(questionsOf([reworded, task()]));
    assert.equal(answerView(g.desk.state, answerFor(reworded), NOW).unsent, true);
  }
  const typed = make({ items: [plain()] });
  await typed.desk.load();
  typed.desk.setDraft(A, 'In oak.');
  typed.desk.setQuestions(questionsOf([reworded]));
  assert.deepEqual([answerView(typed.desk.state, answerFor(reworded), NOW).note.text, unsentItems(typed.desk.state)], [QUESTION_CHANGED, []]);
  assert.deepEqual(unsentItems(undefined), []);
});

test('a send that did not go, and the question turns out to be answered: no longer "Not sent", what was lost still named', async () => {
  const shown = await sha256Hex(questionText(plain()));
  const theirs = (over = {}) => ({ id: 'm_other001', item: A, shown, at: NOW + 2000, choice: 'no', text: null, state: 'delivered', device: 'A tablet', again: false, ...over });
  const run = async ({ err = new TypeError('Load failed'), draft = null, how = { choice: 'yes' }, answer = theirs(), later = null }) => {
    const e = make({ items: [plain(), task()] });
    await e.desk.load();
    if (draft) e.desk.setDraft(A, draft, 'Order the shelf');
    e.server.next = err;
    await e.desk.send(answerFor(plain()), how);
    await settle();
    assert.deepEqual(unsentItems(e.desk.state), [A]);
    if (later) e.desk.setDraft(A, later);
    e.server.answers = [answer];
    await e.desk.load();
    return e;
  };
  // Every way it did not go, with or without something to try again.
  for (const err of [new TypeError('Load failed'), refusal(500, {}), refusal(401, {}), refusal(400, {}), refusal(409, { stale: true, composedAt: NOW }), refusal(409, { changed: true })]) {
    const e = await run({ err });
    const v = e.view(plain());
    assert.deepEqual([unsentItems(e.desk.state), v.mode, v.tap, v.lost, v.kept], [[], 'answered', 'No', 'Your Yes was not sent.', null], String(err.status));
  }
  // His words stay on the card; with no button there is none to name.
  let e = await run({ draft: 'In oak.', how: {} });
  let v = e.view(plain());
  assert.deepEqual([v.lost, v.kept, e.desk.state.notes], [null, { text: 'In oak.', note: 'This was answered before these words were sent:' }, {}]);
  v = (await run({ draft: 'In oak.' })).view(plain());
  assert.deepEqual([v.lost, v.kept.text], ['Your Yes was not sent.', 'In oak.']);
  // Another wording later does not bring it back.
  e = await run({});
  e.desk.setQuestions(questionsOf([reworded, task()]));
  await settle();
  assert.deepEqual(unsentItems(e.desk.state), []);
  // That very send, which landed while the server's word on it was lost: nothing was lost.
  e = await run({ draft: 'In oak. ', answer: theirs({ choice: 'yes', text: 'In oak.' }) });
  assert.deepEqual([e.view(plain()).lost, e.view(plain()).kept, e.desk.state.notes, e.desk.state.titles], [null, null, {}, {}]);
  e.desk.setQuestions(questionsOf([reworded, task()]));
  await settle();
  assert.equal(answerView(e.desk.state, answerFor(reworded), NOW).reworded, QUESTION_CHANGED, 'and no Yes is called lost later');
  e = await run({ draft: 'In oak.', later: 'In oak, please.', answer: theirs({ choice: 'yes', text: 'In oak.' }) });
  assert.equal(e.view(plain()).kept.text, 'In oak, please.', 'typed since');
  for (const answer of [theirs({ choice: 'yes', text: 'In pine.' }), theirs({ choice: null, text: 'In oak.' })]) assert.equal((await run({ draft: 'In oak.', answer })).view(plain()).lost, 'Your Yes was not sent.');
  // What the retry held is gone with it: Answer again starts a new message.
  e = await run({});
  e.desk.again(A);
  e.pass(QUESTION_HOLD_MS);
  await e.desk.send(answerFor(plain()), { choice: 'yes' });
  assert.deepEqual(e.server.sent.map(b => b.clientId), ['c_1', 'c_2']);
  // An answer to an older wording answers nothing: still not sent.
  e = await run({ answer: theirs({ shown: 'e'.repeat(64) }) });
  assert.deepEqual([unsentItems(e.desk.state), e.view(plain()).mode, e.view(plain()).note.action], [[A], 'ask', 'Try again']);
  // Nor does the answer that an Answer again was to replace; another one does.
  e = make({ items: [plain()], answers: [theirs()] });
  await e.desk.load();
  await settle();
  e.desk.again(A);
  e.pass(QUESTION_HOLD_MS);
  e.server.next = new TypeError('Load failed');
  await e.desk.send(answerFor(plain()), { choice: 'yes' });
  await e.desk.load();
  assert.deepEqual([unsentItems(e.desk.state), e.view(plain()).mode], [[A], 'ask']);
  e.server.answers = [theirs({ id: 'm_other002', choice: 'yes', again: true })];
  await e.desk.load();
  assert.deepEqual([unsentItems(e.desk.state), e.view(plain()).mode, e.view(plain()).lost], [[], 'answered', null]);
  // The read that brings the answer comes back before that send does.
  e = make({ items: [plain()] });
  await e.desk.load();
  let land;
  e.server.hold = new Promise(ok => { land = ok; });
  e.server.next = new TypeError('Load failed');
  const flying = e.desk.send(answerFor(plain()), { choice: 'yes' });
  await settle();
  e.server.answers = [theirs()];
  await e.desk.load();
  land();
  await flying;
  await settle();
  assert.deepEqual([unsentItems(e.desk.state), e.view(plain()).lost], [[], 'Your Yes was not sent.']);
  // A device that can't read answers draws no box: no card is kept in place for one.
  e = await run({ answer: theirs({ item: B }) });
  assert.deepEqual(unsentItems(e.desk.state), [A]);
  e.server.listFail = refusal(403);
  await e.desk.load();
  assert.deepEqual(unsentItems(e.desk.state), []);
});

test('the question changes while a send is on its way: the send keeps its own question, and the card says what became of it', async () => {
  // The server took it before the change: it answered the earlier words, and he is told.
  const { desk, server, pass, t } = make({ items: [plain()] });
  await desk.load();
  let go;
  server.hold = new Promise(ok => { go = ok; });
  desk.setDraft(A, 'In oak.');
  const flying = desk.send(answerFor(plain()), { choice: 'yes' });
  await tick();
  desk.setQuestions(questionsOf([reworded]));
  assert.equal(answerView(desk.state, answerFor(reworded), t.now).note, null, 'not called lost while it is on its way');
  go();
  await flying;
  await settle();
  assert.deepEqual([server.sent[0].about.shown, server.sent[0].text], [await sha256Hex(questionText(plain())), 'In oak.']);
  const v = answerView(desk.state, answerFor(reworded), t.now);
  assert.deepEqual([v.mode, v.note, v.reworded, v.unsent], ['ask', { text: SENT_BEFORE_CHANGE, action: null }, SENT_BEFORE_CHANGE, false], 'the new question is not shown as answered');
  pass(QUESTION_HOLD_MS);
  // It came back held instead: Send now is for the old question, so it sends nothing.
  const two = make({ items: [plain()] });
  await two.desk.load();
  let go2;
  two.server.hold = new Promise(ok => { go2 = ok; });
  two.server.next = refusal(409, { stale: true, composedAt: NOW });
  const flying2 = two.desk.send(answerFor(plain()), { choice: 'yes' });
  await tick();
  two.desk.setQuestions(questionsOf([reworded]));
  go2();
  await flying2;
  two.server.hold = null;
  two.reread();
  assert.equal(answerView(two.desk.state, answerFor(reworded), two.t.now).note.action, 'Send now');
  await two.desk.send(answerFor(reworded), { confirmed: true });
  assert.equal(two.server.sent.length, 1);
  assert.deepEqual(answerView(two.desk.state, answerFor(reworded), two.t.now).note, { text: 'This question changed. Read it again. Your Yes was not sent.', action: null });
});

// ---- answer again ----

test('Answer again: the box comes back, the next send names the answer it replaces, and Keep that answer undoes it', async () => {
  const { desk, server, view, card, pass } = make({ items: [plain(), task()] });
  await desk.load();
  await desk.send(card(plain()), { choice: 'yes' });
  await settle();
  let v = view(plain());
  assert.deepEqual([v.mode, v.tap, v.canAgain, v.again], ['answered', 'Yes', true, false]);
  const first = desk.state.answers[A].id;
  assert.equal(first, 'm_sent0001');
  desk.again(A);
  v = view(plain());
  assert.deepEqual([v.mode, v.yesNo, v.canSend], ['ask', true, false]);
  assert.deepEqual(v.replacing, { line: `Your next answer replaces the one of ${clock(NOW)} (Yes). Jarvis is told which.` });
  desk.keepAnswer(A);
  assert.deepEqual([view(plain()).mode, desk.state.again], ['answered', {}]);
  assert.equal(server.sent.length, 1);
  // Again, and this time a No with words.
  desk.again(A);
  desk.setDraft(A, 'I mis-tapped.');
  pass(2 * MIN);
  await desk.send(card(plain()), { choice: 'no' });
  await settle();
  assert.deepEqual(server.sent[1].about, { item: A, shown: await sha256Hex(questionText(plain())), choice: 'no', replaces: first });
  v = view(plain());
  assert.deepEqual([v.mode, v.tap, v.words, v.again, v.line], ['answered', 'No', 'I mis-tapped.', true, `Answered ${clock(NOW + 2 * MIN)}, waiting for Jarvis`]);
  assert.deepEqual(desk.state.again, {});
  // A plain second send from an answered card can't happen: the card has no buttons, and
  // without Answer again nothing names what it replaces.
  assert.equal(server.sent.every((b, i) => (i === 0) === (b.about.replaces === undefined)), true);
  // A held Answer again keeps what it replaces for Send now.
  desk.again(A);
  pass(QUESTION_HOLD_MS);
  server.next = refusal(409, { stale: true, composedAt: NOW });
  await desk.send(card(plain()), { choice: 'yes' });
  await desk.send(card(plain()), { confirmed: true });
  assert.deepEqual(server.sent.slice(2).map(b => [b.clientId, b.about.replaces, b.confirmed]), [['c_3', 'm_sent0002', false], ['c_3', 'm_sent0002', true]]);
  // No id for the answer (a server from before this): no Answer again.
  const old = make({ items: [plain()], answers: [{ item: A, shown: await sha256Hex(questionText(plain())), at: NOW, choice: 'yes', text: null, state: 'delivered', device: 'A phone' }] });
  await old.desk.load();
  await settle();
  assert.deepEqual([old.view(plain()).mode, old.view(plain()).canAgain], ['answered', false]);
  old.desk.again(A);
  assert.deepEqual([old.view(plain()).mode, old.desk.state.again, old.desk.state.held, old.timers.length], ['answered', {}, {}, 0]);
});

test('Answer again holds the buttons for a second: the second tap of a double tap replaces nothing', async () => {
  const shown = await sha256Hex(questionText(plain()));
  const mine = { id: 'm_first001', item: A, shown, at: NOW, choice: 'no', text: null, state: 'delivered', device: 'A phone', again: false };
  const { desk, server, view, card, pass, timers } = make({ items: [plain(), task()], answers: [mine] });
  await desk.load();
  await settle();
  assert.deepEqual([view(plain()).mode, view(plain()).tap, timers.length], ['answered', 'No', 0]);
  // The first tap is on Answer again; the buttons come back under the finger.
  desk.again(A);
  let v = view(plain());
  assert.deepEqual([v.mode, v.hold, v.canSend, v.yesNo, v.replacing !== null], ['ask', true, false, true, true]);
  // The second tap, and any other inside the second, lands on Yes, No or Send: nothing goes.
  desk.setDraft(A, 'Typed at once.');
  assert.equal(view(plain()).canSend, false);
  for (const opts of [{ choice: 'yes' }, { choice: 'no' }, {}]) await desk.send(card(plain()), opts);
  pass(QUESTION_HOLD_MS - 1);
  await desk.send(card(plain()), { choice: 'yes' });
  assert.deepEqual([server.sent.length, view(plain()).hold, view(plain()).mode, desk.state.answers[A].id], [0, true, 'ask', 'm_first001'], 'the answer stands');
  assert.equal(view(task()).hold, false, 'only that card waits');
  // After the second, a tap is his answer.
  pass(1);
  v = view(plain());
  assert.deepEqual([v.hold, v.canSend], [false, true]);
  await desk.send(card(plain()), { choice: 'yes' });
  assert.deepEqual([server.sent.length, server.sent[0].about.replaces, server.sent[0].about.choice, server.sent[0].text], [1, 'm_first001', 'yes', 'Typed at once.']);
  // Keep that answer inside the second puts the card back; Answer again then waits anew.
  const two = make({ items: [plain()], answers: [mine] });
  await two.desk.load();
  await settle();
  two.desk.again(A);
  two.pass(700);
  two.desk.keepAnswer(A);
  assert.equal(two.view(plain()).mode, 'answered');
  two.desk.again(A);
  two.pass(700);
  await two.desk.send(two.card(plain()), { choice: 'yes' });
  assert.deepEqual([two.server.sent.length, two.view(plain()).hold], [0, true], 'the first wait\'s timer lifted nothing');
  two.pass(300);
  await two.desk.send(two.card(plain()), { choice: 'yes' });
  assert.equal(two.server.sent.length, 1);
});

test('Answer again when another device got there first: nothing is sent twice, the tap is named, the words kept', async () => {
  const shown = await sha256Hex(questionText(plain()));
  const mine = { id: 'm_first001', item: A, shown, at: NOW, choice: 'yes', text: null, state: 'delivered', device: 'A phone', again: false };
  const theirs = { id: 'm_second02', item: A, shown, at: NOW + MIN, choice: 'no', text: 'From the tablet.', state: 'delivered', device: 'A tablet', again: true };
  const { desk, server, view, card, pass } = make({ items: [plain()], answers: [mine] });
  await desk.load();
  await settle();
  desk.again(A);
  pass(QUESTION_HOLD_MS);
  desk.setDraft(A, 'Yes, in oak.');
  server.answers = [theirs];
  server.next = refusal(409, { error: 'This question has a newer answer.', answered: true, answer: theirs });
  await desk.send(card(plain()), { choice: 'yes' });
  await settle();
  assert.equal(server.sent[0].about.replaces, 'm_first001');
  const v = view(plain());
  assert.deepEqual([v.mode, v.tap, v.words, v.lost, v.again], ['answered', 'No', 'From the tablet.', 'Your Yes was not sent.', true]);
  assert.deepEqual(v.kept, { text: 'Yes, in oak.', note: 'A newer answer was already there, so these words were not sent:' });
  assert.deepEqual(desk.state.again, {});
  desk.discard(A);
  assert.deepEqual([view(plain()).kept, view(plain()).lost], [null, null]);
  // Answer again was open here when the other device's answer was read: it is let go.
  const two = make({ items: [plain()], answers: [mine] });
  await two.desk.load();
  await settle();
  two.desk.again(A);
  assert.equal(two.view(plain()).mode, 'ask');
  two.server.answers = [theirs];
  await two.desk.load();
  assert.deepEqual([two.view(plain()).mode, two.view(plain()).tap, two.desk.state.again], ['answered', 'No', {}]);
  // A first answer that lost to another device names its tap too.
  const three = make({ items: [plain()] });
  await three.desk.load();
  three.server.answers = [mine];
  three.server.next = refusal(409, { error: 'This question already has an answer.', answered: true, answer: mine });
  await three.desk.send(three.card(plain()), { choice: 'no' });
  await settle();
  assert.deepEqual([three.view(plain()).mode, three.view(plain()).lost, three.view(plain()).kept], ['answered', 'Your No was not sent.', null]);
  // Until the read of that other answer comes back (here it fails), the box says the same.
  const lone = make({ items: [plain()] });
  await lone.desk.load();
  lone.server.listFail = refusal(502);
  lone.server.next = refusal(409, { error: 'This question already has an answer.', answered: true, answer: mine });
  await lone.desk.send(lone.card(plain()), { choice: 'no' });
  await settle();
  assert.deepEqual([lone.view(plain()).mode, lone.view(plain()).note], ['ask', { text: 'Your No was not sent.', action: null }]);
  lone.desk.setDraft(A, 'Not yet.');
  assert.equal(lone.view(plain()).note.text, 'This was answered on another device first, so these words were not sent:');
  // A changed question lets an open Answer again go.
  const four = make({ items: [plain()], answers: [mine] });
  await four.desk.load();
  await settle();
  four.desk.again(A);
  four.desk.setQuestions(questionsOf([reworded]));
  assert.deepEqual(four.desk.state.again, {});
  // An Answer again that failed on the way, then another device's newer answer, then Answer
  // again once more: the next send names the answer shown now, as a new message.
  const six = make({ items: [plain()], answers: [mine] });
  await six.desk.load();
  await settle();
  six.desk.again(A);
  six.pass(QUESTION_HOLD_MS);
  six.server.next = new TypeError('Load failed');
  await six.desk.send(six.card(plain()), { choice: 'yes' });
  six.server.answers = [theirs];
  await six.desk.load();
  six.desk.again(A);
  six.pass(QUESTION_HOLD_MS);
  await six.desk.send(six.card(plain()), { choice: 'yes' });
  assert.deepEqual(six.server.sent.map(b => [b.clientId, b.about.replaces]), [['c_1', 'm_first001'], ['c_2', 'm_second02']]);
});

test('hidden characters: the server\'s count is said on the card, asked or answered', async () => {
  const { desk, server, view, card } = make({ items: [plain(), task()], hidden: { [A]: 2, [B]: 0, 'not an id': 5 } });
  await desk.load();
  assert.deepEqual(desk.state.hidden, { [A]: 2 });
  assert.deepEqual([view(plain()).hidden, view(task()).hidden], [2, 0]);
  await desk.send(card(plain()), { choice: 'yes' });
  await settle();
  assert.deepEqual([view(plain()).mode, view(plain()).hidden], ['answered', 2]);
  assert.equal(hiddenWords(view(plain()).hidden), 'This question has 2 hidden characters: its words may not be all there is to read.');
  assert.deepEqual([hiddenWords(1), hiddenWords(0), hiddenWords(undefined)], ['This question has 1 hidden character: its words may not be all there is to read.', null, null]);
  assert.deepEqual(cleanHidden({ [A]: 3, [B]: -1, x: 2 }), { [A]: 3 });
  for (const n of [2.5, '3', Infinity, null, true]) assert.deepEqual(cleanHidden({ [A]: n }), {}, String(n));
  for (const junk of [null, [], 'x', 7]) assert.deepEqual(cleanHidden(junk), {});
  server.hidden = {};
  await desk.load();
  assert.equal(view(plain()).hidden, 0);
  server.hidden = { [A]: 1 };
  await desk.load();
  server.listFail = refusal(401);
  await desk.load();
  assert.deepEqual(desk.state.hidden, {});
});

test('a finished or missing item: the card goes, and the words typed for it stay above the list until discarded', async () => {
  const { desk, server, card } = make();
  await desk.load();
  desk.setDraft(A, 'Oak, and stain it.', 'Pick the shelf plan');
  server.next = refusal(409, { error: QUESTION_CHANGED, changed: true });
  await desk.send(card(decide()));
  assert.deepEqual(keptDrafts(desk.state, [A, B]), [], 'while its card is there, the card holds them');
  assert.deepEqual(keptDrafts(desk.state, [B]), [{ item: A, title: 'Pick the shelf plan', text: 'Oak, and stain it.', note: KEPT_GONE }]);
  desk.setDraft(B, '  ');
  assert.equal(keptDrafts(desk.state, []).length, 1, 'an empty box is nothing to keep');
  desk.discard(A);
  assert.deepEqual(keptDrafts(desk.state, []), []);
  assert.deepEqual([desk.state.drafts[A], desk.state.notes[A], desk.state.titles[A]], [undefined, undefined, undefined]);
  assert.deepEqual(keptDrafts(null, []), []);
});

test('a double tap sends once; the item is free again when the send ends', async () => {
  const { desk, server, view, card } = make();
  await desk.load();
  let go;
  server.hold = new Promise(ok => { go = ok; });
  const first = desk.send(card(decide()), { choice: 'a' });
  await tick();
  assert.equal(view(decide()).busy, true);
  assert.equal(view(decide()).canSend, false);
  await desk.send(card(decide()), { choice: 'a' });
  await desk.send(card(decide()), { choice: 'b' });
  desk.setDraft(A, 'x');
  assert.deepEqual([view(decide()).busy, view(decide()).canSend], [true, false], 'Send waits while one is on its way');
  await desk.send(card(decide()));
  go();
  await first;
  assert.equal(server.sent.length, 1);
  assert.equal(view(decide()).mode, 'answered');
  assert.equal(desk.state.busy[A], undefined);
});

test('two devices: the second shows the first one\'s answer; if both send, the late one is told and keeps its words', async () => {
  const one = make();
  await one.desk.load();
  await one.desk.send(one.card(decide()), { choice: 'a' });
  // The other device reads it on its next look.
  const two = make({ answers: one.server.answers });
  await two.desk.load();
  await settle();
  assert.deepEqual([two.view(decide()).mode, two.view(decide()).line, two.view(decide()).tap], ['answered', `Answered ${clock(NOW)}, waiting for Jarvis`, '(a)']);
  // Both had the card open and the second sends before it has looked.
  const three = make();
  await three.desk.load();
  three.desk.setDraft(A, 'Pine for me.', 'Pick the shelf plan');
  three.server.answers = one.server.answers;
  three.server.next = refusal(409, { error: 'This question already has an answer.', answered: true, answer: one.server.answers[0] });
  await three.desk.send(three.card(decide()));
  await settle();
  const v = three.view(decide());
  assert.deepEqual([v.mode, v.tap], ['answered', '(a)']);
  assert.deepEqual(v.kept, { text: 'Pine for me.', note: 'This was answered on another device first, so these words were not sent:' });
  three.desk.discard(A);
  assert.equal(three.view(decide()).kept, null);
  // An answer to an older wording of the question is not an answer to the one shown.
  const four = make({ answers: [{ ...one.server.answers[0], shown: 'e'.repeat(64) }] });
  await four.desk.load();
  await settle();
  assert.equal(four.view(decide()).mode, 'ask');
});

test('queued while Jarvis is down, and it says so; waiting for him once he is back', async () => {
  const a = { item: B, shown: await sha256Hex(questionText(task())), at: NOW - 3 * MIN, choice: null, text: 'It reads 4812.', state: 'queued', device: 'A phone' };
  const { desk, server, view } = make({ answers: [a], online: false });
  await desk.load();
  await settle();
  assert.deepEqual([view(task()).line, view(task()).queued], [`Answered ${clock(NOW - 3 * MIN)}, queued until Jarvis is back`, true]);
  server.online = true;
  await desk.load();
  assert.deepEqual([view(task()).line, view(task()).queued], [`Answered ${clock(NOW - 3 * MIN)}, waiting for Jarvis`, false], 'queued for a moment on its way is not said');
  server.answers = [{ ...a, state: 'delivered' }];
  server.online = false;
  await desk.load();
  assert.equal(view(task()).line, `Answered ${clock(NOW - 3 * MIN)}, waiting for Jarvis`);
  // Answered on another day: the day is said.
  assert.match(answeredLine({ ...a, at: NOW - 26 * 60 * MIN }, NOW), /^Answered (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2}:\d{2} (AM|PM), waiting for Jarvis$/);
});

test('a late send: "Written 10:42 PM, not sent", and Send now sends the same message with his tap', async () => {
  const { desk, server, view, card, t } = make();
  await desk.load();
  desk.setDraft(B, 'It reads 4812.');
  server.next = refusal(409, { error: 'this message was written at 10:42 PM', stale: true, composedAt: NOW });
  t.now = NOW + STALE_SEND_MS + MIN; // the request sat in the phone while the page slept
  await desk.send(card(task()));
  let v = view(task());
  assert.deepEqual([v.mode, v.draft, v.note], ['ask', 'It reads 4812.', { text: `Written ${clock(NOW + STALE_SEND_MS + MIN)}, not sent.`, action: 'Send now' }]);
  await desk.send(card(task()), { confirmed: true });
  assert.deepEqual(server.sent.map(b => [b.clientId, b.composedAt, b.confirmed]), [['c_1', NOW + STALE_SEND_MS + MIN, false], ['c_1', NOW + STALE_SEND_MS + MIN, true]]);
  v = view(task());
  assert.equal(v.mode, 'answered');
  // A tap held the same way keeps its token for Send now.
  const two = make();
  await two.desk.load();
  two.server.next = refusal(409, { stale: true, composedAt: NOW });
  await two.desk.send(two.card(decide()), { choice: 'c' });
  await two.desk.send(two.card(decide()), { confirmed: true });
  assert.deepEqual(two.server.sent.map(b => [b.clientId, b.about.choice, b.confirmed]), [['c_1', 'c', false], ['c_1', 'c', true]]);
  // Discard drops the words and the note.
  const three = make();
  await three.desk.load();
  three.desk.setDraft(B, 'x');
  three.server.next = refusal(409, { stale: true, composedAt: NOW });
  await three.desk.send(three.card(task()));
  three.desk.discard(B);
  assert.deepEqual([three.view(task()).draft, three.view(task()).note], ['', null]);
});

test('no answer from the server: the words stay, Try again re-sends the same message, and edited words are a new one', async () => {
  const { desk, server, view, card } = make();
  await desk.load();
  desk.setDraft(B, 'It reads 4812.');
  server.next = new TypeError('Load failed');
  await desk.send(card(task()));
  assert.deepEqual(view(task()).note, { text: 'Not sent: the server did not answer.', action: 'Try again' });
  assert.equal(view(task()).draft, 'It reads 4812.');
  server.next = refusal(503, { error: 'down' });
  await desk.send(card(task()), { confirmed: true });
  assert.equal(view(task()).note.action, 'Try again');
  desk.setDraft(B, 'It reads 4813.');
  await desk.send(card(task()), { confirmed: true });
  assert.deepEqual(server.sent.map(b => [b.clientId, b.text]), [['c_1', 'It reads 4812.'], ['c_1', 'It reads 4812.'], ['c_2', 'It reads 4813.']]);
  assert.equal(view(task()).mode, 'answered');
  // A refusal the page can't mend says why and offers no retry; an unpaired device is told so.
  const two = make();
  await two.desk.load();
  two.desk.setDraft(B, 'x');
  two.server.next = refusal(400, { error: 'answers on a card are off on this server' });
  await two.desk.send(two.card(task()));
  assert.deepEqual(two.view(task()).note, { text: 'Not sent: answers on a card are off on this server.', action: null });
  two.server.next = refusal(401, { error: 'this device is not paired' });
  await two.desk.send(two.card(task()));
  assert.deepEqual([two.view(task()).note.text, two.view(task()).draft], ['Not sent: this device is not paired any more.', 'x']);
});

test('a read that began before a send went through is read again, so the card does not flip back', async () => {
  let stored = [], lists = 0, give;
  const slow = new Promise(ok => { give = ok; });
  const states = [];
  const desk = createAnswerDesk({
    api: {
      // The first read is slow, and comes back with the list as it was before the send.
      list: async () => { lists += 1; if (lists > 1) return { answers: stored, online: true }; const was = stored; await slow; return { answers: was, online: true }; },
      send: async body => { stored = [{ item: body.about.item, shown: body.about.shown, at: NOW, choice: 'a', text: null, state: 'queued', device: 'A phone' }]; return {}; }
    },
    clock: () => NOW, newId: () => 'c_9', onState: s => states.push(s)
  });
  desk.setQuestions(questionsOf([decide()]));
  const reading = desk.load();
  await tick();
  await desk.send(answerFor(decide()), { choice: 'a' });
  const sentAt = states.length;
  assert.ok(states[sentAt - 1].answers[A], 'shown as answered the moment the send is through');
  give();
  await reading;
  await settle();
  assert.equal(lists, 2, 'the old list was dropped and read again');
  assert.ok(states.slice(sentAt - 1).every(s => s.answers[A]), 'never without its answer again');
  assert.equal(answerView(desk.state, answerFor(decide()), NOW).mode, 'answered');
});

test('told "answered on another device" while a read is on its way: that read is dropped too, and the card shows the answer', async () => {
  const theirs = { item: A, shown: await sha256Hex(questionText(decide())), at: NOW, choice: 'a', text: null, state: 'delivered', device: 'A tablet' };
  let stored = [], lists = 0, give;
  const slow = new Promise(ok => { give = ok; });
  const desk = createAnswerDesk({
    api: {
      list: async () => { lists += 1; if (lists !== 2) return { answers: stored, online: true }; const was = stored; await slow; return { answers: was, online: true }; },
      send: async () => { stored = [theirs]; throw refusal(409, { error: 'This question already has an answer.', answered: true, answer: theirs }); }
    },
    clock: () => NOW, newId: () => 'c_9'
  });
  desk.setQuestions(questionsOf([decide()]));
  await desk.load();
  desk.setDraft(A, 'Pine for me.');
  const reading = desk.load(); // the 30-second look, begun before the other device's answer
  await tick();
  await desk.send(answerFor(decide()));
  give();
  await reading;
  await settle();
  const v = answerView(desk.state, answerFor(decide()), NOW);
  assert.deepEqual([lists, v.mode, v.tap, v.kept?.text], [3, 'answered', '(a)', 'Pine for me.']);
});

test('what the server lists is checked field by field, and a draft is capped at the chat\'s limit', () => {
  const good = { item: A, shown: 'a'.repeat(64), at: NOW, choice: 'yes', text: 'Words.', state: 'delivered', device: 'A phone', reply: null };
  assert.deepEqual(cleanAnswer(good), { ...good, id: null, again: false });
  assert.deepEqual(cleanAnswer({ ...good, id: 'm_abcdef12', again: true }), { ...good, id: 'm_abcdef12', again: true });
  // An id of another shape is no id (so no Answer again), and `again` is true or nothing.
  for (const id of ['m_abc', 'm_ABCDEF12', 'x_abcdef12', `m_${'a'.repeat(25)}`, 7, null, { id: 'm_abcdef12' }]) assert.deepEqual(cleanAnswer({ ...good, id, again: 'yes' }), { ...good, id: null, again: false });
  assert.deepEqual(cleanAnswer({ ...good, choice: undefined, text: '  ', state: 'odd', device: 7 }), { ...good, id: null, again: false, choice: null, text: null, state: 'delivered', device: null });
  for (const bad of [null, [], 'x', { ...good, item: 'plain' }, { ...good, shown: 'abc' }, { ...good, at: 'now' }, { ...good, choice: 'delete it' }, { ...good, choice: 7 }]) assert.equal(cleanAnswer(bad), null);
  const { desk } = make();
  desk.setDraft(A, 'x'.repeat(ANSWER_MAX + 50));
  assert.equal(desk.state.drafts[A].length, REF_TEXT_MAX, 'what reaches Jarvis whole');
  assert.equal(cleanAnswer({ ...good, text: 'y'.repeat(ANSWER_MAX) }).text.length, ANSWER_MAX, 'a longer one from before is still shown whole');
  desk.setDraft(7, 'x');
  desk.setDraft(B, null);
  assert.deepEqual(Object.keys(desk.state.drafts), [A]);
  assert.equal(ANSWERS_POLL_MS, 30_000);
});

test('in the Chat tab an answer is marked from the server\'s token, never from its text', () => {
  const m = (about, text = '') => ({ from: 'jeff', kind: 'chat', text, meta: { about } });
  assert.deepEqual(answerMark(m({ item: A, shown: 'a'.repeat(64), choice: 'yes' })), { tap: 'Yes', again: false, asked: false });
  assert.deepEqual(answerMark(m({ item: A, shown: 'a'.repeat(64), choice: 'c' })), { tap: '(c)', again: false, asked: false });
  assert.deepEqual(answerMark(m({ item: A, shown: 'a'.repeat(64) }, 'Words.')), { tap: null, again: false, asked: false });
  assert.deepEqual(answerMark(m({ item: A, shown: 'a'.repeat(64), choice: '<b>Approved</b>' })), { tap: null, again: false, asked: false });
  assert.deepEqual(answerMark(m({ item: A, shown: 'a'.repeat(64), choice: 'no', replaces: { id: 'm_abcdef12', at: NOW, choice: 'yes', words: false } })), { tap: 'No', again: true, asked: false });
  assert.equal(answerMark(m({ item: A, shown: 'a'.repeat(64), replaces: 'm_abcdef12' })).again, false);
  for (const not of [m(null), m({ item: 'plain' }), { ...m({ item: A }), from: 'jarvis' }, { ...m({ item: A }), kind: 'verdict' }, null, { text: '[Answer on the Needs you card' }]) assert.equal(answerMark(not), null);
});

// ---- a step to take: Done, and Send me the steps (board f4d73848) ----

test('Done goes out as the answer, with anything typed; no decision has it, and a server from before it offers neither button', async () => {
  const { desk, server, view, card } = make();
  assert.deepEqual([view(task())?.done], [undefined], 'nothing before the first read');
  await desk.load();
  assert.deepEqual([view(task()).done, view(task()).steps, view(task()).yesNo, view(decide()).done, view(decide()).steps], [true, true, false, false, false]);
  for (const choice of ['done', 'steps']) await desk.send(card(decide()), { choice });
  assert.equal(server.sent.length, 0);
  desk.setDraft(B, 'It reads 4812.');
  assert.deepEqual(await desk.send(card(task()), { choice: 'done' }), { choice: 'done' });
  assert.deepEqual([server.sent[0].text, server.sent[0].about.choice], ['It reads 4812.', 'done']);
  const v = view(task());
  assert.deepEqual([v.mode, v.tap, v.line], ['answered', 'Done', `Answered ${clock(NOW)}, waiting for Jarvis`]);
  desk.again(B);
  assert.deepEqual([view(task()).done, view(task()).steps, view(task()).later], [true, false, false], 'replacing an answer: Done again, not the steps, and not away');
  const old = make({ old: true });
  await old.desk.load();
  assert.deepEqual([old.desk.state.steps, old.desk.state.away, old.view(task()).done, old.view(task()).steps, old.view(task()).mode], [null, null, false, false, 'ask'], 'the box still takes words');
});

test('Send me the steps answers nothing: it goes alone, his words stay in the box, the card says so, and Done still goes', async () => {
  const { desk, server, view, card } = make();
  await desk.load();
  desk.setDraft(B, 'Half an answer');
  assert.equal(await desk.send(card(task()), { choice: 'steps' }), undefined, 'the run does not move on for it');
  assert.deepEqual([server.sent[0].text, server.sent[0].about.choice], ['', 'steps']);
  await settle();
  const v = view(task());
  assert.deepEqual([v.mode, v.draft, v.done, v.steps, v.asked], ['ask', 'Half an answer', true, false, `You asked for the steps ${clock(NOW)}. Jarvis sends them in the Chat tab.`]);
  server.online = false;
  await desk.load();
  assert.equal(view(task()).asked, `You asked for the steps ${clock(NOW)}, queued until Jarvis is back.`);
  await desk.send(card(task()), { choice: 'done' });
  assert.deepEqual([server.sent.length, server.sent[1].text, view(task()).mode], [2, 'Half an answer', 'answered']);
  // Reworded, it can be asked for again.
  const next = task({ ask: { kind: 'do', what: 'Read the meter by the gate.' } });
  desk.setQuestions(questionsOf([decide(), next]));
  await settle();
  assert.deepEqual([view(next).mode, view(next).steps, view(next).asked], ['ask', true, null]);
});

test('the steps asked for twice: another device\'s request, or a retry of one that landed, is one request and leaves no "Not sent"', async () => {
  const { desk, server, view, card } = make();
  await desk.load();
  const theirs = { id: 'm_other001', item: B, shown: awayEntry(task(), TODAY).shown, at: NOW - 5 * MIN, choice: 'steps', text: null, state: 'delivered' };
  server.next = refusal(409, { error: 'You asked for the steps already.', asked: true, steps: theirs });
  server.steps = [theirs];
  await desk.send(card(task()), { choice: 'steps' });
  assert.deepEqual([view(task()).note, view(task()).asked, view(task()).busy, view(task()).steps], [null, `You asked for the steps ${clock(NOW - 5 * MIN)}. Jarvis sends them in the Chat tab.`, false, false]);
  // The server's word lost, and the request is there at the next read.
  const m = make();
  await m.desk.load();
  m.server.next = new Error('no answer');
  await m.desk.send(m.card(task()), { choice: 'steps' });
  assert.deepEqual([m.view(task()).unsent, m.view(task()).note.action], [true, 'Try again']);
  m.t.now += MIN;
  await m.desk.send(m.card(task()), { confirmed: true });
  assert.deepEqual([m.server.sent[1].clientId, m.server.sent[1].about.choice, m.server.sent[1].confirmed], [m.server.sent[0].clientId, 'steps', true]);
  assert.equal(m.view(task()).unsent, false);
  const n = make();
  await n.desk.load();
  n.server.next = new Error('no answer');
  await n.desk.send(n.card(task()), { choice: 'steps' });
  n.server.steps = [theirs];
  await n.desk.load();
  assert.deepEqual([n.view(task()).unsent, n.view(task()).note], [false, null]);
  await n.desk.send(n.card(task()), { confirmed: true });
  assert.equal(n.server.sent.length, 1, 'nothing left to try again');
  // Reworded while the request was on its way.
  const r = make();
  await r.desk.load();
  let go;
  r.server.hold = new Promise(ok => { go = ok; });
  const sending = r.desk.send(r.card(task()), { choice: 'steps' });
  await settle();
  const next = task({ ask: { kind: 'do', what: 'Read the other meter.' } });
  r.desk.setQuestions(questionsOf([decide(), next]));
  go();
  await sending;
  await settle();
  assert.deepEqual([r.view(next).reworded, r.view(next).asked], [STEPS_BEFORE_CHANGE, null]);
  assert.equal(lostTap('steps'), 'Your request for the steps was not sent.');
});

// ---- Not now (board f4d73848) ----

test('Not now sends the question\'s hash and the day, no message, and the item is out until its morning; Bring back undoes it', async () => {
  const { desk, server, view, card, t } = make();
  await desk.load();
  const items = [decide(), task()];
  const titles = () => { const s = splitAway(items, desk.state, questionText, t.now); return [s.here.map(x => x.id), s.away.map(x => [x.item, x.until])]; };
  assert.equal(view(task()).later, true);
  assert.equal(await desk.notNow(card(task()), '2026-12-24'), true);
  assert.deepEqual(server.puts, [{ item: B, shown: awayEntry(task(), TODAY).shown, until: '2026-12-24' }]);
  assert.equal(server.sent.length, 0);
  assert.deepEqual(titles(), [[A], [[B, '2026-12-24']]]);
  t.now = new Date(2026, 11, 24, 6, 59).getTime();
  assert.deepEqual(titles()[0], [A]);
  t.now = new Date(2026, 11, 24, 7).getTime();
  assert.deepEqual(titles(), [[A, B], []]);
  t.now = NOW;
  await desk.bringBack(B);
  assert.deepEqual(server.puts[1], { item: B, until: null });
  assert.deepEqual([titles(), desk.state.busy], [[[A, B], []], {}]);
});

test('Not now waits: nothing goes with words in the box, an unsent answer, a send on its way, new words not shown, or in the first second', async () => {
  const { desk, server, view, card, pass, reread } = make();
  await desk.load();
  const put = t => desk.notNow(card(t), '2026-12-24');
  desk.setDraft(B, 'Half');
  assert.deepEqual([await put(task()), view(task()).later, view(task()).typed], [false, false, true]);
  desk.setDraft(B, '');
  server.next = new Error('no answer');
  await desk.send(card(task()), { choice: 'done' });
  assert.deepEqual([await put(task()), view(task()).unsent, view(task()).typed], [false, true, true]);
  desk.discard(B);
  desk.hold(B);
  assert.equal(view(task()).later, false, 'the buttons are off for that moment');
  assert.equal(await put(task()), false, 'just put before him');
  pass(QUESTION_HOLD_MS);
  const next = task({ ask: { kind: 'do', what: 'Read the other meter.' } });
  assert.equal(await put(next), false, 'the card shows other words than a moment ago');
  assert.equal(await put(next), false);
  reread(B);
  assert.equal(server.puts.length, 0);
  // Two taps at once are one.
  const both = await Promise.all([put(next), put(next)]);
  assert.deepEqual([both, server.puts.length], [[true, false], 1]);
  await desk.send(card(decide()), { choice: 'a' });
  assert.equal(await put(decide()), false, 'answered: it waits for Jarvis, not for him');
  const old = make({ old: true });
  await old.desk.load();
  assert.equal(await old.desk.notNow(old.card(task()), '2026-12-24'), false);
  assert.equal(old.server.puts.length, 0);
});

test('a Not now that did not go says why in plain words, and the card stays', async () => {
  const { desk, server, view, card, changedCount } = make();
  await desk.load();
  const put = async err => { server.next = err; assert.equal(await desk.notNow(card(task()), '2026-12-24'), false); await settle(); return view(task()).note?.text; };
  assert.equal(await put(refusal(409, { error: 'That day has begun. Pick a later one.', putOff: { ...away(), today: '2026-12-22' } })), 'Not put off: That day has begun. Pick a later one.');
  assert.equal(await put(refusal(404, { error: 'not found' })), 'Not put off: the server does not know Not now yet.');
  assert.equal(await put(refusal(405, {})), 'Not put off: the server does not know Not now yet.');
  assert.equal(await put(refusal(401)), 'Not put off: this device is not paired any more.');
  assert.equal(await put(new Error('offline')), 'Not put off: the server did not answer.');
  assert.deepEqual([view(task()).unsent, view(task()).later, desk.state.busy], [false, true, {}], 'nothing of his is waiting to be sent');
  assert.equal(await put(refusal(409, { error: QUESTION_CHANGED, changed: true })), QUESTION_CHANGED);
  assert.equal(changedCount(), 1);
  server.putOff = away(awayEntry(task(), '2026-12-24'));
  await desk.load();
  server.next = new Error('offline');
  await desk.bringBack(B);
  assert.equal(desk.state.awayNote, 'Not brought back: the server did not answer.');
  await desk.bringBack(B);
  assert.equal(desk.state.awayNote, null);
});

test('put off on another device: gone here at the next read, and words typed here are kept above the list', async () => {
  const { desk, server } = make();
  await desk.load();
  desk.setDraft(B, 'Half an answer', 'Read the meter');
  server.putOff = away(awayEntry(task(), '2026-12-24'));
  await desk.load();
  const s = splitAway([decide(), task()], desk.state, questionText, NOW);
  assert.deepEqual([s.here.map(x => x.id), s.away.map(x => x.item)], [[A], [B]]);
  assert.deepEqual(keptDrafts(desk.state, [A], [B]), [{ item: B, title: 'Read the meter', text: 'Half an answer', note: KEPT_AWAY }]);
  assert.equal(keptDrafts(desk.state, [A], [])[0].note, KEPT_GONE);
  // The question's hash tells here too that it was reworded, before the server is read again.
  const next = task({ ask: { kind: 'do', what: 'Read the other meter.' } });
  desk.setQuestions(questionsOf([decide(), next]));
  await settle();
  assert.deepEqual(splitAway([decide(), next], desk.state, questionText, NOW).away, []);
  // A device that can't read answers any more hides nothing.
  server.listFail = refusal(401);
  await desk.load();
  assert.deepEqual(splitAway([decide(), task()], desk.state, questionText, NOW).away, []);
});

test('an unsent note is not settled by an answer before the hash of the question on the card is known', async () => {
  // Two questions are hashed at once. The first's turn ends while the other's new words are not
  // hashed yet: the answer to its earlier words must not take the note of the send.
  const slow = {};
  const shown = q => createHash('sha256').update(q).digest('hex');
  const answered = (item, q, id) => ({ id, item, shown: shown(q), at: NOW, choice: 'yes', text: null, state: 'delivered' });
  const next = plain({ title: 'Pick another shelf plan' }), third = plain({ title: 'Pick a third shelf plan' });
  const other = plain({ id: B, title: 'Move the bench' }), otherNew = plain({ id: B, title: 'Move the bench again' });
  const server = { answers: [answered(A, questionText(plain()), 'm_other001'), answered(B, questionText(other), 'm_other002')] };
  const desk = createAnswerDesk({
    api: { list: async () => ({ answers: server.answers, online: true, steps: [] }), send: async () => { throw new Error('no answer'); } },
    hash: q => ([questionText(third), questionText(otherNew)].includes(q) ? new Promise(ok => { slow[q] = () => ok(shown(q)); }) : Promise.resolve(shown(q))),
    clock: () => NOW, setTimer: () => {}
  });
  desk.setQuestions(questionsOf([next, other]));
  await desk.load();
  await desk.send(answerFor(next), { choice: 'yes' });
  await settle();
  assert.deepEqual(unsentItems(desk.state), [A]);
  desk.setQuestions(questionsOf([next, otherNew]));
  await settle();
  desk.setQuestions(questionsOf([third, otherNew]));
  await settle();
  slow[questionText(otherNew)]();
  await settle();
  assert.equal(questionText(third) in desk.state.prints, false);
  assert.deepEqual(unsentItems(desk.state), [A], 'not yet known which question that answers');
  slow[questionText(third)]();
  await settle();
  assert.deepEqual(unsentItems(desk.state), [A], 'it answered the earlier words');
});

test('what a read said before his tap does not undo it, and a device that is not paired any more keeps nothing', async () => {
  const q = task(), shown = awayEntry(q, TODAY).shown;
  const lists = [];
  const desk = createAnswerDesk({
    api: {
      list: () => new Promise((ok, no) => lists.push({ ok, no })),
      putOff: async body => { if (body.until === '2026-12-22') throw refusal(409, { error: 'That day has begun. Pick a later one.', putOff: { ...away(), today: '2026-12-22' } }); return { ok: true, putOff: away(awayEntry(q, body.until)) }; }
    },
    hash: async x => createHash('sha256').update(x).digest('hex'), clock: () => NOW, setTimer: () => {}
  });
  const says = { answers: [], online: true, steps: [{ id: 'm_steps001', item: B, shown, at: NOW, choice: 'steps', text: null, state: 'queued' }], putOff: away() };
  desk.setQuestions(questionsOf([q]));
  const first = desk.load();
  lists.shift().ok(says);
  await first;
  // Refused, the server's day is the page's at once, before the next read answers.
  assert.equal(await desk.notNow(answerFor(q), '2026-12-22'), false);
  assert.equal(desk.state.away.today, '2026-12-22');
  lists.shift().ok(says);
  await settle();
  desk.discard(B);
  // A read is under way as he taps: what it says is from before, so it is asked for again.
  const old = desk.load();
  await settle();
  assert.equal(await desk.notNow(answerFor(q), '2026-12-24'), true);
  lists.shift().ok(says);
  await settle();
  assert.deepEqual(Object.keys(desk.state.away.items), [B]);
  lists.shift().ok({ ...says, putOff: away(awayEntry(q, '2026-12-24')) });
  await old;
  assert.deepEqual(Object.keys(desk.state.away.items), [B]);
  const last = desk.load();
  lists.shift().no(refusal(401));
  await last;
  assert.deepEqual([desk.state.can, desk.state.steps, desk.state.away], [false, null, null]);
});

test('an answer and a request for the steps are never read as each other', () => {
  const a = { id: 'm_other001', item: B, shown: awayEntry(task(), TODAY).shown, at: NOW, choice: 'steps', text: null, state: 'delivered' };
  assert.deepEqual([cleanAnswer(a), cleanAnswer(a, true).choice, cleanAnswer({ ...a, choice: 'done' }, true), cleanAnswer({ ...a, choice: 'done' }).choice], [null, 'steps', null, 'done']);
});

// ---- the page's wiring, read from the source ----

const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');

test('the box is text only, a button sends its token and never its label, and there is no voice button', () => {
  const box = read('AnswerBox.jsx');
  assert.equal(/dangerouslySetInnerHTML|Markdown|innerHTML/.test(box), false);
  assert.match(box, /onClick=\{\(\) => answers\.send\(card\.answer, \{ choice: c\.letter \}\)\}/);
  assert.match(box, /onClick=\{\(\) => answers\.send\(card\.answer, \{ choice: 'yes' \}\)\}/);
  assert.match(box, /onClick=\{\(\) => answers\.send\(card\.answer, \{ choice: 'no' \}\)\}/);
  assert.match(box, /disabled=\{!view\.canSend\} onClick=\{\(\) => answers\.send\(card\.answer\)\}/);
  assert.equal(/c\.label[^}]*\bsend\b|send\([^)]*label/.test(box), false);
  assert.equal((box.match(/answers\.send\(/g) ?? []).length, 7, 'the choices, Done, the steps, Yes, No, Send and the retry');
  // Yes and No only where the card says so (no listed choices); every button that sends is
  // off while a send is on its way or the question has just changed.
  assert.equal((box.match(/\{view\.yesNo && <button /g) ?? []).length, 2);
  assert.match(box, /const off = view\.busy \|\| view\.hold;/);
  // The changed question's line and its way to the new words: after his box, before every
  // button that answers, never off itself, and said once.
  assert.match(box, /onChange=\{e => answers\.setDraft\([^\n]*\n\s*\{view\.reworded && \(\s*<div className="o-answer-kept o-answer-new" role="alert">\s*<span [^>]*>\{view\.reworded\}<\/span>\s*<button type="button" className="o-btn o-answer-plain" onClick=\{\(\) => \{ answers\.hold\(item\); onShowWords\?\.\(\); \}\}>Show the new words<\/button>\s*<\/div>\s*\)\}\s*\{view\.choices\.length > 0/);
  assert.match(box, /const note = view\.note\?\.text === view\.reworded \? null : view\.note;/);
  for (const token of ['c.letter', "'yes'", "'no'", "'done'", "'steps'"]) assert.ok(box.includes(`disabled={off}\n              onClick={() => answers.send(card.answer, { choice: ${token} })}`) || box.includes(`disabled={off} onClick={() => answers.send(card.answer, { choice: ${token} })}`), token);
  assert.match(box, /disabled=\{off\} onClick=\{\(\) => answers\.send\(card\.answer, \{ confirmed: true \}\)\}/);
  // Answer again and its way back; the lost tap and the hidden-character count are drawn.
  assert.match(box, /\{view\.canAgain && \(\s*<div className="o-answer-buttons">\s*<button type="button" className="o-btn o-answer-plain" onClick=\{\(\) => answers\.again\(item\)\}>\{view\.dropped \? 'Answer it after all' : 'Answer again'\}<\/button>/);
  assert.match(box, /onClick=\{\(\) => answers\.keepAnswer\(item\)\}>Keep that answer<\/button>/);
  assert.match(box, /\{view\.lost && <p className="o-answer-note o-answer-note-bad" role="alert">\{view\.lost\}<\/p>\}/);
  assert.equal((box.match(/\{hidden && <p className="o-answer-note o-answer-note-bad">\{hidden\}<\/p>\}/g) ?? []).length, 2, 'asked and answered');
  assert.match(box, /const hidden = hiddenWords\(view\.hidden\);/);
  assert.equal(/useVoiceNote|MediaRecorder|getUserMedia|voice/i.test(box.replace(/keyboard's (own )?mic/g, '')), false);
  assert.match(box, /<textarea id=\{boxId\} className="o-answer-text"[^>]*maxLength=\{REF_TEXT_MAX\}[^>]*dir="auto"/);
  // Drawn only on a card that can take an answer, on a device that can read them.
  const waiting = read('Waiting.jsx');
  assert.match(waiting, /\{card\.answer && answers && <AnswerBox card=\{card\} answers=\{answers\} now=\{now\} onShowWords=\{\(\) => showWords\(question\)\} \/>\}/);
  assert.match(waiting, /const opened = open && !wasOpen\.current;\s*wasOpen\.current = open;\s*if \(!opened \|\| \(rewordedItem === null && rewordedKey === null\)\) return;\s*if \(rewordedItem !== null\) holdItem\(rewordedItem\);\s*if \(rewordedKey !== null\) holdKey\(rewordedKey\);/, 'opening a closed card shows its words; one drawn open again does not');
  assert.match(waiting, /\{!open && \(answered\?\.unsent \|\| found\?\.unsent\) && <span className="o-wcard-sub o-wcard-answered">Not sent<\/span>\}/);
  // Discard is on every note of a send that did not go, whether or not it can be tried again.
  assert.match(box, /\{view\.unsent && <button type="button" className="o-btn o-answer-plain" disabled=\{view\.busy\} onClick=\{\(\) => answers\.discard\(item\)\}>Discard<\/button>\}/);
  assert.match(read('Finding.jsx'), /\{view\.unsent && <button type="button" className="o-btn o-answer-plain" disabled=\{view\.busy\} onClick=\{\(\) => findings\.discard\(alertKey\)\}>Discard<\/button>\}/);
  assert.match(waiting, /const unsent = unsentItems\(answers\?\.state\);/);
  assert.match(waiting, /waitingView\(cards, \{ filter: state\.filter, all: state\.all, unsent, age, start: Boolean\(state\.start\), \.\.\.more \}\)/);
  assert.match(waiting, /\{answered\?\.mode === 'answered' && <span className="o-wcard-sub o-wcard-answered">\{answered\.line\}<\/span>\}/);
  assert.match(waiting, /<KeptAnswers kept=\{kept\} onDiscard=\{item => answers\.discard\(item\)\} \/>/);
  assert.match(waiting, /Open on the board/, 'the card keeps its way to the board');
});

test('the page reads answers on their own route, sends them as chat messages, and never opens the chat\'s stream for it', () => {
  const api = read('answersApi.js');
  assert.deepEqual((api.match(/fetch\('([^']+)'/g) ?? []).sort(), ["fetch('/api/answers'"]);
  assert.match(api, /export const sendAnswer = post\('\/api\/chat\/messages'\);\nexport const sendPutOff = post\('\/api\/put-off'\);/);
  assert.equal((api.match(/\bpost\('/g) ?? []).length, 2);
  assert.equal(/dashboard|permission/.test(api), false);
  const hook = read('useAnswers.js');
  assert.equal(/EventSource|streamUrl|useChat|chatStatus|permission/.test(hook), false);
  assert.match(hook, /setInterval\(look, ANSWERS_POLL_MS\)/);
  assert.match(hook, /if \(!active \|\| !visible\) return undefined;/, 'only while the Overview is open and in view');
  const app = read('OrbitApp.jsx');
  assert.match(app, /const answers = useAnswers\(\{ active: true, at: route\.tab, items: board\.todos, onChanged: board\.reload \}\);/);
  assert.match(app, /<Overview (?:(?!\/>)[\s\S])* answers=\{answers\} home=\{home\} posts=\{posts\} \/>/, 'the Overview\'s own line, not a desk\'s');
  assert.match(read('Overview.jsx'), /<Waiting [^\n]*answers=\{answers\} home=\{home\} \/>/);
  assert.match(read('useBoard.js'), /const reload = useCallback\(\(\) => refreshRef\.current\(\), \[\]\);/);
  const chat = read('Chat.jsx');
  assert.match(chat, /\{!m\.text && onCard\?\.tap && <div className="o-chat-text">\{onCard\.tap\}<\/div>\}/);
  assert.match(chat, /\{onCard\.asked \? 'asked from a card' : onCard\.again \? 'answered a card again' : 'answered a card'\}/);
  assert.match(hook, /again: desk\.again, keepAnswer: desk\.keepAnswer, notNow: desk\.notNow, bringBack: desk\.bringBack, drop: desk\.drop, undoDrop: desk\.undoDrop \}\), \[desk, state\]\);/);
  // The answers never ride on the dashboard's payload.
  for (const f of ['../hooks/useDashboard.js', 'Waiting.jsx', 'useAnswers.js']) assert.equal(/payload\??\.answers/.test(read(f)), false, f);
});

test('light and dark: the box draws only in its card\'s own colours, and at 16px so a phone does not zoom', () => {
  const css = read('orbit.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2]]).filter(([sel]) => /\.o-answer|\.o-wcard-answered/.test(sel));
  assert.ok(rules.length >= 18);
  for (const [sel, body] of rules) {
    assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(body), false, `${sel} writes no colour of its own`);
    for (const d of body.split(';').map(x => x.trim()).filter(x => /^(color|background|border-color|border)\s*:/.test(x))) {
      assert.match(d, /var\(--(w-ink|w-sub|w-btn|w-rule|rule-strong)\)|transparent/, `${sel}: ${d}`);
    }
  }
  const box = rules.find(([sel]) => sel === '.o-answer-text')[1];
  assert.match(box, /font-size: 16px/);
  assert.match(box, /width: 100%/);
  assert.match(box, /box-sizing: border-box/);
  // Outside any card, the kept words name the card tokens they use, from tokens the dark page remaps.
  const gone = rules.find(([sel]) => sel === '.o-answer-gone')[1];
  assert.match(gone, /--w-ink: var\(--heading\); --w-sub: var\(--sub\); --w-btn: var\(--rule-strong\); --w-rule: var\(--rule\);/);
});
