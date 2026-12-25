// GET /api/outside: how the projects outside JarvisOS are doing, in their own words
// (lib/outside.mjs), for the row of desks. Read-only, with exactly the Feed's rule
// (lib/feed-routes.mjs, deviceReadGuard): a paired device's cookie, and the owner's tailnet login
// when config's `chat.login` is set. With the chat off there are no devices, so nobody can read
// it. Never in /api/dashboard, which any tailnet browser reads.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const OUTSIDE_PATH = '/api/outside';

export function createOutsideRoutes({ outside, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'the projects\' words are read-only');
      requireReader(req);
      return json(res, 200, await outside.read(), NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('outside: a read failed', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === OUTSIDE_PATH;
  return { handler, owns };
}
