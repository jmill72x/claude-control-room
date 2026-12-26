// GET /api/owes (lib/owes.mjs), the page's half: what the lead owes the owner, with its labels. The
// guards of the bells (lib/tell-when-routes.mjs): the owner's tailnet login and a paired device's
// cookie. Read only: nothing on the page writes or closes one, and the ingest socket's route is
// routes.mjs's. Never in /api/dashboard.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const OWES_PATH = '/api/owes';

export function createOwesRoutes({ owes, devices = null, login = null, log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });
  async function handler(req, res) {
    try {
      requireOwner(req);
      if (req.method !== 'GET') throw new HttpError(405, 'the list is only read here');
      return json(res, 200, { owes: owes.list() }, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`owes: a read failed (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'The list could not be read.' : String(err.message) }, NO_STORE);
    }
  }
  return { handler, owns: path => path === OWES_PATH };
}
