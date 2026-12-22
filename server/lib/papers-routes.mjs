// GET /api/papers and GET /api/papers/<id>: the agents' plans, reports and notes
// (lib/papers.mjs), for the Feed tab's Files. Read-only, with exactly the Feed's rule
// (lib/feed-routes.mjs, deviceReadGuard): a paired device's cookie, and the owner's tailnet
// login when config's `chat.login` is set. With the chat off there are no devices, so nobody
// can read them. Not in /api/dashboard, which any tailnet browser reads: a report can
// describe a weakness that is still open. The log never says a title, a name or a path.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const PAPERS_PATH = '/api/papers';

export function createPapersRoutes({ papers, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'the files are read-only');
      requireReader(req);
      const { pathname } = new URL(req.url, 'http://localhost');
      if (pathname === PAPERS_PATH) return json(res, 200, await papers.list(), NO_STORE);
      const paper = await papers.get(pathname.slice(PAPERS_PATH.length + 1));
      if (!paper) throw new HttpError(404, 'no such file');
      return json(res, 200, paper, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('papers: a read failed', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === PAPERS_PATH || path.startsWith(`${PAPERS_PATH}/`);
  return { handler, owns };
}
