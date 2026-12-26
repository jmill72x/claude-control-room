// What came of each answer (src/lib/orbit/reply.js, outcomes.js, and the reply on a card in
// answers.js; board 0e9c1b7d). Every item, id, name and word is invented. The server's side of
// the same rules is server/test/outcomes.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { cleanReply, replyView, chatHash } from '../src/lib/orbit/reply.js';
import { cleanOutcomes, outcomesView } from '../src/lib/orbit/outcomes.js';
import { answerFor, answerView, cleanAnswer, createAnswerDesk, questionsOf, questionText, NO_ANSWERS } from '../src/lib/orbit/answers.js';
import { parseRoute, routeHash } from '../src/lib/orbit/page.js';
import { parseMarkdown } from '../src/lib/orbit/markdown.js';

const NOW = new Date(2026, 11, 21, 22, 42).getTime();
const MIN = 60e3;
const A = '0a1b2c3d-1111-4222-8333-444455556666';
const B = '0a1b2c3d-1111-4222-8333-777788889999';
const plain = (over = {}) => ({ id: A, lane: 'idea', text: 'It has waited a week.', title: 'Pick the shelf plan', ask: { kind: 'decide', what: 'Order the oak shelf?' }, ...over });
const task = (over = {}) => ({ id: B, lane: 'doing', text: 'Read the meter and say the number.', ask: { kind: 'do', what: 'Read the meter by the door.' }, ...over });
const print = t => createHash('sha256').update(questionText(t)).digest('hex');
const reply = (over = {}) => ({ id: 'm_reply001', seq: 9, at: NOW - 2 * MIN, text: 'Ordered.', cut: false, editedAt: null, files: 0, n: 1, ...over });
const answer = (t, over = {}) => ({ id: 'm_answer01', item: t.id, shown: print(t), at: NOW - 10 * MIN, choice: 'yes', text: null, state: 'delivered', device: 'A phone', again: false, reply: null, ...over });
const outcome = (t, over = {}) => ({ ...answer(t), status: 'waiting', on: 'board', ...over });
const of = (...list) => ({ days: 7, count: list.length, list });
const src = file => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');

const tick = () => new Promise(ok => setImmediate(ok));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
// A desk whose reads and sends are this file's.
async function deskWith(body, items = [plain(), task()], send = async () => ({ id: 'm_sent0001', seq: 1 })) {
  const server = { body };
  const desk = createAnswerDesk({ api: { list: async () => server.body, send, putOff: async () => ({}) }, clock: () => NOW, newId: () => 'c_1', setTimer: () => {} });
  desk.setQuestions(questionsOf(items));
  await desk.load();
  await settle();
  return { desk, server, view: t => answerView(desk.state, answerFor(t), NOW) };
}
const read = (over = {}) => ({ answers: [], steps: [], online: true, hidden: {}, putOff: { today: '2026-12-21', hour: 7, days: 30, items: [] }, outcomes: of(), ...over });

// ---- the reply ----

test('a reply is taken field by field, and one that is not whole is none', () => {
  assert.deepEqual(cleanReply(reply()), reply());
  assert.deepEqual(cleanReply({ ...reply(), text: '  ', cut: 'yes', editedAt: 'then', files: -1, n: 0, device: 'x', html: '<b>x</b>' }), reply({ text: null }));
  for (const bad of [undefined, null, 'x', 7, [], {}, reply({ id: 'm_1' }), reply({ id: 'x"/onclick' }), reply({ id: 7 }), reply({ seq: 0 }), reply({ seq: '9' }), reply({ seq: 1.5 }), reply({ at: null })]) assert.equal(cleanReply(bad), null);
  assert.equal(cleanAnswer(answer(plain(), { reply: reply({ id: 'nope' }) })).reply, null, 'a bad reply costs the answer nothing');
  assert.equal(replyView(null, NOW), null);
});

