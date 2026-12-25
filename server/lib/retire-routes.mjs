// GET /api/retire (lib/retire.mjs; NEXT §210): what is left before Discord can be switched off.
// Read-only, for a paired device: exactly the Feed's rule (lib/feed-routes.mjs, deviceReadGuard). Not
// in /api/dashboard, which any tailnet browser reads: a row says what the owner's backup rests on.
// With config's `retire.off` true there is nothing to read, and the answer is 404.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const RETIRE_PATH = '/api/retire';

export function createRetireRoutes({ retire, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'what is left of Discord is read-only');
      requireReader(req);
      if (retire === null) throw new HttpError(404, 'not on this server');
      return json(res, 200, await retire.view(), NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('retire: a read failed', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === RETIRE_PATH };
}
