// A message from the page that reaches the server long after it was written
// (board 89248590, 2026-11-20). Two iPad messages written 8 s apart at 12:10
// during an outage arrived at 15:38, 8 ms apart, as the page woke, with no tap.
// Nothing on the page re-sends by itself (it sends once, and again only on a Retry
// tap), so the two requests most likely sat in the iPad's network layer while the
// page slept. The server stamped them with the arrival time, and the lead read
// them as new.
//
// So the page says when a message was written (`composedAt`, the device's clock at
// the Send tap), and the server decides, since only it sees when a request lands:
//
// - A first attempt written more than STALE_SEND_MS ago is not stored. The answer
//   is 409 `{stale: true, composedAt}`, and the page turns the bubble into
//   "Written 12:10 PM, not sent" with Send now and Discard.
// - A send the owner tapped (Retry or Send now: `confirmed: true`) goes through
//   whatever its age.
// - A message stored more than STALE_SEND_MS after it was written keeps
//   `meta.composedAt`, the page shows "written 12:10 PM" under it, and the lead's
//   inbound line starts with a note saying when it was written and when it arrived.
// - A message stored on time but handed to the lead more than STALE_SEND_MS after its
//   Send tap (kept as `meta.tappedAt`, sendMeta) or, with no tap known, after it reached
//   the server (a replay: the lead's session or its channel was down while it waited;
//   or the restart catch-up) is late too, the same way (Ultron's M1 on channel 0.4.12,
//   board dacb4f5d, 2026-11-30, and his L2 on it, board 52301e7b): see leadTimes.
//
// A page built before this change sends no `composedAt`; its clientId
// (`p_<ms in base 36>_<6 random>`, web lib/orbit/chat.js newClientId) carries the
// same moment, so a request such a page left in flight is caught too.
//
// The device's clock is trusted to within the window: a time ahead of the server's
// counts as now (fails open, the old behaviour), and a device more than 5 minutes
// slow would need a tap on every send (iOS sets its clock from the network).
//
// This file is the age of a message and nothing else. The other lines the lead reads, and their order,
// are in lib/lead-text.mjs.
import { allowedNote, deniedNote, moreNote, waitedNote } from './waited-note.mjs';

export const STALE_SEND_MS = 5 * 60e3;

const CLIENT_ID_STAMP = /^p_([0-9a-z]{1,11})_[0-9a-z]{6}$/;
const FLOOR = Date.UTC(2020, 0, 1);

// The moment the message was written, from the body, at most `now`; null when
// unknown. A `composedAt` of the wrong type is the caller's to refuse (badTime).
export function composedAtOf(body, now) {
  let t = null;
  if (body?.composedAt !== undefined && body?.composedAt !== null) t = body.composedAt;
  else {
    const m = CLIENT_ID_STAMP.exec(typeof body?.clientId === 'string' ? body.clientId : '');
    if (m) t = Number.parseInt(m[1], 36);
  }
  if (!Number.isSafeInteger(t) || t < FLOOR) return null;
  return Math.min(t, now);
}

// Why the timing fields are refused, or null. A composedAt before 2020 is refused
// too (board f8e1ea1b): composedAtOf would read it as no time and skip the clientId's,
// so the send would pass as fresh. The page sends its clock at the Send tap.
export function badTime(body) {
  const c = body?.composedAt;
  if (c !== undefined && c !== null && !(Number.isSafeInteger(c) && c >= FLOOR)) return 'composedAt must be a time in ms, from 2020 on';
  const k = body?.confirmed;
  if (k !== undefined && k !== null && typeof k !== 'boolean') return 'confirmed must be true or false';
  return null;
}

// A first attempt (no tap) written longer ago than the window.
export const staleSend = ({ composedAt, confirmed = false }, now) =>
  confirmed !== true && Number.isSafeInteger(composedAt) && now - composedAt > STALE_SEND_MS;

// Stored late: what goes in the message's meta, or null.
export const lateMeta = (composedAt, at) =>
  (Number.isSafeInteger(composedAt) && at - composedAt > STALE_SEND_MS ? { composedAt } : null);

