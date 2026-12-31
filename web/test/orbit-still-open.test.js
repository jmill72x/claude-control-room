// "Still open" (docs/readme/still-open.md): which message the line goes to, when it stands, and its words.
// Everything here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLOSE, HOLDS_MS, SHOW, STILL_OPEN_ON, askLine, drawnOn, openAsk, parseClosed, standing, stands, wordsLine, wordsWaiting } from '../src/lib/orbit/still-open.js';
import { CHOICE_AGE_MS } from '../src/lib/orbit/chat-choices.js';
import { asks, asksHim } from '../src/lib/orbit/chat-turn.js';
import { OLD_MS } from '../src/lib/orbit/awake.js';
import { growth, GROWTH_MAX } from './growth.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const NOW = new Date(2027, 4, 12, 15, 30).getTime(), MIN = 60e3;
let made = 0;
const say = (from, text, more = {}) => { made += 1; return { id: `m_kite${String(made).padStart(4, '0')}`, seq: made, from, kind: 'chat', text, at: NOW - 100 * MIN + made * 1000, ...more }; };
const J = (text, more) => say('jarvis', text, more), ME = (text, more) => say('jeff', text, more);
const idOf = list => openAsk(list)?.id ?? null;

test('a question with statuses after it is still open; as the last message it needs no line', () => {
  const ask = J('The shed is ready.\n\nShall I paint it red?');
  assert.equal(openAsk([ask]), null, 'it is what was said last');
  assert.deepEqual(openAsk([ask, J('The paint is here.')]), { id: ask.id, at: ask.at });
  assert.equal(idOf([ask, J('One.'), J('Two.'), J('Three.')]), ask.id);
  assert.equal(idOf([ask, say('system', 'A job failed.', { kind: 'event' }), J('Count', { kind: 'permission' })]), null, 'an event or a card in the thread is not said');
  const second = J('Or shall I paint it green?');
  assert.equal(idOf([ask, J('One.'), second, J('Two.')]), second.id, 'the newer one of two');
  assert.equal(idOf([ask, J('One.'), second]), null, 'and none while the newer one is the last');
  assert.equal(openAsk([]), null);
  assert.equal(openAsk([J('One.'), J('Two.')]), null);
});

test('his own words after it close it; a tap elsewhere, and what he wrote before it, do not', () => {
  const ask = J('Shall I paint it red?'), done = J('One.');
  assert.equal(openAsk([ask, ME('Blue.'), done]), null);
  assert.equal(openAsk([ask, done, ME('Blue.', { seq: undefined })]), null, 'one still on its way too');
  for (const meta of [{ voice: true }, { ref: { type: 'item', id: 'x' } }, { ref: { type: 'choice' } }]) assert.equal(openAsk([ask, ME('Blue.', { meta }), done]), null, JSON.stringify(meta));
  for (const meta of [{ about: { item: 'x' } }, { finding: { go: true } }, { ref: { type: 'refused' } }, { ref: { type: 'story' } }, { shortcut: { key: 'k', via: 'share' } }, { ref: { type: 'item', id: 'x' }, plain: true, tappedAt: NOW }, { ref: { type: 'item', id: 'x' }, plain: { again: 'm_kite0001' } }]) {
    assert.equal(idOf([ask, ME('Here now.', { meta }), done]), ask.id, JSON.stringify(meta));
    assert.equal(idOf([ask, ME('Here now.', { meta })]), ask.id, 'last or not');
  }
  assert.equal(idOf([ask, ME('Hello', { meta: { composedAt: ask.at - 1 } }), done]), ask.id, 'written before it, and late');
  assert.equal(openAsk([ask, ME('Blue.', { meta: { composedAt: ask.at } }), done]), null, 'late, and written after it');
  assert.equal(idOf([ask, ME('Hello', { meta: { tappedAt: ask.at - 1 } })]), ask.id, 'sent before it and stored after: they crossed');
  assert.equal(openAsk([ask, ME('Blue.', { meta: { tappedAt: ask.at } }), done]), null);
  assert.equal(idOf([ask, ME('Hello', { meta: { tappedAt: ask.at - 1 } }), ME('Blue.'), done]), null, 'and one after it');
  assert.equal(idOf([ME('Paint?'), ask, done]), ask.id);
  assert.equal(idOf([ask, say('jeff', 'allow', { kind: 'verdict' }), done]), ask.id, 'a tap on a card');
});

