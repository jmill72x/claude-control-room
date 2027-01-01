// Paired devices and the pairing flow (jarvis-os-chat-spec.md, §2.2). A device is
// a browser that holds the `__Host-jos` cookie: 32 random bytes, of which only the
// sha256 is kept in `server/data/chat/devices.json`. Pairing: the new device asks
// for a code (6 letters, 10 minutes, 3 attempts, one pending at a time) and a short
// pairing cookie; a device already paired approves the code; the new device then
// collects its cookie. `bin/chat-pair` on the machine, over the admin socket, approves
// only the first device, while none is paired (`machine`, below; board 14c24c04). At
// most 4 active devices; a revoked one keeps its row with `revokedAt`, until
// `bin/chat-pair forget-revoked` takes it out (`forgetRevoked`, never the last row). "None is paired"
// is something a start must have read: a file that is there and can't be read as this
// server writes it, or one that is gone, closes pairing instead (lib/pair-files.mjs,
// board 087549a9).
import { writeFile, rename, unlink } from 'node:fs/promises';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readRows, NOT_WRITTEN } from './pair-files.mjs';
import { isHiddenCodePoint, hiddenMarker } from './hidden-chars.mjs';

export const COOKIE_NAME = '__Host-jos';
export const PAIR_COOKIE_NAME = '__Host-jos-pair';
export const COOKIE_MAX_AGE_S = 34560000; // 400 days
export const PAIR_CODE_TTL_MS = 10 * 60e3;
export const PAIR_ATTEMPTS = 3;
export const DEVICES_MAX = 4;
// The most rows one `forgetRevoked` call takes (a revoked row is kept until then, so there may be many).
export const FORGET_MAX = 200;
export const MACHINE_APPROVE_REFUSED = 'a device is already paired, so this Mac no longer approves pairing codes: approve it from a paired device (its Chat tab, the menu, Settings, Approve another device)';
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O: read aloud, typed on a phone
const NAME_MAX = 40;

const sha256 = v => createHash('sha256').update(v).digest('hex');
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
// A device's row as this server writes it: what the file's every entry must be.
export const isDeviceRow = d => isObject(d) && typeof d.id === 'string' && typeof d.tokenSha256 === 'string';
// What a copy of the pairing files takes of a row (lib/pair-copies.mjs): these fields and no other, so a
// field that is added to a row one day stays out until somebody puts it here. It is what this store needs to
// start with the same devices and the same rights, and the pairing date, by which the put-back names one.
// Left out: the push subscription, the "counted" mark, the login and the last-seen time.
export const DEVICE_COPY_FIELDS = Object.freeze(['id', 'name', 'createdAt', 'tokenSha256', 'revokedAt', 'approver']);
export const onlyFields = (row, fields) => Object.fromEntries(fields.filter(f => Object.hasOwn(row, f)).map(f => [f, row[f]]));
export const copiedDevice = d => onlyFields(d, DEVICE_COPY_FIELDS);
// Whether `id` is a paired approver among `rows` (the file's rows, or `list()`'s): not
// revoked, and marked. A passkey counts only for such a device (lib/stepup.mjs, load);
// the start and the check before a restart (pair-files-check.mjs) both ask it here.
export const isPairedApprover = (rows, id) => Array.isArray(rows) && rows.some(d => isObject(d) && d.id === id && !d.revokedAt && d.approver === true);

