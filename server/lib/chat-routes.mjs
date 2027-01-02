// The page's side of the chat (jarvis-os-chat-spec.md, §2.2-2.4, 2.6), over TCP
// behind the Host check: the device cookie on everything, the write guards (JSON
// only, same origin or none) on writes, pairing, the message routes, uploads, the
// SSE stream with Last-Event-ID replay, verdicts and status. The admin router,
// for `bin/chat-pair` over the admin socket, is at the end.
//
// Cookies are `__Host-` cookies: a browser accepts them over HTTPS only, so until
// Serve runs on HTTPS (the spec's P2) the page can't pair; curl can, and does in the
// tests. `Tailscale-User-Login` is checked against config's `chat.login` on every chat
// route, pairing included: a second factor, never the credential, since a local
// process can forge it. The chat runs only with `chat.login` set and the Host check
// enforcing (`readChatConfig`, the 2026-11-11 review, 3 and 4).
import { json, readBody, guardWrite, guardDelete, HttpError } from '../routes.mjs';
import { publicMessage, isMessageId, isClientId, isAttachmentId, isRequestId, sniffType, sniffAudio, AUDIO_TYPE, VIDEO_TYPE, MAX_PAGE_TEXT, ATTACHMENT_MAX_BYTES } from './chat-store.mjs';
import { readPart } from './file-part.mjs';
import { COOKIE_NAME, PAIR_COOKIE_NAME, COOKIE_MAX_AGE_S, PAIR_CODE_TTL_MS, cookieHeader, clearCookieHeader, cleanName } from './chat-devices.mjs';
import { HEARTBEAT_FRESH_MS } from './chat-socket.mjs';
import { readFile } from 'node:fs/promises';
import { checkSubscription } from './webpush.mjs';
import { readAllowedHosts } from './host-guard.mjs';
import { verdictOriginProblem } from './approvals.mjs';
import { oneLine } from './chat-events.mjs';
import { searchAnswer } from './chat-search.mjs';
import { composedAtOf, badTime, staleSend, sendMeta, lateBy, when } from './chat-late.mjs';
import { createRefusalCounts } from './refusal-counts.mjs';
import { storeWhy } from './taps-refused-text.mjs';
import { kindOf } from './proven.mjs';
import { askFields } from './machine-asks.mjs';
import { BACKUP_ROUTES } from './backup-routes.mjs';
import { DEVICE_CHECK_ROUTES } from './device-checks.mjs';
import { DRILL_ROUTES } from './drill-routes.mjs';
import { RELEASE_ROUTES } from './release-routes.mjs';
import { badRef } from './refs.mjs';
import { CHOICE_PATH } from './chat-choices.mjs';
import { PLAIN_SAY } from './ref-note.mjs';
import { SWAP_SAY, STORY_PART_MAX } from './story-note.mjs';
import { badStory } from './story-question.mjs';
import { LINES_MAX as REFUSED_LINES_MAX } from './refused-cards.mjs';
import { NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR } from './night-card.mjs';
import { denyOnlyGroups, denyOnlyLine } from './deny-only-log.mjs';
import { REASONS, CONVERSIONS_PER_WINDOW, CONVERSIONS_PER_DAY } from './heic-convert.mjs';
import { withoutMetadata } from './jpeg-clean.mjs';
import { PASTE_BYTES_MAX, PASTE_HEADER, PASTE_MAX, PASTE_SAY, PASTED_NAME, PASTED_TYPE, pasteProblem } from './pasted-text.mjs';

export const SSE_PING_MS = 20e3;
export const SLOW_AFTER_MS = 10 * 60e3;
// The files the page may upload: photos, and PDFs. Each is sniffed by its first bytes. Text has no
// such bytes to check, so none is taken as a file; a paste too long for a message is, by rules of
// its own (lib/pasted-text.mjs).
export const PAGE_ATTACHMENT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'application/pdf']);

// How a file is served to the page. A photo shows inline in the thread; a PDF or a
// text file is always a download, never rendered at this origin: a PDF can carry script and
// forms, and a PDF viewer is a large parser, so `attachment` keeps it out of the
// page's origin altogether (a sandboxing policy alone would also stop Chromium's
// own viewer, so inline-and-sandboxed buys nothing over it). The name is ASCII in
// `filename` and whole in `filename*`.
// A video is a download too when its address is opened by itself; the page's <video> plays it all the same, since
// this header says nothing to a media element.
const DOWNLOAD_TYPES = new Set(['application/pdf', 'text/plain', 'text/markdown', VIDEO_TYPE]);
export function dispositionFor(a) {
  // A text file (the lead's, or text shared through a Shortcut) downloads too: what
  // someone else wrote is never shown as a page at this origin.
  if (!DOWNLOAD_TYPES.has(a?.type)) return 'inline';
  const fallback = a.type === 'application/pdf' ? 'file.pdf' : a.type === VIDEO_TYPE ? 'video.mp4' : 'file.txt';
  // Well formed first: a lone surrogate makes encodeURIComponent throw (a 500).
  const name = String(a.name ?? fallback).toWellFormed();
  const ascii = name.replace(/[^A-Za-z0-9 ._()-]/g, '_').slice(0, 120) || fallback;
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}
const PENDING_UPLOAD_MS = 3600e3;
// Uploads not yet sent with a message, per device: past this the next one is refused
// (429), so a page can't fill the disk with files no message will ever carry.
export const PENDING_UPLOADS_MAX = 8;
// A verdict's body: `behavior` and a 64-character hash, about 100 bytes, and nothing else is ever in it.
export const VERDICT_BODY_MAX = 4096;
const UPLOAD_SWEEP_MS = 10 * 60e3;
const MAX_ATTACHMENTS = 4;
// A HEIC photo from a page whose browser can't read one (NEXT §166): what the page says when
// it is not made a JPEG. The lead can't open a HEIC, so one is never kept as it came.
export const HEIC_SAY = Object.freeze({
  off: 'this browser can\'t read HEIC photos, and neither can Jarvis. Send it as a JPEG or PNG, or from the iPhone',
  failed: 'the Mac could not convert that HEIC photo. Send it as a JPEG or PNG, or from the iPhone',
  many: 'too many HEIC photos to convert for now. Send it as a JPEG or PNG, or try again in 10 minutes'
});
// A file the Mac could not write (a full disk, say). Fixed words: the error's own may hold a path. (507.)
export const NOT_KEPT = 'the Mac could not store that file. Try again in a moment';
const CONVERSION_WINDOW_MS = 10 * 60e3;
const DAY_MS = 24 * 3600e3;
const NO_STORE = { 'Cache-Control': 'no-store' };
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const LOGIN = /^[\x21-\x7e]{3,200}$/;

// What config says about the chat, checked: `on` only with a `chat` object whose
// `login` is set and with the Host check in enforce mode. Each problem is logged by
// the caller once; any of them keeps the chat off, the rest of the dashboard runs.
export function readChatConfig(config, hostMode) {
  const chat = config?.chat;
  if (chat === undefined || chat === null) return { on: false, login: null, problems: [] };
  const problems = [];
  if (!isObject(chat)) return { on: false, login: null, problems: ['chat must be an object; the chat stays off'] };
  const login = typeof chat.login === 'string' && LOGIN.test(chat.login.trim()) ? chat.login.trim().toLowerCase() : null;
  if (login === null) problems.push('chat.login must be the owner\'s tailnet login (the value Serve sends as Tailscale-User-Login); the chat stays off');
  if (hostMode !== 'enforce') problems.push('chat needs hostCheck "enforce"; the chat stays off');
  return { on: problems.length === 0, login, problems };
}

// The raw body of an upload, bounded, as a Buffer.
const readRaw = (req, limit, over = `the file is over ${Math.round(limit / 1024 / 1024)} MB`) => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0, done = false;
  req.on('data', c => {
    if (done) return;
    size += c.length;
    if (size > limit) { done = true; req.pause?.(); return reject(new HttpError(413, over)); }
    chunks.push(c);
  });
  req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
  req.on('error', err => { if (!done) { done = true; reject(new HttpError(400, String(err?.message ?? err))); } });
});

// ---- the login's 403s, counted (board 261d8525, Ultron's 11-23 L1 on eae9efd) ----
// A request that does not come as the owner gets the login's 403 on every chat route,
// and since the verdict route checks the login first (a12184bc) such a caller leaves
// no count and no alert anywhere. Its trace is a log line, counted like the ingest's
// refusals (lib/refusal-counts.mjs): a route's first is logged at once, later ones at
// most once an hour per route, with the count. Never a push or an event. A line names
// the route by its fixed name (`chatRouteName`), never the path as it came, a header,
// a login, an address or a byte of the body.
const LOGGED_METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']);
const CHAT_ROUTES = new Set([
  '/api/pair/start', '/api/pair/approve', '/api/pair/status', '/api/devices',
  '/api/chat/messages', '/api/chat/attachments', '/api/chat/stream', '/api/chat/search', '/api/chat/status', '/api/chat/speech', '/api/chat/refused', CHOICE_PATH,
  '/api/push/key', '/api/push/subscription',
  '/api/stepup/status', '/api/stepup/register/options', '/api/stepup/register',
  '/api/recover', '/api/recover/status', '/api/recover/challenge',
  ...BACKUP_ROUTES, ...DEVICE_CHECK_ROUTES, ...DRILL_ROUTES,
  ...RELEASE_ROUTES
]);
// A route with an id in it is named with a placeholder: the id is the caller's.
const CHAT_ROUTE_SHAPES = [
  [/^\/api\/devices\/[^/]+$/, '/api/devices/:id'],
  [/^\/api\/chat\/attachments\/[^/]+$/, '/api/chat/attachments/:id'],
  [/^\/api\/chat\/permission\/[^/]+$/, '/api/chat/permission/:id'],
  [/^\/api\/chat\/speech\/[^/]+$/, '/api/chat/speech/:id'],
  [/^\/api\/chat\/voice\/[^/]+$/, '/api/chat/voice/:id'],
  [/^\/api\/agents\/[^/]+\/stop$/, '/api/agents/:run/stop'],
  [/^\/api\/agents\/[^/]+\/stop\/challenge$/, '/api/agents/:run/stop/challenge'],
  [/^\/api\/machine-ask\/[^/]+\/challenge$/, '/api/machine-ask/:ask/challenge'],
  [/^\/api\/machine-ask\/[^/]+\/confirm$/, '/api/machine-ask/:ask/confirm'],
  [/^\/api\/machine-ask\/[^/]+\/refuse$/, '/api/machine-ask/:ask/refuse'],
  [/^\/api\/loops\/[^/]+\/approve$/, '/api/loops/:card/approve'],
  [/^\/api\/loops\/[^/]+\/decline$/, '/api/loops/:card/decline']
];
export function chatRouteName(method, path) {
  const route = CHAT_ROUTES.has(path) ? path : CHAT_ROUTE_SHAPES.find(([re]) => re.test(path))?.[1] ?? 'another chat route';
  return `${LOGGED_METHODS.has(method) ? method : 'OTHER'} ${route}`;
}
export const LOGIN_REFUSAL_REASON = 'that did not come as the owner through the tailnet';
const nRequests = n => `${n} ${n === 1 ? 'request' : 'requests'}`;
export function loginRefusalFirstLine(route) {
  return `chat: refused a request to ${route} ${LOGIN_REFUSAL_REASON} (the login check; later ones are counted, one line an hour)`;
}
export const LOGIN_REFUSAL_WORDS = Object.freeze({
  count: (route, reason, count, total) => `chat: refused ${count} more ${count === 1 ? 'request' : 'requests'} to ${route} ${reason} since the last such line (${total} since the start)`,
  other: (count, total, first, maxKeys) => `chat: refused ${nRequests(count)} to other routes ${LOGIN_REFUSAL_REASON} ${first ? 'past the first' : 'since the last such line'} (${total} since the start; the log names ${maxKeys} routes at most)`
});

