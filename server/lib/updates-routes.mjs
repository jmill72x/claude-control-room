// "Let updates in until 7 AM", on the restart card (NEXT §196; lib/updates-yes.mjs has the yes,
// lib/heal-restart.mjs what it lets happen).
//
//   POST /api/updates/challenge  { until }: a Face ID challenge for one yes, for that night
//   POST /api/updates/allow      { until } and the Face ID answer: the yes itself
//   POST /api/updates/stop       { id }: turned off, one tap and no Face ID
//
// Who may give one: the owner, on an approver device, with Face ID, for that one yes. Every
// write takes the owner's login, the write guard, no Shortcut key, a paired device by its cookie
// and the page's own https origin, as a switch's change does (lib/switches-routes.mjs). The yes
// also takes the approver mark and a Face ID answer to a challenge made for that device and that
// purpose, used once (lib/stepup.mjs): the purpose names the yes and its end, so no other Face ID
// answer gives one, and one asked for on another night is none. It is given only on an open card
// (`offer`), and nothing else in this server calls `grant`: no event, no socket, no timer.
//
// Turning it off takes any paired device: fewer restarts without a tap is never the risk. The
// same `stop` turns off the standing yes for the day (lib/updates-day.mjs), by that one's id.
//
// What the page shows of it is on the loops' own view (GET /api/loops, `night`), so there is no
// read here.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { verdictOriginProblem } from './approvals.mjs';
import { oneLine } from './chat-events.mjs';
import { YES_WORDS } from './updates-yes.mjs';

const BASE = '/api/updates';
export const UPDATES_ROUTES = Object.freeze(['challenge', 'allow', 'stop'].map(w => `${BASE}/${w}`));
const NO_STORE = { 'Cache-Control': 'no-store' };
const BODY_MAX = 8192;
const ID = /^[0-9a-f]{16}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const clockOf = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');

// The Feed's line once one yes is turned off. `other`: whether the other one still lets updates in,
// which it then says; `until`: when the night's ends.
export const offWords = {
  day: (name, { other, until }) => (other ? `Updates no longer go in by themselves by day: turned off on ${name}. Until ${clockOf(until)} they still do, as they were let in for the night.` : `Updates wait for a tap again, by day too: turned off on ${name}.`),
  night: (name, { other, until }) => (other ? `Letting updates in until ${clockOf(until)} was turned off on ${name}. By day, from 7 AM to 11 PM, they still go in by themselves.` : `Updates wait for a tap again: turned off on ${name}.`)
};

export const UPDATES_ROUTE_WORDS = Object.freeze({
  approver: 'Only an approver device can let updates in.',
  body: 'That is not a request this server knows. The page may be newer than the server.',
  noCard: 'No update waits on a card that allows this now, so nothing was changed. The page shows what is open.'
});

// What a Face ID answer is for: one yes, for the night that ends then.
export const purposeOf = until => `updates:let-in:${until}`;

