// The open approval card at the top of Needs you (board 4a8037e0): what the Overview
// knows of it, when it asks the server, and what it shows. Plain functions and one small
// controller with its clock, timers and requests passed in, checked by
// web/test/orbit-home-card.test.js; useHomeCard.js only ties it to React.
//
// The Overview asks (GET /api/chat/status, which carries the first open card in full and
// how many are open) and never opens the chat's stream: an open stream tells the server
// this device is looking at the chat, and its "New message" pushes then stop
// (server/lib/chat-push.mjs). The status route marks nothing.
//
// Every rule of the Chat tab's card holds: the card is judged by the same permissionView
// (the approver mark, the server's reasons, the Deny-only window), drawn by the same
// PermissionCard (one tap answers, and none counts in a card's first second), and answered with the hash of the copy the
// tap was made on. One rule is the Overview's own, since it shows one card at a time in
// one place: an open card is never swapped for another under a finger. A card that stops
// being the first open one is first shown as closed, with no Allow or Deny, for at least
// CLOSED_HOLD_MS; and a card that has just come up takes no tap for SETTLE_MS. A card that is
// over goes by itself (HomeCard.jsx), but not one his own tap failed on (NEXT §195).
import { readRefused, readOlder, readNightCard, isRefused } from './refused.js';
import { permissionView, cardGone, changedCard, sha256Hex, ELSEWHERE_CARD_MS, SENT_SHOWN_MS, afterFailedTap, failedTap, pendingTap, failedLine, tapAnswer, tapWait } from './chat.js';
import { POLL_MS } from './unseen.js';

export const CARD_POLL_MS = 5000;
export const CLOSED_HOLD_MS = SENT_SHOWN_MS;
export const SETTLE_MS = 1000;
// A read with no answer by then counts as failed, and another is made.
export const READ_TIMEOUT_MS = 15_000;
// How long an answered card's own wait stays out of the list: the list is a poll behind.
// Longer than that and the wait is real (Claude Code did not take the answer), so it shows.
export const ANSWERED_WAIT_MS = 60e3;
// How long a card whose time is up stays here with no word that it was refused (NEXT §180).
export const NO_WORD_MS = 3 * 60e3;

// Nothing known: before the first read, and on a device that is not paired.
export const NO_CARD = Object.freeze({
  paired: false,    // the last read came back for a paired device
  card: null,       // the request shown, as the server sent it
  gone: false,      // it was open here and the server no longer lists it first
  closedAt: null,   // when it closed on this page (this device's clock)
  shownAt: null,    // when it came up on this page
  before: null,     // the tap that failed on the card before it, if it went unread (chat.js, failedTap)
  answered: [],     // the cards answered here in the last minute, { since, at }, on the page still or not
  open: 0,          // how many requests are open
  approvals: null, device: null,
  refused: [],      // the cards that refused themselves, until he taps their line (refused.js)
  refusedOlder: null, // the ones before those listed, counted (refused.js, readOlder), or null
  cardLimit: null,  // how long a card waits before it refuses itself, or null when none does
  nightCard: null,  // the shorter wait at night with nobody here, { minutes, from, until } (refused.js), or null
  failed: false     // the last read failed: the card may be old
});

const isLive = (state, now) => state.card !== null && !state.gone && permissionView(state.card, now)?.view === 'open';
const sinceOf = card => card?.relayedAt ?? card?.openedAt ?? null;
const closedSince = state => state.closedAt ?? state.card?.expiresAt ?? 0;
// (Over one that still says his tap failed: the words go on with the next card, as its note.)
const show = (state, card, now) => ({ ...state, card, gone: false, closedAt: null, shownAt: now, before: state.card?.requestId !== card.requestId ? afterFailedTap(state.card)?.failed ?? null : null });

// His own tap on the card shown still waits for its answer (Ultron's M2, 12-23). Until that comes
// no other card takes its place and it does not go: it says how it stands, whatever is listed.
const isPending = state => state.card?.failed?.pending === true;
function whilePending(state, base, card, over, now) {
  const held = state.card;
  if (over !== null) return { ...base, closedAt: state.closedAt ?? now, card: { ...held, state: 'refused', refusedAt: over.refusedAt, refusedAs: over.as } };
  if (card?.requestId === held.requestId) return { ...base, closedAt: null, card: { ...card, failed: held.failed } };
  return held.state === 'open' ? { ...base, closedAt: now, card: afterFailedTap(held) } : base;
}