// What goes in the meta of an owner's message from the page: the Send tap's time
// (`tappedAt`, composedAtOf's: the body's composedAt, else the clientId's stamp) whenever
// it is known, and `composedAt` as well when it was stored late (lateMeta: the page draws
// its "written" line from that one only). Null when no time is known (a Shortcut, an id
// with no stamp). Ultron's L2 on §102 (board 52301e7b, 2026-12-15): with only the arrival
// kept, the lead's lateness was measured from it, so a send up to 5 minutes on the way
// and a line up to 5 minutes in the store were each on time and together could reach the
// lead about 10 minutes after the tap with no mark. leadTimes measures from tappedAt.
export function sendMeta(composedAt, at) {
  if (!Number.isSafeInteger(composedAt)) return null;
  return { ...lateMeta(composedAt, at), tappedAt: composedAt };
}

const pad2 = n => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The server's zone at `at`, short: EST or EDT in US Eastern (the one a given moment
// was in, so each side of a clock change gets its own), GMT+9 or GMT+5:30 where
// English has no short name, UTC under TZ=UTC. Made per call, so it always follows
// the zone the hours below come from.
export function zoneOf(at) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(new Date(at));
  return parts.find(p => p.type === 'timeZoneName')?.value ?? 'local time';
}

// "12:10 PM EST" in the server's local time, with the day in front ("Nov 19 12:10 PM
// EST") when it isn't `ref`'s. Ultron's L3 (board b547ea09, 2026-11-24): the note used
// to say "15:10" with no zone, beside the channel's UTC `ts`, so the two could be read
// as one clock. The zone makes it unambiguous for the lead, and the 12-hour clock is
// the page's own (web lib/orbit/page.js clock: "written 12:10 PM" under the bubble), so
// a time the lead quotes from the note matches what the owner sees.
//
// A moment past the range a Date holds (beyond ±8.64e15 ms, Ultron's 12-15 low 2 on §105)
// is UNKNOWN_TIME, fixed words: Intl throws a RangeError for an invalid date, and a
// throw here failed the whole lead line of a damaged record.
export const UNKNOWN_TIME = 'an unknown time';
export function when(at, ref = at) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return UNKNOWN_TIME;
  const r = new Date(ref);
  const h = d.getHours() % 12 === 0 ? 12 : d.getHours() % 12;
  const hm = `${h}:${pad2(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'} ${zoneOf(at)}`;
  const sameDay = d.getFullYear() === r.getFullYear() && d.getMonth() === r.getMonth() && d.getDate() === r.getDate();
  return sameDay ? hm : `${MONTHS[d.getMonth()]} ${d.getDate()} ${hm}`;
}
export function lateBy(ms) {
  const min = Math.round(ms / 60e3);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  if (h >= 48) return `${Math.floor(h / 24)} days`;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

// The line in front of a late message on the lead's inbound stream (the stored
// text stays as typed). Server-made words; the owner's own text follows it:
// "[Written 12:10 PM EST, delivered 3:38 PM EST: 3 h 28 min late. …]". Both times carry
// their zone, so a message written before a clock change and delivered after it reads
// right ("1:50 AM EDT, delivered 1:20 AM EST: 30 min late"). About 100 to 130
// characters; the restart catch-up counts it as part of the text (lib/chat-catchup.mjs).
export const lateNote = (composedAt, at) =>
  `[Written ${when(composedAt, at)}, delivered ${when(at)}: ${lateBy(at - composedAt)} late. Read it as of when it was written.]`;

// The late note at the very start of a text in the lead's form (leadText), with the gap
// that follows it, or '' when the text doesn't start with one. The restart catch-up puts
// its left-out note after it, never in front (lib/chat-catchup.mjs fitCatchUp; Ultron's
// low on §103, board 52301e7b): the lead's style reads a message as late when its text
// starts with "[Written ", so a waited message must still start that way. Matched by its
// shape, not rebuilt from times: the catch-up gets the lead-form text only. Text the owner
// typed in this shape (a late note pasted back) already starts with "[Written ", so the
// left-out note going after it changes nothing the lead reads.
//
// Each field has a bound (Ultron's L1 on §104, board d057ed73, 2026-12-15): with three
// open `[^\]\n]*` runs, text the owner typed as "[Written " and then many ", delivered "
// and many ": " with no "]" could be split three ways at every place, about 1 s of
// backtracking for 7,250 characters, on every catch-up while it waited. A time lateNote
// writes is at most about 25 characters ("Nov 19 12:25 PM GMT+13:45", the widest zone
// name `when` gets from Intl), and a lateness at most about 10 ("26 days", "23 h 59 min",
// "7300 days"), so 40 and 20 leave room and keep the work under 40 x 40 x 20 tries.
const LATE_NOTE_START = /^\[Written [^\]\n]{1,40}, delivered [^\]\n]{1,40}: [^\]\n]{1,20} late\. Read it as of when it was written\.\](?:\n\n|$)/;
export const lateNoteStart = text => (typeof text === 'string' ? LATE_NOTE_START.exec(text)?.[0] ?? '' : '');

