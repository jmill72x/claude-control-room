// The Host allowlist (the 2026-11-10 security review): every request, before any
// route, must name this server by a host it answers to. Without it, DNS rebinding
// passes the origin check on every write: a page on an attacker's domain whose name
// is re-pointed at 127.0.0.1 sends `Origin: http://attacker.example` with
// `Host: attacker.example:8322`, and the two match. The server binds loopback, so a
// real request names `127.0.0.1:<port>` or `localhost:<port>` (curl, the watchdog, a
// script), or the Tailscale Serve name, which the proxy passes through unchanged.
// That name lives in config.json (`allowedHosts`), never in the repo.
//
// `allowedHosts` is a list of host names, each with or without a port. A name
// given without one also matches the ports a browser leaves out (80 and 443).
// `hostCheck` says what happens to a Host that isn't listed: `"log"` (the default)
// logs it and lets the request through, so the list can be proven against a day of
// real traffic first (what Host the Serve proxy passes is read from the log, not
// assumed); `"enforce"` refuses it with 421. Any other value is a config problem
// and enforces: a typo in the setting must never leave the check off.
import { PROXY_HEADERS, FUNNEL_HEADER } from './proxy-headers.mjs';

const HOST_NAME = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?)*$/i;
const HOST_PORT = /^(.*?)(?::(\d{1,5}))?$/;
const MAX_LOGGED = 20;
export const HOST_CHECK_MODES = ['log', 'enforce'];

// What the config says, checked: the names that pass, the mode, and the problems
// to log once. An unknown mode enforces, never the looser default.
export function readAllowedHosts(config) {
  const problems = [];
  const names = [];
  let mode = 'log';
  const rawMode = config?.hostCheck;
  if (rawMode !== undefined) {
    if (HOST_CHECK_MODES.includes(rawMode)) mode = rawMode;
    else {
      mode = 'enforce';
      problems.push(`hostCheck must be one of ${HOST_CHECK_MODES.join(', ')}; an unknown value enforces`);
    }
  }
  const raw = config?.allowedHosts;
  if (raw === undefined) return { names, mode, problems };
  if (!Array.isArray(raw)) {
    problems.push('allowedHosts is not a list');
    return { names, mode, problems };
  }
  raw.forEach((v, i) => {
    const m = typeof v === 'string' ? HOST_PORT.exec(v.trim().toLowerCase()) : null;
    const name = m?.[1] ?? '';
    const port = m?.[2];
    if (!m || !HOST_NAME.test(name) || name.length > 253 || (port !== undefined && Number(port) > 65535)) {
      problems.push(`allowedHosts[${i}] is not a host name (with an optional port)`);
      return;
    }
    names.push(port === undefined ? name : `${name}:${port}`);
  });
  return { names, mode, problems };
}

// The loopback spellings of this server's own port: what a program on this machine
// names it by.
export const loopbackHostSet = port => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

// The exact Host values this server answers to: loopback on its own port, plus
// each configured name as given, and the browser's bare form of a name given
// without a port (its port 80 and 443 spellings too).
export function allowedHostSet(port, names = []) {
  const out = loopbackHostSet(port);
  for (const n of names) {
    out.add(n);
    if (!/:\d+$/.test(n)) {
      out.add(`${n}:80`);
      out.add(`${n}:443`);
    }
  }
  return out;
}

// Whether a request's Host header is one of ours. Case doesn't matter in a host
// name; nothing else is normalised, so an odd spelling is simply not ours.
export const hostAllowed = (header, allowed) =>
  typeof header === 'string' && header !== '' && allowed.has(header.trim().toLowerCase());

// A Host value fit for the service log: printable ASCII, cut short. It is the
// client's own text, so it is quoted, never trusted.
const forLog = header => JSON.stringify(String(header ?? '').replace(/[^\x20-\x7e]/g, '?').slice(0, 80));

