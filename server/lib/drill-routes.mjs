// Fire drill, in Chat's settings ("single pane" build 33; NEXT §191; lib/drill.mjs has the
// rules and the ledger, lib/drill-gate.mjs the dark time).
//
//   GET  /api/drill            what stands in the way, what is not ready, the plan, the last result
//   POST /api/drill/challenge  { knowing }: a Face ID challenge for one start
//   POST /api/drill/start      { knowing } and the Face ID answer: the start itself
//   POST /api/drill/cancel     { id }: called off in the minute before the dark
//   POST /api/drill/answer     { id, q, a }: Yes or No to one of the questions afterwards
//   POST /api/drill/tail       { id }: the optional test notification, 30 seconds later
//
// Who may start one: the owner, on an approver device, with Face ID, for that one start. Every
// write takes the owner's login, the write guard, no Shortcut key, a paired device by its
// cookie, the page's own https origin and the approver mark, as a switch's change does
// (lib/switches-routes.mjs). The start also takes a Face ID answer to a challenge made for
// that device and that purpose, used once (lib/stepup.mjs): the purpose names the drill and
// what the page showed as not ready, so no other Face ID answer starts one. A paired cookie
// with no passkey (the Mac mini's own browser, an agent holding a cookie), a Shortcut key or a
// page that skips Face ID starts nothing; and nothing else in this server calls `start`: no
// event, no socket, no timer.
//
// The answers afterwards take the approver mark and a device that holds a passkey, and no Face ID
// tap: they are his word on what he saw, and the result says so. A pass decides whether the old
// way in may go, so a cookie by itself (the Mac mini's own browser) gives none. The same device
// is asked for the test notification; calling a drill off takes the mark alone, the safe way.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { verdictOriginProblem } from './approvals.mjs';
import { oneLine } from './chat-events.mjs';
import { READY_ITEMS, QUESTIONS } from './drill-text.mjs';
import { DRILL_WORDS } from './drill.mjs';

const BASE = '/api/drill';
export const DRILL_ROUTES = Object.freeze([BASE, ...['challenge', 'start', 'cancel', 'answer', 'tail'].map(w => `${BASE}/${w}`)]);
const NO_STORE = { 'Cache-Control': 'no-store' };
const BODY_MAX = 8192;
const ID = /^[0-9a-f]{16}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export const DRILL_ROUTE_WORDS = Object.freeze({
  approver: 'Only an approver device can start a fire drill or answer for one.',
  passkey: 'Answer on a device with Face ID set up here, like the one that started the drill.',
  body: 'That is not a request this server knows. The page may be newer than the server.'
});

// What a Face ID answer is for: one start, knowing exactly this much is not ready.
export const purposeOf = (knowing = []) => `drill:start${knowing.length ? `:${knowing.join('+')}` : ''}`;