// What an open card is, as its `line` (lib/card-line.mjs; NEXT §187): a mark beside the card,
// never part of what a verdict is checked against. Nothing for a closed card, with no
// `cardLines`, or when the line can't be made: the card goes as it always did.
export function cardLineOf(cardLines, p) {
  if (!cardLines || p?.state !== 'open') return {};
  try { const line = cardLines.lineOf(p); return line !== null && typeof line === 'object' ? { line } : {}; } catch { return {}; }
}

// The chat status (§2.6): online, waiting on you, offline or slow, and since when. `turn` is a turn
// of the lead's own (lib/lead-turn.mjs): a flag, two times and a count, picked by name here so that
// nothing more can go out. Not there without one, and `state` is the same either way.
export function chatState({ socket, store, now, approvals = null, cardLines = null, turn = null }) {
  const open = store.openPermissions();
  const lastJarvis = store.lastJarvisAt();
  const lastJeff = store.lastJeffAt();
  let state, since;
  if (!socket.channelConnected) { state = 'offline'; since = socket.lastHeartbeatAt; }
  else if (open.length > 0) { state = 'waiting on you'; since = Math.min(...open.map(p => p.openedAt)); }
  else if (lastJeff && (!lastJarvis || lastJarvis < lastJeff) && now - lastJeff >= SLOW_AFTER_MS) { state = 'slow'; since = lastJeff; }
  else { state = 'online'; since = socket.helloAt; }
  const pub = p => ({ ...(approvals ? { ...store.publicPermission(p), ...approvals.view(p, now) } : store.publicPermission(p)), ...cardLineOf(cardLines, p) });
  // Neither is there with a channel that refuses no card (NEXT §180): `cardLimit`, how long one
  // waits before it refuses itself, and `refused`, the lines about those that did. Nor is `nightCard`
  // with one that has no shorter limit for a card at night with nobody here (lib/night-card.mjs).
  // (`refusedOlder` counts the ones before those listed, when there are more than a line lists.)
  const lines = store.refusedLines?.() ?? [], older = store.refusedOlder?.() ?? null;
  return {
    ...(Number.isFinite(store.cardLimit) ? { cardLimit: store.cardLimit } : {}), ...(Number.isFinite(store.awayLimit) ? { nightCard: { limitMs: store.awayLimit, from: NIGHT_FROM_HOUR, until: NIGHT_UNTIL_HOUR } } : {}), ...(lines.length > 0 ? { refused: lines } : {}), ...(older !== null ? { refusedOlder: older } : {}),
    ...(turn ? { turn: { running: turn.running === true, since: turn.since ?? null, lastStepAt: turn.lastStepAt ?? null, steps: turn.steps ?? 0 } } : {}),
    state, since: since ?? null, channelConnected: socket.channelConnected, lastHeartbeatAt: socket.lastHeartbeatAt, lastJarvisMessageAt: lastJarvis,
    openPermission: open.length > 0 ? pub(open[0]) : null, openPermissions: open.length,
    approvals: approvals ? approvals.status(now) : { mode: 'off', denyOnlyUntil: null }
  };
}

// Where a tap on a notification goes, from the subscribing page's Origin: kept only
// when it is https and its host is one of config's `allowedHosts` (the Serve name),
// and then only its normalised origin; anything else is null, and the push says the
// relative `/#chat`. The write guard has already matched Origin with Host, but a
// Host that the guard lets through in "log" mode, or a loopback page, is no place to
// send a tap from the lock screen.
export function notificationOrigin(raw, allowedHosts) {
  if (typeof raw !== 'string' || raw === '' || raw === 'null') return null;
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  // URL leaves out the default port, so a name listed as `name:443` matches too.
  return allowedHosts.has(u.host) || (u.port === '' && allowedHosts.has(`${u.hostname}:443`)) ? u.origin : null;
}

