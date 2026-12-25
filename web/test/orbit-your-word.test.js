// What waits on the owner's own word (board c7492856; src/lib/orbit/your-word.js): the line at the
// top of Needs you, the cards of `word` asks, and that no part of the page offers an answer for
// one. Every item is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wordLine, wordName, askedAt, NONE_RECORDED, CHECKING, NOT_READ } from '../src/lib/orbit/your-word.js';
import { waits, waitingCards, waitingView, youEvents } from '../src/lib/orbit/waiting.js';
import { answerFor, questionsOf, keptDrafts, questionText } from '../src/lib/orbit/answers.js';
import { splitAway } from '../src/lib/orbit/put-off.js';
import { runList, startRun, runView } from '../src/lib/orbit/question-run.js';
import { healCards } from '../src/lib/orbit/loops.js';
import { rowOf } from '../src/lib/orbit/headsup.js';
import { wantBox, takeBox } from '../src/orbit/chatBox.js';

const NOW = new Date(2026, 11, 22, 11, 0).getTime();
const TODAY = '2026-12-22';
const ROSTER = { agents: [{ key: 'lead', name: 'Inventlead' }] };
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const at = (d, h, m) => new Date(2026, 11, d, h, m).toISOString();
const word = (n, ask = {}, extra = {}) => ({ id: ID(n), text: 'x', title: `Garden page ${n}`, lane: 'idea', tag: 'Home', priority: 'P2', ask: { what: 'C&P the garden page.', why: 'Then it goes live.', kind: 'word', asked: at(22, 10, 28), ...ask }, ...extra });
const ask = (n, extra = {}, a = {}) => ({ id: ID(n), text: 'x', title: `Fern ${n}`, lane: 'idea', tag: 'Home', priority: 'P2', ask: { what: 'Water it?', kind: 'decide', ...a }, ...extra });
const cardsOf = (items, more = {}) => waitingCards({ items, today: TODAY, roster: ROSTER, toPushEnv: null, now: NOW, ...more });
const wait = (n, more = {}) => ({ who: 'Inventlead', run: null, tool: 'Bash', since: NOW - n * 60e3, cardSince: null, row: null, chat: true, ...more });
const restart = (state = 'proposed') => ({ proposals: [{ id: 'h1', class: 'restart', name: 'the server', state, actions: ['restart-control-room'], canAct: true, canDecline: true, merges: 2 }] });
const line = (cards, more = {}) => wordLine(cards, { loaded: true, known: true, boardAt: NOW - 5e3, knownAt: NOW - 5e3, since: NOW - 3600e3, now: NOW, ...more });
const restartProposal = () => {
  const src = readFileSync(new URL('../src/lib/orbit/loops.js', import.meta.url), 'utf8');
  return /RESTART_CLASS = '([^']+)'/.exec(src)[1];
};
const loops = state => { const l = restart(state); l.proposals[0].class = restartProposal(); return l; };

// ---- the line ----

test('one C&P: what it is and when he was asked, and a tap goes to its card', () => {
  const l = line(cardsOf([ask(1), word(2)]));
  assert.deepEqual(l, { text: 'Waiting on your word: 1 C&P, asked 10:28 AM', none: false, to: { key: `item:${ID(2)}` } });
});

test('nothing on record: it says that nothing is recorded, never that nothing waits', () => {
  assert.deepEqual(line(cardsOf([ask(1), word(2, {}, { lane: 'done' })])), { text: NONE_RECORDED, none: true, to: null });
  assert.equal(NONE_RECORDED, 'Nothing is recorded as waiting on your word.');
  const empty = waitingView(cardsOf([], { toPushEnv: { status: 'ok', data: { repos: [] } } }));
  for (const t of [empty.empty, waitingView(cardsOf([])).empty, waitingView(cardsOf([]), { filter: 'word' }).empty]) assert.doesNotMatch(t, /^Nothing( on the board)? is waiting/);
});

test('not read yet, or not readable: it says so, and never that nothing is recorded', () => {
  const none = cardsOf([]);
  assert.equal(line(none, { loaded: false }).text, CHECKING);
  assert.equal(line(none, { loaded: false, error: true }).text, NOT_READ);
  assert.equal(line(none, { known: false }).text, CHECKING, 'the approval cards are not known yet');
  const card = cardsOf([], { approvalWaits: [wait(3)] });
  assert.equal(line(card, { loaded: false }).text, 'Waiting on your word: 1 approval card. Checking the board…');
  assert.equal(line(card, { loaded: false, error: true }).text, "Waiting on your word: 1 approval card. The board couldn't be read");
  // A save that failed leaves the board as read.
  assert.equal(line(none, { error: true }).text, NONE_RECORDED);
});

