// GET /api/since: the counts of what happened since the owner was last here (lib/since.mjs;
// board f2de89a1). Read-only, with exactly the Feed's rule (lib/feed-routes.mjs,
// deviceReadGuard): a paired device's cookie, and the owner's tailnet login when config's
// `chat.login` is set. Not in /api/dashboard: when he was last here is nobody else's.
//
// The time to count from comes in the X-Since header, in ms, never in the address: an address
// ends up in histories and in proxies' logs, so one with a query is refused. It is used for the
// one answer, and neither kept nor logged.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const SINCE_PATH = '/api/since';
export const SINCE_HEADER = 'x-since';

export function createSinceRoutes({ since, devices = null, login = null, now = Date.now, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'these counts are read-only');
      requireReader(req);
      if (req.url.includes('?')) throw new HttpError(400, 'the time goes in the X-Since header, not in the address');
      const raw = req.headers?.[SINCE_HEADER];
      const from = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : null;
      if (from === null || from >= now()) throw new HttpError(400, 'X-Since must be a time in the past, in ms');
      return json(res, 200, await since.make(from), NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('since: the counts could not be made', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === SINCE_PATH;
  return { handler, owns };
}
