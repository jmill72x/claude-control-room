// POST /api/front (lib/front.mjs; NEXT §193): a page says that it is on screen and was touched
// ({ sent, ago }), or that it was put away ({ sent, down: true }). The guards of Try it once
// (lib/tried-routes.mjs): the owner's tailnet login, a paired device's cookie, the page's own
// origin and JSON, and no Authorization header, so a Shortcut key can say nothing here.
//
// The answer is `{ on: false }` while the switch is off, or for a device that may not approve:
// its page then stops asking for a while. Else `{ on: true, first, waits }`: whether this device
// counts as in use, and the names of the ones that would wait. A paired page can list those
// names already (/api/devices); a caller that is not paired gets the 401 and nothing else.
// No line is logged for a mark, and it is kept nowhere but in lib/front.mjs's memory.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const FRONT_PATH = '/api/front';
const BODY_MAX = 128;
const OFF = Object.freeze({ on: false });
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// `front()` answers lib/front.mjs's createFront, or null while there is none (push is off).
export function createFrontRoutes({ front, devices = null, login = null, log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      const device = requireOwner(req);
      if (req.method !== 'POST') throw new HttpError(405, 'POST only');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key is no device in a hand');
      const body = await readBody(req, BODY_MAX);
      if (!isObject(body) || !Number.isFinite(body.sent) || (body.down !== true && !(Number.isFinite(body.ago) && body.ago >= 0))) throw new HttpError(400, 'sent and ago must be numbers');
      const f = front();
      if (f === null || device.approver !== true || !f.on()) return json(res, 200, OFF, NO_STORE);
      if (body.down === true) { f.down(device.id, { sent: body.sent }); return json(res, 200, { on: true, first: false, waits: [] }, NO_STORE); }
      f.note(device.id, { sent: body.sent, ago: body.ago });
      return json(res, 200, { on: true, ...f.said(device.id) }, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`front: a page's word could not be taken (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === FRONT_PATH };
}
