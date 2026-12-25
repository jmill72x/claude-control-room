// "Keep building until the reset" (NEXT §202; lib/keep-building.mjs has the yes and its rules).
//
//   GET  /api/keep-building            what the page draws, and what this device may do
//   POST /api/keep-building/challenge  { limits, cap, cost } as the page showed them: a Face ID
//                                      challenge for one yes; answers the end it fixed
//   POST /api/keep-building/allow      the same three, `until` and the Face ID answer: the yes
//   POST /api/keep-building/stop       { id }: turned off, one tap and no Face ID
//   POST /api/keep-building/seen       { id }: the line of one that ended was read
//
// Who may give one: the owner, on an approver device that holds a passkey, with Face ID, for
// that one yes. Every request takes the owner's login, no Shortcut key and a paired device by
// its cookie; every write also the write guard and the page's own https origin, as a switch's
// change does (lib/switches-routes.mjs). The yes also takes the approver mark and a Face ID
// answer to a challenge made for that device and that purpose, used once (lib/stepup.mjs).
//
// The purpose is `purposeOf`'s and nobody else's: its fixed opening, then one JSON list of a
// fixed shape that names the end, the ceiling, the cost that was shown and each covered limit
// with its percent and its reset. So no other Face ID answer gives a yes, an answer for this one gives nothing else,
// and one asked for with another end, another percent or another reset is none. The end is
// fixed when the challenge is made; the page hands it back, and `grant` checks it once more.
// Nothing else in this server calls `grant`: no event, no socket, no timer.
//
// Turning it off, and saying an ended line was read, takes any paired device: more usage
// cards is never the risk.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { verdictOriginProblem } from './approvals.mjs';
import { oneLine } from './chat-events.mjs';
import { KEEP_CEILING, KEEP_COST, KEEP_VERSION, KEEP_WORDS, sameOffer } from './keep-building.mjs';

const BASE = '/api/keep-building';
export const KEEP_ROUTES = Object.freeze([BASE, ...['challenge', 'allow', 'stop', 'seen'].map(w => `${BASE}/${w}`)]);
const NO_STORE = { 'Cache-Control': 'no-store' };
const BODY_MAX = 8192;
const ID = /^[0-9a-f]{16}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export const KEEP_ROUTE_WORDS = Object.freeze({
  approver: 'Only an approver device can turn this on.',
  body: 'That is not a request this server knows. The page may be newer than the server.'
});

// What a Face ID answer is for: one yes. `limits`: `{ label, from, reset }` each. The one
// place a purpose is made; labels hold spaces, dots and hyphens, so it is JSON, never joined.
export const KEEP_PURPOSE = 'keep-building:';
export const purposeOf = ({ until, limits }) => `${KEEP_PURPOSE}${JSON.stringify([KEEP_VERSION, until, KEEP_CEILING, KEEP_COST, limits.map(l => [l.label, l.from, l.reset])])}`;

