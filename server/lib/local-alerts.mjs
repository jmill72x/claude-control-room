// Local alerts (board 5f892918, 2026-11-19): a way for a script on this machine to
// reach the owner's paired devices without Discord. The lead's start script and the
// routines alert to Discord first; when Discord is the thing that is down (or the lead,
// who reads the fallback inbox, is), nothing reached a phone. Here a local program
// posts `{ title, body?, severity?, kind? }` to the ingest socket
// (`POST /api/ingest/local-alert`, routes.mjs; its clear is
// `POST /api/ingest/local-alert/clear`), and the server:
//
//   - sends it as a Web Push to every paired device (lib/chat-push.mjs, localAlert):
//     the alert's own title and body, urgent unless `severity` is "info", a tap opening
//     the Overview, kept by the push service for ALERT_TTL_S when a phone is away;
//   - shows it in the page's alert strip and in Needs you, as kind `local`, for
//     KEEP_MS or until acknowledged (lib/acks.mjs takes `local` like a down service);
//     `kind: "jarvis-down"` also gets the "Bring Jarvis Back" button there, and its
//     push ends with the line that brings him back (lib/recover-command.mjs).
//
// What keeps it narrow:
//
//   - The way in is the ingest socket alone (0600 in the owner's 0700 folder,
//     lib/ingest-socket.mjs), the pattern every local caller here uses; the TCP port
//     that Tailscale Serve shares refuses the route unread, from loopback too. The
//     socket's file mode is the shared secret: a process that can open it runs as the
//     owner and could read any token file as well (the 2026-11-12 choice of the socket
//     over a token, lib/ingest-socket.mjs). On top of that the route refuses a request
//     carrying any header a proxy adds (lib/proxy-headers.mjs, PROXY_HEADERS), so a
//     forwarder in front of the socket can't pass a tailnet request through it.
//   - Plain text, bounded: the title is one line of at most TITLE_MAX characters, the
//     body at most BODY_MAX, both with the hidden characters taken out
//     (lib/hidden-chars.mjs; the body keeps its line breaks). Longer text is cut, not
//     refused, because a failing script's alert should still arrive. Text shaped like a
//     credential (lib/secret-shape.mjs) is withheld, and the answer names the pattern,
//     never the match. The page draws it as text; nothing is parsed as Markup.
//   - One alert per condition (Ultron's M1, 2026-11-19): its key is
//     `local:<kind>:<hash of the cleaned title>`, so a script that repeats an alert
//     updates one entry, whose `since` (what an ack is keyed on) stays the first time it
//     was raised. One ack covers every repeat until the ack runs out, or until the
//     alert has been quiet for KEEP_MS and is forgotten. A repeat of an acked alert is
//     shown (as acked) and never pushed.
//   - Limits, in memory, so a restart starts them again: an alert identical to one taken
//     in the last DEDUPE_MS (same key, severity and body) whose push reached a device is
//     answered as a duplicate with that push's outcome; one whose push reached nobody is
//     taken again, so it gets another try. At most PER_HOUR are taken in any hour, of
//     which JARVIS_DOWN_RESERVE only a "jarvis-down" alert may use (Ultron's L5); past
//     that the alert is still shown, with no push, and the answer is 429 with
//     Retry-After. Pushes have caps of their own, below the intake: PUSH_PER_HOUR an
//     hour and PUSH_PER_DAY a day for every kind but "jarvis-down"; an alert past them is
//     shown and not pushed. Inside those, one alert (one key) pushes at most
//     PUSH_PER_KEY_HOUR an hour and PUSH_PER_KEY_DAY a day, across its clears (board
//     95e175f6), so one that flaps can't use up the slots the other alerts share. All of
//     these push caps count only pushes that reached a device or are still going (board
//     663c2264), so an outage its caller keeps retrying doesn't use them up before Jeff
//     gets one.
//   - A "jarvis-down" alert's pushes count apart, against caps only they use (2026-12-25:
//     two unrelated alerts and a first failed start had used the hour, and the next failed
//     start wasn't pushed). The first of an outage goes ahead of the repeats: a repeat goes
//     while fewer than DOWN_REPEAT_HOUR went in the hour and DOWN_REPEAT_DAY in the day, the
//     first while fewer than DOWN_PER_HOUR went in the hour, and once DOWN_PER_DAY went in
//     the day, DOWN_PER_HOUR_LATE. An outage ends, for this count, only when the lead writes in the chat
//     (resolveDown): a caller's clear or "jarvis-back" takes the alert away and makes nothing
//     a first, so nobody gets more pushes by posting and clearing in turn.
//   - One held back is not lost (sendHeld): while a "jarvis-down" alert that wasn't pushed is
//     still raised, the one raised last goes as soon as those caps have room (looked at every
//     HELD_CHECK_MS), and says when it was raised. So does one whose push did not tell him,
//     HELD_RETRY_MS on. Never once it is resolved, cleared or acknowledged, or once another
//     down push of the same outage told him. In memory like the rest: a restart forgets it.
//   - Told means that a counted device took it (lib/chat-push.mjs, countedOf: the owner's
//     phone), as for a project's alert: an iPad at home that took it is no reason to stop
//     trying the phone. Those later tries go to the counted devices alone, so a phone that
//     can't be reached makes no other device ring again. While no counted device takes
//     pushes any device will do, so nothing is tried for ever for want of one, and one that
//     has been on no device yet goes to any. The caps go on counting every push that any
//     device took.
//   - What that leaves somebody who posts false "jarvis-down" alerts (whoever can open the
//     socket; the agents' sandbox can't): DOWN_REPEAT_HOUR an hour and DOWN_REPEAT_DAY a day
//     while the lead writes nothing, whatever the titles, clears and "jarvis-back"s, and one
//     more, to the phone alone, when it missed the earlier ones; with the lead writing between
//     them DOWN_PER_HOUR an hour up to DOWN_PER_DAY in the day, then DOWN_PER_HOUR_LATE an
//     hour. That second bound is the real one: a process that can open
//     the chat's socket too can write as the lead. The re-sends (lib/repush.mjs) keep caps of
//     their own, and the intake (PER_HOUR) stays shared: false down alerts can fill it, and
//     then an alert of another kind is shown and not pushed.
//   - "Jarvis is back" ends the down alerts (board 80bd2708; the 11-26 Overview kept
//     "Jarvis is not answering" and its card 40 minutes after he answered). A
//     "jarvis-down" alert goes from the strip, Needs you and the "Jarvis is down" card
//     (resolveDown) once, after it was last raised, the lead writes a chat message
//     (server.mjs hears the chat store) or a `kind: "jarvis-back"` alert comes (the
//     watches' all-clear). The entry is dropped, so a later repeat is a new instance:
//     shown and pushed again. An info alert (an all-clear such as "Jarvis is answering
//     again") is a notice: it leaves the strip INFO_KEEP_MS after it was last raised.
//   - A caller can say its condition ended (board a29e2dbc, Ultron's 11-19 M1): a
//     clear (`POST /api/ingest/local-alert/clear`, checkLocalAlertClear) names one
//     alert exactly, by its kind and title or by its key, and drops that entry and no
//     other. Without it an acked alert's `since` lived on for KEEP_MS, so a relapse
//     within the day (a login that lapsed again) matched the old ack and never pushed.
//     After a clear the next post is a new instance: shown and pushed again. Never a
//     wildcard, a pattern or a kind alone, so a caller can only end an alert whose exact
//     words it names; a clear pushes nothing and leaves the push caps as they were, so
//     a flapping condition still pushes at most PUSH_PER_KEY_HOUR an hour and
//     PUSH_PER_KEY_DAY a day, and the other alerts keep the rest of the shared caps.
//   - A kill file: `local-alerts-off` in the state folder (`killed()`, checked on every
//     post). While it is there an alert is shown and never pushed.
//   - Its windows (the duplicate window, the intake and push caps, how long an entry is
//     kept, the log's once a minute) run on a monotonic clock (`mono`, Ultron's 11-28 L2),
//     so a wall clock set back doesn't hold the caps shut for the hour it went back, and
//     one set forward doesn't open them early or forget an acked alert's instance. So does
//     resolveDown's "raised before the lead's message": the message's wall time is taken as
//     its age, or a clock set back in an outage would leave the alerts up, and one held would
//     ring, after he is back. What a person or an ack reads (`since`, `at`) stays on the
//     wall clock: those are times, not durations.
//   - Kept in memory only, at most KEEP_MAX. The body is never logged or written to a
//     file: the log line names the alert's id, kind and severity and the push's counts.
//     The notifier's file (data/notified.json) never sees these alerts, and neither do
//     ntfy, #pepper or the events: the caller's own Discord post is the other path.
import { createHash } from 'node:crypto';
import { stripHiddenChars } from './hidden-chars.mjs';
import { secretShapes } from './secret-shape.mjs';
import { PROXY_HEADERS } from './proxy-headers.mjs';
import { RECOVER_LINE } from './recover-command.mjs';
import { clockOf } from './approval-wait.mjs';

