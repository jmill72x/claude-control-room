// GET /api/review-queue: the post drafts that wait on the owner (lib/review-queue.mjs), for
// the page's Needs you. Read-only, with exactly the Feed's rule (lib/feed-routes.mjs,
// deviceReadGuard): a paired device's cookie, and the owner's tailnet login when config's
// `chat.login` is set. With the chat off there are no devices, so nobody can read it. Not in
// /api/dashboard, which any tailnet browser reads: the drafts are the owner's unpublished
// words. Nothing here approves, edits or rejects one: that is the review page's alone.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const REVIEW_QUEUE_PATH = '/api/review-queue';

export function createReviewQueueRoutes({ queue, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'the review queue is read-only');
      requireReader(req);
      return json(res, 200, await queue.read(), NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('review queue: a read failed', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === REVIEW_QUEUE_PATH;
  return { handler, owns };
}
