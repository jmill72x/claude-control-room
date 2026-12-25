// "Keep building until the reset" (server/lib/keep-building-routes.mjs). Same origin, so the
// device cookie goes by itself; Face ID is the browser's own sheet, with the passkey a Stop uses.
// A tap names what the page showed (the limits, which end, the cost) and hands back the end the
// server fixed; turning it off, and saying an ended line was read, name the yes and take no Face ID.
import { ChatError } from './chatApi.js';
import { requestOptions, assertion } from '../lib/orbit/stop.js';

async function call(what, body) {
  const res = await fetch(`/api/keep-building${what}`, body === undefined ? { cache: 'no-store' } : { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChatError(res.status, answer?.error ?? `HTTP ${res.status}`);
  return answer;
}

export const keepStatus = () => call('');
export async function keepOn(ask) {
  const c = await call('/challenge', ask);
  const cred = await navigator.credentials.get({ publicKey: requestOptions(c.publicKey) });
  return call('/allow', { limits: c.limits, cap: c.cap, cost: ask.cost, until: c.until, ...assertion(cred) });
}
export const keepOff = id => call('/stop', { id });
export const keepSeen = id => call('/seen', { id });
