// An alert when the TCP port refuses an ingest post (board 01c73164, Ultron's L1 of
// 12-04 on the TCP route's removal, board 4f457fe5). Every ingest post goes to the Unix
// socket now, so one that reaches the TCP port means a hook or script points at the old
// place, and what it carries is lost: a Needs-you wait, an exact command, a
// PermissionDenied block, a local alert. Before this the refusal was only a log line.
// (The way it could happen: restoring an older ~/.claude/settings.json whose hooks still
// post to the port.)
//
// At most one alert a day (`everyMs`), whatever the route or how many posts: the log
// counts them (lib/refusal-counts.mjs), and the alert only has to make someone look. The
// day starts at the first alert of this process, so a restart may tell it again. Fixed
// words: the route is one of the ingest's own (routes.mjs, INGEST_ROUTES, checked by the
// caller and again here), and "through a proxy" (a header Tailscale Serve or another
// proxy adds: lib/proxy-headers.mjs) says it came from the tailnet, not this machine.
// No header value, address or body is ever in the words.

export const INGEST_REFUSAL_EVERY_MS = 24 * 60 * 60 * 1000;

export function ingestRefusalWords(route, proxied) {
  const where = proxied ? 'through a proxy (from the tailnet, not this machine)' : 'from this machine';
  return `The Control Room's TCP port refused a post to ${route} ${where}. The ingest takes posts on its Unix socket only, so a hook or script still posting to the port is lost until it is pointed at the socket. The service log counts the refusals; this is said at most once a day.`;
}

// `routes` is the set a route must be in (INGEST_ROUTES); `send(words)` sends the alert
// (server.mjs: #pepper, and ntfy its fixed title). Resolves with what happened: sent, or
// held (inside the day, or not an ingest route). A send that throws counts as the day's
// alert all the same, so a failing poster is not retried on every post.
export function createIngestRefusalAlert({ send, routes, clock = () => Date.now(), everyMs = INGEST_REFUSAL_EVERY_MS }) {
  let lastAt = null;
  return async function onIngestRefusal({ route, proxied } = {}) {
    if (typeof route !== 'string' || !routes.has(route)) return { sent: false, reason: 'not an ingest route' };
    const now = clock();
    if (lastAt !== null && now - lastAt < everyMs) return { sent: false, reason: 'held' };
    lastAt = now;
    await send(ingestRefusalWords(route, proxied === true));
    return { sent: true };
  };
}
