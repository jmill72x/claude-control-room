// The line under a list of builds in the Chat that is over (src/lib/orbit/landing-over.js; docs/readme/when-landings-wait.md):
// when it stands, which words, and how Chat.jsx draws it. The lists are the server tests' own, every build
// in them invented. That it stands exactly when the notification may go: server/test/landing-push.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LISTS } from '../../server/test/helpers/landing-lists.mjs';
import { answerIn, listLines, takesOf, LIST_LINES, READ_AFTER_MS } from '../src/lib/orbit/landing-over.js';
import { hasListHead, LIST_LIFE_MS } from '../src/lib/orbit/landing-list.js';

// Rows 2 and 5, "all" takes both; rows 1 to 4; the only row, 3, which a C&P alone lands.
const NOW = Date.UTC(2027, 0, 2, 12), LIST = LISTS.two.text, NEXT = LISTS.mixed.text, ONE = LISTS.one.text;
let made = 0;
const say = (from, text, more = {}) => { made += 1; return { id: `m_kite${String(made).padStart(4, '0')}`, seq: made, from, kind: 'chat', text, at: NOW - 60e3, state: null, meta: null, editedAt: null, ...more }; };
const J = (text, more) => say('jarvis', text, more), ME = (text, more) => say('jeff', text, { at: NOW - 30e3, ...more });
const lineOf = (list, m, now = NOW) => listLines(list, now).get(m.id) ?? null;
const after = (...rest) => { const list = J(LIST); return lineOf([list, ...rest], list); };
const afterOne = (...rest) => { const list = J(ONE); return lineOf([list, ...rest], list); };

test('a list that waits has no line, and no other message ever has one', () => {
  assert.equal(after(), null);
  assert.equal(after(J('A report.'), say('system', 'An event.', { kind: 'event' }), say('jarvis', 'Count', { kind: 'permission' })), null);
  assert.equal(after(ME('Bought the pots', { meta: { shortcut: { key: 'k' } } })), null, 'a Shortcut\'s message');
  assert.equal(after({ ...ME('C&P all'), seq: undefined }), null, 'one still on its way: it may fail');
  assert.equal(listLines([ME('C&P all'), J('A report.'), ME('Thanks')], NOW).size, 0);
  assert.equal(listLines([ME('C&P all'), J(LIST)], NOW).size, 0, 'what he wrote before it is no answer to it');
  assert.equal(listLines([ME(LIST), J(NEXT)], NOW).size, 0, 'a list he pasted is none');
});

test('the words: answered, a newer one, too old, or only that he wrote', () => {
  assert.equal(after(ME('C&P all')), LIST_LINES.answered);
  assert.equal(after(J(NEXT)), LIST_LINES.newer);
  assert.equal(after(ME('What is 5?')), LIST_LINES.wrote);
  assert.equal(after(ME('What is 5?'), J('The shed.'), ME('C&P 2, hold 5')), LIST_LINES.answered, 'the answer after a question');
  assert.equal(after(ME('C&P 2'), ME('Thanks. What is next?')), LIST_LINES.answered, 'and what comes after an answer changes nothing');
  assert.equal(after(ME('C&P 2'), J(NEXT)), LIST_LINES.answeredNewer, 'he answered it, and a newer one came');
  assert.equal(after(ME('What is 5?'), J(NEXT)), LIST_LINES.newer);
  const old = J(LIST), next = J(NEXT);
  assert.equal(lineOf([old, next, ME('C&P all')], old), LIST_LINES.newer, 'an answer to the newer one is not his answer to this one');
  assert.equal(lineOf([old, next, ME('C&P 1')], next), LIST_LINES.answered);
});

test('a hold alone has words of its own, until he answers or the list is over', () => {
  assert.equal(after(ME('hold 5')), LIST_LINES.held);
  assert.equal(after(ME('Hold row 5 please'), ME('What is 2?')), LIST_LINES.held, 'a question later doesn\'t hide it');
  assert.equal(after(ME('What is 2?'), ME('hold 5')), LIST_LINES.held);
  assert.equal(after(ME('hold 5'), ME('C&P 2')), LIST_LINES.answered);
  assert.equal(after(ME('C&P 2'), ME('hold 5')), LIST_LINES.answered);
  assert.equal(after(ME('hold 5'), J(NEXT)), LIST_LINES.newer);
  assert.equal(after(ME('hold 3')), LIST_LINES.wrote, 'no row of this list');
  const list = J(LIST);
  assert.equal(lineOf([list, ME('hold 5')], list, list.at + LIST_LIFE_MS), LIST_LINES.late);
});

