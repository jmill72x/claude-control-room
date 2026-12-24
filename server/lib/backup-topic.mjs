// The ntfy topic the lead's own alerts fall back to when this server can't deliver one
// ("single pane" build 29; NEXT §183): made, shown, replaced and tested from the owner's
// phone (lib/backup-routes.mjs), where it used to take a sitting at the Mac.
//
// The topic is the only lock on free ntfy.sh: whoever has it can send the owner alerts and
// read them. So it is a secret, kept in the login Keychain under the very item the lead's
// alert code reads (service ntfy-topic, account jarvis: jarvis/ntfy.py), and no other
// item is ever named here: this server's own topic (notify.mjs, account
// claude-control-room), another project's and the Pi's stay as they are.
//
// Where the value goes: from here to `security -i` on stdin (never argv, which `ps` shows),
// to notify.mjs's publish for a test, and to the caller of make, replace and show, which the
// routes let in only after Face ID. Never into a log line, an error, a file or a status: an
// error here is one of the fixed words below, never `security`'s own output, which can echo
// what it was given.
//
// "Set up" is the owner's word that a test arrived, never that ntfy took one. The proof is
// tied to the item as the Keychain holds it: `version` is a hash of the item's attributes
// (its dates among them), which `security` prints without the value. A topic replaced here,
// at the Mac or by anything else has another version, so the proof no longer counts. Not a
// hash of the topic: a short one somebody chose could be guessed from it.
//
// State is data/backup-alerts.json (0600): the proof, the last test still waiting for an
// answer, and when the last day's tests went. It holds no topic.
import { createHash, randomBytes } from 'node:crypto';
import { LOGIN_KEYCHAIN, NOT_FOUND, keychainPathOk, keychainReadable, missingMeansNone, runSecurity } from './vapid-store.mjs';
import { NTFY } from './ntfy-note.mjs';

export const BACKUP_SERVICE = 'ntfy-topic';
export const BACKUP_ACCOUNT = 'jarvis';
const ITEM = Object.freeze(['-s', BACKUP_SERVICE, '-a', BACKUP_ACCOUNT]);
// As long as the lead's own code waits: a Keychain that wants a password at the Mac shows a
// prompt nobody sees, and `security` waits on it for ever.
export const KEYCHAIN_TIMEOUT_MS = 20e3;
// What one act may take in all, from its request on (Ultron's 12-23 L8): a make or a replace
// asks the Keychain four or five times, and a phone gives up long before all of those have
// timed out. The wait behind another act counts too.
export const ACT_MS = 30e3;
// A new name is written, and a test posted, only with this much of it left, so that what
// came of it can still be said.
export const ACT_RESERVE_MS = 8e3;
// What ntfy takes, and what jarvis/ntfy.py checks before it sends.
const TOPIC = /^[A-Za-z0-9_-]{1,64}$/;
export const TESTS_PER_WINDOW = 5;
export const TEST_WINDOW_MS = 10 * 60e3;
// And in any 24 hours, kept across a restart (Ultron's 12-23 L2): ntfy.sh gives a home
// address a daily allowance, which the lead's real alerts share.
export const TESTS_PER_DAY = 12;
export const TEST_DAY_MS = 24 * 60 * 60e3;
// How long "Did it arrive?" waits. Past it he sends another: an old test proves little.
export const ANSWER_MS = 60 * 60e3;
// An answer sooner than this after the test went is a double tap, not his word (L3).
export const ANSWER_MIN_MS = 3000;

// 130 random bits in letters and digits that survive being read aloud or typed. The first
// word tells it apart in the ntfy app from any other topic there.
const LETTERS = 'abcdefghijklmnopqrstuvwxyz234567';
export const newTopic = (bytes = randomBytes) => `jarvis-${[...bytes(26)].map(b => LETTERS[b & 31]).join('')}`;

