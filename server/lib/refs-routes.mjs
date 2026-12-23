// GET /api/refs/<type>/<id>: what a chat message was about (lib/refs.mjs, build 19), as its
// title now and whether it is still there, for the line over the message and its link.
// Read-only, with exactly the Feed's rule (lib/feed-routes.mjs, deviceReadGuard): a paired
// device's cookie, and the owner's tailnet login when config's `chat.login` is set. It says no
// more than the board, the Feed and Files already show that device, and never a text or a path.
// Not in /api/dashboard. The log never says a title or an id.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { REF_ID } from './ref-note.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const REFS_PATH = '/api/refs';

// `refs` is a function: the service is made with the chat, and with the chat off there is none.
export function createRefsRoutes({ refs = () => null, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'this is read-only');
      requireReader(req);
      const service = refs();
      if (!service) throw new HttpError(404, 'asking about a thing is off on this server');
      const [, type = '', id = '', ...rest] = new URL(req.url, 'http://localhost').pathname.slice(REFS_PATH.length).split('/');
      if (rest.length > 0 || !Object.hasOwn(REF_ID, type) || !REF_ID[type].test(id)) throw new HttpError(404, 'no such thing');
      return json(res, 200, await service.look(type, id), NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('ask: a read failed', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === REFS_PATH || path.startsWith(`${REFS_PATH}/`);
  return { handler, owns };
}
