// /api/ready (lib/ready.mjs; NEXT §207), the page's half. GET: the list of builds that are ready,
// with what this server could check of each. POST { do, key, composedAt } with do 'yes' or 'no' is a
// tap on the entry `key`, and 'undo' takes it back within its wait; POST { do: 'plan', composedAt }
// is Plan the next five, and 'undo-plan' its Undo. The guards of the bells (lib/tell-when-routes.mjs):
// the owner's tailnet login, a paired device's cookie, the page's own origin and JSON, a small body,
// and no Authorization header, so a Shortcut key can never send one. Yes, build it takes a device
// that may approve as well. Never in /api/dashboard. A tap that took over five minutes to get here
// is refused, as every fixed message is. Putting a build on the list is no part of this: that is the
// ingest socket's alone (routes.mjs), and nothing here can add, change or drop an entry.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { badTime, composedAtOf, staleSend } from './chat-late.mjs';
import { oneLine } from './chat-events.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const READY_PATH = '/api/ready';
const BODY_MAX = 256;
const KEY = /^[0-9a-f]{16}$/;
const ON_ENTRY = Object.freeze(['yes', 'no', 'undo']);
const ON_LIST = Object.freeze(['plan', 'undo-plan']);
const SHAPE = 'the body must be { do, key, composedAt } with do yes, no or undo, or { do, composedAt } with do plan or undo-plan';
export const NOT_APPROVER = 'This device may not approve, so it can\'t say Yes, build it. Not now works here.';
const WORDS = Object.freeze({ yes: 'Yes, build it', no: 'Not now', undo: 'Undo', plan: 'Plan the next five', 'undo-plan': 'Undo of Plan the next five' });
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// `ready` is createReady's, or null while config turns the list off. With none, and while its row in
// Switches is off, every call is a 404, as on a server from before this.
export function createReadyRoutes({ ready = null, devices = null, login = null, now = () => Date.now(), log = line => console.log(line) }) {
  const requireOwner = deviceReadGuard({ devices, login });

  async function handler(req, res) {
    try {
      const device = requireOwner(req);
      if (ready === null || !ready.isOn()) throw new HttpError(404, 'the ready list is off on this server');
      if (req.method === 'GET') return json(res, 200, { ready: await ready.view() }, NO_STORE);
      if (req.method !== 'POST') throw new HttpError(405, 'the list is read with a GET, and a tap is a POST');
      guardWrite(req);
      if (req.headers?.authorization !== undefined) throw new HttpError(403, "a Shortcut key can't send this");
      const body = await readBody(req, BODY_MAX);
      const keys = isObject(body) ? Object.keys(body).sort().join() : '';
      const onEntry = keys === 'composedAt,do,key' && ON_ENTRY.includes(body.do) && typeof body.key === 'string' && KEY.test(body.key);
      if (!onEntry && !(keys === 'composedAt,do' && ON_LIST.includes(body.do))) throw new HttpError(400, SHAPE);
      const problem = badTime(body);
      if (problem) throw new HttpError(400, problem);
      const at = now(), composedAt = composedAtOf(body, at);
      if (composedAt === null) throw new HttpError(400, 'composedAt must be a time in ms, from 2020 on');
      if (staleSend({ composedAt, confirmed: false }, at)) return json(res, 409, { error: 'That tap reached JarvisOS only now, so nothing was sent.', ready: await ready.view() }, NO_STORE);
      // A yes is his only from a device that may approve.
      if (body.do === 'yes' && device.approver !== true) return json(res, 403, { error: NOT_APPROVER, ready: await ready.view() }, NO_STORE);
      const who = { device: device.name, tappedAt: composedAt };
      const r = body.do === 'yes' || body.do === 'no' ? await ready.tap({ what: body.do, key: body.key, ...who })
        : body.do === 'undo' ? await ready.undo({ key: body.key })
          : body.do === 'plan' ? await ready.plan(who) : await ready.undoPlan();
      if (r.changed || !r.ok) log(oneLine(r.ok ? `ready: ${WORDS[body.do]}, tapped on ${device.name}` : `ready: a tap from ${device.name} was refused (${r.status})`));
      return json(res, r.status, r.body, NO_STORE);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) log(`ready: ${req.method === 'GET' ? 'a read' : 'a tap'} failed (${err?.code ?? err?.name ?? 'error'})`);
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'The Mac could not take that, so nothing went.' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === READY_PATH };
}