test('an edited list is over, whatever it says now, unless he answered it before the edit', () => {
  const edited = J(`${LIST}\nClosed.`, { editedAt: NOW });
  assert.equal(lineOf([edited], edited), LIST_LINES.changed);
  const still = J(LIST, { editedAt: NOW - 40e3 });
  assert.equal(lineOf([still], still), LIST_LINES.changed, 'it still reads as a list, and takes no answer');
  assert.equal(lineOf([still, ME('C&P all')], still), LIST_LINES.changed, 'an answer after the edit is refused');
  assert.equal(lineOf([still, J(NEXT)], still), LIST_LINES.newer);
  const later = J(LIST, { editedAt: NOW - 10e3 });
  assert.equal(lineOf([later, ME('C&P all')], later), LIST_LINES.answered, 'he answered first');
  assert.equal(listLines([J(`${LIST}\nClosed.`), J('Closed.', { editedAt: NOW })], NOW).size, 0, 'never a list, and no list any more to look at');
});

// Each of these cp_answer.py in the jarvis repo refuses or asks about, so the list may still wait.
test('"You answered" is not said of an answer that was for something else, came late, or fits no row', () => {
  const list = J(LIST), other = J('The fern build waits too.');
  const line = m => lineOf([list, other, m], list);
  assert.equal(line(ME('C&P 2')), LIST_LINES.answered);
  assert.equal(line(ME('C&P 2', { replyTo: list.id, meta: { tappedAt: NOW - 30e3 } })), LIST_LINES.answered, 'a reply to this list');
  const no = {
    'a reply to another message': ME('C&P 2', { replyTo: other.id }),
    'on a Needs you card': ME('C&P 2', { meta: { tappedAt: NOW, about: { item: 'x' } } }),
    'on a failure\'s card': ME('C&P 2', { meta: { finding: { job: 'x' } } }),
    'with Ask Jarvis': ME('C&P 2', { meta: { ref: { type: 'item', id: 'x' } } }),
    'to a story question': ME('C&P 2', { meta: { ref: { type: 'story', id: 'x' } } }),
    'a story mark': ME('C&P 2', { meta: { story: { id: 'x' } } }),
    'a mark of a kind nobody knows yet': ME('C&P 2', { meta: { fern: 1 } }),
    'late': ME('C&P 2', { meta: { tappedAt: NOW - 30e3, composedAt: NOW - 30e3 } }),
    'with a file': ME('C&P 2', { attachments: [{ id: 'f1' }] }),
    'never reached Jarvis': ME('C&P 2', { state: 'undelivered' }),
    'not with him yet': ME('C&P 2', { state: 'queued' }),
    'with him only after he had written again': ME('C&P 2', { state: 'delivered', readAfter: 900 }),
    'with a plus, which that program doesn\'t read': ME('C+P 2'),
    'a number that is not on the list': ME('C&P 4'),
    'one that is and one that is not': ME('C&P 2 4'),
    'sent before the list came': ME('C&P 2', { meta: { tappedAt: list.at - 1 } }),
    'too soon to have read it': ME('C&P 2', { at: list.at + READ_AFTER_MS - 1 }),
    'a C&P alone, of two rows': ME('C&P'),
    'a C&P alone in reply to it, of two rows': ME('C&P', { replyTo: list.id })
  };
  for (const [name, m] of Object.entries(no)) assert.equal(line(m), LIST_LINES.wrote, name);
  assert.equal(line(ME('C&P 2', { at: list.at + READ_AFTER_MS })), LIST_LINES.answered);
  assert.equal(line(ME('C&P 2', { state: 'delivered' })), LIST_LINES.answered, 'as soon as he has it');
  assert.equal(line(ME('hold 5', { state: 'queued' })), LIST_LINES.wrote, 'a hold is no surer');
  assert.equal(line(ME('C&P 2', { attachments: [], replyTo: null, meta: { about: null } })), LIST_LINES.answered, 'empty marks are none');
});

test('a C&P alone answers only a list that offers it, and only while Jarvis said nothing in between or as a reply to it', () => {
  assert.equal(afterOne(ME('C&P')), LIST_LINES.answered);
  assert.equal(afterOne(J('The fern build waits too.'), ME('C&P')), LIST_LINES.wrote, 'it may be for that');
  const one = J(ONE), number = J(LISTS.oneNumber.text);
  assert.equal(lineOf([one, J('The fern build waits too.'), ME('C&P', { replyTo: one.id })], one), LIST_LINES.answered);
  assert.equal(lineOf([number, ME('C&P')], number), LIST_LINES.wrote, 'its only row needs the number');
  assert.equal(lineOf([number, ME('C&P 3')], number), LIST_LINES.answered);
});

