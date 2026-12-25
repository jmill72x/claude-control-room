// Shortcut keys (docs/design/2026-11-12-jarvis-os-shortcuts.md): what an iPhone
// Shortcut holds so it can send into the chat. A key is not a paired device: it lives
// in its own file (`server/data/chat/shortcut-keys.json`, 0600, only the sha256 of each
// key), it travels in an `Authorization: Bearer` header and never as a cookie, and the
// only routes that take one are the two under `/api/shortcut/` that send (a message, a
// presence event). It can't read the thread, open a stream, answer a permission, pair
// or approve anything: those routes take the device cookie, which a key is not.
//
// Pairing never shows, types or copies a key. A paired device makes a one-time code on
// the page (6 letters, 10 minutes, one at a time: a new one replaces the last), or
// `bin/chat-pair shortcut-code <name>` does on the machine. The Shortcut sends that
// code once and gets its key in the answer, which it saves to a file on the phone;
// only the key's hash stays here. Three wrong codes end the code. At most 4 active
// keys; a revoked or expired one keeps its row. A key's name is plain ASCII, 22 characters at
// most, with no brackets or commas: a message's `device` is that name plus
// " (Shortcut…)", cut at 40 UTF-16 units by the store, and the lead reads that mark, so
// no name may push it out or imitate it. Each key remembers the device that made its
// code; revoking that device revokes the keys it made, and a start with keys on revokes
// any whose maker is no longer an active device (`sweepAtStart`).
//
// A keys file that can't be parsed is never written over: it is set aside under
// another name (or, when only some entries are bad, copied aside) and logged; a file
// that can't be read or set aside makes `load` throw, and the caller keeps Shortcut
// keys off. The copy is made once per content (board 3d38337f): a file with bad entries
// stays as it is until the next write, so every restart would copy it again. A copy
// already kept with the same bytes is named instead, and past ASIDE_COPIES_MAX copies
// beside the file no new one is made (the line says so).
//
// Each key remembers the addresses it was used from (what the proxy reported, at most
// 4): the first use from one it has not seen is reported, so a key copied to another
// machine shows up. It is a tripwire, not a lock: a phone can reach the proxy over
// either of its tailnet addresses, so pinning one would break it.
//
// A key that is not used for 30 days stops working (KEY_IDLE_DAYS). A use is a message
// or a presence report the key made: `used` records it, and only that moves the clock,
// so a phone in daily use never meets the limit, and no refused or repeated request
// keeps a key alive unseen. A key with no last use on file (never used, or made before
// this rule) counts from when it was made. Nothing is stored for it: whether a key has
// expired is worked out from those two times on every look. An expired key can't send,
// holds none of the 4 places and keeps its row, and the only way back is a new code and
// a new key. It can still be revoked, and a device revoke takes it too: a revoke is on
// file, so it holds whatever the clock or the build later says.
import { readFile, writeFile, rename, unlink, copyFile, chmod, readdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { newCode, cleanName, idShaped, PAIR_CODE_TTL_MS, PAIR_ATTEMPTS } from './chat-devices.mjs';
import { oneLine } from './chat-events.mjs';

export const KEYS_MAX = 4;
// Copies of a keys file with bad entries kept beside it at most (`<file>.corrupt-<ms>`).
export const ASIDE_COPIES_MAX = 10;
// A message's `device` is cut at 40 UTF-16 units, and the key's name goes there with a
// suffix of at most 18 (" (Shortcut, share)"). An ASCII name of 22 at most is 22 units,
// so the suffix always survives whole.
export const KEY_NAME_MAX = 22;
// Letters, digits, spaces and . _ ' - only (the events module's plain-name shape, less
// the brackets, so a name can't look like the mark).
export const KEY_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._'-]{0,21}$/;
export const isKeyName = v => typeof v === 'string' && KEY_NAME.test(v);
export const KEY_NAME_WORDS = "name must be plain: letters, digits, spaces and . _ ' - only, 22 at most";
// A key's id is 16 hex characters (`claim`'s randomBytes(8)), and a revoke takes an id or
// a name, the id first. A key named like another key's id would make a revoke by that
// name take the other key (Ultron's 12-11 low on 91a71c3, board 70cb9658), so a new code's
// name may not look like an id, by the devices' rule (`idShaped`: 16 letters or digits
// with no space; a key's name is plain ASCII, so its lookalikes don't arise). Keys on
// file from before keep their names, and the revoke's id-first match still holds for them.
export const KEY_ID_SHAPED_WORDS = 'name must not look like a key id (16 letters or digits with no space); add a word to it';
// What a key whose stored name is not plain (a file edited by hand) is called.
export const UNNAMED = 'unnamed key';
export const KEY_PREFIX = 'jsk_';
export const ADDRS_MAX = 4;
// How long a key lives without a use. A fixed rule, not a setting: like the other limits
// here, config can switch Shortcut keys on or off and nothing else.
export const KEY_IDLE_DAYS = 30;
export const KEY_IDLE_MS = KEY_IDLE_DAYS * 24 * 3600e3;
const KEY_SHAPE = /^jsk_[A-Za-z0-9_-]{43}$/;
const TOUCH_EVERY_MS = 60e3;

const sha256 = v => createHash('sha256').update(v).digest('hex');
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
const newSecret = () => randomBytes(32).toString('base64url');

// A time read back from the file: a positive number of milliseconds, or null.
const time = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
// When a key stops working unless it is used first: KEY_IDLE_MS after its last use, or
// after it was made when no last use is on file. Null when the row has neither time.
export function keyExpiresAt(k) {
  const from = time(k?.lastUsedAt) ?? time(k?.createdAt);
  return from === null ? null : from + KEY_IDLE_MS;
}
// Expired at `at`: the idle time has run out, or the row has no time to count from (a
// key that can't be shown to be fresh is not). Written so anything unreadable is expired.
export function keyExpired(k, at) {
  const until = keyExpiresAt(k);
  return until === null || !(at < until);
}

// A key's name as given: one clean line (the device rule), a phone keyboard's curly
// apostrophe made a plain one, then it must be a plain name or it is refused ('').
// Never cut to fit: a name that was cut is not the name that was asked for.
const CURLY = [String.fromCodePoint(0x2018), String.fromCodePoint(0x2019)];
export function cleanKeyName(v) {
  let name = cleanName(v);
  for (const q of CURLY) name = name.replaceAll(q, "'");
  return isKeyName(name) ? name : '';
}

// The key in an Authorization header, or null: `Bearer jsk_…`, nothing else.
export function readBearer(header) {
  if (typeof header !== 'string') return null;
  const m = /^Bearer ([^\s]+)$/.exec(header.trim());
  return m && KEY_SHAPE.test(m[1]) ? m[1] : null;
}

// The one address the proxy says a request came from, or null: X-Forwarded-For holding
// exactly one IP. Anything else (absent, a list, not an address) is "unknown" and is
// neither remembered nor reported.
export function proxyAddress(headers) {
  const raw = headers?.['x-forwarded-for'];
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  return isIP(v) ? v.toLowerCase() : null;
}

// The answer to one key's revoke whose write failed (`revoke`, status 507).
export const keyUnwrittenWords = err => `revoked for this run only; the keys file could not be written (${err?.code ?? err?.name ?? 'error'}), so the key works again after a JarvisOS restart: revoke it again to try the write once more`;
// The 409 of a Revoke again (`revoke` with `again`) whose revoke no longer holds: the key
// is not revoked (a restart since the page's list was loaded read the file, where the
// revoke never was), or the revoke is on file already.
export const KEY_REVOKE_AGAIN_WORDS = Object.freeze({
  works: 'nothing was revoked: the revoke this list showed no longer holds (the JarvisOS server restarted since), so the key is not revoked; revoke it from the list, with Confirm',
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

// The start's sweep, as the server runs it once the device list and the keys file are
// both read (Ultron's 12-11 L4, board 0fa88ee3; `revokeMakersGone` below). The device
// list is known when it was read from its file, or when it was not there and pairing
// is open (a new install: no device at all). A broken file, or one gone while pairing
// is closed, knows no active device, so nothing is swept: a key whose maker is in fact
// active is never taken. Answers the keys revoked, or null when nothing was swept.
export const SWEEP_BY = "the start's sweep: the device that made it is no longer paired";
export async function sweepAtStart({ keys, devices, log = console.log, logError = console.error }) {
  if (!(devices.wasRead() || !devices.closed())) {
    log('shortcuts: no sweep of keys made by a device no longer paired: the device list could not be read, so no active device is known and no key was revoked');
    return null;
  }
  try {
    const gone = await keys.revokeMakersGone(id => devices.isActive(id), SWEEP_BY);
    const n = gone.length;
    log(`shortcuts: the start's sweep revoked ${n} key${n === 1 ? '' : 's'} made by a device no longer paired${n ? ` (${gone.map(k => (isKeyName(k.name) ? k.name : UNNAMED)).join(', ')})` : ''}`);
    return gone;
  } catch (err) {
    logError(`shortcuts: the start's sweep could not write the keys file (${err?.code ?? err?.name ?? 'error'}); the keys made by a device no longer paired are revoked for this run only (each one alerted), and the next start sweeps them again`);
    return null;
  }
}

export function createShortcutKeys({ path, now = () => Date.now(), onEvent = () => {}, log = console.log }) {
  let keys = [];
  let pending = null; // { code, name, createdAt, attempts, by, byId }: a code waiting for its Shortcut
  // Keys revoked in memory whose write failed (`writeRevokes`), until a write lands: id -> who revoked it.
  const unwritten = new Map();
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };

  const validRow = k => isObject(k) && typeof k.id === 'string' && typeof k.keySha256 === 'string';
  // A file that is there but is not a list of keys is set aside, never written over;
  // one with some bad entries is copied aside and the good ones kept. Missing is empty.
  // Anything that can't be read or set aside throws.
  async function load() {
    let text;
    try { text = await readFile(path, 'utf8'); } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
      keys = [];
      return 0;
    }
    let raw = null;
    try { raw = JSON.parse(text); } catch { raw = null; }
    const aside = `${path}.corrupt-${now()}`;
    if (!Array.isArray(raw)) {
      await rename(path, aside);
      log(`shortcut: the keys file was not a list of keys; it was set aside as ${basename(aside)} and no key is known`);
      keys = [];
      return 0;
    }
    keys = raw.filter(validRow);
    if (keys.length !== raw.length) {
      const bad = `shortcut: ${raw.length - keys.length} of ${raw.length} entries in the keys file could not be read`;
      const kept = await keptCopies();
      let same = null;
      for (const name of kept) {
        const had = await readFile(join(dirname(path), name), 'utf8').catch(() => null);
        if (had === text) { same = name; break; }
      }
      if (same !== null) log(`${bad}; a copy of the same file was kept already as ${same}`);
      else if (kept.length >= ASIDE_COPIES_MAX) log(`${bad}; no copy was kept, since ${kept.length} copies are kept beside it already (${basename(path)}.corrupt-*)`);
      else {
        await copyFile(path, aside);
        await chmod(aside, 0o600);
        log(`${bad}; a copy of the file was kept as ${basename(aside)}`);
      }
    }
    return keys.length;
  }
  // The names of the copies set aside beside the file (whole files set aside count too).
  async function keptCopies() {
    const prefix = `${basename(path)}.corrupt-`;
    const names = await readdir(dirname(path)).catch(() => []);
    return names.filter(n => n.startsWith(prefix) && /^\d+$/.test(n.slice(prefix.length)));
  }
  // Every write is the whole list, so one that lands puts every revoke held in memory
  // (`unwritten`, below) on file. Each one is told (Ultron's 12-11 low on 91a71c3, board
  // 70cb9658): its alert said it held for this run only, so the one that says it is on
  // file must come too, whichever write took it (`landed`), save the keys whose caller
  // reports them itself (`own`: the ids `writeRevokes` was given). `persist` takes no
  // argument: `serial(persist)` hands it the queue's last answer.
  const persist = () => save(null);
  const save = async own => {
    await writeJson(path, keys);
    if (unwritten.size > 0) {
      log(`shortcut: the keys file was written; ${unwritten.size} revoke${unwritten.size === 1 ? '' : 's'} that had held for this run only ${unwritten.size === 1 ? 'is' : 'are'} on file now`);
      const held = [...unwritten];
      unwritten.clear();
      for (const [id, by] of held) {
        const row = own?.has(id) ? null : keys.find(k => k.id === id);
        if (row) onEvent({ kind: 'shortcut-revoked', key: { id: row.id, name: row.name }, by, landed: true });
      }
    }
  };
  // A write nothing waits for (a use, a new address). A failed one is logged: a last
  // use that never reached the file would let the key expire early after a restart.
  const saveSoon = () => { serial(persist).catch(err => log(`shortcut: the keys file could not be written (${err?.code ?? err?.name ?? 'error'}); a key's last use may be lost at the next restart`)); };
  // The keys that work: not revoked, and used (or made) within the idle limit.
  const active = () => { const at = now(); return keys.filter(k => !k.revokedAt && !keyExpired(k, at)); };
  const fresh = () => pending !== null && now() - pending.createdAt < PAIR_CODE_TTL_MS;

  // Step 1, on the page (a paired device) or on the machine: a code for one new key,
  // with the key's name. A code still waiting is replaced, so the newest one shown
  // is always the one that works.
  // `by` is the maker's name for the alerts; `byId` its device id (null from the machine).
  function mint(name, { by = 'a paired device', byId = null } = {}) {
    return serial(async () => {
      const clean = cleanKeyName(name);
      if (!clean) return { ok: false, status: 400, error: KEY_NAME_WORDS };
      if (idShaped(clean)) return { ok: false, status: 400, error: KEY_ID_SHAPED_WORDS };
      if (active().length >= KEYS_MAX) return { ok: false, status: 409, error: `at most ${KEYS_MAX} Shortcut keys can be active; revoke one first` };
      pending = { code: newCode(), name: clean, createdAt: now(), attempts: 0, by, byId: typeof byId === 'string' ? byId : null };
      onEvent({ kind: 'shortcut-code-made', name: clean, by });
      return { ok: true, code: pending.code, name: clean, expiresAt: pending.createdAt + PAIR_CODE_TTL_MS };
    });
  }

  // Step 2, from the Shortcut: the code, once. The key is minted here and handed over
  // in the answer; only its hash is kept. A wrong code counts, and the third ends the
  // code whoever sent it.
  function claim(code, { addr = null } = {}) {
    return serial(async () => {
      if (!fresh()) { pending = null; return { ok: false, status: 404, error: 'no Shortcut code is waiting' }; }
      if (typeof code !== 'string' || !same(code.trim().toUpperCase(), pending.code)) {
        pending.attempts++;
        if (pending.attempts >= PAIR_ATTEMPTS) { const { by } = pending; pending = null; onEvent({ kind: 'shortcut-pairing-failed', by }); return { ok: false, status: 429, error: 'too many wrong codes; make a new code' }; }
        return { ok: false, status: 400, error: 'wrong code' };
      }
      const { name, by, byId } = pending;
      pending = null;
      // Checked again here: the file may have gained a key since the code was made.
      if (active().length >= KEYS_MAX) return { ok: false, status: 409, error: `at most ${KEYS_MAX} Shortcut keys can be active; revoke one first` };
      const key = KEY_PREFIX + newSecret();
      const row = { id: randomBytes(8).toString('hex'), name, createdAt: now(), lastUsedAt: null, uses: 0, keySha256: sha256(key), revokedAt: null, addrs: addr ? [addr] : [], madeBy: by, madeById: byId };
      keys.push(row);
      await persist();
      onEvent({ kind: 'shortcut-paired', key: { id: row.id, name: row.name }, by });
      return { ok: true, key, id: row.id, name: row.name };
    });
  }

  // The key a request's Authorization header names: `{ key, expired }`. `key` is the
  // key, or null when the header names none that works (missing, wrong, revoked or
  // expired). `expired` is then the key it did match when that key's idle time has run
  // out, so the route can say why; only a holder of the real key ever learns that. A
  // look is not a use: it never moves the idle clock (`used` does). The file is written
  // at once for a new address.
  function check(header, { addr = null } = {}) {
    const none = { key: null, expired: null };
    const secret = readBearer(header);
    if (!secret) return none;
    const hash = sha256(secret);
    const row = keys.find(k => !k.revokedAt && same(k.keySha256, hash));
    if (!row) return none;
    // A name that is not plain (a file edited by hand) never reaches a message's device.
    const named = { id: row.id, name: isKeyName(row.name) ? row.name : UNNAMED };
    if (keyExpired(row, now())) return { key: null, expired: named };
    if (!Array.isArray(row.addrs)) row.addrs = [];
    if (addr !== null && !row.addrs.includes(addr)) {
      // Remembered while there is room; past that it is reported each time (the
      // alert limiter holds repeats back), never silently accepted as known.
      if (row.addrs.length < ADDRS_MAX) row.addrs.push(addr);
      // The address goes to the service log only; the pushed words leave it out.
      log(oneLine(`shortcut: the key ${row.name} was used from ${addr}, an address it had not used before`));
      onEvent({ kind: 'shortcut-new-address', key: { id: row.id, name: row.name }, addr });
      saveSoon();
    }
    return { key: named, expired: null };
  }
  // The same look as a plain answer, the key or null, so a caller that only asks "does
  // this key work" can't take an expired one for a yes.
  const authenticate = (header, opts) => check(header, opts).key;

  // A use: the key made a message or a presence report (lib/shortcut-routes.mjs calls
  // this then, and at no other time). It counts, and it is what the idle expiry runs
  // from. The file is written at most once a minute for it; a last use that reads as
  // later than now (the clock was set back) is written over.
  function used(id) {
    const at = now();
    const row = active().find(k => k.id === id);
    if (!row) return false;
    row.uses = (Number.isInteger(row.uses) ? row.uses : 0) + 1;
    // How long since the last use on file (since forever when there is none).
    const since = at - (time(row.lastUsedAt) ?? 0);
    if (since > TOUCH_EVERY_MS || since < 0) {
      row.lastUsedAt = at;
      saveSoon();
    }
    return true;
  }

  // Revoke one key, by id or by exact name. An expired key can be revoked like any
  // other that is not revoked yet: expiry is worked out from the clock, a revoke is
  // written down, so only a revoke outlives a clock set back or an older build. An id
  // means that row, working or expired. A name means the working key of that name when
  // there is one (a phone paired again after its key expired keeps the name), and an
  // expired one only when no working key has it.
  //
  // A write that fails (Ultron's 12-11 low on be51bdc, board 334dbd97) leaves the key
  // revoked for this run, alerted as such (`writeRevokes`), and answers a 507 that says
  // so; the page's DELETE and `chat-pair shortcut-revoke` show its words. A revoke of a
  // key held that way (`unwritten`: by its id or name, before any write lands) tries the
  // write again instead of answering "no such active Shortcut key", which would read as
  // done; written, it is told again (`retried`).
  //
  // `again` is the page's Revoke again (`?again=1`; Ultron's 12-14 lows on d2ed112, board
  // 55d78cd7): by id only, it tries a held revoke's write and nothing else. A list loaded
  // before a restart still shows the button for a key the restart brought back, and a
  // plain revoke would take it in one tap with no Confirm: not held, it is a 409 that
  // says why, and nothing changes.
  function revoke(which, by, { again = false } = {}) {
    return serial(async () => {
      if (again === true) {
        const row = typeof which === 'string' ? keys.find(k => k.id === which) : undefined;
        if (!row) return { ok: false, status: 404, error: 'no such active Shortcut key' };
        if (!unwritten.has(row.id)) return { ok: false, status: 409, error: row.revokedAt ? KEY_REVOKE_AGAIN_WORDS.written : KEY_REVOKE_AGAIN_WORDS.works };
        return revokeAnswer(row, by, { retried: true });
      }
      const at = now();
      const open = typeof which === 'string' ? keys.filter(k => !k.revokedAt && (k.id === which || k.name === which)) : [];
      // The id first (found 12-11 with board 334dbd97): a working key named like another
      // key's id made that id ambiguous (409), so the other key could not be revoked by
      // its id, from the page or chat-pair, while the named one was live. The other way
      // round, a revoke by such a name takes the key whose id it is: so a new code's name
      // may not look like an id (`mint`, board 70cb9658), and chat-pair prints the id of
      // the key it revoked.
      const byId = open.filter(k => k.id === which);
      const first = byId.length > 0 ? byId : open.filter(k => !keyExpired(k, at));
      const named = first.length > 0 ? first : open;
      if (named.length === 0) {
        const held = typeof which === 'string' ? keys.filter(k => unwritten.has(k.id) && (k.id === which || k.name === which)) : [];
        const again = held.filter(k => k.id === which);
        const one = again.length > 0 ? again : held;
        if (one.length === 0) return { ok: false, status: 404, error: 'no such active Shortcut key' };
        if (one.length > 1) return { ok: false, status: 409, error: 'more than one Shortcut key of that name waits for its revoke to be written; use its id' };
        return revokeAnswer(one[0], by, { retried: true });
      }
      if (named.length > 1) return { ok: false, status: 409, error: 'more than one active Shortcut key has that name; use its id' };
      const row = named[0];
      row.revokedAt = now();
      // A code not yet used goes too: a revoke must never leave a key waiting to be
      // picked up.
      pending = null;
      return revokeAnswer(row, by);
    });
  }
  // One key's revoke written (or tried again) and answered. Its maker may be an active
  // device, so no start's sweep would revoke it again: the alert says to revoke it again.
  async function revokeAnswer(row, by, { retried = false } = {}) {
    const key = { id: row.id, name: row.name };
    try { await writeRevokes([row], by, { swept: false, retried }); } catch (err) {
      return { ok: false, status: 507, unwritten: true, key, error: keyUnwrittenWords(err) };
    }
    return { ok: true, key };
  }

  // A paired device was revoked: every key whose code it made and that is not revoked
  // yet goes with it, expired ones too (so none of them can come back, whatever the
  // clock or the build), and so does a code it made that is still waiting. Answers the
  // keys revoked. `swept`: whether the next start's sweep would revoke them again should
  // this write fail, false when the device's own revoke was not written (server.mjs).
  function revokeMadeBy(deviceId, by, { swept = true } = {}) {
    return serial(async () => {
      if (typeof deviceId !== 'string' || deviceId === '') return [];
      if (pending?.byId === deviceId) pending = null;
      const rows = keys.filter(k => !k.revokedAt && k.madeById === deviceId);
      if (rows.length === 0) return [];
      for (const row of rows) row.revokedAt = now();
      pending = null;
      await writeRevokes(rows, by, { swept });
      return rows.map(row => ({ id: row.id, name: row.name }));
    });
  }

  // Writes the revokes just made (one key's, a device's revoke or the start's sweep), and
  // reports each key. A write that fails reports them all the same (Ultron's 12-11 lows on
  // 94e2b80 and be51bdc, boards ee05add0 and 334dbd97), marked `unwritten`: they hold for
  // this run only, and each stays in `unwritten` until a write lands. `swept` says the
  // next start's sweep revokes them again (their maker is no active device on file);
  // without it the alert says to revoke the key again. The error then goes on to the
  // caller.
  // A key held already whose write fails again (a revoke of it tried again) keeps who
  // made its revoke, so a `landed` later names them, and is told without an alert
  // (`repeat`: alerted at the first failure; Ultron's 12-14 lows on d2ed112, board 55d78cd7).
  async function writeRevokes(rows, by, { swept = true, retried = false } = {}) {
    let failed = null;
    const held = new Set(rows.filter(row => unwritten.has(row.id)).map(row => row.id));
    try { await save(new Set(rows.map(row => row.id))); } catch (err) { failed = err; }
    if (failed) for (const row of rows) if (!held.has(row.id)) unwritten.set(row.id, by);
    for (const row of rows) onEvent({ kind: 'shortcut-revoked', key: { id: row.id, name: row.name }, by, ...(failed ? { unwritten: true, swept } : {}), ...(retried ? { retried: true } : {}), ...(failed && held.has(row.id) ? { repeat: true } : {}) });
    if (failed) throw failed;
  }

  // The start's sweep (Ultron's 12-11 L4, board 0fa88ee3): `revokeMadeBy` runs on a
  // device's revoke only while Shortcut keys are on, so a device revoked while they were
  // off, one whose row was taken out since (`forget-revoked`), or one whose revoke's write
  // here failed, left its keys live. Once both files are read, every key not revoked yet
  // whose `madeById` names a device `isActive` does not know is revoked, expired ones
  // too, each reported like any key revoke (a failed write too: `writeRevokes`). A key
  // with no `madeById` (a code `chat-pair shortcut-code` made on the machine; every key a
  // device made has had it since keys began, fc845fc) has no device to go with and
  // stays. A code still waiting is left alone: the sweep runs once, at the start, before
  // any code can be made. The caller runs it only when the device list is known:
  // `isActive` answering false for a device that is in fact active would take its keys.
  // Answers the keys revoked.
  function revokeMakersGone(isActive, by) {
    return serial(async () => {
      if (typeof isActive !== 'function') return [];
      const rows = keys.filter(k => !k.revokedAt && typeof k.madeById === 'string' && k.madeById !== '' && isActive(k.madeById) !== true);
      if (rows.length === 0) return [];
      for (const row of rows) row.revokedAt = now();
      await writeRevokes(rows, by);
      return rows.map(row => ({ id: row.id, name: row.name }));
    });
  }

  // What the page and the machine may see of the keys: never a hash or an address.
  // `madeBy` is the name of the device that made the key's code (or chat-pair's words).
  // `expiresAt` is when the key stops working unless it is used first (null once
  // revoked, or with no time on file), and `expired` whether that has passed, by this
  // machine's clock. `unwritten`: a revoked key whose revoke holds for this run only
  // (`writeRevokes`), so the page offers Revoke again and `chat-pair shortcuts` says so
  // (Ultron's 12-11 low on 91a71c3, board 70cb9658).
  const list = () => {
    const at = now();
    return keys.map(k => ({
      id: k.id, name: k.name, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt ?? null, uses: Number.isInteger(k.uses) ? k.uses : 0,
      revokedAt: k.revokedAt ?? null, madeBy: typeof k.madeBy === 'string' ? k.madeBy : null,
      expiresAt: k.revokedAt ? null : keyExpiresAt(k), expired: !k.revokedAt && keyExpired(k, at), unwritten: unwritten.has(k.id)
    }));
  };

  // Whether a code is waiting for its Shortcut, and for which name (never the code).
  const waiting = () => (fresh() ? { name: pending.name, expiresAt: pending.createdAt + PAIR_CODE_TTL_MS } : null);

  return { load, mint, claim, check, authenticate, used, revoke, revokeMadeBy, revokeMakersGone, list, waiting };
}