test('a reply says when it came and when it was edited, and what of it is only in Chat', () => {
  assert.deepEqual(replyView(reply(), NOW), { line: 'Jarvis replied 10:40 PM', title: 'Jarvis\'s reply, 10:40 PM', text: 'Ordered.', cut: false, more: null, href: '#chat/9/m_reply001' });
  assert.equal(replyView(reply({ editedAt: NOW }), NOW).title, 'Jarvis\'s reply, 10:40 PM, edited 10:42 PM');
  assert.equal(replyView(reply({ at: NOW - 26 * 60 * MIN }), NOW).line, 'Jarvis replied Sun 8:42 PM');
  assert.equal(replyView(reply({ n: 2 }), NOW).more, 'This is the newest of 2 replies. See the Chat tab for the rest.');
  assert.equal(replyView(reply({ cut: true, files: 1 }), NOW).more, 'Only its start is here. A file came with it. See the Chat tab for the rest.');
  assert.deepEqual([replyView(reply({ text: null, files: 3 }), NOW).more, replyView(reply({ text: null, files: 3 }), NOW).text], ['3 files came with it. See the Chat tab for the rest.', null]);
});

test('its address is the Chat tab at that message, and anything else after #chat is not', () => {
  assert.deepEqual(parseRoute(chatHash(reply())), { tab: 'chat', item: null, at: { seq: 9, id: 'm_reply001' } });
  assert.deepEqual(parseRoute('#chat'), { tab: 'chat', item: null });
  for (const odd of ['#chat/9', '#chat/9/x', '#chat/x/m_reply001', '#chat/9/m_reply001/z']) assert.equal(parseRoute(odd).at, undefined, odd);
});

test('the answered card shows his reply, and stops saying that it waits for him: the reply may be a question', async () => {
  const { desk, server, view } = await deskWith(read({ answers: [answer(plain())] }));
  assert.deepEqual([view(plain()).line, view(plain()).reply], ['Answered 10:32 PM, waiting for Jarvis', null]);
  server.body = read({ answers: [answer(plain(), { reply: reply({ text: 'Which wall?' }) })] });
  await desk.load();
  const v = view(plain());
  assert.deepEqual([v.mode, v.line, v.tap, v.reply.text, v.canAgain], ['answered', 'Answered 10:32 PM. Jarvis replied 10:40 PM', 'Yes', 'Which wall?', true]);
  // Answer again: the box is for a new answer, so the reply to the old one is not under it.
  desk.again(A);
  assert.deepEqual([view(plain()).mode, view(plain()).reply], ['ask', null]);
  desk.keepAnswer(A);
  assert.equal(view(plain()).reply.text, 'Which wall?');
  // The question was reworded: neither the answer nor the reply is about it.
  const next = plain({ ask: { kind: 'decide', what: 'Which wall?' } });
  desk.setQuestions(questionsOf([next]));
  await settle();
  assert.deepEqual([view(next).mode, view(next).reply], ['ask', null]);
});

test('a new answer shows no reply until there is one to it', async () => {
  for (const [t, choice] of [[plain(), 'yes'], [task(), 'steps']]) {
    const { desk, server, view } = await deskWith(read());
    server.body = new Promise(() => {}); // the read after the send never ends
    await desk.send(answerFor(t), { choice });
    assert.deepEqual([view(t).line ?? view(t).asked, view(t).reply], [choice === 'yes' ? 'Answered 10:42 PM, waiting for Jarvis' : 'You asked for the steps 10:42 PM. Jarvis sends them in the Chat tab, and they show here.', null]);
  }
});

test('Send me the steps: where they will show, then the steps under the ask with Done still there, then Done\'s own card without them', async () => {
  const asked = answer(task(), { id: 'm_asked001', choice: 'steps' });
  const { desk, server, view } = await deskWith(read({ steps: [asked] }));
  let v = view(task());
  assert.deepEqual([v.mode, v.done, v.steps, v.asked, v.reply], ['ask', true, false, 'You asked for the steps 10:32 PM. Jarvis sends them in the Chat tab, and they show here.', null]);
  server.body = read({ steps: [{ ...asked, reply: reply({ text: '1. Open it.\n2. Read it.' }) }] });
  await desk.load();
  v = view(task());
  assert.deepEqual([v.mode, v.done, v.steps, v.later, v.asked, v.reply.text], ['ask', true, false, true, 'You asked for the steps 10:32 PM. Jarvis replied 10:40 PM, below.', '1. Open it.\n2. Read it.']);
  server.body = read({ steps: [{ ...asked, reply: reply() }], answers: [answer(task(), { id: 'm_done0001', choice: 'done' })] });
  await desk.load();
  assert.deepEqual([view(task()).mode, view(task()).tap, view(task()).reply], ['answered', 'Done', null]);
  // Reworded since: the steps were for other words.
  const next = task({ ask: { kind: 'do', what: 'Read the meter by the gate.' } });
  server.body = read({ steps: [{ ...asked, reply: reply() }] });
  desk.setQuestions(questionsOf([plain(), next]));
  await desk.load();
  await settle();
  assert.deepEqual([view(next).asked, view(next).reply, view(next).steps], [null, null, true]);
});