// `keep` is lib/keep-building.mjs's; `stepUp` lib/stepup.mjs's; `devices` the device store.
export function createKeepRoutes({ keep, stepUp, devices, now = () => Date.now(), log = console.log }) {
  const owns = path => path === BASE || path.startsWith(`${BASE}/`);

  function gate(req, { requireDevice, requireLogin, notifyHosts }, write) {
    if (typeof requireLogin !== 'function') throw new Error('the keep-building routes need the login check');
    requireLogin(req);
    if (write) guardWrite(req);
    if (req.headers?.authorization !== undefined) throw new HttpError(403, "a Shortcut key can't read or change this");
    const device = requireDevice(req);
    if (!write) return { device, origin: null };
    const problem = verdictOriginProblem(req.headers, notifyHosts);
    if (problem) throw new HttpError(403, problem.replace('a verdict', 'this'));
    return { device, origin: new URL(req.headers.origin).origin };
  }

  // What this server would give now, against what the page shows. Throws the refusal.
  function asked(body) {
    if (keep.look() === 'on') throw new HttpError(409, KEEP_WORDS.on);
    const o = keep.offer(now());
    if (!o.ok) throw new HttpError(409, KEEP_WORDS[o.code] ?? KEEP_WORDS.stale);
    // The same limits, the same kind of end (the reset, or 24 hours) and the same cost.
    if (!sameOffer(o.limits, body.limits) || body.cap !== o.cap || body.cost !== KEEP_COST) throw new HttpError(409, KEEP_WORDS.stale);
    return o;
  }
  const view = device => ({ ...keep.view(), approver: device.approver === true, passkey: stepUp.has(device.id) === true });

  async function handle(req, res, path, ctx) {
    if (path === BASE) {
      if (req.method !== 'GET') throw new HttpError(405, 'GET only');
      const { device } = gate(req, ctx, false);
      return json(res, 200, view(device), NO_STORE);
    }
    if (!KEEP_ROUTES.includes(path)) throw new HttpError(404, 'not found');
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const { device, origin } = gate(req, ctx, true);
    const raw = await readBody(req, BODY_MAX);
    const body = isObject(raw) ? raw : {};

    if (path === `${BASE}/stop` || path === `${BASE}/seen`) {
      if (typeof body.id !== 'string' || !ID.test(body.id)) throw new HttpError(400, KEEP_ROUTE_WORDS.body);
      const stop = path === `${BASE}/stop`;
      const r = stop ? await keep.stop({ id: body.id, by: device.name }) : await keep.seen({ id: body.id });
      if (!r.ok) throw new HttpError(r.status, r.error);
      if (stop) log(oneLine(`keep-building: ${device.name} turned it off`));
      return json(res, 200, { ok: true, ...(r.note ? { note: r.note } : {}) }, NO_STORE);
    }

    if (device.approver !== true) throw new HttpError(403, KEEP_ROUTE_WORDS.approver);
    if (!Array.isArray(body.limits)) throw new HttpError(400, KEEP_ROUTE_WORDS.body);
    if (path === `${BASE}/challenge`) {
      const o = asked(body);
      // The end is fixed here, from this server's own reading and clock, and bound below.
      const r = stepUp.challenge(device.id, purposeOf(o), origin);
      if (!r.ok) throw new HttpError(r.status, r.error);
      return json(res, 200, { publicKey: r.publicKey, until: o.until, cap: o.cap, limits: o.limits }, NO_STORE);
    }

    if (!Number.isSafeInteger(body.until)) throw new HttpError(400, KEEP_ROUTE_WORDS.body);
    asked(body);
    // The purpose from what the page hands back: only the very list the challenge was made
    // for gives the same one, so an end or a percent changed on the way is another purpose.
    const limits = body.limits.map(l => ({ label: l.label, from: l.from, reset: l.reset }));
    const v = await stepUp.verifyAssertion(device.id, purposeOf({ until: body.until, limits }), body, origin);
    if (!v.ok) {
      log(oneLine(`keep-building: a yes from ${device.name} did not go through (${v.error})`));
      throw new HttpError(v.status, v.error);
    }
    // Revoked, or no longer an approver, while Face ID was up.
    if (!devices.list().some(d => d.id === device.id && !d.revokedAt && d.approver === true)) throw new HttpError(403, KEEP_ROUTE_WORDS.approver);
    // `grant` reads the reading and the clock again, and takes nothing of these but to compare.
    const r = await keep.grant({ device: device.id, by: device.name, until: body.until, limits: limits.map(l => ({ label: l.label, from: l.from })) });
    if (!r.ok) throw new HttpError(r.status, r.error);
    log(oneLine(`keep-building: ${device.name} turned it on, with Face ID`));
    return json(res, 200, { ok: true, id: r.yes.id, until: r.yes.until }, NO_STORE);
  }

  return { owns, handle };
}
