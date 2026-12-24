// "Release from the phone" (build 34; NEXT §198; lib/release-run.mjs has the rules).
//
//   GET  /api/release            the card, what it waits for, a run's progress, how it ended
//   POST /api/release/challenge  { bound }: a Face ID challenge for exactly the card shown
//   POST /api/release/start      { bound } and the Face ID answer: the start itself
//
// Who may start one: the owner, on an approver device, with Face ID, for that one card. Every
// write takes the owner's login, the write guard, no Shortcut key, a paired device by its
// cookie, the page's own https origin and the approver mark, as a fire drill's start does
// (lib/drill-routes.mjs). The Face ID answer is for a purpose that names the card's `bound`,
// so an answer given for one card starts no other. The card is asked of the script afresh
// before the challenge and again after the answer. Nothing else in this server calls `start`:
// no event, no socket, no timer.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { verdictOriginProblem } from './approvals.mjs';
import { oneLine } from './chat-events.mjs';
import { RELEASE_WORDS } from './release-text.mjs';
import { isBound } from './release-card.mjs';

const BASE = '/api/release';
export const RELEASE_ROUTES = Object.freeze([BASE, `${BASE}/challenge`, `${BASE}/start`]);
const NO_STORE = { 'Cache-Control': 'no-store' };
const BODY_MAX = 8192;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export const purposeOf = bound => `release:start:${bound}`;

// `release` is lib/release-run.mjs's; `stepUp` lib/stepup.mjs's; `devices` the device store.
// `onEvent` takes `release-refused` (lib/chat-events.mjs), as Restart Jarvis's refusals go.
export function createReleaseRoutes({ release, stepUp, devices, onEvent = () => {}, log = console.log }) {
  const owns = path => path === BASE || path.startsWith(`${BASE}/`);

  function gate(req, { requireDevice, requireLogin, notifyHosts }, write) {
    if (typeof requireLogin !== 'function') throw new Error('the release routes need the login check');
    requireLogin(req);
    if (write) guardWrite(req);
    if (req.headers?.authorization !== undefined) {
      if (write) onEvent({ kind: 'release-refused', why: 'key' });
      throw new HttpError(403, "a Shortcut key can't read or start a release");
    }
    const device = requireDevice(req);
    if (!write) return { device, origin: null };
    const problem = verdictOriginProblem(req.headers, notifyHosts);
    if (problem) throw new HttpError(403, problem.replace('a verdict', 'this'));
    if (device.approver !== true) {
      onEvent({ kind: 'release-refused', why: 'not-approver', device: device.name });
      throw new HttpError(403, RELEASE_WORDS.approver);
    }
    return { device, origin: new URL(req.headers.origin).origin };
  }

  const view = device => ({ ...release.view(), approver: device.approver === true, passkey: stepUp.has(device.id) });
  const stillApprover = device => devices.list().some(d => d.id === device.id && !d.revokedAt && d.approver);

  async function handle(req, res, path, ctx) {
    if (path === BASE) {
      if (req.method !== 'GET') throw new HttpError(405, 'GET only');
      const { device } = gate(req, ctx, false);
      return json(res, 200, view(device), NO_STORE);
    }
    if (!RELEASE_ROUTES.includes(path)) throw new HttpError(404, 'not found');
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const { device, origin } = gate(req, ctx, true);
    const raw = await readBody(req, BODY_MAX);
    const body = isObject(raw) ? raw : {};
    if (!isBound(body.bound)) throw new HttpError(400, RELEASE_WORDS.body);
    const refuse = r => { log(oneLine(`release: a start from ${device.name} was refused (${r.code})`)); throw new HttpError(r.status, r.error); };

    if (path === `${BASE}/challenge`) {
      const f = await release.fresh(body.bound);
      if (!f.ok) refuse(f);
      const c = stepUp.challenge(device.id, purposeOf(f.card.bound), origin);
      if (!c.ok) throw new HttpError(c.status, c.error);
      return json(res, 200, { publicKey: c.publicKey, bound: f.card.bound }, NO_STORE);
    }

    // The answer first: it is used up whatever follows, so one answer can start one release at most.
    const v = await stepUp.verifyAssertion(device.id, purposeOf(body.bound), body, origin);
    if (!v.ok) {
      onEvent({ kind: 'release-refused', why: 'face-id', device: device.name, error: v.error });
      throw new HttpError(v.status, v.error);
    }
    const f = await release.fresh(body.bound);
    if (!f.ok) refuse(f);
    // Revoked, or no longer an approver, in the meantime: nothing starts.
    if (!stillApprover(device)) throw new HttpError(403, RELEASE_WORDS.approver);
    const s = await release.start({ card: f.card, by: device.name });
    if (!s.ok) refuse(s);
    return json(res, 202, view(device), NO_STORE);
  }

  return { owns, handle };
}
