// GET /api/waited: which post drafts and questions have waited a day (lib/waited.mjs), by id, for
// the mark on their cards in Needs you. Read-only, with exactly the Feed's rule (lib/feed-routes.mjs,
// deviceReadGuard): a paired device's cookie, and the owner's tailnet login when config's
// `chat.login` is set. Not in /api/dashboard, which any tailnet browser reads: a draft's id is
// its date. Ids and a flag only, never a word of a draft or a question.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const WAITED_PATH = '/api/waited';

export function createWaitedRoutes({ waited, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'what has waited is read-only');
      requireReader(req);
      return json(res, 200, waited.view(), NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('waited: a read failed', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === WAITED_PATH;
  return { handler, owns };
}