// A status answer. The same request again is drawn as it is now (a gained exact text, a
// mark), in place. Another request, or none, closes the one shown first; the next one
// comes up only once that has been seen closed. One the viewer dismissed that the server
// lists as open is shown again: it still waits, and it stands before any behind it.
export function applyStatus(state, s, now) {
  const next = s?.openPermission;
  const card = next && typeof next.requestId === 'string' && next.state === 'open' ? next : null;
  const base = {
    ...state, paired: true, failed: false, open: Number.isInteger(s?.openPermissions) ? s.openPermissions : 0,
    approvals: s?.approvals ?? null, device: s?.device ?? null,
    refused: readRefused(s?.refused), refusedOlder: readOlder(s?.refusedOlder), cardLimit: Number.isFinite(s?.cardLimit) ? s.cardLimit : null, nightCard: readNightCard(s?.nightCard)
  };
  // One that refused itself since: its line stands in its place, and nothing else was closed. Where
  // it could still be answered here (this clock is behind), the next one waits out the closed hold,
  // so that none comes up under a finger.
  const over = state.card !== null ? base.refused.find(r => isRefused([r], state.card)) ?? null : null;
  if (isPending(state)) return whilePending(state, base, card, over, now);
  if (over !== null || state.card?.state === 'refused') {
    if (!card || card.requestId === state.card.requestId) return applyDismiss(base, state.card.requestId);
    if (isLive(state, now)) return { ...base, closedAt: now, card: { ...state.card, state: 'refused', refusedAt: over.refusedAt, refusedAs: over.as } };
    return state.card.state === 'refused' && now - closedSince(state) < CLOSED_HOLD_MS ? base : show(base, card, now);
  }
  const held = state.card;
  if (held === null) return card ? show(base, card, now) : base;
  if (card && card.requestId === held.requestId) {
    // Answered from here: an older answer to the read says "open", and is too late.
    if (held.state !== 'open' && held.state !== 'unsure') return base;
    // Put back by the server (a restart of it brings its open cards back): shown anew.
    return state.gone || held.state === 'unsure' ? show(base, card, now) : { ...base, card: held.failed ? { ...card, failed: held.failed } : card };
  }
  // (One his own tap failed on says that, and stays until he has read it.)
  if (isLive(state, now)) return held.failed ? { ...base, closedAt: now, card: afterFailedTap(held) } : { ...base, gone: true, closedAt: now };
  return card && now - closedSince(state) >= CLOSED_HOLD_MS ? show(base, card, now) : base;
}

// A read that failed. A refusal (not paired, not the owner, no chat here) means there is
// no card for this device; anything else keeps what is shown and says it wasn't checked.
export function applyFailure(state, err) {
  return [401, 403, 404].includes(err?.status) ? { ...NO_CARD } : { ...state, failed: true };
}
export const applyAnswer = (state, requestId, r, now) => (state.card?.requestId !== requestId ? state : {
  ...state, gone: false, closedAt: now, before: null,
  open: state.card.state === 'open' ? Math.max(0, state.open - 1) : state.open, // (else the server's count is without it)
  answered: [...state.answered.filter(a => now - a.at < ANSWERED_WAIT_MS), { since: sinceOf(state.card), at: now }],
  card: { ...state.card, state: r?.state, answeredBy: state.device?.name ?? null, answeredAt: r?.answeredAt ?? now, failed: null }
});
// A tap that was not taken, or got no answer: kept on the card (chat.js, failedTap).
export const applyFailedTap = (state, requestId, failed) => (state.card?.requestId !== requestId ? state : { ...state, card: { ...state.card, failed } });
// The card a refused tap brought back (409 with `changed`), over an open copy only.
export const applyChanged = (state, card, now) => (isLive(state, now) && state.card.requestId === card?.requestId ? { ...state, card } : state);
export const applyDismiss = (state, requestId) => (state.card?.requestId !== requestId ? state
  : { ...state, card: null, gone: false, closedAt: null, shownAt: null, before: null });

