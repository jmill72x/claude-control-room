// "If JarvisOS is down" in Chat's settings ("single pane" build 29; NEXT §183): the lead's
// backup topic on ntfy, set up and tested from the owner's phone (lib/backup-topic.mjs), and
// "Count this iPhone".
//
//   GET  /api/backup-alerts            what is set up and what is counted; never the topic
//   POST /api/backup-alerts/challenge  { do: 'make' | 'show' | 'replace', version? }: a Face ID challenge
//   POST /api/backup-alerts/make       the Face ID answer; a new topic, when there is none
//   POST /api/backup-alerts/show       the Face ID answer; the topic there is
//   POST /api/backup-alerts/replace    the Face ID answer and { version }; a new one in its place
//   POST /api/backup-alerts/test       a test in fixed words, by ntfy
//   POST /api/backup-alerts/answer     { id, arrived }: whether that test reached him
//   POST /api/backup-alerts/count      { on }: whether this iPhone is counted
//
// Every write: the owner's login, the write guard, no Shortcut key, a paired device by its
// cookie, the page's own https origin and an approver device, as for a Stop
// (lib/agent-stop.mjs). The three that answer with the topic also take Face ID, for a
// challenge made for that device and that one act, and a replace for the very version the
// page showed. The topic is in the body of those three answers alone (no-store), so it
// is never in a path, a query or a header.
//
// Only an iPhone can be counted, by the page it asks from: an iPad at home that takes a
// push must not stand in for the phone in his pocket. Safari on an iPad calls itself a Mac or
// an iPad, never an iPhone. It takes no Face ID: it shows nothing, it can be undone, and
// what may ask for it can answer an approval card already.
//
// Log lines name the device and the act, or a fixed code of what went wrong.
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { verdictOriginProblem } from './approvals.mjs';

const BASE = '/api/backup-alerts';
export const BACKUP_ROUTES = Object.freeze([BASE, ...['challenge', 'make', 'show', 'replace', 'test', 'answer', 'count'].map(w => `${BASE}/${w}`)]);
const NO_STORE = { 'Cache-Control': 'no-store' };
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isVersion = v => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v);

export const isIphone = req => {
  const ua = String(req.headers?.['user-agent'] ?? '');
  return /\biPhone\b/.test(ua) && !/\biPad\b/.test(ua);
};
export const COUNT_WORDS = Object.freeze({
  iphone: 'Only an iPhone can be counted. An iPad at home must not stand in for the phone you carry.',
  push: 'Turn on notifications on this iPhone first. Then count it.',
  notSaved: 'That could not be saved on the Mac mini, so nothing changed. Try again.'
});
// What a Face ID answer is for: nothing else can use it.
export const purposeOf = (act, version = null) => `backup-alerts:${act}${act === 'replace' ? `:${version}` : ''}`;

