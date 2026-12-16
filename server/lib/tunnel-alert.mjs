// An alert when a request reaches this server through a proxy it does not expect (board
// d057ed73, Ultron's 12-05 L1 and L2 on the loopback-Host rule, board aa99cb32).
// lib/host-guard.mjs refuses two such requests under `hostCheck: "enforce"`: one that
// names a loopback Host and carries a proxy's header (a tunnel aimed at the port, or a
// proxy told to rewrite Host), and one that came through Tailscale Funnel (the open
// internet, under a name this server answers to). Before this each was a log line and
// nothing else, and a tunnel aimed at the port is worth telling the owner the day it
// happens: nothing on this machine should start one.
//
// At most one alert a day for each kind and header (`everyMs`), however many requests, and
// at most TUNNEL_HEADERS_PER_DAY loopback headers a day in all: the log has the lines, and
// the alert only has to make someone look. The day starts at the first
// alert of this process, so a restart may tell it again. Fixed words: the header's name
// is one of lib/proxy-headers.mjs's own (checked again here), and no header value,
// address, Host or path is ever in them. Any client can set any header, so the words say
// what was seen and what it may be, never that a tunnel is proven.
import { PROXY_HEADERS, FUNNEL_HEADER } from './proxy-headers.mjs';
import { createAlertSchedule } from './alert-retry.mjs';

export const TUNNEL_ALERT_EVERY_MS = 24 * 60 * 60 * 1000;
// After a send that failed, the same kind and header are tried again after this long, not
// a day (Ultron's 12-06 low 2 on §79): a tunnel seen while the network was down was told
// by nobody for 24 hours. At most ALERT_RETRIES_PER_DAY times in a row (lib/alert-retry.mjs).
export const TUNNEL_RETRY_MS = 15 * 60 * 1000;
export const TUNNEL_KINDS = Object.freeze(['loopback', 'funnel']);

// At most this many loopback headers are told in a day, over all of them (Ultron's 12-15
// low 4 on §105): any process on this machine can send a request with every proxy header,
// one by one, and the day per header let that make 26 alerts a day. Past the limit a
// header is held and counted into the next loopback alert that goes ("also saw 4 other
// proxy headers on such requests (cf-ray, via, forwarded and x-real-ip) …"); its own day is
// not used, so it is told on its own once the limit frees. Funnel's alert is outside the limit: it says the server is open to the internet,
// and a local process spending the limit must not hold that one back.
export const TUNNEL_HEADERS_PER_DAY = 3;
// A held header is told when the limit frees, whether or not another request comes
// (board 12141eef, Ultron's 12-15 L2 on §106: it waited for a later loopback alert, and
// with no later proxied request it was never told). A timer wakes when the oldest of the
// day's alerts is a day old, and the first header still held goes then, with the others'
// count. Never sooner than this after it is armed, and after a send that failed, not
// before the retry (TUNNEL_RETRY_MS), so an outage is not a burst of tries.
export const TUNNEL_DRAIN_MIN_MS = 1000;
// And never later than this (board 8481d564, Ultron's 12-15 low 5 on §107): Node fires a
// setTimeout of more than 2^31-1 ms after 1 ms, which would turn a far wake-up into a
// poll. A wake-up cut to this finds nothing to tell and is armed again.
export const TUNNEL_DRAIN_MAX_MS = 2 ** 31 - 1;

