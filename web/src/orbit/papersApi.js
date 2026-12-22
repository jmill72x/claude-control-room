// The Files' two requests (server/lib/papers-routes.mjs). The device cookie goes by itself
// (same origin), so nothing here holds a credential. A refusal's status rides on the error:
// 401 means this device isn't paired, 403 not the owner, 404 a file that is gone (or, for the
// list, a server from before the route).
import { PAPERS_TIMEOUT_MS } from '../lib/orbit/papers.js';

export class PapersError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function get(path) {
  const res = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(PAPERS_TIMEOUT_MS) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new PapersError(res.status, body?.error ?? `HTTP ${res.status}`);
  return body;
}

export const getPapers = () => get('/api/papers');
export const getPaper = id => get(`/api/papers/${encodeURIComponent(id)}`);