// `push` is the push service (lib/chat-push.mjs), or null while notifications are
// off: its key, and the loopback hosts a scratch push service may use (tests only).
// `approvals` is the gate (lib/approvals.mjs); without one, every verdict is refused.
// `shortcutKeys` says whether the Shortcut routes are on (lib/shortcut-routes.mjs): the
// status answer carries it, so the page asks for the keys only when there are any.
// `speech` is read aloud in the Mac's own voice (lib/chat-speech.mjs), or null while it
// is off: its route, and the voice it reads in, which every status carries.
// `setTimer` is the login refusals' hourly timer (lib/refusal-counts.mjs), a test's own.
// `machineAsks` is what this Mac, or a paired device's page, asks an approver's Face ID
// for (lib/machine-asks.mjs): its three routes, the waiting ask in every status, sent to
// every open stream the moment it opens or ends, and the revoke of the last device that
// holds a passkey, which is asked there, not done.
// `answers` checks a send that answers a Needs you card (lib/answers.mjs, `about`), or is
// null while there is no board to check against: such a send is then refused. `findings` does
// the same for one from a failure's card (lib/findings.mjs, `finding`). `refs` looks up what a
// message is about (lib/refs.mjs, `ref`), and `plain` takes a request for an item In plain words
// (lib/plain-words.mjs, `plain`).
// `choices` is the buttons under the lead's newest message (lib/chat-choices.mjs): their route, and
// in every status whether there are any, the tap that waits and the last one that did not go.
// `turn` says whether a turn of the lead's own runs (lib/lead-turn.mjs): in every status.
// `taps` hears of each verdict of a paired device that was refused, after it was (lib/taps-refused.mjs).
// `convertHeic` makes a HEIC photo's bytes a JPEG's (lib/heic-convert.mjs), the Shortcut
// routes' own converter; without one, a HEIC upload is refused in words that say what to do.
export function createChatRoutes({ store, devices, socket, config = {}, now = () => Date.now(), onEvent = () => {}, log: logLine = console.log, pingMs = SSE_PING_MS, push = null, approvals = null, shortcutKeys = false, agentStop = null, healTaps = null, speech = null, recover = null, backup = null, deviceChecks = null, switches = null, drill = null, updates = null, keep = null, machineAsks = null, setTimer = null, voice = null, answers = null, findings = null, refs = null, plain = null, story = null, convertHeic = null, cardLines = null, release = null, choices = null, taps = null, turn = null }) {
  // Every log line here names a device, and a name read back from devices.json was
  // never cleaned, so each line is made one line (lib/chat-events.mjs).
  const log = line => logLine(oneLine(line));
  const countLoginRefusal = createRefusalCounts({ log, clock: now, words: LOGIN_REFUSAL_WORDS, ...(setTimer ? { setTimer } : {}) });
  const login = typeof config?.chat?.login === 'string' && config.chat.login.trim() ? config.chat.login.trim().toLowerCase() : null;
  const notifyHosts = new Set(readAllowedHosts(config).names);
  const pendingUploads = new Map(); // id -> { attachment, at, deviceId }
  // The uploads of a message being saved (Ultron's 12-22 L1 on NEXT §166): out of the list
  // above, so the sweep can't take a file between the check and the save. `saves` counts the
  // sends saving it at once (a double tap): the last to end puts it back if none went through.
  const savingUploads = new Map();   // id -> { up: the same entry, saves }
  const heldUpload = id => pendingUploads.get(id) ?? savingUploads.get(id)?.up;
  const conversions = new Map();    // device id -> when it had a HEIC photo converted, in the last day
  const converting = new Map();     // device id -> how many are being converted now
  const streams = new Set();         // { res, deviceId, stop }
  const streamClosedAt = new Map();  // device id -> when its last stream closed (the push rule)

  // A pending upload expires after an hour, and its file goes with it: on every
  // upload and every 10 minutes (an unref'd timer), so an unsent photo stays on
  // disk an hour or so, not the 90 days a sent one keeps.
  async function sweepUploads() {
    const at = now();
    let gone = 0;
    for (const [id, up] of [...pendingUploads]) {
      // Sent, or being saved, while this pass took the files before it.
      if (pendingUploads.get(id) !== up || at - up.at <= PENDING_UPLOAD_MS) continue;
      pendingUploads.delete(id);
      voice?.forget(id);
      if (await store.removeAttachment(id)) gone++;
    }
    return gone;
  }
  const sweepTimer = setInterval(() => { sweepUploads().catch(() => {}); }, UPLOAD_SWEEP_MS);
  sweepTimer.unref?.();

  // A HEIC upload, made a JPEG before it is kept, without its metadata (lib/jpeg-clean.mjs):
  // a photo the page can read is drawn on a canvas, and carries none either. What comes
  // back must read as a JPEG from its first byte to its end. A conversion
  // that fails is logged in one of the converter's fixed words, never its error's own.
  async function heicToJpeg(data, device) {
    if (!convertHeic) throw new HttpError(415, HEIC_SAY.off);
    const at = now();
    const times = (conversions.get(device.id) ?? []).filter(t => at - t < DAY_MS);
    conversions.set(device.id, times);
    if (times.length >= CONVERSIONS_PER_DAY || times.filter(t => at - t < CONVERSION_WINDOW_MS).length >= CONVERSIONS_PER_WINDOW) throw new HttpError(429, HEIC_SAY.many);
    // One being converted takes a place among the uploads that wait: its bytes are held.
    if (waitingUploads(device.id) >= PENDING_UPLOADS_MAX) throw tooManyWait();
    times.push(at);
    converting.set(device.id, (converting.get(device.id) ?? 0) + 1);
    let why = null, jpeg = null;
    try {
      jpeg = withoutMetadata(await convertHeic(data));
      if (jpeg === null) why = 'failed';
    } catch (err) { why = REASONS.includes(err?.reason) ? err.reason : 'failed'; } finally {
      const left = converting.get(device.id) - 1;
      if (left > 0) converting.set(device.id, left); else converting.delete(device.id);
    }
    if (why !== null) {
      log(`chat: a HEIC photo from ${device.name} could not be converted (${why})`);
      throw new HttpError(415, HEIC_SAY.failed);
    }
    // Revoked while it waited its turn: nothing of it is kept.
    if (!devices.isActive(device.id)) throw new HttpError(401, 'this device is not paired');
    return jpeg;
  }
  const waitingUploads = id => [...pendingUploads.values()].filter(up => up.deviceId === id).length + (converting.get(id) ?? 0);
  const tooManyWait = () => new HttpError(429, `at most ${PENDING_UPLOADS_MAX} files can wait to be sent; send or wait an hour`);
  // An upload's file into the store. Its own no has a status and words; any other error is a write that failed.
  async function keepFile(file) {
    try { return await store.putAttachment(file); } catch (err) {
      if (err.status) throw new HttpError(err.status, err.message);
      console.error('chat: an upload could not be stored', err);
      throw new HttpError(507, NOT_KEPT);
    }
  }

  // The login header, when configured, must match (403): it says which tailnet user
  // the proxy saw. Checked on every chat route, the pairing ones first of all, and
  // before the write rules on a write (writeAsOwner, below).
  function requireLogin(req) {
    if (login === null) return;
    const seen = req.headers?.['tailscale-user-login'];
    if (typeof seen !== 'string' || seen.trim().toLowerCase() !== login) {
      const refused = new HttpError(403, 'the request did not come as the owner through the tailnet');
      refused.login = true; // counted in the handler's catch, by route
      throw refused;
    }
  }
  // The device behind a request, or a 401.
  function requireDevice(req) {
    requireLogin(req);
    const device = devices.authenticate(req.headers?.cookie);
    if (!device) throw new HttpError(401, 'this device is not paired');
    taps?.from(device.id, kindOf(req));
    return device;
  }
  // The write rules, after the login (Ultron's 11-23 N1 on b534aa2): a caller that is
  // not the owner gets the login's 403, counted, never the cross-origin 403 or the
  // 415 first, which no line counts. The owner's own requests pass the login and meet
  // the same rules in the same order as before.
  const writeAsOwner = req => { requireLogin(req); guardWrite(req); };
  const deleteAsOwner = req => { requireLogin(req); guardDelete(req); };

  // End every open stream of a device (its revoke), with one last event so the page
  // knows why, and never on a later ping alone.
  function closeStreams(deviceId, reason) {
    for (const entry of [...streams]) {
      if (entry.deviceId !== deviceId) continue;
      streams.delete(entry);
      entry.stop();
      writeEvent(entry.res, reason, null, { reason });
      try { entry.res.end(); } catch { /* gone */ }
    }
  }

  // A request as the page gets it: the store's fields plus the gate's view (mode, the
  // reasons it is Deny-only now, whether Allow may be offered).
  const pubPermission = p => ({ ...(approvals ? { ...store.publicPermission(p), ...approvals.view(p, now()) } : { ...store.publicPermission(p), mode: 'off', canAllow: false }), ...cardLineOf(cardLines, p) });
  const state = () => ({ ...chatState({ socket: socket.status(), store, now: now(), approvals, cardLines, turn: turn ? turn.view(now()) : null }), speech: speech ? speech.info() : null, machineAsk: machineAsks ? machineAsks.view() : null, voice: voice?.available() === true, refs: refs !== null, choice: choices ? choices.view() : null, paste: PASTE_MAX, ...heldNow() });
  // The owner's messages that wait for the lead's turn to end (lib/busy-hold.mjs), by id; no key with none.
  const heldNow = () => { const ids = socket.held?.() ?? []; return ids.length > 0 ? { held: ids } : {}; };
  // A status to one open page. Each stream keeps the approvals part of the last status it
  // was sent: that is what its page judges a card by (web/src/lib/orbit/chat.js,
  // permissionView), so the Deny-only line below can say what each page shows.
  const sendStatus = (entry, s) => { writeEvent(entry.res, 'status', null, s); entry.approvals = s?.approvals ?? null; };
  // An ask that opens or ends reaches every open page at once, not at its next ping.
  machineAsks?.subscribe(() => { const s = state(); for (const entry of streams) sendStatus(entry, s); });
  // So does a tap on a choice under the lead's message, as it starts to wait, is undone, goes or is dropped.
  choices?.subscribe(() => { const s = state(); for (const entry of streams) sendStatus(entry, s); });
  // So does the lead's own turn, as it opens or ends (never a step of it).
  turn?.subscribe(() => { const s = state(); for (const entry of streams) sendStatus(entry, s); });
  // So does a message of his that starts to wait for that turn's end, or goes.
  socket.onHeld?.(() => { const s = state(); for (const entry of streams) sendStatus(entry, s); });
  // So does a line about a card that refused itself.
  store.subscribe?.(event => { if (event.type === 'refused-cards') { const s = state(); for (const entry of streams) sendStatus(entry, s); } });
  // Every time a card goes out Deny only on a page, the log says on which and why, in
  // fixed words (lib/deny-only-log.mjs; board 135a8fd5). `entries` are the streams it
  // went to; none means no page had the chat open.
  const logDenyOnly = (requestId, pub, entries, how) => {
    if (!approvals) return;
    try {
      const rows = devices.list?.() ?? [];
      const pages = entries.map(e => { const d = rows.find(r => r.id === e.deviceId); return { name: d?.name ?? 'a device', approver: d?.approver === true && !d?.revokedAt, status: e.approvals ?? null }; });
      const groups = denyOnlyGroups(pub, pages, now());
      if (groups.length) log(denyOnlyLine(requestId, how, groups));
    } catch { /* a line that can't be made never stops a card */ }
  };
  // Each request, as it opens: which paired devices had the chat open to draw its card
  // (board: "this approval never went to Jarvis OS", 2026-11-12, when nothing said
  // whether a page was there to show it). Names only; the push rule is chat-push.mjs's.
  store.subscribe?.(event => {
    if (event.type !== 'permission' || event.request?.state !== 'open') return;
    const names = [...new Set([...streams].map(s => devices.list?.().find(d => d.id === s.deviceId)?.name ?? 'a device'))];
    // A redraw is the same card changed (an exact text came, or a mark): no new push goes.
    if (event.redraw === true) {
      log(`chat: request ${event.request.requestId} changed (its card drawn again) with ${names.length ? `the chat open on ${names.join(', ')}` : 'no page open on the chat (no new push for a change)'}`);
    } else {
      log(`chat: request ${event.request.requestId} opened with ${names.length ? `the chat open on ${names.join(', ')}` : 'no page open on the chat (a push goes to each device that takes one)'}`);
    }
    logDenyOnly(event.request.requestId, pubPermission(event.request), [...streams], event.redraw === true ? 'changed' : 'opened');
  });
  // When the channel's word changes what a page may offer (its first hello after this
  // server starts, above all), every open page gets the status and the open cards again
  // at once (board 135a8fd5): a page whose stream opened before the hello holds a "deny"
  // status, and a card opened before it was sent Deny only. Changes made in one go (a
  // hello's relay and test switch) are sent once, after it.
  let resendQueued = false;
  const resendAll = () => {
    resendQueued = false;
    const s = state();
    // Not a card whose message the store is still writing: no page has it yet, and its
    // first send goes out as it is then (as for a redraw, lib/chat-store.mjs).
    const open = store.openPermissions().filter(p => p.messageId !== null);
    for (const entry of streams) sendStatus(entry, s);
    for (const p of open) {
      const pub = pubPermission(p);
      for (const entry of streams) writeEvent(entry.res, 'permission', null, pub);
      logDenyOnly(p.requestId, pub, [...streams], 'resent');
    }
    log(`chat: the approvals changed (${s.approvals?.mode ?? 'off'}, relay ${s.approvals?.relay ?? 'unknown'}): the status${open.length ? ` and ${open.length === 1 ? '1 open card' : `${open.length} open cards`}` : ''} went again to ${streams.size === 1 ? '1 open page' : `${streams.size} open pages`}`);
  };
  approvals?.onChange?.(() => {
    if (resendQueued) return;
    resendQueued = true;
    queueMicrotask(() => { try { resendAll(); } catch { resendQueued = false; } });
  });
  const writeEvent = (res, name, id, data) => { try { res.write(`event: ${name}\n${id !== null ? `id: ${id}\n` : ''}data: ${JSON.stringify(data)}\n\n`); } catch { /* gone */ } };
  const eventFor = event => {
    if (event.type === 'message') return ['message', event.message.seq, publicMessage(event.message)];
    // (`row`: a request's own row says how it ended, lib/chat-store.mjs, markRefused.)
    if (event.type === 'edit' || event.type === 'row') return ['edit', null, publicMessage(event.message)];
    if (event.type === 'state') return ['state', null, { id: event.message.id, state: event.message.state, ...(event.message.readAfter ? { readAfter: event.message.readAfter } : {}) }];
    if (event.type === 'permission') return ['permission', null, pubPermission(event.request)];
    if (event.type === 'permission-closed') return ['permission-closed', null, pubPermission(event.request)];
    return null;
  };

  async function handler(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    try {
      // ---- stops and their Face ID (lib/agent-stop.mjs) ----
      if (agentStop?.owns(path)) return await agentStop.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });
      // ---- Restart Jarvis with Face ID (lib/jarvis-recover.mjs): the stop's device and Origin rules ----
      if (recover?.owns(path)) return await recover.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });
      // ---- the lead's backup alerts, and "Count this iPhone" (lib/backup-routes.mjs): the same rules ----
      if (backup?.owns(path)) return await backup.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });
      // ---- "Check this iPhone" (lib/device-checks.mjs): the same rules, without the approver mark ----
      if (deviceChecks?.owns(path)) return await deviceChecks.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });
      // ---- Switches (lib/switches-routes.mjs): the same rules, and Face ID for every change ----
      if (switches?.owns(path)) return await switches.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });
      // ---- Fire drill (lib/drill-routes.mjs): the same rules, and Face ID for the start ----
      if (drill?.owns(path)) return await drill.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });
      // ---- Updates let in for a night (lib/updates-routes.mjs): Face ID to start, a tap to stop ----
      if (updates?.owns(path)) return await updates.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });
      // "Keep building until the reset" (lib/keep-building-routes.mjs): the same checks there.
      if (keep?.owns(path)) return await keep.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });
      // ---- taps on a heal card (lib/heal-routes.mjs): the same device and Origin rules ----
      if (healTaps?.owns(path)) return await healTaps.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });
      // ---- what this Mac asks an approver's Face ID for (lib/machine-asks.mjs): the same rules ----
      if (machineAsks?.owns(path)) return await machineAsks.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });
      // ---- a release of the lead's programs (lib/release-routes.mjs): the same rules, and Face ID for the start ----
      if (release?.owns(path)) return await release.handle(req, res, path, { requireDevice, requireLogin, notifyHosts });
      // ---- a tap on a choice under the lead's newest message, and its Undo (lib/chat-choices.mjs) ----
      if (choices?.owns(path)) return await choices.handle(req, res, path, { requireDevice, requireLogin });
      // ---- read aloud in the Mac's own voice (lib/chat-speech.mjs): a paired device ----
      if (speech?.owns(path)) return await speech.handle(req, res, path, { requireDevice });
      // ---- pairing (§2.2) ----
      if (req.method === 'POST' && path === '/api/pair/start') {
        writeAsOwner(req);
        // A device that is paired already has nothing to pair: refused, so it can
        // never hold an approved pairing that outlives its own revoke.
        if (devices.authenticate(req.headers?.cookie)) throw new HttpError(409, 'this device is already paired');
        const body = await readBody(req);
        const r = await devices.start(isObject(body) ? body.name : null);
        if (!r.ok) throw new HttpError(r.status, r.error);
        // The cleaned name, the one the device will carry: never the raw text.
        log(`chat: a device asked to pair (${r.name})`);
        onEvent({ kind: 'pairing-started', name: r.name });
        // `first`: nothing is paired yet, so the code is approved on the machine; any
        // later one is approved from a paired device's page (the page says which).
        return json(res, 200, { code: r.code, expiresAt: r.expiresAt, first: r.first === true }, { ...NO_STORE, 'Set-Cookie': cookieHeader(PAIR_COOKIE_NAME, r.pairToken, Math.round(PAIR_CODE_TTL_MS / 1000)) });
      }
      if (req.method === 'POST' && path === '/api/pair/approve') {
        writeAsOwner(req);
        const device = requireDevice(req);
        const body = await readBody(req);
        const r = await devices.approve(isObject(body) ? body.code : null, { by: device.name, login: req.headers?.['tailscale-user-login'] ?? null });
        if (!r.ok) throw new HttpError(r.status, r.error);
        return json(res, 200, { ok: true, name: r.name });
      }
      if (req.method === 'GET' && path === '/api/pair/status') {
        requireLogin(req);
        // A device that is paired already hears so here (its own id and name; no
        // device cookie set, and any pairing cookie it still holds cleared): the
        // page asks this first, so an unpaired device never has to take a 401 to
        // learn that it must pair.
        const already = devices.authenticate(req.headers?.cookie);
        if (already) return json(res, 200, { state: 'paired', device: { id: already.id, name: already.name }, already: true }, { ...NO_STORE, 'Set-Cookie': clearCookieHeader(PAIR_COOKIE_NAME) });
        const r = await devices.status(req.headers?.cookie);
        if (r.state === 'paired') {
          return json(res, 200, { state: 'paired', device: r.device }, { ...NO_STORE, 'Set-Cookie': [cookieHeader(COOKIE_NAME, r.token, COOKIE_MAX_AGE_S), clearCookieHeader(PAIR_COOKIE_NAME)] });
        }
        return json(res, 200, { state: r.state, expiresAt: r.expiresAt ?? null }, NO_STORE);
      }
      if (req.method === 'GET' && path === '/api/devices') {
        requireDevice(req);
        return json(res, 200, { devices: devices.list() });
      }
      const dev = /^\/api\/devices\/([a-f0-9]{16})$/.exec(path);
      if (req.method === 'DELETE' && dev) {
        deleteAsOwner(req);
        const device = requireDevice(req);
        // `?again=1`: the page's Revoke again, which only tries a held revoke's write
        // (lib/chat-devices.mjs, revoke; board 55d78cd7). The store answers 409 when none
        // holds, and it never opens an ask: a held device is revoked, so it holds no passkey.
        const again = url.searchParams.get('again') === '1';
        // The revoke itself, with its streams closed: at once (`by` null), or later, from
        // an ask's confirm (`by` is the device whose Face ID confirmed it).
        const act = async ({ by }) => {
          const done = await devices.revoke(dev[1], by ? `${device.name}, with Face ID on ${by}` : device.name, { again });
          // Unwritten (507) is revoked too, for this run: its streams close all the same.
          if (done.ok || done.unwritten === true) closeStreams(dev[1], 'revoked');
          return done;
        };
        let r;
        if (machineAsks && !again) {
          // The last device that holds a Face ID passkey is revoked only with its own Face
          // ID (lib/machine-asks.mjs, takeAway; board 5cf02159): 202, and every paired
          // device's Chat tab shows the card. Any other device is revoked at once, so a
          // lost one can always be revoked from a paired page while another holder stays.
          // (One revoked already is no holder: the store answers its 404 below.)
          const target = devices.list().find(d => d.id === dev[1]);
          if (!target) throw new HttpError(404, 'no such device');
          const t = await machineAsks.takeAway({ kind: 'revoke', device: { id: target.id, name: target.name }, from: { id: device.id, name: device.name }, act });
          if (!t.ok) throw new HttpError(t.status, t.error);
          if (t.asked) {
            log(`chat: ${device.name} asked to revoke ${target.name}, the last device with Face ID; it waits for Face ID there`);
            return json(res, 202, { pending: true, device: { id: target.id, name: target.name }, ask: askFields(t.ask) }, NO_STORE);
          }
          r = t.result;
        } else {
          r = await act({ by: null });
        }
        if (!r.ok) throw new HttpError(r.status, r.error);
        // Revoking itself, the device also drops the cookie it can no longer use.
        return json(res, 200, { ok: true }, dev[1] === device.id ? { 'Set-Cookie': clearCookieHeader(COOKIE_NAME) } : {});
      }

      // ---- messages (§2.3) ----
      if (req.method === 'GET' && path === '/api/chat/messages') {
        requireDevice(req);
        const after = url.searchParams.has('after') ? Number.parseInt(url.searchParams.get('after'), 10) : null;
        const before = url.searchParams.get('before');
        const limit = Number.parseInt(url.searchParams.get('limit') ?? '50', 10);
        if (before !== null && !isMessageId(before)) throw new HttpError(400, 'before must be a message id');
        const list = before !== null ? store.list({ before, limit }) : store.list({ after: Number.isInteger(after) ? after : Math.max(0, store.seq - (Number.isInteger(limit) ? Math.min(100, Math.max(1, limit)) : 50)), limit });
        return json(res, 200, { messages: list.map(publicMessage), seq: store.seq, epoch: store.epoch }, { 'Cache-Control': 'no-store' });
      }
      if (req.method === 'POST' && path === '/api/chat/messages') {
        writeAsOwner(req);
        const device = requireDevice(req);
        const body = await readBody(req);
        if (!isObject(body)) throw new HttpError(400, 'the body must be an object');
        if (!isClientId(body.clientId)) throw new HttpError(400, 'clientId must be an id of at most 80 characters');
        const had = store.byClientId(body.clientId);
        if (had) return json(res, 200, { id: had.id, seq: had.seq, duplicate: true });
        if (typeof body.text !== 'string' || body.text.length > MAX_PAGE_TEXT) throw new HttpError(400, `text must be a string of at most ${MAX_PAGE_TEXT} characters`);
        if (body.replyTo !== undefined && body.replyTo !== null && !isMessageId(body.replyTo)) throw new HttpError(400, 'replyTo must be a message id');
        const ids = body.attachmentIds === undefined || body.attachmentIds === null ? [] : body.attachmentIds;
        if (!Array.isArray(ids) || ids.length > MAX_ATTACHMENTS || !ids.every(isAttachmentId)) throw new HttpError(400, `attachmentIds must be a list of at most ${MAX_ATTACHMENTS} ids`);
        // An answer on a Needs you card (board 06cc2ce3; lib/answers.mjs): `about` names the
        // board item and carries the hash of the question the card showed, and for a tapped
        // button its token (yes, no, a choice's letter, done, steps, drop), which may go with no words. It is a
        // chat message like any other, so everything below applies to it, the late rule
        // too; it is text only, and it never comes near a verdict.
        const about = body.about === undefined || body.about === null ? null : body.about;
        // Go ahead, or words, on a failure's card (board 72f95f18; lib/findings.mjs): `finding`
        // names the alert and carries the hash of the finding the card showed. Under the same
        // rules as an answer: text only, a tap may go with no words, and never both at once.
        const finding = body.finding === undefined || body.finding === null ? null : body.finding;
        // Look again (`again`; board d6cc41df) is a button alone: the lead reads the server's
        // line, so one that came with words of its own is refused.
        const again = isObject(finding) && finding.again === true;
        // An answer to the question of the day, or a part of a long one, or Swap (board 4ecc6e0d;
        // lib/story-question.mjs). It comes under `ref`, so that a server from before this, which
        // knows no such type, refuses it and never takes his words as a plain message.
        const asked = isObject(body.ref) && body.ref.type === 'story' ? body.ref : null;
        const tapped = (isObject(about) && typeof about.choice === 'string') || (isObject(finding) && finding.go === true) || again || (body.plain ?? null) !== null || asked?.swap === true;
        if (again && body.text.trim() !== '') throw new HttpError(400, 'Look again is sent with no words');
        // So is Send me the steps: the words in the box are his answer, still to be given.
        if (isObject(about) && about.choice === 'steps' && body.text.trim() !== '') throw new HttpError(400, 'Send me the steps is sent with no words');
        // And Drop it: words beside it could read as an answer to what he drops.
        if (isObject(about) && about.choice === 'drop' && body.text.trim() !== '') throw new HttpError(400, 'Drop it is sent with no words');
        if (body.text.trim() === '' && ids.length === 0 && !tapped) throw new HttpError(400, 'a message needs text or a file');
        if (about !== null) {
          if (!answers) throw new HttpError(400, 'answers on a card are off on this server');
          if (ids.length > 0 || (body.voice ?? null) !== null || (body.replyTo ?? null) !== null) throw new HttpError(400, 'an answer on a card is text only: no file, voice note or reply');
        }
        if (finding !== null) {
          if (!findings) throw new HttpError(400, 'findings on a card are off on this server');
          if (about !== null || ids.length > 0 || (body.voice ?? null) !== null || (body.replyTo ?? null) !== null) throw new HttpError(400, 'a message from a failure\'s card is text only: no file, voice note, reply or answer');
        }
        // What the message is about (build 19; lib/refs.mjs): `ref` names a board item, a Feed
        // post or a file by its type and id. Any chat message may carry one, with files, a voice
        // note or a reply too, but not one made from a card, which names its thing already.
        const ref = body.ref === undefined || body.ref === null || asked ? null : body.ref;
        if (ref !== null) {
          if (!refs) throw new HttpError(400, 'asking about a thing is off on this server');
          if (about !== null || finding !== null) throw new HttpError(400, 'a message from a card can\'t be about something else too');
          const refProblem = badRef(ref);
          if (refProblem) throw new HttpError(400, refProblem);
        }
        // An item In plain words (board 76738d41; lib/plain-words.mjs): the button alone, about a
        // board item, or `{ again: <message id> }` for one in place of the words he has. Its text
        // is the server's fixed words, so any that came with it is refused.
        const wantsPlain = (body.plain ?? null) !== null;
        const plainAgain = isObject(body.plain) && Object.keys(body.plain).join() === 'again' && isMessageId(body.plain.again) ? body.plain.again : null;
        if (wantsPlain) {
          if ((body.plain !== true && plainAgain === null) || ref?.type !== 'item') throw new HttpError(400, 'plain must be true, or { again } with a message\'s id, on a message about a board item');
          if (!plain) throw new HttpError(400, 'In plain words is off on this server');
          if (body.text.trim() !== '' || ids.length > 0 || (body.voice ?? null) !== null || (body.replyTo ?? null) !== null) throw new HttpError(400, 'In plain words is sent with no words, file, voice note or reply');
        }
        // His words and nothing else, and for Swap not even those.
        if (asked) {
          if (!story) throw new HttpError(400, 'the question of the day is off on this server');
          const storyProblem = badStory(asked);
          if (storyProblem) throw new HttpError(400, storyProblem);
          if (about !== null || finding !== null || wantsPlain || ids.length > 0 || (body.voice ?? null) !== null || (body.replyTo ?? null) !== null) throw new HttpError(400, 'an answer to the question of the day is text only: no file, voice note, reply or other thing');
          if (asked.swap === true && body.text.trim() !== '') throw new HttpError(400, 'Swap is sent with no words');
          if (body.text.length > STORY_PART_MAX) throw new HttpError(400, `one part of an answer has at most ${STORY_PART_MAX} characters`);
        }
        const timeProblem = badTime(body);
        if (timeProblem) throw new HttpError(400, timeProblem);
        // Looked up as it is now, before the uploads are counted, since it takes a moment: one
        // that is gone, or can't be read, is refused in fixed words and nothing is stored.
        let referred = null;
        if (ref !== null) {
          referred = await refs.take(ref);
          if (!referred.ok) {
            log(`chat: a message about ${ref.type === 'item' ? 'a board item' : ref.type === 'post' ? 'a Feed post' : ref.type === 'try' ? 'a new thing to try' : 'a file'} from ${device.name} was not stored (${referred.status}${referred.body.refGone === true ? ', it is not there' : referred.status === 429 ? ', too many in an hour' : ', it could not be read'})`);
            return json(res, referred.status, referred.body);
          }
          // The same send, stored while this one looked.
          const twin = store.byClientId(body.clientId);
          if (twin) return json(res, 200, { id: twin.id, seq: twin.seq, duplicate: true });
        }
        // `gone` names the uploads this server does not hold for this device (an hour old, or
        // from before a restart): the page uploads those again and sends once more, under the
        // same clientId (web lib/orbit/send-files.js; board 3076dfea).
        const ups = ids.map(heldUpload).filter(up => up?.deviceId === device.id);
        if (ups.length < ids.length) return json(res, 400, { error: 'an attachment id is unknown or belongs to another device', gone: ids.filter(id => heldUpload(id)?.deviceId !== device.id) });
        const attachments = ups.map(up => up.attachment);
        // A voice note (board 0b4ca0a2): `voice: {id}` names one of this message's own
        // files, an audio upload of this device whose transcript is done
        // (lib/chat-voice.mjs take). The server, not the page, says how long it was and
        // whether the owner changed the text; the lead's copy starts with a note saying
        // so (lib/lead-text.mjs voiceNote). The audio alone goes without `voice`.
        let voiceMeta = null;
        if (body.voice !== undefined && body.voice !== null) {
          if (!voice) throw new HttpError(400, 'voice notes are off on this server');
          if (!isObject(body.voice) || !isAttachmentId(body.voice.id) || !ids.includes(body.voice.id)) throw new HttpError(400, 'voice must be { id } of one of this message\'s files');
          // Only an audio upload has a job (the upload route starts it).
          const job = voice.take(body.voice.id, device.id);
          if (!job) throw new HttpError(400, 'that file is not a transcribed voice note of this device');
          if (body.text.trim() === '') throw new HttpError(400, 'a voice note is sent with its text; the audio alone goes without `voice`');
          voiceMeta = { seconds: job.seconds, engine: job.engine, edited: body.text.trim() !== job.text.trim() };
        }
        // A first attempt that took too long to get here waits for the owner's tap
        // (lib/chat-late.mjs); its uploads stay pending for the Send now. The dedup
        // above comes first, so a retry of a message already stored still answers 200.
        const at = now();
        const composedAt = composedAtOf(body, at);
        // An answer's question is matched against the board as it is now (answers.take):
        // refused with its own words when the item changed, is finished or gone, asks
        // nothing any more, or has its answer already (a second device, a second tap).
        // Nothing is stored then. Until this send ends, no other is taken for that item.
        let answer = null;
        if (about !== null) {
          answer = await answers.take(about);
          if (!answer.ok) {
            log(`chat: an answer on a card from ${device.name} was not stored (${answer.status}${answer.body.changed === true ? ', the question changed' : answer.body.answered === true ? ', it has an answer already' : answer.body.asked === true ? ', the steps were asked for already' : ''})`);
            return json(res, answer.status, answer.body);
          }
        }
        // The finding likewise, against the alerts and the reply as they are now (findings.take).
        let found = null;
        if (finding !== null) {
          found = findings.take(finding);
          if (!found.ok) {
            log(`chat: a message from a failure's card from ${device.name} was not stored (${found.status}${found.body.over === true ? ', the failure is over' : found.body.changed === true ? ', the finding changed' : found.body.answered === true ? ', Go ahead was given already' : found.body.asked === true ? ', he was asked to look again already' : ''})`);
            return json(res, found.status, found.body);
          }
        }
        // Taken unless one waits already, the item has its explanation as it reads now, or too many
        // wait (plain.take). Until this send ends, no other is taken for that item.
        let explain = null;
        if (wantsPlain) {
          explain = plain.take(ref.id, referred.copy, plainAgain);
          if (!explain.ok) {
            log(`chat: In plain words from ${device.name} was not stored (${explain.status}, ${explain.why})`);
            return json(res, explain.status, explain.body);
          }
        }
        // Any question of the queue takes his words, also one that is not open any more (story.take);
        // Swap is taken for today's open one alone.
        let told = null;
        if (asked) {
          told = await story.take(asked);
          if (!told.ok) {
            log(`chat: ${asked.swap === true ? 'a swap of the question' : 'an answer to the question'} of the day from ${device.name} was not stored (${told.status}, ${told.why})`);
            return json(res, told.status, told.body);
          }
        }
        try {
          // The same send, stored while this one looked.
          const twin = told && store.byClientId(body.clientId);
          if (twin) return json(res, 200, { id: twin.id, seq: twin.seq, duplicate: true });
          if (staleSend({ composedAt, confirmed: body.confirmed === true }, at)) {
            log(`chat: a message from ${device.name} written ${lateBy(at - composedAt)} ago was held for a tap, not stored`);
            return json(res, 409, { error: `this message was written at ${when(composedAt, at)} and reached the server only now, so it was not sent; send it again if it still holds`, stale: true, composedAt });
          }
          // The tap's time is kept on every send (sendMeta: meta.tappedAt), so the lead's copy
          // is judged late from the tap, not the arrival (Ultron's L2, board 52301e7b).
          const sent = referred ? { ...sendMeta(composedAt, at), ref: referred.ref, ...(explain ? { plain: explain.plain } : {}) } : sendMeta(composedAt, at);
          const meta = voiceMeta ? { ...sent, voice: voiceMeta } : answer ? { ...sent, about: answer.about } : found ? { ...sent, finding: found.finding } : told ? { ...sent, ref: told.ref } : sent;
          ids.forEach((id, i) => { pendingUploads.delete(id); savingUploads.set(id, { up: ups[i], saves: (savingUploads.get(id)?.saves ?? 0) + 1 }); });
          let m;
          try {
            m = await store.append({ from: 'jeff', kind: 'chat', text: explain ? PLAIN_SAY : told?.ref.swap ? SWAP_SAY : body.text, replyTo: body.replyTo ?? null, device: device.name, clientId: body.clientId, attachments, state: 'queued', meta });
          } finally {
            for (const id of ids) {
              const s = savingUploads.get(id);
              if (--s.saves > 0) continue;
              savingUploads.delete(id);
              // No message carries it, so the save failed: it waits for the next tap.
              if (!store.attachment(id)) pendingUploads.set(id, s.up);
            }
          }
          for (const id of ids) voice?.forget(id);
          if (referred) await refs.sent(referred.ref);
          return json(res, 200, { id: m.id, seq: m.seq });
        } finally {
          answer?.release();
          found?.release();
          explain?.release();
          told?.release();
        }
      }
      // A tap on the line about cards that refused themselves (NEXT §180): `ask` tells the lead that
      // the owner is here, in the server's own words, and `leave` only ends the line. Neither
      // answers a card. A route of its own, so a server from before it takes neither. A tap that
      // took over five minutes to get here says he is here when he may not be: he taps again.
      if (req.method === 'POST' && path === '/api/chat/refused') {
        writeAsOwner(req);
        const device = requireDevice(req);
        const body = await readBody(req);
        if (!isObject(body) || (body.act !== 'ask' && body.act !== 'leave')) throw new HttpError(400, 'act must be ask or leave');
        if (!Array.isArray(body.cards) || body.cards.length === 0 || body.cards.length > REFUSED_LINES_MAX || !body.cards.every(c => isObject(c) && isRequestId(c.id) && Number.isSafeInteger(c.relayedAt))) throw new HttpError(400, 'cards must be the ones the line showed, each { id, relayedAt }');
        // What the line only counted, by the key and the last time the status gave.
        const older = body.older ?? null;
        if (older !== null && !(isObject(older) && typeof older.key === 'string' && /^[0-9a-f]{16}$/.test(older.key) && Number.isSafeInteger(older.last))) throw new HttpError(400, 'older must be what the status said of them, { key, last }');
        const timeProblem = badTime(body);
        if (timeProblem) throw new HttpError(400, timeProblem);
        const at = now();
        const composedAt = composedAtOf(body, at);
        if (staleSend({ composedAt, confirmed: false }, at)) return json(res, 409, { error: 'that tap reached the server only now, so nothing was done with it; tap again', stale: true });
        const r = await store.answerRefused(body.cards.map(c => ({ id: c.id, relayedAt: c.relayedAt })), body.act, device.name, { meta: sendMeta(composedAt, at), older: older === null ? null : { key: older.key, last: older.last } });
        if (!r.ok) return json(res, 409, { error: 'this was answered already, on this device or another', over: true });
        log(`chat: the line about a card that refused itself was answered by ${device.name} (${body.act === 'ask' ? 'ask me again' : 'left'})`);
        return json(res, 200, { ok: true, connected: socket.status().channelConnected === true });
      }
      if (req.method === 'POST' && path === '/api/chat/attachments') {
        // Raw bytes, so no JSON to require: the origin rule alone, like a DELETE.
        deleteAsOwner(req);
        const device = requireDevice(req);
        await sweepUploads();
        if (waitingUploads(device.id) >= PENDING_UPLOADS_MAX) throw tooManyWait();
        const type = String(req.headers?.['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        // A paste too long for a message (lib/pasted-text.mjs): text, whatever it begins like, under the
        // server's own name for one. Its size is logged and nothing of what it says.
        if (type === PASTED_TYPE && req.headers?.[PASTE_HEADER] === '1') {
          const text = await readRaw(req, PASTE_BYTES_MAX, PASTE_SAY.long);
          const problem = pasteProblem(text);
          if (problem !== null) throw new HttpError(problem.status, problem.say);
          const p = await keepFile({ name: PASTED_NAME, type: PASTED_TYPE, data: text, textOnly: true });
          pendingUploads.set(p.id, { attachment: p, at: now(), deviceId: device.id });
          log(`chat: a pasted text of ${p.bytes} bytes came as a file from ${device.name}`);
          return json(res, 200, { id: p.id, name: p.name, type: p.type, bytes: p.bytes });
        }
        // A voice note (audio/mp4) only while voice notes are on and can run: config's
        // `chat.voice`, no `voice-off`, the helper built (lib/chat-voice.mjs available).
        const audio = type === AUDIO_TYPE && voice?.available() === true;
        if (!PAGE_ATTACHMENT_TYPES.has(type) && !audio) throw new HttpError(type === AUDIO_TYPE && voice ? 503 : 415, type === AUDIO_TYPE && voice ? 'voice notes are off on the Mac just now' : 'an upload is a jpeg, png, webp or heic image, or a pdf');
        const sent = await readRaw(req, ATTACHMENT_MAX_BYTES);
        // Sniffed before anything is written: the bytes decide, and a photo must
        // say photo and a PDF say PDF (`%PDF-`), never one dressed as the other.
        const sniffed = sniffType(sent) ?? (audio ? sniffAudio(sent) : null);
        if (!PAGE_ATTACHMENT_TYPES.has(sniffed) && !(audio && sniffed === AUDIO_TYPE)) throw new HttpError(415, audio ? 'the file is not an MP4 audio recording' : 'the file is not an image or a pdf');
        if ((sniffed === 'application/pdf') !== (type === 'application/pdf') || (sniffed === AUDIO_TYPE) !== audio) throw new HttpError(415, 'the file is not what its type says');
        const heic = sniffed === 'image/heic';
        const data = heic ? await heicToJpeg(sent, device) : sent;
        const given = url.searchParams.get('name') ?? (sniffed === 'application/pdf' ? 'file.pdf' : audio ? 'voice-note.m4a' : 'photo');
        const name = heic ? `${given.replace(/\.[^.]*$/, '') || 'photo'}.jpg` : given;
        const a = await keepFile({ name, type: heic ? 'image/jpeg' : type, data, audio });
        pendingUploads.set(a.id, { attachment: a, at: now(), deviceId: device.id });
        // Its transcript starts now; the page asks GET /api/chat/voice/<id> for it.
        if (audio) voice.enqueue({ id: a.id, path: store.attachmentPath(a.id), deviceId: device.id, device: device.name });
        return json(res, 200, { id: a.id, name: a.name, type: a.type, bytes: a.bytes, ...(audio ? { transcribing: true } : {}) });
      }
      const att = /^\/api\/chat\/attachments\/([a-f0-9]{32})$/.exec(path);
      if (req.method === 'GET' && att) {
        const device = requireDevice(req);
        // A file on a message is every device's; one still pending is its uploader's alone.
        let a = store.attachment(att[1]);
        if (!a) {
          const up = heldUpload(att[1]);
          if (up && up.deviceId === device.id) a = up.attachment;
        }
        if (!a) throw new HttpError(404, 'no such attachment');
        const gone = () => new HttpError(410, 'the file is gone');
        // A voice note plays in the page's <audio> and a video in its <video>, which Safari asks for
        // in byte ranges (`bytes=0-1` first) and won't play without a 206 (lib/file-part.mjs).
        if (a.type === AUDIO_TYPE || a.type === VIDEO_TYPE) {
          const { size, range, part } = await readPart(store.attachmentPath(att[1]), req.headers?.range).catch(() => { throw gone(); });
          const head = { 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': dispositionFor(a), 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin', 'Accept-Ranges': 'bytes' };
          if (range === 'unsatisfiable') { res.writeHead(416, { ...head, 'Content-Range': `bytes */${size}`, 'Content-Length': 0 }); return res.end(); }
          res.writeHead(range === null ? 200 : 206, { ...head, 'Content-Type': a.type, 'Content-Length': part.length, ...(range === null ? {} : { 'Content-Range': `bytes ${range.start}-${range.end}/${size}` }) });
          return res.end(part);
        }
        let data;
        try { data = await readFile(store.attachmentPath(att[1])); } catch { throw gone(); }
        // no-store, like the rest of the chat: a device that is revoked or lost keeps
        // no copy of a photo in its cache, and a re-read over the tailnet is cheap.
        res.writeHead(200, { 'Content-Type': a.type, 'Content-Length': data.length, 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': dispositionFor(a), 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" });
        return res.end(data);
      }

      // ---- a voice note's transcript (lib/chat-voice.mjs): its uploader's alone ----
      const vn = /^\/api\/chat\/voice\/([a-f0-9]{32})$/.exec(path);
      if (req.method === 'GET' && vn) {
        const device = requireDevice(req);
        const st = voice ? voice.status(vn[1], device.id) : null;
        if (!st) throw new HttpError(404, 'no such voice note');
        return json(res, 200, st, NO_STORE);
      }

      // ---- the stream (§2.4) ----
      if (req.method === 'GET' && path === '/api/chat/stream') {
        const device = requireDevice(req);
        const lastId = Number.parseInt(req.headers?.['last-event-id'] ?? url.searchParams.get('after') ?? '', 10);
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
        res.write(`retry: 3000\n\n`);
        // (`approvals`: what the last status sent here said, sendStatus. `holds`: the page says that it
        // knows a message may wait for the lead's turn to end, oldPageOpen.)
        const entry = { res, deviceId: device.id, approvals: null, holds: url.searchParams.get('holds') === '1', stop: () => { clearInterval(timer); unsubscribe(); } };
        sendStatus(entry, state());
        if (Number.isInteger(lastId)) {
          for (const m of store.list({ after: lastId, limit: 100 })) writeEvent(res, 'message', m.seq, publicMessage(m));
          for (const m of store.refusedRows?.(lastId) ?? []) writeEvent(res, 'edit', null, publicMessage(m));
        }
        // The open requests, and those that timed out here unanswered in the last hour.
        for (const p of (store.cardPermissions ?? store.openPermissions)()) {
          const pub = pubPermission(p);
          writeEvent(res, 'permission', null, pub);
          logDenyOnly(p.requestId, pub, [entry], 'replayed');
        }
        const unsubscribe = store.subscribe(event => { const e = eventFor(event); if (e) writeEvent(res, ...e); });
        // Each ping re-checks the device: a revoke from any path ends the stream
        // within one ping, even when the revoke route's own close missed it.
        const timer = setInterval(() => {
          if (!devices.isActive(device.id)) { closeStreams(device.id, 'revoked'); return; }
          try { res.write(': ping\n\n'); } catch { /* gone */ }
          sendStatus(entry, state());
        }, pingMs);
        streams.add(entry);
        req.on('close', () => { streams.delete(entry); entry.stop(); streamClosedAt.set(device.id, now()); });
        return undefined;
      }

      // ---- search (lib/chat-search.mjs): read-only, a paired device, never logged ----
      if (req.method === 'GET' && path === '/api/chat/search') {
        requireDevice(req);
        return json(res, 200, searchAnswer(store, url.searchParams), NO_STORE);
      }

      // ---- notifications (§3) ----
      if (req.method === 'GET' && path === '/api/push/key') {
        const device = requireDevice(req);
        if (!push?.on()) throw new HttpError(503, 'notifications are not set up on the server yet');
        return json(res, 200, { key: push.publicKey(), subscribed: devices.hasPush(device.id) }, NO_STORE);
      }
      if (req.method === 'POST' && path === '/api/push/subscription') {
        writeAsOwner(req);
        const device = requireDevice(req);
        if (!push?.on()) throw new HttpError(503, 'notifications are not set up on the server yet');
        const checked = checkSubscription(await readBody(req), { testHosts: push.testHosts ?? null });
        if (!checked.ok) throw new HttpError(400, checked.error);
        // Where a tap on a notification goes (notificationOrigin): the Serve name's
        // https origin, else null and a relative link.
        const origin = notificationOrigin(req.headers?.origin, notifyHosts);
        const r = await devices.setPush(device.id, { ...checked.subscription, origin });
        if (!r.ok) throw new HttpError(r.status, r.error);
        log(`push: ${device.name} turned notifications on`);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'DELETE' && path === '/api/push/subscription') {
        deleteAsOwner(req);
        const device = requireDevice(req);
        await devices.setPush(device.id, null);
        log(`push: ${device.name} turned notifications off`);
        return json(res, 200, { ok: true });
      }

      // ---- verdicts and status ----
      const perm = /^\/api\/chat\/permission\/([A-Za-z0-9_-]{1,64})$/.exec(path);
      if (req.method === 'POST' && perm) return await verdict(req, res, perm[1]);
      if (req.method === 'GET' && path === '/api/chat/status') {
        const device = requireDevice(req);
        // `device` is the asking device's own id and name (the Chat tab's settings
        // sheet marks "this device" with it); never another device's.
        return json(res, 200, { ...state(), seq: store.seq, epoch: store.epoch, streams: streams.size, device: { id: device.id, name: device.name, approver: device.approver === true }, shortcutKeys: shortcutKeys === true, voice: voice?.available() === true }, { 'Cache-Control': 'no-store' });
      }
      return json(res, 404, { error: 'not found' });
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) console.error('chat route error', path, err);
      if (err instanceof HttpError && err.login === true) {
        const route = chatRouteName(req.method, path);
        countLoginRefusal(route, LOGIN_REFUSAL_REASON, loginRefusalFirstLine(route));
      }
      if (res.headersSent) return res.end();
      if (code === 413) { res.writeHead(413, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', Connection: 'close' }); return res.end(JSON.stringify({ error: String(err.message) })); }
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) });
    }
  }

  // A verdict (design §5.1 step 7, with Ultron's order): the login, the write guard,
  // the mode (off answers 403 to any caller from the owner's login), the device (a refusal with no device locks nobody
  // out), its lockout, the Origin rule, then the body: Allow needs mode
  // "on" and an approver device, and the store checks the request is open, the
  // `shown` hash matches and nothing makes it Deny-only now. Every refusal after the
  // device is known counts toward its lockout, and changes nothing, except a card that
  // changed under the tap (below), which still counts toward the tap limits.
  // The limits (20 a minute, 30 an hour) are looked at first and said last (NEXT §209): a
  // tap past one answers nothing, but it goes through every check above, and what any of
  // them refuses is refused for that and counted. Only one that had nothing against it but
  // its pace, or a card that changed under it, is refused for the pace, and that counts
  // toward nothing for a device that may approve; for one that may not, it counts as any
  // refusal does. Ten of the uncounted ones in ten minutes are told, once an hour at most
  // (`noteTooFast`, NEXT §211): an alert, and nothing is held back for it.
  // The device is read again once the body is in: one that was revoked meanwhile gets the 401
  // of a device that is not paired, and one whose approver mark went may not allow.
  // The owner's login comes first of all (board a12184bc, as fe4d2bfe for a heal tap;
  // before the write guard and the mode since N1): a caller that is not the owner gets
  // the login's 403, counted in the log, never toward `approvals-anonymous`.
  async function verdict(req, res, requestId) {
    writeAsOwner(req);
    if (!approvals || approvals.mode() === 'off') throw new HttpError(403, 'approvals are off on this server');
    const deviceNow = () => { try { return requireDevice(req); } catch (err) { approvals.noteAnonymousRefusal(); throw err; } };
    let device = deviceNow();
    // `why` is a key of CARD_REASONS (lib/taps-refused-text.mjs); it changes nothing here.
    const told = why => { taps?.refused(device, why); };
    const refuse = (status, error, why) => { approvals.noteRefusal(device.id, device.name); told(why); log(`chat: a verdict from ${device.name} was refused (${status}: ${error})`); return new HttpError(status, error); };
    // The page says when to try again from `limit` and `retryAfter` (lib/orbit/chat.js, tapWait).
    const sayLimit = (l, error = l.error) => json(res, l.status, { error, limit: l.limit, retryAfter: l.retryAfter }, { 'Retry-After': String(l.retryAfter) });
    const limited = approvals.check(device.id);
    if (limited?.limit === 'lockout') { refuse(limited.status, limited.error, limited.limit); return sayLimit(limited); }
    const originProblem = verdictOriginProblem(req.headers, notifyHosts);
    if (originProblem) throw refuse(403, originProblem, 'place');
    if (!limited) approvals.noteTap(device.id);
    let body;
    try { body = await readBody(req, VERDICT_BODY_MAX); } catch (err) { if (err instanceof HttpError) { if (limited) refuse(err.status, err.message, 'form'); else told('form'); } throw err; }
    // Revoked, or no approver any more, while the body was on its way.
    try { device = deviceNow(); } catch (err) { log(`chat: a verdict from ${device.name} was refused (${err.status}: ${err.message}); it was on its way when the device was revoked`); throw err; }
    // Locked out while the body was on its way (other taps of this device, refused meanwhile).
    const since = approvals.check(device.id);
    if (since?.limit === 'lockout') { refuse(since.status, since.error, since.limit); return sayLimit(since); }
    const behavior = isObject(body) ? body.behavior : null;
    const shown = isObject(body) && typeof body.shown === 'string' ? body.shown : null;
    if (behavior !== 'allow' && behavior !== 'deny') throw refuse(400, 'behavior must be allow or deny', 'form');
    if (!/^[a-f0-9]{64}$/.test(shown ?? '')) throw refuse(400, 'shown must be the hash of what the card showed', 'form');
    if (behavior === 'allow') {
      if (approvals.mode() !== 'on') throw refuse(403, 'approvals are Deny only for now; allow this one in the terminal at the Mac mini', 'denyonly');
      if (device.approver !== true) throw refuse(403, 'this device may not allow; answer in the terminal at the Mac mini');
    }
    // Before an Allow is checked against what the card showed: let the gate look again,
    // so a parity card whose exact text was just disputed has lost it, and a tap made on
    // the old card is refused as stale (409) instead of allowing a text that may be false.
    // Not before a Deny: Deny always works.
    if (behavior === 'allow') { const cur = store.permission(requestId); if (cur?.state === 'open') approvals.reasonsNow(cur); }
    const r = await store.answerPermission(requestId, behavior, device.name, {
      shown, requireShown: true, judge: limited !== null,
      allowProblem: p => { const why = approvals.reasonsNow(p); return why.length ? `allow this one in the terminal at the Mac mini: ${why[0]}` : null; }
    });
    // Past a limit: the store only judged it. What it would refuse is refused below, as ever.
    if (limited && (r.ok || r.changed === true)) {
      if (device.approver !== true) approvals.noteRefusal(device.id, device.name);
      else approvals.noteTooFast(device.id, device.name);
      told(limited.limit);
      const why = r.ok ? 'only too fast, so not counted' : 'too fast, on a card that changed under it, so not counted';
      log(`chat: a verdict from ${device.name} was refused (429: ${limited.error}); ${device.approver === true ? why : 'counted'}`);
      return sayLimit(limited, `${limited.error}: this tap was not taken${device.approver === true ? ', and it is not counted as a wrong one' : ''}. Try again in ${limited.retryAfter < 120 ? `${limited.retryAfter} s` : `${Math.ceil(limited.retryAfter / 60)} min`}${limited.limit === 'hour' ? ', or answer on another device or at the Mac mini' : ''}`);
    }
    // A card that changed under the tap (the gate marked it after the page drew it) is
    // no wrong tap: it is not counted toward the lockout, and the answer carries the card
    // as it is now, so the page redraws it before anyone taps again (Ultron's L1).
    if (!r.ok && r.changed === true && r.request) {
      told('changed');
      log(`chat: a verdict from ${device.name} was refused (409: ${r.error}); the page gets the card again`);
      return json(res, 409, { error: r.error, changed: true, request: pubPermission(r.request) });
    }
    if (!r.ok) throw refuse(r.status, r.error, storeWhy(r));
    log(`chat: permission ${requestId} ${r.request.state} by ${device.name}`);
    if (behavior === 'allow') approvals.noteAllow();
    onEvent({ kind: 'verdict', requestId, behavior: r.request.state, device: device.name, tool: r.request.tool });
    return json(res, 200, { ok: true, state: r.request.state, answeredAt: r.request.answeredAt });
  }

  // Which paths this router owns.
  const owns = path => agentStop?.owns(path) === true || healTaps?.owns(path) === true || recover?.owns(path) === true || backup?.owns(path) === true || deviceChecks?.owns(path) === true || switches?.owns(path) === true || drill?.owns(path) === true || updates?.owns(path) === true || keep?.owns(path) === true || machineAsks?.owns(path) === true || release?.owns(path) === true || path.startsWith('/api/chat/') || path.startsWith('/api/pair/') || path.startsWith('/api/push/') || path === '/api/devices' || path.startsWith('/api/devices/');
  // How many devices hold a stream open now (the push rule later: none in 10 s means push).
  const streaming = () => new Set([...streams].map(s => s.deviceId));

  // Whether a device has a stream open ('open'), else when its last one closed, or
  // null if it never had one in this run: the 10 s rule (lib/chat-push.mjs).
  const lastStream = id => ([...streams].some(s => s.deviceId === id) ? 'open' : streamClosedAt.get(id) ?? null);

  // `uploadsWaiting`: how many files wait here for their message, which a restart would forget.
  // Whether a page from before lib/busy-hold.mjs is open anywhere: it calls a message stuck after two
  // minutes, on whichever device it was sent, and offers to restart the lead.
  const oldPageOpen = () => [...streams].some(s => !s.holds);
  return { handler, owns, streaming, lastStream, oldPageOpen, sweepUploads, uploadsWaiting: () => pendingUploads.size, chatState: () => state(), HEARTBEAT_FRESH_MS };
}

