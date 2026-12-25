// POST /api/page-broke { part, how, build, error, n? } (lib/page-broke.mjs): a page says that a part
// of it could not be drawn, or that a script of it failed. The guards of a page's word on what was
// used (lib/proven-routes.mjs): the owner's tailnet login, a paired device's cookie, the page's own
// origin and JSON, and no Authorization header. A device sends at most REPORTS_HOURLY an hour. The
// kind of device is the page's own cookie (lib/proven.mjs, kindOf); the pairing keeps no kind, and
// its name is never used. The answer is { told }: whether the lead has it. Off, every call is a 404.
// What is counted is read with Heads up (GET /api/proactive), never in /api/dashboard.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { kindOf } from './proven.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const PAGE_BROKE_PATH = '/api/page-broke';
export const REPORTS_HOURLY = 6;
const HOUR = 3600e3;
const BODY_MAX = 256;
const DEVICES_KEPT = 16;

export function createPageBrokeRoutes({ broke, devices = null, login = null, now = Date.now, log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });
  const sends = new Map(); // device id -> the times of its reports in the last hour, in memory only

  function often(id) {
    const at = now();
    const mine = (sends.get(id) ?? []).filter(t => Math.abs(at - t) < HOUR);
    if (mine.length >= REPORTS_HOURLY) return true;
    sends.delete(id);
    sends.set(id, [...mine, at]);
    if (sends.size > DEVICES_KEPT) sends.delete(sends.keys().next().value);
    return false;
  }

  async function handler(req, res) {
    try {
      if (!broke.on) throw new HttpError(404, 'not found');
      const device = requireOwner(req);
      if (req.method !== 'POST') throw new HttpError(405, 'POST only');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key draws no page');
      if (often(device.id)) throw new HttpError(429, 'that is a lot for one hour');
      const answer = await broke.report(await readBody(req, BODY_MAX), kindOf(req));
      if (answer === null) throw new HttpError(400, 'that is not a report this server knows');
      return json(res, 200, answer, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`page broke: a report could not be taken (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === PAGE_BROKE_PATH };
}
