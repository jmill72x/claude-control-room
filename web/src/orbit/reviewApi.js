// The waiting drafts' one request (server/lib/review-queue-routes.mjs). The device cookie
// goes by itself (same origin), so nothing here holds a credential. A refusal's status rides
// on the error: 401 means this device isn't paired, 403 not the owner, 404 a server from
// before the route. There is no other call: a draft is answered on the review page.
import { POSTS_TIMEOUT_MS } from '../lib/orbit/review-queue.js';

export class ReviewQueueError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function getReviewQueue() {
  const res = await fetch('/api/review-queue', { cache: 'no-store', signal: AbortSignal.timeout(POSTS_TIMEOUT_MS) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ReviewQueueError(res.status, body?.error ?? `HTTP ${res.status}`);
  return body;
}
