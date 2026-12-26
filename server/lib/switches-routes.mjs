// Switches, in Chat's settings ("single pane" build 32; NEXT §189; lib/switches.mjs has the
// list and the store).
//
//   GET  /api/switches            every row: its value, where it comes from, and what is not
//                                 ready for the Discord row
//   POST /api/switches/challenge  { row, value, from, knowing? }: a Face ID challenge for that change
//   POST /api/switches/set        the same four, the Face ID answer and `touch` (kindOf): the change itself
//
// Who may change one: the owner, on an approver device, with Face ID, for that one change.
// Every write takes the owner's login, the write guard, no Shortcut key, a paired device by
// its cookie, the page's own https origin and the approver mark, as a Stop does
// (lib/agent-stop.mjs). The Face ID answer is for a challenge made for that device and that
// purpose, used once (lib/stepup.mjs): the purpose names the row, the value it had and the
// value it gets, so an answer for one change is no answer for another. A paired cookie with no
// passkey (the Mac mini's own browser, an agent holding a cookie), a Shortcut key or a page
// that skips Face ID changes nothing. Nothing in a request is a path, a file's name or free
// text: a row and a value off the list are refused before Face ID is asked for.
//
// The Discord row, before "JarvisOS only": `ready()` says what is not ready (no test of the
// backup alerts proven, no iPhone counted), the page shows it, and the request must name
// exactly what the page showed (`knowing`), so a tap made over an older picture is refused.
// What is not ready does not stop him: moving the feeds is his own decision (2026-12-21).
// Switching back takes the same tap and nothing more.
//
// The `start` row ("Start Jarvis without Discord", lib/start-switch.mjs), before "on": what stops it
// (`start.stops()`) refuses it before Face ID and again with the answer, and that module once more at the
// write. What is only not ready (`start.cards()`) is shown and sent back as above. "Off" asks nothing.
//
// Each change is one log line and one line in the Feed (`tell`). The Discord row's change is
// also one event for the lead: the switch watch's own, asked for at once through `onDiscord`.
// For the other rows `event(fields)` is the place for the lead's event (lib/switches.mjs has
// its fixed words, switchEventText); only lib/events.mjs may store one, and until it has a
// maker for these the server gives none, so nothing is made (NEXT §189). Nothing here is
// awaited by the answer.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { verdictOriginProblem } from './approvals.mjs';
import { oneLine } from './chat-events.mjs';
import { SWITCH_ROWS, DISCORD_ROW, START_ROW, SET_WORDS, rowOf, isValue, switchLine } from './switches.mjs';
import { STOPS, START_WORDS, knowingOf } from './start-switch.mjs';

const BASE = '/api/switches';
export const SWITCH_ROUTES = Object.freeze([BASE, `${BASE}/challenge`, `${BASE}/set`]);
const NO_STORE = { 'Cache-Control': 'no-store' };
const BODY_MAX = 8192;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// What may not be ready before the feeds leave Discord, in the order the page says them.
export const READY_ITEMS = Object.freeze(['backup', 'counted']);
export const SWITCH_ROUTE_WORDS = Object.freeze({
  approver: 'Only an approver device can change a switch.',
  same: 'This switch is already set that way.',
  ready: 'What is ready changed since this page last looked, so nothing was done. Read it again, then choose.'
});

// What a Face ID answer is for: nothing else can use it.
export const purposeOf = (row, from, value, knowing = []) => `switch:${row}:${from}>${value}${knowing.length ? `:${knowing.join('+')}` : ''}`;

// The kind of device, by the page it asks from (for the lead's line only). An iPad's browser
// calls itself a Mac, and only the page can tell the two apart: it says `touch: true` when its
// screen takes a finger, which no Mac's does. Without that word it is one or the other.
export const kindOf = (req, body = {}) => {
  const ua = String(req.headers?.['user-agent'] ?? '');
  if (/\biPad\b/.test(ua)) return 'iPad';
  if (/\biPhone\b/.test(ua)) return 'iPhone';
  if (!/\bMacintosh\b/.test(ua)) return null;
  return body.touch === true ? 'iPad' : body.touch === false ? 'Mac' : null;
};

