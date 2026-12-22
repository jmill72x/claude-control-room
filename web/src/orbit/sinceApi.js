// The counts since he was last here (server/lib/since-routes.mjs). The device cookie goes by
// itself. The time goes in a header, never in the address, and it is all that is sent.
import { FeedError } from './feedApi.js';

export async function getSince(from) {
  const res = await fetch('/api/since', { cache: 'no-store', headers: { 'X-Since': String(Math.floor(from)) } });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new FeedError(res.status, body?.error ?? `HTTP ${res.status}`);
  return body;
}
