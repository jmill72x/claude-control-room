// A card that refuses itself (single-pane build 26, NEXT §180), the page's half: what a waiting
// card says, what it says after, the line in Needs you, and the words of Before bed and Stepping
// out with the rule on and off. Every name, id, command and time is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyEdit, eventLine, mergeFresh, permissionView, refusesLine, expiredLine, notHereLine, NOT_HERE_LABEL, sentLine, cardGone, effectiveStatus, REFUSED_CARD_MS } from '../src/lib/orbit/chat.js';
import { NO_CARD, CLOSED_HOLD_MS, NO_WORD_MS, CARD_POLL_MS, applyAnswer, applyStatus, homeCard, cardPollDelay, createHomeCard } from '../src/lib/orbit/home-card.js';
import { ASK_AGAIN_NOTE, CLEAR_FROM, NO_LINE, REFUSED_IN_CHAT, askedLine, canClear, clearWords, lineAnswered, withoutAnswered, readRefused, refusedInChat, refusedView, rowRefused, tapProblem } from '../src/lib/orbit/refused.js';
import { messageWritten } from '../src/lib/orbit/net.js';
import { keptScroll } from '../src/lib/orbit/cards-kept.js';
import { approvalNote, liveRows, okWaits, refusesWords } from '../src/lib/orbit/live.js';
import { okCard } from '../src/lib/orbit/waiting.js';
import { beforeBedView, bedNight } from '../src/lib/orbit/before-bed.js';
import { outView } from '../src/lib/orbit/stepping-out.js';
import { POLL_MS } from '../src/lib/orbit/unseen.js';

const MIN = 60e3, HOUR = 60 * MIN;
const T0 = new Date(2026, 11, 14, 1, 58).getTime(), OVER = T0 + 15 * MIN;
const LEAD = 'Inventlead';
const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const card = (extra = {}) => ({
  requestId: 'ozbmq', tool: 'Bash', description: 'Count', inputPreview: '{"command":"count-things"}', fields: [['command', 'count-things']], exact: null, state: 'open',
  canAllow: true, denyOnly: [], openedAt: T0, relayedAt: T0, expiresAt: OVER - MIN, refusesAt: OVER, ...extra
});
const line = (extra = {}) => ({ id: 'ozbmq', relayedAt: T0, refusedAt: OVER, minutes: 15, tool: 'Bash', run: null, tapped: null, as: 'sure', ...extra });
const status = (p, extra = {}) => ({ openPermission: p, openPermissions: p ? 1 : 0, approvals: { mode: 'on', denyOnlyUntil: null }, device: { name: 'A phone', approver: true }, ...extra });
const said = (l, now = OVER + HOUR) => refusedView(readRefused(Array.isArray(l) ? l : [l]), now);

// ---- a waiting card ----

test('a waiting card says when it refuses itself, and until when it is answered here; no other card does', () => {
  assert.equal(refusesLine(card(), T0), 'Refuses itself at 2:13 AM. You can answer it here until 2:12 AM.');
  assert.equal(refusesLine(card({ refusesAt: undefined }), T0), null);
  assert.equal(refusesLine(card(), OVER), null);
});

test('no page offers Allow from the last minute on, whatever it had drawn: a sleeping phone, a card drawn again', () => {
  const may = { approver: true, approvals: { mode: 'on', denyOnlyUntil: null } };
  assert.equal(permissionView(card(), OVER - MIN - 1, may).canAllow, true);
  for (const now of [OVER - MIN, OVER, OVER + HOUR]) {
    const p = permissionView(card(), now, may);
    assert.deepEqual([p.view, p.canAllow], ['expired', false]);
  }
  const p = permissionView(card({ state: 'refused', refusedAt: OVER }), T0, may);
  assert.deepEqual([p.view, p.state, p.canAllow], ['closed', 'refused', false], 'even by a clock that is behind');
  assert.equal(effectiveStatus({ state: 'waiting on you' }, new Map([['ozbmq', card({ state: 'refused', refusedAt: OVER })]]), T0).state, 'online');
});

test('past its time and before the word: never called refused by this clock', () => {
  assert.equal(expiredLine(card(), OVER - 1), 'Too late to answer here. It refuses itself at 2:13 AM, and nothing in it runs then. Until then you can answer it in the terminal at the Mac mini.');
  assert.equal(expiredLine(card(), OVER), 'Its time was up at 2:13 AM. No word has come yet that it was refused.');
  // A card that never refuses itself keeps its words, to the letter.
  assert.equal(expiredLine(card({ refusesAt: undefined, expiresAt: T0 + 12 * HOUR }), OVER), 'This page could answer it for 12 hours. If Jarvis is still waiting on it, answer in the terminal at the Mac mini.');
  assert.match(expiredLine(card({ ended: 'channel' }), OVER), /its channel ended/);
});

