// An approval card that is over goes by itself (NEXT §195): lib/orbit/chat.js and home-card.js, and
// how the page wires them. Every request here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  permissionView, sentLine, cardGone, keepCard, rememberDismissed, forgetDismissed, goneMarks, readDismissed, packDismissed, DISMISSED_KEEP_MS, DISMISSED_MAX,
  leavesIn, SENT_SHOWN_MS, MOVED_SHOWN_MS, failedTap, pendingTap, endPending, failedLine, noteFailed, afterFailedTap, overStream, withStatus, upsertPermission, tapAnswer, tapErrorLine
} from '../src/lib/orbit/chat.js';
import { NO_CARD, CLOSED_HOLD_MS, SETTLE_MS, ANSWERED_WAIT_MS, READ_TIMEOUT_MS, CARD_POLL_MS, applyStatus, applyAnswer, applyDismiss, applyFailedTap, homeCard, besideCard, createHomeCard, beforeLine, GONE_LINE } from '../src/lib/orbit/home-card.js';

const NOW = new Date(2030, 0, 5, 15, 0).getTime();
const MIN = 60e3;
const card = (id = 'aaaaa', extra = {}) => ({
  requestId: id, tool: 'Bash', description: 'List a folder', inputPreview: '{"command":"ls"}', state: 'open', canAllow: true, denyOnly: [],
  openedAt: NOW - MIN, relayedAt: NOW - MIN, expiresAt: NOW + 12 * 3600e3, ...extra
});
const view = (extra, id) => permissionView(card(id, extra), NOW);
const status = (p, open = p ? 1 : 0, extra = {}) => ({ openPermission: p, openPermissions: open, approvals: { mode: 'on', denyOnlyUntil: null }, device: { id: '0123456789abcdef', name: 'A phone', approver: true }, ...extra });
const http = code => Object.assign(new Error(`HTTP ${code}`), { status: code });
const LOST = failedTap('allow', new TypeError('Failed to fetch'));
const NO = failedTap('allow', http(409));

test('an answer that was taken goes by itself after a moment, whichever device sent it; one Jarvis moved on from after a longer line', () => {
  assert.deepEqual([SENT_SHOWN_MS, MOVED_SHOWN_MS], [2000, 4000]);
  assert.equal(leavesIn(view({ state: 'allowed', answeredBy: 'A phone', answeredAt: NOW })), SENT_SHOWN_MS);
  assert.equal(leavesIn(view({ state: 'denied', answeredBy: 'A tablet', answeredAt: NOW })), SENT_SHOWN_MS);
  assert.equal(leavesIn(view({ state: 'elsewhere', closedAt: NOW })), MOVED_SHOWN_MS);
});

test('a card with no answer to it stays until he has read it: open, refused itself, out of time, only at the terminal', () => {
  for (const extra of [{}, { state: 'refused', refusedAt: NOW }, { state: 'refused', refusedAt: NOW, tapped: 'allow' }, { state: 'expired' }, { state: 'late' }, { state: 'repeat' }, { state: 'open', expiresAt: NOW - 1 }, { state: 'unsure', failed: LOST }]) assert.equal(leavesIn(view(extra)), null, JSON.stringify(extra));
  assert.equal(leavesIn(null), null);
});

test('one his own tap failed on stays, unless what he tapped is what became of it', () => {
  assert.equal(leavesIn(view({ state: 'denied', failed: LOST })), null);
  assert.equal(leavesIn(view({ state: 'elsewhere', failed: LOST })), null);
  assert.equal(leavesIn(view({ state: 'allowed', failed: LOST })), SENT_SHOWN_MS, 'the answer was lost on its way back, and the Allow was taken');
  assert.equal(leavesIn(view({ state: 'allowed', failed: failedTap('deny', http(409)) })), null);
  assert.equal(leavesIn(view({ state: 'allowed', failed: null })), SENT_SHOWN_MS);
  // Nor does the page's clock take it away.
  for (const state of ['denied', 'elsewhere', 'unsure']) assert.equal(cardGone(view({ state, failed: LOST, answeredAt: NOW, closedAt: NOW }), NOW + 24 * 3600e3), false, state);
  assert.equal(cardGone(view({ state: 'allowed', failed: LOST, answeredAt: NOW }), NOW + 24 * 3600e3), true);
});

