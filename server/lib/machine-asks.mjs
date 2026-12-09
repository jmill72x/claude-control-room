// What this Mac may only ask for (board 14c24c04; Ultron's 12-08 M1 on pairing).
//
// The admin socket is 0600, which keeps other users out and nobody else: every process
// that runs as this user can reach it, and `bin/chat-pair`'s terminal check lives in
// the tool, not in the socket. So the two things the socket used to grant by itself
// are now asked, not done:
//
//   approver-on     `chat-pair approver <device> on`: the mark that lets a device Allow
//   shortcut-code   `chat-pair shortcut-code <name>`: the code for a key that sends
//                   messages as the owner
//
// The socket's call opens an *ask*. Every paired device's Chat tab shows it as a card
// (the status carries it), and an approver device that holds a confirmed Face ID
// passkey answers it: a challenge issued for that device and that ask
// ("machine-ask:<id>", lib/stepup.mjs, the step-up a Stop and a Jarvis restart use),
// the browser's Face ID sheet, and the signed answer. Only then does the server do
// what was asked. The caller on the socket waits with a ticket it alone was given, and
// reads the outcome with it, once (a Shortcut code never goes to another caller).
//
//   POST /api/machine-ask/<id>/challenge   a Face ID challenge for that ask
//   POST /api/machine-ask/<id>/confirm     the Face ID answer; the ask is done
//   POST /api/machine-ask/<id>/refuse      an approver device says no
//
// Each route: the owner's login, the write guard, no Authorization header (a Shortcut
// key confirms nothing), a paired device by its cookie, the page's own https Origin
// and same-origin fetch, and an approver device. The card and the terminal both show
// a 4-letter check word, so the ask confirmed is the one typed.
//
// One ask waits at a time, for ASK_TTL_MS; a second is refused, never put in its
// place, so a card can't change under a thumb. At most ASKS_PER_WINDOW open in
// ASK_WINDOW_MS (each is alerted). When no approver holds a passkey there is nobody to
// ask: the approver mark then works from the socket as it did (the first approver, and
// the way back when Face ID is gone from every device), and a Shortcut code is refused
// (a paired device's page makes one; the socket alone never does).
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { verdictOriginProblem } from './approvals.mjs';
import { newCode } from './chat-devices.mjs';

export const ASK_TTL_MS = 5 * 60e3;
// How long a settled ask's outcome waits for the caller that holds its ticket.
export const ASK_KEEP_MS = 2 * 60e3;
export const ASKS_PER_WINDOW = 6;
export const ASK_WINDOW_MS = 10 * 60e3;
export const ASK_KINDS = Object.freeze(['approver-on', 'shortcut-code']);
export const purposeOf = id => `machine-ask:${id}`;
export const NO_HOLDER = 'no approver device has Face ID set up, so nothing can confirm this: set it up on an approver device first (its page: Restart Jarvis or Stop, Set up Face ID; then bin/chat-pair passkey <CODE> at the terminal)';
const ROUTE = /^\/api\/machine-ask\/([a-f0-9]{16})\/(challenge|confirm|refuse)$/;
const NO_STORE = { 'Cache-Control': 'no-store' };
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const sha = v => createHash('sha256').update(String(v)).digest();
const sameHash = (a, b) => a.length === b.length && timingSafeEqual(a, b);

