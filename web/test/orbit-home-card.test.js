// The open approval card at the top of Needs you (src/lib/orbit/home-card.js, board
// 4a8037e0): every state a phone can show, how it is counted beside the dashboard's own
// waits, when the page asks, and the rules it shares with the Chat tab's card. The clock,
// timers and requests are fakes; every name, id and command is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NO_CARD, CARD_POLL_MS, CLOSED_HOLD_MS, SETTLE_MS, READ_TIMEOUT_MS, ANSWERED_WAIT_MS, GONE_LINE, UNCHECKED_LINE,
  applyStatus, applyFailure, applyAnswer, applyChanged, applyDismiss, homeCard, besideCard, stillOpen, cardPollDelay, moreLine, createHomeCard
} from '../src/lib/orbit/home-card.js';
import { shownInput, sha256Hex, sentLine, NOT_APPROVER, ELSEWHERE_CARD_MS, CLOSED_CARD_MS } from '../src/lib/orbit/chat.js';
import { POLL_MS } from '../src/lib/orbit/unseen.js';
import { waitingCards, waitingView } from '../src/lib/orbit/waiting.js';

const NOW = new Date(2026, 11, 21, 15, 0).getTime();
const MIN = 60e3;
const card = (id = 'aaaaa', extra = {}) => ({
  requestId: id, tool: 'Bash', description: 'List a folder', inputPreview: '{"command":"ls"}', fields: [['command', 'ls']],
  exact: null, state: 'open', canAllow: true, denyOnly: [], openedAt: NOW - MIN, relayedAt: NOW - MIN, expiresAt: NOW + 12 * 3600e3, ...extra
});
const PHONE = { id: '0123456789abcdef', name: 'A phone', approver: true };
const status = (p, open = p ? 1 : 0, extra = {}) => ({ openPermission: p, openPermissions: open, approvals: { mode: 'on', denyOnlyUntil: null }, device: PHONE, ...extra });
const refusal = (code, body = {}) => Object.assign(new Error(body.error ?? `HTTP ${code}`), { status: code, body });

// ---- the states (the plan's phone table) ----

test('none open, and before any read: nothing shows', () => {
  assert.equal(homeCard(NO_CARD, NOW), null);
  assert.equal(homeCard(null, NOW), null);
  assert.equal(homeCard(undefined, NOW), null);
  const s = applyStatus(NO_CARD, status(null), NOW);
  assert.equal(s.paired, true);
  assert.equal(homeCard(s, NOW), null);
});

test('open on an approver device: the card with Allow, judged as the Chat tab judges it', () => {
  const v = homeCard(applyStatus(NO_CARD, status(card()), NOW), NOW);
  assert.equal(v.live, true);
  assert.deepEqual([v.p.view, v.p.canAllow, v.p.denyOnly, v.p.notApprover], ['open', true, [], false]);
  assert.deepEqual([v.id, v.more, v.note, v.gone, v.since], ['aaaaa', null, null, false, NOW - MIN]);
});

test('a device that can\'t allow: Deny only, with the Chat tab\'s reasons', () => {
  const view = s => homeCard(applyStatus(NO_CARD, s, NOW), NOW).p;
  const unmarked = view(status(card(), 1, { device: { ...PHONE, approver: false } }));
  assert.deepEqual([unmarked.canAllow, unmarked.denyOnly, unmarked.notApprover], [false, [NOT_APPROVER], true]);
  // No device in the answer is no mark; the server's own reasons and its Deny-only mode hold too.
  assert.equal(view(status(card(), 1, { device: null })).canAllow, false);
  const reasons = view(status(card('aaaaa', { canAllow: false, denyOnly: ['this request reached the page twice'] })));
  assert.deepEqual([reasons.canAllow, reasons.denyOnly], [false, ['this request reached the page twice']]);
  assert.equal(view(status(card(), 1, { approvals: { mode: 'deny', denyOnlyUntil: null } })).canAllow, false);
  assert.equal(view(status(card(), 1, { approvals: { mode: 'on', denyOnlyUntil: NOW + MIN } })).canAllow, false);
});

test('more than one: which of how many, only while this one is open', () => {
  assert.equal(homeCard(applyStatus(NO_CARD, status(card(), 3), NOW), NOW).more, '1 of 3. The next one shows after you answer.');
  assert.equal(moreLine(2), '1 of 2. The next one shows after you answer.');
  for (const n of [0, 1, null, undefined, 'x']) assert.equal(moreLine(n), null, String(n));
  const answered = applyAnswer(applyStatus(NO_CARD, status(card(), 3), NOW), 'aaaaa', { state: 'denied', answeredAt: NOW }, NOW);
  assert.equal(homeCard(answered, NOW).more, null);
});