test('a server from before this: every card reads as it did, with no promise, no reply and no list', async () => {
  const { outcomes, ...old } = read({ answers: [(({ reply: gone, ...a }) => { void gone; return a; })(answer(plain()))], steps: [answer(task(), { id: 'm_asked001', choice: 'steps' })] });
  void outcomes;
  const { desk, view } = await deskWith(old);
  assert.deepEqual([view(plain()).line, view(plain()).reply], ['Answered 10:32 PM, waiting for Jarvis', null]);
  assert.deepEqual([view(task()).asked, view(task()).reply], ['You asked for the steps 10:32 PM. Jarvis sends them in the Chat tab.', null]);
  assert.equal(desk.state.outcomes, null);
  assert.equal(outcomesView(desk.state, [plain()], [], NOW), null);
});

test('a page from before this reads the new answer as it always did: what it knows is unchanged', () => {
  // The fields that page takes, by name (cleanAnswer as it was); the new ones lie beside them.
  const got = answer(plain(), { reply: reply() });
  for (const k of ['id', 'item', 'shown', 'at', 'choice', 'text', 'state', 'device', 'again']) assert.ok(Object.hasOwn(got, k), k);
  assert.deepEqual(Object.keys(read()).filter(k => !['answers', 'steps', 'online', 'hidden', 'putOff'].includes(k)), ['outcomes']);
});

test('no longer paired (401), or the wrong login or no chat: the replies and the list are dropped, not only hidden', async () => {
  for (const status of [401, 403, 404]) {
    let refuse = false;
    const list = async () => { if (refuse) throw Object.assign(new Error('no'), { status }); return read({ answers: [answer(plain(), { reply: reply() })], outcomes: of(outcome(plain())) }); };
    const desk = createAnswerDesk({ api: { list, send: async () => ({}), putOff: async () => ({}) }, clock: () => NOW, newId: () => 'c_1', setTimer: () => {} });
    desk.setQuestions(questionsOf([plain()]));
    await desk.load();
    await settle();
    assert.equal(outcomesView(desk.state, [plain()], [], NOW).rows.length, 1);
    refuse = true;
    await desk.load();
    assert.deepEqual([desk.state.can, desk.state.outcomes, desk.state.answers, outcomesView(desk.state, [plain()], [], NOW)], [false, null, {}, null], String(status));
  }
});

// ---- the list ----

const rows = (list, { todos = [plain(), task()], away = [], can = true } = {}) => outcomesView({ ...NO_ANSWERS, can, outcomes: of(...list) }, todos, away, NOW)?.rows;

test('the folded line counts the week, and is not there without answers, before the first read or on a device that is not paired', () => {
  const view = outcomesView({ ...NO_ANSWERS, can: true, outcomes: { days: 7, count: 60, list: [outcome(plain())] } }, [plain()], [], NOW);
  assert.deepEqual([view.line, view.more, view.rows.length], ['Your answers · 60 this week', 'The newest 1 are listed.', 1]);
  assert.equal(outcomesView({ ...NO_ANSWERS, can: true, outcomes: of(outcome(plain())) }, [plain()], [], NOW).more, null);
  assert.equal(outcomesView({ ...NO_ANSWERS, can: true, outcomes: of() }, [plain()], [], NOW), null);
  for (const can of [null, false]) assert.equal(rows([outcome(plain())], { can }), undefined);
  // The row's look follows its word.
  assert.deepEqual(rows([outcome(plain()), outcome(plain(), { reply: reply() })]).map(r => r.status), ['waiting', 'replied']);
  for (const state of [NO_ANSWERS, null, undefined]) assert.equal(outcomesView(state, [], [], NOW), null);
});

