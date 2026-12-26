// The answers' two requests. The read is its own route (server/lib/answers-routes.mjs); the
// send is the chat's (POST /api/chat/messages, with `about`: server/lib/chat-routes.mjs).
// The device cookie goes by itself (same origin), so nothing here holds a credential. A
// refusal's status and its answer ride on the error: 401 means this device isn't paired, 403
// not the owner, 404 a server from before the route; a 409's body says why (`changed`,
// `answered`, `stale`). A request with no answer in 15 s is given up: a send that did land
// is found again by its client id when he taps Try again. Not now and Bring back are a third,
// to their own route (server/lib/put-off-routes.mjs), under the send's guards. A Drop it may go as the page
// is being closed (useAnswers.js), so it is let to finish after that.
import { ANSWERS_TIMEOUT_MS } from '../lib/orbit/answers.js';

export class AnswersError extends Error {
  constructor(status, message, body = null) { super(message); this.status = status; this.body = body; }
}

async function answer(res) {
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new AnswersError(res.status, body?.error ?? `HTTP ${res.status}`, body);
  return body;
}

export const getAnswers = () => fetch('/api/answers', { cache: 'no-store', signal: AbortSignal.timeout(ANSWERS_TIMEOUT_MS) }).then(answer);

const post = path => body => fetch(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: body.about?.choice === 'drop', signal: AbortSignal.timeout(ANSWERS_TIMEOUT_MS)
}).then(answer);
export const sendAnswer = post('/api/chat/messages');
export const sendPutOff = post('/api/put-off');
