// The headers a proxy adds to a request it passes on. The server binds 127.0.0.1, but
// Tailscale Serve, also on this machine, passes the tailnet's requests to that same
// port, so the socket's address alone says nothing: every request through Serve
// arrives from 127.0.0.1. What Serve does that a local program doesn't: it sets
// X-Forwarded-For, X-Forwarded-Host and (over HTTPS) X-Forwarded-Proto on every request
// it passes on, and adds Tailscale-User-Login, -Name and -Profile-Pic for a device a
// person owns (after dropping any the client sent). The rest are other proxies' words
// for the same thing. A header that is present counts, even empty.
//
// Used where a request must not have come through a proxy (lib/local-alerts.mjs: a
// local alert or its clear, even on the ingest socket) or where one is told from a
// direct call (lib/board-token.mjs). Until 2026-12 this list lived in
// lib/local-caller.mjs, the TCP port's loopback guard for the old ingest route, which
// went with that route (board 4f457fe5).

export const PROXY_HEADERS = Object.freeze([
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'tailscale-user-login',
  'tailscale-user-name',
  'tailscale-user-profile-pic',
  'tailscale-funnel-request',
  'tailscale-headers-info',
  'via'
]);
