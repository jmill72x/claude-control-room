// GET /api/morning-words: the words the Listen button on This morning reads
// (lib/morning-words.mjs), with the id to ask the Mac's voice for and what that voice is
// (the chat status's `speech`, so the Overview needs no read of its own for it). Read-only,
// with exactly the Feed's rule (lib/feed-routes.mjs, deviceReadGuard): a paired device's
// cookie, and the owner's tailnet login when config's `chat.login` is set. With the chat off
// there are no devices, so nobody can read it. Nothing of a request is used but that check,
// and none is logged but a failure, as fixed words.
import { json, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const MORNING_WORDS_PATH = '/api/morning-words';

export function createMorningRoutes({ morning, speech = () => null, devices = null, login = null, log = console.error }) {
  const requireReader = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'the morning words are read-only');
      requireReader(req);
      return json(res, 200, { ...await morning.make(), speech: speech() ?? null }, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log('morning words: could not be made', err?.code ?? err?.name ?? 'error');
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === MORNING_WORDS_PATH;
  return { handler, owns };
}
