// The backup alerts' requests (server/lib/backup-routes.mjs). Same origin, so the device
// cookie goes by itself; Face ID is the browser's own sheet, with the passkey a Stop uses.
// The private name is only ever in the answer to make, show and replace: never in an address.
import { ChatError } from './chatApi.js';
import { requestOptions, assertion } from '../lib/orbit/stop.js';

const BASE = '/api/backup-alerts';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
async function answer(res) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChatError(res.status, body?.error ?? `HTTP ${res.status}`);
  return body;
}
const post = (what, body = {}) => fetch(`${BASE}/${what}`, { method: 'POST', cache: 'no-store', headers: JSON_HEADERS, body: JSON.stringify(body) }).then(answer);

export const backupStatus = () => fetch(BASE, { cache: 'no-store' }).then(answer);
export const sendTest = () => post('test');
export const answerTest = (id, arrived) => post('answer', { id, arrived });
export const stopCounting = () => post('count', { on: false });

// Face ID for `act`, then the act itself. `extra` goes with both.
async function faced(act, extra) {
  const { publicKey } = await post('challenge', { do: act, ...extra });
  const cred = await navigator.credentials.get({ publicKey: requestOptions(publicKey) });
  return post(act, { ...assertion(cred), ...extra });
}
// 'make', 'show' or 'replace': the private name. `version` is the one the page showed, for a
// replace.
export const nameWithFaceId = async (act, version = null) => (await faced(act, act === 'replace' ? { version } : {})).topic;
// Count this iPhone. `instead`: the ids of the ones the page said would stop counting.
export const countThis = instead => faced('count', { on: true, instead });
