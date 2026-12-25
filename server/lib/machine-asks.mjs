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
// place, so a card can't change under a thumb. Refuse needs no Face ID, so a refusal
// must not make room for a swap either (Ultron's 12-09 M1: a process holding an approver
// device's cookie refuses the real ask and opens its own, and the thumb comes down
// again): after a refusal, or an ask taken back because its device went, nothing new
// opens for ASK_REFUSED_WAIT_MS, and the next ask's card and terminal say how the last
// one ended (`after`, for ASK_AFTER_NOTE_MS). The same holds for the two other ends a
// program on this Mac can bring about with no cookie at all (Ultron's 12-09 medium, board
// d047203e): a cancel, since `bin/chat-pair` cancels its own ask on a signal and any
// process of this user may signal it; and a restart of this service, which forgets
// every end (the wait is seeded as the asks are made, so nothing opens for the first
// ASK_REFUSED_WAIT_MS of a run and the first card says the server restarted). An ask that
// timed out is said on the next card too, with no wait: nothing can bring one about in
// less than ASK_TTL_MS. An ask Face ID answered (done, or failed) leaves no note.
// That note is of the LAST end, so a later end takes its place. A refusal on a device,
// or a taking back, is the one end that names who made it, and must not be re-worded by
// whatever comes after (a cancel, a restart) or cleared by a card that was confirmed: the
// last of those is kept apart (`named`, with `after` on each ask) and said for its own
// ASK_AFTER_NOTE_MS, across a restart too (Ultron's low on the ask hold, board 66782e2b).
// The page's part is in web/src/orbit/MachineAsk.jsx: a new card is a new component, and
// its Confirm waits.
// At most ASKS_PER_WINDOW open in ASK_WINDOW_MS (each is alerted), and of those at most
// ASKS_PER_OPENER from one opener (this Mac's socket, or one paired device's page;
// ASKS_PER_NON_APPROVER from a page whose device is no approver, which can open only the
// last holder's revoke and can refuse nothing), so no one opener uses the others' room
// (Ultron's 12-09 low). When no approver holds a passkey there is nobody to
// ask: the approver mark then works from the socket as it did (the first approver, and
// the way back when Face ID is gone from every device), and a Shortcut code is refused
// (a paired device's page makes one; the socket alone never does).
//
// That no-holder state is the socket's old reach, so the ways into and around it are
// asks too (boards 0a4fdfbb and 5cf02159, Ultron's 12-08 mediums):
//
//   passkey-new      an approver device made a passkey (its Stop or Restart Jarvis sheet)
//   passkey-replace  a device that holds one made another in its place
//                    Both from a device's page (`from` names it), once any holder
//                    exists: a holder's Face ID confirms it, never the socket's code
//                    (lib/stepup.mjs, confirmMade). A replacement can be confirmed by
//                    the device's own old passkey, which counts until the new one does.
//   approver-off     `chat-pair approver <device> off`, and
//   revoke           a paired page's Revoke, each only when the device is the LAST
//                    holder (`takeAway`): its passkey goes with the mark or the revoke,
//                    so its own Face ID confirms it. Every other off or revoke is done
//                    at once, as before: a dead or lost holder is revoked from any
//                    paired page while another holder stays.
//
// A holder that is lost while it is the last one can confirm nothing: that is the
// break-glass in the README ("When no device can confirm"), at the Mac, server stopped.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { verdictOriginProblem } from './approvals.mjs';
import { newCode, cleanName } from './chat-devices.mjs';