// The composedAt of a stored message that arrived late, or null. The 2020 floor is
// composedAtOf's (Ultron's 12-15 low 2 on §105): lateMeta only stores one past it, so an
// earlier one is a damaged or hand-made record, and one below the range a Date holds
// made when() throw for that record.
export function lateComposedAt(m) {
  const c = m?.meta?.composedAt;
  return Number.isSafeInteger(c) && c >= FLOOR && Number.isSafeInteger(m?.at) && m.at - c > STALE_SEND_MS ? c : null;
}

// The two times the lead's copy of a stored message carries when it is handed over at
// `sentAt` (by default when it reached the server, `m.at`): `at`, the inbound line's
// time (the channel's tag shows it as `ts`), and `composedAt`, when it was written if
// that was long before `at` (the tag's written= and late="1"), else null.
//
// - Handed over within STALE_SEND_MS of reaching the server (the live stream, and the
//   history call, which passes no `sentAt`): `at` is when it reached the server, and
//   `composedAt` is the late send's own (lateComposedAt), as before; or, when the tap was
//   more than STALE_SEND_MS before `sentAt`, the tap (below).
// - Handed over later than that (a replay after the lead's session or channel was down,
//   Ultron's M1 on channel 0.4.12, board dacb4f5d; or the restart catch-up of a message a
//   stalled session's channel acked hours before, Ultron's 12-15 M1, board a5824874,
//   chat-socket leadMessage): `at` is `sentAt`, and `composedAt` is
//   the late send's own, else the tap (tappedAtOf: meta.tappedAt, else when it reached
//   the server). A message that waited in the store read as new before: the line carried
//   only the time it reached the server, and the channel marks late only what
//   `composedAt` says was written more than 5 minutes before `at`.
//
// So `at` (the tag's `ts`) is when the message reached the server, except on a line
// handed over more than 5 minutes after that, or more than 5 minutes after its Send tap
// (below), where it is when the line went: either way within 5 minutes of when the lead
// was handed it, which is what the channel's instruction calls ts ("when it arrived").
// The page and the store keep `m.at` unchanged. (Ultron's L2 on §104: this said only
// "after that", from before the tap was kept.)
//
// Measured from the Send tap when it is known (Ultron's L2 on §102, board 52301e7b): a
// message stored on time carries `meta.tappedAt` (sendMeta), and one handed over more
// than STALE_SEND_MS after its tap is late even when neither leg alone was (4 minutes on
// the way, 4 in the store): `at` is then `sentAt` and `composedAt` the tap, so the
// channel's rule (`at - composedAt` over 5 minutes) marks it and written= is the tap
// itself, not the arrival. A message stored before tappedAt existed, or with no tap time
// (a Shortcut), is measured from its arrival as before. The history call (no `sentAt`)
// is unchanged: a message stored on time is within 5 minutes of its tap.
export function leadTimes(m, sentAt = m?.at) {
  const stored = lateComposedAt(m);
  if (!Number.isSafeInteger(m?.at) || !Number.isSafeInteger(sentAt)) return { at: m?.at, composedAt: stored };
  if (sentAt - m.at > STALE_SEND_MS) return { at: sentAt, composedAt: stored ?? tappedAtOf(m) };
  if (stored !== null) return { at: m.at, composedAt: stored };
  const tap = tappedAtOf(m);
  if (sentAt - tap > STALE_SEND_MS) return { at: sentAt, composedAt: tap };
  return { at: m.at, composedAt: null };
}