// `drill` is lib/drill.mjs's; `stepUp` lib/stepup.mjs's; `devices` the device store.
export function createDrillRoutes({ drill, stepUp, devices, log = console.log }) {
  const owns = path => path === BASE || path.startsWith(`${BASE}/`);

  function gate(req, { requireDevice, requireLogin, notifyHosts }, write) {
    if (typeof requireLogin !== 'function') throw new Error('the drill routes need the login check');
    requireLogin(req);
    if (write) guardWrite(req);
    if (req.headers?.authorization !== undefined) throw new HttpError(403, "a Shortcut key can't read or start a fire drill");
    const device = requireDevice(req);
    if (!write) return { device, origin: null };
    const problem = verdictOriginProblem(req.headers, notifyHosts);
    if (problem) throw new HttpError(403, problem.replace('a verdict', 'this'));
    return { device, origin: new URL(req.headers.origin).origin };
  }

  const view = async device => ({ ...(await drill.view()), approver: device.approver === true, passkey: stepUp.has(device.id) });
  const stillApprover = device => devices.list().some(d => d.id === device.id && !d.revokedAt && d.approver);
  const refuse = r => { throw new HttpError(r.status, r.error); };

  // What a start names as not ready, checked against the list and against now. Throws the refusal.
  async function asked(body) {
    const said = Array.isArray(body.knowing) ? body.knowing : [];
    if (said.length > READY_ITEMS.length || said.some(k => !READY_ITEMS.includes(k))) throw new HttpError(400, DRILL_ROUTE_WORDS.body);
    await drill.lookUpdate();
    const held = drill.holds();
    if (held.length > 0) throw new HttpError(409, DRILL_WORDS[held[0]]);
    const missing = await drill.notReady();
    if (said.length !== missing.length || said.some((k, i) => k !== missing[i])) throw new HttpError(409, DRILL_WORDS.ready);
    return missing;
  }

  async function handle(req, res, path, ctx) {
    if (path === BASE) {
      if (req.method !== 'GET') throw new HttpError(405, 'GET only');
      const { device } = gate(req, ctx, false);
      return json(res, 200, await view(device), NO_STORE);
    }
    if (!DRILL_ROUTES.includes(path)) throw new HttpError(404, 'not found');
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const { device, origin } = gate(req, ctx, true);
    if (device.approver !== true) throw new HttpError(403, DRILL_ROUTE_WORDS.approver);
    const raw = await readBody(req, BODY_MAX);
    const body = isObject(raw) ? raw : {};

    if (path === `${BASE}/challenge` || path === `${BASE}/start`) {
      const knowing = await asked(body);
      const purpose = purposeOf(knowing);
      if (path === `${BASE}/challenge`) {
        const r = stepUp.challenge(device.id, purpose, origin);
        if (!r.ok) throw new HttpError(r.status, r.error);
        return json(res, 200, { publicKey: r.publicKey }, NO_STORE);
      }
      const v = await stepUp.verifyAssertion(device.id, purpose, body, origin);
      if (!v.ok) {
        log(oneLine(`drill: a start from ${device.name} did not go through (${v.error})`));
        throw new HttpError(v.status, v.error);
      }
      // Revoked, or no longer an approver, while Face ID was up: nothing starts.
      if (!stillApprover(device)) throw new HttpError(403, DRILL_ROUTE_WORDS.approver);
      const r = await drill.start({ by: device.name, knowing });
      if (!r.ok) {
        log(oneLine(`drill: a start from ${device.name} was refused (${r.code})`));
        refuse(r);
      }
      return json(res, 200, await view(device), NO_STORE);
    }

    if (typeof body.id !== 'string' || !ID.test(body.id)) throw new HttpError(400, DRILL_ROUTE_WORDS.body);
    if (path === `${BASE}/cancel`) {
      const r = await drill.cancel({ id: body.id });
      if (!r.ok) refuse(r);
      log(oneLine(`drill: ${device.name} called the fire drill off`));
      return json(res, 200, await view(device), NO_STORE);
    }
    if (stepUp.has(device.id) !== true) throw new HttpError(403, DRILL_ROUTE_WORDS.passkey);
    if (path === `${BASE}/answer`) {
      if (!(QUESTIONS.includes(body.q) || body.q === 'tail') || !(body.a === 'yes' || body.a === 'no' || body.a === null)) throw new HttpError(400, DRILL_WORDS.answer);
      const r = await drill.answer({ id: body.id, q: body.q, a: body.a });
      if (!r.ok) refuse(r);
      log(oneLine(`drill: ${device.name} answered a question of the fire drill`));
      return json(res, 200, await view(device), NO_STORE);
    }
    // tail
    const r = await drill.tail({ id: body.id, deviceId: device.id });
    if (!r.ok) refuse(r);
    log(oneLine(`drill: ${device.name} asked for the fire drill's test notification`));
    return json(res, 200, await view(device), NO_STORE);
  }

  return { owns, handle };
}
