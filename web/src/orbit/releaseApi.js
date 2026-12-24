// The requests of "Release from the phone" (server/lib/release-routes.mjs). Same origin, so the
// device cookie goes by itself; Face ID is the browser's own sheet, with the passkey a Stop uses.
// A request names one card by its `bound` and nothing else.
import { ChatError } from './chatApi.js';
import { requestOptions, assertion } from '../lib/orbit/stop.js';

const BASE = '/api/release';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
async function answer(res) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChatError(res.status, body?.error ?? `HTTP ${res.status}`);
  return body;
}
const post = (what, body) => fetch(`${BASE}/${what}`, { method: 'POST', cache: 'no-store', headers: JSON_HEADERS, body: JSON.stringify(body) }).then(answer);

export const releaseStatus = () => fetch(BASE, { cache: 'no-store' }).then(answer);
// The card looked at once more, and the Face ID challenge for exactly it.
export const askRelease = bound => post('challenge', { bound });
// Face ID, right at the tap (nothing may be waited for before it), then the start.
export const faceFor = publicKey => navigator.credentials.get({ publicKey: requestOptions(publicKey) });
export const startRelease = (bound, cred) => post('start', { bound, ...assertion(cred) });