const MIN = 60e3;
test('an old read is said with its time, in place of "nothing" and beside a count, and a new one ends it', () => {
  const none = cardsOf([]), one = cardsOf([word(1)]);
  const old = { boardAt: NOW - 12 * MIN };
  assert.equal(line(none, old).text, "What waits on your word isn't known: the board was last read 10:48 AM.");
  assert.equal(line(none, { knownAt: NOW - 4 * MIN }).text, "What waits on your word isn't known: the approval cards were last read 10:56 AM.");
  assert.equal(line(none, { ...old, knownAt: NOW - 24 * 60 * MIN }).text, "What waits on your word isn't known: the board and the approval cards were last read 11:00 AM yesterday.");
  assert.equal(line(one, old).text, 'Waiting on your word: 1 C&P, asked 10:28 AM. The board was last read 10:48 AM, so this may have changed');
  assert.deepEqual(line(one, old).to, line(one).to, 'the tap goes where it went');
  // One missed read is no news; a few minutes without one is.
  for (const at of [{ boardAt: NOW - 3 * MIN }, { knownAt: NOW - 3 * MIN }, { boardAt: NOW + 5e3 }]) assert.equal(line(none, at).text, NONE_RECORDED);
  assert.notEqual(line(none, { boardAt: NOW - 3 * MIN - 1 }).text, NONE_RECORDED);
  // A time nobody gave, or one far ahead (a clock set back), is not a good read.
  for (const boardAt of [undefined, null, NaN]) assert.equal(line(none, { boardAt }).text, CHECKING);
  assert.notEqual(line(none, { boardAt: NOW + 60 * MIN }).text, NONE_RECORDED);
});

