// GET /api/answers: which open asks on the board the owner has answered from their card
// (lib/answers.mjs; board 06cc2ce3), so every paired device's card says "Answered 10:42,
// waiting for Jarvis". Read-only, with exactly the Feed's rule (lib/feed-routes.mjs,
// deviceReadGuard): a paired device's cookie, and the owner's tailnet login when config's
// `chat.login` is set. An answer holds his own words, so it is never in /api/dashboard,
// which any tailnet browser reads. With the chat off there are no devices and no answers.
// The send is the chat's own (POST /api/chat/messages with `about`, lib/chat-routes.mjs).
// With each answer comes the lead's reply to it, and with them what came of the last week's
// (`outcomes`): a reply may quote text from outside, so the page draws it as the chat does.
// The log never says an id or a word of any of it. The questions he put off (`putOff`,
// lib/put-off.mjs) come with them, so one read tells a card all it needs; a page takes that
// being there at all as the word that this server knows Not now.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { ANSWERS_PATH } from './answers.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };

// `answers` is a function: the service is made with the chat, later than this router.
export function createAnswersRoutes({ answers = () => null, putOff = null, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'answers are read here; one is sent as a chat message');
      requireReader(req);
      const service = answers();
      if (!service) throw new HttpError(404, 'answers are off on this server');
      return json(res, 200, { ...await service.list(), ...(putOff ? { putOff: await putOff.list() } : {}) }, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('answers: a read failed', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === ANSWERS_PATH;
  return { handler, owns };
}