test('answered here: the sent line stays, named and timed, until its time or a Dismiss', () => {
  const open = applyStatus(NO_CARD, status(card()), NOW);
  const s = applyAnswer(open, 'aaaaa', { state: 'allowed', answeredAt: NOW + 5 }, NOW + 9);
  const v = homeCard(s, NOW + 10);
  assert.deepEqual([v.live, v.gone, v.p.view, v.p.state, v.p.canAllow], [false, false, 'closed', 'allowed', false]);
  assert.match(sentLine(v.p), /^Allow sent from A phone at /);
  assert.equal(s.open, 0);
  // A read that began before the answer still says open: it can't bring the buttons back.
  assert.equal(homeCard(applyStatus(s, status(card()), NOW + 20), NOW + 20).p.view, 'closed');
  assert.ok(homeCard(applyStatus(s, status(null), NOW + 6000), NOW + 6000), 'none open: it still says what was sent');
  assert.ok(homeCard(s, NOW + CLOSED_CARD_MS));
  assert.equal(homeCard(s, NOW + 5 + CLOSED_CARD_MS), null);
  assert.equal(homeCard(applyDismiss(s, 'aaaaa'), NOW + 10), null);
  assert.equal(applyDismiss(s, 'zzzzz'), s, 'another card\'s Dismiss changes nothing');
  assert.equal(applyAnswer(s, 'zzzzz', { state: 'denied' }, NOW), s);
  // An answer with no time of its own is timed here.
  assert.equal(applyAnswer(open, 'aaaaa', { state: 'denied' }, NOW + 7).card.answeredAt, NOW + 7);
});

test('a refresh that failed: the card stays and says it could not be checked; the next good read clears that', () => {
  const s = applyStatus(NO_CARD, status(card()), NOW);
  for (const err of [new TypeError('Failed to fetch'), refusal(500), refusal(502), null]) {
    const v = homeCard(applyFailure(s, err), NOW);
    assert.deepEqual([v.live, v.note], [true, UNCHECKED_LINE]);
  }
  assert.equal(UNCHECKED_LINE, "Couldn't check this card just now. It may already be answered.");
  assert.equal(homeCard(applyStatus(applyFailure(s, null), status(card()), NOW), NOW).note, null);
  const answered = applyAnswer(s, 'aaaaa', { state: 'denied', answeredAt: NOW }, NOW);
  assert.equal(homeCard(applyFailure(answered, null), NOW).note, null, 'an answered card needs no check');
});

test('not paired, not the owner, or no chat here: no card at all', () => {
  const s = applyStatus(NO_CARD, status(card()), NOW);
  for (const code of [401, 403, 404]) assert.deepEqual(applyFailure(s, refusal(code)), NO_CARD, String(code));
});

test('a card past its time says so and offers nothing', () => {
  const s = applyStatus(NO_CARD, status(card('aaaaa', { expiresAt: NOW + MIN })), NOW);
  const v = homeCard(s, NOW + MIN);
  assert.deepEqual([v.live, v.p.view, v.p.canAllow, v.more], [false, 'expired', false, null]);
});

// ---- never one open card for another under a finger ----

test('the open card is never swapped for another: it closes first, for CLOSED_HOLD_MS at least, then the next comes up', () => {
  const a = applyStatus(NO_CARD, status(card('aaaaa'), 2), NOW);
  const t1 = NOW + 5000;
  const closed = applyStatus(a, status(card('bbbbb'), 1), t1);
  const v = homeCard(closed, t1);
  assert.deepEqual([v.id, v.live, v.gone], ['aaaaa', false, true], 'answered elsewhere: this one, closed, with no buttons');
  assert.equal(homeCard(applyStatus(closed, status(card('bbbbb')), t1 + CLOSED_HOLD_MS - 1), t1 + CLOSED_HOLD_MS - 1).id, 'aaaaa');
  const next = applyStatus(closed, status(card('bbbbb')), t1 + CLOSED_HOLD_MS);
  const w = homeCard(next, t1 + CLOSED_HOLD_MS);
  assert.deepEqual([w.id, w.live, w.gone], ['bbbbb', true, false]);
  assert.notEqual(w.key, v.key, 'a new card for React: its buttons wait their own second');
  // The same after an answer from here.
  const answered = applyAnswer(a, 'aaaaa', { state: 'denied', answeredAt: NOW }, NOW);
  assert.equal(homeCard(applyStatus(answered, status(card('bbbbb')), NOW + CLOSED_HOLD_MS - 1), NOW).id, 'aaaaa');
  assert.equal(homeCard(applyStatus(answered, status(card('bbbbb')), NOW + CLOSED_HOLD_MS), NOW + CLOSED_HOLD_MS).id, 'bbbbb');
});

