// /api/tried (lib/tried.mjs; NEXT §188). GET: the things to try this server knows, and what was
// said of each on which kind of device. POST { row, on, did }: a tap on Worked, Hide or Undo. The
// guards of Remind me (lib/reminders-routes.mjs): the owner's tailnet login, a paired device's
// cookie, the page's own origin and JSON, and no Authorization header, so a Shortcut key can tap
// nothing. The GET also says what was used where (`used`, lib/proven.mjs's view; null while that is
// off, and then left out). Never in /api/dashboard. Something's off has no route here: it is a chat message.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { oneLine } from './chat-events.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const TRIED_PATH = '/api/tried';
const BODY_MAX = 512;

export function createTriedRoutes({ tried, used = () => null, devices = null, login = null, log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      const device = requireOwner(req);
      if (req.method === 'GET') {
        const things = used();
        return json(res, 200, { ...await tried.list(), ...(things === null ? {} : { used: things }) }, NO_STORE);
      }
      if (req.method !== 'POST') throw new HttpError(405, 'what was tried is read with a GET and told with a POST');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key can\'t say what was tried');
      const body = await readBody(req, BODY_MAX);
      const r = await tried.set(body);
      if (r.did) log(oneLine(`try it once: ${r.did} for ${body.row}, by ${device.name}`));
      else if (!r.ok) log(oneLine(`try it once: a tap from ${device.name} was refused (${r.status})`));
      return json(res, r.status, r.body, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`try it once: ${req.method === 'GET' ? 'a read' : 'a tap'} failed (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'the Mac could not read or save that, so nothing changed' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === TRIED_PATH;
  return { handler, owns };
}
