// The night of updates (server/lib/updates-routes.mjs). Same origin, so the device cookie goes by
// itself; Face ID is the browser's own sheet, with the passkey a Stop uses. The request names the
// end the card showed and nothing else; turning it off names the yes and takes no Face ID.
import { ChatError } from './chatApi.js';
import { requestOptions, assertion } from '../lib/orbit/stop.js';

async function post(what, body) {
  const res = await fetch(`/api/updates/${what}`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChatError(res.status, answer?.error ?? `HTTP ${res.status}`);
  return answer;
}

export async function letUpdatesIn(until) {
  const { publicKey } = await post('challenge', { until });
  const cred = await navigator.credentials.get({ publicKey: requestOptions(publicKey) });
  return post('allow', { until, ...assertion(cred) });
}
export const stopUpdates = id => post('stop', { id });