test('closed somewhere else with nothing behind it: said plainly for a minute, and then nothing', () => {
  const s = applyStatus(applyStatus(NO_CARD, status(card()), NOW), status(null), NOW + 5000);
  assert.equal(homeCard(s, NOW + 5000).gone, true);
  assert.ok(homeCard(s, NOW + 5000 + ELSEWHERE_CARD_MS - 1));
  assert.equal(homeCard(s, NOW + 5000 + ELSEWHERE_CARD_MS), null);
  // It can't know why, or that it is closed for good, so it claims neither.
  assert.equal(GONE_LINE, 'The server no longer lists this one. If it is still open, it comes back here.');
  // A server that restarts loses its open cards for a moment and puts them back: shown anew.
  const back = applyStatus(s, status(card()), NOW + 9000);
  assert.deepEqual([homeCard(back, NOW + 9000).live, back.shownAt], [true, NOW + 9000]);
});

test('the same card redrawn is drawn in place; one dismissed comes back if the server lists it as open', () => {
  const s = applyStatus(NO_CARD, status(card()), NOW);
  const redrawn = applyStatus(s, status(card('aaaaa', { exact: 'ls' })), NOW + 5000);
  assert.equal(homeCard(redrawn, NOW + 5000).p.exact, 'ls');
  assert.equal(homeCard(redrawn, NOW + 5000).key, homeCard(s, NOW).key);
  // Gone for a moment (a server restart), dismissed, then listed again: it still waits, and
  // hidden it would keep every card behind it hidden too. It comes up as new, so it takes no
  // tap for its first second.
  const gone = applyStatus(s, status(null), NOW + 5000);
  const dismissed = applyDismiss(gone, 'aaaaa');
  assert.equal(homeCard(dismissed, NOW + 5000), null);
  const back = homeCard(applyStatus(dismissed, status(card(), 2), NOW + 9000), NOW + 9000);
  assert.deepEqual([back.id, back.live, back.more], ['aaaaa', true, '1 of 2. The next one shows after you answer.']);
  assert.notEqual(back.key, homeCard(s, NOW).key);
  assert.equal(homeCard(applyStatus(dismissed, status(card('bbbbb')), NOW + 9000), NOW + 9000).id, 'bbbbb');
  // A malformed answer is no card.
  for (const bad of [null, {}, { openPermission: {}, openPermissions: 1 }, { openPermission: card('ccccc', { state: 'expired' }) }, status(card(7))]) {
    assert.equal(homeCard(applyStatus(NO_CARD, bad, NOW), NOW), null, JSON.stringify(bad));
  }
});

// ---- counted once ----

// A wait as the server sends it: `cardSince` is its card's own time (card() above).
const wait = (extra = {}) => ({ who: 'Inventlead', run: 'Inventrun', tool: 'Bash', since: NOW - MIN, cardSince: NOW - MIN, row: null, chat: true, ...extra });
// As Waiting.jsx builds the panel; `home` is the card's state where the test has one.
const needs = (waits, view, state = {}, home = null) => {
  const b = besideCard(waits, view, NOW);
  const cards = waitingCards({ items: [], today: '2026-12-21', roster: { agents: [] }, toPushEnv: { status: 'ok', data: { repos: [] } }, approvalWaits: b.waits, openCard: b.count, stillOpen: stillOpen(home), now: NOW });
  return { b, v: waitingView(cards, state) };
};
const OPEN = homeCard(applyStatus(NO_CARD, status(card()), NOW), NOW);
const alertsN = v => v.tiles.find(t => t.id === 'alerts').n;

