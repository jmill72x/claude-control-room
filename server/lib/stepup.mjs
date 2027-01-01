// Face ID step-up (war room slice 2, docs/design/2026-11-13-war-room-stop.md §4): a
// WebAuthn platform passkey per approver device, asked for before a Stop and nothing
// else. Verified here with node:crypto alone: ES256 only, attestation "none", no CBOR
// reader. The browser hands over the credential's public key as SPKI
// (AuthenticatorAttestationResponse.getPublicKey()); the authenticator data must
// carry the same key's x and y as COSE byte strings, so the key the page sends is the
// one the authenticator made.
//
// Registration: an approver device asks for options, makes the passkey (Face ID),
// and posts it; the server keeps it pending. Nothing is trusted until it is confirmed,
// one of two ways:
//
//   the very first passkey (no approver device holds one yet): by its 6-letter code on
//   the machine (`bin/chat-pair passkey <CODE>`, the admin socket), the same confirm a
//   first pairing takes, and only at a terminal: chat-pair refuses without a TTY, shows
//   the device name and set-up time, and the server wants that name typed back (Ultron's
//   medium, 11-13: any same-user process can reach the admin socket, so the confirm
//   needs a person reading it);
//
//   every later one, a device's replacement of its own included: with Face ID on a
//   device that already holds a passkey (`confirmMade`, reached only through an ask,
//   lib/machine-asks.mjs). The socket's confirm is refused from then on (board
//   0a4fdfbb, Ultron's 12-08 medium: a process holding a device's cookie could make a
//   passkey of its own for that device and confirm it over the socket, which dropped
//   the real one). A replacement can be confirmed by the device's own old passkey,
//   which counts until the new one does.
//
// One pending at a time, 10 minutes (or as long as its ask waits), 3 wrong codes end
// it; a made passkey waiting to be confirmed blocks a new set-up until it is confirmed,
// refused or expires. A device's passkey goes with its revoke and with its approver
// mark (deviceEvent below), and a set-up it had waiting goes too, with the ask that
// was waiting on it (`handOver`'s `gone`).
//
// A passkey counts once its row is on disk: the file is written first, the list in
// memory changed after (Ultron's 12-09 low: a failed write used to leave the new
// passkey counting until the next start, while its card said it could not be done).
// And a row counts only for a device that is a paired approver when the file is read
// (`load`): one left behind by a stop between the two files' writes, or by a removal
// that could not be written, would count again if the mark came back.
//
// An assertion answers a challenge the server issued for one device and one purpose
// ("stop:<row id>"), used once, for 2 minutes. It must say the user was verified (UV),
// come from the page's own https origin, not cross-origin, name this device's
// credential, and its signature must check against the stored key. A sign count that
// moves must move up.
//
// The file is read once, at the start. One that is there and can't be read as this
// server writes it, or one that is gone, is not "no passkeys": the guard closes pairing
// for the run (`closed`, lib/pair-files.mjs; board 087549a9), and then no set-up starts,
// no passkey is confirmed from the socket or by an ask, and the file is not written.
import { writeFile, rename, unlink } from 'node:fs/promises';
import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify as verifySig } from 'node:crypto';
import { newCode, onlyFields } from './chat-devices.mjs';
import { readRows, NOT_WRITTEN } from './pair-files.mjs';

export const REGISTER_TTL_MS = 10 * 60e3;
export const REGISTER_ATTEMPTS = 3;
export const CHALLENGE_TTL_MS = 2 * 60e3;
export const CHALLENGES_PER_DEVICE = 5;
export const B64URL_MAX = 4096;
// At most one "passkey made, waiting for its code" alert per device in this window.
export const PENDING_ALERT_MS = 10 * 60e3;
export const SOCKET_CONFIRM_REFUSED = 'an approver device already has Face ID, so this Mac no longer confirms a passkey: a new one is confirmed with Face ID on a device that has it (the card in its Chat tab)';
const FLAG_UP = 0x01, FLAG_UV = 0x04, FLAG_AT = 0x40;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const sha256 = buf => createHash('sha256').update(buf).digest();
const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
// A base64url field from the page, or null: bounded, and only the url alphabet.
export function b64(v, max = B64URL_MAX) {
  if (typeof v !== 'string' || v.length === 0 || v.length > max || !/^[A-Za-z0-9_-]+$/.test(v)) return null;
  return Buffer.from(v, 'base64url');
}

