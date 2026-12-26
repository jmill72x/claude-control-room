// GET /api/week (lib/week.mjs): the week's card, null while there is none, and what the Mac's voice is
// (the chat status's `speech`), so the Overview needs no read of its own for it. Read-only, for a paired
// device: exactly the Feed's rule (lib/feed-routes.mjs, deviceReadGuard). Never in /api/dashboard, which
// any tailnet browser reads. Nothing of a request is used but that check.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const WEEK_PATH = '/api/week';

export function createWeekRoutes({ week, speech = () => null, devices = null, login = null, log = line => console.error(line) }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'the week is only read here');
      requireReader(req);
      return json(res, 200, { week: await week.make(), speech: speech() ?? null }, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`week: could not be made (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === WEEK_PATH };
}
