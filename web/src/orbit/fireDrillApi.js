// The fire drill's requests (server/lib/drill-routes.mjs). Same origin, so the device cookie
// goes by itself; Face ID is the browser's own sheet, with the passkey a Stop uses. A start
// names what the page showed as not ready and nothing else; an answer names the drill, one
// question and Yes or No.
import { ChatError } from './chatApi.js';
import { requestOptions, assertion } from '../lib/orbit/stop.js';

const BASE = '/api/drill';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
async function answer(res) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChatError(res.status, body?.error ?? `HTTP ${res.status}`);
  return body;
}
const post = (what, body) => fetch(`${BASE}/${what}`, { method: 'POST', cache: 'no-store', headers: JSON_HEADERS, body: JSON.stringify(body) }).then(answer);

export const drillStatus = () => fetch(BASE, { cache: 'no-store' }).then(answer);

// Face ID for this one start, then the start. Answers the drill as it stands after it.
export async function startDrill({ knowing }) {
  const ask = { knowing };
  const { publicKey } = await post('challenge', ask);
  const cred = await navigator.credentials.get({ publicKey: requestOptions(publicKey) });
  return post('start', { ...ask, ...assertion(cred) });
}
export const cancelDrill = id => post('cancel', { id });
export const answerDrill = (id, q, a) => post('answer', { id, q, a });
export const tailDrill = id => post('tail', { id });