// When the owner tapped Send on a stored message, as well as the server knows: the meta's
// tappedAt (a time in ms from 2020 on, not after the arrival), else a late send's
// composedAt, else the arrival itself. `m.at` must be a time in ms. The 2020 floor is
// composedAtOf's and badTime's (Ultron's L3 on §104): sendMeta only ever stores a time
// past it, so a tappedAt before it is a damaged or hand-made record, and taking it would
// mark the message late by decades.
export const tappedAtOf = m => deviceTapOf(m) ?? m.at;
// The same without the last step: what a device said, or null.
function deviceTapOf(m) {
  const t = m?.meta?.tappedAt;
  if (Number.isSafeInteger(t) && t >= FLOOR && t <= m.at) return t;
  return lateComposedAt(m);
}

// The two times of an owner's message as the channel gets them, in fields of their own beside the text, so
// that no program has to read them out of the server's lines in front of it (board 1b2a0e06). Each is named
// for the clock it comes from, and that says what it may be used for:
//
// - `serverArrivedAt`, this server's clock: when the message was stored here. (A tap that can be undone is
//   stored a few seconds after it came.) The lead's own session file goes by the same clock, so the two can be
//   compared. He tapped before it, so nothing that the lead wrote after it was in front of him. How long
//   before, it doesn't say.
// - `deviceTappedAt`, the clock of his phone, tablet or browser: when he tapped Send. That clock can be wrong,
//   and whoever holds a paired device can send any time. One ahead of this server's was set back to the
//   arrival (composedAtOf), so a time close to the arrival proves nothing. Null when no device said one (a
//   Shortcut, an id with no stamp).
//   **It may only take away.** What the lead wrote after it he had not seen, so the message answers nothing in
//   that. It never gives: not that a message is on time, not that he had seen a question, and not that his
//   words belong to an older question and so count after all. No message counts because of a device's time
//   that would not count without it.
//
// Neither makes anything late or on time: that stays with leadTimes, whose `at` and `composedAt` they stand beside.
export const tapTimes = m => ({ deviceTappedAt: deviceTapOf(m), serverArrivedAt: Number.isSafeInteger(m?.at) ? m.at : null });

// The lines about a message's age, which stand first in the lead's copy (lib/lead-text.mjs leadText puts
// the rest behind them): the late note, then what came after its tap. They say what an old message can't
// approve, so they are made here, beside the rule for late, and not where the other lines are put together.
//
// `came` ({ wrote, more, allowed, denied }, lib/chat-socket.mjs, cameOf) is given for one that was some time on its
// way: what the lead wrote to him since its tap (or, when nothing, how long it waited), how many approval
// cards he allowed since (and, in the catch-up, denied), and how many of his follow it right away. Its lines
// (lib/waited-note.mjs) stand right after the late note, in front of everything that could be read as
// an answer. `at` is the line's own time (leadTimes), `waited` whether `came` gave any line. `kinds` names
// each of `notes`, in the same order (lib/lead-text.mjs, NOTE_KINDS).
export function startNotes(m, sentAt = m?.at, came = null) {
  const { at, composedAt } = leadTimes(m, sentAt);
  const notes = [], kinds = [];
  const add = (kind, note) => { if (note) { notes.push(note); kinds.push(kind); } };
  if (composedAt !== null) add('late', lateNote(composedAt, at));
  const before = notes.length;
  const ms = came === null || composedAt !== null ? 0 : sentAt - tappedAtOf(m);
  add('waited', waitedNote({ wrote: came?.wrote, ms, tappedAt: tappedAtOf(m), when: t => when(t, sentAt) }));
  add('allowed-since', allowedNote(came?.allowed));
  add('denied-since', deniedNote(came?.denied));
  add('more-follow', moreNote(came?.more));
  return { at, notes, kinds, waited: notes.length > before };
}
