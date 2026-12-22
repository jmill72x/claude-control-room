// POST /api/put-off { item, shown, until }: Not now on a Needs you card, and Bring back with
// `until` null (lib/put-off.mjs; board f4d73848). The guards of the answer's own send (POST
// /api/chat/messages): the owner's tailnet login, a paired device's cookie, the page's own
// origin and JSON. A request with an Authorization header is refused, so a Shortcut key can
// never put a question away. What is put off is read with the answers (GET /api/answers).
// The log says the device and the day, never an id or a word of the question.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { oneLine } from './chat-events.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const PUT_OFF_PATH = '/api/put-off';
const BODY_MAX = 1024;

export function createPutOffRoutes({ putOff, devices = null, login = null, log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      requireOwner(req);
      if (req.method !== 'POST') throw new HttpError(405, 'a question is put off with a POST; what is put off is read with the answers');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key can\'t put a question off');
      const body = await readBody(req, BODY_MAX);
      const device = devices.authenticate(req.headers?.cookie)?.name ?? 'a device';
      const r = await putOff.set(body, device);
      const day = r.ok && typeof body.until === 'string' ? `put off until ${body.until}` : 'brought back';
      log(oneLine(r.ok ? `put off: a question ${day} by ${device}` : `put off: a tap from ${device} was refused (${r.status})`));
      return json(res, r.status, r.body, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`put off: a tap failed (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'this could not be saved on the Mac, so nothing was put off or brought back' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === PUT_OFF_PATH;
  return { handler, owns };
}
