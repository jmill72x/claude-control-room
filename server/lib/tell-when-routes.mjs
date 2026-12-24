// /api/tell-when (lib/tell-when.mjs; NEXT §199). GET: the bells that are set, and how many devices
// a notification would go to. POST { kind, ref, on } sets or undoes one. The guards of the
// reminders (lib/reminders-routes.mjs): the owner's tailnet login, a paired device's cookie, the
// page's own origin and JSON, a small body, and no Authorization header, so a Shortcut key can never
// set one. Never in /api/dashboard. The log says the kind and the device, never what it is on.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { oneLine } from './chat-events.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const TELL_WHEN_PATH = '/api/tell-when';
const BODY_MAX = 512;

export function createTellWhenRoutes({ tellWhen, devices = null, login = null, log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      const device = requireOwner(req);
      if (req.method === 'GET') return json(res, 200, { tellWhen: await tellWhen.list() }, NO_STORE);
      if (req.method !== 'POST') throw new HttpError(405, 'the bells are read with a GET and set with a POST');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, "a Shortcut key can't set a bell");
      const r = await tellWhen.set(await readBody(req, BODY_MAX));
      if (r.did !== 'same') log(oneLine(r.ok ? `tell-when: a bell ${r.did} by ${device.name}` : `tell-when: a tap from ${device.name} was refused (${r.status})`));
      return json(res, r.status, r.body, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`tell-when: ${req.method === 'GET' ? 'a read' : 'a tap'} failed (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'the Mac could not save that, so nothing changed' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === TELL_WHEN_PATH;
  return { handler, owns };
}