test('each answer has one status, what he said, and a note that says no more than is known', () => {
  const row = (over, opts) => { const [r] = rows([outcome(plain(), over)], opts); return r; };
  const words = r => [r.word, r.note, r.open];
  assert.deepEqual(words(row({})), ['Waiting for Jarvis', 'No reply yet. The question is still on its card in Needs you.', true]);
  assert.deepEqual(words(row({ reply: reply() })), ['Jarvis replied', 'The question is still on its card in Needs you. If he asks you something, reply in the Chat tab or tap Answer again on the card.', true]);
  assert.deepEqual(words(row({ status: 'done' })), ['Done', 'Jarvis wrote no reply to this answer. The item is finished.', true]);
  assert.deepEqual(words(row({ status: 'done', reply: reply() })), ['Done', 'The item is finished.', true]);
  assert.deepEqual(words(row({ status: 'off' })), ['Off your list', 'Jarvis wrote no reply to this answer. The item is still open on the board, and asks you nothing now.', true]);
  assert.deepEqual(words(row({ status: 'new', reply: reply() })), ['Asks again', 'Its question has new words, or another took its place. It is on its card in Needs you.', true]);
  assert.match(row({ status: 'new', since: true }).note, /You answered that one too\.$/);
  assert.match(row({ status: 'new' }, { away: [A] }).note, /You put that one off\.$/);
  assert.equal(row({}, { away: [A] }).note, 'No reply yet. You put the question off, so its card comes back that morning.');
  assert.equal(row({ reply: reply() }, { away: [A] }).note, 'You put the question off, so its card comes back that morning.');
  // Archived and deleted items: no button to a card that is not there.
  const old = row({ status: 'done', on: 'archive', was: { title: 'Pick the shelf plan' } }, { todos: [] });
  assert.deepEqual([old.title, ...words(old)], ['Pick the shelf plan', 'Done', 'Jarvis wrote no reply to this answer. The item is finished, and in the board\'s archive now.', false]);
  assert.equal(row({ status: 'done', on: 'archive', was: { text: 'Read the meter. Then say it.' } }, { todos: [] }).title, 'Read the meter');
  // The archive's copy has a button of its own (NEXT §166), and only while the board has none.
  assert.deepEqual([old.archived, row({ status: 'done', on: 'archive', was: { text: 'x' } }).archived, row({ status: 'done' }).archived, row({ status: 'off', on: null }, { todos: [] }).archived], [true, false, false, false]);
  const list = src('orbit/Outcomes.jsx'), app = src('orbit/OrbitApp.jsx');
  assert.match(list, /\{r\.archived && <button [^\n]*onOpenArchived\(r\.item\)\}>Open in the archive<\/button>\}/);
  assert.match(app, /onOpenArchived=\{id => openItem\(id, 'archived'\)\}/);
  assert.match(app, /go\(\{ tab: 'board', item: id, archived: why === 'archived' \}\);/);
  assert.deepEqual(parseRoute(routeHash({ tab: 'board', item: 'archived/odd id', archived: true })), { tab: 'board', item: 'archived/odd id', archived: true });
  const gone = row({ status: 'off', on: null }, { todos: [] });
  assert.deepEqual([gone.title, ...words(gone)], ['An item that left the board', 'Off your list', 'Jarvis wrote no reply to this answer. The item is no longer on the board.', false]);
  // No row says when a question was taken off: the page is never told.
  for (const status of ['done', 'off', 'new']) assert.equal(row({ status }).when, 'Answered 10:32 PM');
  assert.equal(row({ reply: reply() }).when, 'Answered 10:32 PM. Jarvis replied 10:40 PM');
});