// `ready()`: `{ backup, counted }`, each true when it is in place (may be async; one that
// throws reads as nothing ready). `tell(line)` puts a line in the Feed; `event(fields)` makes
// the lead's event; `onDiscord()` has the Discord switch's watch look now. `start` is
// lib/start-switch.mjs's, without which its row is off and can't be turned on.
export function createSwitchRoutes({ switches, stepUp, devices, start = null, ready = async () => ({ backup: false, counted: false }), tell = () => {}, event = async () => ({ status: 'off' }), onDiscord = () => {}, log = console.log }) {
  const owns = path => path === BASE || path.startsWith(`${BASE}/`);

  function gate(req, { requireDevice, requireLogin, notifyHosts }, write) {
    if (typeof requireLogin !== 'function') throw new Error('the switch routes need the login check');
    requireLogin(req);
    if (write) guardWrite(req);
    if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key can\'t read or change a switch');
    const device = requireDevice(req);
    if (!write) return { device, origin: null };
    const problem = verdictOriginProblem(req.headers, notifyHosts);
    if (problem) throw new HttpError(403, problem.replace('a verdict', 'this'));
    return { device, origin: new URL(req.headers.origin).origin };
  }

  async function notReady() {
    let r = null;
    try { r = await ready(); } catch { r = null; }
    return READY_ITEMS.filter(k => r?.[k] !== true);
  }

  async function view(device) {
    // Side by side: one that hangs is waited for once, and not after the other.
    const [left, begin] = await Promise.all([notReady(), start !== null && rowOf(START_ROW) !== null ? start.view() : null]);
    const all = switches.read();
    return {
      store: all.store,
      approver: device.approver === true,
      passkey: stepUp.has(device.id),
      rows: SWITCH_ROWS.map(r => { const s = all.rows[r.id]; return { id: r.id, value: s.value, from: s.from, at: s.at, by: s.by, odd: s.odd !== null, can: s.can }; }),
      notReady: left,
      ...(begin === null ? {} : { start: begin })
    };
  }

  // The change a request names, checked against the list and against now. Throws the refusal.
  async function asked(body) {
    const row = rowOf(body.row);
    if (row === null) throw new HttpError(400, SET_WORDS.row);
    if (!isValue(row, body.value)) throw new HttpError(400, SET_WORDS.value);
    if (!isValue(row, body.from)) throw new HttpError(400, SET_WORDS.value);
    const now = switches.read().rows[row.id];
    if (!now.can) throw new HttpError(409, SET_WORDS.unavailable);
    if (now.value !== body.from) throw new HttpError(409, SET_WORDS.stale);
    if (body.value === body.from) throw new HttpError(409, SWITCH_ROUTE_WORDS.same);
    let knowing = [];
    const without = row.id === START_ROW && body.value === 'on';
    if (without) {
      if (start === null) throw new HttpError(409, SET_WORDS.unavailable);
      if (now.odd !== null) throw new HttpError(409, START_WORDS.odd);
      const [stop] = await start.stops();
      if (stop !== undefined) throw new HttpError(409, STOPS[stop]);
    }
    if (without || (row.id === DISCORD_ROW && body.value === 'jarvisos')) {
      knowing = without ? knowingOf(await start.cards()) : await notReady();
      const said = Array.isArray(body.knowing) ? body.knowing : [];
      if (said.length !== knowing.length || said.some((k, i) => k !== knowing[i])) throw new HttpError(409, SWITCH_ROUTE_WORDS.ready);
    }
    return { row, from: body.from, value: body.value, knowing };
  }

  const later = fn => { Promise.resolve().then(fn).catch(() => {}); };

  async function handle(req, res, path, ctx) {
    if (path === BASE) {
      if (req.method !== 'GET') throw new HttpError(405, 'GET only');
      const { device } = gate(req, ctx, false);
      return json(res, 200, await view(device), NO_STORE);
    }
    if (!SWITCH_ROUTES.includes(path)) throw new HttpError(404, 'not found');
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const { device, origin } = gate(req, ctx, true);
    if (device.approver !== true) throw new HttpError(403, SWITCH_ROUTE_WORDS.approver);
    const raw = await readBody(req, BODY_MAX);
    const body = isObject(raw) ? raw : {};
    const want = await asked(body);
    const purpose = purposeOf(want.row.id, want.from, want.value, want.knowing);

    if (path === `${BASE}/challenge`) {
      const r = stepUp.challenge(device.id, purpose, origin);
      if (!r.ok) throw new HttpError(r.status, r.error);
      return json(res, 200, { publicKey: r.publicKey }, NO_STORE);
    }

    // set
    const v = await stepUp.verifyAssertion(device.id, purpose, body, origin);
    if (!v.ok) {
      log(oneLine(`switches: a change of ${want.row.id} from ${device.name} did not go through (${v.error})`));
      throw new HttpError(v.status, v.error);
    }
    // Revoked, or no longer an approver, while Face ID was up: nothing changes.
    if (!devices.list().some(d => d.id === device.id && !d.revokedAt && d.approver)) throw new HttpError(403, SWITCH_ROUTE_WORDS.approver);
    const r = await switches.set(want.row.id, want.value, { from: want.from, by: device.name, device: device.id });
    if (!r.ok) {
      log(oneLine(`switches: a change of ${want.row.id} from ${device.name} did not go through (${r.code})`));
      throw new HttpError(r.status, r.error);
    }
    if (r.changed) {
      log(oneLine(`switches: ${device.name} set ${want.row.id} to ${want.value} (it was ${r.was}), with Face ID${want.knowing.length ? `, knowing what was not ready (${want.knowing.join(', ')})` : ''}`));
      const line = switchLine({ id: want.row.id, was: r.was, value: want.value, device: device.name, at: r.at });
      later(() => tell(line));
      if (want.row.id === DISCORD_ROW) later(() => onDiscord());
      else later(async () => { const e = await event({ id: want.row.id, was: r.was, value: want.value, kind: kindOf(req, body), deviceId: device.id, at: r.at }); if (e?.status !== 'made' && e?.status !== 'off') log(`switches: no event for the lead about ${want.row.id} (${e?.status ?? 'none'})`); });
    }
    return json(res, 200, await view(device), NO_STORE);
  }

  return { owns, handle };
}