export const newToken = () => randomBytes(32).toString('base64url');
export function newCode() {
  const bytes = randomBytes(6);
  return [...bytes].map(b => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
}
// A device's name: one line with the control and direction characters made spaces,
// then cut to NAME_MAX UTF-16 units between whole characters as a reader sees them
// (grapheme clusters, Intl.Segmenter), so a cut never leaves half an emoji, a flag's
// first letter or a letter without its accent. A first character longer than the
// limit on its own (a long emoji sequence, a pile of accents) is cut between code
// points instead, which still never splits a surrogate pair.
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export function cutWhole(s, max) {
  if (s.length <= max) return s;
  let end = 0;
  for (const { index, segment } of GRAPHEMES.segment(s)) {
    if (index + segment.length > max) break;
    end = index + segment.length;
  }
  if (end > 0) return s.slice(0, end);
  let out = '';
  for (const cp of s) {
    if (out.length + cp.length > max) break;
    out += cp;
  }
  return out;
}
// The controls (C0 and C1: Unicode's Cc) and the direction marks (U+202A-202E,
// U+2066-2069). The marks' ranges are built from code points: typed into a pattern they
// are characters nobody can see in the source, and this line held four of them.
const NAME_UNSAFE = new RegExp(`[\\p{Cc}${String.fromCodePoint(0x202a)}-${String.fromCodePoint(0x202e)}${String.fromCodePoint(0x2066)}-${String.fromCodePoint(0x2069)}]`, 'gu');
// A device's id is 16 hex characters (`approve`'s randomBytes(8)). A new device may not
// be named like one, in either case (Ultron's 12-11 L3, board 0fa88ee3): `chat-pair
// approver <device>` takes an id or a name, and a name like another device's id would
// read as that id to whoever types it. The test is made on the name and on its NFKC
// form (Ultron's 12-11 low on 94e2b80, board ee05add0), so full-width digits and
// letters, which look like the plain ones, are refused too. Lookalikes NFKC keeps apart
// (the Cyrillic U+0430 for a Latin a), and an id with a combining mark after a character
// (U+0345, U+0338), are caught by a wider test (Ultron's 12-11 low on be51bdc, board
// 334dbd97): the name's NFKC form with every combining mark taken out (`folded`) may not
// be exactly 16 letters, digits or symbols of any script, with no space or punctuation.
// Symbols count too (Ultron's 12-11 low on 91a71c3, board 70cb9658): the music flat
// U+266D reads as a b and the partial sign U+2202 as a d, and neither is a letter. A real
// device's name has a space or an apostrophe ("This device", "Sam's iPad") or is short
// ("iPhone"), so only a name of one 16-character word is refused that was not before.
// Typed ids are still matched byte for byte, and chat-pair's help says to copy the id
// column of `--devices`, never a name.
export const ID_SHAPED = /^[0-9a-f]{16}$/i;
const ID_LOOKALIKE = /^[\p{L}\p{N}\p{S}]{16}$/u;
export const ID_SHAPED_WORDS = 'name must not look like a device id (16 letters, digits or symbols with no space); add a word to it';
// NFKD, the marks out, then NFC: NFKC's form, but with a mark that NFKC would leave or
// fold into its letter taken out first.
export const folded = s => s.normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFC').replace(/\s+/g, ' ').trim();
export const idShaped = clean => ID_SHAPED.test(clean) || ID_LOOKALIKE.test(folded(clean));
// A new device's name may not hold a character that shows as nothing or as something
// else (Ultron's 12-11 low on 94e2b80, board ee05add0): a zero-width space or a word
// joiner inside an id-shaped name hid it from the test above, and nobody can see one in
// a list. The cards' wider set (lib/hidden-chars.mjs, `card: true`): format and
// default-ignorable characters, the braille blank, private-use and unassigned code
// points. Tested on the cleaned name, so a control or a direction mark is still made a
// space, as before. Known cost: an emoji written with its hidden joiner (U+200D) or
// variation selector (U+FE0F) is refused too, and the words name the character.
export const hiddenInName = clean => {
  for (const ch of clean) {
    const c = ch.codePointAt(0);
    if (isHiddenCodePoint(c, { card: true })) return c;
  }
  return null;
};
export const hiddenNameWords = c => `name must not hold a character that shows as nothing or as something else (${hiddenMarker(c)}); type the name again without it`;
export const cleanName = v => (typeof v === 'string' ? cutWhole(v.replace(NAME_UNSAFE, ' ').replace(/\s+/g, ' ').trim(), NAME_MAX).trimEnd() : '');

// The cookie header's value, and how to read ours back out of a Cookie header.
export const cookieHeader = (name, value, maxAge) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
export const clearCookieHeader = name => `${name}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
export function readCookie(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

// The answer to a revoke whose write failed (`revoke`, status 507).
export const revokeUnwrittenWords = err => `revoked for this run only; the device list could not be written (${err?.code ?? err?.name ?? 'error'}), so the device is paired again after a JarvisOS restart: revoke it again to try the write once more`;
// The 409 of a Revoke again (`revoke` with `again`) whose revoke no longer holds: the
// device is paired (a restart since the page's list was loaded read the file, where the
// revoke never was), or the revoke is on file already.
export const REVOKE_AGAIN_WORDS = Object.freeze({
  paired: 'nothing was revoked: the revoke this list showed no longer holds (the JarvisOS server restarted since), so the device is paired again; revoke it from the list, with Confirm',
  written: 'nothing to try again: that revoke is on file already'
});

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

// `closed()` is the pairing files' guard (lib/pair-files.mjs, board 087549a9): words while
// this run may grant nothing, because devices.json or passkeys.json was there and could
// not be read, or is gone; else null. A closed store starts and approves no pairing and
// changes no approver mark, whoever asks. `onSaved()` hears each write of the file.
// `readPause` is the wait between tries of a file that can't be read (readRows').
export function createDeviceStore({ path, now = () => Date.now(), onEvent = () => {}, closed = () => null, onSaved = () => {}, readPause }) {
  let devices = [];
  let file = { state: 'absent' }; // what the last load found at the path: 'read', 'absent' or 'broken' (readRows)
  let pending = null; // { code, name, tokenSha256, createdAt, attempts }
  const unwritten = new Map(); // id -> who revoked it: revoked in memory, its write failed (`revoke`)
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };

  // The file is a list of device rows, never an empty one: a revoked device keeps its
  // row, and taking revoked rows out (`forgetRevoked`) always leaves one, so this server
  // writes no list without one. Anything else that is there (not
  // readable, no JSON, no list, an entry that is no row, an empty list) is a broken
  // file, not "no devices": the list in memory is empty, and the guard closes pairing.
  // One that can't be read is tried again first (readRows).
  async function load() {
    const found = await readRows(path, isDeviceRow, { empty: false, pause: readPause });
    devices = found.rows;
    file = found.state === 'broken' ? { state: 'broken', why: found.why, code: found.code } : { state: found.state };
    return devices.length;
  }
  // Whether the list in memory came from the file: false for a file that is missing or
  // broken, where "no devices" is not knowledge. The passkey store keeps its rows on
  // file then (lib/stepup.mjs, load).
  const wasRead = () => file.state === 'read';
  const fileState = () => ({ ...file });
  // The guard's refusal, or null.
  const shut = () => { const why = closed(); return why ? { ok: false, status: 503, closed: true, error: String(why) } : null; };
  // A file that was there and could not be read is never written over, and nothing is
  // written in the place of one a closed run did not find: what is on disk stays as it
  // was found, for whoever puts it right.
  // `persist` takes no argument: `serial(persist)` hands it the queue's last answer.
  const persist = () => save(null);
  // `own`: the id of a held revoke whose caller tells it itself (`revoke`, tried again).
  async function save(own) {
    if (file.state === 'broken' || (file.state !== 'read' && closed())) throw Object.assign(new Error('the device list is closed: its file is not written'), { code: NOT_WRITTEN });
    await writeJson(path, devices);
    file = { state: 'read' };
    // Every revoke held in memory is on file now (the whole list is written). Each one
    // another write carried is told (Ultron's 12-11 low on 91a71c3, board 70cb9658): its
    // alert said it held for this run only, so the one that says it is on file must come
    // too, whichever write took it. A row taken out meanwhile (forget-revoked) is told by
    // its own event.
    const held = [...unwritten];
    unwritten.clear();
    for (const [id, by] of held) {
      const d = id === own ? null : devices.find(x => x.id === id);
      if (d) onEvent({ kind: 'revoked', device: { id: d.id, name: d.name }, by, landed: true });
    }
    try { onSaved(); } catch { /* the guard's own trouble */ }
  }
  const active = () => devices.filter(d => !d.revokedAt);

  // The device a request's cookie names, or null. `lastSeenAt` moves at most once a minute.
  function authenticate(cookieHeader) {
    const token = readCookie(cookieHeader, COOKIE_NAME);
    if (!token || token.length > 128) return null;
    const hash = sha256(token);
    const d = active().find(x => same(x.tokenSha256, hash));
    if (!d) return null;
    const at = now();
    if (!d.lastSeenAt || at - d.lastSeenAt > 60e3) { d.lastSeenAt = at; serial(persist); }
    return { id: d.id, name: d.name, login: d.login ?? null, approver: d.approver === true };
  }

  // Whether the cookie is one of a device that was taken off the list. Its page then deletes what it kept
  // of his (web/src/lib/orbit/taken-off.js). It grants nothing, and a list that could not be read has no rows.
  function wasTakenOff(cookieHeader) {
    const token = readCookie(cookieHeader, COOKIE_NAME);
    if (!token || token.length > 128) return false;
    const hash = sha256(token);
    return devices.some(d => d.revokedAt && same(d.tokenSha256, hash));
  }

  // Step 1: a new device asks to pair. One pending at a time; a stale one is replaced.
  function start(name) {
    return serial(async () => {
      const no = shut();
      if (no) return no;
      const clean = cleanName(name);
      if (!clean) return { ok: false, status: 400, error: 'name must be a short line' };
      const hidden = hiddenInName(clean);
      if (hidden !== null) return { ok: false, status: 400, error: hiddenNameWords(hidden) };
      if (idShaped(clean)) return { ok: false, status: 400, error: ID_SHAPED_WORDS };
      if (active().length >= DEVICES_MAX) return { ok: false, status: 409, error: `at most ${DEVICES_MAX} devices can be paired; revoke one first` };
      if (pending && now() - pending.createdAt < PAIR_CODE_TTL_MS && pending.attempts < PAIR_ATTEMPTS) {
        return { ok: false, status: 409, error: 'a pairing is already pending; approve it or wait 10 minutes' };
      }
      const pairToken = newToken();
      pending = { code: newCode(), name: clean, pairSha256: sha256(pairToken), createdAt: now(), attempts: 0, approved: false, token: null };
      // `first`: nothing is paired yet, so this one is approved on the machine (the page says which way).
      return { ok: true, code: pending.code, name: clean, pairToken, expiresAt: pending.createdAt + PAIR_CODE_TTL_MS, first: active().length === 0 };
    });
  }

  // Step 2: a paired device approves the code, or the machine while nothing is paired.
  // The new device's cookie value is minted here and handed over at step 3.
  //
  // `machine: true` is the admin socket's approval (`bin/chat-pair <CODE>`). The socket
  // is 0600, which keeps other users out and nobody else: any process of this user can
  // reach it, and can also start a pairing on loopback with a made-up login header. So
  // the machine approves only while no device is active (the first device, or the way
  // back after every device was revoked); after that a code is approved from a paired
  // device's page, which takes that device's cookie (Ultron's 12-08 M1, board 14c24c04).
  // A refusal here is no wrong code: it counts no try and leaves the pairing waiting.
  function approve(code, { by = 'a paired device', login = null, machine = false } = {}) {
    return serial(async () => {
      // Closed: no code is approved, the machine's or a page's, and no try is counted.
      const no = shut();
      if (no) return no;
      if (machine === true && active().length > 0) return { ok: false, status: 409, paired: true, error: MACHINE_APPROVE_REFUSED };
      if (!pending || now() - pending.createdAt >= PAIR_CODE_TTL_MS) { pending = null; return { ok: false, status: 404, error: 'no pairing is pending' }; }
      if (pending.attempts >= PAIR_ATTEMPTS) { pending = null; return { ok: false, status: 429, error: 'too many wrong codes; start the pairing again' }; }
      if (pending.approved) return { ok: false, status: 409, error: 'already approved; the device collects its cookie next' };
      if (typeof code !== 'string' || !same(code.trim().toUpperCase(), pending.code)) {
        pending.attempts++;
        if (pending.attempts >= PAIR_ATTEMPTS) { pending = null; onEvent({ kind: 'pairing-failed', by }); return { ok: false, status: 429, error: 'too many wrong codes; start the pairing again' }; }
        return { ok: false, status: 400, error: 'wrong code' };
      }
      pending.approved = true;
      pending.token = newToken();
      pending.login = login;
      pending.by = by;
      return { ok: true, name: pending.name };
    });
  }

  // Step 3: the new device, holding its pairing cookie, collects the real one. One with no pairing
  // cookie that was taken off the list hears that.
  function status(pairCookieHeader) {
    return serial(async () => {
      const pairToken = readCookie(pairCookieHeader, PAIR_COOKIE_NAME);
      if (!pairToken && wasTakenOff(pairCookieHeader)) return { ok: true, state: 'revoked' };
      if (!pending || !pairToken || !same(sha256(pairToken), pending.pairSha256)) return { ok: true, state: 'none' };
      if (now() - pending.createdAt >= PAIR_CODE_TTL_MS) { pending = null; return { ok: true, state: 'expired' }; }
      if (!pending.approved) return { ok: true, state: 'pending', expiresAt: pending.createdAt + PAIR_CODE_TTL_MS };
      const device = { id: randomBytes(8).toString('hex'), name: pending.name, createdAt: now(), lastSeenAt: now(), login: pending.login, tokenSha256: sha256(pending.token), revokedAt: null, approver: false };
      devices.push(device);
      // A write that fails (a closed store's included) leaves no device behind in memory.
      try { await persist(); } catch (err) { devices.splice(devices.indexOf(device), 1); throw err; }
      const token = pending.token;
      const by = pending.by;
      pending = null;
      onEvent({ kind: 'paired', device: { id: device.id, name: device.name }, by });
      return { ok: true, state: 'paired', token, device: { id: device.id, name: device.name } };
    });
  }

  // A revoke whose write fails (Ultron's 12-11 low on be51bdc, board 334dbd97) still holds
  // for this run: the row stays revoked in memory, so its cookie no longer works. It is
  // told as any revoke is (`revoked`, alerted, which also takes the device's Shortcut keys
  // and its passkey), marked `unwritten`, and the answer is a 507 that says so, never a
  // plain "internal error". The id is kept in `unwritten` until a write reaches the file
  // (this one tried again, or any later one): a revoke of it meanwhile tries the write
  // again instead of answering "no such device", and is told again (`retried`) once it
  // is written; written by another write, it is told as well (`landed`, in `save`). Until
  // then `list()` marks the row `unwritten`, so the page and `chat-pair --devices` show it
  // and the page offers Revoke again (Ultron's 12-11 low on 91a71c3, board 70cb9658).
  //
  // `again` is that Revoke again (the page's `?again=1`; Ultron's 12-14 lows on d2ed112,
  // board 55d78cd7). It tries a held revoke's write and nothing else: a list loaded before
  // a restart still shows the button, but the restart read the file, where the revoke
  // never was, so the device is active again and a plain revoke would take it in one tap
  // with no Confirm. Not held, it is a 409 that says why, and nothing changes.
  // A try again that fails as well is told without an alert (`repeat`: alerted at the
  // first failure, so tapping Revoke again can't flood the phone), and the revoke keeps
  // who made it, so a `landed` later names them, not the last one who tried again.
  function revoke(id, by, { again = false } = {}) {
    return serial(async () => {
      if (again === true && !unwritten.has(id)) {
        const row = devices.find(x => x.id === id);
        if (!row) return { ok: false, status: 404, error: 'no such device' };
        return { ok: false, status: 409, error: row.revokedAt ? REVOKE_AGAIN_WORDS.written : REVOKE_AGAIN_WORDS.paired };
      }
      let d = devices.find(x => x.id === id && !x.revokedAt);
      const retried = !d && unwritten.has(id);
      if (retried) d = devices.find(x => x.id === id);
      if (!d) return { ok: false, status: 404, error: 'no such device' };
      // Said in the revoke's own line: with it goes what held the ntfy backup back.
      const counted = !retried && d.counted === true;
      if (!retried) {
        d.revokedAt = now();
        // A revoke clears the approver mark too: a device paired again starts without it.
        d.approver = false;
        // Its push subscription goes with it: a revoked device hears nothing more.
        d.push = null;
        // And its count (setCounted): paired again, it must be counted again.
        d.counted = false;
        // An approved pairing not yet collected goes too: whichever device asked for
        // it, a revoke must never leave a cookie waiting to be picked up.
        if (pending?.approved) pending = null;
      }
      const device = { id: d.id, name: d.name };
      try { await save(d.id); } catch (err) {
        const repeat = unwritten.has(d.id);
        if (!repeat) unwritten.set(d.id, by);
        onEvent({ kind: 'revoked', device, by, unwritten: true, ...(repeat ? { repeat: true } : {}), ...(counted ? { counted } : {}) });
        return { ok: false, status: 507, unwritten: true, device, error: revokeUnwrittenWords(err) };
      }
      onEvent({ kind: 'revoked', device, by, ...(retried ? { retried: true } : {}), ...(counted ? { counted } : {}) });
      return { ok: true };
    });
  }

  // Take revoked rows out of the file (board f590c8c1; `bin/chat-pair forget-revoked`):
  // the ids asked for, each of which must be a revoked row. A revoked row grants nothing
  // (no cookie of it authenticates, a revoke took its mark, its push subscription and,
  // through the passkey store, its passkey), so taking it out changes who is paired, who
  // may allow and who holds Face ID in no way: the active rows, and so the machine's
  // first-device rule and the passkey store's "paired approver" test, read the same
  // before and after. An id that is no row is said (`missing`), not refused: it may have
  // gone already. An active id refuses the whole call, nothing changed. The file is never
  // left an empty list (a start reads that as broken and closes pairing): when every row
  // would go, the one revoked last stays (`kept`). Closed, it does nothing. Each row that
  // goes is told (`device-forgotten`, with its id and dates: the service log keeps them),
  // and the call once (`devices-forgotten`, alerted like every device change).
  function forgetRevoked(ids, by = 'chat-pair on this machine') {
    return serial(async () => {
      const no = shut();
      if (no) return no;
      if (!Array.isArray(ids) || ids.length === 0 || ids.length > FORGET_MAX || !ids.every(id => typeof id === 'string' && id.length > 0 && id.length <= 64)) {
        return { ok: false, status: 400, error: `ids must be a list of 1 to ${FORGET_MAX} device ids` };
      }
      const asked = new Set(ids);
      const live = devices.find(d => asked.has(d.id) && !d.revokedAt);
      if (live) return { ok: false, status: 409, error: `${live.id} is not revoked: only revoked rows are removed (revoke it first, from a paired device's page)` };
      const missing = [...asked].filter(id => !devices.some(d => d.id === id));
      let going = devices.filter(d => asked.has(d.id));
      let kept = null;
      if (going.length > 0 && going.length === devices.length) {
        const at = d => (Number.isFinite(d.revokedAt) ? d.revokedAt : -Infinity);
        kept = going.reduce((a, b) => (at(b) >= at(a) ? b : a));
        going = going.filter(d => d !== kept);
      }
      const keptWords = kept ? { id: kept.id, name: kept.name } : null;
      if (going.length === 0) return { ok: true, forgotten: [], kept: keptWords, missing };
      const before = devices;
      devices = devices.filter(d => !going.includes(d));
      try { await persist(); } catch (err) { devices = before; throw err; }
      const forgotten = going.map(d => ({ id: d.id, name: d.name, createdAt: d.createdAt ?? null, revokedAt: d.revokedAt ?? null }));
      for (const d of forgotten) onEvent({ kind: 'device-forgotten', device: { id: d.id, name: d.name }, createdAt: d.createdAt, revokedAt: d.revokedAt, by });
      onEvent({ kind: 'devices-forgotten', count: forgotten.length, names: forgotten.map(d => d.name), kept: keptWords?.name ?? null, by });
      return { ok: true, forgotten, kept: keptWords, missing };
    });
  }

  // `unwritten`: a revoked row whose revoke holds for this run only (`revoke`).
  const list = () => devices.map(d => ({ id: d.id, name: d.name, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt ?? null, revokedAt: d.revokedAt ?? null, push: Boolean(d.push), approver: d.approver === true, unwritten: unwritten.has(d.id) }));

  // The rows as a copy of the pairing files takes them, token hashes too: for lib/pair-copies.mjs alone.
  // No route may ask for them: `list` is what a page gets.
  const rows = () => devices.map(copiedDevice);

  // The "may approve" mark (G7): set only from this machine (the admin socket), by an
  // active device's id or its exact name; every change is reported. Answers the device.
  // The one active device an id or an exact name means, or why there is none. The id
  // first, and a name only when no active device has that id (Ultron's 12-11 L3, board
  // 0fa88ee3): a device named like another's id must never take that id's place. A new
  // pairing can't be named like an id (`start`); a row on file from before may be.
  function named(which) {
    if (typeof which !== 'string') return { ok: false, status: 404, error: 'no such active device' };
    const byId = active().filter(x => x.id === which);
    const found = byId.length > 0 ? byId : active().filter(x => x.name === which);
    if (found.length === 0) return { ok: false, status: 404, error: 'no such active device' };
    if (found.length > 1) return { ok: false, status: 409, error: 'more than one active device has that name; use its id' };
    return { ok: true, device: found[0] };
  }
  // The same for a caller outside (the admin router, before it asks for Face ID).
  const find = which => { const r = named(which); return r.ok ? { ok: true, device: { id: r.device.id, name: r.device.name, approver: r.device.approver === true } } : r; };
  function setApprover(which, on, by = 'chat-pair on this machine') {
    return serial(async () => {
      // Closed: no mark changes, on or off. With the passkeys unread nobody is a holder,
      // so an off would pass for one that needs no Face ID.
      const no = shut();
      if (no) return no;
      if (typeof on !== 'boolean') return { ok: false, status: 400, error: 'on must be true or false' };
      const one = named(which);
      if (!one.ok) return one;
      const d = one.device;
      if ((d.approver === true) === on) return { ok: true, changed: false, device: { id: d.id, name: d.name, approver: on } };
      d.approver = on;
      await persist();
      onEvent({ kind: 'approver-changed', device: { id: d.id, name: d.name }, on, by });
      return { ok: true, changed: true, device: { id: d.id, name: d.name, approver: on } };
    });
  }

  // A device's Web Push subscription (lib/webpush.mjs checked it): one per device,
  // `null` to drop it. An endpoint another active device holds moves here, so one
  // browser never gets each push twice.
  function setPush(id, push) {
    return serial(async () => {
      const d = active().find(x => x.id === id);
      if (!d) return { ok: false, status: 404, error: 'no such device' };
      if (push) for (const other of active()) if (other !== d && other.push?.endpoint === push.endpoint) other.push = null;
      d.push = push ? { endpoint: push.endpoint, keys: { p256dh: push.keys.p256dh, auth: push.keys.auth }, origin: push.origin ?? null, at: now() } : null;
      await persist();
      return { ok: true };
    });
  }
  // Drop a subscription only while it is still the one that failed (a page may
  // have sent a fresh one while the push was out).
  function dropPush(id, endpoint) {
    return serial(async () => {
      const d = devices.find(x => x.id === id);
      if (!d?.push || d.push.endpoint !== endpoint) return false;
      d.push = null;
      await persist();
      return true;
    });
  }
  // "Count this iPhone" (lib/backup-routes.mjs, which lets only an iPhone's own page ask): the
  // device whose taking a push proves that the owner was reached. The mark is the row's, so
  // it goes with a revoke, and a device paired again starts without it.
  //
  // One at a time (Ultron's 12-23 M1): counting one takes the mark off any other. `instead`
  // is the ids the page said would lose it: when those are no longer the ones that would,
  // nothing changes (`stale`). `ended` names the ones that lost it.
  //
  // Taking a mark off is always let through, a closed store included, and holds for this run
  // even when the write fails (`unwritten`): fewer counted only means that the backup goes
  // out as well. The next write of the list, whatever it is for, puts it on file.
  function setCounted(id, on, { instead = null } = {}) {
    return serial(async () => {
      const no = on === true ? shut() : null;
      if (no) return no;
      const d = active().find(x => x.id === id);
      if (!d) return { ok: false, status: 404, error: 'no such device' };
      if (on !== true) {
        if (d.counted !== true) return { ok: true, changed: false, ended: [] };
        d.counted = false;
        try { await persist(); } catch (err) { return { ok: true, changed: true, ended: [], unwritten: true, code: String(err?.code ?? 'not written') }; }
        return { ok: true, changed: true, ended: [] };
      }
      const others = active().filter(x => x !== d && x.counted === true);
      if (Array.isArray(instead) && (instead.length !== others.length || !others.every(x => instead.includes(x.id)))) return { ok: false, stale: true };
      if (d.counted === true && others.length === 0) return { ok: true, changed: false, ended: [] };
      const before = d.counted;
      d.counted = true;
      for (const x of others) x.counted = false;
      try { await persist(); } catch (err) {
        d.counted = before;
        for (const x of others) x.counted = true;
        throw err;
      }
      return { ok: true, changed: true, ended: others.map(x => x.name) };
    });
  }
  const countedIds = () => active().filter(d => d.counted === true).map(d => d.id);
  // The active devices that take pushes, each with its subscription.
  const pushTargets = () => active().filter(d => d.push?.endpoint).map(d => ({ id: d.id, name: d.name, push: d.push }));
  const hasPush = id => Boolean(active().find(x => x.id === id)?.push);
  // Whether a device is still paired: what an open stream re-checks on every ping.
  const isActive = id => active().some(d => d.id === id);

  // Whether a pairing is under way: asked for and not yet handed its cookie. In memory only, so a
  // restart nobody tapped for waits for it (lib/heal-restart.mjs, timedHoldOf).
  const pairing = () => pending !== null && now() - pending.createdAt < PAIR_CODE_TTL_MS;

  return { load, wasRead, fileState, closed: () => shut()?.error ?? null, authenticate, start, approve, status, revoke, forgetRevoked, list, rows, isActive, find, setApprover, setPush, dropPush, pushTargets, hasPush, setCounted, countedIds, pairing, pendingCode: () => (pending && !pending.approved ? pending.code : null) };
}
