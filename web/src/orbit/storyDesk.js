import { AnswersError, sendAnswer } from './answersApi.js';
import { createStoryDesk, STORY_TIMEOUT_MS } from '../lib/orbit/story-question.js';

// The question of the day over server/lib/story-routes.mjs, and the chat's own send. One desk for
// the page, so a send goes on, and the words are there, when another tab of the page is opened.
const ask = async init => {
  const res = await fetch('/api/story', { cache: 'no-store', signal: AbortSignal.timeout(STORY_TIMEOUT_MS), ...init });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new AnswersError(res.status, body?.error ?? `HTTP ${res.status}`, body);
  return body;
};
export const story = createStoryDesk({
  api: { get: () => ask(), set: body => ask({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), send: sendAnswer },
  store: () => window.localStorage
});
