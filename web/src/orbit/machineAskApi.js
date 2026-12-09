// The requests behind the card for what the Mac mini asks (server/lib/machine-asks.mjs).
// Same origin, so the device cookie goes by itself; Face ID is the browser's own sheet
// (WebAuthn), with the passkey a Stop and a Jarvis restart use (stopApi.js sets it up).
import { ChatError } from './chatApi.js';
import { requestOptions, assertion } from '../lib/orbit/stop.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };
async function answer(res) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChatError(res.status, body?.error ?? `HTTP ${res.status}`, body);
  return body;
}
const post = (url, body = {}) => fetch(url, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) }).then(answer);
const pathOf = id => `/api/machine-ask/${encodeURIComponent(id)}`;

// Face ID for this ask, then the confirm: the server does what was asked.
export async function confirmAsk(id) {
  const { publicKey } = await post(`${pathOf(id)}/challenge`);
  const cred = await navigator.credentials.get({ publicKey: requestOptions(publicKey) });
  return post(`${pathOf(id)}/confirm`, assertion(cred));
}
export const refuseAsk = id => post(`${pathOf(id)}/refuse`);
