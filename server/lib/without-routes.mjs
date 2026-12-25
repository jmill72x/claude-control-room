// GET /api/without: what went without him today (lib/without.mjs). Read-only, with exactly the
// Feed's rule (lib/feed-routes.mjs, deviceReadGuard): a paired device's cookie, and the owner's
// tailnet login when config's `chat.login` is set. Not in /api/dashboard, which asks for neither.
// There is no write here: a word is stopped by the route it already has.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { WITHOUT_ON } from './without.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const WITHOUT_PATH = '/api/without';

export function createWithoutRoutes({ without, devices = null, login = null, on = WITHOUT_ON, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      // Off: what a server without it says, so the page asks no more.
      if (on !== true) throw new HttpError(404, 'not found');
      if (req.method !== 'GET') throw new HttpError(405, 'this is read-only');
      requireReader(req);
      return json(res, 200, await without.make(), NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('without: the answer could not be made', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === WITHOUT_PATH;
  return { handler, owns };
}