export const WORDS = Object.freeze({
  locked: 'The Mac mini\'s Keychain is locked. Unlock it at the mini (signing in there does it), then try again.',
  silent: 'The Mac mini\'s Keychain did not answer. It may be locked, or asking for a password on the mini\'s screen.',
  failed: 'The Mac mini\'s Keychain could not be used.',
  exists: 'A private name is there already, so nothing was made. Show it, or replace it.',
  changed: 'The private name has changed since this page last looked, so nothing was done. Look again, then choose.',
  gone: 'There is no private name in the Keychain any more. Set up backup alerts again.',
  invalid: 'What the Keychain holds is not a name ntfy takes. Replace it.',
  notStored: 'The new name could not be saved in the Keychain. Backup alerts are as they were before.',
  asBefore: 'No new name was saved: backup alerts are as they were before.',
  unsure: 'The Keychain may or may not hold the new name. Close this, open it again, and send a test before you rely on it.',
  many: 'That is enough tests for now. Wait ten minutes, then send another.',
  day: `That was ${TESTS_PER_DAY} tests in one day, the most there can be. Nothing was sent. Send another tomorrow.`,
  soon: 'That answer came sooner than a message can. It was not counted. Look in the ntfy app, then answer.',
  network: 'The Mac mini got no answer from ntfy: its network may be down, or ntfy is. The test most likely did not go out.',
  busy: 'ntfy is turning messages away for now (too many from this address). Nothing was sent. Try again later.',
  noTest: 'That test is no longer waiting for an answer. Send another.',
  notSaved: 'Your answer could not be saved on the Mac mini, so this is still not proven. Try again.'
});
const refusedWords = status => `ntfy refused the test (${status}). Nothing was sent.`;

const fail = (status, error, code) => ({ ok: false, status, error, code });

