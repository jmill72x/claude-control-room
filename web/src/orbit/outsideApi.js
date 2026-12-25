// The projects' own words: their one request (server/lib/outside-routes.mjs). The device cookie goes
// by itself (same origin). A refusal's status rides on the error: 401 means this device isn't
// paired, 403 not the owner, 404 a server from before the route.
import { OUTSIDE_TIMEOUT_MS } from '../lib/orbit/outside.js';

export class OutsideError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function getOutside() {
  const res = await fetch('/api/outside', { cache: 'no-store', signal: AbortSignal.timeout(OUTSIDE_TIMEOUT_MS) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new OutsideError(res.status, body?.error ?? `HTTP ${res.status}`);
  return body;
}