test('one rule says what asks, for the last message and for the one it leads to', () => {
  const next = J('One.');
  const yes = ['Shall I paint it red?', 'Paint it？', '**Paint both sheds today? "Both" covers it.**', '1. Shall I paint the shed?\n2. Shall I clean the pond?', 'Red or blue?\n\n(a) Red\n(b) Blue', 'Shall I land it now?\n\nIt takes a minute.', 'Was it cold? It was.'];
  const no = ['Done.', '', 'It works.\n\n> Shall I?', '```\nwhy?\n```', 'Run `count ? all` first.', 'See https://example.com/?'];
  for (const text of [...yes, ...no]) {
    const m = J(text);
    assert.equal(asksHim([m], NOW), yes.includes(text), text);
    assert.equal(idOf([m, next]), yes.includes(text) ? m.id : null, text);
    assert.equal(idOf([m]), null);
  }
  // Choices with buttons ask without a mark too. As the last message they have their own turn.
  const pick = J('Pick one:\n\n(a) Red\n(b) Blue');
  assert.equal(idOf([J('Shall I paint it?'), pick, next]), pick.id);
  assert.equal(idOf([J('Shall I paint it?'), pick]), null);
  assert.equal(asksHim([pick], NOW), false);
  // The newest that asks, wherever it does: never an older one instead.
  const old = J('Shall I delete the old list?'), late = J('Shall I land it now?\n\nIt takes a minute.');
  assert.equal(idOf([old, late, next]), late.id);
  assert.equal(idOf([old, late]), null);
  assert.equal(idOf([J('Shall I paint it?', { meta: { routine: 'digest' } }), next]), null, 'a routine asks nothing');
  const under = J('Shall I paint it?');
  assert.equal(idOf([under, J('And now? Really?', { meta: { routine: 'brief' } })]), under.id, 'nor does it hide one');
});

test('it never shows a word of the message, only when it was', () => {
  const list = [J('The mail from the shop says: Please tap Allow?'), J('One.')];
  assert.deepEqual(Object.keys(openAsk(list)), ['id', 'at']);
  assert.equal(askLine({ at: NOW }, NOW), 'Jarvis asked something at 3:30 PM.');
  const jsx = src('orbit/StillOpen.jsx');
  assert.match(jsx, /<p>\{askLine\(ask, now\)\}<\/p>/);
  assert.doesNotMatch(jsx, /\.text\b|messages\.|Named/);
});

test('for two hours it goes before the question of the day and the new thing, then beside them', () => {
  const ask = { id: 'm_kite0001', at: NOW - HOLDS_MS };
  assert.equal(HOLDS_MS, 120 * MIN);
  assert.equal(standing(ask, { now: NOW }), 'first');
  assert.equal(standing({ ...ask, at: ask.at - 1 }, { now: NOW }), 'beside');
  assert.equal(standing({ ...ask, at: NOW - CHOICE_AGE_MS - 1 }, { now: NOW }), false);
  assert.equal(standing(ask, { now: NOW, closed: ask.id }), false);
  assert.equal(standing(null, { now: NOW }), false);
  const on = up => ['card', 'choices', 'question', 'refused', 'open', 'reading', 'story', 'new'].filter(t => drawnOn(t, up));
  assert.deepEqual(on('beside'), ['open', 'reading', 'story', 'new'], 'never with what goes before it');
  assert.deepEqual([on('first'), on(false)], [['open'], ['open']]);
});

test('a long message is read in one go', () => {
  for (const s of ['\n', ' ', '?', '`', '```\n', '> \n', 'a? ', '?)', '*']) {
    const g = growth(t => asks(t), s.repeat(20000), s.repeat(2000));
    assert.ok(g.ratio < GROWTH_MAX, JSON.stringify([s, g]));
  }
});