// ---- what shows ----

// A server that has just restarted can list none of its open cards for a moment, so this
// says only what the page knows.
export const GONE_LINE = 'The server no longer lists this one. If it is still open, it comes back here.';
export const UNCHECKED_LINE = "Couldn't check this card just now. It may already be answered.";
export const beforeLine = failed => `The card before this one: ${failedLine(failed).replace(/^[YN]/, c => c.toLowerCase())}`;
export const moreLine = open => (Number.isInteger(open) && open > 1 ? `1 of ${open}. The next one shows after you answer.` : null);

// Null for nothing to show, else { id, key, live, gone, p, more, note, since, answeredAt }:
// `p` is PermissionCard's (permissionView's), `live` whether it still waits for an answer
// here, `key` this showing of it (React's key: a card that comes up again starts anew).
export function homeCard(state, now) {
  if (!state?.card) return null;
  const p = permissionView(state.card, now, { approver: state.device?.approver === true, approvals: state.approvals });
  const live = !state.gone && p.view === 'open';
  if (state.gone ? now - state.closedAt >= ELSEWHERE_CARD_MS : cardGone(p, now)) return null;
  // Its time is long past and no word came: answered at the terminal, or let go in a restart.
  if (!state.gone && p.view === 'expired' && Number.isFinite(p.refusesAt) && now - p.refusesAt >= NO_WORD_MS) return null;
  return {
    id: state.card.requestId, key: `${state.card.requestId}:${state.shownAt}`, live, gone: state.gone, p,
    more: live ? moreLine(state.open) : null,
    note: live ? (state.failed ? UNCHECKED_LINE : state.before ? beforeLine(state.before) : null) : null,
    since: sinceOf(state.card),
    answeredAt: !state.gone && p.view === 'closed' ? state.closedAt : null
  };
}

// The dashboard's approval waits beside the card: `waits` without the card's own prompt,
// which the card now stands for, `own` that wait (its words say who asks), and `count`,
// what the card adds to Needs you: one while it is open. Its wait is the one that carries the
// card's own time (`cardSince`, server/lib/approval-wait.mjs), never the nearest in time: two
// prompts can start seconds apart, and the wrong one would put another agent's name on the
// card and take a prompt that still waits out of the list (Ultron's M1, 12-21). With no such
// wait (a read ahead of the list, a server older than the field), or two of them, nothing
// leaves the list and nobody is named: a prompt may count twice, never not at all.
// `answered`: the state's, whose cards may have gone from the page by now; their waits stay out
// for the same minute.
export function besideCard(all, card, now, answered = []) {
  const count = card?.live ? 1 : 0;
  const past = answered.filter(a => Number.isFinite(a.since) && a.since !== card?.since && now - a.at < ANSWERED_WAIT_MS).map(a => a.since);
  const only = w => all.filter(x => x?.cardSince === w.cardSince).length === 1;
  const waits = Array.isArray(all) && past.length > 0 ? all.filter(w => !(past.includes(w?.cardSince) && only(w))) : all;
  return withOwn(waits, card, now, count);
}
function withOwn(waits, card, now, count) {
  const none = { waits, own: null, count };
  const answered = Number.isFinite(card?.answeredAt) && now - card.answeredAt < ANSWERED_WAIT_MS;
  if (!Array.isArray(waits) || !(count === 1 || answered) || !Number.isFinite(card.since)) return none;
  const mine = waits.filter(w => w?.cardSince === card.since);
  return mine.length !== 1 ? none : { waits: waits.filter(w => w !== mine[0]), own: mine[0], count };
}

// Whether the server's last answer listed an open request, shown here now or not (one just
// closed or dismissed can have another behind it): "Nothing is waiting on you" is not said.
export const stillOpen = state => (state?.open ?? 0) > 0;

// ---- when it asks ----

// Every 5 s while a card is open, or while the dashboard lists one this page could
// answer, or one that is about to refuse itself; else as often as the Chat tab's badge does.
export const cardPollDelay = (state, waits, now = Date.now()) =>
  (state.paired && (state.open > 0 || (Array.isArray(waits) ? waits : []).some(w => w?.chat === true || Number.isFinite(w?.refusesAt))
    || (Number.isFinite(state.card?.refusesAt) && now - state.card.refusesAt < NO_WORD_MS)) ? CARD_POLL_MS : POLL_MS);