// The wake-up's timers. `now` is the time they count in: setTimeout runs on a monotonic
// clock, so a step of the wall clock moves no timer, and the armed wake-up's due time is
// kept on this clock, not on the alert's (Ultron's 12-15 low 1 on §109, board 69d185bd:
// kept on the wall clock, a wake-up armed before a forward step looked overdue and was
// kept, though it was still up to a day off). Tests pass their own.
export const TUNNEL_TIMERS = Object.freeze({
  set(fn, ms) { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  clear(t) { clearTimeout(t); },
  now: () => performance.now()
});

// Every header an alert counts is named in its words (Ultron's 12-15 low 3 on §109: a bare
// count let a local process turn a real tunnel's header into "1 other"; its send failed, its
// retry found the limit full, and a junk request counted it). Not only the first three, as
// §110 had it (board e6ab1867, Ultron's 12-15 low 1 on §110): a burst of junk headers held
// before the real one made it "and 2 more". At most the list's other 25 loopback headers,
// each once, so the longest words stay well under Discord's 2,000 characters.
const LOOPBACK_HEADERS = new Set(PROXY_HEADERS.filter(h => h !== FUNNEL_HEADER));

// `others`: the loopback headers held by the limit since the last loopback alert went, as
// their names (the first seen first), or as a bare count. Each name on the fixed list is
// said once; any other name is counted, never said. A name passed more than once, on the
// list or off it, is counted once too (board 435efb8e, Ultron's 12-15 low 2 on §111: the
// names were deduplicated and the count was not, so one header passed 1,000 times read
// "cf-ray and 999 more").
// `late`: this header was itself held by the limit, and is told now that the limit freed.
export function tunnelAlertWords(kind, header, enforce, others = 0, late = false) {
  const did = enforce ? 'refused' : 'let through (hostCheck is "log")';
  const tail = 'The service log has the host: lines; this is said at most once a day.';
  if (kind === 'funnel') {
    return `JarvisOS ${enforce ? 'refused' : 'saw'} a request that came through Tailscale Funnel (the header ${FUNNEL_HEADER})${enforce ? '' : `, ${did}`}. Funnel opens a Serve name to the whole internet, and this server is for the tailnet only: either Funnel is on for a name that reaches its port, or a client set the header itself. ${tail}`;
  }
  const listed = Array.isArray(others);
  const distinct = listed ? [...new Set(others)] : [];
  const n = listed ? distinct.length : Number.isSafeInteger(others) && others > 0 ? others : 0;
  const names = distinct.filter(h => LOOPBACK_HEADERS.has(h));
  const rest = n - names.length;
  const parts = rest > 0 && names.length > 0 ? [...names, `${rest} more`] : names;
  const named = parts.length === 0 ? '' : ` (${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`})`;
  const more = n > 0 ? ` It also saw ${n} other proxy header${n === 1 ? '' : 's'} on such requests${named}, held by its limit of ${TUNNEL_HEADERS_PER_DAY} headers a day.` : '';
  const held = late === true ? ` This was held by its limit of ${TUNNEL_HEADERS_PER_DAY} headers a day and is told now that the limit has freed.` : '';
  return `JarvisOS ${enforce ? 'refused' : 'saw'} a request for its loopback Host that carried a proxy's header (${header})${enforce ? '' : `, ${did}`}. That is what a tunnel aimed at its port looks like, or a proxy that rewrites Host, or a client that set the header itself; no program on this machine sends one.${held}${more} ${tail}`;
}