// `stepUp` is lib/stepup.mjs's, `devices` the device store. `setTimer(fn, ms)` runs the
// expiry (unref'd, so it never keeps the process up); a test passes its own.
export function createMachineAsks({ stepUp, devices, now = () => Date.now(), onEvent = () => {}, log = console.log, setTimer = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; } }) {
  let ask = null;   // { id, ticketSha, kind, check, at, state, device, name, run, result, error, status, by, settledAt }
  let opened = [];  // when each ask opened, the last window
  const listeners = new Set();
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };
  const tell = () => { for (const fn of listeners) { try { fn(); } catch { /* a listener's own trouble */ } } };

  // The approver devices that can answer: active, marked, with a confirmed passkey.
  const holders = () => devices.list().filter(d => !d.revokedAt && d.approver === true && stepUp.has(d.id)).map(d => ({ id: d.id, name: d.name }));
  const needed = () => holders().length > 0;
  const isApprover = id => devices.list().some(d => d.id === id && !d.revokedAt && d.approver === true);

  // An ask ends once: its outcome, who or what ended it, and one log line through the events.
  function settle(a, state, { result = null, error = null, status = null, by = null } = {}) {
    a.state = state;
    a.result = result;
    a.error = error;
    a.status = status;
    a.by = by;
    a.settledAt = now();
    a.run = null;
    onEvent({ kind: 'machine-ask-ended', what: a.kind, outcome: state, device: a.device, name: a.name, by, error });
    tell();
  }
  // Time's work, before anything reads the ask: a waiting one expires, a settled one
  // nobody collected is forgotten.
  function sweep(at) {
    if (!ask) return;
    if (ask.state === 'waiting' && at - ask.at >= ASK_TTL_MS) settle(ask, 'expired');
    if (ask && ask.settledAt !== null && at - ask.settledAt >= ASK_KEEP_MS) ask = null;
  }
  const waiting = id => { sweep(now()); return ask && ask.state === 'waiting' && (id === undefined || ask.id === id) ? ask : null; };

  // From the admin socket: open an ask. `run({ by })` does it once Face ID passed, and
  // answers the store's `{ ok, … }`; `device` ({ id, name }) or `name` is what the card says.
  function open({ kind, device = null, name = null, run }) {
    if (!ASK_KINDS.includes(kind) || typeof run !== 'function') throw new Error('a machine ask needs its kind and what to run');
    const at = now();
    sweep(at);
    const who = holders();
    if (who.length === 0) return { ok: false, status: 409, noHolder: true, error: NO_HOLDER };
    if (ask && (ask.state === 'waiting' || ask.state === 'running')) {
      return { ok: false, status: 409, error: `another ask from this Mac is waiting for Face ID until ${new Date(ask.at + ASK_TTL_MS).toISOString()}: answer or refuse it on an approver device's Chat tab, or wait` };
    }
    opened = opened.filter(t => at - t < ASK_WINDOW_MS);
    if (opened.length >= ASKS_PER_WINDOW) return { ok: false, status: 429, error: `this Mac asked for Face ID ${ASKS_PER_WINDOW} times in ${Math.round(ASK_WINDOW_MS / 60e3)} minutes; wait a little` };
    opened.push(at);
    const ticket = randomBytes(32).toString('base64url');
    const made = { id: randomBytes(8).toString('hex'), ticketSha: sha(ticket), kind, check: newCode().slice(0, 4), at, state: 'waiting', device: device ? { id: device.id, name: device.name } : null, name, run, result: null, error: null, status: null, by: null, settledAt: null };
    ask = made;
    // The sweep goes by the clock, so this timer firing late on a later ask ends nothing early.
    setTimer(() => sweep(now()), ASK_TTL_MS + 50);
    onEvent({ kind: 'machine-ask', what: kind, device: made.device, name });
    tell();
    return { ok: true, id: made.id, ticket, check: made.check, expiresAt: at + ASK_TTL_MS, confirmOn: who.map(d => d.name) };
  }

  // For the page's status: the waiting ask in typed fields, or null. Never the ticket.
  // `left` is how many ms it still waits as this status is made: the page counts down
  // from when it got the status, so a device whose clock is off shows the right time.
  const view = () => { const a = waiting(); return a ? { id: a.id, kind: a.kind, check: a.check, left: a.at + ASK_TTL_MS - now(), device: a.device?.name ?? null, name: a.name ?? null } : null; };

  // For the caller that holds the ticket: where its ask stands. A settled ask is handed
  // over once and forgotten.
  function outcome(id, ticket) {
    sweep(now());
    if (!ask || typeof id !== 'string' || typeof ticket !== 'string' || ask.id !== id || !sameHash(sha(ticket), ask.ticketSha)) return { ok: false, status: 404, error: 'no such ask (it may have ended more than two minutes ago)' };
    if (ask.state === 'waiting' || ask.state === 'running') return { ok: true, state: 'waiting', expiresAt: ask.at + ASK_TTL_MS };
    const a = ask;
    ask = null;
    return { ok: true, state: a.state, result: a.result, error: a.error, status: a.status, by: a.by };
  }
  // The caller gives up (Ctrl-C at the terminal): the card goes.
  function cancel(id, ticket) {
    sweep(now());
    if (!ask || typeof id !== 'string' || typeof ticket !== 'string' || ask.id !== id || !sameHash(sha(ticket), ask.ticketSha)) return { ok: false, status: 404, error: 'no such ask' };
    if (ask.state !== 'waiting') return { ok: false, status: 409, error: 'that ask is no longer waiting' };
    settle(ask, 'cancelled');
    ask = null;
    return { ok: true };
  }

  // ---- the page's side ----
  const owns = path => path.startsWith('/api/machine-ask/');

  // The checks each route shares, in the stop routes' order (lib/agent-stop.mjs).
  function gate(req, { requireDevice, requireLogin, notifyHosts }) {
    if (typeof requireLogin !== 'function') throw new Error('the machine-ask routes need the login check');
    requireLogin(req);
    guardWrite(req);
    if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key can never confirm an ask');
    const device = requireDevice(req);
    const problem = verdictOriginProblem(req.headers, notifyHosts);
    if (problem) throw new HttpError(403, problem.replace('a verdict', 'this'));
    if (device.approver !== true) throw new HttpError(403, 'only an approver device can answer what this Mac asks');
    return { device, origin: new URL(req.headers.origin).origin };
  }
  const GONE = 'that ask is no longer waiting (answered, refused or timed out)';

  async function handle(req, res, path, ctx) {
    const m = ROUTE.exec(path);
    if (req.method !== 'POST' || !m) throw new HttpError(404, 'not found');
    const [, id, step] = m;
    const { device, origin } = gate(req, ctx);
    if (!waiting(id)) throw new HttpError(404, GONE);
    if (step === 'refuse') {
      const a = waiting(id);
      log(`machine-ask: ${device.name} refused what this Mac asked (${a.kind})`);
      settle(a, 'refused', { by: device.name });
      return json(res, 200, { ok: true }, NO_STORE);
    }
    if (step === 'challenge') {
      const r = stepUp.challenge(device.id, purposeOf(id), origin);
      if (!r.ok) throw new HttpError(r.status, r.error);
      return json(res, 200, { publicKey: r.publicKey }, NO_STORE);
    }
    const body = await readBody(req);
    const done = await serial(async () => {
      const v = await stepUp.verifyAssertion(device.id, purposeOf(id), isObject(body) ? body : null, origin);
      if (!v.ok) { log(`machine-ask: a Face ID answer from ${device.name} was refused (${v.error})`); return v; }
      // Looked up again after the Face ID wait: the ask may have ended, the mark gone.
      const a = waiting(id);
      if (!a) return { ok: false, status: 404, error: GONE };
      if (!isApprover(device.id)) return { ok: false, status: 403, error: 'only an approver device can answer what this Mac asks' };
      a.state = 'running';
      const { run } = a;
      let r;
      try { r = await run({ by: device.name }); } catch (err) { r = { ok: false, status: 500, error: 'the server could not do it' }; log(`machine-ask: what was asked failed (${err?.code ?? err?.name ?? 'error'})`); }
      if (!isObject(r) || r.ok !== true) {
        settle(a, 'failed', { by: device.name, error: typeof r?.error === 'string' ? r.error : 'the server could not do it', status: Number.isInteger(r?.status) ? r.status : 500 });
        return { ok: false, status: 409, error: `Face ID passed, but it could not be done: ${a.error}` };
      }
      settle(a, 'done', { by: device.name, result: r });
      return { ok: true };
    });
    if (!done.ok) throw new HttpError(done.status, done.error);
    return json(res, 200, { ok: true }, NO_STORE);
  }

  return { holders, needed, open, view, outcome, cancel, owns, handle, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); } };
}
