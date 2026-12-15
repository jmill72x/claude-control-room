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
// proxy headers …"); its own day is not used, so it is told on its own once the limit
// frees. Funnel's alert is outside the limit: it says the server is open to the internet,
// and a local process spending the limit must not hold that one back.
export const TUNNEL_HEADERS_PER_DAY = 3;

// `others`: loopback headers held by the limit since the last loopback alert went.
export function tunnelAlertWords(kind, header, enforce, others = 0) {
  const did = enforce ? 'refused' : 'let through (hostCheck is "log")';
  const tail = 'The service log has the host: lines; this is said at most once a day.';
  if (kind === 'funnel') {
    return `JarvisOS ${enforce ? 'refused' : 'saw'} a request that came through Tailscale Funnel (the header ${FUNNEL_HEADER})${enforce ? '' : `, ${did}`}. Funnel opens a Serve name to the whole internet, and this server is for the tailnet only: either Funnel is on for a name that reaches its port, or a client set the header itself. ${tail}`;
  }
  const n = Number.isSafeInteger(others) && others > 0 ? others : 0;
  const more = n > 0 ? ` It also saw ${n} other proxy header${n === 1 ? '' : 's'} on such requests, held by its limit of ${TUNNEL_HEADERS_PER_DAY} headers a day.` : '';
  return `JarvisOS ${enforce ? 'refused' : 'saw'} a request for its loopback Host that carried a proxy's header (${header})${enforce ? '' : `, ${did}`}. That is what a tunnel aimed at its port looks like, or a proxy that rewrites Host, or a client that set the header itself; no program on this machine sends one.${more} ${tail}`;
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
export function createTunnelAlert({ send, clock = () => Date.now(), everyMs = TUNNEL_ALERT_EVERY_MS, retryMs = TUNNEL_RETRY_MS, perDay = TUNNEL_HEADERS_PER_DAY, log = console.error }) {
  const schedule = createAlertSchedule({ everyMs, retryMs });
  let taken = [];             // when each loopback alert of the last day was taken (sent, or in flight)
  const waiting = new Set();  // loopback headers held by the limit since the last loopback alert went
  let failedSaid = false;
  return async function onProxied({ kind, header, enforce } = {}) {
    if (!TUNNEL_KINDS.includes(kind)) return { sent: false, reason: 'not a kind' };
    if (kind === 'funnel' ? header !== FUNNEL_HEADER : !PROXY_HEADERS.includes(header) || header === FUNNEL_HEADER) return { sent: false, reason: 'not a proxy header' };
    const now = clock();
    const key = `${kind}:${header}`;
    if (schedule.wait(key, now) !== null) return { sent: false, reason: 'held' };
    const loopback = kind === 'loopback';
    let counted = [];
    if (loopback) {
      taken = taken.filter(t => now - t < everyMs);
      if (taken.length >= perDay) { waiting.add(header); return { sent: false, reason: 'capped' }; }
      taken.push(now);
      waiting.delete(header);
      counted = [...waiting];
    }
    schedule.claim(key, now);
    try {
      await send(tunnelAlertWords(kind, header, enforce === true, counted.length), key);
    } catch (err) {
      schedule.failed(key, now);
      // A send that failed does not use up the day's limit.
      // (Guarded: a slot the window already let go, after a send slower than the day, is
      // not there to give back; Ultron's L4 on §106.)
      const i = loopback ? taken.lastIndexOf(now) : -1;
      if (i >= 0) taken.splice(i, 1);
      if (!failedSaid) log(`host: a proxied request's alert failed (${err?.code ?? err?.name ?? 'error'}); the host: lines are still logged`);
      failedSaid = true;
      return { sent: false, reason: 'failed' };
    }
    for (const h of counted) waiting.delete(h);
    failedSaid = false;
    return { sent: true };
  };
}
