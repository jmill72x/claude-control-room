// POST /api/front (lib/front.mjs; NEXT §193): a page says that it is on screen and was touched
// ({ sent, ago }), or that it was put away ({ sent, down: true }). The guards of Try it once
// (lib/tried-routes.mjs): the owner's tailnet login, a paired device's cookie, the page's own
// origin and JSON, and no Authorization header, so a Shortcut key can say nothing here.
//
// The answer is `{ on: false }` while the switch is off, or for a device that may not approve:
// its page then stops asking for a while. Else `{ on: true, first, waits }`: whether this device
// counts as in use, and the names of the ones that would wait. A paired page can list those
// names already (/api/devices); a caller that is not paired gets the 401 and nothing else.
// No line is logged for a mark, and it is kept nowhere but in the memory of lib/front.mjs and lib/here.mjs.
// `here` (lib/here.mjs, for the lead's events) hears each one before the switch is asked, with the kind
// of device its cookie says; it changes no answer.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { kindOf } from './proven.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const FRONT_PATH = '/api/front';
const BODY_MAX = 128;
const OFF = Object.freeze({ on: false });
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// `front()` answers lib/front.mjs's createFront, or null while there is none (push is off). `hand()` is
// a second one, for "A tap is coming" (lib/coming.mjs; NEXT §203), which sends nothing while a device
// is in his hand: it hears every mark too, whatever the switch above says, so while it is on the page
// is asked to go on with its marks (`{ on: true, first: false, waits: [] }`), and no card waits for it.
export function createFrontRoutes({ front, hand = () => null, here = null, devices = null, login = null, log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      const device = requireOwner(req);
      if (req.method !== 'POST') throw new HttpError(405, 'POST only');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key is no device in a hand');
      const body = await readBody(req, BODY_MAX);
      if (!isObject(body) || !Number.isFinite(body.sent) || (body.down !== true && !(Number.isFinite(body.ago) && body.ago >= 0))) throw new HttpError(400, 'sent and ago must be numbers');
      if (body.down === true) here?.down(device.id, { sent: body.sent }); else here?.touch({ id: device.id, kind: kindOf(req), approver: device.approver }, { sent: body.sent, ago: body.ago });
      const f = front();
      const hear = [f, hand()].filter(h => h !== null && h.on());
      if (hear.length === 0 || device.approver !== true) return json(res, 200, OFF, NO_STORE);
      for (const h of hear) if (body.down === true) h.down(device.id, { sent: body.sent }); else h.note(device.id, { sent: body.sent, ago: body.ago });
      return json(res, 200, { on: true, ...(body.down !== true && hear.includes(f) ? f.said(device.id) : { first: false, waits: [] }) }, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`front: a page's word could not be taken (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === FRONT_PATH };
}