test('counting: the card and its own wait are one thing, whether or not the list has caught up', () => {
  // The list has it: the wait leaves the list, and its words go on the card.
  const one = needs([wait()], OPEN);
  assert.deepEqual([one.v.total, alertsN(one.v), one.v.shown.length, one.b.own], [1, 1, 0, wait()]);
  assert.equal(one.v.showing, 'Showing all 1.');
  // The list is a poll behind: one is added.
  const none = needs([], OPEN);
  assert.deepEqual([none.v.total, none.v.empty, none.b.own], [1, null, null], 'never "Nothing is waiting on you" beside an open card');
  // A card this page can only deny is no `chat: true` wait, and is still the same prompt.
  assert.equal(needs([wait({ chat: false })], OPEN).v.total, 1);
  // A hooks' wait opens a few seconds after its card; other prompts are their own.
  const several = needs([wait({ since: NOW - 3 * 60 * MIN, cardSince: null, run: null }), wait({ since: NOW - MIN + 6000 }), wait({ since: NOW - MIN + 90e3, cardSince: NOW - MIN + 84e3, run: 'Other' })], OPEN);
  assert.deepEqual([several.v.total, several.v.shown.length], [3, 2]);
  assert.equal(several.b.own.since, NOW - MIN + 6000);
  // A server from before the field: counted twice until its restart, and nobody named.
  const older = wait();
  delete older.cardSince;
  for (const w of [older, wait({ cardSince: null })]) {
    const o = needs([w], OPEN);
    assert.deepEqual([o.v.total, o.v.shown.length, o.b.own], [2, 1, null]);
  }
  // A card with no time of its own matches nothing, a wait with none included.
  const timeless = homeCard(applyStatus(NO_CARD, status(card('aaaaa', { relayedAt: null, openedAt: null })), NOW), NOW);
  assert.deepEqual([besideCard([wait({ cardSince: null }), older], timeless, NOW).own, needs([older], timeless).v.total], [null, 2]);
  // Two cards relayed in the same millisecond: it can't tell, so it hides and names neither.
  const same = needs([wait({ run: 'Other' }), wait()], OPEN);
  assert.deepEqual([same.v.total, same.b.own], [3, null]);
  // No card, or a server that sends no list: nothing changes.
  assert.deepEqual(besideCard([wait()], null, NOW), { waits: [wait()], own: null, count: 0 });
  assert.deepEqual(besideCard(null, OPEN, NOW), { waits: null, own: null, count: 1 });
});

test('counting: an answered card counts for nothing, and its wait stays away only while the list catches up', () => {
  const at = (ms, waits) => {
    const s = applyAnswer(applyStatus(NO_CARD, status(card()), NOW), 'aaaaa', { state: 'allowed', answeredAt: NOW }, NOW);
    return besideCard(waits, homeCard(s, NOW + ms), NOW + ms);
  };
  assert.deepEqual([at(1000, [wait()]).waits.length, at(1000, [wait()]).count], [0, 0]);
  assert.equal(at(ANSWERED_WAIT_MS, [wait()]).waits.length, 1, 'still waiting a minute on: it is real');
  const gone = homeCard(applyStatus(applyStatus(NO_CARD, status(card()), NOW), status(null), NOW), NOW);
  assert.deepEqual(besideCard([wait()], gone, NOW), { waits: [wait()], own: null, count: 0 });
});

// Ultron's M1 (12-21): matched by the nearest time, another agent's wait passed for the
// card's: its name on the card, and its prompt out of the list.
const B = wait({ run: 'Otherrun', since: NOW - MIN + 30e3, cardSince: NOW - MIN + 30e3 });

test('another prompt near the card is never taken for the card\'s own: not its name, not its place in the list', () => {
  // The card open here, and only the other one listed (the list is a poll behind).
  const ahead = needs([B], OPEN);
  assert.deepEqual([ahead.v.total, alertsN(ahead.v), ahead.b.own], [2, 2, null]);
  assert.match(ahead.v.shown[0].title, /Otherrun/);
  // The card answered here, and the other one listed: it still waits, and shows.
  const s = applyAnswer(applyStatus(NO_CARD, status(card()), NOW), 'aaaaa', { state: 'allowed', answeredAt: NOW }, NOW);
  const after = needs([B], homeCard(s, NOW), {}, s);
  assert.deepEqual([after.v.total, after.v.shown.length, after.v.empty], [1, 1, null]);
  assert.match(after.v.shown[0].title, /Otherrun/);
  assert.equal(needs([wait(), B], homeCard(s, NOW), {}, s).v.shown.length, 1, 'only its own wait stays out');
});

