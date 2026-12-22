// The Feed tab's one request (server/lib/feed-routes.mjs). The device cookie goes by
// itself (same origin), so nothing here holds a credential. A refusal's status rides
// on the error: 401 means this device isn't paired, 403 not the owner.
export class FeedError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function get(path) {
  const res = await fetch(path, { cache: 'no-store' });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new FeedError(res.status, body?.error ?? `HTTP ${res.status}`);
  return body;
}
export const getFeed = () => get('/api/feed');
// The words This morning's Listen button reads (server/lib/morning-routes.mjs), same rule.
export const getMorningWords = () => get('/api/morning-words');
