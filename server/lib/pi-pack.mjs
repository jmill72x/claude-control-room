// The pack for the Pi (docs/readme/a-pack-for-the-pi.md): while this Mac is off, a small machine beside it can
// still ring JarvisOS on the owner's iPhone, and it holds no key to do it with. Once an hour it is handed this
// pack: five messages, each finished and encrypted for the phone here, and eight passes for Apple's push service,
// each signed here and good for one piece of the next seven days. The whole pack is signed too, so the Pi keeps
// none that was changed or put together from two. Whoever takes the pack can ring those five messages until the
// last pass ends. He can't write one, and can't make a pass.
//
// It is made afresh for each request from what the server holds in memory, and kept nowhere: no file, no cache.
//
// It is handed out on a Unix socket of its own (0600, in the 0700 state folder), never on the TCP port and not on
// the admin socket: whoever can reach this one gets a pack and nothing else. Only while config's `piPack.enabled`
// is true is there a socket at all.
//
// No pass, push address, key or message goes into a log line, an answer's error or anything else here. An error
// that was caught is never repeated, not even its name: its text could quote what was being made.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { chmod as fsChmod, link, lstat, unlink } from 'node:fs/promises';
import { checkSocketDir, socketAnswering } from './chat-listen.mjs';
import { payloadFor } from './chat-push.mjs';
import { PI_MESSAGES } from './pi-words.mjs';
import { encrypt, es256, vapidJwt } from './webpush.mjs';

export const PI_PACK_SOCKET = 'pi-pack.sock';
export const PI_PACK_PATH = '/pi-pack';
export const PI_PACK_MAX = 64 * 1024;
export const DEVICES_MAX = 4;
export const APPLE = 'https://web.push.apple.com';
// The one shape of address the Pi takes. lib/webpush.mjs allows more (any host of Apple's push service), but the
// passes name this host alone.
const ENDPOINT = /^https:\/\/web\.push\.apple\.com\/[A-Za-z0-9_-]+$/;

// Seven days in eight pieces of 21 hours, edge to edge. A pass ends an hour after its piece does. Apple refuses
// one that ends more than 24 hours after it is used, so at the piece's first second there are two hours to
// spare, and at its last second one: enough for a clock that is a little off at either end.
export const PASSES = 8;
export const PASS_S = 21 * 3600;
export const PASS_SPARE_S = 3600;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// config's `piPack`: on only with `"enabled": true`.
export function readPiPackConfig(config) {
  const raw = config?.piPack;
  const problems = [];
  if (raw === undefined || raw === null) return { on: false, problems };
  if (!isObject(raw)) return { on: false, problems: ['piPack is not an object; no pack is made for the Pi'] };
  if (Object.keys(raw).some(k => k !== 'enabled')) problems.push('piPack has a key that is not a setting (only "enabled" is); it is ignored');
  if (raw.enabled !== true && raw.enabled !== false && raw.enabled !== undefined) problems.push('piPack.enabled must be true or false; no pack is made for the Pi');
  return { on: raw.enabled === true, problems };
}

// Which devices are iPhones. A device's row has no kind, so its name says it ("Sam's iPhone", as the page
// suggests when it is paired), or that it was counted from its own page, which only an iPhone's page can do
// (lib/backup-routes.mjs). One whose name says iPad never is.
export const isPhone = (device, countedIds = []) => !/\bipad\b/i.test(device.name) && (/\biphone\b/i.test(device.name) || countedIds.includes(device.id));

export function makePasses({ vapid, made }) {
  return Array.from({ length: PASSES }, (_, i) => {
    const from = made + i * PASS_S;
    const token = vapidJwt({ audience: APPLE, subject: vapid.subject, privateKey: vapid.privateKey, now: from * 1000, ttlS: PASS_S + PASS_SPARE_S });
    return { from, to: from + PASS_S, authorization: `vapid t=${token}, k=${vapid.publicKey}` };
  });
}

const makeMessages = push => Object.fromEntries(Object.entries(PI_MESSAGES).map(([word, { ttl, urgency }]) => {
  const plaintext = Buffer.from(JSON.stringify(payloadFor('pi', push.origin, word)));
  return [word, { ttl, urgency, body: encrypt({ plaintext, uaPublic: push.keys.p256dh, authSecret: push.keys.auth }).toString('base64') }];
}));

// The iPhones that take notifications now and have an address the Pi takes, and how many have another.
function phonesOf(devices) {
  const counted = devices.countedIds();
  const all = devices.pushTargets().filter(d => isPhone(d, counted));
  const phones = all.filter(d => ENDPOINT.test(d.push.endpoint));
  return { phones, others: all.length - phones.length };
}