// When a late push was raised: past DAY_AFTER_MS with its day, since the hour alone could be
// yesterday's.
const DAY_AFTER_MS = 12 * 3600e3;
const raisedAt = (at, age) => `${age > DAY_AFTER_MS ? `on ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(at).getDay()]} ` : ''}at ${clockOf(at)}`;

export const LOCAL_ALERT_ROUTE = '/api/ingest/local-alert';
// A caller's "this alert's condition has ended" (clear, below).
export const LOCAL_ALERT_CLEAR_ROUTE = '/api/ingest/local-alert/clear';
export const TITLE_MAX = 120;
export const BODY_MAX = 1000;
// The request: two short texts as JSON (a character is at most six bytes escaped).
export const LOCAL_ALERT_BODY_MAX = 16 * 1024;
export const DEDUPE_MS = 10 * 60e3;
export const PER_HOUR = 10;
// Of the hour's intake, how many only a "jarvis-down" alert may take, so a chatty other
// kind can't starve it (Ultron's L5).
export const JARVIS_DOWN_RESERVE = 2;
// Pushes of every kind but "jarvis-down", below the intake (Ultron's M1): at most this many
// an hour and a day.
export const PUSH_PER_HOUR = 2;
export const PUSH_PER_DAY = 9;
// Pushes of "jarvis-down" alerts, counted apart (the top of this file): a repeat goes under
// the first two; the first of an outage under DOWN_PER_HOUR, and once the day has had
// DOWN_PER_DAY, under DOWN_PER_HOUR_LATE.
export const DOWN_REPEAT_HOUR = 2;
export const DOWN_REPEAT_DAY = 8;
export const DOWN_PER_HOUR = 3;
export const DOWN_PER_DAY = 12;
export const DOWN_PER_HOUR_LATE = 1;
// How often one held back is looked at again, and how long after a held one that reached
// nobody the next try waits.
export const HELD_CHECK_MS = 60e3;
export const HELD_RETRY_MS = 10 * 60e3;
// Pushes per alert (one key), inside the caps above (board 95e175f6, Ultron's 11-28 L2):
// since a clear makes a relapse a new instance, one flapping alert (a login that lapses
// and comes back every hour) could push on every relapse and use up the hour's and the
// day's shared pushes, so a later "Jarvis failed to start" that day went unpushed. At
// most this many an hour and a day for one key, counted across its clears and instances.
export const PUSH_PER_KEY_HOUR = 2;
export const PUSH_PER_KEY_DAY = 4;
export const DAY_MS = 24 * 3600e3;
// The kill file's name, beside the sockets (server.mjs checks it on every post).
export const KILL_FILE = 'local-alerts-off';
export const HOUR_MS = 3600e3;
export const KEEP_MS = 24 * 3600e3;
export const KEEP_MAX = 20;
// How long the route waits for the pushes before it answers anyway.
export const PUSH_WAIT_MS = 15e3;
export const SEVERITIES = Object.freeze(['info', 'warning', 'critical']);
export const DEFAULT_SEVERITY = 'warning';
// The request's `kind`: "jarvis-down" (the lead is not running or started degraded)
// adds the run sheet's button on the page; "jarvis-back" (he is answering again) ends
// every "jarvis-down" alert raised before it; anything else is "other".
export const LOCAL_KINDS = Object.freeze(['jarvis-down', 'jarvis-back', 'other']);
// An info alert is shown this long after it was last raised.
export const INFO_KEEP_MS = 3600e3;
export const DEFAULT_KIND = 'other';
const FIELDS = new Set(['title', 'body', 'severity', 'kind']);

