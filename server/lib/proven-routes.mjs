// POST /api/proven { things: [name] } (lib/proven.mjs): a page says that he used a thing to its end,
// where only the page can see that. The guards of the count of what gets opened (lib/used-routes.mjs):
// the owner's tailnet login, a paired device's cookie, the page's own origin and JSON, and no
// Authorization header. Only names in the table for the page are taken, a send with any other is
// refused whole, and a device sends at most SENDS_HOURLY an hour. The kind of device is the page's
// own cookie (kindOf). What was noted is read with Try it once (GET /api/tried). Nothing is logged of
// a send, and the device is forgotten once it is checked and counted. Off, every call is a 404.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { PAGE_THINGS, kindOf } from './proven.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const PROVEN_PATH = '/api/proven';
export const SENDS_HOURLY = 30;
const HOUR = 3600e3;
const BODY_MAX = 512;
const DEVICES_KEPT = 16;

const namesOf = body => {
  const names = body !== null && typeof body === 'object' && Object.keys(body).join() === 'things' ? body.things : null;
  return Array.isArray(names) && names.length > 0 && names.length <= PAGE_THINGS.length && names.every(n => PAGE_THINGS.includes(n)) ? names : null;
};

export function createProvenRoutes({ proven, devices = null, login = null, now = Date.now, log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });
  const sends = new Map(); // device id -> the times of its sends in the last hour, in memory only

  function often(id) {
    const at = now();
    const mine = (sends.get(id) ?? []).filter(t => Math.abs(at - t) < HOUR);
    if (mine.length >= SENDS_HOURLY) return true;
    sends.delete(id);
    sends.set(id, [...mine, at]);
    if (sends.size > DEVICES_KEPT) sends.delete(sends.keys().next().value);
    return false;
  }

  async function handler(req, res) {
    try {
      if (!proven.on) throw new HttpError(404, 'not found');
      const device = requireOwner(req);
      if (req.method !== 'POST') throw new HttpError(405, 'POST only');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key can\'t say what was used');
      if (often(device.id)) throw new HttpError(429, 'that is a lot for one hour');
      const names = namesOf(await readBody(req, BODY_MAX));
      const on = kindOf(req);
      if (names === null || on === null) throw new HttpError(400, 'things must be known names, from a page that says what it is on');
      proven.note(names, on);
      return json(res, 200, { ok: true }, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`used on this device: a page's word could not be taken (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === PROVEN_PATH };
}
