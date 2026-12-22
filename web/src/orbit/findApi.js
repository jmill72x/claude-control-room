// Find's one request (server/lib/find-routes.mjs). The words go in a header, percent-encoded,
// never in the address. The device cookie goes by itself (same origin). A refusal's status
// rides on the error; one that took too long is a TimeoutError, and anything else with no
// status means the server was not reached.
import { FIND_TIMEOUT_MS } from '../lib/orbit/find.js';

export async function askFind(words, signal) {
  const call = new AbortController();
  const hangUp = () => call.abort();
  signal.addEventListener('abort', hangUp);
  const late = setTimeout(() => call.abort(new DOMException('too slow', 'TimeoutError')), FIND_TIMEOUT_MS);
  try {
    const res = await fetch('/api/find', { cache: 'no-store', headers: { 'X-Find': encodeURIComponent(words.toWellFormed?.() ?? words) }, signal: call.signal });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return await res.json();
  } finally {
    clearTimeout(late);
    signal.removeEventListener('abort', hangUp);
  }
}
