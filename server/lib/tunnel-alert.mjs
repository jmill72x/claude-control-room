// An alert when a request reaches this server through a proxy it does not expect (board
// d057ed73, Ultron's 12-05 L1 and L2 on the loopback-Host rule, board aa99cb32).
// lib/host-guard.mjs refuses two such requests under `hostCheck: "enforce"`: one that
// names a loopback Host and carries a proxy's header (a tunnel aimed at the port, or a
// proxy told to rewrite Host), and one that came through Tailscale Funnel (the open
// internet, under a name this server answers to). Before this each was a log line and
// nothing else, and a tunnel aimed at the port is worth telling the owner the day it
// happens: nothing on this machine should start one.
//
// At most one alert a day for each kind and header (`everyMs`), however many requests: the log has
// the lines, and the alert only has to make someone look. The day starts at the first
// alert of this process, so a restart may tell it again. Fixed words: the header's name
// is one of lib/proxy-headers.mjs's own (checked again here), and no header value,
// address, Host or path is ever in them. Any client can set any header, so the words say
// what was seen and what it may be, never that a tunnel is proven.
import { PROXY_HEADERS, FUNNEL_HEADER } from './proxy-headers.mjs';

export const TUNNEL_ALERT_EVERY_MS = 24 * 60 * 60 * 1000;
// After a send that failed, the same kind and header are tried again after this long, not
// a day (Ultron's 12-06 low 2 on §79): a tunnel seen while the network was down was told
// by nobody for 24 hours.
export const TUNNEL_RETRY_MS = 15 * 60 * 1000;
export const TUNNEL_KINDS = Object.freeze(['loopback', 'funnel']);

export function tunnelAlertWords(kind, header, enforce) {
  const did = enforce ? 'refused' : 'let through (hostCheck is "log")';
  const tail = 'The service log has the host: lines; this is said at most once a day.';
  if (kind === 'funnel') {
    return `JarvisOS ${enforce ? 'refused' : 'saw'} a request that came through Tailscale Funnel (the header ${FUNNEL_HEADER})${enforce ? '' : `, ${did}`}. Funnel opens a Serve name to the whole internet, and this server is for the tailnet only: either Funnel is on for a name that reaches its port, or a client set the header itself. ${tail}`;
  }
  return `JarvisOS ${enforce ? 'refused' : 'saw'} a request for its loopback Host that carried a proxy's header (${header})${enforce ? '' : `, ${did}`}. That is what a tunnel aimed at its port looks like, or a proxy that rewrites Host, or a client that set the header itself; no program on this machine sends one. ${tail}`;
}

// `send(words)` sends the alert (server.mjs: #pepper, and ntfy its fixed title, through
// sendAlertOrThrow, which throws when neither got it). Resolves with what happened: sent,
// or held (inside that kind and header's day, or not one of the guard's two kinds or the
// list's names). The day is kept for each kind and header (Ultron's 12-06 low 3 on §79):
// keyed by kind alone, a harmless `X-Forwarded-For` (the go-live check, a local tool)
// used up the loopback day, and a real tunnel's `CF-Ray` that day was a log line only. At
// most 28 keys (27 headers, and Funnel's one). A send that throws is tried again for that
// key after `retryMs`, not on every request; it is said in the log, once until a send
// works again, and answered as `failed` (the guard waits for none of this).
export function createTunnelAlert({ send, clock = () => Date.now(), everyMs = TUNNEL_ALERT_EVERY_MS, retryMs = TUNNEL_RETRY_MS, log = console.error }) {
  const nextAt = new Map();
  let failedSaid = false;
  return async function onProxied({ kind, header, enforce } = {}) {
    if (!TUNNEL_KINDS.includes(kind)) return { sent: false, reason: 'not a kind' };
    if (kind === 'funnel' ? header !== FUNNEL_HEADER : !PROXY_HEADERS.includes(header)) return { sent: false, reason: 'not a proxy header' };
    const now = clock();
    const key = `${kind}:${header}`;
    const next = nextAt.get(key);
    if (next !== undefined && now < next) return { sent: false, reason: 'held' };
    nextAt.set(key, now + everyMs);
    try {
      await send(tunnelAlertWords(kind, header, enforce === true));
    } catch (err) {
      nextAt.set(key, now + retryMs);
      if (!failedSaid) log(`host: a proxied request's alert failed (${err?.code ?? err?.name ?? 'error'}); the host: lines are still logged`);
      failedSaid = true;
      return { sent: false, reason: 'failed' };
    }
    failedSaid = false;
    return { sent: true };
  };
}