// `file` is a sent store (lib/sent-store.mjs). `run`, `readable`, `publish`, `now`, `mono` (a
// clock that only runs forward, for the acts' limit) and `make` are for tests, which pass
// stand-ins: never the real `security` or ntfy.
export function createBackupTopic({ file, publish, run = runSecurity, keychain = LOGIN_KEYCHAIN, readable = keychainReadable, now = () => Date.now(), mono = () => performance.now(), make: makeTopic = newTopic }) {
  let state = { proof: null, test: null, tests: [] }; // `tests`: when each went, the last day's
  let queue = Promise.resolve();
  // `fn` gets `left()`: what is left of its act's time, in ms.
  const serial = fn => {
    const end = mono() + ACT_MS, left = () => end - mono();
    const next = queue.then(() => fn(left));
    queue = next.catch(() => {});
    return next;
  };
  // `security -i` reads the path as a word of its line, so one that is not a single word is
  // never handed to it (L6). Past the act's time nothing more is started.
  const pathOk = keychainPathOk(keychain);
  const security = async (left, args, input = null) => {
    if (!pathOk) return { code: null };
    const ms = Math.min(KEYCHAIN_TIMEOUT_MS, Math.floor(left()));
    return ms > 0 ? run(args, input, { capture: true, timeoutMs: ms }) : { code: null, timedOut: true };
  };
  // Not a moment that can't be: a clock set back would hold tests up for as long.
  const within = (list, at, ms) => list.filter(t => t <= at && at - t < ms);

  const isAt = v => Number.isSafeInteger(v) && v > 0;
  const isVersion = v => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v);
  async function load() {
    const raw = await file.read();
    const p = raw?.proof, t = raw?.test;
    state = {
      proof: isVersion(p?.version) && isAt(p.at) ? { version: p.version, at: p.at } : null,
      test: isVersion(t?.version) && isAt(t.at) && isVersion(t.id) ? { id: t.id, version: t.version, at: t.at } : null,
      tests: Array.isArray(raw?.tests) ? raw.tests.filter(isAt).slice(-TESTS_PER_DAY) : []
    };
  }
  // On disk first: a proof that would be gone after a restart is not one.
  async function save(next) {
    await file.write(next);
    state = next;
  }

  // A `security` that failed, as fixed words. 36: the Keychain is locked and nobody can be
  // asked; 51: the password was wrong; 128: the prompt was turned down.
  function trouble(r) {
    if (r.timedOut === true) return fail(503, WORDS.silent, 'silent');
    if (r.code === 36 || r.code === 51 || r.code === 128) return fail(503, WORDS.locked, 'locked');
    return fail(503, WORDS.failed, `exit ${Number.isInteger(r.code) ? r.code : '?'}`);
  }

  // Whether the item is there, and which version of it. No -w: the value is not read.
  async function look(left) {
    const r = await security(left, ['find-generic-password', ...ITEM, keychain]);
    if (r.code === NOT_FOUND) return (await missingMeansNone(keychain, readable)) ? { ok: true, here: false, version: null } : trouble(r);
    if (r.code !== 0) return trouble(r);
    const about = String(r.stdout ?? '');
    // No attributes: a version could not tell one topic from the next.
    if (about.trim() === '') return trouble({ code: null });
    return { ok: true, here: true, version: createHash('sha256').update(about).digest('hex').slice(0, 16) };
  }
  async function read(left) {
    const r = await security(left, ['find-generic-password', ...ITEM, '-w', keychain]);
    if (r.code === NOT_FOUND) return (await missingMeansNone(keychain, readable)) ? fail(409, WORDS.gone, 'gone') : trouble(r);
    if (r.code !== 0) return trouble(r);
    const topic = String(r.stdout ?? '').trim();
    return TOPIC.test(topic) ? { ok: true, topic } : fail(409, WORDS.invalid, 'invalid');
  }

  // A new topic into the Keychain, read back before it is shown: `security -i` exits 0 even
  // when the command inside it failed. Without `over` there is no -U, so an item that came
  // to be there meanwhile makes `security` refuse and is never written over.
  async function store(left, over) {
    const topic = makeTopic();
    if (!TOPIC.test(topic)) return fail(500, WORDS.notStored, 'made badly');
    if (left() < ACT_RESERVE_MS) return fail(503, `${WORDS.silent} ${WORDS.asBefore}`, 'silent');
    // Time is kept back for the look at what came of it.
    const w = await security(() => left() - ACT_RESERVE_MS / 2, ['-i'], `add-generic-password ${over ? '-U ' : ''}${ITEM.join(' ')} -w ${topic} ${keychain}\n`);
    looking = null; // what a status asked before this says nothing of it
    const back = await read(left);
    if (back.ok && back.topic === topic) {
      // A new name is unproven whatever its version reads as: any proof was another's.
      const none = { ...state, proof: null, test: null };
      await save(none).catch(() => { state = none; });
      return { ok: true, topic };
    }
    if (back.ok && !over) return fail(409, WORDS.exists, 'exists');
    if (back.ok || back.code === 'gone') {
      const why = w.timedOut === true || w.code !== 0 ? trouble(w) : null;
      return fail(503, why ? `${why.error} ${WORDS.asBefore}` : WORDS.notStored, why?.code ?? 'not stored');
    }
    return fail(503, WORDS.unsure, `read back: ${back.code}`);
  }

  // What the page shows, without the topic. `test`: one that waits for his answer. A test or
  // a proof of another version of the item is neither. Statuses asked for at the same time
  // share one `security`: a Keychain that hangs holds one of them, however often a page asks.
  let looking = null;
  async function status() {
    const at = now();
    if (looking === null) {
      const mine = look(() => KEYCHAIN_TIMEOUT_MS).finally(() => { if (looking === mine) looking = null; });
      looking = mine;
    }
    const seen = await looking;
    if (!seen.ok) return { topic: 'unknown', why: seen.error, version: null, provenAt: null, test: null };
    const { proof, test } = state;
    const live = seen.here && test !== null && test.version === seen.version && at - test.at < ANSWER_MS;
    return {
      topic: seen.here ? 'here' : 'none', why: null, version: seen.version,
      provenAt: seen.here && proof !== null && proof.version === seen.version ? proof.at : null,
      test: live ? { id: test.id, at: test.at } : null
    };
  }

  const make = () => serial(async left => {
    const seen = await look(left);
    if (!seen.ok) return seen;
    if (seen.here) return fail(409, WORDS.exists, 'exists');
    return store(left, false);
  });
  // `version` is the one the page showed when he chose Replace.
  const replace = version => serial(async left => {
    const seen = await look(left);
    if (!seen.ok) return seen;
    if (!seen.here) return fail(409, WORDS.gone, 'gone');
    if (seen.version !== version) return fail(409, WORDS.changed, 'changed');
    // A locked Keychain still answers `look`: found out here, before anything is written.
    const old = await read(left);
    if (!old.ok && old.code !== 'invalid') return old;
    return store(left, true);
  });
  const show = () => serial(read);

  // The fixed words of notify.mjs's publish, loud as the lead's own alerts are.
  const test = () => serial(async left => {
    const day = within(state.tests, now(), TEST_DAY_MS);
    if (day.length >= TESTS_PER_DAY) return fail(429, WORDS.day, 'the day\'s tests');
    if (within(day, now(), TEST_WINDOW_MS).length >= TESTS_PER_WINDOW) return fail(429, WORDS.many, 'many');
    // Looked at first: one replaced between the two reads makes this test the old one's.
    const seen = await look(left);
    if (!seen.ok) return seen;
    if (!seen.here) return fail(409, WORDS.gone, 'gone');
    const has = await read(left);
    if (!has.ok) return has;
    if (left() < ACT_RESERVE_MS) return fail(503, WORDS.silent, 'silent');
    // Written down before it goes, whatever becomes of it: a restart doesn't give it back.
    const counted = { ...state, tests: [...day, now()] };
    await save(counted).catch(() => { state = counted; });
    const sent = await publish({ topic: has.topic, ntfyTitle: NTFY.backupTest, priority: 'high', timeoutMs: Math.min(KEYCHAIN_TIMEOUT_MS, Math.floor(left())) });
    const at = now();
    if (sent?.sent !== true) {
      const http = /^HTTP (\d{3})$/.exec(sent?.reason ?? '')?.[1] ?? null;
      if (http === '429') return fail(502, WORDS.busy, 'HTTP 429');
      return http ? fail(502, refusedWords(http), `HTTP ${http}`) : fail(502, WORDS.network, 'network');
    }
    const next = { id: randomBytes(8).toString('hex'), version: seen.version, at };
    // Kept in memory at least: a file that can't be written fails his answer, not the test.
    await save({ ...state, test: next }).catch(() => { state = { ...state, test: next }; });
    return { ok: true, test: { id: next.id, at: next.at } };
  });

  // His word on one test. Yes proves the version it went to, if that is still the one there;
  // No takes any earlier proof away too. Its age is the one it had when he tapped.
  const answer = (id, arrived) => { const tapped = now(); return serial(async left => {
    const t = state.test;
    if (t === null || t.id !== id || tapped - t.at >= ANSWER_MS) return fail(409, WORDS.noTest, 'no test');
    if (tapped - t.at < ANSWER_MIN_MS) return fail(409, WORDS.soon, 'too soon');
    const seen = await look(left);
    if (!seen.ok) return seen;
    if (!seen.here || seen.version !== t.version) return fail(409, WORDS.changed, 'changed');
    const next = { ...state, proof: arrived ? { version: t.version, at: now() } : null, test: null };
    try { await save(next); } catch (err) {
      // A No holds for this run all the same.
      if (!arrived) state = next;
      return fail(507, WORDS.notSaved, String(err?.code ?? 'not written'));
    }
    return { ok: true, provenAt: next.proof?.at ?? null };
  }); };

  return { load, status, make, replace, show, test, answer };
}