test('whether the tap may have been taken: no answer, or a server in trouble, is "can\'t say"; a refusal is "not taken"', () => {
  assert.deepEqual([failedTap('allow', new TypeError('x')).unsure, failedTap('deny', http(502)).unsure, failedTap('deny', undefined).unsure], [true, true, true]);
  assert.deepEqual([failedTap('allow', http(409)).unsure, failedTap('allow', http(499)).unsure, failedTap('allow', http(500)).unsure], [false, false, true]);
  assert.equal(failedLine(NO), 'Your Allow was not taken.');
  assert.equal(failedLine(failedTap('deny', http(503))), 'No answer came to your Deny, so this page can\'t say whether it was taken.');
  assert.equal(sentLine(view({ state: 'unsure', failed: LOST })), 'No answer came to your Allow, so this page can\'t say whether it was taken. If the request is still open, it comes back here.');
  // Never "Nothing was sent from here" over a tap that may have gone.
  assert.doesNotMatch(sentLine(view({ state: 'elsewhere', failed: LOST })), /Nothing was sent/);
  assert.match(sentLine(view({ state: 'elsewhere', failed: LOST })), /can't say whether it was taken\.$/);
  assert.match(sentLine(view({ state: 'elsewhere' })), /Nothing was sent from here\.$/);
  assert.match(sentLine(view({ state: 'denied', answeredBy: 'A tablet', failed: NO })), /^Deny sent from A tablet\. .* Your Allow was not taken\.$/);
  assert.doesNotMatch(sentLine(view({ state: 'allowed', failed: LOST })), /can't say/);
});

test('the Chat tab\'s cards: a failed tap goes along with every new copy of the card, and outlives the stream and a status that counts none', () => {
  let map = noteFailed(upsertPermission(new Map(), card()), 'aaaaa', LOST);
  map = upsertPermission(map, card('aaaaa', { exact: 'ls' }));
  assert.deepEqual([map.get('aaaaa').failed, map.get('aaaaa').exact], [LOST, 'ls']);
  assert.equal(upsertPermission(map, card('aaaaa', { relayedAt: NOW })).get('aaaaa').failed, undefined, 'an id that came round again is another card');
  assert.equal(upsertPermission(map, card('aaaaa', { failed: null })).get('aaaaa').failed, null, 'a tap that was taken ends it');
  // The page lost its stream: open cards go with it, this one says what it doesn't know.
  const two = upsertPermission(map, card('bbbbb'));
  for (const after of [overStream(two), withStatus(two, { openPermissions: 0 }, NOW)]) {
    assert.deepEqual([...after.keys()], ['aaaaa']);
    assert.deepEqual([after.get('aaaaa').state, permissionView(after.get('aaaaa'), NOW).view], ['unsure', 'closed']);
    // The server sends it again as open: it can be tapped again.
    assert.equal(permissionView(upsertPermission(after, card()).get('aaaaa'), NOW, { approver: true }).canAllow, true);
  }
  assert.equal(withStatus(two, { openPermissions: 2 }, NOW), two);
  // Closed otherwise than he tapped: kept as it is. As he tapped, or never tapped: gone with the stream.
  const closed = state => overStream(new Map([['aaaaa', card('aaaaa', { state, failed: LOST })]])).get('aaaaa')?.state;
  assert.deepEqual(['denied', 'elsewhere', 'unsure', 'allowed', 'expired', 'refused'].map(closed), ['denied', 'elsewhere', 'unsure', undefined, undefined, undefined]);
  assert.equal(afterFailedTap(card()), null);
  assert.equal(overStream(undefined).size, 0);
  // The card went while the answer was on its way: back it comes, to say so.
  assert.equal(noteFailed(new Map(), 'aaaaa', NO, card()).get('aaaaa').state, 'unsure');
  assert.equal(noteFailed(new Map(), 'aaaaa', NO, null).size, 0);
});

test('a card that has gone does not come back with a replay, after a reload either; one that refused itself is news even then', () => {
  let gone = new Map();
  for (const id of goneMarks(card('aaaaa', { state: 'allowed' }))) gone = rememberDismissed(gone, id, NOW);
  const back = readDismissed(packDismissed(gone), NOW + MIN);
  assert.deepEqual([...back], [...gone]);
  for (const state of ['allowed', 'expired', 'elsewhere']) assert.equal(keepCard(card('aaaaa', { state }), back), false, state);
  // "Allow sent" had gone when the word came that the card had refused itself first.
  assert.equal(keepCard(card('aaaaa', { state: 'refused', tapped: 'allow' }), back), true);
  let read = back;
  for (const id of goneMarks(card('aaaaa', { state: 'refused' }))) read = rememberDismissed(read, id, NOW);
  for (const state of ['refused', 'expired']) assert.equal(keepCard(card('aaaaa', { state }), read), false, `dismissed as refused: ${state}`);
  assert.deepEqual([goneMarks(card('aaaaa', { state: 'refused' })).length, goneMarks(card()).length], [2, 1], 'both marks, though it was never shown as answered');
  // Its call looks open at the Mac mini after all: news once more, until that is dismissed too.
  const open = card('aaaaa', { state: 'refused', refusedAs: 'open' });
  assert.equal(keepCard(open, read), true);
  let seen = read;
  for (const id of goneMarks(open)) seen = rememberDismissed(seen, id, NOW);
  assert.deepEqual([keepCard(open, seen), keepCard(card('aaaaa', { state: 'refused', refusedAs: 'sure' }), seen), keepCard(open, forgetDismissed(seen, 'aaaaa'))], [false, false, true]);
  // Open again (a restart brought it back): shown, and its next close reaches the page.
  assert.equal(keepCard(card(), read), true);
  const again = forgetDismissed(read, 'aaaaa');
  assert.deepEqual([keepCard(card('aaaaa', { state: 'allowed' }), again), keepCard(card('aaaaa', { state: 'refused' }), again)], [true, true]);
  assert.equal(forgetDismissed(gone, 'bbbbb'), gone, 'nothing to forget: nothing to write');
});

test('what the storage holds is checked: other things, old ones and times to come count for nothing', () => {
  for (const bad of [null, undefined, '', '{', 'null', '7', '{"a":1}', '[1,"a",null,["a"],["a","b"],[7,1]]']) assert.equal(readDismissed(bad, NOW).size, 0, String(bad));
  const text = JSON.stringify([['old', NOW - DISMISSED_KEEP_MS], ['kept', NOW - DISMISSED_KEEP_MS + 1], ['ahead', NOW + 3600e3]]);
  assert.deepEqual([...readDismissed(text, NOW).keys()], ['kept']);
  const many = JSON.stringify(Array.from({ length: DISMISSED_MAX + 2 }, (_, i) => [`id${i}`, NOW]));
  assert.deepEqual([readDismissed(many, NOW).size, readDismissed(many, NOW).has('id0')], [DISMISSED_MAX, false]);
  assert.equal(packDismissed(null), '[]');
});

// ---- the Overview's card ----

const shown = (c = card(), open = 1) => applyStatus(NO_CARD, status(c, open), NOW);

test('the Overview: the next card comes as soon as this one\'s line has been shown, and its buttons wait a moment', () => {
  assert.equal(CLOSED_HOLD_MS, SENT_SHOWN_MS);
  assert.ok(SETTLE_MS >= 1000);
  const s = applyDismiss(applyAnswer(shown(card(), 2), 'aaaaa', { state: 'allowed', answeredAt: NOW }, NOW), 'aaaaa');
  assert.equal(homeCard(s, NOW + SENT_SHOWN_MS), null);
  const next = applyStatus(s, status(card('bbbbb')), NOW + SENT_SHOWN_MS + 5);
  assert.deepEqual([homeCard(next, NOW).id, homeCard(next, NOW).live, next.shownAt, homeCard(next, NOW).note], ['bbbbb', true, NOW + SENT_SHOWN_MS + 5, null]);
});

test('the Overview: an answered card\'s own wait stays out of the list for its minute, though the card has gone', () => {
  const wait = { who: 'Inventlead', since: NOW - MIN, cardSince: NOW - MIN };
  const other = { ...wait, cardSince: NOW - 5 };
  const s = applyDismiss(applyAnswer(shown(), 'aaaaa', { state: 'allowed', answeredAt: NOW }, NOW), 'aaaaa');
  const beside = (waits, at, c = null) => besideCard(waits, c, at, s.answered);
  assert.deepEqual(beside([wait, other], NOW + 3000), { waits: [other], own: null, count: 0 });
  assert.deepEqual(beside([wait, other], NOW + ANSWERED_WAIT_MS).waits, [wait, other], 'still waiting a minute on: it is real');
  assert.deepEqual(beside([wait, { ...wait }], NOW + 3000).waits.length, 2, 'two it can\'t tell apart: neither leaves');
  assert.equal(beside(null, NOW).waits, null);
  // Two answered in a row: both stay out. The same card open again: its wait is its own.
  const both = applyAnswer(applyStatus(s, status(card('bbbbb', { relayedAt: NOW - 5 })), NOW + 2500), 'bbbbb', { state: 'denied', answeredAt: NOW }, NOW + 4000);
  assert.deepEqual(besideCard([wait, other], null, NOW + 5000, both.answered).waits, []);
  const again = homeCard(applyStatus(s, status(card()), NOW + 3000), NOW + 3000);
  assert.deepEqual([beside([wait], NOW + 3000, again).own, beside([wait], NOW + 3000, again).count], [wait, 1]);
});

test('the Overview: a tap that failed keeps the card, through a redraw, past the server\'s list, and on to the next card', () => {
  const s = applyFailedTap(shown(), 'aaaaa', LOST);
  assert.equal(applyFailedTap(s, 'zzzzz', NO), s);
  assert.equal(homeCard(s, NOW).live, true);
  assert.deepEqual(applyStatus(s, status(card('aaaaa', { exact: 'ls' })), NOW).card.failed, LOST);
  const none = applyStatus(s, status(null), NOW + 5000);
  const v = homeCard(none, NOW + 10 * MIN);
  assert.deepEqual([v.live, v.gone, v.p.state, leavesIn(v.p)], [false, false, 'unsure', null]);
  // Listed as open again: shown anew, to be tapped again.
  assert.deepEqual([homeCard(applyStatus(none, status(card()), NOW + 6000), NOW + 6000).live, applyStatus(none, status(card()), NOW + 6000).shownAt], [true, NOW + 6000]);
  // Another waits: it comes up, and says what went unread.
  const next = applyStatus(none, status(card('bbbbb')), NOW + 5000 + CLOSED_HOLD_MS);
  assert.deepEqual([homeCard(next, NOW).id, homeCard(next, NOW).note], ['bbbbb', beforeLine(LOST)]);
  assert.equal(beforeLine(LOST), 'The card before this one: no answer came to your Allow, so this page can\'t say whether it was taken.');
  assert.equal(beforeLine(NO), 'The card before this one: your Allow was not taken.');
  assert.equal(homeCard(applyStatus(next, status(card('bbbbb')), NOW + 9000), NOW).note, beforeLine(LOST), 'for as long as that card is up');
  assert.equal(applyAnswer(next, 'bbbbb', { state: 'denied' }, NOW).before, null);
  assert.equal(homeCard(applyStatus(applyStatus(shown(), status(null), NOW), status(card('bbbbb')), NOW + 9000), NOW + 9000).note, null, 'no tap, no note');
});

test('the Overview: what the server said to the tap is what the card keeps, and a "changed" keeps nothing', async () => {
  const run = async (err, hash = async () => 'h') => {
    const ctl = createHomeCard({ api: { pairStatus: async () => ({ state: 'paired' }), chatStatus: async () => status(card()), answerPermission: async () => { throw err; } }, hash, clock: () => NOW, setTimer: () => 1, clearTimer: () => {} });
    ctl.start();
    for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
    assert.equal((await ctl.verdict('aaaaa', 'allow', 'copy')).ok, false);
    return ctl.state().card?.failed;
  };
  assert.deepEqual(await run(new TypeError('Failed to fetch')), { tap: 'allow', unsure: true });
  assert.deepEqual(await run(http(409)), { tap: 'allow', unsure: false });
  assert.equal(await run(Object.assign(http(409), { body: { changed: true, request: card('aaaaa', { exact: 'ls -la' }) } })), undefined);
  assert.equal(await run(http(401)), undefined);
  assert.deepEqual(await run(null, async () => { throw new Error('no secure context'); }), { tap: 'allow', unsure: false }, 'never sent');
});

test('an answer whose words were lost on the way is no answer: the tap may have been taken', async () => {
  for (const got of [{}, null, undefined, { state: 'open' }, { state: 'elsewhere' }]) {
    const ctl = createHomeCard({ api: { pairStatus: async () => ({ state: 'paired' }), chatStatus: async () => status(card()), answerPermission: async () => got }, hash: async () => 'h', clock: () => NOW, setTimer: () => 1, clearTimer: () => {} });
    ctl.start();
    for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
    const said = await ctl.verdict('aaaaa', 'allow', 'copy');
    assert.deepEqual([said.ok, ctl.state().card.state, ctl.state().card.failed, ctl.state().open], [false, 'open', LOST, 1], JSON.stringify(got));
    const p = homeCard(ctl.state(), NOW).p;
    assert.equal(tapErrorLine(p, said.error), 'No answer came to your Allow, so this page can\'t say whether it was taken.');
  }
  for (const state of ['allowed', 'denied']) assert.deepEqual(tapAnswer({ state, answeredAt: 5 }), { state, answeredAt: 5 });
  assert.match(src('useChat.js'), /const r = tapAnswer\(await api\.answerPermission\(requestId, behavior, shown\)\);/);
});

test('a card still open says what the page knows of a failed tap: the server\'s reason, or that it can\'t say', () => {
  const said = (extra, error) => tapErrorLine(view(extra), error);
  assert.equal(said({ failed: failedTap('allow', new DOMException('signal timed out', 'TimeoutError')) }, 'signal timed out'), 'No answer came to your Allow, so this page can\'t say whether it was taken.');
  assert.equal(said({ failed: { tap: 'deny', unsure: true } }, null), 'No answer came to your Deny, so this page can\'t say whether it was taken.', 'drawn anew, after another tab');
  assert.equal(said({ failed: NO }, 'too many tries'), 'Couldn\'t answer: too many tries');
  assert.equal(said({}, 'this request changed'), 'Couldn\'t answer: this request changed');
  assert.deepEqual([said({}, null), said({ failed: NO }, null), said({ failed: pendingTap('allow') }, 'an old one'), said({ state: 'denied', failed: LOST }, 'x'), tapErrorLine(null, 'x')], [null, null, null, null, null]);
  assert.match(src('Chat.jsx'), /const problem = tapErrorLine\(p, refused\?\.error, refused\?\.wait, now\);[\s\S]*?\{problem && <p className="o-chat-card-error" role="alert">\{problem\}<\/p>\}/);
});

// ---- his own tap still waits for its answer (Ultron's M2, 12-23) ----

const WAITS = pendingTap('allow');

test('a card whose tap still waits for its answer never goes by itself, however it ended meanwhile', () => {
  for (const state of ['allowed', 'denied', 'elsewhere', 'unsure']) {
    const p = view({ state, failed: WAITS, answeredAt: NOW, closedAt: NOW });
    assert.deepEqual([leavesIn(p), cardGone(p, NOW + 24 * 3600e3)], [null, false], state);
  }
  assert.match(sentLine(view({ state: 'denied', answeredBy: 'A tablet', failed: WAITS })), / No answer has come to your Allow yet\.$/);
  assert.match(sentLine(view({ state: 'elsewhere', failed: WAITS })), / No answer has come to your Allow yet\.$/);
  assert.match(sentLine(view({ state: 'unsure', failed: pendingTap('deny') })), /^No answer has come to your Deny yet\. /);
  assert.doesNotMatch(sentLine(view({ state: 'allowed', failed: WAITS })), /No answer/, 'what he tapped is what the server says came of it');
});

test('the Chat tab: the waiting tap outlives the stream and an empty status, and each answer to it ends it', () => {
  const map = noteFailed(upsertPermission(new Map(), card()), 'aaaaa', WAITS);
  for (const after of [overStream(map), withStatus(map, { openPermissions: 0 }, NOW), upsertPermission(map, card('aaaaa', { state: 'denied' })), overStream(upsertPermission(map, card('aaaaa', { state: 'allowed' })))]) {
    assert.equal(after.get('aaaaa')?.failed, WAITS);
    assert.equal(leavesIn(permissionView(after.get('aaaaa'), NOW)), null);
    assert.equal(leavesIn(permissionView(noteFailed(after, 'aaaaa', LOST).get('aaaaa'), NOW)), after.get('aaaaa').state === 'allowed' ? SENT_SHOWN_MS : null, 'lost: said, and it stays, but for an Allow that was taken');
  }
  assert.equal(endPending(map, 'aaaaa', NO).get('aaaaa').failed, NO);
  const lost = noteFailed(map, 'aaaaa', LOST);
  assert.equal(endPending(lost, 'aaaaa', null), lost, 'only one that waits');
  assert.equal(endPending(map, 'zzzzz', null), map);
});

// The Overview's controller, with an answer that comes when the test says so.
function slow() {
  const h = { st: status(card()), now: NOW, timers: new Map() };
  let id = 0;
  h.ctl = createHomeCard({
    api: { pairStatus: async () => ({ state: 'paired' }), chatStatus: async () => h.st, answerPermission: () => new Promise((yes, no) => { h.yes = yes; h.no = no; }) },
    hash: async () => 'h', clock: () => h.now, setTimer: (fn, ms) => { h.timers.set(++id, { fn, at: h.now + ms }); return id; }, clearTimer: x => h.timers.delete(x)
  });
  h.settle = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
  h.go = async ms => { for (const end = h.now + ms; ;) { const next = [...h.timers].sort((a, b) => a[1].at - b[1].at)[0]; if (!next || next[1].at > end) { h.now = end; return; } h.now = next[1].at; h.timers.delete(next[0]); next[1].fn(); await h.settle(); } };
  h.view = () => homeCard(h.ctl.state(), h.now);
  h.tap = async () => { h.ctl.start(); await h.settle(); h.said = h.ctl.verdict('aaaaa', 'allow', 'copy'); await h.settle(); };
  return h;
}

test('the Overview: the signal drops, another device answers, and the next card waits: this one stays, and then says it', async () => {
  const h = slow();
  await h.tap();
  assert.deepEqual([h.view().live, h.view().p.failed], [true, WAITS]);
  h.st = status(card('bbbbb'));
  await h.go(READ_TIMEOUT_MS + 30_000); // read again more than once
  assert.deepEqual([h.view().id, h.view().gone, h.view().p.state, leavesIn(h.view().p)], ['aaaaa', false, 'unsure', null]);
  h.no(new TypeError('Failed to fetch')); await h.said;
  assert.deepEqual([h.view().id, sentLine(h.view().p)], ['aaaaa', 'No answer came to your Allow, so this page can\'t say whether it was taken. If the request is still open, it comes back here.']);
  await h.go(CARD_POLL_MS);
  assert.deepEqual([h.view().id, h.view().note], ['bbbbb', beforeLine(LOST)]);
});

test('the Overview: with none behind it the card stays until read; taken after all, it goes like any other', async () => {
  const h = slow();
  await h.tap(); h.st = status(null); await h.go(READ_TIMEOUT_MS);
  assert.equal(h.view().p.state, 'unsure');
  h.st = status(card()); await h.go(CARD_POLL_MS * 7);
  assert.deepEqual([h.view().live, h.view().p.failed], [true, WAITS], 'listed again: still the same tap');
  h.st = status(null, 1); await h.go(CARD_POLL_MS);
  h.yes({ state: 'allowed', answeredAt: h.now }); await h.said;
  assert.deepEqual([h.view().p.state, leavesIn(h.view().p), h.ctl.state().open], ['allowed', SENT_SHOWN_MS, 1], 'the count was already without it');
});

test('the Overview: it refused itself, or he went to another tab, while the tap was on its way', async () => {
  const h = slow();
  await h.tap();
  h.st = status(card('bbbbb'), 1, { refused: [{ id: 'aaaaa', relayedAt: NOW - MIN, refusedAt: NOW, minutes: 15, tool: 'Bash' }] });
  const over = applyStatus(applyStatus(h.ctl.state(), h.st, NOW), h.st, NOW + MIN);
  assert.deepEqual([over.refused.length, over.card?.requestId, over.card?.state], [1, 'aaaaa', 'refused'], 'the next one waits for the answer too');
  h.ctl.stop(); h.ctl.reset();
  assert.equal(h.ctl.state().card?.requestId, 'aaaaa', 'kept over the way out and back');
  h.no(http(409)); await h.said;
  assert.deepEqual(h.ctl.state().card.failed, NO);
  h.ctl.reset();
  assert.equal(h.ctl.state().card, null);
});

test('a request that changed under the tap ends the wait, over a copy that closed meanwhile too', async () => {
  const changed = () => Object.assign(http(409), { body: { changed: true, request: card('aaaaa', { exact: 'ls -la' }) } });
  const h = slow();
  await h.tap(); h.no(changed()); await h.said;
  assert.deepEqual([h.view().live, h.view().p.failed ?? null, h.view().p.exact], [true, null, 'ls -la']);
  const g = slow();
  await g.tap(); g.st = status(null); await g.go(READ_TIMEOUT_MS); g.no(changed()); await g.said;
  assert.deepEqual(g.view().p.failed, NO);
});

test('a second request under an id that has gone, or a late one, is shown: it waits at the terminal', () => {
  const gone = rememberDismissed(new Map(), 'aaaaa', NOW);
  assert.deepEqual(['open', 'repeat', 'late', 'expired', 'elsewhere'].map(state => keepCard(card('aaaaa', { state }), gone)), [true, true, true, false, false]);
});

// ---- the wiring (no React in these tests: the source is read) ----

const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');

test('the card leaves by its own timer, with no Dismiss; only one that stays has the button', () => {
  const chat = src('Chat.jsx');
  const own = chat.slice(chat.indexOf('export function PermissionCard('), chat.indexOf('function ApproverHow('));
  assert.match(own, /const goes = leavesIn\(p\);/);
  assert.match(own, /useLeaving\(\{ ms: goes, leave: \(\) => chat\.dismissPermission\(p\.requestId\), line: p\.view === 'closed', rest \}\)/);
  assert.match(own, /\{p\.view === 'closed' && goes === null && \(p\.state === 'refused' \|\| sending === null\) && <button type="button" className="o-cbtn o-cbtn-small" onClick=\{\(\) => chat\.dismissPermission\(p\.requestId\)\}>Dismiss<\/button>\}/);
  // The line comes into a region that was there before it, so a screen reader says it.
  assert.match(own, /<div role="status" className=\{p\.view === 'closed' \? 'o-chat-card-expired-note' : undefined\}>\s*\{p\.view === 'closed' && <span ref=\{said\} tabIndex=\{-1\}>\{sentLine\(p\)\}<\/span>\}/);
  const home = src('HomeCard.jsx');
  assert.match(home, /useLeaving\(\{ ms: card\.gone \? MOVED_SHOWN_MS : null, leave: \(\) => home\.dismissPermission\(card\.id\), line: card\.gone, rest \}\)/);
  assert.match(home, /export function HomeCard\(\{ card, own, home, now, rest = panelName \}\)/, 'the panel, but on the screen that has none');
  assert.doesNotMatch(home, /Dismiss</);
  assert.ok(GONE_LINE.length < 100);
});

test('one tap answers, with the copy that was drawn at the tap; none counts in a card\'s first second, or in the second after its words changed', () => {
  const chat = src('Chat.jsx');
  const own = chat.slice(chat.indexOf('export function PermissionCard('), chat.indexOf('function ApproverHow('));
  assert.match(own, /const shown = shownInput\(p\);\s*const words = cardWords\(p\);\s*const \[asShown, setAsShown\] = useState\(null\);\s*const fresh = useHeld\(`\$\{asShown\} \$\{words\}`, SETTLE_MS\);\s*const sending = busy \?\? \(p\.failed\?\.pending \? p\.failed\.tap : null\);\s*const place = usePlace\(SETTLE_MS\);\s*const off = hold \|\| fresh \|\| place\.held \|\| sending !== null;/);
  assert.match(own, /const answer = async \(behavior, copy\) => \{\s*if \(!place\.free\(\)\) return;/);
  assert.match(own, /<div className="o-chat-card-actions" ref=\{place\.row\}>/);
  assert.match(own, /disabled=\{off\} onClick=\{\(\) => answer\('deny', shown\)\}>/);
  assert.match(own, /disabled=\{off\} onClick=\{\(\) => answer\('allow', shown\)\}>\s*\{sending === 'allow' \? 'Allowing…' : 'Allow once'\}/);
  assert.match(own, /const noEnter = e => \{ if \(e\.key === 'Enter'\) e\.preventDefault\(\); \};/);
  assert.match(own, /onKeyDown=\{noEnter\}/);
  // Held from the very draw that shows the new words, not from an effect after it.
  const held = src('useLeaving.js');
  assert.match(held, /if \(was\.shape !== shape\) setWas\(\{ shape, on: true \}\);/);
  assert.match(held, /return was\.on \|\| was\.shape !== shape;/);
  assert.match(held, /export function useHeld\(shape, ms, \{ first = true \} = \{\}\)/);
  for (const f of ['Chat.jsx', 'orbit.css', '../lib/orbit/chat.js']) assert.doesNotMatch(src(f), /Tap again to allow|o-cbtn-armed|ALLOW_ARM/, f);
});

test('the Chat tab: the list of what has gone is read from the storage, written with every change, and emptied with the pairing', () => {
  const hook = src('useChat.js');
  assert.match(hook, /dismissedRef\.current \?\?= goneList\.read\(\);/);
  assert.match(hook, /goneList\.write\(dismissedRef\.current\);\s*setPermissions\(map => \{ const next = new Map\(map\); next\.delete\(requestId\); return next; \}\);/);
  assert.match(hook, /if \(left !== dismissedRef\.current\) \{ dismissedRef\.current = left; goneList\.write\(left\); \}/);
  assert.match(hook, /dismissedRef\.current = new Map\(\);\s*goneList\.write\(dismissedRef\.current\);\s*setStatus\(null\);/);
  assert.match(hook, /setPermissions\(overStream\);/);
  assert.match(hook, /if \(err\?\.status !== 401\) setPermissions\(map => noteFailed\(map, requestId, failed, dismissedRef\.current\.has\(requestId\) \? null : held\)\);/);
});

test('the Chat tab: the tap is on the card before it is sent, every way out of it takes it off, and the wait has an end', () => {
  const hook = src('useChat.js');
  assert.match(hook, /setPermissions\(map => noteFailed\(map, requestId, pendingTap\(behavior\)\)\);\s*const shown = await sha256Hex\(copy\);\s*sent = true;/);
  assert.match(hook, /p\.state !== 'refused' \? upsertPermission\(map, \{[^}]*failed: null \}\) : endPending\(map, requestId, null\); \}\);/);
  assert.match(hook, /const next = redrawChanged\(map, fresh\); return endPending\(next, requestId, next === map \? \{ tap: behavior, unsure: false \} : null\);/);
  assert.match(hook, /if \(stillWaits\(p\)\) \{\s*const left = forgetDismissed/);
  assert.match(src('chatApi.js'), /export const ANSWER_TIMEOUT_MS = 20_000;[\s\S]*?signal: AbortSignal\.timeout\(ANSWER_TIMEOUT_MS\) \}\)\.then\(answer\);/);
});

test('the Overview: what lies under the card takes no tap for the second after it moved', () => {
  const panel = src('Waiting.jsx');
  assert.match(panel, /const still = useHeld\(card \? `\$\{card\.key\} \$\{card\.gone\} \$\{card\.p\.view\}` : elsewhere \? 'line' : '', SETTLE_MS, \{ first: false \}\);/, 'and under the line about it on a desk');
  assert.match(panel, /useLayoutEffect\(\(\) => \{\s*const page = panel\.current\?\.closest\('main'\);\s*if \(!still \|\| !page\) return undefined;\s*page\.setAttribute\('data-still', ''\);\s*return \(\) => page\.removeAttribute\('data-still'\);\s*\}, \[still\]\);/);
  const css = readFileSync(new URL('../src/orbit/orbit.css', import.meta.url), 'utf8');
  assert.match(css, /\[data-still\] :is\(button, a, summary, label, input, textarea, select\):not\(dialog\.o-run \*\),\n\[data-still\] dialog\.o-run \.o-run-ok button \{ pointer-events: none; \}/, 'but in a dialog over the page, which stays as it is');
});
