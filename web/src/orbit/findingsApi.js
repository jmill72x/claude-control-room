// What Jarvis found about a failure: the read is its own route (server/lib/findings-routes.mjs);
// a Go ahead, or words, go through the chat's send with `finding`, as an answer on a card does
// (answersApi.js, whose errors these are).
import { AnswersError, sendAnswer } from './answersApi.js';
import { FINDINGS_TIMEOUT_MS } from '../lib/orbit/findings.js';

export const getFindings = async () => {
  const res = await fetch('/api/findings', { cache: 'no-store', signal: AbortSignal.timeout(FINDINGS_TIMEOUT_MS) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new AnswersError(res.status, body?.error ?? `HTTP ${res.status}`, body);
  return body;
};
export const sendFinding = sendAnswer;
