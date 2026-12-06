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
// local alert or its clear, even on the ingest socket; lib/host-guard.mjs: a loopback
// Host) or where one is told from a direct call (lib/board-token.mjs). Until 2026-12
// this list lived in lib/local-caller.mjs, the TCP port's loopback guard for the old
// ingest route, which went with that route (board 4f457fe5).
//
// The second block (board d057ed73, Ultron's 12-05 L2) is what the common tunnels and
// front proxies add that the first did not name: Cloudflare's tunnel (cf-connecting-ip,
// cf-ray, cf-visitor, cf-ipcountry, cdn-loop), the port, server, scheme and ssl members
// of the X-Forwarded family, and the client-address headers of other front ends. No
// program on this machine sends any of them to this server (the watchdog, the mod, the
// lead's tools, curl), so a longer list costs nothing but one log line a name. It is
// still a list: a relay that adds no header at all is not seen by it.

// The one header Tailscale Funnel adds (`?1`) to a request from the open internet; Serve
// alone never sends it. lib/host-guard.mjs refuses it on any Host.
export const FUNNEL_HEADER = 'tailscale-funnel-request';

export const PROXY_HEADERS = Object.freeze([
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'tailscale-user-login',
  'tailscale-user-name',
  'tailscale-user-profile-pic',
  FUNNEL_HEADER,
  'tailscale-headers-info',
  'via',
  'x-forwarded-port',
  'x-forwarded-server',
  'x-forwarded-scheme',
  'x-forwarded-ssl',
  'x-original-forwarded-for',
  'x-original-host',
  'true-client-ip',
  'x-client-ip',
  'cf-connecting-ip',
  'cf-ray',
  'cf-visitor',
  'cf-ipcountry',
  'cdn-loop',
  'fly-client-ip',
  'fastly-client-ip',
  'x-envoy-external-address'
]);
