// GET /api/findings: what the lead was told and found about each failure raised now
// (lib/findings.mjs; board 72f95f18), for its card in Needs you. Read-only, with exactly the
// Feed's rule (lib/feed-routes.mjs, deviceReadGuard): a paired device's cookie, and the
// owner's tailnet login when config's `chat.login` is set. A finding may quote a log, so it is
// never in /api/dashboard, which any tailnet browser reads. With the chat off there are no
// devices, no events and no findings. The send is the chat's own (POST /api/chat/messages with
// `finding`, lib/chat-routes.mjs). The log never says a key or a word of a finding.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { FINDINGS_PATH } from './findings.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };

// `findings` is a function: the service is made with the chat, later than this router.
export function createFindingsRoutes({ findings = () => null, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'findings are read here; Go ahead is sent as a chat message');
      requireReader(req);
      const service = findings();
      if (!service) throw new HttpError(404, 'findings are off on this server');
      return json(res, 200, service.list(), NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('findings: a read failed', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === FINDINGS_PATH;
  return { handler, owns };
}