export const ASK_TTL_MS = 5 * 60e3;
// How long a settled ask's outcome waits for the caller that holds its ticket.
export const ASK_KEEP_MS = 2 * 60e3;
export const ASKS_PER_WINDOW = 6;
export const ASK_WINDOW_MS = 10 * 60e3;
export const ASKS_PER_OPENER = 3;
export const ASKS_PER_NON_APPROVER = 1;
// After a refusal nothing new opens for this long, and the next ask says so for that long.
export const ASK_REFUSED_WAIT_MS = 30e3;
export const ASK_AFTER_NOTE_MS = 10 * 60e3;
// The ends no Face ID made. After each of them the next ask says how the last one ended;
// after those something can bring about at will (a cookie's refusal or revoke, a signal
// to the terminal's chat-pair, a restart of this service) nothing new opens for
// ASK_REFUSED_WAIT_MS either. `restarted` is no ask's end: it is what the asks know of
// the last one as a run begins.
export const HELD_AFTER = Object.freeze(['refused', 'withdrawn', 'cancelled', 'restarted']);
export const NOTED_AFTER = Object.freeze([...HELD_AFTER, 'expired']);
// The ends a named device made: a refusal on a device, and a taking back because a device
// went. The last of them is kept apart from the last end (`named`, below).
export const NAMED_ENDS = Object.freeze(['refused', 'withdrawn']);
// What the wait's refusal says came before it, by how the last ask ended.
const HELD_WORDS = Object.freeze({
  refused: last => `the last card was refused on ${last.by}`,
  withdrawn: last => `the last card was taken back (${last.by ?? 'its device'} is no longer a paired approver)`,
  cancelled: () => 'the last card was cancelled at the Mac',
  restarted: () => 'the JarvisOS server restarted'
});
// What an answer to a card that has ended hears, by how it ended (the 404's words).
const ENDED_WORDS = Object.freeze({
  refused: last => `was refused on ${last.by}`,
  withdrawn: last => `was taken back (${last.by ?? 'its device'} is no longer a paired approver)`,
  cancelled: () => 'was cancelled at the Mac',
  expired: () => 'timed out',
  done: last => `was already confirmed on ${last.by}`,
  failed: last => `was confirmed on ${last.by}, but it could not be done`
});
export const WITHDRAWN = 'the device it was for is no longer a paired approver';
export const ASK_KINDS = Object.freeze(['approver-on', 'shortcut-code', 'approver-off', 'revoke', 'passkey-new', 'passkey-replace']);
export const purposeOf = id => `machine-ask:${id}`;
// An opened ask as its asker hears it (`open`'s answer): never the ticket, which goes
// beside it to the admin socket's caller alone. `after` is how the ask before it ended,
// when no Face ID ended it and that was not long ago: the terminal says it.
export const askFields = a => ({ id: a.id, check: a.check, expiresAt: a.expiresAt, confirmOn: a.confirmOn, after: a.after, named: a.named ?? null });
export const NO_HOLDER = 'no approver device has Face ID set up, so nothing can confirm this: set it up on an approver device first (its page: Restart Jarvis or Stop, Set up Face ID; then bin/chat-pair passkey <CODE> at the terminal)';
const ROUTE = /^\/api\/machine-ask\/([a-f0-9]{16})\/(challenge|confirm|refuse)$/;
const NO_STORE = { 'Cache-Control': 'no-store' };
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const sha = v => createHash('sha256').update(String(v)).digest();
const sameHash = (a, b) => a.length === b.length && timingSafeEqual(a, b);