test('two prompts seconds apart, the hooks\' times kept: the card is matched by its own time, not by the nearest', () => {
  // Relayed at 0 s and 4 s, seen by the hooks at 5 s and 11 s: the first one's wait is one
  // second from the second card, whose own is seven away.
  const at = ms => NOW - MIN + ms;
  const first = wait({ since: at(5e3), cardSince: at(0) });
  const second = wait({ run: 'Otherrun', since: at(11e3), cardSince: at(4e3) });
  const shown = t => homeCard(applyStatus(NO_CARD, status(card('aaaaa', { relayedAt: t }), 2), NOW), NOW);
  for (const list of [[first, second], [second, first]]) {
    assert.equal(besideCard(list, shown(at(0)), NOW).own, first);
    const b = besideCard(list, shown(at(4e3)), NOW);
    assert.equal(b.own, second);
    assert.deepEqual(b.waits, [first]);
  }
});

test('"Nothing is waiting on you" is never said while the server counts an open request', () => {
  const two = applyStatus(NO_CARD, status(card(), 2), NOW);
  const answered = applyAnswer(two, 'aaaaa', { state: 'allowed', answeredAt: NOW }, NOW);
  const swapped = applyStatus(two, status(card('bbbbb'), 1), NOW);
  // Answered here, closed elsewhere, or dismissed, with another behind it that is not up yet
  // (the list a poll behind): no card is open here, and none of the words.
  for (const s of [answered, swapped, applyDismiss(answered, 'aaaaa'), applyDismiss(swapped, 'aaaaa')]) {
    assert.equal(stillOpen(s), true);
    for (const filter of [null, 'alerts']) assert.equal(needs([], homeCard(s, NOW), { filter }, s).v.empty, null);
    // Another tile's words are about its own list, and stay.
    assert.equal(needs([], homeCard(s, NOW), { filter: 'due' }, s).v.empty, 'Nothing that waits on you is due in the next 7 days.');
  }
  // None open: said, beside a closed card too.
  const last = applyAnswer(applyStatus(NO_CARD, status(card()), NOW), 'aaaaa', { state: 'allowed', answeredAt: NOW }, NOW);
  for (const s of [last, NO_CARD, null, undefined]) assert.equal(needs([], s ? homeCard(s, NOW) : null, {}, s).v.empty, 'Your list is empty.');
});

test('the panel\'s words and numbers with the card above the list', () => {
  const alert = i => ({ key: `limit:${i}`, kind: 'limit', text: `Limit ${i}` });
  const ask = i => ({ id: `t${i}`, text: `Item ${i}.`, lane: 'idea', tag: 'Planning', priority: 'P2', ask: { what: 'Pick one.', kind: 'do' } });
  const cards = (n, openCard, asks = 0) => waitingCards({ items: Array.from({ length: asks }, (_, i) => ask(i)), today: '2026-12-21', roster: { agents: [] }, toPushEnv: null, alerts: Array.from({ length: n }, (_, i) => alert(i)), openCard, now: NOW });
  assert.equal(waitingView(cards(0, 1, 12)).showing, 'Showing 10 of 13.');
  assert.equal(waitingView(cards(0, 1, 12)).more, 13);
  assert.equal(waitingView(cards(0, 0, 12)).showing, 'Showing 9 of 12.');
  // Alerts are never cut (board d6cc41df).
  assert.equal(waitingView(cards(12, 1)).showing, 'Showing all 13.');
  assert.equal(waitingView(cards(2, 1), { filter: 'alerts' }).showing, 'Showing 3 alerts and waits. Tap the tile again for all 3.');
  assert.equal(waitingView(cards(0, 1), { filter: 'alerts' }).empty, null);
  // Another tile's list is its own: the card is not counted into it.
  const due = waitingView(cards(2, 1), { filter: 'due' });
  assert.deepEqual([due.showing, due.empty], ['Showing 0 due soon. Tap the tile again for all 3.', 'Nothing that waits on you is due in the next 7 days.']);
  assert.equal(cards(0, undefined).openCard, 0);
});

// ---- when it asks ----

