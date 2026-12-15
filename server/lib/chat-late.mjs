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
// - A message stored on time but sent down the inbound stream more than
//   STALE_SEND_MS after it reached the server (a replay: the lead's session or its
//   channel was down while it waited) is late too, the same way (Ultron's M1 on
//   channel 0.4.12, board dacb4f5d, 2026-11-30): see leadTimes.
//
// A page built before this change sends no `composedAt`; its clientId
// (`p_<ms in base 36>_<6 random>`, web lib/orbit/chat.js newClientId) carries the
// same moment, so a request such a page left in flight is caught too.
//
// The device's clock is trusted to within the window: a time ahead of the server's
// counts as now (fails open, the old behaviour), and a device more than 5 minutes
// slow would need a tap on every send (iOS sets its clock from the network).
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
export function when(at, ref = at) {
  const d = new Date(at);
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

// The composedAt of a stored message that arrived late, or null.
export function lateComposedAt(m) {
  const c = m?.meta?.composedAt;
  return Number.isSafeInteger(c) && Number.isSafeInteger(m?.at) && m.at - c > STALE_SEND_MS ? c : null;
}

// The two times the lead's copy of a stored message carries when it is handed over at
// `sentAt` (by default when it reached the server, `m.at`): `at`, the inbound line's
// time (the channel's tag shows it as `ts`), and `composedAt`, when it was written if
// that was long before `at` (the tag's written= and late="1"), else null.
//
// - Handed over within STALE_SEND_MS of reaching the server (the live stream, and the
//   history call, which passes no `sentAt`): `at` is when it reached the server, and
//   `composedAt` is the late send's own (lateComposedAt), as before.
// - Handed over later than that (a replay after the lead's session or channel was down,
//   Ultron's M1 on channel 0.4.12, board dacb4f5d; or the restart catch-up of a message a
//   stalled session's channel acked hours before, Ultron's 12-15 M1, board a5824874,
//   chat-socket leadMessage): `at` is `sentAt`, and `composedAt` is
//   the late send's own, else when it reached the server. A message that waited in the
//   store read as new before: the line carried only the time it reached the server, and
//   the channel marks late only what `composedAt` says was written more than 5 minutes
//   before `at`. Since the page's Send tap is at most STALE_SEND_MS before `m.at` for a
//   message stored on time, written= is then right to within those 5 minutes.
//
// So `at` (the tag's `ts`) is when the message reached the server, except on a line
// handed over more than 5 minutes after that, where it is when the line went: either way
// within 5 minutes of when the lead was handed it, which is what the channel's
// instruction calls ts ("when it arrived"). The page and the store keep `m.at` unchanged.
export function leadTimes(m, sentAt = m?.at) {
  const stored = lateComposedAt(m);
  if (Number.isSafeInteger(m?.at) && Number.isSafeInteger(sentAt) && sentAt - m.at > STALE_SEND_MS) return { at: sentAt, composedAt: stored ?? m.at };
  return { at: m?.at, composedAt: stored };
}

// The owner's chat text as the lead reads it, wherever it reads it: the inbound
// stream (chat-socket toInbound, which passes the time it sends the line), the
// restart catch-up (/v1/unanswered, which passes the time it answers) and the history
// call (/v1/history, which passes none: a record as of arrival). A late one
// (leadTimes) starts with the note; everything else, the lead's own words included,
// is the stored text unchanged. Ultron's M1 (board cd4d7dc3): only the stream had the
// note, so a message caught up after a restart read as new. The page gets the stored
// text and draws its own "written" line.
export function leadText(m, sentAt = m?.at) {
  if (m?.from !== 'jeff' || m?.kind !== 'chat') return m?.text;
  const { at, composedAt } = leadTimes(m, sentAt);
  if (composedAt === null) return m.text;
  const note = lateNote(composedAt, at);
  return m.text ? `${note}\n\n${m.text}` : note;
}