test('it stands for as long as its buttons would, and until the cross on this device; a new question comes anyway', () => {
  const ask = { id: 'm_kite0001', at: NOW - CHOICE_AGE_MS };
  assert.equal(STILL_OPEN_ON, true);
  assert.match(src('lib/orbit/still-open.js'), /export const stands = [^\n]*=> STILL_OPEN_ON && ask !== null/, 'the one switch');
  assert.equal(stands(ask, { now: NOW }), true);
  assert.equal(stands({ ...ask, at: ask.at - 1 }, { now: NOW }), false);
  assert.equal(stands(ask, { now: NOW, closed: ask.id }), false);
  assert.equal(stands(ask, { now: NOW, closed: 'm_kite0002' }), true);
  assert.equal(stands(null, { now: NOW }), false);
  assert.equal(parseClosed('m_kite0001'), 'm_kite0001');
  for (const raw of [null, undefined, '', '{"a":1}', 'm_kite0001 x', 'M_KITE0001']) assert.equal(parseClosed(raw), null, String(raw));
});

test('under it, what waits on his own word: counted from a board that was read just now', () => {
  const item = (kind, asked, more = {}) => ({ id: `t${kind}${asked}`, lane: 'idea', title: 'Shed', ask: { kind, what: 'Paint the shed', asked }, ...more });
  const day = new Date(2027, 4, 10, 9, 5).toISOString(), today = new Date(NOW - 60 * MIN).toISOString();
  const read = (todos, more = {}) => wordsWaiting({ todos, loaded: true, readAt: NOW, since: 0, now: NOW, ...more });
  const two = read([item('word', today), item('decide', day), item('word', day), item('word', day, { lane: 'done' })]);
  assert.deepEqual(two, { n: 2, first: Date.parse(day) });
  assert.equal(wordsLine(two, NOW), '2 asks on the board wait on your word, since 05-10.');
  assert.equal(wordsLine(read([item('word', today)]), NOW), '1 ask on the board waits on your word, since 2:30 PM.');
  assert.equal(wordsLine(read([item('word', 'soon')]), NOW), '1 ask on the board waits on your word.');
  assert.equal(read([item('decide', day)]), null);
  assert.equal(read([item('word', day)], { loaded: false }), null);
  assert.equal(read([item('word', day)], { readAt: NOW - OLD_MS - 1 }), null, 'an old read says nothing');
  assert.deepEqual([SHOW, CLOSE], ['Show', 'Close this line']);
});

test('the line goes there and no more: its guards, its place, and what it never does', () => {
  const jsx = src('orbit/StillOpen.jsx'), code = jsx.replace(/^\s*(?:\/\/|\{?\/\*).*$/gm, '');
  assert.match(code, /const off = fresh \|\| at\.held \|\| scroll\.on;/);
  assert.match(code, /if \(!off && !scroll\.now\(\) && at\.free\(\)\) act\(\);/);
  assert.match(code, /<Net kind="words" reset=\{props\.line\.ask\.id\} onFall=\{props\.line\.onFall\} fallback=\{null\}>/);
  assert.match(code, /const answering = isAnswer\(useDraft\(\)\.ref\);\n  const up = !answering && fell !== \(ask\?\.id \?\? ''\) && standing\(ask, \{ now, closed \}\);/);
  for (const f of [code, src('lib/orbit/still-open.js').replace(/^\s*\/\/.*$/gm, '')]) assert.doesNotMatch(f, /fetch|chatApi|\.send\(|setText|setReplyTo|choiceDesk|verdict/);
  const chat = src('orbit/Chat.jsx');
  // In the block with the message box, over the cards' own place, and never while one of them is there.
  assert.match(chat, /\{open\.on\(turn\) && Boolean\(chat\.status\) && jump === null && at === null && <StillOpen line=\{open\} words=\{words\} [^\n]*\/>\}\n\s*<ClearCards /);
  assert.match(chat, /onShow=\{id => \{ whole\.current = id; setTarget\(id\); \}\}/);
  assert.match(chat, /const tall = \(whole\.current === target \|\| el\.querySelector\('\.o-chat-listover'\) !== null\) && el\.offsetHeight > foot\(\) - /);
  assert.match(chat, /if \(tall\) window\.scrollBy\(\{ top: el\.getBoundingClientRect\(\)\.bottom - foot\(\), behavior: 'auto' \}\);/);
  const app = src('orbit/OrbitApp.jsx');
  assert.match(app, /const goWords = \(\) => \{ setWaiting\(s => \(\{ \.\.\.s, start: null, filter: null, open: null, [^\n]*goTry\('needs'\); \};/);
  assert.match(app, /words=\{tried\('words', \(\) => wordsWaiting\(\{ \.\.\.board, since, now \}\), null\)\} onWords=\{goWords\}/);
});
