// "Check this iPhone" in Chat's settings ("single pane" build 30; NEXT §186): the three requests
// the page's check makes of its own. Everything else it does is look (web/src/lib/orbit/
// device-check.js), and while it runs the page refuses every other write.
//
//   GET  /api/device-check/redirect  a redirect, which the page asks for in a way that makes the
//                                    browser throw its own error for a failed request
//   POST /api/device-check/push      one test notification to the device that asks, in fixed words
//   POST /api/device-check/report    what it measured: ids, whole numbers and keys from fixed lists
//
// Every one: the owner's login, a paired device by its cookie and no Shortcut key; the two writes
// also the write guard and the page's own https origin, as for the backup alerts
// (lib/backup-routes.mjs). No approver mark: a device may measure itself.
//
// Neither write touches anything of his. The test notification goes to that one device, in words
// of its own, with a tag of its own, and is told to nobody as an alert that landed: it can't stand
// in for an approval's or an alert's, move the badge, or start a re-send (lib/chat-push.mjs,
// checkPush). The report becomes one event for the lead (lib/events.mjs, deviceCheck), under caps
// of its own; nothing else is written.
//
// Log lines name the device and a count, never a check's finding.
import { createHash, randomBytes } from 'node:crypto';
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { verdictOriginProblem } from './approvals.mjs';
import { checkReport } from './device-check-text.mjs';

const BASE = '/api/device-check';
export const DEVICE_CHECK_ROUTES = Object.freeze(['redirect', 'push', 'report'].map(w => `${BASE}/${w}`));
export const REPORT_MAX = 4096;
export const PUSH_GAP_MS = 15e3;
export const PUSH_HOURLY = 6;
export const PUSH_DAILY = 20;
const HOUR = 3600e3, DAY = 24 * HOUR;
const TOLD_MAX = 50;
const NO_STORE = { 'Cache-Control': 'no-store' };
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export const CHECK_WORDS = Object.freeze({
  off: 'Notifications are not switched on on the Mac mini.',
  none: 'This device has no notifications turned on.',
  often: 'That is enough test notifications for now. Try again later.',
  failed: 'The test notification could not be sent.',
  report: 'That is not a report this server knows. The page may be newer than the server.',
  held: 'Jarvis has had enough of these for now. Try again later.',
  muted: 'Messages to Jarvis from the server are switched off.',
  lost: 'That could not be passed on to Jarvis. Try again.'
});

// `push()` is the push service and `events()` the events, or null while there is none.
export function createDeviceChecks({ push = () => null, events = () => null, now = () => Date.now(), newRef = () => randomBytes(8).toString('hex'), log = console.log }) {
  const owns = path => path === BASE || path.startsWith(`${BASE}/`);
  const sent = new Map();   // device id -> times of its test notifications
  const told = new Set();   // hashes of the reports the lead has, so one sent twice is one event

  function gate(req, { requireDevice, requireLogin, notifyHosts }, write) {
    if (typeof requireLogin !== 'function') throw new Error('the device check routes need the login check');
    requireLogin(req);
    if (write) guardWrite(req);
    if (req.headers?.authorization !== undefined) throw new HttpError(403, "a Shortcut key can't check a device");
    const device = requireDevice(req);
    if (!write) return device;
    const problem = verdictOriginProblem(req.headers, notifyHosts);
    if (problem) throw new HttpError(403, problem.replace('a verdict', 'this'));
    return device;
  }

  async function test(device) {
    const service = push();
    // Never a 502, 503 or 504 here: those are what a proxy says while this server is away, and the
    // page reads them as "not finished" (check-run.js).
    if (service?.on?.() !== true) throw new HttpError(409, CHECK_WORDS.off);
    const at = now();
    const mine = (sent.get(device.id) ?? []).filter(t => at - t < DAY);
    if (mine.length >= PUSH_DAILY || mine.filter(t => at - t < HOUR).length >= PUSH_HOURLY || mine.some(t => at - t < PUSH_GAP_MS)) throw new HttpError(429, CHECK_WORDS.often);
    // Counted before it goes, so two taps at once can't both pass.
    sent.set(device.id, [...mine, at]);
    const ref = newRef();
    const { outcome } = await service.checkPush(device.id, ref);
    if (outcome === 'none') throw new HttpError(409, CHECK_WORDS.none);
    if (outcome !== 'sent') throw new HttpError(409, CHECK_WORDS.failed);
    log(`device check: a test notification went to ${device.name}`);
    return { ref };
  }

  async function report(device, body, userAgent) {
    const r = checkReport(body);
    if (r === null) throw new HttpError(400, CHECK_WORDS.report);
    // The very same report again is one event. Another result under the same run is not that one:
    // "told" is said only of what the lead got.
    const key = createHash('sha256').update(JSON.stringify([device.id, r])).digest('hex');
    if (told.has(key)) return { told: true };
    const service = events();
    const { status } = service ? await service.deviceCheck(body, userAgent) : { status: 'off' };
    if (status === 'held') throw new HttpError(429, CHECK_WORDS.held);
    if (status === 'off') throw new HttpError(503, CHECK_WORDS.muted);
    if (status !== 'made') throw new HttpError(507, CHECK_WORDS.lost);
    told.add(key);
    if (told.size > TOLD_MAX) told.delete(told.values().next().value);
    const by = kind => r.checks.filter(c => c.s === kind).length;
    log(`device check: ${device.name} measured ${by('ok') + by('bad')} of ${r.checks.length} checks, ${by('bad')} not right, ${by('not')} not finished; the lead was told`);
    return { told: true };
  }

  async function handle(req, res, path, ctx) {
    if (!DEVICE_CHECK_ROUTES.includes(path)) throw new HttpError(404, 'not found');
    if (path === `${BASE}/redirect`) {
      if (req.method !== 'GET') throw new HttpError(405, 'GET only');
      gate(req, ctx, false);
      res.writeHead(302, { ...NO_STORE, Location: '/' });
      res.end();
      return undefined;
    }
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const device = gate(req, ctx, true);
    const body = await readBody(req, REPORT_MAX);
    if (path === `${BASE}/report`) return json(res, 200, await report(device, body, req.headers['user-agent']), NO_STORE);
    if (!isObject(body) || Object.keys(body).length > 0) throw new HttpError(400, 'a test notification takes no fields');
    return json(res, 200, await test(device), NO_STORE);
  }

  return { owns, handle };
}