async function writeJson(path, value) {
  const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  try {
    await writeFile(tmp, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' });
    await rename(tmp, path);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

// clientDataJSON, checked for its type, challenge and origin; a reason or null.
export function clientDataProblem(buf, { type, challenge, origin }) {
  let d;
  try { d = JSON.parse(buf.toString('utf8')); } catch { return 'client data is not JSON'; }
  if (!isObject(d)) return 'client data is not an object';
  if (d.type !== type) return `client data is not ${type}`;
  if (typeof d.challenge !== 'string' || !same(d.challenge, challenge)) return 'the challenge does not match';
  if (typeof d.origin !== 'string' || d.origin !== origin) return 'the origin does not match';
  if (d.crossOrigin === true) return 'a cross-origin frame may not step up';
  return null;
}

// The fixed head of authenticator data: rpIdHash (32), flags (1), signCount (4).
export function authDataProblem(buf, rpId) {
  if (buf.length < 37) return { problem: 'authenticator data is too short' };
  if (!sha256(Buffer.from(rpId)).equals(buf.subarray(0, 32))) return { problem: 'the passkey is for another site' };
  const flags = buf[32];
  if (!(flags & FLAG_UP)) return { problem: 'the user was not present' };
  if (!(flags & FLAG_UV)) return { problem: 'the user was not verified (Face ID or the passcode)' };
  return { problem: null, flags, signCount: buf.readUInt32BE(33) };
}

// The credential id and the P-256 key in a registration's authenticator data: the id
// is read from the attested credential data (AAGUID 16, length 2, id), and the key is
// checked by finding COSE's x (-2) and y (-3) as 32-byte strings after it (0x21 0x58
// 0x20 x, 0x22 0x58 0x20 y). A reason or null.
export function attestedProblem(authData, credentialId, spkiDer) {
  if (!(authData[32] & FLAG_AT)) return 'no attested credential in the authenticator data';
  if (authData.length < 55) return 'attested credential data is too short';
  const idLen = authData.readUInt16BE(53);
  const id = authData.subarray(55, 55 + idLen);
  if (id.length !== idLen || !id.equals(credentialId)) return 'the credential id does not match the authenticator data';
  let jwk;
  try {
    const key = createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return 'only ES256 (P-256) passkeys are accepted';
    jwk = key.export({ format: 'jwk' });
  } catch { return 'the public key is not a key'; }
  const cose = authData.subarray(55 + idLen);
  const x = Buffer.concat([Buffer.from([0x21, 0x58, 0x20]), Buffer.from(jwk.x, 'base64url')]);
  const y = Buffer.concat([Buffer.from([0x22, 0x58, 0x20]), Buffer.from(jwk.y, 'base64url')]);
  if (cose.indexOf(x) < 0 || cose.indexOf(y) < 0) return 'the public key is not the one in the authenticator data';
  return null;
}

// A passkey's row as this server writes it: what the file's every entry must be.
export const isPasskeyRow = c => isObject(c) && typeof c.deviceId === 'string' && typeof c.credId === 'string' && typeof c.spki === 'string' && typeof c.rpId === 'string';
// What a copy of the pairing files takes of a row, as DEVICE_COPY_FIELDS is for a device's: what a Face ID
// check reads. The counter is one of them: without it, one answer of a cloned key would pass.
export const PASSKEY_COPY_FIELDS = Object.freeze(['deviceId', 'credId', 'spki', 'rpId', 'signCount']);
export const copiedPasskey = c => onlyFields(c, PASSKEY_COPY_FIELDS);

// Three of the refusals of a Face ID step, which `refused` below tells apart.
const NONE = 'set up Face ID on this device first', PLACE = 'this page is not where Face ID was set up', LATE = 'the Face ID check expired; try again';

// `closed()` is the pairing files' guard: words while this run may grant nothing, else
// null. `onSaved(count)` hears each write of the file, and how many passkeys count in
// what was written (the guard's note follows that: lib/pair-files.mjs, HELD_MARK).
// `readPause` is the wait between tries of a file that can't be read (readRows').
export function createStepUp({ path, now = () => Date.now(), onEvent = () => {}, closed = () => null, onSaved = () => {}, onRefused = () => {}, readPause, rpName = 'JarvisOS' }) {
  let creds = [];            // { deviceId, credId, spki, rpId, signCount, createdAt, confirmedBy }
  let file = { state: 'absent' }; // what the last load found at the path: 'read', 'absent' or 'broken' (readRows)
  let aside = [];            // rows on file that count for nothing, kept there: the device list could not be read (load)
  let pending = null;        // { deviceId, deviceName, challenge, rpId, origin, at, cred, code, attempts, id, asked, until, gone }
  const challenges = new Map(); // challenge -> { deviceId, purpose, rpId, origin, at }
  const alertedAt = new Map();  // device id -> when its last passkey-pending alert went
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };
  // The file is the passkeys that count plus the rows set aside, whatever `list` is to count.
  // Never over a file that was there and could not be read, and never in the place of one
  // a closed run did not find: what is on disk stays as it was found.
  async function write(list) {
    if (file.state === 'broken' || (file.state !== 'read' && closed())) throw Object.assign(new Error('the passkey list is closed: its file is not written'), { code: NOT_WRITTEN });
    await writeJson(path, [...list, ...aside]);
    file = { state: 'read' };
    try { onSaved(list.length); } catch { /* the guard's own trouble */ }
  }
  const persist = () => write(creds);
  const fileState = () => ({ ...file });
  // The guard's refusal, or null.
  const shut = () => { const why = closed(); return why ? { ok: false, status: 503, closed: true, error: String(why) } : null; };

  // Read the file. `isApprover(id)` says whether a device is a paired approver now: a
  // row for any other device counts for nothing from here on, even if its mark comes
  // back (Ultron's 12-09 low; a passkey belongs only to an approver, and goes with the
  // mark). `devicesRead` says whether the device list those answers come from was really
  // read. When it was, such rows are taken out of the file too, here, so the next start
  // does not find them beside a mark that returned. When it was not (the file missing,
  // unreadable or not a list), every device looks unpaired: the rows still count for
  // nothing, but they stay in the file, set aside and written back with every save, for
  // the start that reads the devices again. Answers how many count, how many were
  // ignored, and whether those stay on file (`kept`) or could not be taken out
  // (`failed`, an error's code: the next save or start takes them out). With no
  // `isApprover` every row counts, as it always did (a test's own store).
  //
  // One more case keeps the rows on file (`kept: 'last'`): taking them out would leave no
  // passkey counting, and `held()` (the guard's note, asked only then) says one counted
  // before. This server takes the last passkey away only while it runs, after Face ID on
  // its holder, and its note is told then; rows that stopped counting between two starts
  // were orphaned by something else (the holder's row in devices.json marked revoked or
  // unmarked by hand, an older devices.json put back beside these passkeys). The guard
  // closes pairing for the run, and what is on file stays as found for whoever puts it
  // right (Ultron's 12-10 low, board 66782e2b).
  //
  // The file itself is a list of passkey rows (an empty one when the last passkey went).
  // One that is there and is not that (not readable, no JSON, no list, an entry that is
  // no row) is a broken file: no row counts, nothing is written, and `fileState` says so
  // to the guard. One that can't be read is tried again first (readRows).
  async function load({ isApprover = null, devicesRead = false, held = null } = {}) {
    const found = await readRows(path, isPasskeyRow, { pause: readPause });
    file = found.state === 'broken' ? { state: 'broken', why: found.why, code: found.code } : { state: found.state };
    const rows = found.rows;
    creds = typeof isApprover === 'function' ? rows.filter(c => isApprover(c.deviceId) === true) : rows;
    const stale = rows.filter(c => !creds.includes(c));
    const last = devicesRead === true && creds.length === 0 && stale.length > 0 && typeof held === 'function' && (await held()) !== false;
    aside = devicesRead === true && !last ? [] : stale;
    let failed = null;
    if (stale.length > aside.length) { try { await persist(); } catch (err) { failed = String(err?.code ?? err?.name ?? 'error'); } }
    return { count: creds.length, ignored: stale.length, kept: last ? 'last' : aside.length > 0, failed };
  }
  const credOf = deviceId => creds.find(c => c.deviceId === deviceId) ?? null;
  const has = deviceId => credOf(deviceId) !== null;
  const sweep = at => { for (const [k, c] of challenges) if (at - c.at > CHALLENGE_TTL_MS) challenges.delete(k); };
  // A set-up handed to an ask (`handOver`) lives as long as that ask waits, not the 10 minutes.
  const untilOf = p => p.until ?? p.at + REGISTER_TTL_MS;
  const live = at => (pending && at < untilOf(pending) && pending.attempts < REGISTER_ATTEMPTS ? pending : null);
  // Where a made passkey waits to be confirmed, for the words of a refusal.
  const waitsAt = p => (p.asked ? 'Face ID on a device that already has it; confirm or refuse its card there, or wait 5 minutes' : 'its code at the Mac mini; confirm it there or wait 10 minutes');

  // Step 1, on an approver device: the creation options. A newer ask replaces an
  // unconfirmed one from the same device, and one from another device that has made no
  // passkey yet (Ultron's 11-14 re-read, board b8853fae: asking for options costs nothing,
  // so it must not let one device hold the slot from the others). Another device's made
  // passkey, waiting to be confirmed, is waited out: making one takes Face ID, and each
  // is alerted (passkey-pending).
  function registerOptions(device, origin) {
    // Closed: said before the device makes a passkey nothing could confirm.
    const no = shut();
    if (no) return no;
    const at = now();
    const p = live(at);
    if (p && p.deviceId !== device.id && p.cred) return { ok: false, status: 409, error: `another device's Face ID set-up is waiting for ${waitsAt(p)}` };
    // A made passkey waits to be confirmed: no second one over it (Ultron's L2).
    if (p && p.cred) return { ok: false, status: 409, error: `a Face ID set-up from this device is waiting for ${waitsAt(p)}` };
    const rpId = new URL(origin).hostname;
    const challenge = randomBytes(32).toString('base64url');
    pending = { deviceId: device.id, deviceName: device.name, challenge, rpId, origin, at, cred: null, code: null, attempts: 0, id: null, asked: false, until: null, gone: null };
    return {
      ok: true,
      options: {
        challenge, timeout: REGISTER_TTL_MS, attestation: 'none',
        rp: { id: rpId, name: rpName },
        user: { id: Buffer.from(device.id).toString('base64url'), name: device.name, displayName: device.name },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        excludeCredentials: has(device.id) ? [{ type: 'public-key', id: credOf(device.id).credId }] : []
      }
    };
  }

  // Step 2: the made passkey, checked, kept pending. The answer carries the code for the
  // machine's confirm (the very first passkey), the set-up's own id (`reg`, for the
  // caller that hands it to an ask instead: `handOver`, `confirmMade`, `abandon`) and
  // whether this device holds a confirmed passkey already (`replaces`).
  function register(device, body, origin) {
    const no = shut();
    if (no) return no;
    const at = now();
    const p = live(at);
    if (!p || p.deviceId !== device.id || p.cred) return { ok: false, status: 409, error: 'no Face ID set-up is waiting for this device; start again' };
    if (origin !== p.origin) return { ok: false, status: 403, error: 'the set-up must finish on the page that started it' };
    const clientData = b64(body?.clientDataJSON), authData = b64(body?.authenticatorData), spki = b64(body?.publicKey), credId = b64(body?.credentialId, 1400);
    if (!clientData || !authData || !spki || !credId) return { ok: false, status: 400, error: 'the passkey fields are missing or malformed' };
    const why = clientDataProblem(clientData, { type: 'webauthn.create', challenge: p.challenge, origin: p.origin })
      ?? authDataProblem(authData, p.rpId).problem
      ?? attestedProblem(authData, credId, spki);
    if (why) { pending = null; return { ok: false, status: 400, error: why }; }
    p.cred = { deviceId: device.id, credId: credId.toString('base64url'), spki: spki.toString('base64url'), rpId: p.rpId, signCount: authData.readUInt32BE(33), createdAt: at };
    p.code = newCode();
    p.id = randomBytes(8).toString('hex');
    const last = alertedAt.get(device.id);
    if (last === undefined || at - last >= PENDING_ALERT_MS) {
      alertedAt.set(device.id, at);
      onEvent({ kind: 'passkey-pending', device: { id: device.id, name: device.name } });
    }
    return { ok: true, code: p.code, expiresAt: p.at + REGISTER_TTL_MS, reg: p.id, replaces: has(device.id) };
  }

  // A made passkey handed to an ask (lib/machine-asks.mjs): it now waits for Face ID on
  // a holder until `until`, the ask's own end, and the machine's code confirms it no more.
  // `gone()` is the ask's to hear, once, if the set-up is dropped from under it (its
  // device revoked, or its approver mark off: `forget`): the ask ends then, not at its
  // next answer (Ultron's 12-09 low).
  function handOver(reg, until, gone = null) {
    const p = live(now());
    if (!p || !p.cred || typeof reg !== 'string' || p.id !== reg || !Number.isFinite(until)) return false;
    p.asked = true;
    p.until = until;
    p.gone = gone;
    return true;
  }
  // Its ask ended without a confirm (refused, timed out, could not open): the set-up
  // goes, so the device can start again at once.
  function abandon(reg) {
    if (pending === null || typeof reg !== 'string' || pending.id !== reg) return false;
    pending = null;
    return true;
  }

  // Step 3 for the very first passkey, on the machine only (admin socket): the code
  // makes the passkey count. `isApprover(id)` says whether a device is an active
  // approver now. Once any such device holds a confirmed passkey this is refused, before
  // anything else and with no try counted: a later passkey is confirmed with Face ID on
  // a holder (confirmMade), never from the socket's word (board 0a4fdfbb).
  function confirm(code, { by = 'chat-pair on this machine', isApprover = () => false, name } = {}) {
    return serial(async () => {
      // Closed: "no holder" is not known, so the socket confirms nothing; no try is counted.
      const no = shut();
      if (no) return no;
      if (creds.some(c => isApprover(c.deviceId) === true)) return { ok: false, status: 409, holder: true, error: SOCKET_CONFIRM_REFUSED };
      const p = live(now());
      if (!p || !p.cred) { pending = null; return { ok: false, status: 404, error: 'no Face ID set-up is waiting' }; }
      // Handed to an ask while a holder was there: it stays the ask's to confirm.
      if (p.asked) return { ok: false, status: 409, holder: true, error: SOCKET_CONFIRM_REFUSED };
      // The device name typed back at the terminal (chat-pair shows it): a wrong one
      // counts as a wrong try.
      if (typeof name !== 'string' || name.trim().toLowerCase() !== p.deviceName.toLowerCase()) {
        p.attempts++;
        if (p.attempts >= REGISTER_ATTEMPTS) { pending = null; onEvent({ kind: 'passkey-failed', by }); return { ok: false, status: 429, error: 'too many wrong tries; set up Face ID again' }; }
        return { ok: false, status: 400, error: 'the device name typed does not match the set-up' };
      }
      if (typeof code !== 'string' || !same(code.trim().toUpperCase(), p.code)) {
        p.attempts++;
        if (p.attempts >= REGISTER_ATTEMPTS) { pending = null; onEvent({ kind: 'passkey-failed', by }); return { ok: false, status: 429, error: 'too many wrong codes; set up Face ID again' }; }
        return { ok: false, status: 400, error: 'wrong code' };
      }
      // The device must still be an approver now, not only when it asked.
      if (!isApprover(p.deviceId)) { pending = null; return { ok: false, status: 403, error: 'that device is no longer a paired approver' }; }
      await count(p, by);
      return { ok: true, name: p.deviceName };
    });
  }
  // A confirmed set-up's passkey counts, in place of any the device had: on disk first,
  // then in memory. A write that fails throws with nothing changed; the set-up still
  // waits (the Mac's code can be tried again; an ask that fails drops it, `abandon`).
  async function count(p, by) {
    const next = [...creds.filter(c => c.deviceId !== p.deviceId), { ...p.cred, confirmedBy: by }];
    await write(next);
    creds = next;
    if (pending === p) pending = null;
    onEvent({ kind: 'passkey-added', device: { id: p.deviceId, name: p.deviceName }, by });
  }

  // Step 3 for every later passkey: the set-up `reg` names counts now. The caller is an
  // ask's run (lib/machine-asks.mjs), reached only after a holder's Face ID answer was
  // verified for that ask; `by` says which device. No code and no name: the holder
  // read the card. It replaces the device's old passkey, if it had one.
  function confirmMade(reg, { by, isApprover = () => false } = {}) {
    return serial(async () => {
      const no = shut();
      if (no) return no;
      const p = live(now());
      if (!p || !p.cred || typeof reg !== 'string' || p.id !== reg) return { ok: false, status: 404, error: 'that Face ID set-up is no longer waiting' };
      if (isApprover(p.deviceId) !== true) { pending = null; return { ok: false, status: 403, error: 'that device is no longer a paired approver' }; }
      await count(p, by);
      return { ok: true, name: p.deviceName };
    });
  }

  // A Face ID step that was refused, told after it was (`onRefused(deviceId, why)`; lib/taps-refused.mjs),
  // with why as a key of its FACE_REASONS. The answer goes on as it is, whatever becomes of that.
  function refused(deviceId, r) {
    if (r.ok) return r;
    const why = r.closed === true ? 'face-shut' : r.error === NONE ? 'face-none' : r.error === PLACE ? 'face-place' : r.error === LATE ? 'face-late' : 'face-wrong';
    try { onRefused(deviceId, why); } catch { /* not told */ }
    return r;
  }
  const challenge = (deviceId, purpose, origin) => refused(deviceId, challengeFor(deviceId, purpose, origin));
  const verifyAssertion = async (deviceId, purpose, body, origin) => refused(deviceId, await checkAssertion(deviceId, purpose, body, origin));

  // A challenge for one device and one purpose; null when the device has no passkey.
  function challengeFor(deviceId, purpose, origin) {
    const at = now();
    sweep(at);
    const c = credOf(deviceId);
    // Closed, no passkey was read: "set it up first" would send the owner into a set-up nothing confirms.
    if (!c) return shut() ?? { ok: false, status: 403, error: NONE };
    if (new URL(origin).hostname !== c.rpId) return { ok: false, status: 403, error: PLACE };
    const mine = [...challenges].filter(([, v]) => v.deviceId === deviceId);
    // Oldest first out, so a page that keeps asking holds at most a few.
    while (mine.length >= CHALLENGES_PER_DEVICE) challenges.delete(mine.shift()[0]);
    const value = randomBytes(32).toString('base64url');
    challenges.set(value, { deviceId, purpose, origin, at });
    return { ok: true, publicKey: { challenge: value, rpId: c.rpId, timeout: CHALLENGE_TTL_MS, userVerification: 'required', allowCredentials: [{ type: 'public-key', id: c.credId }] } };
  }

  // An assertion for one device and one purpose. The challenge it answers is spent
  // whatever the outcome.
  function checkAssertion(deviceId, purpose, body, origin) {
    return serial(async () => {
      const at = now();
      sweep(at);
      const clientData = b64(body?.clientDataJSON), authData = b64(body?.authenticatorData), sig = b64(body?.signature, 512), credId = b64(body?.credentialId, 1400);
      if (!clientData || !authData || !sig || !credId) return { ok: false, status: 400, error: 'the Face ID answer is missing or malformed' };
      let sent;
      try { sent = JSON.parse(clientData.toString('utf8'))?.challenge; } catch { sent = null; }
      const ch = typeof sent === 'string' ? challenges.get(sent) : undefined;
      if (typeof sent === 'string') challenges.delete(sent);
      if (!ch || at - ch.at > CHALLENGE_TTL_MS) return { ok: false, status: 403, error: LATE };
      if (ch.deviceId !== deviceId || ch.purpose !== purpose) return { ok: false, status: 403, error: 'the Face ID check was for something else' };
      const c = credOf(deviceId);
      if (!c) return { ok: false, status: 403, error: NONE };
      if (!credId.equals(Buffer.from(c.credId, 'base64url'))) return { ok: false, status: 403, error: 'that passkey is not this device\'s' };
      const why = clientDataProblem(clientData, { type: 'webauthn.get', challenge: sent, origin }) ?? (origin === ch.origin ? null : 'the origin does not match');
      if (why) return { ok: false, status: 403, error: why };
      const head = authDataProblem(authData, c.rpId);
      if (head.problem) return { ok: false, status: 403, error: head.problem };
      let good = false;
      try {
        const key = createPublicKey({ key: Buffer.from(c.spki, 'base64url'), format: 'der', type: 'spki' });
        good = verifySig('sha256', Buffer.concat([authData, sha256(clientData)]), { key, dsaEncoding: 'der' }, sig);
      } catch { good = false; }
      if (!good) return { ok: false, status: 403, error: 'the Face ID signature does not check' };
      // A counter that moves must move up (a cloned key repeats one); passkeys that
      // sync keep it at 0, which is allowed.
      if ((head.signCount !== 0 || c.signCount !== 0) && head.signCount <= c.signCount) return { ok: false, status: 403, error: 'the passkey\'s counter went backwards' };
      if (head.signCount !== c.signCount) { c.signCount = head.signCount; await persist(); }
      return { ok: true };
    });
  }

  // A revoked device's passkey goes, and any set-up it had waiting; an ask that was
  // waiting on that set-up hears it (`handOver`). Memory first here, unlike a passkey
  // that starts to count: taking one away must hold even when the write fails. The row
  // the file kept then counts for nothing at the next start (its device is no paired
  // approver), and `load` takes it out while another passkey still counts. When it was
  // the last one, `load` leaves it there (`kept: 'last'`): the note still says a passkey
  // counts, since no write of none was told to it, so that start is closed over
  // passkeys.json and paged, a false alarm that loses nothing (lib/pair-files.mjs; its
  // words name this cause beside a change made by hand). The way out is the README's
  // ("When a pairing file is lost or unreadable"): remove the note, or the row, at the Mac.
  function forget(deviceId) {
    return serial(async () => {
      if (pending?.deviceId === deviceId) {
        const { gone } = pending;
        pending = null;
        try { gone?.(); } catch { /* the ask's own trouble */ }
      }
      for (const [k, v] of challenges) if (v.deviceId === deviceId) challenges.delete(k);
      const before = creds.length;
      creds = creds.filter(c => c.deviceId !== deviceId);
      if (creds.length !== before) await persist();
      return before - creds.length;
    });
  }

  // For the page: until when this device's made passkey waits to be confirmed, or null; never the code.
  const pendingFor = deviceId => { const p = live(now()); return p && p.deviceId === deviceId && p.cred ? untilOf(p) : null; };
  // And how it is confirmed: 'ask' (Face ID on a device that has it) or 'code' (the
  // machine, the very first passkey); null when nothing of this device's waits.
  const pendingHow = deviceId => { const p = live(now()); return p && p.deviceId === deviceId && p.cred ? (p.asked ? 'ask' : 'code') : null; };
  // For chat-pair at the terminal: which device, when, and how it is confirmed; never
  // the code. `id` is the device id's first 6 characters, so two devices with one name
  // are told apart (board b8853fae; `chat-pair --devices` lists the whole ids).
  const pendingInfo = () => { const p = live(now()); return p && p.cred ? { name: p.deviceName, id: String(p.deviceId).slice(0, 6), at: p.at, expiresAt: untilOf(p), how: p.asked ? 'ask' : 'code' } : null; };
  // Whether a set-up or a Face ID check is under way on any device. Both are in memory only, so a
  // restart nobody tapped for waits for them (lib/heal-restart.mjs, timedHoldOf).
  const waiting = () => { const at = now(); sweep(at); return live(at) !== null || challenges.size > 0; };
  // The passkeys that count, as a copy of the pairing files takes them (lib/pair-copies.mjs).
  const rows = () => creds.map(copiedPasskey);
  return { load, fileState, rows, has, registerOptions, register, handOver, abandon, confirm, confirmMade, challenge, verifyAssertion, forget, pendingFor, pendingHow, pendingInfo, waiting };
}

// The start's log line for what `load` found: how many passkeys count, and what became
// of the rows that count for nothing (`kept`: true when the device list could not be
// read, 'last' when taking them out would leave none of a list that counted before).
// Counts only, never a device. `file` is the store's
// `fileState()`: a file that was there and could not be read is said as that, not as
// "0 on file".
export function passkeyStartLine({ count, ignored, kept, failed }, file = null) {
  if (file?.state === 'broken') return 'stop: no Face ID passkey counts: passkeys.json is there and could not be read as this server writes it (the pairing line says more)';
  const rows = n => `${n} row${n === 1 ? '' : 's'}`;
  const tail = ignored === 0 ? ''
    : kept === 'last' ? `; ${rows(ignored)} more on file for a device that is no longer a paired approver ${ignored === 1 ? 'counts' : 'count'} for nothing and ${ignored === 1 ? 'stays' : 'stay'} there, because a passkey counted before and none would be left (the pairing line says more)`
      : kept ? `; ${rows(ignored)} more on file ${ignored === 1 ? 'counts' : 'count'} for nothing and ${ignored === 1 ? 'stays' : 'stay'} there, because the device list could not be read`
        : failed ? `; ${rows(ignored)} more for a device that is no longer a paired approver ${ignored === 1 ? 'counts' : 'count'} for nothing, and could not be taken out of the file (${failed}): the next save or start tries again`
          : `; ${rows(ignored)} more for a device that is no longer a paired approver ${ignored === 1 ? 'was' : 'were'} taken out of the file`;
  return `stop: ${count} Face ID passkey${count === 1 ? '' : 's'} on file for stops${tail}`;
}

// The device store's events that end a passkey: a revoke, and the approver mark taken
// off (Ultron's L4: a passkey belongs only to an approver). server.mjs calls this
// from the device store's onEvent; null when the event ends nothing.
export function deviceEvent(stepUp, event) {
  const id = event?.device?.id;
  if (typeof id !== 'string') return null;
  if (event.kind === 'revoked' || (event.kind === 'approver-changed' && event.on === false)) return stepUp.forget(id);
  return null;
}