test('a page that has just come back says it is checking: not the old claim, and no alarm', () => {
  const none = cardsOf([]), one = cardsOf([word(1)]);
  const slept = { boardAt: NOW - 480 * MIN, knownAt: NOW - 480 * MIN };
  for (const back of [0, 29e3]) {
    assert.equal(line(none, { ...slept, since: NOW - back }).text, CHECKING);
    assert.equal(line(one, { ...slept, since: NOW - back }).text, 'Waiting on your word: 1 C&P, asked 10:28 AM. Checking again…');
  }
  assert.match(line(none, { ...slept, since: NOW - 30e3 }).text, /isn't known/, 'with nothing read by then it says so');
  assert.equal(line(none, { knownAt: slept.knownAt, since: NOW }).text, CHECKING, 'half of it read');
  assert.equal(line(none, { since: NOW }).text, NONE_RECORDED, 'both read');
});

test('several: the approval cards first, then the update card, then each kind, with the first time asked', () => {
  const items = [word(1), word(2, { asked: at(22, 9, 5) }), word(3, { what: 'Restart the little box.', asked: at(22, 10, 50) }), word(4, { what: 'Delete the old scans.' }), word(5, { what: 'Take it live', asked: undefined }, { title: 'Release the fern list' })];
  const cards = cardsOf(items, { approvalWaits: [wait(9), wait(4)], loops: loops() });
  const l = line(cards);
  assert.equal(l.text, 'Waiting on your word: 2 approval cards, 1 update card, 2 C&Ps, 1 go-ahead, 1 restart and 1 release, the first asked 9:05 AM');
  assert.equal(l.to.key, cards.alerts[0].key);
  assert.deepEqual(line(cardsOf(items, { loops: loops() })).to, { key: 'heal:h1' });
  assert.deepEqual(line(cardsOf(items)).to, { key: `item:${ID(2)}` }, 'the longest asked');
  // The open approval card stands above the list, and one the chat holds behind it still counts.
  assert.match(line(cardsOf([], { openCard: 1, approvalWaits: [wait(4)] })).text, /2 approval cards$/);
  assert.deepEqual(line(cardsOf(items, { openCard: 1 })).to, { approval: true });
  assert.match(line(cardsOf([], { stillOpen: true })).text, /1 approval card$/);
});

test('a restart he has tapped, a missed run and a card he has answered do not count', () => {
  for (const state of ['acting', 'restarting']) assert.equal(line(cardsOf([], { loops: loops(state) })).text, NONE_RECORDED, state);
  assert.equal(healCards(loops('proposed'), NOW)[0].restart, true);
  assert.equal(line(cardsOf([], { loops: { proposals: [{ id: 'h2', class: 'missed', name: 'fern job', actions: ['rerun-job'], canAct: true }] } })).text, NONE_RECORDED);
  assert.equal(line(cardsOf([], { approvalWaits: [wait(1, { answer: { state: 'sent' } })] })).text, NONE_RECORDED);
});

test('an ask is named by the word it begins with, never by one in the middle', () => {
  const named = (what, title = 'Fern') => wordName({ what, title });
  assert.equal(named('C&P: the fern list'), 'C&P');
  assert.equal(named('c & p both'), 'C&P');
  assert.equal(named('Put it live', 'C&P the fern list'), 'C&P');
  assert.equal(named('Restart the box'), 'restart');
  // Two things that never share a name (NEXT §206).
  assert.deepEqual([named('Update JarvisOS'), named('Restart JarvisOS tonight'), named('Restart the Jarvis OS server'), named('Restart Jarvis'), named('Update the fern list')], ['JarvisOS update', 'JarvisOS restart', 'JarvisOS restart', 'Jarvis restart', 'go-ahead']);
  assert.equal(named('Release the fern list'), 'release');
  assert.equal(named('Nothing to C&P here, only delete the scans'), 'go-ahead');
  assert.equal(named('Restarting is not needed'), 'go-ahead');
});

test('the time he was asked, today and before', () => {
  assert.equal(askedAt(at(22, 10, 28), NOW), '10:28 AM');
  assert.equal(askedAt(at(21, 23, 5), NOW), '11:05 PM yesterday');
  assert.equal(askedAt(at(20, 9, 0), NOW), '9:00 AM on Sun 12-20');
  for (const v of [undefined, null, '', 'soon', 7]) assert.equal(askedAt(v, NOW), null);
  assert.equal(line(cardsOf([word(1, { asked: null })])).text, 'Waiting on your word: 1 C&P');
});

// ---- the card ----

test('its card says what he would approve, what happens next and when, and offers no answer', () => {
  const t = word(1);
  assert.equal(waits(t), true);
  const [c] = cardsOf([t]).word;
  assert.deepEqual([c.word, c.chip, c.what, c.why, c.sub], [true, 'Your word', 'C&P the garden page.', 'Then it goes live.', 'Asked 10:28 AM']);
  assert.equal('answer' in c || 'later' in c || 'alert' in c && c.alert, false);
  // Words that look like choices make none either.
  for (const what of ['C&P?', 'Pick: (a) push or (b) wait']) assert.equal(answerFor(word(1, { what })), null);
  assert.deepEqual(questionsOf([t]), {});
  const soon = cardsOf([word(1, {}, { due: TODAY })]).word[0];
  assert.deepEqual([soon.chip, soon.look], ['Your word · Today', 'hot']);
  // The answer box needs `answer`, the steps, Done and Not now with it: the panel draws none.
  const jsx = readFileSync(new URL('../src/orbit/Waiting.jsx', import.meta.url), 'utf8');
  assert.match(jsx, /\{card\.answer && answers && <AnswerBox/);
  assert.match(jsx, /\{card\.itemId !== null && !card\.word && \(/, 'no Open on the board beside Open Chat');
});

test('it is counted once, has its own tile while there is one, and is never behind Show all or a place', () => {
  const many = Array.from({ length: 12 }, (_, i) => ask(i + 20, { due: '2026-12-24' }));
  const cards = cardsOf([...many, ask(1, { priority: 'P0' }), word(2, { where: 'here' }), ask(3, {}, { where: 'mini' })]);
  const all = waitingView(cards);
  assert.equal(all.total, 15);
  assert.equal(all.tiles.reduce((n, t) => n + (t.n ?? 0), 0), 15, 'the tiles add up to the count');
  assert.deepEqual(all.shown.slice(0, 2).map(c => c.itemId), [ID(1), ID(2)], 'after a P0, before the rest');
  assert.equal(all.tiles[0].label, 'Your word');
  const own = waitingView(cards, { filter: 'word' });
  assert.deepEqual([own.shown.map(c => c.itemId), own.showing], [[ID(2)], 'Showing 1 waiting on your word. Tap the tile again for all 15.']);
  assert.deepEqual(waitingView(cards, { filter: 'place:mini' }).elsewhere.map(c => c.itemId), [ID(1), ID(2)]);
  assert.deepEqual(waitingView(cards, { filter: 'place:here' }).shown.map(c => c.itemId), [ID(2)]);
  assert.equal(waitingView(cardsOf(many)).tiles.some(t => t.id === 'word'), false);
  assert.deepEqual(waitingView(cardsOf([ask(1), word(2)]), { filter: 'decide' }).shown.map(c => c.itemId), [ID(1)]);
});

test('the longest asked comes first, and one with no time last', () => {
  assert.deepEqual(cardsOf([word(1, { asked: undefined }), word(2), word(3, { asked: at(21, 9, 0) })]).word.map(c => c.itemId), [ID(3), ID(2), ID(1)]);
});

test('with a day and a time it is on Next 24 hours, as any ask', () => {
  assert.equal(youEvents([word(1, { time: '16:00' }, { due: TODAY })], NOW).length, 1);
});

// ---- nothing else on the page answers it ----

const desk = (more = {}) => ({ can: true, online: true, answers: {}, steps: {}, prints: {}, drafts: {}, titles: {}, notes: {}, busy: {}, held: {}, reworded: {}, again: {}, hidden: {}, away: null, outcomes: null, ...more });

test('one at a time leaves it out of the run and its counts, and the end says where it is answered', () => {
  const cards = cardsOf([ask(1), ask(2), word(3), word(4)]);
  const list = runList(cards, { answers: desk(), now: NOW });
  assert.deepEqual([list.open.map(c => c.itemId), list.boxless, list.words], [[ID(1), ID(2)], 0, 2]);
  const run = startRun(null, list.open);
  assert.equal(runView(run, cards, { ...list, answers: desk(), now: NOW }).where, '1 of 2');
  const end = open => runView({ ...run, current: null }, cards, { ...list, open, answers: desk(), now: NOW }).still;
  assert.equal(end(list.open), '2 are still open. 2 more wait on your own words, in Chat.');
  assert.equal(end([]), '2 wait on your own words, in Chat.');
  const none = runList(cardsOf([ask(1)]), { answers: desk(), now: NOW });
  assert.equal(runView({ ...run, current: null }, cardsOf([ask(1)]), { ...none, open: [], answers: desk(), now: NOW }).still, 'Nothing is open now.');
});

test('a question that becomes one while it is on the screen goes, and the words say what it waits on', () => {
  const before = cardsOf([ask(1), ask(2)]);
  const run = startRun(null, runList(before, { answers: desk(), now: NOW }).open);
  const after = cardsOf([word(1), ask(2)]);
  const v = runView(run, after, { ...runList(after, { answers: desk(), now: NOW }), answers: desk({ drafts: { [ID(1)]: 'Go for it' } }), now: NOW });
  assert.deepEqual([v.phase, v.card], ['gone', null]);
  assert.equal(v.gone, 'This item now waits on your own words, in Chat. Its card is in Needs you. Your answer to it was not sent. What you typed is kept in Needs you.');
  // And the panel keeps what he typed in sight, since the new card has no box for it.
  assert.equal(keptDrafts(desk({ drafts: { [ID(1)]: 'Go for it' } }), [...after.due, ...after.decide].map(c => c.itemId)).length, 1);
});

test('one that he had put off as a question is back at once, before the server has said so', () => {
  const was = ask(1), t = word(1);
  const away = { today: TODAY, days: 14, items: { [ID(1)]: { shown: 'a'.repeat(64), until: '2026-12-24', back: NOW + 86400e3, due: '', priority: 'P2' } } };
  assert.equal(splitAway([was], desk({ away }), questionText, NOW).away.length, 1);
  assert.deepEqual(splitAway([t], desk({ away }), questionText, NOW), { here: [t], away: [] });
});

test('Heads up names it as his word', () => {
  const row = kind => rowOf({ id: 'x1', rule: 'ask', item: ID(1), priority: 'P2', kind, days: 4 }, { now: NOW }).line;
  assert.deepEqual([row('word'), row('do')], ['an ask (your word) waiting 4 days · P2', 'an ask (do) waiting 4 days · P2']);
});

// ---- Open Chat ----

test('Open Chat puts the cursor in the message box, once and at once, and no words in it', () => {
  assert.equal(takeBox(0), false);
  wantBox(1000);
  assert.equal(takeBox(1500), true);
  assert.equal(takeBox(1501), false);
  wantBox(1000);
  assert.equal(takeBox(4000), false, 'one made for another tab moves nothing later');
  const jsx = readFileSync(new URL('../src/orbit/YourWord.jsx', import.meta.url), 'utf8');
  assert.equal(jsx.match(/href="#chat"/g).length, 1);
  assert.equal(jsx.match(/<button/g).length, 1, 'the line itself is the only button; the card has a link to the chat');
});
