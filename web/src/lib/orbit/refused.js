// The cards that refused themselves because nobody answered (single-pane build 26, NEXT §180): the
// words of the line in Needs you, from the chat status's `refused`. The server lists one only on
// the channel's word for that card, and `as` says how sure the words may be:
//   sure      its call ended there and then
//   unless    the same word, but the channel can't see an answer given in the Claude app or at the terminal
//   restart   the channel had restarted, so it may have been answered or gone before
//   other     refused for a reason this server doesn't know
// Checked by web/test/orbit-refused.test.js.
import { localToday } from '../due.js';
import { clock } from './page.js';
import { shortDay } from './put-off.js';
import { APP_OR_MINI } from './live.js';

const finite = Number.isFinite;
const AS = ['sure', 'unless', 'restart', 'other'];
const word = v => (typeof v === 'string' && v !== '' ? v : null);

// The lines as the server sent them, checked, oldest first.
export function readRefused(list) {
  return (Array.isArray(list) ? list : []).filter(r => r && typeof r.id === 'string' && finite(r.relayedAt) && finite(r.refusedAt)).map(r => ({
    id: r.id, relayedAt: r.relayedAt, refusedAt: r.refusedAt, minutes: finite(r.minutes) ? r.minutes : null, tool: word(r.tool), run: word(r.run),
    tapped: r.tapped === 'allow' || r.tapped === 'deny' ? r.tapped : null, as: AS.includes(r.as) ? r.as : 'unless',
    ...(r.away === true ? { away: true } : {})
  })).sort((a, b) => a.refusedAt - b.refusedAt);
}
// The ones before those, from the status's `refusedOlder`, when there are more than it lists: how
// many, when the first and the last refused themselves, and what holds for every one of them.
export const readOlder = o => (Number.isInteger(o?.count) && o.count > 0 && finite(o.first) && finite(o.last) && typeof o.key === 'string' ? { count: o.count, first: o.first, last: o.last, key: o.key, away: o.away === true, plain: o.plain === true, sure: o.sure === true } : null);
// The shorter wait of a card that comes at night with nobody here, from the chat status's `nightCard`:
// { minutes, from, until } (the hours it holds in), or null for none or one that can't be read.
const isHour = h => Number.isInteger(h) && h >= 0 && h < 24;
export const readNightCard = n => (finite(n?.limitMs) && n.limitMs >= 60e3 && isHour(n.from) && isHour(n.until) ? { minutes: Math.round(n.limitMs / 60e3), from: n.from, until: n.until } : null);
export const hourWords = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;

export const refusedKey = r => `${r.id}:${r.relayedAt}`;
// Whether a drawn card is one of them: a request id can come round again, and its time can't.
export const isRefused = (list, card) => (Array.isArray(list) ? list : []).some(r => r.id === card?.requestId && Math.abs(r.relayedAt - card.relayedAt) <= 5e3);

// ---- the closed cards themselves, over Chat's message box ----

// Whether a card is one that refused itself and is over for good, so that it may go before its time: not one
// whose call still looks open at the Mac mini, nor one he had allowed or whose tap failed, which say what became of that.
export const canClear = p => p?.state === 'refused' && p.refusedAs !== 'open' && p.tapped !== 'allow' && !p.failed;
// Whether its line was answered, on any device: `status` no longer has it, neither listed nor among the ones before those.
// Only a status sent after the card's own refusal says so (useChat.js).
export function lineAnswered(p, status) {
  if (!canClear(p) || status === null || typeof status !== 'object') return false;
  const older = readOlder(status.refusedOlder);
  return !isRefused(readRefused(status.refused), { requestId: p.requestId, relayedAt: p.relayedAt ?? p.openedAt }) && !(older !== null && p.refusedAt <= older.last);
}
// The map of requests after a status, without those; the same map when there are none.
export function withoutAnswered(map, status) {
  const gone = [...map].filter(([, p]) => lineAnswered(p, status));
  if (gone.length === 0) return map;
  const next = new Map(map);
  for (const [id] of gone) next.delete(id);
  return next;
}
// One tap for several (ClearCards.jsx): from this many on.
export const CLEAR_FROM = 2;
export const clearWords = n => ({ say: `${n} cards that refused themselves`, button: `Dismiss all ${n}` });

const at = (t, now) => (localToday(new Date(t)) === localToday(new Date(now)) ? clock(t) : `${clock(t)} on ${shortDay(localToday(new Date(t)))}`);
const NOBODY = ', because nobody was using JarvisOS';
// (Read as a line is made, not at the start: live.js comes round to this file.)
const unless = (what = 'it') => `, unless you had already answered ${what} in ${APP_OR_MINI}`;