// `yes` is lib/updates-yes.mjs's; `offer()` the end a yes given now would have, or null while the
// card offers none; `stepUp` lib/stepup.mjs's; `devices` the device store; `feed(line)` puts a
// line in the Feed. `day` is the standing yes to updates by day (lib/updates-day.mjs), or null:
// `stop` with its id turns that one off, or leaves it off once trouble has stopped it. Nothing
// here gives one: that takes its row in Switches.
export function createUpdatesRoutes({ yes, day = null, offer = () => null, stepUp, devices, feed = () => {}, log = console.log }) {
  const owns = path => path === BASE || path.startsWith(`${BASE}/`);
  const later = fn => { Promise.resolve().then(fn).catch(() => {}); };

  function gate(req, { requireDevice, requireLogin, notifyHosts }) {
    if (typeof requireLogin !== 'function') throw new Error('the update routes need the login check');
    requireLogin(req);
    guardWrite(req);
    if (req.headers?.authorization !== undefined) throw new HttpError(403, "a Shortcut key can't let updates in or turn that off");
    const device = requireDevice(req);
    const problem = verdictOriginProblem(req.headers, notifyHosts);
    if (problem) throw new HttpError(403, problem.replace('a verdict', 'this'));
    return { device, origin: new URL(req.headers.origin).origin };
  }

  // The end a request names, against the card and the clock now. Throws the refusal.
  function asked(body) {
    if (!Number.isSafeInteger(body.until)) throw new HttpError(400, UPDATES_ROUTE_WORDS.body);
    if (yes.look() !== 'off') throw new HttpError(409, YES_WORDS.on);
    const until = offer();
    if (until === null) throw new HttpError(409, UPDATES_ROUTE_WORDS.noCard);
    if (until !== body.until) throw new HttpError(409, YES_WORDS.stale);
    return until;
  }

  async function handle(req, res, path, ctx) {
    if (!UPDATES_ROUTES.includes(path)) throw new HttpError(404, 'not found');
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const { device, origin } = gate(req, ctx);
    const raw = await readBody(req, BODY_MAX);
    const body = isObject(raw) ? raw : {};

    if (path === `${BASE}/stop`) {
      if (typeof body.id !== 'string' || !ID.test(body.id)) throw new HttpError(400, UPDATES_ROUTE_WORDS.body);
      if (day !== null && day.current()?.id === body.id) {
        const over = day.current().ended; // what an older page did not know yet
        const d = await day.stop({ id: body.id });
        if (!d.ok) throw new HttpError(d.status, d.error);
        log(oneLine(`updates: ${device.name} ${d.was === 'on' ? 'turned the day\'s off' : 'left the day\'s off'}`));
        if (d.was === 'on') later(() => feed(offWords.day(device.name, { other: yes.look() !== 'off', until: yes.current()?.until })));
        return json(res, 200, { ok: true, ...(d.note ? { note: d.note } : {}), ...(d.was === 'stopped' ? { was: 'stopped', why: over?.why ?? null } : {}) }, NO_STORE);
      }
      const r = await yes.stop({ id: body.id });
      if (!r.ok) throw new HttpError(r.status, r.error);
      log(oneLine(`updates: ${device.name} turned it off`));
      later(() => feed(offWords.night(device.name, { other: day !== null && day.look() !== 'off', until: yes.current()?.until })));
      return json(res, 200, { ok: true, ...(r.note ? { note: r.note } : {}) }, NO_STORE);
    }

    if (device.approver !== true) throw new HttpError(403, UPDATES_ROUTE_WORDS.approver);
    const until = asked(body);
    const purpose = purposeOf(until);
    if (path === `${BASE}/challenge`) {
      const r = stepUp.challenge(device.id, purpose, origin);
      if (!r.ok) throw new HttpError(r.status, r.error);
      return json(res, 200, { publicKey: r.publicKey }, NO_STORE);
    }
    const v = await stepUp.verifyAssertion(device.id, purpose, body, origin);
    if (!v.ok) {
      log(oneLine(`updates: a yes from ${device.name} did not go through (${v.error})`));
      throw new HttpError(v.status, v.error);
    }
    // Revoked, or no longer an approver, while Face ID was up; or the card is gone since.
    if (!devices.list().some(d => d.id === device.id && !d.revokedAt && d.approver)) throw new HttpError(403, UPDATES_ROUTE_WORDS.approver);
    asked(body);
    const r = await yes.grant({ device: device.id, until });
    if (!r.ok) throw new HttpError(r.status, r.error);
    log(oneLine(`updates: ${device.name} let updates in until ${clockOf(until)}, with Face ID`));
    later(() => feed(`Updates may go in without a tap until ${clockOf(until)}: allowed with Face ID on ${device.name}.`));
    return json(res, 200, { ok: true, id: r.yes.id, until }, NO_STORE);
  }

  return { owns, handle };
}
