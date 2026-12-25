// A tap is coming (single-pane build 44; NEXT §203): the lead's programs say that an approval card is
// about to come, so that the owner can be there for it. The page shows one line of it, one
// notification goes about two minutes before, and his "Not for an hour" goes to the lead as a message.
//
// What holds:
// - It is told on the ingest socket alone (routes.mjs, COMING_ROUTE): { kind, at, count }, a kind of
//   five, a time from now to AHEAD_MS ahead and a count of 1 to 9, or { clear: true }. No text of
//   anyone's: the words are the page's and this file's own. One line at a time: the next call takes
//   its place. The same call again changes nothing, so a caller may repeat one it got no answer to.
// - `count` is how many cards come in all: the first about `at`, the rest within the hour after it.
// - The line ends when any approval card opens (one the channel relayed at or after the call), when
//   it is cleared, or STAYS_MS after its time. What it is for is the caller's word: a card is never
//   matched to it, and nothing here opens, holds, answers or shortens one.
// - The notification: fixed words, once for a line, only in the minute that is two to one before its
//   time, so never late: after a restart, or for a card told of too close to it, none goes. None while a device is in his hand
//   (lib/front.mjs), from 22:00 to 07:00 (`quiet`), while its row in Switches is off, inside an hour
//   he asked for, past DAY_MAX in one day, or within GAP_MS of the last one, whatever the call changed:
//   a caller that corrects its time each minute buzzes once. "Told" is on disk before it goes, so a
//   restart can't send it twice, and it is not tried again: a later try would be late.
// - Not for an hour is his own message in fixed words (lib/coming-note.mjs), once, and only for a tap
//   that is less than an hour away. The hour is kept apart from the line, so a new line for a time
//   inside it still says that he asked. Undo ends it at once, with a message of the same sort.
// - The file (server/data/coming.json, 0600, through lib/sent-store.mjs) holds the line, his hour, the
//   day's count and the last one's time. One that can't be read never stops the server: it is set
//   aside, and none stands.
// - The calls write at most LOG_MAX lines an hour in the service log (lib/line-cap.mjs).
import { randomBytes } from 'node:crypto';
import { HOUR_MS, HOUR_SAY, KIND_WORDS, UNDO_SAY, hourRef, isCount, isKind, undoRef } from './coming-note.mjs';
import { createLineCap } from './line-cap.mjs';