function said(r, now) {
  const t = at(r.refusedAt, now);
  if (r.as === 'restart') return `A card ran out of time at ${t}, after Jarvis's channel had restarted. If it was still open, it was refused, and nothing in it ran.`;
  if (r.as === 'other') return `Jarvis's channel refused a card at ${t}, and didn't say why. Nothing in it ran${unless()}.`;
  const sure = r.as === 'sure' ? '' : unless();
  if (r.tapped === 'allow') return `Your Allow came too late: the card had refused itself at ${t}. Nothing in it ran${sure}.`;
  if (r.tapped === 'deny') return `A card refused itself at ${t}, before your Deny reached it. Nothing in it ran${sure}.`;
  return `A card refused itself at ${t}${r.away ? NOBODY : ''}. Nothing in it ran${sure}.`;
}
// How a request's own row in the thread ended, from the server's `refused` ({ at, as }), or null: for a row
// without it (an answered one, one that still waits, one from before the server kept this), for one whose
// call still looked open well after (`open`), and for a word this page doesn't know.
// The row stands for good, and the call may be answered there after the refusal as well as before it (a Deny
// that never arrived): so its "unless" names no time.
const rowUnless = () => `, unless it was answered in ${APP_OR_MINI}`;
export function rowRefused(m) {
  const r = m?.refused;
  if (!finite(r?.at) || !finite(m.at)) return null;
  const t = at(r.at, m.at);
  if (r.as === 'other') return `Refused by Jarvis's channel at ${t}, which didn't say why. Nothing in it ran${rowUnless()}.`;
  return r.as === 'sure' || r.as === 'unless' ? `Refused itself at ${t}. Nothing in it ran${r.as === 'sure' ? '' : rowUnless()}.` : null;
}
// "Bash, for Quill. Asked at 1:58 AM, and nobody answered in 15 minutes."
const about = (r, now) => `${[r.tool, r.run && `for ${r.run}`].filter(Boolean).join(', ') || 'An approval card'}. Asked at ${at(r.relayedAt, now)}${r.minutes !== null && r.as !== 'other' && r.tapped === null ? `, and nobody answered in ${r.minutes} minute${r.minutes === 1 ? '' : 's'}` : ''}.`;

// How many cards the message names (server/lib/refused-note.mjs, ASK_AGAIN_MAX). Said when there are more: with a
// night's short cards, or more than the line lists.
export const ASK_NAMES = 10;
const REACH = ` Jarvis gets the ids of the ${ASK_NAMES} newest only. Of the older ones he learns how many there were and since when, not which.`;
export const ASK_AGAIN_NOTE = 'Ask me again tells Jarvis you\'re here now. It is not an OK: a new card comes if the step is still needed.';

// { title, rows, cards, older, note }, or null for none: `rows` one text for each card, the newest first, and
// `cards` what a tap answers for, which is only what is named here, and `older` ({ key, last } or null) what
// is only counted.
export function refusedView(list, now, older = null) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const cards = list.map(r => ({ id: r.id, relayedAt: r.relayedAt }));
  const newest = list.toReversed();
  if (list.length === 1 && older === null) return { title: said(list[0], now), rows: [{ key: refusedKey(list[0]), text: about(list[0], now) }], cards, older: null, note: ASK_AGAIN_NOTE };
  const count = list.length + (older?.count ?? 0);
  const last = at(newest[0].refusedAt, now);
  const first = at(older === null ? list[0].refusedAt : Math.min(older.first, list[0].refusedAt), now);
  const nobody = list.every(r => r.away === true) && older?.away !== false;
  const when = nobody ? `${first === last ? `at ${last}` : `between ${first} and ${last}`}${NOBODY}` : `the last at ${last}`;
  // Nothing but "refused itself, and nothing ran" for every one: the title says it all.
  const plain = list.every(r => (r.as === 'sure' || r.as === 'unless') && r.tapped === null) && older?.plain !== false;
  return {
    title: plain
      ? `${count} cards refused themselves${nobody ? ' ' : ', '}${when}. Nothing in them ran${list.some(r => r.as === 'unless') || older?.sure === false ? unless('one') : ''}.`
      : `${count} cards ended without your answer, the last at ${last}.`,
    rows: [
      ...newest.map(r => ({ key: refusedKey(r), text: plain ? `${at(r.refusedAt, now)}: ${about(r, now)}` : `${said(r, now)} ${about(r, now)}` })),
      ...(older === null ? [] : [{ key: 'older', text: `And ${older.count} before ${list.length === 1 ? 'that' : 'those'}, the first at ${at(older.first, now)}. They are counted here, not listed.` }])
    ],
    cards,
    plain,
    older: older === null ? null : { key: older.key, last: older.last },
    note: `${ASK_AGAIN_NOTE}${count > ASK_NAMES && (older !== null || list.some(r => r.away === true)) ? REACH : ''}`
  };
}

// ---- the same line in Chat (docs/readme/ask-me-again-in-chat.md) ----

// The switch: false, and Chat has no such line.
export const REFUSED_IN_CHAT = true;
export const NO_LINE = Object.freeze({ list: Object.freeze([]), older: null });
// What it draws, from Chat's own status, which only a paired device has. One that can't be read has no line.
export const refusedInChat = status => (REFUSED_IN_CHAT ? { list: readRefused(status?.refused), older: readOlder(status?.refusedOlder) } : NO_LINE);

// What stands in the line's place after Ask me again.
export const askedLine = connected => (connected === false
  ? 'Sent. Jarvis is offline, so he reads it when he is back. A new card comes if the step is still needed.'
  : 'Jarvis knows you\'re here. A new card comes if the step is still needed.');
export function tapProblem(err) {
  if (err?.body?.over === true) return 'This was answered already, on this device or another.';
  if (err?.body?.stale === true) return 'That tap took too long to arrive, so nothing was done with it. Tap again.';
  return err?.status === 404 ? 'This server can\'t take that yet. Update JarvisOS first.' : `That didn't go: ${err?.message ?? 'no answer'}. Tap again.`;
}