test('a question that now waits for his own words is not said to be on a card he can answer', () => {
  const word = plain({ ask: { kind: 'word', what: 'C&P the shelf plan.' } });
  const note = (over, todos = [word]) => rows([outcome(plain(), over)], { todos })[0].note;
  assert.equal(note({ status: 'new', reply: reply() }), 'The item now waits for your own words, in Chat.');
  assert.equal(note({ status: 'new' }), 'Jarvis wrote no reply to this answer. The item now waits for your own words, in Chat.');
  // The board here can be ahead of the server's last answer, and the ids put off with it.
  assert.equal(note({ status: 'waiting', reply: reply() }), 'The item now waits for your own words, in Chat.');
  // Finished or off the list: that is what is said.
  assert.equal(note({ status: 'done', reply: reply() }), 'The item is finished.');
  assert.match(note({ status: 'new' }, [{ ...word, lane: 'done' }]), /Its question has new words/);
  assert.match(note({ status: 'new' }, [plain({ ask: { kind: 'do', what: 'Order it.' } })]), /It is on its card in Needs you\.$/);
});

test('what he said is on the row: the tap, his words, or both', () => {
  const said = over => { const [r] = rows([outcome(plain(), over)]); return [r.said, r.tap, r.words]; };
  assert.deepEqual(said({}), ['Yes', 'Yes', null]);
  assert.deepEqual(said({ choice: null, text: 'Oak.' }), ['Oak.', null, 'Oak.']);
  assert.deepEqual(said({ choice: 'b', text: 'If it is cheap.' }), ['(b): If it is cheap.', '(b)', 'If it is cheap.']);
  assert.deepEqual(said({ choice: null }), [null, null, null]);
});

test('a row that is not whole is left out and still counted; no row comes from a request for the steps', () => {
  const bad = [null, 7, {}, outcome(plain(), { status: 'approved' }), outcome(plain(), { status: 'replied' }), outcome(plain(), { status: 'toString' }), outcome(plain(), { id: 'x' }), outcome(plain(), { item: 'odd id' }), outcome(task(), { choice: 'steps' })];
  assert.deepEqual(cleanOutcomes(of(...bad, outcome(plain()))).list.map(o => o.id), ['m_answer01']);
  assert.equal(cleanOutcomes(of(...bad, outcome(plain()))).count, 10);
  for (const raw of [null, undefined, 7, [], {}, { list: [] }, { list: [], count: -1 }, { list: {}, count: 0 }]) assert.equal(cleanOutcomes(raw), null);
});

// ---- what draws them ----

test('his words are drawn by the chat\'s Markdown alone, and a reply has one way on: to the message in Chat', () => {
  const jsx = src('orbit/Outcomes.jsx').replace(/\/\/.*$/gm, '');
  assert.match(jsx, /<Markdown text=\{reply\.text\} className="o-md" tools=\{reply\.cut \? CUT : WHOLE\} names="items" \/>/);
  assert.equal(/dangerouslySetInnerHTML|innerHTML|<img|fetch\(|sendAnswer|answers\.send|Go ahead/.test(jsx), false);
  const part = jsx.slice(jsx.indexOf('export function JarvisReply'), jsx.indexOf('const Turn'));
  assert.deepEqual([part.match(/<button/g), part.match(/<a /g).length, part.includes('href={reply.href}')], [null, 1, true]);
  // What that Markdown does with a picture, HTML and a proposal: text.
  const tree = JSON.stringify(parseMarkdown('![x](https://example.com/a.png) <img src=x onerror=1>\n\nWould do: delete it.'));
  assert.equal(/"type":"(?:image|html)"/.test(tree), false);
  assert.ok(tree.includes('<img src=x onerror=1>') && tree.includes('Would do: delete it.'));
});

test('on a card the reply comes after everything that takes a tap, so none of it moves as the reply lands', () => {
  const jsx = src('orbit/AnswerBox.jsx');
  const at = (text, from = 0) => { const i = jsx.indexOf(text, from); assert.ok(i > 0, text); return i; };
  const answered = at('<JarvisReply reply={view.reply} />');
  assert.ok(answered > at("'Answer again'}</button>") && answered < at('const off = view.busy'));
  const ask = at('<JarvisReply reply={view.reply} />', answered + 1);
  assert.ok(ask > at('<NotNow card={card}'));
  assert.equal(jsx.slice(ask, jsx.indexOf('</div>', ask)).includes('<button'), false);
  assert.equal(jsx.split('<JarvisReply').length, 3);
});