const MIN = 60e3;
export const COMING_ROUTE = '/api/ingest/coming';
export const COMING_BODY_MAX = 256;
export const AHEAD_MS = 12 * HOUR_MS;
export const GRACE_MS = MIN;           // how far behind `at` may be when the call arrives
export const STAYS_MS = 30 * MIN;
export const BUZZ_MS = 2 * MIN;        // from here...
export const LAST_MS = MIN;            // ...to here before its time, the notification may go
export const DAY_MAX = 6;
export const GAP_MS = 10 * MIN;        // from one notification to the next, at least
export const PASS_MS = 10e3;
// The first look after a start waits for the pages' marks (one each 20 s while a device is touched):
// they are in memory only, so before that no device seems to be in his hand.
export const FIRST_LOOK_MS = 25e3;
export const LOG_MAX = 30;
export const heldLine = (counts, windowMs) => {
  const total = Object.values(counts).reduce((a, n) => a + n, 0);
  return `coming: ${total} more ${total === 1 ? 'call' : 'calls'} in the last ${Math.round(windowMs / MIN)} minutes, past the ${LOG_MAX} lines logged one by one (${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')})`;
};
export const COMING_FILE_MAX_BYTES = 4096;
export const COMING_WORDS = 'A card is coming in about 2 minutes';
const VERSION = 1;
const ID = /^[0-9a-f]{16}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const time = v => Number.isSafeInteger(v) && v > 0 && !Number.isNaN(new Date(v).getTime());
const pad = n => String(n).padStart(2, '0');
const dayOf = at => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const clockOf = at => { const d = new Date(at); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const errorOf = err => err?.code ?? err?.name ?? 'error';

// The call's body, checked: { ok, value } or { ok: false, error }, in words that repeat nothing of it.
export function checkComing(body, now) {
  const bad = error => ({ ok: false, error });
  if (!isObject(body)) return bad('the body must be { kind, at, count } or { clear: true }');
  const keys = Object.keys(body).sort().join();
  if (keys === 'clear' && body.clear === true) return { ok: true, value: { clear: true } };
  if (keys !== 'at,count,kind') return bad('the body must be { kind, at, count } or { clear: true }');
  if (!isKind(body.kind)) return bad(`kind must be one of ${Object.keys(KIND_WORDS).join(', ')}`);
  if (!time(body.at)) return bad('at must be a time in whole ms');
  if (body.at < now - GRACE_MS) return bad('at must not be over');
  if (body.at > now + AHEAD_MS) return bad('at must be at most 12 hours ahead');
  if (!isCount(body.count)) return bad('count must be a whole number from 1 to 9');
  return { ok: true, value: { kind: body.kind, at: body.at, count: body.count } };
}

// The file's three parts, each checked, or null for one that is not whole.
function lineOf(l) {
  if (!isObject(l) || typeof l.id !== 'string' || !ID.test(l.id) || !isKind(l.kind) || !isCount(l.count) || !time(l.at) || !time(l.setAt) || typeof l.told !== 'boolean') return null;
  if (l.at < l.setAt - GRACE_MS || l.at > l.setAt + AHEAD_MS) return null;
  return { id: l.id, kind: l.kind, at: l.at, count: l.count, setAt: l.setAt, told: l.told };
}
const hourIn = h => (isObject(h) && time(h.at) && h.until === h.at + HOUR_MS ? { at: h.at, until: h.until } : null);
const sentIn = s => (isObject(s) && typeof s.day === 'string' && DAY.test(s.day) && Number.isSafeInteger(s.n) && s.n >= 0 && time(s.at) ? { day: s.day, n: s.n, at: s.at } : null);
const NOTHING = Object.freeze({ line: null, hour: null, sent: null });

export const CHANGED = 'That changed since this page last looked, so nothing was sent.';
export const TOO_FAR = 'That tap is more than an hour away, so there is nothing to put off yet.';
export const CHAT_OFF = 'The chat is off on this server, so nothing was sent.';

// `store` is createReminderFile's (lib/reminders.mjs); `on()` its row in Switches and `quiet` the
// events module's isQuiet. The rest comes with `begin`, once the chat is set up: `push({ tag, left })`
// is the push service's coming, `targets()` the devices it would go to, `inHand()` whether one is in
// use now, `say({ clientId, text, device, meta })` stores a message of his, `online()` whether the
// lead's channel is connected.
export function createComing({ store, on = () => true, quiet = () => false, now = Date.now, log = console.log, setTimer = undefined }) {
  const callLine = createLineCap({ log, max: LOG_MAX, clock: () => now(), setTimer, summary: heldLine });
  let state = NOTHING;
  let failSaid = false;
  let parts = null;
  let passing = false;
  let queue = Promise.resolve();
  const serial = fn => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };
  const view = s => ({ v: VERSION, ...s });
  // The caller's word, on disk first, or the call fails and says so.
  async function keep(next) {
    await store.write(view(next));
    state = next;
  }
  // What the server itself sees counts at once; the next change writes the file again.
  async function note(next) {
    state = next;
    try { await store.write(view(next)); failSaid = false; } catch (err) {
      if (!failSaid) log(`coming: the file could not be written (${errorOf(err)}); a restart now could show or tell one again`);
      failSaid = true;
    }
  }
  const lineNow = () => (state.line !== null && now() < state.line.at + STAYS_MS ? state.line : null);
  const hourNow = () => (state.hour !== null && now() < state.hour.until ? state.hour : null);

  // Once, before the server listens.
  const load = () => serial(async () => {
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    const read = { line: lineOf(raw.line), hour: hourIn(raw.hour), sent: sentIn(raw.sent) };
    const whole = raw.v === VERSION && Object.keys(read).every(k => read[k] !== null || raw[k] === null);
    state = raw.v === VERSION ? read : NOTHING;
    if (whole) return;
    log('coming: the file could not be read whole; the old one is kept as coming.json.damaged');
    try { await store.setAside(); } catch (err) { log(`coming: the damaged file could not be set aside (${errorOf(err)})`); }
    await note(state);
  });

  // The call on the ingest socket: `value` is checkComing's. Resolves to the 200's body.
  const post = value => serial(async () => {
    const had = lineNow();
    const askedUntil = hourNow()?.until ?? null;
    if (value.clear === true) {
      if (state.line !== null) await keep({ ...state, line: null });
      if (had !== null) callLine('coming: the line was cleared by its caller', 'cleared');
      return { ok: true, cleared: had !== null, askedUntil };
    }
    const { kind, at, count } = value;
    const same = had !== null && had.kind === kind && had.at === at && had.count === count;
    if (!same) {
      await keep({ ...state, line: { id: randomBytes(8).toString('hex'), kind, at, count, setAt: now(), told: false } });
      callLine(`coming: a tap was said to come at about ${clockOf(at)} (${kind}, ${count} in all)${had === null ? '' : ', in place of the one before'}`, 'said');
    }
    return { ok: true, replaced: had !== null && !same, kind, at, count, until: at + STAYS_MS, askedUntil };
  });

  // An approval card opened on the page: whichever it is, the line is over. One relayed before the
  // call (drawn again, or brought back by a restart) was there already and ends nothing.
  const cardOpened = relayedAt => serial(async () => {
    if (state.line === null || !(relayedAt >= state.line.setAt)) return;
    await note({ ...state, line: null });
    log('coming: a card opened, so the line is over');
  });

  // For a paired device's page.
  function list() {
    const l = lineNow(), h = hourNow();
    return { line: l === null ? null : { id: l.id, kind: l.kind, at: l.at, count: l.count }, hour: h, online: parts?.online() === true };
  }

  // Not for an hour, tapped beside line `id`. Answers { ok, status, sent, body }.
  const hour = ({ id, device, meta = null }) => serial(async () => {
    const no = (status, error) => ({ ok: false, status, sent: false, body: { error, coming: list() } });
    const l = lineNow();
    if (l === null || l.id !== id) return no(409, CHANGED);
    const h = hourNow();
    // Asked already, on this device or another: said, and not sent again.
    if (h !== null && l.at < h.until) return { ok: true, status: 200, sent: false, body: { ok: true, coming: list() } };
    const at = now();
    if (l.at - at >= HOUR_MS) return no(409, TOO_FAR);
    if (parts === null) return no(503, CHAT_OFF);
    const until = at + HOUR_MS;
    await parts.say({ clientId: `hour:${l.id}:${at}`, text: HOUR_SAY, device, meta: { ...meta, ref: hourRef(l, until) } });
    await note({ ...state, hour: { at, until } });
    return { ok: true, status: 200, sent: true, body: { ok: true, coming: list() } };
  });

  // Undo, tapped beside the same line: the hour is over at once, on every device and for the caller.
  const undo = ({ id, device, meta = null }) => serial(async () => {
    const no = (status, error) => ({ ok: false, status, sent: false, body: { error, coming: list() } });
    const l = lineNow();
    if (l === null || l.id !== id) return no(409, CHANGED);
    const h = hourNow();
    // Taken back already, or over by itself: said, and nothing is sent.
    if (h === null) return { ok: true, status: 200, sent: false, body: { ok: true, coming: list() } };
    if (parts === null) return no(503, CHAT_OFF);
    await parts.say({ clientId: `hour-undo:${l.id}:${h.at}`, text: UNDO_SAY, device, meta: { ...meta, ref: undoRef(l, h.until) } });
    await note({ ...state, hour: null });
    return { ok: true, status: 200, sent: true, body: { ok: true, coming: list() } };
  });

  const isQuietNow =() => { try { return quiet(now()) !== false; } catch { return true; } };
  const switchedOn = () => { try { return on() === true; } catch { return false; } };
  const handNow = () => { try { return parts.inHand() === true; } catch { return false; } };

  // One look, every PASS_MS from FIRST_LOOK_MS after the start.
  async function pass() {
    if (passing) return;
    passing = true;
    try {
      const body = await serial(async () => {
        const l = lineNow();
        if (l === null) {
          if (state.line !== null) { await note({ ...state, line: null }); log('coming: no card came within 30 minutes of its time, so the line is over'); }
          return null;
        }
        const left = l.at - now();
        if (l.told || left > BUZZ_MS || left < LAST_MS) return null;
        if (parts === null || !switchedOn() || isQuietNow() || parts.targets().length === 0) return null;
        const h = hourNow();
        if (h !== null && l.at < h.until) return null;
        // Looked at again until the last minute: he may put the device down.
        if (handNow()) return null;
        // Not told, so it still goes if the gap ends in its minute.
        if (state.sent !== null && Math.abs(now() - state.sent.at) < GAP_MS) return null;
        const day = dayOf(now());
        const n = state.sent?.day === day ? state.sent.n : 0;
        const over = n >= DAY_MAX;
        await note({ ...state, line: { ...l, told: true }, sent: over ? state.sent : { day, n: n + 1, at: now() } });
        if (over) { log(`coming: ${DAY_MAX} notifications went today, so none for this one`); return null; }
        return { tag: `jos-bell-${l.id}`, left: Math.floor(left / 1000) };
      });
      if (body !== null) await parts.push(body);
    } finally { passing = false; }
  }

  return { load, post, cardOpened, list, hour, undo, pass,begin: p => { parts = p; } };
}
