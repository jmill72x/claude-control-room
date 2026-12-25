// GET /api/refs/<type>/<id>: what a chat message was about (lib/refs.mjs, build 19), as its
// title now and whether it is still there, for the line over the message and its link.
// Read-only, with exactly the Feed's rule (lib/feed-routes.mjs, deviceReadGuard): a paired
// device's cookie, and the owner's tailnet login when config's `chat.login` is set. It says no
// more than the board, the Feed and Files already show that device, and never a text or a path.
// Not in /api/dashboard. The log never says a title or an id.
// GET /api/refs/item/<id>/plain?shown=<hash>: the item In plain words (lib/plain-words.mjs, board
// 76738d41), under the same rule: the lead's explanation of the copy the page shows, and a request
// that still waits. A server from before it answers 404, and the page then has no button.
// GET /api/refs/short/<number>: the item that an eight-character number in a text is the start of
// (lib/refs.mjs, short), under the same rule. The page asks it for the archived ones alone: those
// on the board it knows (web/src/lib/orbit/id-names.js).
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { REF_ID, REF_PRINT } from './ref-note.mjs';
import { SHORT } from './refs.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const REFS_PATH = '/api/refs';

// `refs` is a function: the service is made with the chat, and with the chat off there is none.
export function createRefsRoutes({ refs = () => null, plain = () => null, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'this is read-only');
      requireReader(req);
      const service = refs();
      if (!service) throw new HttpError(404, 'asking about a thing is off on this server');
      const url = new URL(req.url, 'http://localhost');
      const [, type = '', id = '', ...rest] = url.pathname.slice(REFS_PATH.length).split('/');
      if (type === 'item' && rest.length === 1 && rest[0] === 'plain' && REF_ID.item.test(id) && plain()) {
        const shown = url.searchParams.get('shown');
        return json(res, 200, await plain().view(id, shown !== null && REF_PRINT.test(shown) ? shown : null), NO_STORE);
      }
      if (type === 'short' && rest.length === 0 && SHORT.test(id)) return json(res, 200, await service.short(id), NO_STORE);
      // A thing to try is said from the page's own list (web/src/lib/orbit/try-once.js).
      if (rest.length > 0 || type === 'try' || !Object.hasOwn(REF_ID, type) || !REF_ID[type].test(id)) throw new HttpError(404, 'no such thing');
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