const waitsKey = waits => (Array.isArray(waits) ? waits : []).map(w => `${w?.since}:${w?.chat === true}`).join(' ');

// `api` is chatApi's pairStatus, chatStatus and answerPermission. It reads only between
// start() and stop() (the Overview in view). Reads never overlap: a later one, or a tap,
// makes an earlier one's answer count for nothing, so an old "open" can't undo an answer.
export function createHomeCard({ api, onState = () => {}, onAnswered = () => {}, hash = sha256Hex, clock = () => Date.now(), setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id) }) {
  let state = NO_CARD;
  let waits = [];
  let running = false;
  let timer = null;
  let turn = 0;
  const put = next => { if (next !== state) { state = next; onState(state); } };
  const later = (fn, ms) => { clearTimer(timer); timer = running ? setTimer(fn, ms) : null; };

  async function read() {
    if (!running) return;
    const mine = ++turn;
    later(() => { put(applyFailure(state, null)); read(); }, READ_TIMEOUT_MS);
    try {
      // /api/pair/status answers 200 to any device, so one that isn't paired takes no 401.
      const paired = state.paired || (await api.pairStatus())?.state === 'paired';
      if (mine !== turn) return;
      if (!paired) put(NO_CARD);
      else {
        const s = await api.chatStatus();
        if (mine !== turn) return;
        put(applyStatus(state, s, clock()));
      }
    } catch (err) {
      if (mine !== turn) return;
      put(applyFailure(state, err));
    }
    later(read, cardPollDelay(state, waits, clock()));
  }

  // The Chat tab's verdict (useChat.js), with its words: the hash of the copy the tap was
  // made on, and on a 409 "changed" the card as it is now, to be read again.
  async function verdict(requestId, behavior, copy) {
    if (!isLive(state, clock()) || state.card.requestId !== requestId) return { ok: false, error: 'this request is no longer on the page' };
    if (typeof copy !== 'string') return { ok: false, error: 'this card cannot say what it showed; reload' };
    turn++;
    put(applyFailedTap(state, requestId, pendingTap(behavior)));
    later(read, READ_TIMEOUT_MS);
    let sent = false;
    try {
      const shown = await hash(copy);
      sent = true;
      const r = tapAnswer(await api.answerPermission(requestId, behavior, shown));
      turn++;
      put(applyAnswer(state, requestId, r, clock()));
      later(read, CLOSED_HOLD_MS);
      onAnswered();
      return { ok: true };
    } catch (err) {
      turn++;
      const fresh = changedCard(err, requestId);
      if (err?.status === 401) put(applyFailure(state, err));
      else if (fresh) {
        put(applyChanged(state, fresh, clock()));
        if (isPending(state)) put(applyFailedTap(state, requestId, { tap: behavior, unsure: false })); // its copy was closed by then
      } else put(applyFailedTap(state, requestId, sent ? failedTap(behavior, err) : { tap: behavior, unsure: false }));
      later(read, CARD_POLL_MS);
      return { ok: false, error: fresh ? 'this request changed while it was on screen; read the card again before answering' : String(err?.message ?? err), ...tapWait(err, clock()) };
    }
  }

  return {
    state: () => state,
    start() { running = true; read(); },
    stop() { running = false; turn++; clearTimer(timer); timer = null; },
    // Off the Overview: the card may be answered on the Chat tab meanwhile, so start afresh.
    // (But for a card his tap still waits on: he reads what came of it when he is back.)
    reset() { if (!isPending(state)) put(NO_CARD); },
    // The dashboard's waits: a change in them (a new prompt, one gone) is read at once.
    setWaits(list) {
      const changed = waitsKey(list) !== waitsKey(waits);
      waits = list;
      if (changed && running) read();
    },
    verdict,
    // After a tap on the line about a refused card: what stands now.
    again: () => { read(); },
    dismiss: requestId => put(applyDismiss(state, requestId))
  };
}
