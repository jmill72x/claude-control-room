// /api/story (lib/story-question.mjs; board 4ecc6e0d). GET: today's question and how the card
// stands. POST { time, zone }, { on } or { skip, day }: his own settings and Not today. The guards of the
// reminders (lib/reminders-routes.mjs): the owner's tailnet login, a paired device's cookie, the
// page's own origin and JSON, and no Authorization header. While the feature is off the story is
// null, with a 200 so that no page logs an error each minute, and a POST is a 404. Never in /api/dashboard. The log says the device and what was set, never a word of a question or its id.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { oneLine } from './chat-events.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const STORY_PATH = '/api/story';
const BODY_MAX = 1024;

export function createStoryRoutes({ story, devices = null, login = null, log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      const device = requireOwner(req);
      const service = story();
      if (!service && req.method === 'GET') return json(res, 200, { story: null }, NO_STORE);
      if (!service) throw new HttpError(404, 'the question of the day is off');
      if (req.method === 'GET') return json(res, 200, { story: await service.get() }, NO_STORE);
      if (req.method !== 'POST') throw new HttpError(405, 'the question of the day is read with a GET and set with a POST');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key can\'t change the question of the day');
      const r = await service.set(await readBody(req, BODY_MAX));
      if (r.did !== 'same') log(oneLine(r.ok ? `story question: ${r.did} by ${device.name}` : `story question: a tap from ${device.name} was refused (${r.status})`));
      return json(res, r.status, r.body, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`story question: ${req.method === 'GET' ? 'a read' : 'a tap'} failed (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'the Mac could not read or save that, so nothing changed' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === STORY_PATH;
  return { handler, owns };
}