// The admin socket's router: `bin/chat-pair <code>` on the machine approves the
// pending code (the first device only, with nothing paired yet to approve from), lists
// the devices, and sets a device's approver mark (`chat-pair approver <name> on|off`,
// alerted through the device store's onEvent). Reachable only through the 0600 admin
// socket, which every process of this user can reach (Ultron's 12-08 M1, board
// 14c24c04): so a code is refused here once a device is paired (the device store's
// `machine`), and turning the mark on is only asked, and done after Face ID on an
// approver device, whenever one holds a passkey (`asks`, lib/machine-asks.mjs; 202
// with the ask and its ticket, then POST /admin/ask until it ends). With no passkey
// on any approver there is nobody to ask, and the mark is set as before. Turning it
// off takes power away and is done at once, except for the last device that holds a
// passkey: its passkey goes with the mark, which would hand the socket its old reach
// back, so that off is asked too and the device's own Face ID confirms it (board
// 5cf02159; `asks.takeAway`). A passkey's code is confirmed here only while no approver
// device holds a passkey (the very first; lib/stepup.mjs refuses any later one, board
// 0a4fdfbb).
//
// A router given Face ID (`stepUp`) but not its asks would do from the socket's word
// what it may only ask: it changes no mark and confirms no passkey (Ultron's 12-08 L9).
// One given neither is a server with no Face ID at all, where there is nobody to ask.
export const ADMIN_NO_ASKS = 'this server has Face ID but was started without its asks, so the admin socket changes no approver mark and confirms no passkey; restart it from a whole build';
export function createAdminRouter({ devices, onEvent = () => {}, stepUp = null, asks = null }) {
  const unguarded = stepUp !== null && asks === null;
  // The pairing files' guard (lib/pair-files.mjs, board 087549a9): while devices.json or
  // passkeys.json could not be read as this server writes it, or is gone, "nobody is
  // paired" and "nobody has Face ID" are not known, so the socket grants none of the
  // three things it grants in those states. Said here first, and reported; the stores
  // refuse by themselves too.
  const closedCheck = () => {
    const shut = devices.closed?.() ?? null;
    if (!shut) return;
    onEvent({ kind: 'machine-refused', what: 'closed' });
    throw new HttpError(503, shut);
  };
  return async function handler(req, res) {
    const path = new URL(req.url, 'http://unix').pathname;
    try {
      if (req.method === 'POST' && path === '/admin/approve') {
        const body = await readBody(req);
        closedCheck();
        const r = await devices.approve(isObject(body) ? body.code : null, { by: 'chat-pair on this machine', machine: true });
        if (!r.ok) {
          if (r.paired === true) onEvent({ kind: 'machine-refused', what: 'pairing' });
          throw new HttpError(r.status, r.error);
        }
        onEvent({ kind: 'pairing-approved', by: 'chat-pair', name: r.name });
        return json(res, 200, { ok: true, name: r.name });
      }
      if (req.method === 'POST' && path === '/admin/approver') {
        const body = await readBody(req);
        const which = isObject(body) ? body.device : null;
        const on = isObject(body) ? body.on : null;
        if (unguarded) throw new HttpError(503, ADMIN_NO_ASKS);
        closedCheck();
        if (on === false && asks) {
          const found = devices.find(which);
          if (!found.ok) throw new HttpError(found.status, found.error);
          const target = found.device;
          // By its id, as found now, like `on` below.
          const t = await asks.takeAway({
            kind: 'approver-off', device: { id: target.id, name: target.name },
            act: ({ by }) => devices.setApprover(target.id, false, by ? `chat-pair on this machine, with Face ID on ${by}` : undefined)
          });
          if (!t.ok) throw new HttpError(t.status, t.error);
          if (t.asked) return json(res, 202, { pending: true, device: { id: target.id, name: target.name }, ask: askFields(t.ask), ticket: t.ask.ticket }, NO_STORE);
          if (!t.result.ok) throw new HttpError(t.result.status, t.result.error);
          return json(res, 200, { ok: true, changed: t.result.changed, device: t.result.device });
        }
        if (on === true && asks?.needed()) {
          const found = devices.find(which);
          if (!found.ok) throw new HttpError(found.status, found.error);
          const target = found.device;
          if (target.approver) return json(res, 200, { ok: true, changed: false, device: { id: target.id, name: target.name, approver: true } });
          // By its id, as found now: a rename or a second device of that name can't move the ask.
          const a = asks.open({ kind: 'approver-on', device: { id: target.id, name: target.name }, run: ({ by }) => devices.setApprover(target.id, true, `chat-pair on this machine, with Face ID on ${by}`) });
          if (!a.ok) throw new HttpError(a.status, a.error);
          return json(res, 202, { pending: true, device: { id: target.id, name: target.name }, ask: askFields(a), ticket: a.ticket }, NO_STORE);
        }
        const r = await devices.setApprover(which, on);
        if (!r.ok) throw new HttpError(r.status, r.error);
        return json(res, 200, { ok: true, changed: r.changed, device: r.device });
      }
      // The caller of an ask reads its outcome with the ticket it was given, or gives up.
      if (req.method === 'POST' && (path === '/admin/ask' || path === '/admin/ask/cancel') && asks) {
        const body = await readBody(req);
        const r = (path === '/admin/ask' ? asks.outcome : asks.cancel)(isObject(body) ? body.id : null, isObject(body) ? body.ticket : null);
        if (!r.ok) throw new HttpError(r.status, r.error);
        return json(res, 200, r, NO_STORE);
      }
      // `chat-pair passkey <CODE>`: shows which device set up Face ID for stops (GET, with
      // `how`: 'code' when the Mac confirms it, 'ask' when a holder's Face ID does), then
      // confirms the very first one with the code and the device name typed back
      // (lib/stepup.mjs). Once an approver device holds a passkey the store refuses, and
      // the try is reported.
      if (req.method === 'GET' && path === '/admin/passkey' && stepUp) return json(res, 200, { pending: stepUp.pendingInfo() });
      if (req.method === 'POST' && path === '/admin/passkey' && stepUp) {
        if (unguarded) throw new HttpError(503, ADMIN_NO_ASKS);
        const body = await readBody(req);
        closedCheck();
        const r = await stepUp.confirm(isObject(body) ? body.code : null, { isApprover: asks.isApprover, name: isObject(body) ? body.name : null });
        if (!r.ok) {
          if (r.holder === true) onEvent({ kind: 'machine-refused', what: 'passkey' });
          throw new HttpError(r.status, r.error);
        }
        return json(res, 200, { ok: true, name: r.name });
      }
      if (req.method === 'GET' && path === '/admin/devices') return json(res, 200, { devices: devices.list(), pending: devices.pendingCode() !== null });
      // `chat-pair forget-revoked`: takes the revoked rows it lists out of devices.json
      // (board f590c8c1). Done at once, with no ask: a revoked row grants nothing, so
      // nothing anyone may do changes with it (the device store, forgetRevoked). Every
      // call that takes one out is alerted. Closed, it is refused like the rest.
      if (req.method === 'POST' && path === '/admin/devices/forget') {
        const body = await readBody(req);
        closedCheck();
        const r = await devices.forgetRevoked(isObject(body) ? body.ids : null);
        if (!r.ok) throw new HttpError(r.status, r.error);
        return json(res, 200, { ok: true, forgotten: r.forgotten, kept: r.kept, missing: r.missing });
      }
      return json(res, 404, { error: 'not found' });
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (code === 500) console.error('chat admin error', path, err);
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) });
    }
  };
}