// The pack, or null: with no iPhone to send to, or (`noKey`) with no push key. `leftOut`: how many iPhones have an
// address or keys no message can be made for.
export function makePack({ devices, vapid, now = Date.now() }) {
  if (!vapid) return { pack: null, leftOut: 0, noKey: true };
  const { phones, others } = phonesOf(devices);
  const made = Math.floor(now / 1000);
  const list = [];
  for (const { push } of phones) {
    try { list.push({ kind: 'iphone', endpoint: push.endpoint, messages: makeMessages(push) }); } catch { /* left out */ }
  }
  const leftOut = others + phones.length - list.length;
  if (list.length === 0) return { pack: null, leftOut };
  return { pack: { v: 2, made, passes: makePasses({ vapid, made }), devices: list.slice(0, DEVICES_MAX) }, leftOut };
}

// The pack as the Pi is handed it: its JSON on one line, then a signature over SIGNED_AS, a line break and the exact
// bytes of that line. The same key signs the passes, and a pass's signed text never holds a line break, so neither
// signature can stand in for the other. Another form of the pack gets another SIGNED_AS.
export const SIGNED_AS = 'jarvisos-pi-pack-2';
export function signedPack(pack, { privateKey }) {
  const line = JSON.stringify(pack);
  return `${line}\n${es256(`${SIGNED_AS}\n${line}`, privateKey)}\n`;
}

// What nobody would see otherwise, looked at every PASS_MS (`pass`) and at each pack that is handed out
// (`handedOut`). The Pi asks once an hour. So two packs inside SOON_MS are said, once a day at most, and every 24
// hours how many there were. In memory only: a restart begins the day anew.
// And with the setting on, no push key or no iPhone for NOBODY_MS is one line in the Feed: the Pi's last pack runs
// out without a word, because an answer of "off" is nothing to worry about there. The look only asks for the two; it
// makes and signs nothing. `feed` resolves to what sendFeedAlertOnce answers, and the line counts as said once it
// may have gone.
export const PASS_MS = 5 * 60e3;
export const SOON_MS = 30 * 60e3;
export const DAY_MS = 24 * 3600e3;
export const NOBODY_MS = 2 * 3600e3;
export const NOBODY_WORDS = Object.freeze({
  phone: 'The Pi can\'t ring your iPhone while the Mac mini is off: for two hours there has been no iPhone to send to. Check that notifications are on there (Chat\'s settings), and that its name in the device list says iPhone.',
  key: 'The Pi can\'t ring your iPhone while the Mac mini is off: for two hours JarvisOS has had no push key, so no device gets notifications.'
});
export function createPackWatch({ devices, vapid, now = () => Date.now(), log = console.log, feed = async () => null }) {
  let last = null, soonSaid = false, count = 0, dayFrom = now();
  let nobodyFrom = null, told = false, telling = false;
  const handedOut = () => {
    const at = now();
    if (last !== null && at - last < SOON_MS && !soonSaid) { soonSaid = true; log('pi pack: two were handed out within 30 minutes; the Pi asks once an hour'); }
    last = at;
    count++;
  };
  const pass = async () => {
    const at = now();
    if (at - dayFrom >= DAY_MS) {
      log(`pi pack: ${count} handed out in the last 24 hours`);
      count = 0; dayFrom = at; soonSaid = false;
    }
    let missing = vapid ? 'phone' : 'key';
    try { if (vapid && phonesOf(devices).phones.length > 0) missing = null; } catch { /* a list that can't be read: nobody either */ }
    if (missing === null) { nobodyFrom = null; told = false; return; }
    nobodyFrom ??= at;
    if (told || telling || at - nobodyFrom < NOBODY_MS) return;
    telling = true;
    try { const r = await feed(NOBODY_WORDS[missing]); told = r?.sent === true || r?.maybe === true; } catch { /* tried again at the next look */ }
    telling = false;
  };
  return { handedOut, pass };
}