// The handler wrapped: a request with a Host that isn't ours is logged, and in
// enforce mode gets 421 and goes no further. Each unlisted Host is logged once,
// the first 20 distinct ones, so a missing config entry (the Serve name) is found
// in the log, and a flood isn't. (The cap is the unlisted Hosts' alone: see below.)
//
// A loopback Host that came through a proxy (board aa99cb32, Vision and Ultron 11-29).
// The allowlist can't stop a tunnel: a raw TCP relay lets its visitor write `Host:
// 127.0.0.1:<port>` himself, and a tunnel told to rewrite Host (ngrok's host-header
// option) writes it for him, so the request names this server by a Host it answers to.
// What such a request still shows is the proxy: X-Forwarded-For and the rest
// (lib/proxy-headers.mjs), which a program on this machine has no reason to send, and
// which the one proxy this server expects, Tailscale Serve, sends beside the client's own
// Host, the Serve name, never a loopback one. So with `loopback` given (loopbackHostSet;
// server.mjs passes it), a request for a loopback Host that carries any of those headers
// is treated as an unlisted Host is: logged once for each header name, and in enforce
// mode refused with 421 before any route. Defence in depth, no more: a relay that adds
// no header (plain TCP) still passes, and the agent fence and the sandbox are what keep a
// tunnel from being started here at all.
//
// A request through Tailscale Funnel (board d057ed73, Ultron's 12-05 L2). Funnel opens a
// Serve name to the whole internet, and its request arrives under that name, a Host this
// server answers to, with Serve's own headers: nothing above tells it from the tailnet's.
// What it does carry is `Tailscale-Funnel-Request`, which Serve alone never sends. This
// server is for the tailnet, so a request with that header is treated as an unlisted
// Host whatever its Host is: logged once, and in enforce mode refused with 421.
//
// The proxy lines have a count of their own (Ultron's L1): they are keyed by a header's
// name, one of a fixed list, so they need no cap, and 20 made-up Hosts no longer use up
// the lines a tunnel's first request would have had. `onProxied({ kind, header, enforce
// })` hears every such request, `kind` 'loopback' or 'funnel' and `header` the list's own
// name for it (server.mjs makes one alert a day of it: lib/tunnel-alert.mjs). It is not
// waited for, and what it throws never fails a request.
export const TUNNEL_ERROR = 'this server does not answer a proxy on its loopback Host';
export const FUNNEL_ERROR = 'this server does not answer a request through Tailscale Funnel';
export function withHostGuard(handler, allowed, { mode = 'log', log = console.error, loopback = null, onProxied = null } = {}) {
  const seen = new Set();
  const seenProxy = new Set();
  const enforce = mode === 'enforce';
  const proxyLine = (key, line) => {
    if (seenProxy.has(key)) return;
    seenProxy.add(key);
    log(line);
  };
  const tell = (kind, header) => {
    if (typeof onProxied !== 'function') return;
    try { Promise.resolve(onProxied({ kind, header, enforce })).catch(() => {}); } catch { /* a listener never fails a request */ }
  };
  const refuse = (res, error) => {
    res.writeHead(421, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', Connection: 'close' });
    res.end(JSON.stringify({ error }));
    return undefined;
  };
  return function guarded(req, res) {
    const host = req.headers?.host;
    // In log mode a Funnel request goes on to the checks below; it is told once, here.
    const funnel = req.headers?.[FUNNEL_HEADER] !== undefined;
    if (funnel) {
      proxyLine('funnel', enforce
        ? `host: refused a request that came through Tailscale Funnel (${FUNNEL_HEADER}): this server answers the tailnet, never the open internet. Funnel is on for a name that reaches this port, or a client set the header`
        : `host: a request came through Tailscale Funnel (${FUNNEL_HEADER}): Funnel is on for a name that reaches this port, or a client set the header (let through: hostCheck is "log")`);
      tell('funnel', FUNNEL_HEADER);
      if (enforce) return refuse(res, FUNNEL_ERROR);
    }
    if (hostAllowed(host, allowed)) {
      // The header's name is one of a fixed list, so the line holds nothing of the client's.
      // The first present in the list's order, which puts the most specific first (board
      // 12141eef, Ultron's 12-15 L1 on §106): a Cloudflare tunnel's request is cf-connecting-ip,
      // not the x-forwarded-for it also carries, so a local request with that one header
      // does not use up the tunnel's day.
      const proxied = loopback?.has(host.trim().toLowerCase()) === true ? PROXY_HEADERS.find(name => req.headers[name] !== undefined) : undefined;
      if (proxied === undefined || funnel) return handler(req, res);
      proxyLine(`proxy ${proxied}`, enforce
        ? `host: refused a request for a loopback Host that carried a proxy's header (${proxied}): a tunnel or a proxy that rewrites Host, or a client that set it. A proxy is answered only by a name in allowedHosts`
        : `host: a request for a loopback Host carried a proxy's header (${proxied}): a tunnel or a proxy that rewrites Host, or a client that set it (let through: hostCheck is "log")`);
      tell('loopback', proxied);
      return enforce ? refuse(res, TUNNEL_ERROR) : handler(req, res);
    }
    const key = String(host ?? '').slice(0, 80);
    if (!seen.has(key) && seen.size < MAX_LOGGED) {
      seen.add(key);
      const what = host === undefined ? 'no Host' : forLog(host);
      log(enforce
        ? `host: refused a request for ${what}; allowedHosts in config.json names what this server answers to`
        : `host: a request for ${what} is not in allowedHosts (let through: hostCheck is "log")`);
    }
    if (!enforce) return handler(req, res);
    return refuse(res, 'this server does not answer to that Host');
  };
}
