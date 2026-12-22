// GET /api/feed: the Feed tab's one route (lib/feed.mjs reads the files). The feed
// holds what the agents posted, the morning brief included, so it gets exactly the
// chat's read rule (requireDevice in lib/chat-routes.mjs), not the dashboard's: a
// paired device's cookie, with the owner's tailnet login when config's `chat.login` is
// set. No shortcut for a program on this machine (Ultron 11-11, L6). With the chat off
// there are no devices, so nobody can read it.
import { json, HttpError } from '../routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };

// The read rule, shared with GET /api/proactive (lib/proactive-routes.mjs): throws a
// 403 for a request that is not the owner's tailnet login (when one is set) and a 401
// for one without a paired device's cookie. Returns the device (Find drops a device's older
// search for its newer one, lib/find-routes.mjs).
export function deviceReadGuard({ devices = null, login = null } = {}) {
  const owner = typeof login === 'string' && login.trim() ? login.trim().toLowerCase() : null;
  return function requireReader(req) {
    if (owner !== null) {
      const seen = req.headers?.['tailscale-user-login'];
      if (typeof seen !== 'string' || seen.trim().toLowerCase() !== owner) throw new HttpError(403, 'the request did not come as the owner through the tailnet');
    }
    const device = devices?.authenticate(req.headers?.cookie);
    if (!device) throw new HttpError(401, 'this device is not paired');
    return device;
  };
}

export function createFeedRoutes({ feed, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'the feed is read-only');
      requireReader(req);
      return json(res, 200, await feed.read(), NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('feed: a read failed', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === '/api/feed';
  return { handler, owns };
}