// `GET /pi-pack`, and nothing else. `log` hears a line only when it differs from the last one, so a phone that
// was taken off is one line and not one an hour.
export function createPiPackHandler({ devices, vapid, now = () => Date.now(), log = console.log, handedOut = () => {} }) {
  let last = null;
  const say = line => { if (line !== last) { last = line; log(`pi pack: ${line}`); } };
  const answer = (res, status, text, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-store', Connection: 'close' });
    res.end(text);
  };
  return (req, res) => {
    if (req.method !== 'GET' || req.url !== PI_PACK_PATH) return answer(res, 404, '{"error":"not found"}');
    let text = null, leftOut = 0, count = 0, noKey = false;
    try {
      const made = makePack({ devices, vapid, now: now() });
      leftOut = made.leftOut;
      noKey = made.noKey === true;
      count = made.pack?.devices.length ?? 0;
      if (made.pack !== null) text = signedPack(made.pack, vapid);
      if (text !== null && Buffer.byteLength(text) > PI_PACK_MAX) throw new Error('too long');
    } catch {
      say('one could not be made');
      return answer(res, 500, '{"error":"failed"}');
    }
    const left = leftOut > 0 ? `; ${leftOut} left out, its push address or keys are not as expected` : '';
    if (text === null) {
      say(noKey ? 'asked for, and there is no push key' : `asked for, and there is no iPhone to send to${left}`);
      return answer(res, 503, '{"error":"off"}');
    }
    say(`handed out, for ${count} iPhone${count === 1 ? '' : 's'}${left}`);
    handedOut();
    return answer(res, 200, text, 'text/plain; charset=utf-8'); // two lines, so no JSON document
  };
}

// ---- the socket ----

// One caller, once an hour: this many open at a time, and the system turns the next away.
export const MAX_OPEN = 4;

const sameFile = (a, b) => a !== null && b !== null && a.dev === b.dev && a.ino === b.ino;
// What is at the path itself (a link is not followed), or null for nothing.
async function at(path) {
  try { return await lstat(path, { bigint: true }); } catch (err) { if (err?.code === 'ENOENT') return null; throw err; }
}

// A socket file that an earlier run of this server left behind is taken away: this user's, a socket, and nobody
// answers on it. Anything else stays. Gives the reason the path can't be used, or null.
export async function clearLeftover(path, { uid = process.getuid(), timeoutMs } = {}) {
  const [problem] = await checkSocketDir(path, { uid });
  if (problem) return problem;
  try {
    const found = await at(path);
    if (found === null) return null;
    if (!found.isSocket() || found.uid !== BigInt(uid)) return `something else is at ${path}, and it is left alone`;
    if (await socketAnswering(path, timeoutMs)) return `a server already answers on ${path}, and it is left alone`;
    if (!sameFile(found, await at(path))) return `what is at ${path} changed just now, and it is left alone`;
    await unlink(path);
    return null;
  } catch (err) {
    return `the path ${path} could not be looked at (${err?.code ?? 'error'})`;
  }
}

// Listening on `path`, or the reason it does not. The socket is made under a name of its own, closed to others,
// and only then given its real name, which the system refuses when anything has that name by then. That also
// keeps what is there safe later: Node deletes the name it listened on when a server closes, whoever's file has
// it by then, and that is the first name, which is gone. `close` takes the real name away only from this socket.
export async function openPackSocket({ path, handler, uid = process.getuid(), timeoutMs, chmod = fsChmod }) {
  const problem = await clearLeftover(path, { uid, timeoutMs });
  if (problem !== null) return { server: null, problem };
  const first = `${path}.${randomBytes(4).toString('hex')}`;
  const server = createServer({ headersTimeout: 5e3, requestTimeout: 10e3 }, handler);
  server.maxConnections = MAX_OPEN;
  const stop = () => new Promise(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(first, resolve); });
    await chmod(first, 0o600);
    const mine = await at(first);
    if (!mine?.isSocket() || mine.uid !== BigInt(uid) || (mine.mode & 0o777n) !== 0o600n) throw Object.assign(new Error(), { code: 'not closed to others' });
    await link(first, path);
    await unlink(first);
    const close = async () => {
      if (sameFile(mine, await at(path).catch(() => null))) await unlink(path).catch(() => {});
      await stop();
    };
    return { server, problem: null, close };
  } catch (err) {
    await stop(); // this takes the first name away too
    return { server: null, problem: `the socket did not start (${err?.code ?? 'error'})` };
  }
}

// At the server's start. `from`: the paired devices and the push key, or null when the chat did not start. Off,
// there is no socket, and one that an earlier run left goes too. Never throws: the rest of the server runs either way.
export async function startPiPack({ on, from, path, uid, feed, log = console.log, logError = console.error, every = setInterval }) {
  if (!on || from === null) {
    await clearLeftover(path, { uid });
    log(`pi pack: off${on ? ', because the chat did not start' : ''}`);
    return null;
  }
  const watch = createPackWatch({ ...from, log, feed });
  const opened = await openPackSocket({ path, uid, handler: createPiPackHandler({ ...from, log, handedOut: watch.handedOut }) });
  if (opened.server === null) { logError(`pi pack: off: ${opened.problem}`); return null; }
  opened.server.on('error', () => logError('pi pack: the socket failed; off until a restart'));
  log(`pi pack: on, socket at ${path}`);
  void watch.pass();
  every(() => void watch.pass(), PASS_MS).unref();
  return opened;
}
