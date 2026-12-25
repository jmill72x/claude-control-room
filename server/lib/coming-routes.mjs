// /api/coming (lib/coming.mjs; NEXT §203), the page's half. GET: the line that a tap is coming, and the
// hour he asked for. POST { id, composedAt }: Not for an hour, beside the line `id`; with `undo: true`
// too, that hour is over. The guards of the bells (lib/tell-when-routes.mjs): the owner's tailnet login, a paired device's cookie, the page's own
// origin and JSON, a small body, and no Authorization header, so a Shortcut key can never send it.
// Never in /api/dashboard. A tap that took over five minutes to get here is refused, as every fixed
// message is: its hour would be another one. Saying that a tap is coming is no part of this: that is
// the ingest socket's alone (routes.mjs).
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { badTime, composedAtOf, sendMeta, staleSend } from './chat-late.mjs';
import { oneLine } from './chat-events.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const COMING_PATH = '/api/coming';
const BODY_MAX = 256;
const LINE_ID = /^[0-9a-f]{16}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export function createComingRoutes({ coming, devices = null, login = null, now = () => Date.now(), log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      const device = requireOwner(req);
      if (req.method === 'GET') return json(res, 200, { coming: coming.list() }, NO_STORE);
      if (req.method !== 'POST') throw new HttpError(405, 'the line is read with a GET, and Not for an hour is a POST');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, "a Shortcut key can't ask for an hour");
      const body = await readBody(req, BODY_MAX);
      const keys = isObject(body) ? Object.keys(body).sort().join() : '';
      const undo = keys === 'composedAt,id,undo' && body.undo === true;
      if ((keys !== 'composedAt,id' && !undo) || typeof body.id !== 'string' || !LINE_ID.test(body.id)) throw new HttpError(400, 'the body must be { id, composedAt }, with undo: true to take the hour back');
      const problem = badTime(body);
      if (problem) throw new HttpError(400, problem);
      const at = now(), composedAt = composedAtOf(body, at);
      if (staleSend({ composedAt, confirmed: false }, at)) return json(res, 409, { error: 'That tap reached JarvisOS only now, so nothing was sent.', coming: coming.list() }, NO_STORE);
      const r = await coming[undo ? 'undo' : 'hour']({ id: body.id, device: device.name, meta: sendMeta(composedAt, at) });
      if (r.sent || !r.ok) log(oneLine(r.ok ? `coming: ${undo ? 'Undo of ' : ''}Not for an hour, tapped on ${device.name}` : `coming: a tap from ${device.name} was refused (${r.status})`));
      return json(res, r.status, r.body, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`coming: ${req.method === 'GET' ? 'a read' : 'a tap'} failed (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'The Mac could not send that, so nothing went.' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === COMING_PATH };
}
