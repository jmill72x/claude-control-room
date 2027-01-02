// The Chat tab's pure logic (jarvis-os-chat-spec.md, C5): merging what the
// server sends with what the page has, the ticks, the status banner, the photo
// resize and the retry-safe ids. Checked by web/test/orbit-chat.test.js; the
// components in src/orbit/Chat.jsx only render what these return.

import { markdownPlain } from './markdown.js';
import { stuckSince } from './runbook.js';
import { clock } from './page.js';
import { refBody } from './ask-about.js';
import { rowRefused } from './refused.js';
import { APP_OR_MINI } from './live.js';

// A card's window when the server sends no `expiresAt` (an older server): the old
// 10 minutes. A server now sends how long the channel holds the request, up to 12 h.
export const PERMISSION_TTL_MS = 10 * 60e3;
export const SLOW_AFTER_MS = 10 * 60e3;
export const PHOTO_LONG_EDGE = 1568;
export const PHOTO_QUALITY = 0.85;
export const MAX_TEXT = 8000;
export const PAGE = 50;

const pad2 = n => String(n).padStart(2, '0');
// HH:MM in local time, as the banner and the timestamps say it.
export const hhmm = at => {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '--:--' : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

// ---- pairing ----

// The pairing screen's name box starts filled (2026-11-11): with only a
// placeholder, "Get a code" stayed greyed out and looked broken. From the user
// agent: iPadOS reports itself as a Mac, so a Mac with a touch screen is an iPad.
export function defaultDeviceName({ userAgent = '', maxTouchPoints = 0 } = {}) {
  const ua = String(userAgent);
  if (/\biPhone\b/.test(ua)) return 'iPhone';
  if (/\biPad\b/.test(ua)) return 'iPad';
  if (/\bMacintosh\b/.test(ua)) return Number(maxTouchPoints) > 1 ? 'iPad' : 'Mac';
  return 'This device';
}

// ---- the message list ----

// Whether the thread still follows its end, after a scroll: near the end it does, and only his
// own way up takes that away. The page's glide down to the end passes far from it, and what
// grows down there (the buttons under a message that failed; board 0c5390ba) moves the end off
// with no scroll at all: neither counts as leaving.
export const NEAR_END_PX = 160;
export const followsEnd = (was, { distance, up }) => distance < NEAR_END_PX || (was && !up);

// He opens the Chat, comes back to it, or taps an alert about a message, and stands at the newest
// one. What came meanwhile reaches the page only after that, all at once and taller than NEAR_END_PX,
// so the thread is arriving until the page has it (useChat.js, `caught`) and ARRIVE_MS more, for
// pictures and the names of items. `why`: 'open', 'back' or 'alert'. Back within AWAY_MS to where he
// had gone up to read, he finds that place again. `named`: a link leads to one message, and stays there.
export const AWAY_MS = 5 * 60e3;
export const ARRIVE_MS = 3_000;
export const goesToEnd = ({ why, following, away = 0, named = false }) => why === 'alert' || (!named && (why === 'open' || following || away >= AWAY_MS));
// What the thread does when it has grown: 'jump' or 'glide' to its end, 'wait' (his finger is on the
// page, or it still scrolls: ask again soon), or null, stay. `mine`: his own message is the newest.
// Once it has arrived, a message taller than NEAR_END_PX leaves the view where it is.
export function endMove({ first = false, mine = false, arriving, following, distance, busy = false }) {
  if (first) return 'jump';
  if (mine) return 'glide';
  if (arriving && following) return busy ? 'wait' : 'jump';
  return distance < NEAR_END_PX ? 'glide' : null;
}
// Whether his hand is on the page: a finger down, or a touch, the wheel, a key or the scroll they
// set off this short a time ago (a flick runs on by itself). A finger whose end was never told
// (what it touched is gone from the page) counts for HELD_MS at the most.
export const HAND_MS = 300;
export const HELD_MS = 10e3;
export function watchHand({ target, clock = () => performance.now() }) {
  let down = false;
  let last = -Infinity;
  const touch = e => { down = e.touches.length > 0; last = clock(); };
  const other = () => { last = clock(); };
  const scrolled = () => { if (clock() - last < HAND_MS) last = clock(); };
  const heard = [['touchstart', touch], ['touchmove', touch], ['touchend', touch], ['touchcancel', touch],
    ['pointerdown', other], ['wheel', other], ['keydown', other], ['scroll', scrolled]];
  const opts = { capture: true, passive: true };
  for (const [type, fn] of heard) target.addEventListener(type, fn, opts);
  return {
    busy: () => clock() - last < (down ? HELD_MS : HAND_MS),
    stop: () => { for (const [type, fn] of heard) target.removeEventListener(type, fn, opts); }
  };
}

// An id for a send, unique per page load: the server dedups on it, so a retry of
// the same message after a lost answer never doubles it.
export function newClientId(now = Date.now(), rand = Math.random) {
  return `p_${now.toString(36)}_${Math.floor(rand() * 36 ** 6).toString(36).padStart(6, '0')}`;
}

// ---- late sends (server lib/chat-late.mjs, board 89248590) ----
// A message written longer ago than this is never sent without the owner's tap: the
// server refuses such a first attempt (409, `stale`), and the bubble asks "Send now"
// with the time it was written. The same window as the server's.
export const STALE_SEND_MS = 5 * 60e3;

// When a send was written: the Send tap, the bubble's `at`; or `written`, for words that were in
// the box from before it (an answer kept on the device and sent to Jarvis as a message instead).
export const writtenOf = m => (Number.isSafeInteger(m?.written) ? m.written : m?.at);
// The send's body: when it was written, and
// whether this attempt is a tap (Retry or Send now) rather than the first attempt.
export function sendBody(pending, { confirmed = false } = {}) {
  return {
    clientId: pending.clientId, text: pending.text, replyTo: pending.replyTo ?? null,
    attachmentIds: pending.attachmentIds ?? [], composedAt: Number.isSafeInteger(writtenOf(pending)) ? writtenOf(pending) : null, confirmed: confirmed === true,
    // A transcribed voice note (lib/orbit/voice.js noteForSend): its upload's id.
    ...(typeof pending.voice?.id === 'string' ? { voice: { id: pending.voice.id } } : {}),
    // What it is about (ask-about.js): the type, the id and a hash, never the title.
    ...(pending.ref ? { ref: refBody(pending.ref) } : {})
  };
}

// 12:10 PM, or Thu 12:10 PM when that is not `ref`'s day.
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function writtenAt(at, ref) {
  const d = new Date(at);
  const r = new Date(ref);
  const same = d.getFullYear() === r.getFullYear() && d.getMonth() === r.getMonth() && d.getDate() === r.getDate();
  return same || Number.isNaN(d.getTime()) ? clock(at) : `${DAYS[d.getDay()]} ${clock(at)}`;
}
// The same for words longer ago than the late window: from six days on a weekday alone would be the wrong
// week's. null when they are not that old, or their time is not known.
export function writtenLongAgo(at, now) {
  if (!Number.isSafeInteger(at) || now - at <= STALE_SEND_MS) return null;
  const days = Math.floor((now - at) / 86400e3);
  return days >= 6 ? `${days} days ago` : writtenAt(at, now);
}

// The server's "written too long ago, not stored" answer.
export const isStaleRefusal = err => err?.status === 409 && err?.body?.stale === true;

// Why a send failed, as its bubble says it: the server's own words, or plain ones when there was
// no answer at all, which fetch throws as a TypeError in the browser's words (Safari's "Load
// failed", Chrome's "Failed to fetch"). `online` is the browser's own word (navigator.onLine).
export const sendFailure = (err, online = true) => (err instanceof TypeError ? (online === false ? "you're offline" : "can't reach Jarvis") : String(err?.message ?? err));

// One the server held as stale, or older than the window.
export const isOldSend = (m, now = Date.now()) => m?.stale === true || (Number.isFinite(writtenOf(m)) && now - writtenOf(m) > STALE_SEND_MS);
// What a bubble that didn't go says, and its button: a recent failure offers Retry; an
// old one says when it was written and offers Send now, so an old message never goes out
// looking new.
export function unsentWords(m, now = Date.now()) {
  if (!isOldSend(m, now)) return { line: `Not sent${m?.error ? `: ${m.error}` : ''}`, action: 'Retry' };
  const why = m?.stale === true ? 'it reached the server only now' : (m?.error ? m.error : 'it did not go through');
  return { line: `Written ${writtenAt(writtenOf(m), now)}, not sent: ${why}`, action: 'Send now' };
}

// Under a message that reached the server late: when it was written.
export function writtenWords(m) {
  const c = m?.meta?.composedAt;
  if (!Number.isSafeInteger(c) || !Number.isFinite(m?.at) || m.at - c <= STALE_SEND_MS) return null;
  return `written ${writtenAt(c, m.at)}`;
}

// The list after `incoming` (from a page of history, a replay or one live event)
// joins it: each seq once, in seq order, the newer copy of a seq winning (an
// edit or a state change arrives as the whole message again). A message the page
// sent and still shows as pending (no seq yet, a `clientId` of its own) is
// replaced by the server's copy when one arrives with the same clientId, which
// the send's answer `{id}` ties to it (`pendingId`).
export function mergeMessages(list, incoming, { pendingId = null, clientId = null } = {}) {
  const bySeq = new Map();
  const pending = [];
  for (const m of list) {
    if (Number.isInteger(m.seq)) bySeq.set(m.seq, m);
    else pending.push(m);
  }
  const add = Array.isArray(incoming) ? incoming : [incoming];
  let resolved = null;
  for (const m of add) {
    if (!m || !Number.isInteger(m.seq)) continue;
    bySeq.set(m.seq, m);
    if (pendingId !== null && m.id === pendingId) resolved = clientId;
  }
  const keep = pending.filter(p => p.clientId !== resolved && !add.some(m => m && m.id === p.id));
  return [...[...bySeq.values()].sort((a, b) => a.seq - b.seq), ...keep];
}

// A page of the thread fetched again when a stream (re)opens (useChat): a resumed
// stream replays only messages after the page's last seq and never a state change, so
// a message the channel took while this page was away would stay `queued` here
// (Ultron, 2026-11-19, board ed663682). The fetched copy wins, except where a live
// event already moved past it while the fetch was on its way: a state never goes back
// from `delivered` or `undelivered` to `queued`, and a later edit is kept.
const SETTLED = new Set(['delivered', 'undelivered']);
export function mergeFresh(list, page) {
  const have = new Map(list.filter(m => Number.isInteger(m.seq)).map(m => [m.seq, m]));
  const fresh = (Array.isArray(page) ? page : []).map(m => {
    const old = m && have.get(m.seq);
    if (!old || old.id !== m.id) return m;
    let out = m;
    if (SETTLED.has(old.state) && m.state === 'queued') out = { ...out, state: old.state };
    if (old.readAfter > (m.readAfter ?? 0)) out = { ...out, readAfter: old.readAfter };
    if (Number.isFinite(old.editedAt) && !(Number.isFinite(m.editedAt) && m.editedAt >= old.editedAt)) out = { ...out, text: old.text, editedAt: old.editedAt };
    if (old.refused && !m.refused) out = { ...out, refused: old.refused };
    return out;
  });
  return mergeMessages(list, fresh);
}

// An edit or a state event names one message; the rest stay as they were. An edit of a request's row
// says how it ended (`refused`; refused.js, rowRefused).
export function applyEdit(list, { id, text, editedAt, refused }) {
  return list.map(m => (m.id === id ? { ...m, text, editedAt: editedAt ?? m.editedAt ?? null, ...(refused ? { refused } : {}) } : m));
}
// (`readAfter` comes as the message is handed over, before the channel's word that it has it: tickFor.)
export function applyState(list, { id, state, readAfter }) {
  const read = Number.isInteger(readAfter) ? { readAfter } : {};
  return list.map(m => (m.id === id && (m.state !== state || (read.readAfter ?? m.readAfter) !== m.readAfter) ? { ...m, state, ...read } : m));
}

// The seq to resume a stream from: the highest the page holds (0 for none).
export const lastSeq = list => list.reduce((best, m) => (Number.isInteger(m.seq) && m.seq > best ? m.seq : best), 0);

// The oldest message's id, for `?before=` when the viewer scrolls up.
export const oldestId = list => { const first = list.find(m => Number.isInteger(m.seq)); return first ? first.id : null; };

// ---- ticks (§2.6: one when delivered, two when answered) ----

// `sending`: the page hasn't heard back (an optimistic bubble); `failed`: the send
// was refused or the network dropped (a Retry); `queued`: the server has it but
// the channel hasn't; `delivered`: one tick; `answered`: two, once the lead's
// next chat message (a higher seq) exists. Only the owner's chat messages have ticks.
// The lead's reply to an event (its replyTo names one) answers the event, not the
// owner, as the server's unanswered() reads it; a routine's message (the morning
// brief, the weekly digest: `meta.routine`) answers nothing either.
// Nor does one the lead wrote while the message waited for his turn to end: with `held` (waitsTurn, below)
// it has not reached him, and `readAfter` is the thread's last seq when it did (server lib/busy-hold.mjs).
export function tickFor(m, list, held = false) {
  if (!m || m.from !== 'jeff' || m.kind !== 'chat') return null;
  if (m.failed) return 'failed';
  if (!Number.isInteger(m.seq)) return 'sending';
  if (held && m.state === 'queued') return 'queued';
  const read = Number.isInteger(m.readAfter) && m.readAfter > m.seq ? m.readAfter : m.seq;
  const toEvent = x => Boolean(x.replyTo) && list.some(e => e.id === x.replyTo && e.kind === 'event');
  if (list.some(x => x.from === 'jarvis' && x.kind === 'chat' && Number.isInteger(x.seq) && x.seq > read && !toEvent(x) && !x.meta?.routine)) return 'answered';
  return m.state === 'delivered' ? 'delivered' : 'queued';
}

export const TICK_MARKS = { sending: '…', failed: '!', queued: '', delivered: '✓', answered: '✓✓' };
export const TICK_WORDS = { sending: 'Sending', failed: 'Not sent', queued: 'Sent', delivered: 'Delivered', answered: 'Answered' };

// ---- refusals ----

// The tab's phase after a refusal: 401 not paired, 403 not the owner (or the Host
// check), 404 the chat is off on this server; anything else is a passing error.
export function phaseFor(err) {
  if (err?.status === 401) return 'unpaired';
  if (err?.status === 403) return 'forbidden';
  if (err?.status === 404) return 'off';
  return 'error';
}

// After the stream gave up and /api/chat/status refused too: a passing error opens
// the stream again in a few seconds; a refusal that will not change by itself
// (401, 403, 404) stops here with its phase, instead of asking every 3 s forever.
export function afterStreamRefusal(err) {
  const phase = phaseFor(err);
  return phase === 'error' ? { reopen: true, phase: null } : { reopen: false, phase };
}

// ---- the status banner (§2.6) ----

// What the strip over the composer says. `status` is /api/chat/status's answer
// (or the `status` SSE event); null while unknown. `messages` is the thread and
// `queuedSeen` when this page first saw each of them queued with the channel
// connected (lib/orbit/runbook.js, noteQueued), for a message the channel has left
// queued (stuckSince).
// `runbook` says how the strip offers "Bring Jarvis Back" (lib/orbit/runbook.js):
// `loud`, a button, when the channel is gone or not taking messages; `quiet`, a
// plain link, when he has had a message ten minutes and said nothing (the run
// sheet's "running but silent"); absent otherwise.
export function bannerFor(status, now = Date.now(), messages = [], queuedSeen = null) {
  if (!status) return { tone: 'quiet', text: 'Connecting…' };
  const state = status.state;
  if (state === 'offline') {
    const since = Number.isFinite(status.since) ? ` since ${hhmm(status.since)}` : '';
    return { tone: 'offline', text: `Jarvis is offline${since}. Messages wait here and reach him when he's back.`, runbook: 'loud' };
  }
  // An open permission request proves the channel works: it relayed the request.
  if (state === 'waiting on you') return { tone: 'waiting', text: 'Jarvis is waiting on you: a permission request is open.' };
  const stuck = stuckSince(messages, now, queuedSeen);
  if (stuck !== null) return { tone: 'stuck', text: `Your message from ${hhmm(stuck.at)} hasn't reached Jarvis: his channel isn't taking messages.`, runbook: 'loud' };
  // A turn of his own runs, so "no answer yet" is no news and the way to bring him back stays away.
  const work = workingWords(status, now);
  if (work !== null) return { tone: 'working', text: work };
  if (state === 'slow') {
    const mins = Number.isFinite(status.since) ? Math.max(1, Math.floor((now - status.since) / 60e3)) : null;
    return { tone: 'slow', text: `Delivered ${mins === null ? 'a while' : `${mins} m`} ago, no answer yet`, runbook: 'quiet' };
  }
  return { tone: 'online', text: 'Jarvis is online' };
}

// "Jarvis is working" (server/lib/lead-turn.mjs): the status's `turn` is { running, since, lastStepAt,
// steps }, and is not there from an older server. The server stops calling it running after ten
// minutes without a sign of it (a step, or a new request in its transcript); the page keeps the same bound itself, for a status it has had no newer
// one after. `since` is null when the turn's start is not known, and then no minutes are said.
export const TURN_QUIET_MS = 10 * 60e3;
export function turnRuns(status, now = Date.now()) {
  const t = status?.turn;
  if (t?.running !== true) return false;
  const last = Math.max(Number.isFinite(t.since) ? t.since : 0, Number.isFinite(t.lastStepAt) ? t.lastStepAt : 0);
  return last > 0 && now - last < TURN_QUIET_MS;
}
function workingWords(status, now) {
  if (!turnRuns(status, now)) return null;
  const { since } = status.turn;
  const mins = Number.isFinite(since) ? Math.floor((now - since) / 60e3) : 0;
  return `Jarvis is working${mins < 1 ? '' : `, ${mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`} so far`}`;
}

// The line under a message of his that came while a turn of Jarvis's was already running and that he
// has not answered: it was taken in, and he is in the middle of something. Gone once that turn ends
// (the next one is about the message) and never there for a turn whose start is not known.
export const DURING_WORDS = 'Delivered while Jarvis was in the middle of something';
// Before that, while the server keeps the message back until the turn ends (server lib/busy-hold.mjs):
// the status names it in `held`, and it has no tick yet.
export const HELD_WORDS = 'Jarvis is in the middle of a step. He reads this when it ends. To reach him now, start a message with stop.';
export const waitsTurn = (m, status) => Array.isArray(status?.held) && status.held.includes(m?.id);
export function duringWords(m, tick, status, now = Date.now()) {
  if (tick === 'queued' && status?.state !== 'offline' && waitsTurn(m, status)) return HELD_WORDS;
  if (tick !== 'delivered' || status?.state === 'offline' || !turnRuns(status, now)) return null;
  const { since } = status.turn;
  return Number.isFinite(since) && Number.isFinite(m?.at) && since < m.at ? DURING_WORDS : null;
}

// The status as the page shows it: the server's `status` event comes with each
// ping (20 s), but a permission request opens and closes between pings, so the
// open cards decide "waiting on you" here, at once, both ways. Offline wins: a
// card left open while the channel is gone can't be answered through it.
export function effectiveStatus(status, permissions, now = Date.now()) {
  const open = [...(permissions?.values?.() ?? [])].some(p => permissionView(p, now)?.view === 'open');
  if (!status) return status;
  if (status.state === 'offline') return status;
  if (open) return status.state === 'waiting on you' ? status : { ...status, state: 'waiting on you' };
  if (status.state === 'waiting on you') return { ...status, state: status.channelConnected === false ? 'offline' : 'online' };
  return status;
}

// ---- permission cards ----

// A card's state as the page shows it (approvals design §5.3):
//   open      Deny, and Allow once when `canAllow` (below)
//   expired   at `expiresAt` (as long as the channel holds it, up to 12 hours after
//             it relayed it), on the page too; or ended by the server: `ended` says
//             why (`timeout`, `channel` or `crowded`; `expiredLine` words it)
//   terminal  late on arrival or a repeated id: shown, never answered here (`notHereLine`)
//   closed    allowed or denied: the "sent" line (`sentLine`), and the card goes by
//             itself (`leavesIn`). Also
//             `elsewhere`: the server heard Jarvis's session move on, so the request
//             was answered in another place (Claude Code's own prompt, Discord) or
//             is no longer asked. Nothing was sent from here. And `refused`: the channel
//             refused it because nobody answered (NEXT §180): this one has a Dismiss. And
//             `unsure`, the page's own word: his tap failed here, and the server no longer
//             lists the card as open (afterFailedTap).
// `approver` is this device's mark and `approvals` the status's `{ mode,
// denyOnlyUntil }`: Allow is offered only when the server says the request may be
// allowed, this device is an approver, and no Deny-only window is running now.
export function permissionView(p, now = Date.now(), { approver = false, approvals = null } = {}) {
  if (!p) return null;
  const expiresAt = Number.isFinite(p.expiresAt) ? p.expiresAt : (p.relayedAt ?? p.openedAt) + PERMISSION_TTL_MS;
  const state = p.state === 'open' && now >= expiresAt ? 'expired' : p.state;
  if (['allowed', 'denied', 'elsewhere', 'refused', 'unsure'].includes(state)) return { ...p, view: 'closed', state, canAllow: false };
  if (state === 'late' || state === 'repeat') return { ...p, view: 'terminal', state, canAllow: false };
  if (state === 'expired') return { ...p, view: 'expired', state, canAllow: false };
  const windowOn = Number.isFinite(approvals?.denyOnlyUntil) && approvals.denyOnlyUntil > now;
  const reasons = [...(Array.isArray(p.denyOnly) ? p.denyOnly : [])];
  if (windowOn && !reasons.some(r => /auto mode blocked/.test(r))) reasons.push('auto mode blocked something in the last 15 minutes');
  if (approvals?.mode === 'deny' && !reasons.length) reasons.push('approvals are Deny only for now');
  // The server would take an Allow for this one, but not from this device: say so,
  // or the card's "Why" would be empty.
  if (p.canAllow === true && approver !== true && !reasons.length) reasons.push(NOT_APPROVER);
  const canAllow = p.canAllow === true && approver === true && approvals?.mode !== 'deny' && !windowOn && reasons.length === 0;
  // A device with no approver mark can never Allow here, so the card also says how it
  // gets the mark (APPROVER_HOW; board 880d0333: a phone paired again showed Deny alone
  // and nothing said why it differed from the iPad).
  return { ...p, view: 'open', state, canAllow, denyOnly: reasons, notApprover: approver !== true };
}

// A card the server put back after a restart of the Control Room (`restored`; board
// 88c1d4ec, Ultron's L6): the line that marks it while it is open. A mark only: Allow and
// the shown hash are as for any card (Jeff 2026-11-12: approvals match the Claude app).
export const RESTORED_LINE = 'Came back after a JarvisOS server restart: check the terminal.';
export const restoredLine = v => (v?.restored === true && v?.view === 'open' ? RESTORED_LINE : null);

// What a card shows of the preview: its fields as the server parsed them (what
// runs or changes first), or the whole text under "input" when it isn't JSON.
export function cardFields(p) {
  if (Array.isArray(p?.fields) && p.fields.length) return p.fields.filter(f => Array.isArray(f) && f.length === 2).map(([k, v]) => [String(k), String(v)]);
  return p?.inputPreview ? [['input', String(p.inputPreview)]] : [];
}

// The parts of a field the page can't vouch for, split out so the card can mark
// them: Claude Code's elision, its credential mask and unserializable value, and
// the channel's and the server's cuts, and a hidden character the server made
// visible (⟦U+202E⟧).
const MARKER = /(⋯ \d+ code points elided ⋯|\[REDACTED\]|\(value unserializable\)|⋯ \d+ code points cut by the (?:channel|Control Room) ⋯|⟦U\+[0-9A-F]{4,6}⟧)/;
export function markerSegments(text) {
  const parts = String(text ?? '').split(MARKER);
  return parts.map((t, i) => ({ text: t, marker: i % 2 === 1 })).filter(x => x.text !== '');
}
export const hasMarker = p => cardFields(p).some(([, v]) => MARKER.test(v)) || MARKER.test(String(p?.description ?? ''));

// What the server compares a verdict against (Ultron L11): the fields exactly as
// they were delivered, never as rendered.
// When the card also showed a Bash command's exact text (`exact`, from the hook's
// report), the hash covers it as a fourth item, as the server's does; a parity note that
// the exact copy was disputed (`exactNote`) goes last, as { note }, as the server's does
// (Ultron's L3, 11-13: without it a card that gained a text and then lost it to a
// dispute hashed like the card before either).
export const shownInput = p => JSON.stringify([p?.tool ?? '', p?.description ?? '', p?.inputPreview ?? '', ...(typeof p?.exact === 'string' ? [p.exact] : []), ...(typeof p?.exactNote === 'string' ? [{ note: p.exactNote }] : [])]);

// Spaces the eye can't count (Ultron's L6, 11-13): a run of two or more, or any at a
// line's start or end, become `{ spaces: n }`, drawn as a mark like a tab. A single space
// between words stays text. `atStart`/`atEnd`: whether this piece begins or ends its line
// (a piece between tabs does neither).
function spaceParts(t, atStart, atEnd) {
  const out = [];
  let last = 0;
  for (const m of t.matchAll(/ +/g)) {
    const n = m[0].length;
    const edge = (atStart && m.index === 0) || (atEnd && m.index + n === t.length);
    if (n < 2 && !edge) continue;
    if (m.index > last) out.push({ text: t.slice(last, m.index) });
    out.push({ spaces: n });
    last = m.index + n;
  }
  if (last < t.length) out.push({ text: t.slice(last) });
  return out;
}

// How a run of spaces is drawn: one open box per space, or the count past 8, and its
// name for a screen reader.
export const SPACES_SHOWN = 8;
export const spacesMark = n => (n <= SPACES_SHOWN ? '␣'.repeat(n) : `␣×${n}`);
export const spacesLabel = n => `${n} space${n === 1 ? '' : 's'}`;

// The exact command as rows the card draws with every line break and tab visible:
// one row per line, `end` true where a line break follows it, each row's text split
// at its tabs, and runs of spaces marked (spaceParts). A last row left empty by a final
// line break is not drawn: the mark on the row before it says the break is there.
export function exactRows(text) {
  if (typeof text !== 'string' || text === '') return [];
  const lines = text.split('\n');
  const rows = lines.map((line, i) => {
    const pieces = line.split('\t');
    return {
      parts: pieces.flatMap((t, j) => [...(j > 0 ? [{ tab: true }] : []), ...spaceParts(t, j === 0, j === pieces.length - 1)]),
      end: i < lines.length - 1
    };
  });
  if (rows.length > 1 && rows[rows.length - 1].parts.length === 0) rows.pop();
  return rows;
}
export async function sha256Hex(text, subtle = globalThis.crypto?.subtle) {
  if (!subtle) throw new Error('this page cannot check what it showed here (no secure context)');
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Everything a card says that he decides on, as one text: what the verdict hashes (shownInput),
// the lines about what it is (the server's `line`), why it is asked, whether it came back after
// a restart, and whether Allow is there at all. One tap allows, so
// when this changes, the buttons take none for a second (PermissionCard): the new words must be
// on the screen before a tap can be an answer to them. Not the lines that only follow the clock.
export const cardWords = p => JSON.stringify([shownInput(p), p?.line ?? null, p?.why ?? null, p?.restored ?? null, p?.canAllow === true, p?.view ?? null]);

// A card the channel refuses by itself when nobody answers it (`refusesAt`; NEXT §180) says so while
// it waits. The page stops taking taps a minute earlier, so an answer still gets there in time.
// Null for a card that never refuses itself. One that came at night with nobody here (`away`) has a
// shorter time, and says why.
export const AWAY_CAME = 'Nobody was using JarvisOS when this came. ';
export function refusesLine(p, now = Date.now()) {
  if (!Number.isFinite(p?.refusesAt) || p.refusesAt <= now) return null;
  return `${p.away === true ? AWAY_CAME : ''}Refuses itself at ${clock(p.refusesAt)}.${Number.isFinite(p.expiresAt) && p.expiresAt < p.refusesAt ? ` You can answer it here until ${clock(p.expiresAt)}.` : ''}`;
}

// "Deny sent from iPhone at 14:02. ..." The page can't know more: Claude Code
// never says whether it used the answer.
export function sentLine(p) {
  if (p?.state === 'elsewhere') {
    const when = Number.isFinite(p?.closedAt) ? ` at ${hhmm(p.closedAt)}` : '';
    return `Jarvis moved on${when}: this was answered somewhere else, or is no longer asked. ${p.failed ? failedLine(p.failed) : 'Nothing was sent from here.'}`;
  }
  if (p?.state === 'unsure') return `${failedLine(p.failed)} If the request is still open, it comes back here.`;
  if (p?.state === 'refused') {
    const late = p.tapped === 'allow' ? ' Your Allow came too late.' : p.tapped === 'deny' ? ' Your Deny came after that.' : '';
    const what = p.refusedAs === 'other' ? 'Jarvis\'s channel refused it' : 'It refused itself';
    if (p.refusedAs === 'open') return `${what} at ${clock(p.refusedAt)}, but its call still looks open: it is running, or still waiting for your answer in ${APP_OR_MINI}.`;
    return `${what} at ${clock(p.refusedAt)}.${late} Nothing in it ran${p.refusedAs === 'sure' ? '' : `, unless you had already answered it in ${APP_OR_MINI}`}.`;
  }
  const word = p?.state === 'allowed' ? 'Allow' : 'Deny';
  const from = p?.answeredBy ? ` from ${p.answeredBy}` : '';
  const at = Number.isFinite(p?.answeredAt) ? ` at ${hhmm(p.answeredAt)}` : '';
  return `${word} sent${from}${at}. Claude Code uses it if the prompt was still open.${p?.failed && OUTCOME[p.failed.tap] !== p.state ? ` ${failedLine(p.failed)}` : ''}`;
}

// ---- a card that is over goes by itself (NEXT §195) ----

// How long the line of a card that is over is shown before the card goes with no tap
// (useLeaving.js): an answer taken, from this device or another, for 2 seconds; one Jarvis
// moved on from for 4, since its line is longer and nobody here made it.
export const SENT_SHOWN_MS = 2000;
export const MOVED_SHOWN_MS = 4000;
const OUTCOME = { allow: 'allowed', deny: 'denied' };
// Those milliseconds for a card as permissionView gives it, or null for one that stays until
// he taps Dismiss: one that ended with no answer (it refused itself, its time ran out, it can
// only be answered in Claude Code), and one his own tap failed on, unless what he tapped is
// what became of it.
export function leavesIn(p) {
  if (p?.view !== 'closed') return null;
  if (p.failed?.pending) return null; // his own tap still waits for its answer: what comes must be said here
  if (p.state === 'elsewhere') return p.failed ? null : MOVED_SHOWN_MS;
  if (p.state !== 'allowed' && p.state !== 'denied') return null;
  return p.failed && OUTCOME[p.failed.tap] !== p.state ? null : SENT_SHOWN_MS;
}
// A tap that was not taken, kept on the card (`failed`): { tap, unsure }. `unsure` when no answer
// came back, or one from a server in trouble: the tap may have been taken all the same.
export const failedTap = (tap, err) => ({ tap, unsure: !(Number.isInteger(err?.status) && err.status < 500) });
// An answer that says what became of the request. One whose words were lost on the way (the line
// dropped after its first bytes) says nothing: it is no answer, and the tap may have been taken.
export function tapAnswer(r) {
  if (r?.state !== 'allowed' && r?.state !== 'denied') throw new Error('no answer came');
  return r;
}
// From the tap until its answer (`pending`) the card carries it too, as one that got none so far:
// every rule here that keeps a card his tap failed on then keeps this one (Ultron's M2, 12-23).
export const pendingTap = tap => ({ tap, unsure: true, pending: true });
export const failedLine = f => (f?.pending
  ? `No answer has come to your ${f.tap === 'allow' ? 'Allow' : 'Deny'} yet.`
  : f?.unsure === false
  ? `Your ${f.tap === 'allow' ? 'Allow' : 'Deny'} was not taken.`
  : `No answer came to your ${f?.tap === 'allow' ? 'Allow' : 'Deny'}, so this page can't say whether it was taken.`);
// What a card that is not over says of it (one that is has its own line). With no answer it says so, not the browser's words for it: "timed
// out" alone reads as if nothing had been done. Else the server's reason (`error`).
export function tapErrorLine(p, error, wait = null, now = Date.now()) {
  if (!p || p.view === 'closed' || p.failed?.pending) return null;
  if (p.failed?.unsure) return failedLine(p.failed);
  if (error && wait) return waitLine(error, wait, now);
  return error ? `Couldn't answer: ${error}` : null;
}
// A tap the server turned away for a time (429 with `limit` and `retryAfter`; NEXT §209): past the
// answers it takes in a minute or in an hour, or locked out: `{ wait }` for the tap's answer, `until` by this
// device's clock, counted from when the server's came. Any other refusal adds nothing.
const PACE = { minute: 'Too many answers in a minute', hour: 'Too many answers in an hour' };
export function tapWait(err, now = Date.now()) {
  const { limit, retryAfter } = err?.body ?? {};
  if (err?.status !== 429 || !(limit === 'lockout' || Object.hasOwn(PACE, limit)) || !Number.isInteger(retryAfter) || retryAfter < 1) return {};
  return { wait: { limit, until: now + retryAfter * 1000, seconds: retryAfter } };
}
// Its words. They change once, when the time is up, and don't count down: a screen reader says the
// line each time it changes. Nothing here holds the buttons; the server says no until then.
// A time of day is the first whole minute that is not too soon. The hour's wait can outlast the
// card, and its limit is this device's alone, so its line names the other ways to answer.
function waitLine(error, { limit, until, seconds }, now) {
  const at = clock(Math.ceil(until / 60e3) * 60e3);
  if (limit === 'lockout') return now < until ? `Couldn't answer: ${error}. It ends at ${at}.` : 'The lockout is over. Try again.';
  const when = seconds <= 90 ? `in ${seconds} second${seconds === 1 ? '' : 's'}` : `at ${at}`;
  return `${PACE[limit]}, so this tap was not taken. ${now < until ? `Try again ${when}${limit === 'hour' ? ', or answer on another device or at the Mac mini' : ''}.` : 'You can answer now.'}`;
}
// On the card in the map; `held` is the copy the tap was made on, put back when the card has
// gone from the page while its answer was on the way.
export function noteFailed(map, requestId, failed, held = null) {
  const p = map?.get?.(requestId);
  if (p) return upsertPermission(map, { ...p, failed });
  return held?.requestId === requestId ? upsertPermission(map, { ...held, state: 'unsure', failed }) : map;
}
// The tap's answer has come, and nothing above has written it on the card (a 409 "changed" over a
// copy no longer open, one that refused itself): it no longer waits.
export function endPending(map, requestId, failed) {
  const p = map?.get?.(requestId);
  return p?.failed?.pending ? upsertPermission(map, { ...p, failed }) : map;
}
// The cards that outlive a stream, or a status that counts none open: those his tap failed on,
// so that he still reads what became of it. One that was open is then 'unsure', until the server
// sends it again. Null when a card goes.
export function afterFailedTap(p) {
  if (!p?.failed) return null;
  if (p.state === 'open') return { ...p, state: 'unsure' };
  return p.state === 'unsure' || (['allowed', 'denied', 'elsewhere'].includes(p.state) && leavesIn({ ...p, view: 'closed' }) === null) ? p : null;
}
export const overStream = map => new Map([...(map ?? [])].map(([id, p]) => [id, afterFailedTap(p)]).filter(([, p]) => p !== null));

// A card's age, from seconds: "40 s ago", "12 min ago", then hours past two.
export function ageLine(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (s < 60) return `${s} s ago`;
  if (s < 120 * 60) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

// An open card asked this long ago or more says so by its buttons (Ultron's A-L2, board
// d54451ed): with cards that live up to 12 hours, the work may have moved on. A label,
// never a gate: Allow and Deny stay as they are. null for a younger card.
export const STALE_ASK_SECONDS = 30 * 60;
export const staleAskLine = seconds => {
  const s = Math.floor(Number(seconds));
  return Number.isFinite(s) && s >= STALE_ASK_SECONDS ? `Asked ${ageLine(s)}: check it still applies.` : null;
};

// A span of time in words: "10 minutes", "90 minutes", "12 hours".
const spanWords = ms => {
  const min = Math.round(ms / 60e3);
  if (min < 120) return `${min} minute${min === 1 ? '' : 's'}`;
  const h = Math.round(min / 60);
  return `${h} hours`;
};

// Why an expired card can't be answered here, and where to answer it.
const ELSEWHERE_HINT = 'If Jarvis is still waiting on it, answer in the terminal at the Mac mini.';
export function expiredLine(p, now = Date.now()) {
  if (p?.ended === 'channel') return 'Jarvis\'s session or its channel ended, so this page can no longer answer it. If a prompt is still open, answer it in Claude Code.';
  if (p?.ended === 'crowded') return `Too many requests were waiting at once, so this page let the oldest go. ${ELSEWHERE_HINT}`;
  // One the channel refuses by itself.
  if (Number.isFinite(p?.refusesAt)) {
    return now < p.refusesAt
      ? `Too late to answer here. It refuses itself at ${clock(p.refusesAt)}, and nothing in it runs then. Until then you can answer it in the terminal at the Mac mini.`
      : timeUpLine(p);
  }
  const from = p?.relayedAt ?? p?.openedAt;
  const span = Number.isFinite(p?.expiresAt) && Number.isFinite(from) && p.expiresAt > from ? p.expiresAt - from : PERMISSION_TTL_MS;
  return `This page could answer it for ${spanWords(span)}. ${ELSEWHERE_HINT}`;
}

// A card that can't be answered here from the start: it reached the server too late, or repeats an id. It
// names what he can do from a phone: the Claude app shows the prompt too, and only a card with a time
// of its own (`refusesAt`) refuses itself, after which Ask me again stands in Chat and in Needs you.
export const NOT_HERE_LABEL = Object.freeze({ late: 'Too late to answer here', repeat: 'Answer it in the Claude app' });
export function notHereLine(p, now = Date.now()) {
  const app = `${p?.state === 'repeat' ? 'This request repeats an earlier one. ' : ''}Answer it in the Claude app`;
  if (!Number.isFinite(p?.refusesAt)) return `${app}.`;
  return now < p.refusesAt
    ? `${app}, or wait: it refuses itself at ${clock(p.refusesAt)}, and Ask me again then brings a new card if the step is still needed.`
    : timeUpLine(p);
}
// Refused only once the server says so, never by this clock.
const timeUpLine = p => `Its time was up at ${clock(p.refusesAt)}. No word has come yet that it was refused.`;

// How long a closed card stays at most, by the page's clock. An answered one is gone long
// before (leavesIn); this is for one nobody was there to see. One that refused itself stays as
// long as the server replays it (CARD_REPLAY_MS in server/lib/chat-store.mjs), and one his tap
// failed on until he dismisses it.
export const CLOSED_CARD_MS = 10 * 60e3;
export const ELSEWHERE_CARD_MS = 60e3;
export const REFUSED_CARD_MS = 50 * 60e3;
export function cardGone(p, now = Date.now()) {
  if (p?.view !== 'closed') return false;
  if (p.state === 'unsure' || (p.failed && p.state !== 'refused' && leavesIn(p) === null)) return false;
  if (p.state === 'elsewhere') return now - (p.closedAt ?? p.openedAt) >= ELSEWHERE_CARD_MS;
  if (p.state === 'refused') return now - p.refusedAt >= REFUSED_CARD_MS;
  return now - (p.answeredAt ?? p.openedAt) >= CLOSED_CARD_MS;
}

// Whether a request the server sent belongs on the page: one that has gone (dismissed, or by
// itself) stays gone when a new stream replays it (a request that timed out here is replayed
// for an hour), unless it is open, which has no Dismiss. One that refused itself is news even
// then, since his Allow may have come too late: it is asked for by a mark of its own (goneMarks).
// And one whose call still looks open at the Mac mini after all may be waiting there: news once more.
const openMark = requestId => `${requestId}:open`;
const refusedMark = requestId => `${requestId}:refused`;
// A second request under an id already used, or a late one, still waits in Claude Code: it is
// never hidden either (`stillWaits`; the server sends such a one once, so a Dismiss holds).
export const stillWaits = p => ['open', 'repeat', 'late'].includes(p?.state);
export const keepCard = (p, dismissed) => Boolean(p?.requestId) && (stillWaits(p) ||!dismissed?.has?.(p.state !== 'refused' ? p.requestId : p.refusedAs === 'open' ? openMark(p.requestId) : refusedMark(p.requestId)));
export const goneMarks = p => (p?.state === 'refused' ? [p.requestId, refusedMark(p.requestId), ...(p.refusedAs === 'open' ? [openMark(p.requestId)] : [])] : [p?.requestId]);
// A request the server lists as open again (a restart brought it back) is a new showing: its
// next close must reach the page.
export function forgetDismissed(dismissed, requestId) {
  const marks = [requestId, refusedMark(requestId), openMark(requestId)];
  if (!marks.some(m => dismissed?.has?.(m))) return dismissed;
  const next = new Map(dismissed);
  for (const m of marks) next.delete(m);
  return next;
}

// The dismissed cards' ids, kept only as long as a replay can bring one back (Ultron's
// parity L7, 11-12: the list grew for as long as the page stayed open). The server
// replays a request that timed out for at most CARD_REPLAY_MS (50 min) past its
// 10-minute window (server/lib/chat-store.mjs), so two hours from the dismissal covers
// it; past DISMISSED_MAX ids the oldest go. A Map of id to when it was dismissed (Map's
// own order is the order they were added, so the first is the oldest).
export const DISMISSED_KEEP_MS = 2 * 3600e3;
export const DISMISSED_MAX = 500;
export function rememberDismissed(dismissed, requestId, now) {
  const next = new Map();
  for (const [id, at] of dismissed ?? []) if (Number.isFinite(at) && now - at < DISMISSED_KEEP_MS) next.set(id, at);
  next.delete(requestId);
  next.set(requestId, now);
  while (next.size > DISMISSED_MAX) next.delete(next.keys().next().value);
  return next;
}
// The same list in this device's storage, so that a reload brings none of them back: ids and
// times, nothing of a request. Anything else found there counts for nothing.
export const DISMISSED_KEY = 'jos.cards.gone';
export const packDismissed = dismissed => JSON.stringify([...(dismissed ?? [])]);
export function readDismissed(text, now) {
  let list = [];
  try { list = JSON.parse(text); } catch { /* none */ }
  return new Map((Array.isArray(list) ? list : []).filter(x => Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1]) && x[1] <= now + 60e3 && now - x[1] < DISMISSED_KEEP_MS).slice(-DISMISSED_MAX));
}

export const NOT_APPROVER = 'this device has no approver mark yet: a device starts without one when it is paired, or paired again';

// How a device gets the mark (board 880d0333; README "Approvers"): the Mac asks for it
// over its admin socket, and a device that already holds Face ID confirms the card that
// then shows on every paired page. Nothing on the page itself can give it, so the card
// says where. `approverCommand(id)` is that command for this device, by its id (16
// lower-case hex characters, as the server makes them), else null. By the id, not the
// name (Ultron's 12-11 low): a name typed on a phone can hold a character a Mac keyboard
// types otherwise (a curly apostrophe), and the command then finds "no such active
// device"; and an id holds nothing a shell reads, while a name is typed by whoever asked
// to pair, and a command on a card may be copied into a terminal.
export function approverCommand(id) {
  return typeof id === 'string' && /^[0-9a-f]{16}$/.test(id) ? `bin/chat-pair approver ${id} on` : null;
}
export const APPROVER_HOW = Object.freeze({
  summary: 'How to allow from this device',
  mac: 'At the Mac mini, in a terminal in the claude-control-room folder, run:',
  fallback: 'bin/chat-pair approver <this device\'s id> on',
  names: 'bin/chat-pair --devices lists each device\'s id beside its name.',
  confirm: 'A card then shows on the Chat tab of each paired device: confirm it with Face ID on one that can already allow. Allow then shows here. Nothing on this page alone gives the mark.'
});

// The Settings sheet's device list (board f590c8c1): revoked rows are left out unless
// asked for (`showRevoked`), and counted, so the toggle can say how many. A revoked row
// stays on file until `bin/chat-pair forget-revoked` takes it out at the Mac.
// A revoke that holds for this run only (`unwritten`, board 70cb9658) is no settled row:
// it is listed whatever the toggle says, not counted among the hidden, and offers Revoke
// again (`isHeld`).
export const isHeld = r => Boolean(r?.revokedAt) && r.unwritten === true;
export function deviceRows(devices, showRevoked) {
  const list = Array.isArray(devices) ? devices.filter(d => d !== null && typeof d === 'object') : [];
  const revoked = list.filter(d => Boolean(d.revokedAt) && !isHeld(d)).length;
  return { rows: showRevoked === true ? list : list.filter(d => !d.revokedAt || isHeld(d)), revoked };
}
// A held device row's line, and the words a held key's line ends with.
export const heldDeviceLine = (d, when = at => String(at)) => `revoked ${when(d?.revokedAt)} for this run only: the device list could not be written, so a JarvisOS restart pairs it again. Revoke again tries the write once more.`;
export const HELD_KEY_WORDS = 'for this run only: the keys file could not be written, so a JarvisOS restart brings the key back. Revoke again tries the write once more.';
export const revokedToggle = (count, shown) => `${shown ? 'Hide' : 'Show'} revoked (${count})`;
export const REVOKED_FORGET_HINT = 'A revoked device can no longer read or answer anything. At the Mac, bin/chat-pair forget-revoked takes revoked rows out of the list.';
// Where a revoke goes (server/lib/chat-routes.mjs and shortcut-routes.mjs). Revoke again
// says so (`?again=1`; Ultron's 12-14 lows on d2ed112, board 55d78cd7): the server then
// only tries a held revoke's write, and answers 409 when none holds, so a list loaded
// before a restart can never revoke, in one tap with no Confirm, a device or key the
// restart made active again. The 409 reloads the list (`revokeAgainStale`).
export const revokePath = (what, id, { again = false } = {}) => `${what === 'key' ? '/api/shortcut/keys/' : '/api/devices/'}${encodeURIComponent(String(id))}${again === true ? '?again=1' : ''}`;
export const revokeAgainStale = err => err?.status === 409 || err?.status === 404;

// What a card that can only be denied here says first: where Allow is. In parity
// (`rules: "parity"` in the status) the page offers what the relay offers, so a
// Deny-only card is the exception and its reasons say why.
export const DENY_ONLY_LEAD = 'This page can only deny this one. To allow it, answer in the terminal at the Mac mini.';

// The map of requests after a status: when the server counts no open request, a
// card the page still shows as open missed its close (answered on Discord while
// the stream was down, say) and goes, but for one his own tap failed on (afterFailedTap).
// Expired and closed cards stay.
export function withStatus(map, status, now = Date.now()) {
  if (status?.openPermissions !== 0) return map;
  const stale = [...map].filter(([, p]) => permissionView(p, now)?.view === 'open').map(([id]) => id);
  if (stale.length === 0) return map;
  const next = new Map(map);
  for (const id of stale) {
    const left = afterFailedTap(next.get(id));
    if (left) next.set(id, left); else next.delete(id);
  }
  return next;
}

// The map of requests after an event: a new or changed request replaces its row. What the
// page alone knows of the same card, a tap that failed on it, goes along (`failed: null` ends it).
export function upsertPermission(map, p) {
  if (!p?.requestId) return map;
  const held = map?.get?.(p.requestId);
  const next = new Map(map);
  next.set(p.requestId, p.failed === undefined && held?.failed && held.relayedAt === p.relayedAt ? { ...p, failed: held.failed } : p);
  return next;
}

// A verdict refused because the card changed under the tap (409 with `changed`):
// the card as the server has it now, when the answer carries this request's; else null.
export function changedCard(err, requestId) {
  const card = err?.status === 409 && err?.body?.changed === true ? err.body.request : null;
  return card && typeof card === 'object' && card.requestId === requestId ? card : null;
}
// That card goes on the page only while the page's own copy is still open (Ultron's N1,
// board e1554d4b): the answer was made before the 409 came back, so an event that closed
// the card in the meantime (answered on another device, ended) is newer and stays.
export function redrawChanged(map, fresh) {
  const held = map?.get?.(fresh?.requestId);
  if (!held || held.state !== 'open') return map;
  return upsertPermission(map, fresh);
}

// ---- photos (§2.5) ----

// The size a photo is drawn at: the long edge at most 1568 px, the aspect kept,
// never scaled up.
export function resizeTarget(width, height, longEdge = PHOTO_LONG_EDGE) {
  const w = Math.max(1, Math.floor(width)), h = Math.max(1, Math.floor(height));
  const long = Math.max(w, h);
  if (long <= longEdge) return { width: w, height: h, scaled: false };
  const k = longEdge / long;
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)), scaled: true };
}