// `send(words, key)` sends the alert (server.mjs: #pepper, and ntfy its fixed title,
// through sendAlertOrThrow, which throws when neither got it; `key` names the kind and
// header for its log line). Resolves with what happened: sent, held (inside that kind and
// header's day, or waiting for its retry), capped (past the day's limit of loopback
// headers), or not one of the guard's two kinds or the list's names. The day is kept for
// each kind and header (Ultron's 12-06 low 3 on §79): keyed by kind alone, a harmless
// `X-Forwarded-For` (the go-live check, a local tool) used up the loopback day, and a real
// tunnel's `CF-Ray` that day was a log line only. At most 27 keys (the list's 26 loopback
// headers, and Funnel's one: a request with Funnel's header is always told as Funnel's),
// and at most TUNNEL_HEADERS_PER_DAY loopback alerts in any day, plus Funnel's. A send
// that throws is tried again for that key after `retryMs`, at most ALERT_RETRIES_PER_DAY
// times in a row, then a day on (lib/alert-retry.mjs), never on every request; it is said
// in the log once until a send works again, and answered as `failed` (the guard waits for
// none of this).
//
// A header held by the limit is told when the limit frees (TUNNEL_DRAIN_MIN_MS above), and
// an alert whose send failed goes again at its retry whether or not its request comes again
// (board 8481d564, Ultron's 12-15 low 1 on §107: one sent at a request and failed was not
// held, so with no later request it was never tried again; Funnel's too). `timers.set(fn,
// ms)` arms that wake-up, `timers.clear(handle)`, when there, drops one, and `timers.now()`,
// when there, is the time they count in (TUNNEL_TIMERS by default: a real, unref'd
// setTimeout and performance.now(); tests pass their own, and without `now` the alert's
// clock is used). One is armed at a time, only while something waits, and an earlier one
// replaces it (a Funnel alert that failed while held headers wait for the limit's day goes
// at its retry, not at the day).
export function createTunnelAlert({ send, clock = () => Date.now(), everyMs = TUNNEL_ALERT_EVERY_MS, retryMs = TUNNEL_RETRY_MS, perDay = TUNNEL_HEADERS_PER_DAY, log = console.error, timers = TUNNEL_TIMERS }) {
  const schedule = createAlertSchedule({ everyMs, retryMs });
  // When each loopback alert of the last day was taken: sent, or in flight. An alert in
  // flight counts as sent here and in `settle` (Ultron's 12-15 low 4 on §109): if its send
  // then fails, the slot is given back, but an alert `settle` held meanwhile for want of
  // that slot stays held (counted into the next loopback alert, or told late in held
  // words). A send takes seconds and the hold only changes the words, so this is kept.
  let taken = [];
  // What waits to be told, by header: `{ kind, enforce, held, seen }`. `held`: a loopback
  // header held by the limit since the last loopback alert went (counted into the next
  // one, and its words say so when it is told late); not held: an alert whose send failed,
  // loopback or Funnel's, which goes again at its retry in its own words and is not counted
  // as held (unless, loopback, its retry finds the limit full: then it is held, board
  // 96a87bdb). `enforce` is its latest request's (for the words); `seen`, when it first
  // came to wait (the names in a count go first seen first, board 69d185bd low 3). In
  // order: the next to go first. `seen` is a count that only goes up, not a time (board
  // e6ab1867, Ultron's 12-15 low 2 on §110: on the wall clock, a header held after the clock
  // stepped back was named before one held earlier).
  const waiting = new Map();
  let sightings = 0;
  let failedSaid = false;
  let timer = null;           // the armed wake-up ({ handle, due }, due on the timers' clock), or null
  let notBefore = -Infinity;  // after a send that failed, no wake-up before its retry
  const timersNow = now => (typeof timers.now === 'function' ? timers.now() : now);

  const keyOf = (header, w) => `${w.kind}:${header}`;

  // The day's loopback alerts, as of `now`: those of the last day, and none later than now
  // (Ultron's 12-15 low 4 on §108, board 96a87bdb: after the clock stepped back, times that
  // now lay ahead were kept and held the limit full until the clock caught up). Then a
  // loopback alert whose send failed, and whose retry has come with no room, is held
  // (Ultron's 12-15 low 1 on §108): counted into the next loopback alert that goes and told
  // late in held words, like any header the limit holds. Before, it waited for the limit's
  // day and went in its own words, a day late and never counted, and a flood of headers
  // during an outage (each send failed, so none used the limit) queued one alert each.
  function settle(now) {
    taken = taken.filter(t => t <= now && now - t < everyMs);
    if (taken.length < perDay) return;
    for (const [h, w] of waiting) if (w.kind === 'loopback' && !w.held && schedule.wait(keyOf(h, w), now) === null) w.held = true;
  }

  function arm() {
    if (waiting.size === 0) return;
    const now = clock();
    settle(now);
    if (notBefore - now > retryMs) notBefore = now + retryMs; // the clock stepped back (low 4)
    const free = taken.length < perDay ? now : Math.min(...taken) + everyMs;
    // Each waiting alert's earliest go: no sooner than its own key's next try (a retry, or
    // the day once its retries are used up: Ultron's 12-15 low 5 on §108, which woke every
    // 15 minutes then); a held header not before the limit frees as well. A loopback one
    // that failed and is not held is woken for at its retry whether or not the limit has
    // room, so it is held then if not (settle).
    let soonest = Infinity;
    for (const [h, w] of waiting) {
      const at = schedule.nextAt(keyOf(h, w), now) ?? now; // (one gone by is now: ms has a floor)
      soonest = Math.min(soonest, w.held ? Math.max(free, at) : at);
    }
    const ms = Math.min(TUNNEL_DRAIN_MAX_MS, Math.max(TUNNEL_DRAIN_MIN_MS, Math.max(soonest, notBefore) - now));
    // The armed one stays if it fires no later, on the timers' own clock (low 1 on §109).
    const due = timersNow(now) + ms;
    if (timer !== null && timer.due <= due) return;
    if (timer !== null) { try { timers.clear?.(timer.handle); } catch { /* it then finds itself replaced */ } }
    const mine = { handle: null, due };
    timer = mine;
    try {
      mine.handle = timers.set(() => { if (timer !== mine) return; timer = null; drain().catch(() => {}); }, ms);
    } catch { timer = null; }
  }

  // The first waiting alert that may go now goes, as if its request came again: a held
  // header's words say it was held. One whose own key is waiting (its alert failed, and its
  // retry, or after five failed tries the day, has not come: lib/alert-retry.mjs) is passed
  // over, and so is a loopback one while the limit is full (and one whose retry has come
  // then is held: settle); the wake-up comes again at the soonest next time (arm), and no
  // sooner than a retry after a send that failed.
  async function drain() {
    const now = clock();
    settle(now);
    const room = taken.length < perDay;
    const next = [...waiting].find(([h, w]) => (w.kind === 'funnel' || room) && schedule.wait(keyOf(h, w), now) === null);
    if (next !== undefined) await tell(next[1].kind, next[0], next[1].enforce, next[1].held);
    arm();
  }

  async function tell(kind, header, enforce, late) {
    const now = clock();
    const key = `${kind}:${header}`;
    if (schedule.wait(key, now) !== null) return { sent: false, reason: 'held' };
    const loopback = kind === 'loopback';
    const prev = waiting.get(header);
    const seen = prev?.seen ?? ++sightings;
    let counted = [];
    if (loopback) {
      settle(now);
      if (taken.length >= perDay) {
        // Seen again while it waits, it keeps its entry (so an alert in flight that counted
        // it still deletes it: low 2 on §109) and its place. (It is held already: a waiting
        // one whose key may be tried now, as the check above found, was held by settle.)
        if (prev !== undefined) prev.enforce = enforce;
        else waiting.set(header, { kind, enforce, held: true, seen });
        arm();
        return { sent: false, reason: 'capped' };
      }
      taken.push(now);
    }
    waiting.delete(header);
    // The held entries themselves, first seen first (a stable sort keeps the line's order on
    // a tie): their names go in the words (low 3 on §109), and only these very entries are
    // deleted when the send works (low 2).
    if (loopback) counted = [...waiting].filter(([, w]) => w.held).sort(([, a], [, b]) => a.seen - b.seen);
    schedule.claim(key, now);
    try {
      await send(tunnelAlertWords(kind, header, enforce, counted.map(([h]) => h), late), key);
    } catch (err) {
      schedule.failed(key, now);
      // A send that failed does not use up the day's limit.
      // (Guarded: a slot the window already let go, after a send slower than the day, is
      // not there to give back; Ultron's L4 on §106.)
      const i = loopback ? taken.lastIndexOf(now) : -1;
      if (i >= 0) taken.splice(i, 1);
      // It waits again, first, and goes at its retry (Ultron's 12-15 low 1 on §107: one
      // told at its request was dropped here): a held header still held, with its late
      // words; one told at its request in its own words. Nothing waiting is tried before
      // then. Map.set keeps an old key's place, so the map is rebuilt.
      const rest = [...waiting].filter(([h]) => h !== header);
      waiting.clear();
      waiting.set(header, { kind, enforce, held: late === true, seen });
      for (const [h, w] of rest) waiting.set(h, w);
      notBefore = now + retryMs;
      if (!failedSaid) log(`host: a proxied request's alert failed (${err?.code ?? err?.name ?? 'error'}); the host: lines are still logged`);
      failedSaid = true;
      arm();
      return { sent: false, reason: 'failed' };
    }
    // Only the entries this send counted, still there (Ultron's 12-15 low 2 on §108, and low
    // 2 on §109): one counted here may have been told on its own while this send was out
    // (its own request, or the wake-up telling it late), failed, and wait again for its
    // retry, under a new entry, held or not; that one stays. One whose request only came
    // again, held, kept its entry and was counted.
    for (const [h, w] of counted) if (waiting.get(h) === w) waiting.delete(h);
    failedSaid = false;
    return { sent: true };
  }

  return async function onProxied({ kind, header, enforce } = {}) {
    if (!TUNNEL_KINDS.includes(kind)) return { sent: false, reason: 'not a kind' };
    if (kind === 'funnel' ? header !== FUNNEL_HEADER : !PROXY_HEADERS.includes(header) || header === FUNNEL_HEADER) return { sent: false, reason: 'not a proxy header' };
    return tell(kind, header, enforce === true, false);
  };
}