// `configured`: the ids config's `push.countedDevices` lists, which count beside the marked ones.
export function createBackupRoutes({ topic, stepUp, devices, configured = [], log = console.log }) {
  const owns = path => path === BASE || path.startsWith(`${BASE}/`);

  function gate(req, { requireDevice, requireLogin, notifyHosts }, write) {
    if (typeof requireLogin !== 'function') throw new Error('the backup alert routes need the login check');
    requireLogin(req);
    if (write) guardWrite(req);
    if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key can\'t use backup alerts');
    const device = requireDevice(req);
    if (!write) return { device, origin: null };
    const problem = verdictOriginProblem(req.headers, notifyHosts);
    if (problem) throw new HttpError(403, problem.replace('a verdict', 'this'));
    if (device.approver !== true) throw new HttpError(403, 'only an approver device can change backup alerts');
    return { device, origin: new URL(req.headers.origin).origin };
  }

  const counted = () => {
    const ids = new Set([...configured, ...devices.countedIds()]);
    return devices.list().filter(d => !d.revokedAt && ids.has(d.id));
  };
  async function view(req, device) {
    const list = counted();
    return {
      ...await topic.status(),
      approver: device.approver === true, passkey: stepUp.has(device.id),
      device: { iphone: isIphone(req), push: devices.hasPush(device.id), counted: list.some(d => d.id === device.id), fixed: configured.includes(device.id) },
      // The other devices that count, by the names the settings list shows.
      others: list.filter(d => d.id !== device.id).map(d => ({ name: d.name, push: d.push }))
    };
  }

  // A refusal as an answer, with one log line: the act, the device and the fixed code.
  function refused(what, device, r) {
    log(`backup alerts: ${what} from ${device.name} did not go through (${r.code ?? r.status})`);
    throw new HttpError(r.status, r.error);
  }

  async function handle(req, res, path, ctx) {
    if (path === BASE) {
      if (req.method !== 'GET') throw new HttpError(405, 'GET only');
      const { device } = gate(req, ctx, false);
      return json(res, 200, await view(req, device), NO_STORE);
    }
    if (!BACKUP_ROUTES.includes(path)) throw new HttpError(404, 'not found');
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const { device, origin } = gate(req, ctx, true);
    const raw = await readBody(req);
    const body = isObject(raw) ? raw : {};
    const act = path.slice(BASE.length + 1);

    if (act === 'challenge') {
      if (!['make', 'show', 'replace'].includes(body.do)) throw new HttpError(400, 'do must be make, show or replace');
      if (body.do === 'replace' && !isVersion(body.version)) throw new HttpError(400, 'replace needs the version the page showed');
      const r = stepUp.challenge(device.id, purposeOf(body.do, body.version), origin);
      if (!r.ok) throw new HttpError(r.status, r.error);
      return json(res, 200, { publicKey: r.publicKey }, NO_STORE);
    }
    if (act === 'make' || act === 'show' || act === 'replace') {
      if (act === 'replace' && !isVersion(body.version)) throw new HttpError(400, 'replace needs the version the page showed');
      const v = await stepUp.verifyAssertion(device.id, purposeOf(act, body.version), body, origin);
      if (!v.ok) refused(act, device, { ...v, code: v.error });
      const r = act === 'replace' ? await topic.replace(body.version) : await topic[act]();
      if (!r.ok) refused(act, device, r);
      // Revoked, or no longer an approver, while the Keychain was asked: nothing is shown.
      if (!devices.list().some(d => d.id === device.id && !d.revokedAt && d.approver)) throw new HttpError(403, 'only an approver device can change backup alerts');
      log(`backup alerts: ${device.name} ${{ make: 'made the private name', show: 'was shown the private name', replace: 'replaced the private name' }[act]}, with Face ID`);
      return json(res, 200, { topic: r.topic }, NO_STORE);
    }
    if (act === 'test') {
      const r = await topic.test();
      if (!r.ok) refused('a test', device, r);
      log(`backup alerts: ${device.name} sent a test; ntfy took it`);
      return json(res, 200, { test: r.test }, NO_STORE);
    }
    if (act === 'answer') {
      if (typeof body.arrived !== 'boolean') throw new HttpError(400, 'arrived must be true or false');
      const r = await topic.answer(body.id, body.arrived);
      if (!r.ok) refused('an answer about the test', device, r);
      log(`backup alerts: ${device.name} says the test ${body.arrived ? 'arrived: proven' : 'did not arrive: not proven'}`);
      return json(res, 200, { provenAt: r.provenAt }, NO_STORE);
    }
    // count
    if (typeof body.on !== 'boolean') throw new HttpError(400, 'on must be true or false');
    if (body.on && !isIphone(req)) throw new HttpError(403, COUNT_WORDS.iphone);
    if (body.on && !devices.hasPush(device.id)) throw new HttpError(409, COUNT_WORDS.push);
    let r;
    try { r = await devices.setCounted(device.id, body.on); } catch (err) { r = { status: 507, error: COUNT_WORDS.notSaved, code: String(err?.code ?? 'not written') }; }
    if (!r.ok) refused('a count', device, r);
    if (r.changed) log(`backup alerts: ${device.name} is ${body.on ? 'counted now' : 'no longer counted'} (${counted().length} counted in all)`);
    return json(res, 200, { counted: counted().some(d => d.id === device.id) }, NO_STORE);
  }

  return { owns, handle };
}
