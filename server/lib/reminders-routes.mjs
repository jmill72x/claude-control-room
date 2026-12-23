// /api/reminders (lib/reminders.mjs; board 54b42be4). GET: the reminders on the board's open
// items, and the devices a notification would go to. POST { item, at, zone, was } sets one, moves
// it, or with `at` null takes it away; POST { lost } puts the damaged file's line away. The guards
// of Not now (lib/put-off-routes.mjs): the owner's tailnet login, a paired device's cookie, the
// page's own origin and JSON, and no Authorization header, so a Shortcut key can never set one.
// Never in /api/dashboard. The log says the device and the time, never an id or a word of the item.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { oneLine } from './chat-events.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const REMINDERS_PATH = '/api/reminders';
const BODY_MAX = 1024;

export function createRemindersRoutes({ reminders, devices = null, login = null, log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      const device = requireOwner(req);
      if (req.method === 'GET') return json(res, 200, { reminders: await reminders.list() }, NO_STORE);
      if (req.method !== 'POST') throw new HttpError(405, 'reminders are read with a GET and set with a POST');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key can\'t set a reminder');
      const r = await reminders.set(await readBody(req, BODY_MAX), device.name);
      if (r.did !== 'same') log(oneLine(r.ok ? `reminders: one ${r.did} by ${device.name}` : `reminders: a tap from ${device.name} was refused (${r.status})`));
      return json(res, r.status, r.body, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`reminders: ${req.method === 'GET' ? 'a read' : 'a tap'} failed (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'the Mac could not read or save the reminders, so nothing changed' : String(err.message) }, NO_STORE);
    }
  }

  const owns = path => path === REMINDERS_PATH;
  return { handler, owns };
}