// 820 KB, 2.3 MB: what the composer shows beside a file's name before it goes.
export function fileSize(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ---- files to send: picked, pasted or dropped ----

export const MAX_FILES = 4;                    // per message, photos and PDFs together
export const FILE_MAX_BYTES = 10 * 1024 * 1024; // the server's cap
export const PDF_TYPE = 'application/pdf';
export const ACCEPT = 'image/*,application/pdf';
// A sent file is a picture to show, or a chip that downloads (a PDF, a text file).
export const isPhotoType = type => typeof type === 'string' && type.toLowerCase().startsWith('image/');
// A video of Jarvis's, which plays in the thread (VideoFile.jsx).
export const VIDEO_TYPE = 'video/mp4';
export const isVideoType = type => typeof type === 'string' && type.toLowerCase().split(';')[0].trim() === VIDEO_TYPE;
// A paste that went as a file (long-paste.js), by the name and type the server gives it (its
// lib/pasted-text.mjs; a server test holds the two together).
export const PASTED_NAME = 'pasted-text.txt';
export const PASTED_TYPE = 'text/plain';
export const isPasted = a => a?.name === PASTED_NAME && a?.type === PASTED_TYPE;
export const fileLabel = a => (isPasted(a) ? 'Pasted text' : a?.name);
export const fileWord = type => (type === PDF_TYPE ? 'PDF' : isVideoType(type) ? 'video' : type === 'text/plain' || type === 'text/markdown' ? 'text file' : 'file');

// ---- routine messages (server/lib/routine-chat.mjs) ----

// The small mark on a message a routine added (the morning brief, the weekly digest),
// or null. Read from the server's `meta.routine` on one of the lead's chat messages,
// never from the text: nothing a message says can draw it, and no sender sets meta.
const ROUTINE_KINDS = new Set(['brief', 'digest']);
export const routineWord = m => (m?.from === 'jarvis' && m.kind === 'chat' && ROUTINE_KINDS.has(m.meta?.routine) ? 'routine' : null);

// ---- Shortcut keys (server/lib/shortcut-routes.mjs) ----

// How a message came, when a Shortcut sent it: the words for its small mark, or null.
// The server writes `meta.shortcut.via`; anything it doesn't name is just "Shortcut".
const VIA_WORDS = { siri: 'Siri Shortcut', share: 'share sheet' };
export function viaWords(m) {
  const sc = m?.meta?.shortcut;
  if (!sc || typeof sc !== 'object') return null;
  return Object.hasOwn(VIA_WORDS, sc.via) ? VIA_WORDS[sc.via] : 'Shortcut';
}

// One key's line in the settings sheet: when it was made and from which device's
// code (revoking that device revokes the key), its use, and when it expires unless it
// is used first (the server stops a key 30 days after its last use, and says when in
// `expiresAt`; an older server says nothing, and neither does the line).
// The server's KEY_IDLE_DAYS (server/lib/shortcut-keys.mjs), for the page's words only.
export const KEY_IDLE_DAYS = 30;
const isTime = v => typeof v === 'number' && Number.isFinite(v) && v > 0;
export function keyLine(k, when = at => String(at)) {
  if (!k) return '';
  if (isHeld(k)) return `revoked ${when(k.revokedAt)} ${HELD_KEY_WORDS}`;
  if (k.revokedAt) return `revoked ${when(k.revokedAt)}`;
  if (k.expired === true) return `expired${isTime(k.expiresAt) ? ` ${when(k.expiresAt)}` : ''} after ${KEY_IDLE_DAYS} days without use · make a new key and run Jarvis Setup again`;
  const uses = Number.isInteger(k.uses) ? k.uses : 0;
  const by = typeof k.madeBy === 'string' && k.madeBy ? ` from ${k.madeBy}` : '';
  const until = isTime(k.expiresAt) ? ` · expires ${when(k.expiresAt)} if unused` : '';
  return `made ${when(k.createdAt)}${by} · ${uses === 0 ? 'never used' : `last used ${when(k.lastUsedAt)} · ${uses} use${uses === 1 ? '' : 's'}`}${until}`;
}
// A key that no longer works: revoked, or expired. Its row is greyed. An expired key
// keeps its Revoke: only a revoke is on file (expiry is worked out from the clock).
export const keyGone = k => Boolean(k?.revokedAt) || k?.expired === true;
// After a code was made: the key it became, once the list holds a working key of that
// name that was not there before (`before`: the ids listed when the code was made).
export function pairedSince(before, keys, name) {
  const had = new Set(Array.isArray(before) ? before : []);
  return (Array.isArray(keys) ? keys : []).find(k => k && !keyGone(k) && k.name === name && !had.has(k.id)) ?? null;
}
// What the sheet says under a code it made: still waiting (show it), paired, or gone
// (used up by wrong tries, replaced or timed out).
export function codeState(made, data) {
  if (!made) return null;
  if (pairedSince(made.before, data?.keys, made.name)) return 'paired';
  return data?.waiting && data.waiting.name === made.name ? 'waiting' : 'gone';
}
// The keys to list: the ones that work, then every revoke held for this run only (each
// offers Revoke again: board 70cb9658), then the three that most recently stopped
// (revoked or expired), newest first.
const goneAt = k => (k.revokedAt ? k.revokedAt : isTime(k.expiresAt) ? k.expiresAt : 0);
export function keyRows(keys) {
  const list = Array.isArray(keys) ? keys.filter(k => k && typeof k.id === 'string') : [];
  const gone = list.filter(k => keyGone(k) && !isHeld(k)).sort((a, b) => goneAt(b) - goneAt(a)).slice(0, 3);
  return [...list.filter(k => !keyGone(k)), ...list.filter(isHeld), ...gone];
}

// What a file goes up as: a `photo` (resized to a JPEG first), a `pdf` (sent as
// is), or null (refused here: no text or other files from the page). A file from
// a drag can come with no type at all, so its name decides then.
export function fileKind(file) {
  if (!file) return null;
  const type = String(file.type ?? '').toLowerCase();
  const name = String(file.name ?? '');
  if (type.startsWith('image/')) return 'photo';
  if (type === PDF_TYPE) return 'pdf';
  if (type === '' && /\.pdf$/i.test(name)) return 'pdf';
  if (type === '' && /\.(heic|heif)$/i.test(name)) return 'photo';
  return null;
}

// The files a paste or a drop carries (a DataTransfer): `files` when the browser
// fills it, else the file items. An empty list means a plain text paste, which
// the box handles as ever.
export function transferFiles(dt) {
  if (!dt) return [];
  const files = [...(dt.files ?? [])];
  if (files.length > 0) return files;
  return [...(dt.items ?? [])].filter(i => i?.kind === 'file').map(i => i.getAsFile?.()).filter(Boolean);
}

// Whether a drag carries files at all (dragover can't read them yet, only the types).
export const dragHasFiles = dt => [...(dt?.types ?? [])].includes('Files');

// Which of `files` to take, given how many are already on the message (`held`,
// counting those still being prepared): photos and PDFs only, a PDF under 10 MB,
// at most four in all. `note` says what was left out, or is null.
export function intake(files, held = 0) {
  const take = [];
  let wrongType = 0, tooBig = 0, overCap = 0;
  for (const f of files ?? []) {
    const kind = fileKind(f);
    if (!kind) { wrongType++; continue; }
    if (kind === 'pdf' && f.size > FILE_MAX_BYTES) { tooBig++; continue; }
    if (held + take.length >= MAX_FILES) { overCap++; continue; }
    take.push({ file: f, kind });
  }
  const parts = [];
  if (wrongType) parts.push(`only photos and PDFs can be sent (${wrongType} left out)`);
  if (tooBig) parts.push(`a PDF must be under 10 MB (${tooBig} left out)`);
  if (overCap) parts.push(`at most ${MAX_FILES} files a message (${overCap} left out)`);
  const note = parts.length ? parts.join('; ').replace(/^./, c => c.toUpperCase()) + '.' : null;
  return { take, note };
}

// ---- the thread's rows ----

// Messages with a day line before the first of each day: Today, Yesterday, or
// Tue 11-10 for older days.
export function dayLabel(at, now = Date.now()) {
  const d = new Date(at), n = new Date(now);
  const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86400e3);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]} ${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function threadRows(list, now = Date.now()) {
  const rows = [];
  let last = null;
  for (const m of list) {
    const at = Number.isFinite(m.at) ? m.at : now;
    const label = dayLabel(at, now);
    if (label !== last) { rows.push({ type: 'day', key: `day-${label}`, label }); last = label; }
    rows.push({ type: 'message', key: m.id ?? m.clientId, message: m });
  }
  return rows;
}

// An event's notice line (server lib/events.mjs): the server's template words, as
// plain text (React escapes them; nothing here is ever HTML), and whether it was
// kept from the lead because the kill switch was on when it was made.
// `note`: why the lead never got it, when it didn't: made while events were off, or
// skipped at delivery (too old, cleared, the switch on, or a channel without events). For a
// request's row, that it refused itself.
export function eventLine(m) {
  const text = String(m?.text ?? '').replace(/\s+/g, ' ').trim() || 'An event';
  if (m?.kind === 'permission') return { text, off: false, note: rowRefused(m) };
  const off = m?.state === 'off';
  const note = off ? 'Not sent to Jarvis: events were off' : m?.state === 'undelivered' ? 'Not delivered to Jarvis' : null;
  return { text, off, note };
}

// Who a quote is from, in the reply's header.
export const quoteWho = q => (!q ? 'Reply' : q.from === 'jeff' ? 'You' : q.kind === 'event' ? 'Event' : 'Jarvis');

// The message a reply quotes, by id, when the page holds it.
export const quoted = (list, id) => (id ? list.find(m => m.id === id) ?? null : null);

// A quote's one line: the first 90 characters, newlines folded, a chat message's
// Markdown markers dropped (an event's words are plain text and stay as they are).
export const quoteLine = m => {
  if (!m) return 'an earlier message';
  const raw = String(m.text ?? '');
  const text = (m.kind === 'event' ? raw : markdownPlain(raw)).replace(/\s+/g, ' ').trim();
  if (text) return text.length > 90 ? `${text.slice(0, 89)}…` : text;
  if (m.attachments?.length > 0 && m.attachments.every(isPasted)) return fileLabel(m.attachments[0]);
  return m.attachments?.length ? `${m.attachments.every(a => isVideoType(a?.type)) ? 'Video' : 'Photo'}${m.attachments.length > 1 ? 's' : ''}` : 'an earlier message';
};
