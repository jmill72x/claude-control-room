// GET /api/filled (lib/filled.mjs; NEXT §208): how full the last days' sessions were as they ended,
// and the minutes the agents stood idle, by reason. Read-only, for a paired device: exactly the
// Feed's rule (lib/feed-routes.mjs, deviceReadGuard). Not in /api/dashboard, which any tailnet
// browser reads. Numbers under fixed words only.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const FILLED_PATH = '/api/filled';

export function createFilledRoutes({ filled, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'this count is read-only');
      requireReader(req);
      return json(res, 200, filled.view(), NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('filled: a read failed', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === FILLED_PATH };
}