// Built from code points, never typed (a typed one has turned into the real
// character in this repo before).
const ELLIPSIS = String.fromCodePoint(0x2026);
const SEPARATORS = new RegExp(`[${String.fromCodePoint(0x2028, 0x2029)}]`, 'gu');
const KEEP_NEWLINE = new Set([0x0a]);

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = error => ({ ok: false, error });

// At most `max` code points: cut, with an ellipsis as the last one.
export function cut(s, max) {
  const chars = [...s];
  if (chars.length <= max) return s;
  return chars.slice(0, max - 1).join('').trimEnd() + ELLIPSIS;
}

// One line: line breaks and tabs become spaces, hidden characters go, runs of spaces
// become one. Not yet cut.
export function cleanTitle(raw) {
  const flat = String(raw).toWellFormed().replace(/[\r\n\t]/g, ' ').replace(SEPARATORS, ' ');
  return stripHiddenChars(flat).text.replace(/\s+/gu, ' ').trim();
}

// Line ends made `\n`, tabs made spaces, hidden characters out (newline kept), trailing
// spaces off each line, at most one blank line in a row, the ends trimmed. Not yet cut.
export function cleanBody(raw) {
  const lines = String(raw).toWellFormed().replace(/\r\n?/g, '\n').replace(SEPARATORS, '\n').replace(/\t/g, ' ');
  const kept = stripHiddenChars(lines, { keep: KEEP_NEWLINE }).text;
  return kept.split('\n').map(l => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// The words that stand in for withheld text.
export const WITHHELD_TITLE = 'Local alert (its title was withheld)';
export const withheldBody = names => `The text was withheld: it looked like ${names.join(', ')}. The script's own log has it.`;

// The checked request: `{ ok, value: { title, body, severity, kind, withheld } }`, or
// `{ ok: false, error }` in fixed words that never repeat the text.
export function checkLocalAlert(body) {
  if (!isObject(body)) return fail('the body must be an object');
  if (Object.keys(body).some(k => !FIELDS.has(k))) return fail('the body takes only title, body, severity and kind');
  if (typeof body.title !== 'string') return fail('title must be text');
  if (body.body !== undefined && body.body !== null && typeof body.body !== 'string') return fail('body must be text, or left out');
  const severity = body.severity === undefined || body.severity === null ? DEFAULT_SEVERITY : body.severity;
  if (!SEVERITIES.includes(severity)) return fail(`severity must be one of ${SEVERITIES.join(', ')}`);
  const kind = body.kind === undefined || body.kind === null ? DEFAULT_KIND : body.kind;
  if (!LOCAL_KINDS.includes(kind)) return fail(`kind must be one of ${LOCAL_KINDS.join(', ')}`);
  const title = cleanTitle(body.title);
  if (title === '') return fail('title must hold some visible text');
  const text = cleanBody(body.body ?? '');
  // Checked before the cut, so a credential the cut would split is still found.
  const titleShapes = secretShapes(title);
  const withheld = [...new Set([...titleShapes, ...secretShapes(text)])];
  return {
    ok: true,
    value: {
      title: titleShapes.length ? WITHHELD_TITLE : cut(title, TITLE_MAX),
      body: withheld.length ? withheldBody(withheld) : cut(text, BODY_MAX),
      // That Jarvis is down is never only a notice: as "info" it would use an outage's first
      // push quietly.
      severity: kind === 'jarvis-down' && severity === 'info' ? 'warning' : severity,
      kind,
      withheld
    }
  };
}

// A clear's body: `{ kind, title }` or `{ key }`, nothing else. Answers `{ ok, value: { key } }`
// or `{ ok: false, error }` in fixed words that never repeat the text.
// - The title is cleaned and cut exactly as a post's is, so the words a caller posted
//   name the same key. `kind` is required with it: left out, a clear would silently
//   miss (or hit an "other" alert with the same words).
// - A title shaped like a credential is refused: its post was stored under the one
//   withheld title, which every such alert of that kind shares, so naming it by those
//   words could end another caller's alert. The withheld title itself is refused for the
//   same reason (Ultron's L4, 11-28). That entry is cleared by its key.
// - A key must be exactly `local:<kind>:<12 hex digits>`, as the post's answer gave it.
// Nothing else is taken: no pattern, no list, no kind alone, so a clear never reaches
// further than the one alert it names.
const CLEAR_FIELDS = new Set(['key', 'title', 'kind']);
const LOCAL_KEY = new RegExp(`^local:(${LOCAL_KINDS.join('|')}):[0-9a-f]{12}$`);
export function checkLocalAlertClear(body) {
  if (!isObject(body)) return fail('the body must be an object');
  if (Object.keys(body).some(k => !CLEAR_FIELDS.has(k))) return fail('a clear takes only kind and title, or key');
  if (body.key !== undefined) {
    if (body.title !== undefined || body.kind !== undefined) return fail('a clear takes a key alone, or kind and title, not both');
    if (typeof body.key !== 'string' || !LOCAL_KEY.test(body.key)) return fail('key must be a local alert\'s key, as its post answered: local:<kind>:<12 hex digits>');
    return { ok: true, value: { key: body.key } };
  }
  if (typeof body.title !== 'string') return fail('title must be text (or give the alert\'s key)');
  if (body.kind === undefined || body.kind === null) return fail('kind is required: a clear names one alert exactly, by its kind and title');
  if (!LOCAL_KINDS.includes(body.kind)) return fail(`kind must be one of ${LOCAL_KINDS.join(', ')}`);
  const title = cleanTitle(body.title);
  if (title === '') return fail('title must hold some visible text');
  const shapes = secretShapes(title);
  if (shapes.length) return fail(`the title looks like ${shapes.join(', ')}, so its alert was stored under the withheld title; clear that one by its key`);
  if (title === WITHHELD_TITLE) return fail('that is the withheld title, which every alert of the kind whose title was withheld shares; clear that one by its key');
  return { ok: true, value: { key: alertKey(body.kind, cut(title, TITLE_MAX)) } };
}

// The first proxy header a request carries, or null.
export const proxyHeaderOf = req => PROXY_HEADERS.find(h => req?.headers?.[h] !== undefined) ?? null;

// One alert's key: its kind and a short hash of its cleaned title, so repeats of one
// condition share it (and an ack), whatever their body or severity says.
export const alertKey = (kind, title) => `local:${kind}:${createHash('sha256').update(title).digest('hex').slice(0, 12)}`;

const NO_DEVICES = Object.freeze({ tried: 0, reached: 0 });

// How many alerts the clears' count line names (clear, below); the rest are a number.
export const CLEAR_COUNT_NAMES = 5;

// The store and the route's work. `push()` returns the push service's `localAlert`
// (lib/chat-push.mjs) or null while the chat or push is off; it is asked on each post,
// because the chat starts after the routes are made. `killed()` says whether the kill
// file is there; `isAcked(alert)` (may be async) whether an active ack covers the alert
// as the page sees it ({ key, kind, since }). A failure of either reads as "no".
// `now()` is the wall clock (the times shown and acked); `mono()` a monotonic one in ms,
// for every window (above). A test that moves one fake clock passes it as both.
// `onPushed({ key, urgent, at })` (board a75fa56b) hears of each alert whose push reached a
// device, for lib/repush.mjs's re-sends: `urgent` for a critical alert or a "jarvis-down"
// one, `at` the wall time it was posted. Never an info alert or a "jarvis-back" one
// (notices), and one that throws never fails a post. `onOver(key)` hears of each "jarvis-down"
// alert that ends because he is back (dropDown).
export function createLocalAlerts({ now = () => Date.now(), mono = () => performance.now(), push = () => null, killed = () => false, isAcked = () => false, log = console.log, pushWaitMs = PUSH_WAIT_MS, setTimer = setTimeout, clearTimer = clearTimeout, onPushed = () => {}, onOver = () => {} } = {}) {
  // Every `m`, `seen` and `takenAt` below is on `mono`; `since` and `at` on `now`.
  const kept = new Map(); // key -> { key, id, kind, title, body, severity, since, at, seen, sig, takenAt, last, held, outage }
  const taken = [];       // { m, kind } for each alert taken in the last hour
  const pushed = [];      // { m, kind, key, reached, told, outage } for each push tried in the last day
  let outage = 0;         // which outage a "jarvis-down" push is of: one more each time the lead is back
  let downAt = -Infinity; // when a "jarvis-down" alert was last raised, on `mono`
  let quietUntil = -Infinity;
  const prune = m => {
    for (const [key, a] of kept) if (m - a.seen >= (a.severity === 'info' ? INFO_KEEP_MS : KEEP_MS)) kept.delete(key);
    while (taken.length && m - taken[0].m >= HOUR_MS) taken.shift();
    while (pushed.length && m - pushed[0].m >= DAY_MS) pushed.shift();
  };
  // A refusal or duplicate is logged at most once a minute, so a loop doesn't fill the log.
  const logQuietly = (m, line) => {
    if (m < quietUntil) return;
    quietUntil = m + 60e3;
    log(line);
  };
  const ask = async (fn, arg) => {
    try { return (await fn(arg)) === true; } catch { return false; }
  };

  // Whether a `kind` alert may be taken under a cap with a reserve only a "jarvis-down"
  // alert may use: the count of all in the window under `cap`, and the other kinds' under
  // `cap - reserve`. `inWindow` is the window's entries already (`taken` holds the last hour).
  const room = (inWindow, cap, reserve, kind) => {
    if (inWindow.length >= cap) return false;
    if (kind === 'jarvis-down') return true;
    return inWindow.filter(e => e.kind !== 'jarvis-down').length < cap - reserve;
  };
  // A push's slot in `pushed` is taken before the push goes, with `reached` null, so a
  // second post of the key while the first is still going meets the caps (Ultron's L3).
  // When the push answers, however late, the slot gets the devices it reached (0 for
  // push off or a throw). Only a slot that reached a device, or is still going, counts
  // against the caps (board 663c2264): a push that reached nobody (a network failure, no
  // device paired, push off, a throw) counts for nothing, so an outage that its caller
  // retries every 15 minutes doesn't spend the key's day before one push gets through.
  // The intake (PER_HOUR) still bounds how often a broken push path is tried.
  const live = e => e.reached === null || e.reached > 0;
  // Whether this one alert (its key) has had its own pushes: PUSH_PER_KEY_HOUR in the
  // last hour or PUSH_PER_KEY_DAY in the last day. `pushed` outlives the entry (a clear,
  // a jarvis-back, the keep limit), so a key that flaps keeps its count.
  const keyCapped = (key, m) => {
    const mine = pushed.filter(e => e.key === key && live(e));
    return mine.length >= PUSH_PER_KEY_DAY || mine.filter(e => m - e.m < HOUR_MS).length >= PUSH_PER_KEY_HOUR;
  };
  // The pushes that count, of "jarvis-down" alerts or of every other kind: [in the hour, in the day].
  const countOf = (down, m) => {
    const day = pushed.filter(e => (e.kind === 'jarvis-down') === down && live(e));
    return [day.filter(e => m - e.m < HOUR_MS).length, day.length];
  };
  const otherRoom = m => { const [hour, day] = countOf(false, m); return hour < PUSH_PER_HOUR && day < PUSH_PER_DAY; };
  // A "jarvis-down" push: the first of this outage, or a repeat (the top of this file). One
  // that reached nobody was no first: the next is.
  // `countedOnly`: for a try at the counted devices alone, a push that told him is the first.
  const downRoom = (m, countedOnly = false) => {
    const [hour, day] = countOf(true, m);
    const first = !pushed.some(e => e.kind === 'jarvis-down' && e.outage === outage && (countedOnly ? e.reached === null || e.told : live(e)));
    return first ? hour < (day < DOWN_PER_DAY ? DOWN_PER_HOUR : DOWN_PER_HOUR_LATE) : hour < DOWN_REPEAT_HOUR && day < DOWN_REPEAT_DAY;
  };
  // Whether the last of this outage's pushes that got anywhere missed every counted device.
  const missedHim = () => pushed.filter(e => e.kind === 'jarvis-down' && e.outage === outage && e.reached > 0).at(-1)?.told === false;
  const devicesOf = r => {
    const tried = Number.isInteger(r?.tried) && r.tried > 0 ? r.tried : 0;
    const reached = Number.isInteger(r?.reached) && r.reached > 0 ? Math.min(r.reached, tried) : 0;
    return { tried, reached };
  };

  // Sends one alert and settles its `slot` (above) whenever the push answers.
  // `told` in its answer: whether the owner was (the top of this file).
  async function pushOut(alert, slot, note = null, countedOnly = false) {
    const send = push();
    if (typeof send !== 'function') {
      slot.reached = 0;
      return { push: 'off', devices: NO_DEVICES, told: false };
    }
    let timer = null;
    const late = new Promise(resolve => {
      timer = setTimer(() => resolve('late'), pushWaitMs);
      timer?.unref?.();
    });
    const sending = Promise.resolve().then(() => (countedOnly ? send(alert, { countedOnly }) : send(alert)));
    sending.then(r => {
      const { tried, reached } = devicesOf(r);
      slot.reached = r?.off ? 0 : reached;
      // With no counted device to try, whatever took it is enough: this push, or for a try at
      // those alone the one before it.
      slot.told = !r?.off && (Number.isInteger(r?.counted) ? r.counted > 0 : countedOnly ? tried === 0 : reached > 0);
      // He has been told that Jarvis is down, so none held in that outage says it again.
      if (slot.told && slot.kind === 'jarvis-down') for (const a of kept.values()) if (a.outage === slot.outage) a.held = false;
      if (slot.reached > 0 && note !== null) { try { onPushed(note); } catch { /* the hook's own trouble */ } }
    }, () => { slot.reached = 0; });
    try {
      const r = await Promise.race([sending, late]);
      if (r === 'late') return { push: 'pending', devices: NO_DEVICES, told: false };
      return { push: r?.off ? 'off' : 'on', devices: devicesOf(r), told: slot.told };
    } catch (err) {
      log(`local-alert: the push failed (${err?.code ?? err?.name ?? 'error'})`);
      return { push: 'failed', devices: NO_DEVICES, told: false };
    } finally {
      clearTimer(timer);
    }
  }
  // One entry's push. Its slot is taken here, with no await since the caller's checks of the
  // caps, and settled by pushOut (see `live`). `late`: its words when it was held back.
  function sendOut(entry, m, t, late = '', countedOnly = false) {
    const { key, kind } = entry;
    const slot = { m, kind, key, reached: null, told: false, ...(kind === 'jarvis-down' ? { outage } : {}) };
    pushed.push(slot);
    // A "jarvis-down" alert's push ends with the line that brings him back (fixed words,
    // never cut: lib/chat-push.mjs, alertPayload's tail; board 98a30b15).
    const note = entry.severity === 'info' || kind === 'jarvis-back' ? null : { key, urgent: entry.severity === 'critical' || kind === 'jarvis-down', at: t };
    return pushOut({ title: entry.title, body: late + entry.body, severity: entry.severity, ...(kind === 'jarvis-down' ? { tail: RECOVER_LINE } : {}) }, slot, note, countedOnly);
  }

  // A "jarvis-down" alert the caps held back: looked at again until it goes, or until nothing
  // held is raised any more. One timer for all of them.
  let heldTimer = null;
  const checkHeld = (ms = HELD_CHECK_MS) => {
    if (heldTimer !== null) return;
    heldTimer = setTimer(() => { heldTimer = null; void sendHeld(); }, ms);
    heldTimer?.unref?.();
  };
  // Not one that a newer post of it replaced, or that is over already. Answers whether it is held.
  const hold = (entry, ms) => {
    entry.held = kept.get(entry.key) === entry;
    if (entry.held) checkHeld(ms);
    return entry.held;
  };
  async function sendHeld() {
    prune(mono());
    const entry = [...kept.values()].reverse().find(a => a.held);
    if (!entry) return;
    let next = HELD_CHECK_MS;
    if (await ask(isAcked, view1(entry))) entry.held = false; // he knows
    else if (!(await ask(killed)) && kept.get(entry.key) === entry && entry.held && downRoom(mono(), !entry.anyone && missedHim())) {
      const countedOnly = !entry.anyone && missedHim();
      entry.held = entry.anyone = false;
      const out = await sendOut(entry, mono(), now(), `Raised ${raisedAt(entry.at, mono() - entry.seen)}, and nobody has said it is over. This push is late.\n`, countedOnly);
      if (!countedOnly) entry.last = out;
      // No counted device is left, and this alert has been on no device at all: any will do, at
      // the next look and within the caps.
      const anyone = countedOnly && out.told && out.devices.tried === 0 && !pushed.some(e => e.key === entry.key && e.outage === entry.outage && e.reached > 0);
      log(`local-alert: jarvis-down alert ${entry.id}, ${countedOnly ? 'not yet on a counted device' : 'not pushed when it came'}, ${out.devices.reached > 0 ? `went to ${out.devices.reached} of ${out.devices.tried} device${out.devices.tried === 1 ? '' : 's'}${out.told ? '' : ', none of them counted; it is tried again'}` : anyone ? 'goes to any device next: none is counted now' : out.told ? 'stops: no device is counted now' : 'reached no device; it is tried again'}`);
      // Also while its push is still going: once that tells him, none is held (pushOut).
      if (!out.told) { entry.held = true; next = HELD_RETRY_MS; } else if (anyone) entry.held = entry.anyone = true;
    }
    if ([...kept.values()].some(a => a.held)) checkHeld(next);
  }

  // The entry for this alert, made or brought up to date: `since` stays the first time
  // it was raised, everything else is this post's. The oldest entry goes past KEEP_MAX.
  function remember(value, key, sig, t, m) {
    const before = kept.get(key);
    const entry = {
      key, id: key.slice(key.lastIndexOf(':') + 1), kind: value.kind, title: value.title, body: value.body, severity: value.severity,
      since: before ? before.since : t, at: t, seen: m, sig, takenAt: before?.takenAt ?? null, last: before?.last ?? null, held: before?.held ?? false, anyone: false, outage
    };
    kept.delete(key);
    kept.set(key, entry);
    // One still to be pushed goes last of all, so a flood of others can't push it out; the one
    // that just came never goes, or nobody would see it.
    while (kept.size > KEEP_MAX) kept.delete(([...kept.values()].find(a => a !== entry && !a.held) ?? kept.values().next().value).key);
    return entry;
  }

  const view1 = a => ({ text: a.title, kind: 'local', key: a.key, since: a.since, at: a.at, severity: a.severity, about: a.kind, body: a.body });

  // Takes a checked alert (checkLocalAlert's value). Answers `{ status, body, headers? }`.
  async function post(value) {
    const t = now();
    const m = mono();
    prune(m);
    const key = alertKey(value.kind, value.title);
    const sig = JSON.stringify([value.severity, value.body]);
    const before = kept.get(key);
    // A duplicate only of one whose push reached a device: one that reached nobody is
    // taken again, so it gets another try.
    // An entry never taken (made only by a refusal below: `takenAt` null) is no duplicate of
    // anything, and says so itself (board c7831a40, Ultron's 11-28 L1): `m - null` is `m`,
    // under DEDUPE_MS for the first ten minutes of a monotonic clock that starts at 0, and
    // only the reached count (no push ever went for it) stood between that and a
    // "duplicate" answer for an alert nobody was told.
    if (before && before.sig === sig && before.takenAt !== null && m - before.takenAt < DEDUPE_MS && (before.last?.devices.reached ?? 0) > 0) {
      before.at = t;
      before.seen = m;
      if (before.kind === 'jarvis-down') downAt = m;
      logQuietly(m, `local-alert: a duplicate of ${before.id} within ${DEDUPE_MS / 60e3} minutes, not pushed again`);
      return { status: 200, body: { ok: true, id: before.id, key, duplicate: true, push: before.last.push, devices: { ...before.last.devices }, ...(before.held ? { held: true } : {}) } };
    }
    const entry = remember(value, key, sig, t, m);
    const down = value.kind === 'jarvis-down';
    if (down) downAt = m;
    if (value.kind === 'jarvis-back') dropDown(m, 'a jarvis-back alert came');
    const withheld = value.withheld?.length ? { withheld: value.withheld } : {};
    if (!room(taken, PER_HOUR, JARVIS_DOWN_RESERVE, value.kind)) {
      if (down) hold(entry);
      const oldest = taken.find(e => down || e.kind !== 'jarvis-down') ?? taken[0];
      const wait = Math.max(1, Math.ceil((oldest.m + HOUR_MS - m) / 1000));
      logQuietly(m, `local-alert: over the hour's limit (${PER_HOUR}, ${JARVIS_DOWN_RESERVE} kept for jarvis-down); alerts are shown, not pushed`);
      return {
        status: 429,
        body: { error: `at most ${PER_HOUR} local alerts an hour (${PER_HOUR - JARVIS_DOWN_RESERVE} for kinds other than jarvis-down); it is shown on the page but not pushed; try again in ${wait} s`, id: entry.id, key, shown: true, ...(entry.held ? { held: true } : {}), ...withheld },
        headers: { 'Retry-After': String(wait) }
      };
    }
    taken.push({ m, kind: value.kind });
    entry.takenAt = m;
    let out;
    let capWords = `not pushed: over the push limit (${PUSH_PER_HOUR} an hour, ${PUSH_PER_DAY} a day)`;
    let held = false;
    if (await ask(isAcked, view1(entry))) out = { push: 'acked', devices: NO_DEVICES };
    else if (await ask(killed)) out = { push: 'killed', devices: NO_DEVICES };
    else if (down) {
      if (downRoom(m)) {
        out = await sendOut(entry, m, t);
        if (!out.told) held = hold(entry, HELD_RETRY_MS);
      } else {
        out = { push: 'capped', devices: NO_DEVICES };
        held = hold(entry);
        capWords = `not pushed: over the limit for jarvis-down pushes${held ? '; it goes when there is room, if it is still raised' : ''}`;
      }
    } else if (keyCapped(key, m)) {
      out = { push: 'capped', devices: NO_DEVICES };
      capWords = `not pushed: over this alert's own push limit (${PUSH_PER_KEY_HOUR} an hour, ${PUSH_PER_KEY_DAY} a day)`;
    } else if (!otherRoom(m)) out = { push: 'capped', devices: NO_DEVICES };
    else out = await sendOut(entry, m, t);
    // The entry may have been replaced by a newer post while the push went out.
    if (kept.get(key) === entry) entry.last = out;
    const counts = {
      on: `pushed to ${out.devices.reached} of ${out.devices.tried} device${out.devices.tried === 1 ? '' : 's'}`,
      pending: `the push was still going after ${pushWaitMs / 1000} s`,
      failed: 'the push failed',
      off: 'push is off',
      acked: 'not pushed: it is acknowledged',
      killed: `not pushed: the kill file (${KILL_FILE}) is there`,
      capped: capWords
    }[out.push];
    log(`local-alert: ${entry.kind} ${entry.severity} alert ${entry.id} taken${value.withheld?.length ? ' (its text was withheld)' : ''}; ${counts}`);
    return { status: 200, body: { ok: true, id: entry.id, key, push: out.push, devices: out.devices, ...(held ? { held: true } : {}), ...withheld } };
  }

  // The alerts as the strip and Needs you take them (lib/alerts.mjs's shape), the one
  // seen last first. `since` is the instance an ack is keyed on (lib/acks.mjs); `at` is
  // when it was last raised. `t` (a wall time, as the routes pass it) is taken as that
  // far from now on the monotonic clock, so a view "as of an hour on" still prunes an
  // hour on.
  function view(t) {
    prune(t === undefined ? mono() : mono() + (t - now()));
    return [...kept.values()].reverse().map(view1);
  }

  // Whether a re-send may still go for the alert `key` (lib/repush.mjs, acknowledgedBy's
  // alertState): 'gone' when it is no longer raised (cleared, resolved, forgotten, or a
  // restart since) or is an info alert now, 'acked' when an active ack covers it, 'off'
  // while the kill file is there, else null. A failure of either check reads as "no", as
  // in post: the re-sends' own cap still ends them.
  async function pushState(key) {
    prune(mono());
    const a = typeof key === 'string' ? kept.get(key) : undefined;
    if (!a || a.severity === 'info') return 'gone';
    if (await ask(isAcked, view1(a))) return 'acked';
    if (await ask(killed)) return 'off';
    return null;
  }

  // Jarvis is back (`why`, fixed words for the log): every "jarvis-down" alert last
  // raised at or before `upTo` (a wall time, taken as that far from now) goes. Answers how
  // many went.
  // The server's own evidence that he is back (server.mjs: his chat message), so the next
  // down alert is the first of a new outage. What a caller posts ends alerts through dropDown
  // alone: were it evidence too, posting it between two alerts would make each a first.
  function resolveDown(upTo, why = 'Jarvis is back') {
    if (!Number.isFinite(upTo)) return 0;
    const m = mono() - (now() - upTo);
    if (m >= downAt) outage++;
    return dropDown(m, why);
  }
  function dropDown(m, why) {
    let gone = 0;
    for (const [key, a] of kept) if (a.kind === 'jarvis-down' && a.seen <= m) { kept.delete(key); gone++; try { onOver(key); } catch { /* the hook's own trouble */ } }
    if (gone > 0) log(`local-alert: ${gone} jarvis-down alert${gone === 1 ? '' : 's'} resolved (${why})`);
    return gone;
  }

  // A caller's "this condition has ended" (checkLocalAlertClear's value, one exact key):
  // that entry goes from the strip, Needs you and its card, and the next post of it is a
  // new instance with a new `since`, which no earlier ack covers, so it pushes again.
  // A key not raised (never, already cleared, forgotten) is a no-op, answered the same
  // way with `cleared: false`, so a caller may clear on every all-clear. The push caps
  // and the intake are left as they were: a clear pushes nothing, and a condition that
  // flaps still pushes at most PUSH_PER_KEY_HOUR an hour (keyCapped counts its pushes
  // across clears). The duplicate window ends with the
  // entry, so the same post right after a clear is taken and pushed, not a duplicate.
  // Answers `{ status, body }`; the log names the id and kind, never the title.
  // Both lines are logged at most once a minute, so a buggy loop can't fill the log: the
  // no-op line drops its repeats, and the "cleared" line counts its repeats and logs the
  // count as one line when its minute ends (a timer, made only when there is a repeat).
  // The count names which alerts were cleared (Ultron's 11-28 L2): the kind, id and
  // count of the first CLEAR_COUNT_NAMES alerts held, in the order they came, and how
  // many clears were of others, so a loop that clears several alerts is still traceable.
  // close() logs a count still held, for the server's exit.
  let clearQuietUntil = -Infinity;
  let clearedUntil = -Infinity;
  let clearedHeld = 0;
  const heldNames = new Map(); // key -> { kind, id, n }, at most CLEAR_COUNT_NAMES
  let heldOthers = 0;
  let clearedTimer = null;
  const flushCleared = () => {
    if (clearedTimer !== null) clearTimer(clearedTimer);
    clearedTimer = null;
    if (clearedHeld > 0) {
      const names = [...heldNames.values()].map(h => `${h.kind} ${h.id} (${h.n})`).join(', ');
      const others = heldOthers > 0 ? `; ${heldOthers} of them for other alerts` : '';
      log(`local-alert: ${clearedHeld} more clear${clearedHeld === 1 ? '' : 's'} in the last minute, not logged one by one: ${names}${others}`);
    }
    clearedHeld = 0;
    heldNames.clear();
    heldOthers = 0;
  };
  const logCleared = (m, a, line) => {
    if (m >= clearedUntil) {
      flushCleared(); // a count the timer has not logged yet comes first
      clearedUntil = m + 60e3;
      log(line);
      return;
    }
    clearedHeld++;
    const named = heldNames.get(a.key);
    if (named) named.n++;
    else if (heldNames.size < CLEAR_COUNT_NAMES) heldNames.set(a.key, { kind: a.kind, id: a.id, n: 1 });
    else heldOthers++;
    if (clearedTimer === null) {
      clearedTimer = setTimer(flushCleared, Math.max(0, clearedUntil - m));
      clearedTimer?.unref?.();
    }
  };
  function clear({ key } = {}) {
    const m = mono();
    prune(m);
    const id = typeof key === 'string' ? key.slice(key.lastIndexOf(':') + 1) : '';
    const a = typeof key === 'string' ? kept.get(key) : undefined;
    if (!a) {
      if (m >= clearQuietUntil) {
        clearQuietUntil = m + 60e3;
        log(`local-alert: a clear for ${id}, which is not raised; nothing to do`);
      }
      return { status: 200, body: { ok: true, id, key, cleared: false } };
    }
    kept.delete(key);
    logCleared(m, a, `local-alert: ${a.kind} alert ${a.id} cleared (its caller says the condition ended)`);
    return { status: 200, body: { ok: true, id, key, cleared: true } };
  }

  // The server is going: a count still held is logged now, not lost with the process
  // (Ultron's 11-28 L2). Synchronous, so it can run in an 'exit' handler (server.mjs).
  const close = () => flushCleared();

  return { post, view, resolveDown, clear, close, pushState };
}