// A fake server and clock: `pair` and `status` are what the next requests answer (a
// function is called, an Error is thrown), `calls` what was asked.
function rig({ pair = { state: 'paired' }, st = status(null), answer = { state: 'allowed', answeredAt: NOW } } = {}) {
  const h = { pair, st, answer, calls: [], now: NOW, timers: new Map(), states: [], answered: 0 };
  let id = 0;
  const reply = async (name, v) => { h.calls.push(name); const x = typeof v === 'function' ? await v() : v; if (x instanceof Error) throw x; return x; };
  h.ctl = createHomeCard({
    api: {
      pairStatus: () => reply('pair', h.pair), chatStatus: () => reply('status', h.st),
      answerPermission: (requestId, behavior, shown) => { h.sent = { requestId, behavior, shown }; return reply('answer', h.answer); }
    },
    onState: s => h.states.push(s), onAnswered: () => { h.answered++; }, clock: () => h.now,
    setTimer: (fn, ms) => { h.timers.set(++id, { fn, at: h.now + ms, ms }); return id; }, clearTimer: t => h.timers.delete(t)
  });
  h.settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
  h.next = () => { assert.equal(h.timers.size, 1, 'one timer at a time'); return [...h.timers.values()][0].ms; };
  h.go = async ms => {
    h.now += ms;
    for (const [t, x] of [...h.timers]) if (x.at <= h.now) { h.timers.delete(t); x.fn(); }
    await h.settle();
  };
  h.view = () => homeCard(h.ctl.state(), h.now);
  return h;
}

test('asking: pairing first, then the status; every 30 s, and every 5 s while a card is open', async () => {
  const h = rig();
  h.ctl.start();
  await h.settle();
  assert.deepEqual(h.calls, ['pair', 'status']);
  assert.equal(h.next(), POLL_MS);
  h.st = status(card());
  await h.go(POLL_MS);
  assert.deepEqual(h.calls, ['pair', 'status', 'status'], 'pairing is asked once');
  assert.equal(h.view().live, true);
  assert.equal(h.next(), CARD_POLL_MS);
  assert.equal(CARD_POLL_MS, 5000);
  h.st = status(null);
  await h.go(CARD_POLL_MS);
  assert.equal(h.view().gone, true);
  assert.equal(h.next(), POLL_MS);
});

test('asking: an unpaired device gets one harmless request each 30 s, no status and no card', async () => {
  const h = rig({ pair: { state: 'none' }, st: status(card()) });
  h.ctl.setWaits([wait()]);
  h.ctl.start();
  await h.settle();
  await h.go(POLL_MS);
  assert.deepEqual(h.calls, ['pair', 'pair']);
  assert.equal(h.view(), null);
  assert.equal(h.next(), POLL_MS, 'the list\'s wait is no reason to hurry: this page can\'t answer it');
  // Paired meanwhile: found by itself. Revoked: the card goes, and it asks about pairing again.
  h.pair = { state: 'paired' };
  await h.go(POLL_MS);
  assert.equal(h.view().live, true);
  h.st = refusal(401);
  await h.go(CARD_POLL_MS);
  assert.equal(h.view(), null);
  h.pair = { state: 'none' };
  h.calls.length = 0;
  await h.go(POLL_MS);
  assert.deepEqual(h.calls, ['pair']);
});

test('asking: nothing while stopped (hidden, or another tab), at once on coming back, and an old answer counts for nothing', async () => {
  const h = rig({ st: status(card()) });
  await h.settle();
  h.ctl.setWaits([wait()]);
  await h.settle();
  assert.deepEqual(h.calls, [], 'nothing before start');
  let free;
  h.st = () => new Promise(r => { free = r; });
  h.ctl.start();
  await h.settle();
  h.ctl.stop();
  assert.equal(h.timers.size, 0);
  free(status(card('bbbbb')));
  await h.settle();
  assert.equal(h.view(), null, 'the answer came after the page was hidden');
  assert.equal(h.timers.size, 0, 'and started no timer');
  h.calls.length = 0;
  h.ctl.setWaits([]);
  h.st = status(card());
  h.ctl.start();
  await h.settle();
  assert.equal(h.view().id, 'aaaaa');
  assert.ok(h.calls.includes('status'));
  h.ctl.stop();
  h.ctl.reset();
  assert.equal(h.view(), null, 'off the Overview it starts afresh');
});

test('asking: a new wait in the dashboard\'s list is looked at once; the same list again is not', async () => {
  const h = rig();
  h.ctl.start();
  await h.settle();
  h.calls.length = 0;
  h.st = status(card());
  h.ctl.setWaits([wait()]);
  await h.settle();
  assert.deepEqual(h.calls, ['status']);
  h.ctl.setWaits([wait()]);
  await h.settle();
  assert.deepEqual(h.calls, ['status']);
  assert.equal(cardPollDelay({ paired: true, open: 0 }, [wait()]), CARD_POLL_MS);
  assert.equal(cardPollDelay({ paired: true, open: 0 }, [wait({ chat: false })]), POLL_MS, 'a prompt at a terminal is not this page\'s');
  assert.equal(cardPollDelay({ paired: true, open: 2 }, null), CARD_POLL_MS);
  assert.equal(cardPollDelay({ paired: false, open: 2 }, [wait()]), POLL_MS);
});

