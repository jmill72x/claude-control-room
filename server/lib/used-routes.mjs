// /api/used (lib/used.mjs; NEXT §201): the page's count of what was opened.
//
//   POST  { counts: { name: n } }   a page's counts since its last send. The guards of the
//         in-hand mark (lib/front-routes.mjs): the owner's tailnet login, a paired device's
//         cookie, the page's own origin and JSON, and no Authorization header, so a Shortcut key
//         counts nothing. The answer is `{ ok: true }`, or 400 for a send that is not one.
//   GET   every day kept, names and numbers, for a paired device. With `?names` the names alone, which
//         is what the page asks before it sends a new one; a server from before that answers with all.
//
// The device that sent a count is checked and then forgotten: nothing of it is kept or logged.
// Not in /api/dashboard, which any tailnet browser reads.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const USED_PATH = '/api/used';
const BODY_MAX = 1024;

export function createUsedRoutes({ used, devices = null, login = null, log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      requireOwner(req);
      if (req.method === 'GET') {
        const { names, days } = used.view();
        return json(res, 200, new URL(req.url, 'http://localhost').searchParams.has('names') ? { names } : { names, days }, NO_STORE);
      }
      if (req.method !== 'POST') throw new HttpError(405, 'GET or POST only');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key opens no screen');
      const body = await readBody(req, BODY_MAX);
      if (Object.keys(body ?? {}).length !== 1 || !await used.add(body.counts)) throw new HttpError(400, 'counts must be a number for each known name');
      return json(res, 200, { ok: true }, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`used: a count could not be taken (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === USED_PATH };
}
