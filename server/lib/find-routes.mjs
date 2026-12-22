// GET /api/find: the one search over the board, the files and the chat (lib/find.mjs; board
// 565d5fb5). Its answers quote the chat and the agents' reports, so it has exactly their read
// rule (lib/feed-routes.mjs, deviceReadGuard): a paired device's cookie, and the owner's
// tailnet login when config's `chat.login` is set. Not in /api/dashboard. Read-only.
//
// The words come in the X-Find header, percent-encoded, never in the address: an address ends
// up in histories and in proxies' logs, so one with a query is refused unread. They are not in
// any refusal or log line either.
//
// One search at a time for a device: a newer one drops the older, and so does a page that
// hangs up, which is what the page does on the next letter. The older one's work ends at its
// next stop (lib/find.mjs, SLICE_MS), so typing fast leaves nothing piling up.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { parseFind } from './find.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const FIND_PATH = '/api/find';
export const FIND_HEADER = 'x-find';
// 100 characters of four bytes each, percent-encoded.
const HEADER_MAX = 1200;

function wordsOf(req) {
  const raw = req.headers?.[FIND_HEADER];
  if (typeof raw !== 'string' || raw.length > HEADER_MAX) return null;
  try { return decodeURIComponent(raw); } catch { return null; }
}

export function createFindRoutes({ find, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });
  const live = new Map(); // a device's id -> its search under way

  async function handler(req, res) {
    let mine = null, key = null;
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'find is read-only');
      key = requireReader(req).id;
      if (req.url.includes('?')) throw new HttpError(400, 'the words go in the X-Find header, not in the address');
      const parsed = parseFind(wordsOf(req));
      if (!parsed.ok) throw new HttpError(400, parsed.error);
      mine = new AbortController();
      live.get(key)?.abort();
      live.set(key, mine);
      res.once('close', () => mine.abort());
      const answer = await find.search(parsed.terms, { signal: mine.signal });
      if (res.destroyed) return undefined;
      if (answer === null) throw new HttpError(409, 'a newer search took its place');
      return json(res, 200, answer, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('find: a search failed', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    } finally {
      if (mine !== null && live.get(key) === mine) live.delete(key);
    }
  }

  const owns = path => path === FIND_PATH;
  return { handler, owns };
}