test('asking: a request that never answers counts as failed after 15 s, and another is made', async () => {
  const h = rig({ st: status(card()) });
  h.ctl.start();
  await h.settle();
  h.st = () => new Promise(() => {});
  await h.go(CARD_POLL_MS);
  assert.equal(h.next(), READ_TIMEOUT_MS);
  assert.equal(h.view().note, null);
  h.calls.length = 0;
  await h.go(READ_TIMEOUT_MS);
  assert.equal(h.view().note, UNCHECKED_LINE);
  assert.deepEqual(h.calls, ['status']);
});

// ---- the answer ----

test('the answer carries the hash of the copy the tap was made on, and the page then reloads its list', async () => {
  const h = rig({ st: status(card()) });
  h.ctl.start();
  await h.settle();
  const copy = shownInput(h.view().p);
  assert.deepEqual(await h.ctl.verdict('aaaaa', 'allow', copy), { ok: true });
  assert.deepEqual(h.sent, { requestId: 'aaaaa', behavior: 'allow', shown: await sha256Hex(copy) });
  assert.deepEqual([h.view().p.state, h.view().p.answeredBy, h.answered], ['allowed', 'A phone', 1]);
  assert.equal(h.next(), CLOSED_HOLD_MS, 'and looks for the next card once this one has been seen closed');
  h.st = status(card('bbbbb'));
  await h.go(CLOSED_HOLD_MS);
  assert.deepEqual([h.view().id, h.view().live], ['bbbbb', true]);
  // An older copy than the one now shown is what gets hashed, so the server refuses it.
  await h.ctl.verdict('bbbbb', 'deny', 'an older copy');
  assert.equal(h.sent.shown, await sha256Hex('an older copy'));
});

test('409 "changed": the card is redrawn as it is now and nothing is answered; any other refusal is said', async () => {
  const h = rig({ st: status(card()), answer: refusal(409, { error: 'the card changed', changed: true, request: card('aaaaa', { exact: 'ls -la' }) }) });
  h.ctl.start();
  await h.settle();
  const copy = shownInput(h.view().p);
  assert.deepEqual(await h.ctl.verdict('aaaaa', 'allow', copy), { ok: false, error: 'this request changed while it was on screen; read the card again before answering' });
  assert.deepEqual([h.view().live, h.view().p.exact, h.answered], [true, 'ls -la', 0]);
  assert.notEqual(shownInput(h.view().p), copy, 'so its buttons wait a second (cardWords)');
  assert.equal(h.next(), CARD_POLL_MS);
  h.answer = refusal(409, { error: 'already answered' });
  assert.deepEqual(await h.ctl.verdict('aaaaa', 'deny', copy), { ok: false, error: 'already answered' });
  assert.equal(h.view().live, true);
  h.answer = refusal(401, { error: 'this device is not paired' });
  assert.equal((await h.ctl.verdict('aaaaa', 'deny', copy)).ok, false);
  assert.equal(h.view(), null);
  // Over a card that is not open any more, a redraw changes nothing.
  const closed = applyAnswer(applyStatus(NO_CARD, status(card()), NOW), 'aaaaa', { state: 'denied', answeredAt: NOW }, NOW);
  assert.equal(applyChanged(closed, card(), NOW), closed);
  const open = applyStatus(NO_CARD, status(card()), NOW);
  assert.equal(applyChanged(open, card('bbbbb'), NOW), open);
});

test('nothing is sent for a card that is not the open one on the page, or with no copy to say what was shown', async () => {
  const h = rig({ st: status(card()) });
  h.ctl.start();
  await h.settle();
  h.calls.length = 0;
  assert.equal((await h.ctl.verdict('bbbbb', 'allow', 'x')).ok, false);
  assert.equal((await h.ctl.verdict('aaaaa', 'allow', undefined)).error, 'this card cannot say what it showed; reload');
  h.st = status(null);
  await h.go(CARD_POLL_MS);
  assert.equal((await h.ctl.verdict('aaaaa', 'allow', 'x')).error, 'this request is no longer on the page');
  assert.ok(!h.calls.includes('answer'));
  h.ctl.dismiss('aaaaa');
  assert.equal(h.view(), null);
});

