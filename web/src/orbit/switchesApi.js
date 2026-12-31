// The Switches' requests (server/lib/switches-routes.mjs). Same origin, so the device cookie
// goes by itself; Face ID is the browser's own sheet, with the passkey a Stop uses. A request
// names a row and a value of the fixed list and the value the page showed. The change itself adds
// whether the screen takes a finger: an iPad's browser calls itself a Mac, and that tells them apart.
import { ChatError } from './chatApi.js';
import { requestOptions, assertion } from '../lib/orbit/stop.js';

const BASE = '/api/switches';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
async function answer(res) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChatError(res.status, body?.error ?? `HTTP ${res.status}`);
  return body;
}
const post = (what, body) => fetch(`${BASE}/${what}`, { method: 'POST', cache: 'no-store', headers: JSON_HEADERS, body: JSON.stringify(body) }).then(answer);

// Something beside the Switches changed what they show (BackupAlerts.jsx: a test proven, an iPhone
// counted or not): whoever draws them reads again now. Without this the list stays as it was.
const drawn = new Set();
export const askSwitchesAgain = () => { for (const again of drawn) again(); };
export const onSwitchesAsked = again => { drawn.add(again); return () => { drawn.delete(again); }; };

// The rows as they are now. It gives up after ten seconds, and an answer that breaks off on its way is
// a failure too, never an empty list.
export const STATUS_TIMEOUT_MS = 10_000;
export async function switchesStatus(timeoutMs = STATUS_TIMEOUT_MS) {
  const res = await fetch(BASE, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
  return res.ok ? res.json() : answer(res);
}

// Face ID for this one change, then the change. `knowing`: what the page said was not ready
// (the Discord row alone). Answers the rows as they are after it.
export async function setSwitch({ row, value, from, knowing }) {
  const change = { row, value, from, ...(knowing ? { knowing } : {}) };
  const { publicKey } = await post('challenge', change);
  const cred = await navigator.credentials.get({ publicKey: requestOptions(publicKey) });
  return post('set', { ...change, touch: window.navigator.maxTouchPoints > 1, ...assertion(cred) });
}