// The last refusal or taking back as a run may take it from the one before (`named`), or
// null: one of NAMED_ENDS, with a time, less than ASK_AFTER_NOTE_MS ago. The file is this
// user's to write, so nothing in it is trusted further: a time ahead of this clock counts
// as now (the note never outlasts its ten minutes from here), and the device's name is
// cleaned as a pairing cleans one.
export function namedEndFrom(value, at) {
  if (!isObject(value) || !NAMED_ENDS.includes(value.outcome) || !Number.isFinite(value.at)) return null;
  const when = Math.min(value.at, at);
  if (at - when >= ASK_AFTER_NOTE_MS) return null;
  return { at: when, outcome: value.outcome, by: typeof value.by === 'string' ? cleanName(value.by) || null : null };
}
// Its file (server.mjs keeps it beside devices.json, 0600): read whole at a start, null
// for none or one that can't be read; written whole at each refusal or taking back.
export async function readNamedEnd(path, read = readFile) {
  try { return JSON.parse(await read(path, 'utf8')); } catch { return null; }
}
export async function writeNamedEnd(path, end) {
  const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  try {
    await writeFile(tmp, JSON.stringify({ at: end.at, outcome: end.outcome, by: end.by ?? null }), { mode: 0o600, flag: 'wx' });
    await rename(tmp, path);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

// `stepUp` is lib/stepup.mjs's, `devices` the device store. `setTimer(fn, ms)` runs the
// expiry (unref'd, so it never keeps the process up); a test passes its own.
//
// `named` is the last refusal or taking back the run before this one kept (`readNamedEnd`),
// or null; `saveNamed(end)` keeps this run's, and may be async (what it throws or rejects
// with is its caller's to log: server.mjs).
export function createMachineAsks({ stepUp, devices, now = () => Date.now(), onEvent = () => {}, log = console.log, named = null, saveNamed = () => {}, setTimer = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; } }) {
  let ask = null;   // { id, ticketSha, kind, check, at, state, device, name, from, run, ended, result, error, status, by, settledAt }
  let opened = [];  // { at, who } of each ask opened in the last window; `who` is the page's device id, null for the socket
  // How the last ask ended, whatever ended it: { id, at, outcome, by }. A run begins
  // knowing nothing of the one before it, and whoever can restart this service runs as
  // this user, so it begins as if a card had just been ended from outside (Ultron's 12-09
  // low): the wait, and the note on the first card. No file is kept for it.
  let lastEnd = { id: null, at: now(), outcome: 'restarted', by: null };
  // The last refusal or taking back, apart from `lastEnd` (Ultron's low on the ask hold, board 66782e2b): any later
  // end used to take its place there, so a cancel, a restart or a card Face ID answered
  // re-worded or cleared the note of a refusal. This one stays its ASK_AFTER_NOTE_MS
  // whatever ends in between, across a restart too (it is kept in a file, by the caller).
  let namedEnd = namedEndFrom(named, now());
  const listeners = new Set();
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };
  const tell = () => { for (const fn of listeners) { try { fn(); } catch { /* a listener's own trouble */ } } };

  // The approver devices that can answer: active, marked, with a confirmed passkey.
  const holders = () => devices.list().filter(d => !d.revokedAt && d.approver === true && stepUp.has(d.id)).map(d => ({ id: d.id, name: d.name }));
  const needed = () => holders().length > 0;
  const isApprover = id => devices.list().some(d => d.id === id && !d.revokedAt && d.approver === true);

  // An ask ends once: its outcome, who or what ended it, and one log line through the
  // events. `ended(outcome)` is the opener's own tidying (a set-up that was not confirmed
  // is dropped), called once.
  function settle(a, state, { result = null, error = null, status = null, by = null } = {}) {
    const { ended } = a;
    a.state = state;
    a.result = result;
    a.error = error;
    a.status = status;
    a.by = by;
    a.settledAt = now();
    a.run = null;
    a.ended = null;
    // Who answered it, or which device went: the next ask says so, and so does a late
    // answer to this one. A timeout counts from when the time ran out, not from the
    // sweep that found it.
    lastEnd = { id: a.id, at: state === 'expired' ? a.at + ASK_TTL_MS : a.settledAt, outcome: state, by: state === 'withdrawn' ? a.device?.name ?? null : by };
    if (NAMED_ENDS.includes(state)) {
      namedEnd = lastEnd;
      try { Promise.resolve(saveNamed({ at: namedEnd.at, outcome: namedEnd.outcome, by: namedEnd.by })).catch(() => {}); } catch { /* the keeper's own trouble */ }
    }
    try { ended?.(state); } catch { /* the opener's own trouble */ }
    onEvent({ kind: 'machine-ask-ended', what: a.kind, outcome: state, device: a.device, name: a.name, from: a.from?.name ?? null, by, error });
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

  // How the last ask ended, for the next one: `{ outcome, by, ago }` when it was one of
  // `kinds` and less than `within` ago, else null.
  const lastEnded = (at, within, kinds) => (kinds.includes(lastEnd.outcome) && at - lastEnd.at < within ? { outcome: lastEnd.outcome, by: lastEnd.by, ago: Math.max(0, at - lastEnd.at) } : null);
  // The one slot taken, as a refusal, or null. Whoever reads it may not have opened the
  // ask that holds it, so the words say what to do about one nobody here started
  // (Ultron's 12-08 L5). And for ASK_REFUSED_WAIT_MS after a refusal, a taking back, a
  // cancel or this service's start the slot stays shut, so the card that comes next is
  // never the one a thumb was already on its way to.
  function busy() {
    const at = now();
    sweep(at);
    if (ask && (ask.state === 'waiting' || ask.state === 'running')) return { ok: false, status: 409, error: `another ask is waiting for Face ID until ${new Date(ask.at + ASK_TTL_MS).toISOString()}. If you did not start it, refuse it (an approver device's Chat tab shows its card); if you did, answer it there, or wait` };
    const last = lastEnded(at, ASK_REFUSED_WAIT_MS, HELD_AFTER);
    if (!last) return null;
    return { ok: false, status: 429, held: last, error: `${HELD_WORDS[last.outcome](last)} ${Math.round(last.ago / 1000)} s ago, and nothing new is asked for ${Math.round(ASK_REFUSED_WAIT_MS / 1000)} s after that, so one card is never swapped for another. Try again in ${Math.ceil((ASK_REFUSED_WAIT_MS - last.ago) / 1000)} s` };
  }

  // Open an ask: from the admin socket, or from a paired device's page (`from`, that
  // device's { id, name }). `run({ by })` does it once Face ID passed, and answers the
  // store's `{ ok, … }`; `device` ({ id, name }) or `name` is what the card says;
  // `ended(outcome)` hears how it ended, once.
  function open({ kind, device = null, name = null, from = null, run, ended = null }) {
    if (!ASK_KINDS.includes(kind) || typeof run !== 'function') throw new Error('a machine ask needs its kind and what to run');
    const at = now();
    sweep(at);
    // The pairing files' guard (lib/pair-files.mjs): a closed run asks nothing. It has no
    // holder either, but "set up Face ID first" would be the wrong thing to say.
    const shut = devices.closed?.() ?? null;
    if (shut) return { ok: false, status: 503, closed: true, error: shut };
    const who = holders();
    if (who.length === 0) return { ok: false, status: 409, noHolder: true, error: NO_HOLDER };
    const taken = busy();
    if (taken) return taken;
    opened = opened.filter(o => at - o.at < ASK_WINDOW_MS);
    // Each opener's own share first: this Mac's socket, or one paired device's page.
    const opener = from ? from.id : null;
    const share = opener === null || isApprover(opener) ? ASKS_PER_OPENER : ASKS_PER_NON_APPROVER;
    const minutes = Math.round(ASK_WINDOW_MS / 60e3);
    if (opened.filter(o => o.who === opener).length >= share) {
      return { ok: false, status: 429, error: `${opener === null ? 'this Mac' : from.name} asked for Face ID ${share === 1 ? 'once' : `${share} times`} in ${minutes} minutes, all one ${opener === null ? 'Mac' : 'device'} may; wait a little${share < ASKS_PER_OPENER ? ', or ask from an approver device' : ''}` };
    }
    if (opened.length >= ASKS_PER_WINDOW) return { ok: false, status: 429, error: `Face ID was asked for ${ASKS_PER_WINDOW} times in ${minutes} minutes; wait a little` };
    opened.push({ at, who: opener });
    const ticket = randomBytes(32).toString('base64url');
    const made = {
      id: randomBytes(8).toString('hex'), ticketSha: sha(ticket), kind, check: newCode().slice(0, 4), at, state: 'waiting',
      device: device ? { id: device.id, name: device.name } : null, name, from: from ? { id: from.id, name: from.name } : null,
      run, ended, result: null, error: null, status: null, by: null, settledAt: null,
      // How the ask before it ended, when no Face ID ended it and that was not long ago:
      // kept with this ask (a later end makes a new `lastEnd`, never changes this one),
      // so its card says the same from its first moment to its last.
      after: lastEnded(at, ASK_AFTER_NOTE_MS, NOTED_AFTER) ? lastEnd : null,
      // And the last refusal or taking back, when that is another end than `after`'s and
      // not long ago: kept with this ask the same way.
      named: namedEnd !== null && namedEnd !== lastEnd && at - namedEnd.at < ASK_AFTER_NOTE_MS ? namedEnd : null
    };
    ask = made;
    // The sweep goes by the clock, so this timer firing late on a later ask ends nothing early.
    setTimer(() => sweep(now()), ASK_TTL_MS + 50);
    onEvent({ kind: 'machine-ask', what: kind, device: made.device, name, from: made.from?.name ?? null });
    tell();
    return { ok: true, id: made.id, ticket, check: made.check, expiresAt: at + ASK_TTL_MS, confirmOn: who.map(d => d.name), after: afterOf(made, at), named: namedOf(made, at) };
  }
  const noteOf = (end, at) => (end ? { outcome: end.outcome, by: end.by, ago: Math.max(0, at - end.at) } : null);
  const afterOf = (a, at) => noteOf(a.after, at);
  const namedOf = (a, at) => noteOf(a.named, at);

  // What a waiting ask was about is gone, says its opener: a Face ID set-up whose device
  // was revoked or lost its approver mark (lib/stepup.mjs, forget). The card goes at
  // once and the slot waits like after a refusal; it used to stay until someone
  // refused it or it timed out, and then end "failed" (Ultron's 12-09 low). An ask
  // already being done is left to end by itself.
  function withdraw(id) {
    const a = typeof id === 'string' ? waiting(id) : null;
    if (!a) return false;
    settle(a, 'withdrawn', { error: WITHDRAWN, status: 409 });
    return true;
  }

  // Taking Face ID away from a device (its approver mark off, its revoke). `act({ by })`
  // does it and answers the device store's `{ ok, … }`. While another holder stays, or
  // the device holds no passkey, it is done at once (`by` null), as it always was. When
  // the device is the LAST holder it is only asked: with no holder left the admin socket
  // alone would make approvers and confirm passkeys again, so that device's own Face ID
  // confirms it (board 5cf02159, Ultron's pick (b), narrowed). The check and a direct
  // change run one after another here, so two changes at once can't each count on the
  // other's device still holding one.
  function takeAway({ kind, device, from = null, act }) {
    if (typeof act !== 'function' || typeof device?.id !== 'string') throw new Error('taking Face ID away needs the device and what to run');
    return serial(async () => {
      const who = holders();
      if (who.length === 0 || who.some(d => d.id !== device.id)) return { ok: true, asked: false, result: await act({ by: null }) };
      const a = open({ kind, device, from, run: ({ by }) => act({ by }) });
      return a.ok ? { ok: true, asked: true, ask: a } : a;
    });
  }

  // For the page's status: the waiting ask in typed fields, or null. Never the ticket.
  // `left` is how many ms it still waits as this status is made: the page counts down
  // from when it got the status, so a device whose clock is off shows the right time.
  // `deviceId` is the first 6 characters of the id of the device it is about, so two
  // devices of one name are told apart (Ultron's 12-08 L8; Settings lists the ids' owners
  // by name, `chat-pair --devices` the whole ids). `from` names the paired device whose
  // page asked, null for the Mac's admin socket. `holders` are the devices that can
  // confirm, by id and name: a page offers Confirm only on one of them. `after` is how
  // the ask before this one ended when no Face ID ended it and that was not long ago
  // (`{ outcome, by, ago }`; the outcomes are NOTED_AFTER), else null: the card says it.
  // `named` is the last refusal or taking back in the same fields, when that is another
  // end than `after`'s and less than ASK_AFTER_NOTE_MS before this ask opened; else null.
  const view = () => {
    const a = waiting();
    if (!a) return null;
    const at = now();
    return { id: a.id, kind: a.kind, check: a.check, left: a.at + ASK_TTL_MS - at, device: a.device?.name ?? null, deviceId: a.device ? String(a.device.id).slice(0, 6) : null, name: a.name ?? null, from: a.from?.name ?? null, holders: holders(), after: afterOf(a, at), named: namedOf(a, at) };
  };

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
  // The caller gives up (Ctrl-C at the terminal): the card goes. A signal from any
  // process of this user makes `bin/chat-pair` do the same, so the slot waits after it
  // as after a refusal; `wait` tells the caller how long.
  function cancel(id, ticket) {
    sweep(now());
    if (!ask || typeof id !== 'string' || typeof ticket !== 'string' || ask.id !== id || !sameHash(sha(ticket), ask.ticketSha)) return { ok: false, status: 404, error: 'no such ask' };
    if (ask.state !== 'waiting') return { ok: false, status: 409, error: 'that ask is no longer waiting' };
    settle(ask, 'cancelled');
    ask = null;
    return { ok: true, wait: ASK_REFUSED_WAIT_MS };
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
    if (device.approver !== true) throw new HttpError(403, NOT_APPROVER);
    return { device, origin: new URL(req.headers.origin).origin };
  }
  const NOT_APPROVER = 'only an approver device can answer an ask';
  const GONE = 'that ask is no longer waiting (answered, refused or timed out)';
  // An answer that comes after its card ended, a Confirm that was at Face ID while
  // another device refused it, say: the page that sent it has no card left to show an
  // error on, so the 404 says how that card ended and the page says it in the chat
  // (Ultron's 12-09 low). Only of the last ask that ended, to an approver device that
  // names its id; any other id hears the plain words.
  const gone = id => (lastEnd.id === id ? `that card ${ENDED_WORDS[lastEnd.outcome](lastEnd)}` : GONE);

  async function handle(req, res, path, ctx) {
    const m = ROUTE.exec(path);
    if (req.method !== 'POST' || !m) throw new HttpError(404, 'not found');
    const [, id, step] = m;
    const { device, origin } = gate(req, ctx);
    if (!waiting(id)) throw new HttpError(404, gone(id));
    if (step === 'refuse') {
      const a = waiting(id);
      log(`machine-ask: ${device.name} refused what was asked (${a.kind})`);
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
      if (!a) return { ok: false, status: 404, error: gone(id) };
      if (!isApprover(device.id)) return { ok: false, status: 403, error: NOT_APPROVER };
      a.state = 'running';
      const { run } = a;
      let r;
      try { r = await run({ by: device.name }); } catch (err) { r = { ok: false, status: 500, error: 'the server could not do it' }; log(`machine-ask: what was asked failed (${err?.code ?? err?.name ?? 'error'})`); }
      // Done for this run only (Ultron's 12-11 low on 91a71c3, board 70cb9658): a revoke
      // whose write failed holds in memory (lib/chat-devices.mjs, revoke: 507, `unwritten`).
      // That is no "could not be done": the ask ends done, with the store's words, and the
      // page hears its 507 and those words. Only a revoke's ask (Ultron's 12-14 low on
      // d2ed112, board 55d78cd7): any other kind whose run answered that shape is no
      // revoke held in memory, so it ends failed like any other refusal.
      if (a.kind === 'revoke' && isObject(r) && r.ok === false && r.status === 507 && r.unwritten === true) {
        const words = typeof r.error === 'string' ? r.error : 'done for this run only: it could not be written';
        settle(a, 'done', { by: device.name, result: r, error: words, status: 507 });
        return { ok: false, status: 507, error: `Face ID passed: ${words}` };
      }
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

  return { holders, needed, isApprover, busy, open, takeAway, withdraw, view, outcome, cancel, owns, handle, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); } };
}