test('a read under way when the tap is made can\'t undo the answer', async () => {
  const h = rig({ st: status(card()) });
  h.ctl.start();
  await h.settle();
  let free;
  h.st = () => new Promise(r => { free = r; });
  await h.go(CARD_POLL_MS);
  await h.ctl.verdict('aaaaa', 'deny', shownInput(card()));
  free(status(null));
  await h.settle();
  assert.deepEqual([h.view().gone, h.view().p.view], [false, 'closed'], 'it still says what was sent');
  assert.equal(h.next(), CLOSED_HOLD_MS);
});

test('a read that ends while an answer is on its way changes nothing: the card stays put under the finger', async () => {
  const h = rig({ st: status(card()) });
  h.ctl.start();
  await h.settle();
  let freeRead; let freeAnswer;
  h.st = () => new Promise(r => { freeRead = r; });
  h.answer = () => new Promise(r => { freeAnswer = r; });
  await h.go(CARD_POLL_MS);
  const sent = h.ctl.verdict('aaaaa', 'allow', shownInput(card()));
  await h.settle();
  freeRead(status(card('bbbbb')));
  await h.settle();
  assert.deepEqual([h.view().id, h.view().live], ['aaaaa', true]);
  freeAnswer({ state: 'allowed', answeredAt: NOW });
  assert.deepEqual(await sent, { ok: true });
  assert.deepEqual([h.view().id, h.view().p.state], ['aaaaa', 'allowed']);
});

// ---- the wiring (no React in these tests: the source is read) ----

const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');

test('the Overview never opens the chat\'s stream, so its pushes keep coming', () => {
  for (const f of ['useHomeCard.js', 'HomeCard.jsx', 'Waiting.jsx', '../lib/orbit/home-card.js']) assert.doesNotMatch(src(f), /EventSource|streamUrl|useChat/, f);
  assert.match(src('OrbitApp.jsx'), /useChat\(\{ active: route\.tab === 'chat' \}\)/);
  assert.match(src('OrbitApp.jsx'), /useHomeCard\(\{ active: isOverview, waits: payload\?\.approvalWaits \?\? null, onAnswered: refresh \}\)/);
  assert.match(src('useHomeCard.js'), /if \(!active \|\| !visible\) return undefined;\s*ctl\.start\(\);/);
  assert.match(src('useHomeCard.js'), /if \(!active\) ctl\.reset\(\);/);
});

test('the card is the Chat tab\'s own, in one fixed place, and takes no tap for its first second', () => {
  const chat = src('Chat.jsx');
  assert.match(chat, /export function PermissionCard\(\{ p, chat, now, hold = false, rest = null \}\)/);
  assert.equal(chat.match(/disabled=\{off\}/g)?.length, 2, 'Deny and Allow both');
  assert.match(chat, /<PermissionCard key=\{p\.requestId\} p=\{p\} chat=\{chat\} now=\{now\} hold=\{held \|\| moved\} rest=\{\(\) => bottom\.current\} \/>/);
  assert.match(chat, /const \{ held \} = useOutBox\(\);/, 'the Chat tab holds for the second after Stepping out filled its box');
  assert.match(chat, /const moved = useHeld\(`\$\{cards\.map\(p => `\$\{p\.requestId\}:\$\{p\.view\}:\$\{canClear\(p\)\}`\)\.join\(' '\)\} \$\{askShown\} \$\{Boolean\(askLostText\)\}`, SETTLE_MS\);/, 'and after any card came, ended or went');
  const home = src('HomeCard.jsx');
  assert.match(home, /<PermissionCard p=\{card\.p\} chat=\{home\} now=\{now\} hold=\{!settled\} rest=\{rest\} \/>/);
  assert.match(home, /setTimeout\(\(\) => setSettled\(true\), SETTLE_MS\)/);
  assert.equal(SETTLE_MS, 1000);
  assert.match(home, /className="o-chat o-wait-ok"/);
  const panel = src('Waiting.jsx');
  const at = panel.indexOf('{card && !covered && <HomeCard key={card.key} card={card} own={beside.own} home={home} now={now} />}');
  assert.ok(at > panel.indexOf('view.tiles.map') && at < panel.indexOf('{loading ? <p') && at < panel.indexOf('view.shown.slice'), 'after the tiles, before the list, board loaded or not');
  const needs = src('../lib/orbit/needs.js');
  assert.match(needs, /besideCard\(payload\?\.approvalWaits \?\? null, card, now, home\?\.state\?\.answered\)/);
  assert.match(needs, /approvalWaits: beside\.waits, openCard: beside\.count, stillOpen: stillOpen\(home\?\.state\),/);
});