test('twelve hours after it came, to the millisecond', () => {
  const list = J(LIST), asked = ME('What is 5?');
  assert.equal(lineOf([list], list, list.at + LIST_LIFE_MS - 1), null);
  assert.equal(lineOf([list], list, list.at + LIST_LIFE_MS), LIST_LINES.late);
  assert.equal(lineOf([list, asked], list, list.at + LIST_LIFE_MS), LIST_LINES.late);
  assert.equal(lineOf([list, ME('C&P all')], list, list.at + LIST_LIFE_MS), LIST_LINES.answered);
});

test('what a list takes, by its own rows and last line', () => {
  assert.deepEqual(takesOf(LIST), { rows: [2, 5], bare: false, all: true });
  assert.deepEqual(takesOf(NEXT), { rows: [1, 2, 3, 4], bare: false, all: true });
  assert.deepEqual(takesOf(ONE), { rows: [3], bare: true, all: true });
  assert.deepEqual(takesOf(LISTS.numbers.text), { rows: [1, 2], bare: false, all: false });
  assert.deepEqual(takesOf(LISTS.oneNumber.text), { rows: [3], bare: false, all: false });
});

test('what is an answer: a C&P or a hold and nothing else, by the words and numbers of the list', () => {
  const two = takesOf(LIST), many = { rows: [1, 2, 3, 5], bare: false, all: true };
  for (const yes of ['C&P all', 'c&p 1 3', 'C&P 1, 3 and 5.', 'CNP all', 'C and P 2', 'Ok, C&P all but 5', 'C&P 2, hold 5 please', 'C&P #2']) assert.equal(answerIn(yes, many), 'named', yes);
  assert.equal(answerIn('Yes, C&P both. Thanks!', two), 'named');
  for (const held of ['hold 5', 'Hold row 5', 'hold 2 and 5']) assert.equal(answerIn(held, two), 'held', held);
  for (const bare of ['C&P', 'cnp', 'Ok C&P please']) { assert.equal(answerIn(bare, takesOf(ONE)), 'bare', bare); assert.equal(answerIn(bare, two), null, bare); }
  for (const no of ['', null, 'C+P all', 'c + p 2', 'What is 2?', 'C&P 2?', 'don\'t C&P 2', 'hold on', 'hold on, 2 things', 'What does C&P all do', 'C&P the fern build', 'all', '2', 'Thanks', 'C&P 4', 'C&P both', 'hold 5, C&P 2',`C&P ${'2 '.repeat(80)}`]) assert.equal(answerIn(no, many), null, String(no));
  for (const no of ['C&P all', 'C&P both']) assert.equal(answerIn(no, takesOf(LISTS.numbers.text)), null, `${no}: each row needs its number`);
  const t = performance.now();
  answerIn(`c&p ${'and not '.repeat(14)}x`, two); answerIn('ok '.repeat(39), two);
  assert.ok(performance.now() - t < 50);
});

test('the words are short and plain, and only two say that he answered', () => {
  for (const line of Object.values(LIST_LINES)) assert.ok(line.length <= 46 && line.endsWith('.'), line);
  assert.deepEqual(Object.keys(LIST_LINES).filter(k => /answered/.test(LIST_LINES[k])), ['answered', 'answeredNewer']);
  assert.equal(hasListHead(LIST), true);
  for (const no of ['Ready to land, soon', ` ${LIST}`, null]) assert.equal(hasListHead(no), false);
});

test('Chat.jsx draws it under the words, tells the thread that the message grew, and shows the end of a long list', () => {
  const jsx = readFileSync(new URL('../src/orbit/Chat.jsx', import.meta.url), 'utf8');
  assert.match(jsx, /const listOver = tried\('message', \(\) => listLines\(messages, now\), null\);/);
  assert.match(jsx, /over=\{listOver\?\.get\(row\.message\.id\) \?\? null\}/);
  assert.match(jsx, /<Markdown text=\{m\.text\}[^\n]*\n\s*\{over && <p className="o-chat-listover">\{over\}<\/p>\}/);
  assert.match(jsx, /if \(during !== null \|\| over !== null\) onGrow\(\); \}, \[during, over, onGrow\]\);/);
  assert.match(jsx, /const tall = \(whole\.current === target \|\| el\.querySelector\('\.o-chat-listover'\) !== null\) && el\.offsetHeight > /);
});