test('a card that came too late to be answered here: the Claude app, or its own end and Ask me again; never the terminal, and no end it doesn\'t have', () => {
  const late = permissionView(card({ state: 'late' }), T0, { approver: true, approvals: { mode: 'on', denyOnlyUntil: null } });
  assert.deepEqual([late.view, late.state, late.canAllow], ['terminal', 'late', false]);
  assert.equal(notHereLine(late, OVER - 1), 'Answer it in the Claude app, or wait: it refuses itself at 2:13 AM, and Ask me again then brings a new card if the step is still needed.');
  assert.equal(notHereLine(late, OVER), 'Its time was up at 2:13 AM. No word has come yet that it was refused.');
  // With no such rule it waits for good: nothing refuses it, so nothing says that waiting helps. `expiresAt` is the page's window and no end.
  for (const refusesAt of [undefined, null, NaN]) for (const now of [T0, OVER + 24 * HOUR]) assert.equal(notHereLine({ ...late, refusesAt }, now), 'Answer it in the Claude app.');
  assert.equal(notHereLine({ ...late, state: 'repeat' }, T0), 'This request repeats an earlier one. Answer it in the Claude app, or wait: it refuses itself at 2:13 AM, and Ask me again then brings a new card if the step is still needed.');
  assert.deepEqual(NOT_HERE_LABEL, { late: 'Too late to answer here', repeat: 'Answer it in the Claude app' });
  const jsx = src('orbit/Chat.jsx');
  assert.match(jsx, /terminal: NOT_HERE_LABEL\[p\.state\]/);
  assert.match(jsx, /\{p\.view === 'terminal' && \(\s*<div className="o-chat-card-expired-note">\s*<span>\{notHereLine\(p, now\)\}<\/span>/);
  assert.doesNotMatch(jsx, /answered at the terminal\.<|'Answer at the terminal'/);
  // The button it names is called that, in Chat and in Needs you.
  assert.match(src('orbit/RefusedCards.jsx'), /'Ask me again'/);
});

test('the closed card says it, how sure it is, and that a late tap allowed nothing', () => {
  const over = extra => sentLine(card({ state: 'refused', refusedAt: OVER, refusedAs: 'unless', ...extra }));
  assert.equal(over({}), 'It refused itself at 2:13 AM. Nothing in it ran, unless you had already answered it in the Claude app or at the Mac mini.');
  assert.equal(over({ refusedAs: 'sure' }), 'It refused itself at 2:13 AM. Nothing in it ran.');
  assert.equal(over({ refusedAs: 'other' }), 'Jarvis\'s channel refused it at 2:13 AM. Nothing in it ran, unless you had already answered it in the Claude app or at the Mac mini.');
  assert.equal(over({ tapped: 'allow' }), 'It refused itself at 2:13 AM. Your Allow came too late. Nothing in it ran, unless you had already answered it in the Claude app or at the Mac mini.');
  assert.equal(over({ tapped: 'allow', refusedAs: 'sure' }), 'It refused itself at 2:13 AM. Your Allow came too late. Nothing in it ran.');
  assert.equal(over({ tapped: 'deny' }), 'It refused itself at 2:13 AM. Your Deny came after that. Nothing in it ran, unless you had already answered it in the Claude app or at the Mac mini.');
  assert.equal(over({ refusedAs: 'open' }), 'It refused itself at 2:13 AM, but its call still looks open: it is running, or still waiting for your answer in the Claude app or at the Mac mini.');
  const p = permissionView(card({ state: 'refused', refusedAt: OVER }), OVER);
  assert.deepEqual([cardGone(p, OVER + REFUSED_CARD_MS - 1), cardGone(p, OVER + REFUSED_CARD_MS)], [false, true]);
});

test('Chat.jsx names it, and an answer still on its way back never draws over it', () => {
  assert.match(src('orbit/Chat.jsx'), /p\.state === 'refused' \? 'Refused itself'/);
  assert.match(src('orbit/Chat.jsx'), /\{refusesLine\(p, now\) && <p/);
  assert.match(src('orbit/useChat.js'), /return p && p\.state !== 'refused' \? upsertPermission\(map, \{ \.\.\.p, state: r\.state/);
});

// ---- the Overview's card ----

test('refused while it is on the Overview: the card goes, no "no longer lists", and its line stands there', () => {
  const s = applyStatus(applyStatus(NO_CARD, status(card(), { cardLimit: 15 * MIN }), T0), status(null, { refused: [line()], cardLimit: 15 * MIN }), OVER + 1000);
  assert.deepEqual([homeCard(s, OVER + 1000), s.refused.map(r => r.id), s.cardLimit], [null, ['ozbmq'], 15 * MIN]);
  // Another of the same id, from another time, is another card.
  const other = applyStatus(applyStatus(NO_CARD, status(card({ relayedAt: T0 + HOUR, expiresAt: T0 + 2 * HOUR })), T0 + HOUR), status(card({ relayedAt: T0 + HOUR, expiresAt: T0 + 2 * HOUR }), { refused: [line()] }), T0 + HOUR + 1);
  assert.equal(homeCard(other, T0 + HOUR + 2).live, true);
  // The next card comes up in its place, anew, so it takes no tap for its first second.
  const next = applyStatus(applyStatus(NO_CARD, status(card()), T0), status(card({ requestId: 'ozbmr', relayedAt: T0 + MIN }), { refused: [line()] }), OVER + 5);
  assert.deepEqual([homeCard(next, OVER - MIN - 1).id, next.shownAt], ['ozbmr', OVER + 5]);
});

test('refused while it could still be answered here (a clock that is behind): the next card never comes up under a finger', () => {
  const now = OVER - MIN - 5e3; // this device's clock
  const next = card({ requestId: 'ozbmr', relayedAt: T0 + MIN, expiresAt: OVER + MIN, refusesAt: OVER + 2 * MIN });
  const shown = applyStatus(NO_CARD, status(card()), T0);
  let s = applyStatus(shown, status(next, { refused: [line({ as: 'unless' })] }), now);
  assert.deepEqual([homeCard(s, now).id, homeCard(s, now).live, homeCard(s, now).p.state], ['ozbmq', false, 'refused']);
  s = applyStatus(s, status(next, { refused: [line({ as: 'unless' })] }), now + CLOSED_HOLD_MS - 1);
  assert.equal(homeCard(s, now + CLOSED_HOLD_MS - 1).id, 'ozbmq');
  const later = applyStatus(s, status(next, { refused: [line()] }), now + CLOSED_HOLD_MS);
  assert.deepEqual([homeCard(later, now + CLOSED_HOLD_MS).id, later.shownAt], ['ozbmr', now + CLOSED_HOLD_MS]);
  // Its line tapped away on another device meanwhile, and no other card: nothing is left of it.
  assert.equal(applyStatus(s, status(null), now + 5e3).card, null);
});

test('an answer that went just before: the line takes over from "Allow sent"', () => {
  const sent = applyAnswer(applyStatus(NO_CARD, status(card()), T0), 'ozbmq', { state: 'allowed', answeredAt: OVER - MIN - 1 }, OVER - MIN - 1);
  assert.equal(homeCard(sent, OVER).p.state, 'allowed');
  assert.equal(homeCard(applyStatus(sent, status(null, { refused: [line({ tapped: 'allow' })] }), OVER + 5), OVER + 5), null);
});

test('no word at all: the card goes a while after its time, and one that never refuses itself stays as before', () => {
  const s = applyStatus(applyStatus(NO_CARD, status(card()), T0), status(null), OVER - 30e3);
  assert.equal(homeCard(s, OVER + NO_WORD_MS - 1).p.view, 'expired');
  assert.equal(homeCard(s, OVER + NO_WORD_MS), null);
  const old = applyStatus(NO_CARD, status(card({ refusesAt: undefined })), T0);
  assert.equal(homeCard(old, OVER + 5 * HOUR).p.view, 'expired');
});

test('it asks every 5 s from the last minute until the word, and then as often as before', () => {
  const s = { ...applyStatus(NO_CARD, status(card()), T0), open: 0 };
  assert.equal(cardPollDelay(s, [], OVER - 10), CARD_POLL_MS);
  assert.equal(cardPollDelay(s, [], OVER + NO_WORD_MS), POLL_MS);
  assert.equal(cardPollDelay({ ...s, card: null }, [{ since: T0, chat: false, refusesAt: OVER }], OVER), CARD_POLL_MS);
  assert.equal(cardPollDelay({ ...s, card: null }, [{ since: T0, chat: false }], OVER), POLL_MS);
});

test('a tap on Allow that comes back "too late": the card is read again and is refused', async () => {
  let now = T0, answer = status(card());
  const err = Object.assign(new Error('too late: this card has refused itself, and this tap allowed nothing'), { status: 409, body: {} });
  const timers = [];
  const ctl = createHomeCard({ api: { pairStatus: async () => ({ state: 'paired' }), chatStatus: async () => answer, answerPermission: async () => { throw err; } }, hash: async () => 'h', clock: () => now, setTimer: (fn, ms) => timers.push({ fn, ms }), clearTimer: () => {} });
  ctl.start();
  await new Promise(r => setImmediate(r));
  now = OVER - MIN - 1;
  answer = status(null, { refused: [line()] });
  assert.deepEqual(await ctl.verdict('ozbmq', 'allow', 'copy'), { ok: false, error: err.message });
  now = OVER;
  ctl.again();
  await new Promise(r => setImmediate(r));
  assert.deepEqual([ctl.state().card, ctl.state().refused.length], [null, 1]);
  assert.deepEqual(await ctl.verdict('ozbmq', 'allow', 'copy'), { ok: false, error: 'this request is no longer on the page' });
});

// ---- the line ----

test('the line: the spec\'s words when it is sure, and what it can\'t know when it is not', () => {
  assert.equal(said(line()).title, 'A card refused itself at 2:13 AM. Nothing in it ran.');
  assert.equal(said(line({ as: 'unless' })).title, 'A card refused itself at 2:13 AM. Nothing in it ran, unless you had already answered it in the Claude app or at the Mac mini.');
  assert.equal(said(line({ as: 'never heard of' })).title, said(line({ as: 'unless' })).title);
  assert.equal(said(line({ tapped: 'allow', as: 'unless' })).title, 'Your Allow came too late: the card had refused itself at 2:13 AM. Nothing in it ran, unless you had already answered it in the Claude app or at the Mac mini.');
  assert.equal(said(line({ tapped: 'allow' })).title, 'Your Allow came too late: the card had refused itself at 2:13 AM. Nothing in it ran.');
  assert.equal(said(line({ tapped: 'deny', as: 'unless' })).title, 'A card refused itself at 2:13 AM, before your Deny reached it. Nothing in it ran, unless you had already answered it in the Claude app or at the Mac mini.');
  assert.equal(said(line({ tapped: 'deny' })).title, 'A card refused itself at 2:13 AM, before your Deny reached it. Nothing in it ran.');
  const restart = said(line({ as: 'restart' })).title;
  assert.equal(restart, 'A card ran out of time at 2:13 AM, after Jarvis\'s channel had restarted. If it was still open, it was refused, and nothing in it ran.');
  assert.doesNotMatch(restart, /refused itself/);
  assert.doesNotMatch(said(line({ as: 'other' })).title, /refused itself/);
  assert.deepEqual(said(line({ run: 'Quill' })).rows.map(r => r.text), ['Bash, for Quill. Asked at 1:58 AM, and nobody answered in 15 minutes.']);
  assert.deepEqual(said(line({ tool: null })).rows.map(r => r.text), ['An approval card. Asked at 1:58 AM, and nobody answered in 15 minutes.']);
  assert.equal(said(line(), OVER + 48 * HOUR).title, 'A card refused itself at 2:13 AM on Mon, Dec 14. Nothing in it ran.');
  assert.equal(said([]), null);
  assert.deepEqual(readRefused(undefined), []);
  assert.deepEqual(readRefused([null, { id: 'x' }, { id: 'x', relayedAt: 'a', refusedAt: 1 }]), []);
});

test('the request\'s own row in the thread: that it refused itself and when, as sure as it is; a row without the field reads as it always did', () => {
  const row = (refused, extra = {}) => ({ seq: 4, id: 'm_request01', at: T0, from: 'jarvis', kind: 'permission', text: 'Count the invented things', meta: { tool: 'Bash' }, ...(refused === undefined ? {} : { refused }), ...extra });
  assert.equal(rowRefused(row({ at: OVER, as: 'sure' })), 'Refused itself at 2:13 AM. Nothing in it ran.');
  assert.equal(rowRefused(row({ at: OVER, as: 'unless' })), 'Refused itself at 2:13 AM. Nothing in it ran, unless it was answered in the Claude app or at the Mac mini.');
  assert.equal(rowRefused(row({ at: OVER, as: 'other' })), "Refused by Jarvis's channel at 2:13 AM, which didn't say why. Nothing in it ran, unless it was answered in the Claude app or at the Mac mini.");
  // Asked on one day and refused on the next: the row's own time has no day, so this one says it.
  assert.match(rowRefused(row({ at: OVER, as: 'sure' }, { at: T0 - 3 * HOUR })), /^Refused itself at 2:13 AM on \S.*\. Nothing in it ran\.$/);
  // Never called refused: an old row, one whose call still looked open, and anything that can't be read.
  for (const none of [undefined, null, {}, true, 'sure', { as: 'sure' }, { at: 'x', as: 'sure' }, { at: OVER }, { at: OVER, as: 'open' }, { at: OVER, as: 'toString' }]) {
    assert.equal(rowRefused(row(none)), null, JSON.stringify(none));
    assert.deepEqual(eventLine(row(none)), { text: 'Count the invented things', off: false, note: null });
  }
  for (const none of [null, undefined, {}]) assert.equal(rowRefused(none), null);
  assert.equal(eventLine(row({ at: OVER, as: 'sure' })).note, 'Refused itself at 2:13 AM. Nothing in it ran.');
  // An event's words can't draw it, and the plain bubble of a row that can't be drawn has it too.
  assert.equal(eventLine({ kind: 'event', at: T0, text: 'x', refused: { at: OVER, as: 'sure' } }).note, null);
  assert.deepEqual(messageWritten(row({ at: OVER, as: 'sure' })).marks, ['Refused itself at 2:13 AM. Nothing in it ran.']);
  // It comes to an open page as an edit of that row, and a page read again never takes it off.
  const list = [row(), row(undefined, { seq: 5, id: 'm_request02' })], end = { at: OVER, as: 'unless' };
  const next = applyEdit(list, { ...row(end), editedAt: null });
  assert.deepEqual([next[0].refused, 'refused' in next[1]], [end, false]);
  assert.deepEqual(applyEdit(next, row({ at: OVER, as: 'sure' }))[0].refused, { at: OVER, as: 'sure' });
  assert.ok(!('refused' in applyEdit(list, row())[0]));
  assert.deepEqual(mergeFresh(list, [row(end)])[0].refused, end);
  assert.deepEqual(mergeFresh(next, [row()])[0].refused, end, 'one that was on its way as the word came');
  assert.deepEqual(mergeFresh(next, [row({ at: OVER, as: 'open' })])[0].refused, { at: OVER, as: 'open' });
  const jsx = src('orbit/Chat.jsx');
  assert.ok(jsx.includes("{m.text}</span><time className=\"o-mono\">{hhmm(m.at)}</time>{eventLine(m).note && <span className=\"o-chat-ended\">{eventLine(m).note}</span>}</li>;"), 'after the time it was asked');
  assert.match(src('orbit/orbit.css'), /\.o-chat-ended \{ flex: 0 0 100%; \}/, 'on a line of its own, so the two times do not stand side by side');
});

test('several: one line, each named, and a tap answers for exactly those', () => {
  const two = said([line({ id: 'ozbmr', relayedAt: T0 + 5 * MIN, refusedAt: OVER + 5 * MIN, run: 'Quill', as: 'unless' }), line()]);
  assert.equal(two.title, '2 cards refused themselves, the last at 2:18 AM. Nothing in them ran, unless you had already answered one in the Claude app or at the Mac mini.');
  assert.deepEqual(two.rows.map(r => r.text), ['2:18 AM: Bash, for Quill. Asked at 2:03 AM, and nobody answered in 15 minutes.', '2:13 AM: Bash. Asked at 1:58 AM, and nobody answered in 15 minutes.']);
  assert.deepEqual(two.cards, [{ id: 'ozbmq', relayedAt: T0 }, { id: 'ozbmr', relayedAt: T0 + 5 * MIN }]);
  const mixed = said([line(), line({ id: 'ozbmr', as: 'restart' })]);
  assert.equal(mixed.title, '2 cards ended without your answer, the last at 2:13 AM.');
  assert.match(mixed.rows[0].text, /^A card ran out of time/);
});

test('Ask me again is never called an OK, and a tap that failed says so', () => {
  assert.match(ASK_AGAIN_NOTE, /It is not an OK/);
  for (const words of [ASK_AGAIN_NOTE, askedLine(true), askedLine(false)]) assert.doesNotMatch(words, /allow|approv/i);
  assert.match(askedLine(false), /offline/);
  assert.match(tapProblem({ status: 409, body: { over: true } }), /already/);
  assert.match(tapProblem({ status: 409, body: { stale: true } }), /Tap again/);
  assert.match(tapProblem({ status: 404 }), /Update JarvisOS first/);
  assert.match(tapProblem(new Error('Failed to fetch')), /Failed to fetch/);
  const jsx = src('orbit/RefusedCards.jsx');
  assert.doesNotMatch(jsx, /verdict|answerPermission/);
  assert.match(src('orbit/chatApi.js'), /answerRefused = \(act, cards, older = null\) => post\('\/api\/chat\/refused', \{ act, cards, \.\.\.\(older === null \? \{\} : \{ older \}\), composedAt: Date\.now\(\) \}\)/);
  assert.match(src('orbit/Waiting.jsx'), /\{!covered && \(whole \|\| desk\.rest\) && home\?\.state && <RefusedCards list=\{home\.state\.refused\}/);
  assert.match(src('orbit/Waiting.jsx'), /const refused = \(whole \|\| desk\.rest\) && home\?\.state\?\.refused\?\.length > 0;[\s\S]*\{view\.empty && !refused && !releaseShown && \(/);
  // --c-bad is the chat's own in light: on the Overview the note needs a red to fall back to.
  assert.match(src('orbit/refused.css'), /\.o-refused-bad \{[^}]*color: var\(--c-bad, var\(--accent\)\);/);
});

// ---- the same line in Chat ----

const code = f => src(f).replace(/^\s*(?:\/\/|\{\/\*).*$/gm, '');
test('Chat: what it draws is the status\'s, as Needs you reads it; none, or one that can\'t be read, is no line', () => {
  assert.equal(REFUSED_IN_CHAT, true);
  const older = { count: 10, first: T0, last: T0 + MIN, key: 'k', plain: true, sure: true };
  const twelve = refusedInChat({ refused: [line({ id: 'ozbmr', refusedAt: OVER + MIN }), line()], refusedOlder: older });
  assert.deepEqual(twelve.list.map(r => r.id), ['ozbmq', 'ozbmr']);
  assert.equal(refusedView(twelve.list, OVER + HOUR, twelve.older).title, '12 cards refused themselves, the last at 2:14 AM. Nothing in them ran.');
  for (const s of [null, undefined, {}, { refused: [] }, { refused: null }, { refused: 'x' }, { refused: [null, { id: 'x' }] }]) assert.deepEqual(refusedInChat(s), NO_LINE, JSON.stringify(s));
  assert.equal(refusedView(NO_LINE.list, T0, NO_LINE.older), null);
});

test('Chat: several cards that all just refused themselves are folded; one with something to say of it is not', () => {
  assert.equal(said([line(), line({ id: 'ozbmr' })]).plain, true);
  for (const more of [{ as: 'restart' }, { as: 'other' }, { tapped: 'allow' }, { tapped: 'deny' }]) assert.equal(said([line(), line({ id: 'ozbmr', ...more })]).plain, false, JSON.stringify(more));
  const jsx = code('orbit/RefusedCards.jsx');
  assert.match(jsx, /const off = settled !== key \|\| busy !== null;/, 'its first second, and again when one joins');
  assert.match(jsx, /const fold = here !== null && view\.rows\.length > 1;/);
  assert.match(jsx, /\{!fold && rows\}\s*<div ref=\{here\?\.row\} className="o-refused-buttons">/);
  // Under the buttons, so that opening it moves none.
  assert.match(jsx, /\{fold && <details className="o-refused-which" open=\{!view\.plain\}><summary>[^<]*<\/summary>\{rows\}<\/details>\}\s*<\/section>/);
});

test('Chat: the line of Needs you, in its place in the thread, on a net, and with nothing of its own to send', () => {
  const here = code('orbit/RefusedHere.jsx');
  assert.match(here, /export const RefusedHere = props => <Net kind="words" reset=[^\n]* fallback=\{null\}><Here \{\.\.\.props\} \/><\/Net>;/);
  assert.match(here, /tried\('words', \(\) => refusedInChat\(status\), NO_LINE\);/);
  assert.match(here, /<RefusedCards list=\{line\.list\} older=\{line\.older\} now=\{now\} here=/);
  assert.doesNotMatch(here, /send=|answerRefused|chatApi|fetch|verdict|[pP]resence/);
  // The thread moves under a finger: the scroll and the place are asked at the tap itself, before anything goes.
  assert.match(here, /if \(scroll\.now\(\) \|\| !place\.free\(\)\) return false;/);
  assert.match(here, /usePlace\(SETTLE_MS\);\s*const scroll = useScrolled\(SETTLE_MS\);/);
  assert.match(code('orbit/RefusedCards.jsx'), /const tap = async act => \{\s*if \(here !== null && !here\.free\(\)\) return;/);
  // There also while a word of the tap's is all it has, and never in the block with the cards and the message box.
  assert.match(here, /up: fell !== key && \(list\.length > 0 \|\| said\)/);
  // One that can't be drawn holds nothing else back, until another card changes the line.
  assert.match(here, /reset=\{props\.line\.key\} onFall=\{props\.line\.onFall\}/);
  assert.match(here, /onFall: \(\) => setFell\(key\)/);
  const chat = src('orbit/Chat.jsx');
  assert.equal(chat.match(/RefusedHere/g).length, 5, 'one place: three words of its import, the hook and the line');
  assert.match(chat, /<\/ol>\n\s*<RefusedHere line=\{refused\} now=\{now\} onGrow=\{onGrow\} rest=\{\(\) => bottom\.current\} \/>\n/);
  assert.match(chat, /const refused = useRefusedHere\(chat\.status\);/);
  // Its colours are the chat's: the page's own stay light on a dark device's Chat, and could not be read.
  assert.match(src('orbit/refused.css'), /\.o-refused-here \{ --ink: var\(--c-ink\); --heading: var\(--c-heading\); --sub: var\(--c-sub\); --rule-strong: var\(--c-input-border\); \}/);
  // Needs you and the desk screen draw it as before.
  for (const f of ['orbit/Waiting.jsx', 'orbit/Stand.jsx']) assert.doesNotMatch(src(f), /RefusedCards[^>]*here=/, f);
});

// ---- the closed cards themselves ----

const over = (extra = {}) => ({ ...card(), state: 'refused', refusedAt: OVER, refusedAs: 'sure', tapped: null, ...extra });
const st = (list = [], extra = {}) => ({ state: 'online', ...(list.length ? { refused: list } : {}), ...extra });

test('a closed card goes once its line was answered, by the server\'s word alone; never one that may wait or that he had allowed', () => {
  assert.equal(lineAnswered(over(), st([line()])), false, 'its line stands');
  assert.equal(lineAnswered(over(), st([line({ relayedAt: T0 + 3 })])), false, 'the same card by two clocks');
  assert.equal(lineAnswered(over(), st()), true, 'answered: no longer listed');
  assert.equal(lineAnswered(over(), st([line({ id: 'ozbmr' })])), true, 'another one\'s line');
  assert.equal(lineAnswered(over(), st([line({ relayedAt: T0 + HOUR })])), true, 'the same id, another card');
  const older = last => ({ refusedOlder: { count: 3, first: T0, last, key: 'k' } });
  assert.equal(lineAnswered(over(), st([line({ id: 'ozbmr' })], older(OVER))), false, 'it may be among those only counted');
  assert.equal(lineAnswered(over(), st([line({ id: 'ozbmr' })], older(OVER - 1))), true);
  for (const s of [null, undefined, 'x']) assert.equal(lineAnswered(over(), s), false, 'no status says nothing');
  for (const as of ['sure', 'unless', 'other']) assert.equal(lineAnswered(over({ refusedAs: as }), st()), true, as);
  assert.equal(lineAnswered(over({ tapped: 'deny' }), st()), true);
  const stay = { 'its call looks open': { refusedAs: 'open' }, 'his Allow came too late': { tapped: 'allow' }, 'his tap failed': { failed: { tap: 'deny', unsure: true } } };
  for (const [why, x] of Object.entries(stay)) assert.deepEqual([canClear(over(x)), lineAnswered(over(x), st())], [false, false], why);
  for (const state of ['open', 'expired', 'late', 'repeat', 'allowed', 'denied', 'elsewhere', 'unsure']) assert.deepEqual([canClear(over({ state })), lineAnswered(over({ state }), st())], [false, false], state);
  assert.equal(canClear(null), false);
});

test('the list of cards after a status: only those go, and with none of them it is the same list', () => {
  const map = new Map([['a', card({ requestId: 'a' })], ['ozbmq', over()], ['b', over({ requestId: 'b', tapped: 'allow' })], ['c', over({ requestId: 'c' })]]);
  assert.deepEqual([...withoutAnswered(map, st([line({ id: 'c' })])).keys()], ['a', 'b', 'c']);
  assert.equal(withoutAnswered(map, st([line(), line({ id: 'c' })])), map);
  assert.equal(map.size, 4);
});

test('one tap for several: its words, the cards it takes, and its guards', () => {
  assert.deepEqual([CLEAR_FROM, clearWords(4)], [2, { say: '4 cards that refused themselves', button: 'Dismiss all 4' }]);
  const jsx = code('orbit/ClearCards.jsx');
  assert.match(jsx, /props\.cards\.length < CLEAR_FROM \? null : <Net kind="words" reset=\{props\.cards\.length\} fallback=\{null\}>/);
  assert.match(jsx, /const off = hold \|\| place\.held;/);
  assert.match(jsx, /if \(off \|\| !place\.free\(\)\) return;\s*for \(const p of cards\) onClear\(p\.requestId\);/);
  assert.doesNotMatch(jsx, /verdict|answerRefused|chatApi|fetch/);
  const chat = src('orbit/Chat.jsx');
  // Over the cards and out of their list: Allow and Deny stay where they are as it comes and goes.
  assert.match(chat, /<ClearCards cards=\{cards\.filter\(canClear\)\} hold=\{held \|\| moved\} onClear=\{chat\.dismissPermission\} [^\n]*\/>\n\s*\{cardsUp && <div ref=\{setSlot\}/);
  assert.match(chat, /\$\{canClear\(p\) \? ' o-chat-card-over' : ''\}/);
  assert.match(src('orbit/refused.css'), /\.o-chat-card-over \{ order: -1; \}/);
  assert.match(src('orbit/refused.css'), /\.o-clearcards ~ \.o-chat-cards \{ max-height: calc\(60dvh - 52px\); \}/);
});

test('the list of cards keeps the waiting card he sees where it is, and shows one when he sees none', () => {
  const at = (id, top, bottom) => ({ id, top, bottom, height: 500 });
  assert.equal(keptScroll([at('a', -300, 0)], [at('a', 200, 500)]), 500, 'pushed down by closed ones above it: back up');
  assert.equal(keptScroll([at('a', -300, 0)], [at('a', -300, 0)]), 0);
  assert.equal(keptScroll([at('a', -300, 0)], [at('a', -300, 0), at('b', 12, 312)]), 0, 'a second one below it moves nothing');
  assert.equal(keptScroll([at('a', -900, -600), at('b', -300, 0)], [at('a', -1150, -800), at('b', -500, -200)]), -200, 'the one he sees, not the first');
  assert.equal(keptScroll([], [at('a', 600, 900)]), 1100, 'none seen: the first one comes to the top of the list');
  assert.equal(keptScroll([], [at('a', -40, 260)]), 460, 'nor one cut off at the foot, with its buttons out of sight');
  assert.equal(keptScroll([], [at('a', -400, -100)]), 0);
  assert.equal(keptScroll([at('a', -300, 0)], []), 0);
  assert.match(src('orbit/refused.css'), /\.o-chat-cards \{ overflow-anchor: none; \}/);
  for (const f of ['orbit/Chat.jsx', 'orbit/SpareCards.jsx']) assert.match(src(f), /useCardsKept\(`\$\{cards\.map\(p => `\$\{p\.requestId\}:\$\{p\.view\}:\$\{canClear\(p\)\}`\)\.join\(' '\)\} \$\{ask/, f);
  assert.match(src('orbit/Chat.jsx'), /data-waits=\{p\.view === 'open' \? p\.requestId : undefined\}/);
  assert.match(src('orbit/MachineAsk.jsx'), /data-waits="ask"/);
  // One whose call turns out open goes down among the others: a change like any other for the buttons too.
  for (const f of ['orbit/Chat.jsx', 'orbit/SpareCards.jsx']) assert.match(src(f), /const moved = useHeld\(`\$\{cards\.map\(p => `\$\{p\.requestId\}:\$\{p\.view\}:\$\{canClear\(p\)\}`\)/, f);
});

test('the page takes a status\'s word on them, and a later word on one that went brings back only a call still open', () => {
  const use = code('orbit/useChat.js');
  assert.match(use, /lastStatusRef\.current = s;\s*for \(const p of permissionsRef\.current\.values\(\)\) if \(lineAnswered\(p, s\)\) answeredRef\.current\.add\(cardKey\(p\)\);\s*setPermissions\(map => withoutAnswered\(withStatus\(map, s\), s\)\);/);
  assert.match(use, /if \(lineAnswered\(p, lastStatusRef\.current\)\) \{ answeredRef\.current\.add\(cardKey\(p\)\); return; \}/);
  assert.match(use, /&& !\(canClear\(p\) && answeredRef\.current\.has\(cardKey\(p\)\)\)\) setPermissions/);
});

// ---- the other words ----

const wait = (extra = {}) => ({ who: LEAD, run: null, tool: 'Bash', since: T0, cardSince: T0, row: null, chat: true, ...extra });
test('the waits: when it refuses itself, only for a card that does and only while that is ahead', () => {
  assert.equal(okWaits({ approvalWaits: [wait({ refusesAt: OVER })] })[0].refusesAt, OVER);
  assert.ok(!('refusesAt' in okWaits({ approvalWaits: [wait()] })[0]));
  assert.equal(refusesWords({ refusesAt: OVER }, T0), 'It refuses itself at 2:13 AM');
  assert.equal(refusesWords({ refusesAt: OVER }, OVER), null);
  assert.equal(okCard(wait(), T0 + MIN).why, 'Until you answer, that session sits idle.');
  assert.equal(okCard(wait({ run: 'Quill' }), T0 + MIN).why, 'Until you answer, that run sits idle.');
  assert.equal(okCard(wait({ run: 'Quill', refusesAt: OVER }), T0 + MIN).why, 'Until you answer or it refuses itself, that run sits idle. It refuses itself at 2:13 AM, and nothing in it runs then.');
});

test('its call still open: every place says so, and while the refusal is on its way none asks', () => {
  const list = (state, extra = {}) => okWaits({ approvalWaits: [wait({ answer: { at: OVER, how: 'refused', state }, chat: false, ...extra })] });
  const words = 'Its card refused itself at 2:13 AM, but the call still looks open: it is running, or still waiting for your answer in the Claude app or at the Mac mini.';
  const c = okCard(list('unsure')[0], OVER + 2 * MIN);
  assert.equal(c.title, `${LEAD}'s call (Bash) is still open, though its card refused itself`);
  assert.match(c.what.replace(words, 'WORDS'), /^WORDS Asked 17 min ago\.$/);
  assert.equal(c.why, 'If it still waits, that session sits idle until you answer.');
  assert.ok(approvalNote(list('unsure'), OVER + 2 * MIN).endsWith(words));
  assert.equal(approvalNote(list('sent'), OVER + 1), `The card for ${LEAD}'s call (Bash) refused itself at 2:13 AM. The refusal is on its way.`);
  assert.ok(bed([mine({ chat: false, answer: { at: evening - MIN, how: 'refused', state: 'unsure' } })]).includes('Its card refused itself at 10:59 PM, but the call still looks open: it is running, or still waiting for your answer in the Claude app or at the Mac mini.'));
  assert.ok(JSON.stringify(out([mine({ chat: false, answer: { at: evening - MIN, how: 'refused', state: 'unsure' } })])).includes('Its card refused itself at 10:59 PM, but the call still looks open'));
  const row = liveRows({ live: { runs: [{ id: 'r1', start: T0, last: T0, agent: null, type: 'x' }] }, roster: { agents: [] }, now: OVER + 1, waits: list('sent', { row: 'r1' }) })[0];
  assert.equal(row.quiet, 'its card refused itself at 2:13 AM');
  for (const t of [words, c.why, row.quiet]) assert.doesNotMatch(t, /you (allowed|denied)|undefined/i);
});

const roster = { agents: [{ key: 'lead', name: LEAD }], tagOwners: {} };
const evening = new Date(2026, 11, 14, 23, 0).getTime();
const reads = (w, home = null) => ({ now: evening, payload: { approvalWaits: w, needsYou: [], loops: null }, payloadAt: evening, home, board: { loaded: true, readAt: evening, todos: [] }, answers: { can: true, items: [] }, roster, mine: { pair: 'yes', push: 'on', device: 'iPhone' },
  answer: { generatedAt: evening, builds: { hold: null, limits: { session: 40, week: 20, sessionBar: 75, weekBar: 90 }, heading: null, night: { reminders: 'hold', from: evening - HOUR, until: evening + 8 * HOUR } } } });
const bed = w => beforeBedView({ ...reads(w), bed: bedNight(evening), back: evening - HOUR }).rows[0].sub;
const out = (w, home) => outView({ ...reads(w, home), since: evening - HOUR, opened: evening, needs: 0 });
const mine = extra => wait({ since: evening - 5 * MIN, cardSince: evening - 5 * MIN, ...extra });

test('Before bed: with the rule a card refuses itself and he goes on; without it the words are as before', () => {
  assert.equal(bed([mine()]), 'No reminder comes until 7 AM.');
  assert.equal(bed([mine({ refusesAt: evening + 10 * MIN })]), `It refuses itself at 11:10 PM. Nothing in it runs then, and ${LEAD} goes on without it.`);
  assert.equal(bed([mine({ refusesAt: evening + 10 * MIN, chat: false })]), `Answer it in the Claude app or at the Mac mini. It refuses itself at 11:10 PM. Nothing in it runs then, and ${LEAD} goes on without it.`);
  // One the chat has and the dashboard not yet.
  const home = applyStatus(NO_CARD, status(card({ relayedAt: evening - 5, expiresAt: evening + 14 * MIN, refusesAt: evening + 15 * MIN })), evening);
  assert.match(beforeBedView({ ...reads([], home), bed: bedNight(evening), back: evening - HOUR }).rows[0].sub, /^It refuses itself at 11:15 PM/);
});

test('Stepping out: what waits, and what a card that comes later costs, true with the rule and without', () => {
  assert.equal(out([mine()]).rows[0].sub, `Since 10:55 PM. ${LEAD} reads nothing you send until it is answered.`);
  assert.equal(out([mine({ refusesAt: evening + 10 * MIN })]).rows[0].sub, `Since 10:55 PM. It refuses itself at 11:10 PM, and nothing in it runs then. ${LEAD} reads nothing you send until then, unless you answer it first.`);
  assert.equal(out([], NO_CARD).line, 'Before you go: nothing found that would stop the work. An approval card can still come up.');
  assert.equal(out([], { ...NO_CARD, cardLimit: 15 * MIN }).line, 'Before you go: nothing found that would stop the work. An approval card can still come up: one you don\'t answer in 15 minutes refuses itself, and the work goes on without it.');
});
