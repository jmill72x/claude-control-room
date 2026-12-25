// The page says when it broke (lib/orbit/broke.js has the rules): this page's reports to
// POST /api/page-broke (server/lib/page-broke-routes.mjs), and what Jarvis has been told of.
import { createReporter } from '../lib/orbit/broke.js';
import { pageBuild } from './buildWatch.js';
import { checking } from './checkPage.js';

const TIMEOUT_MS = 10_000;
async function send(report) {
  // `keepalive`: he may reload the page at once.
  const res = await fetch('/api/page-broke', { method: 'POST', cache: 'no-store', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.json();
}
// "Check this iPhone" counts the page's errors itself, and holds back every other request.
export const { tell, isTold, hear } = createReporter({ send, build: pageBuild, quiet: checking });
