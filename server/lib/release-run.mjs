// "Release from the phone" (build 34; NEXT §198): the server's part of a release of the lead's
// own programs. One pinned script does all of it (bin/release in the release folder); this
// module asks it what there is to release (`--card`), starts it with the four ids of that card
// (`--start`), and reads the state file it writes. It never ends a start, and it never says
// that something moved, or did not, unless the script said so.
//
// The three faults it is built against:
// - A tap that starts another release than the one shown. The card is asked for afresh before
//   Face ID and again at the tap; its `bound` and every field `bound` covers must be the shown
//   card's, and the ids handed over are that last card's.
// - A page that says "in place" when it is not. Only the script's own ending says so, for a
//   state file this start wrote, with the exit code that goes with it, and while the release
//   folder stands on that commit.
// - A release beside something else. A start is refused unless the script's quiet list is empty
//   and this server sees no agent run, open card, fire drill, restart of its own or Restart
//   Jarvis; what can't be seen is not quiet. And `running()` holds those four while a release
//   runs. It holds from the claim, made before anything waits, until the script's process is
//   gone and no release-pin of its is left.
//
// What a run is, from the state file (`phase`):
//   running   no ending, begun since this Mac last started, and its pid lives, or the pid of the
//             program it waited for (`child`): a script that is gone in its tests leaves
//             release-pin at work, and that may move the pin an hour later
//   limbo     no ending, nothing of it lives, and `--card` has not yet said what it left and
//             that release-pin is done: still running, for every hold
//   cut       no ending, and `--card` has said so
//   ended     it has an ending
//
// What holds Restart Jarvis after an ending is not the last run but what is there now
// (`standing`): each release that moved and did not end well is remembered, apart from the state
// file, which the next start replaces, and `--card` is asked about it until it says that nothing
// of it is left. A later release that stops before its own move changes none of that.
import { randomBytes } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { mkdir, open, readdir, unlink } from 'node:fs/promises';
import { uptime } from 'node:os';
import { join } from 'node:path';
import { execFile, spawn as nodeSpawn } from './child-process.mjs';
import { PYTHON, pythonArgs } from './program-check.mjs';
import { oneLine } from './chat-events.mjs';
import { goingNow } from './card-line.mjs';
import { sessionsMayHideRun } from './live-agents.mjs';
import { parsePs, runPs } from './chat-verify.mjs';
import { CARD_MAX_BYTES, QUIET_NAMES, isBound, isCommit, parseCard, pinnedCommit, readOffer, readState, sameCard, shownTitles } from './release-card.mjs';
import { HOLD_WORDS, OUTCOMES, RELEASE_WORDS, RESTART_WORDS, STUCK_PUSH, endedPush } from './release-text.mjs';

export const KILL_FILE = 'release-off';
export const LEDGER_MAX_BYTES = 64 * 1024;
export const KEEP_STARTS = 20;
export const KEEP_OUTS = 10;
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const PASS_MS = 5 * SEC;
export const CARD_EVERY_MS = MIN;            // at most this often while nobody asks to start
export const CARD_END_MS = 5 * MIN;          // `--card` changes nothing, so it may be ended
export const CARD_WAIT_MS = 45 * SEC;        // how long a tap waits for its own fresh card
export const JUDGE_EVERY_MS = MIN;
export const JUDGE_TRIES = 3;                // so many looks with no usable answer before "the machine"
// How often `--card` is asked about a release that holds Restart Jarvis: by itself, and while
// somebody asks whether he can be restarted.
export const STANDING_EVERY_MS = 10 * MIN;
export const STANDING_ASKED_MS = MIN;
export const STANDING_MAX = 8;
// A process with a run's pid that began this much later than the run is another program.
export const SAME_PROGRAM_MS = 2 * MIN;
export const STUCK_TESTS_MS = 75 * MIN;
export const STUCK_START_MS = 40 * MIN;      // the script ends its own wait for the test start at 30
export const STUCK_MS = 30 * MIN;
export const ORPHAN_MS = 75 * MIN;           // release-pin ends its own tests after an hour
export const TRIES_PER_COMMIT = 2;
export const STARTS_PER_DAY = 3;
export const TELL_FOR_MS = HOUR;
export const SHOWN_MS = Object.freeze({ ready: 12 * HOUR, before: DAY, unstarted: DAY, untested: 3 * DAY, failed: 14 * DAY, after: 3 * DAY, unsure: 3 * DAY, mini: 3 * DAY });
const ENTRY_ID = /^[0-9a-f]{16}$/;
const EXITS = Object.freeze({ ready: 0, stopped: 1, 'in-place-untested': 4, 'in-place-failed': 5 });
const MINI_CODES = Object.freeze(['move', 'old-pin']);
// Whether a stop with this code can't be finished from here: after a move the review refuses it
// now (`verdict`), every try would stop there again.
const atMini = (code, moved) => MINI_CODES.includes(code) || (code === 'verdict' && moved === true);
// The steps before the tests: a run that ended there has tried nothing yet.
const EARLY = Object.freeze(['lock', 'checks']);
const BAD = Object.freeze(['failed', 'after', 'mini']);
const stuckAfter = step => (step === 'tests' ? STUCK_TESTS_MS : step === 'test-start' ? STUCK_START_MS : STUCK_MS);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = v => (Number.isFinite(v) ? v : null);
const errorOf = err => err?.code ?? err?.name ?? 'error';

// Config's `release`: { "enabled": true } is the switch's default (lib/switches.mjs, `release`).
export function readReleaseConfig(config) {
  const raw = config?.release;
  if (raw === undefined || raw === null) return { on: false, problems: [] };
  if (!isObject(raw)) return { on: false, problems: ['release is not an object; releases from the phone stay off'] };
  const problems = Object.keys(raw).filter(k => k !== 'enabled').map(k => `release.${k} is not a setting (only "enabled"); it is ignored`);
  if (raw.enabled !== undefined && raw.enabled !== true && raw.enabled !== false) problems.push('release.enabled must be true or false; releases from the phone stay off');
  return { on: raw.enabled === true, problems };
}

// Where everything is. The script is always the pinned one, run as the contract says.
export function releasePlaces(home) {
  const folder = join(home, 'Projects', '.worktrees', 'jarvis-release');
  const state = join(home, '.local', 'state', 'jarvis-os', 'release');
  return { file: PYTHON, script: join(folder, 'bin', 'release'), cwd: join(home, 'Projects'), pin: folder, offer: join(state, 'offer'), state: join(state, 'state.json') };
}
// Its environment: these four and nothing of this service's own (lib/child-process.mjs adds
// xcrun_nocache=1 to every child, as everywhere).
export const releaseEnv = (home, base = process.env) => ({ HOME: home, ...Object.fromEntries(['USER', 'LOGNAME', 'TMPDIR'].filter(k => typeof base?.[k] === 'string' && base[k] !== '').map(k => [k, base[k]])) });

const defaultIsAlive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const defaultThere = script => { try { const st = lstatSync(script); return st.isFile() && st.uid === process.getuid() && (st.mode & 0o022) === 0; } catch { return false; } };
const defaultRunCard = ({ file, args, cwd, env }) => new Promise(ok => {
  execFile(file, args, { cwd, env, timeout: CARD_END_MS, killSignal: 'SIGTERM', maxBuffer: CARD_MAX_BYTES }, (err, stdout) => ok({ exit: err ? (Number.isInteger(err.code) ? err.code : null) : 0, stdout }));
});

// How a run ended, by the script's own fields: one of OUTCOMES (lib/release-text.mjs). `ending`
// null is a run that was cut off, and `moved` and `mini` are then `--card`'s. Anything but a
// plain true or false for `moved`, and anything but a plain false for `mini`, is the machine.
export function outcomeOf({ ending, code = '', moved = null, mini = true }) {
  if (ending === 'ready') return 'ready';
  if (ending === 'in-place-untested') return 'untested';
  if (ending === 'in-place-failed') return 'failed';
  if (mini !== false || atMini(code, moved)) return 'mini';
  return moved === true ? 'after' : moved === false ? 'before' : 'mini';
}

// The agent runs going now, for `checks.runs`: { known, n }. `panel` is the cache's `sessions`
// entry and `waits` the page's approval waits with the answered ones, as Restart Jarvis takes
// them. Known only by the rule the cards' own count uses (lib/card-line.mjs, goingNow): the
// reading is current and whole, and missed nothing that could hide a live run. A run stuck on a
// card, or at a long command, has left the live list; its wait still names it.
export function runsGoing(panel, waits) {
  const known = goingNow(panel, { mayHide: sessionsMayHideRun }) !== null && Array.isArray(waits);
  const ids = new Set((Array.isArray(panel?.data?.liveAgents?.runs) ? panel.data.liveAgents.runs : []).map((r, i) => r?.id ?? `row-${i}`));
  for (const w of Array.isArray(waits) ? waits : []) if (typeof w?.row === 'string' && w.row !== '') ids.add(w.row);
  return { known, n: ids.size };
}

function entryOf(e) {
  if (!isObject(e) || typeof e.id !== 'string' || !ENTRY_ID.test(e.id) || !isCommit(e.commit) || !Number.isFinite(e.at)) return null;
  return {
    id: e.id, commit: e.commit, by: typeof e.by === 'string' ? e.by.slice(0, 80) : '', at: e.at, finishing: e.finishing === true,
    testsSeconds: num(e.testsSeconds), pid: Number.isSafeInteger(e.pid) ? e.pid : null, endedAt: num(e.endedAt), exit: Number.isInteger(e.exit) ? e.exit : null,
    outcome: OUTCOMES.includes(e.outcome) ? e.outcome : null, cut: e.cut === true, code: typeof e.code === 'string' ? e.code.slice(0, 32) : '', step: typeof e.step === 'string' ? e.step.slice(0, 16) : null,
    toldAt: num(e.toldAt), startTold: e.startTold !== false
  };
}
// One release that moved and did not end well, as the ledger has it. `seen` is the last usable
// word of `--card` on it: { moved, mini, code }, or null. `under` is the later release that ended
// well over it: with the folder on that one it holds nothing, rolled back from it, it does again.
function standingOf(e) {
  if (!isObject(e) || typeof e.run !== 'string' || !ENTRY_ID.test(e.run) || !isCommit(e.commit) || !BAD.includes(e.outcome) || !Number.isFinite(e.at)) return null;
  const s = isObject(e.seen) ? { moved: typeof e.seen.moved === 'boolean' ? e.seen.moved : null, mini: e.seen.mini !== false, code: typeof e.seen.code === 'string' ? e.seen.code.slice(0, 32) : '' } : null;
  return { run: e.run, commit: e.commit, outcome: e.outcome, at: e.at, askedAt: num(e.askedAt) ?? 0, soon: e.soon === true, seen: s, under: isCommit(e.under) ? e.under : null };
}

// When this Mac started, in ms: a pid written down before that is another program's by now. If
// that can't be read, everything counts as since the start: too long a wait, never a start or a
// restart beside a release that still runs.
export function bootTime(up = uptime) {
  try { return Date.now() - up() * 1000; } catch { return 0; }
}

// `places` as releasePlaces gives them; `outDir` where a run's own output goes; `store` the
// ledger (lib/sent-store.mjs). `enabled()` is the switch, `killed()` the kill file.
// `checks`, each asked at the moment it matters; one that throws, or answers something else,
// is not quiet:
//   runs()     { known, n }: whether every live agent run could be seen, and how many go
//   cards()    how many approval cards or prompts wait
//   drill()    whether a fire drill is announced or dark
//   restart()  whether a restart of this server is under way
//   recover()  whether Restart Jarvis is running
// `restartedAt()` is when Restart Jarvis last brought him back, or null. `tell(fields)` makes the
// lead's event; `alert(message)` is the one push, with its line in the Feed.
export function createRelease({
  home, places, outDir, store, enabled = () => false, killed = () => false, checks = {},
  now = Date.now, bootAt = bootTime, isAlive = defaultIsAlive, there = defaultThere,
  spawn = nodeSpawn, runCard = defaultRunCard, pinNow = () => pinnedCommit(places.pin), env = process.env,
  tell = async () => ({ status: 'off' }), alert = async () => {}, restartedAt = () => null, processes = async () => parsePs(await runPs()),
  waitMs = CARD_WAIT_MS, newId = () => randomBytes(8).toString('hex'), log: logLine = console.log
}) {
  const log = line => logLine(oneLine(line));
  const program = { file: places.file, cwd: places.cwd, env: releaseEnv(home, env) };
  let starts = [];
  let claim = null;       // the start of ours that has not been seen to end
  let judged = null;      // { run, over, moved, mini, code, tries, at }: what --card said of a run cut off
  let standing = [];      // the releases that moved and did not end well (standingOf), oldest first
  let counted = null;     // the run whose end `standing` has taken in
  let stuck = null;       // { run, step }: the step the "stuck" push went out for
  let latest = null;      // { commit, at, res }: the newest --card, for the page
  let asking = null;      // the page's own look, while it runs
  const shown = new Map(); // bound -> the card as this server showed it
  let said = '';

  const quietly = (fn, other) => { try { return fn(); } catch { return other; } };
  const save = () => store.write({ v: 1, starts: starts.slice(-KEEP_STARTS), standing, ...(counted === null ? {} : { counted }), ...(judged === null ? {} : { judged }), ...(stuck === null ? {} : { stuck }) });
  const saveQuietly = () => save().catch(err => log(`release: the ledger could not be written (${errorOf(err)})`));

  // ---- the state file ----
  const stateNow = () => readState(places.state);
  const thisBoot = t => t >= bootAt() - 5 * SEC;
  // A pid is written down with the time its run began. The Mac may have given it to another
  // program since, which would hold everything until it ends: `sameProgram` looks at that.
  const others = new Set();
  const alive = (pid, since) => thisBoot(since) && isAlive(pid) && !others.has(`${pid}:${since}`);
  const lives = s => alive(s.pid, s.started) || (s.child !== null && alive(s.child.pid, s.child.started));
  let compared = -Infinity;
  async function sameProgram(pairs) {
    const live = pairs.filter(([pid, since]) => pid !== null && alive(pid, since));
    if (live.length === 0 || now() - compared < MIN) return;
    compared = now();
    let table;
    // What can't be told is the run itself: too long a wait.
    try { table = await processes(); } catch { return; }
    for (const [pid, since] of live) {
      const began = table.get(pid)?.startedAt;
      if (!Number.isFinite(began) || began - since < SAME_PROGRAM_MS) continue;
      others.add(`${pid}:${since}`);
      log(`release: pid ${pid} is another program's by now, begun ${Math.round((began - since) / MIN)} minutes after the run`);
    }
  }
  const verdictOn = s => (judged !== null && judged.run === s.run ? judged : null);
  function phase(r = stateNow()) {
    if (r.kind !== 'state') return r.kind;
    if (r.state.ending !== null) return 'ended';
    if (lives(r.state)) return 'running';
    if (!thisBoot(r.state.started)) return 'cut';
    return verdictOn(r.state)?.over === true ? 'cut' : 'limbo';
  }
  // The hold on everything else. Never waits, never throws, and doesn't ask whether releases
  // are switched on: one that runs holds all the same.
  const running = () => claim !== null || ['running', 'limbo'].includes(phase());
  // The same for a fire drill and this server's own restart, which also wait while the state file
  // says nothing usable: a release started at the machine, or by a newer script, may be running.
  // The kill file is the way out of that.
  const mayRun = () => running() || (phase() === 'unreadable' && !quietly(() => killed() === true, false));

  // ---- --card ----
  let queue = Promise.resolve();
  const look = commit => {
    const next = queue.then(async () => {
      let out;
      // Also with releases switched off, for a run or a release that holds something: only a script
      // nobody else can write is ever run.
      if (!hasScript()) { log('release: --card was not asked: the release folder has no script that only this user can write'); return { kind: 'none' }; }
      try { out = await runCard({ ...program, args: pythonArgs(places.script, ['--card', commit]) }); } catch (err) { log(`release: --card could not be run (${errorOf(err)})`); return { kind: 'none' }; }
      return parseCard(out?.stdout, out?.exit, commit);
    });
    queue = next.catch(() => {});
    return next;
  };
  const within = (p, ms) => { let t; return Promise.race([p, new Promise(ok => { t = setTimeout(() => ok(null), ms); t.unref?.(); })]).finally(() => clearTimeout(t)); };
  function note(commit, res) {
    latest = { commit, at: now(), res };
    if (res.kind === 'card') {
      shown.set(res.card.bound, res.card);
      if (shown.size > 8) shown.delete(shown.keys().next().value);
    }
    const words = res.kind === 'no' ? `no card for ${commit.slice(0, 7)}: ${res.code}${res.detail === '' ? '' : ` (${res.detail})`}` : res.kind === 'none' ? `no card for ${commit.slice(0, 7)}: the script printed nothing this server can read` : `a card for ${commit.slice(0, 7)}`;
    if (words !== said) log(`release: ${words}`);
    said = words;
  }

  const hasScript = () => quietly(() => there(places.script) === true, false);
  const on = () => quietly(() => enabled() === true, false) && quietly(() => killed() !== true, false) && hasScript();

  // The offer that may have a card now, or null. A commit whose release ended "ready" has none;
  // nor has one that needs someone at the machine, until it is offered again after that.
  function offerNow() {
    const offer = readOffer(places.offer);
    if (offer === null) return null;
    const r = stateNow();
    if (r.kind !== 'state' || r.state.commit !== offer.commit) return offer;
    if (r.state.ending === 'ready') return null;
    return endNow(r.state)?.outcome === 'mini' && !(offer.at > r.state.updated + SEC) ? null : offer;
  }
  // Looks again in the background, at most once a minute for the same offer.
  function refresh() {
    if (!on() || running() || asking !== null) return;
    const offer = offerNow();
    if (offer === null || (latest !== null && latest.commit === offer.commit && now() - latest.at < CARD_EVERY_MS)) return;
    asking = look(offer.commit).then(res => { if (!running()) note(offer.commit, res); }).catch(() => {}).finally(() => { asking = null; });
  }

  // ---- the holds ----
  function capHolds(card, at) {
    if (card !== null && card.finishing) return [];
    const real = starts.filter(e => !e.finishing && e !== claim);
    return [
      // One that never began, or stopped at the checks, has tried nothing of the release yet.
      ...(card !== null && real.filter(e => e.commit === card.commit && e.outcome !== 'unstarted' && !EARLY.includes(e.step)).length >= TRIES_PER_COMMIT ? ['tries'] : []),
      ...(real.filter(e => at - e.at < DAY).length >= STARTS_PER_DAY ? ['day'] : [])
    ];
  }
  // What stands in the way of a start now: `{ key, n? }`, in HOLD_WORDS' order. `mine` is this
  // start's own claim, which is not in its own way.
  function holds(card, { mine = null } = {}) {
    const out = new Map();
    const p = phase();
    if ((claim !== null && claim !== mine) || p === 'running' || p === 'limbo') out.set('running');
    if (p === 'unreadable') out.set('state');
    const r = quietly(() => checks.runs(), null);
    if (r?.known !== true || !Number.isSafeInteger(r.n) || r.n < 0) out.set('unseen');
    if (Number.isSafeInteger(r?.n) && r.n > 0) out.set('runs', r.n);
    const cards = quietly(() => checks.cards(), null);
    if (!Number.isSafeInteger(cards)) out.set('watch');
    else if (cards > 0) out.set('card', cards);
    for (const k of ['drill', 'restart', 'recover']) {
      const v = quietly(() => checks[k](), null);
      if (v === true) out.set(k); else if (v !== false) out.set('watch');
    }
    for (const q of card === null ? [] : Array.isArray(card.quiet) ? card.quiet : ['other']) out.set(QUIET_NAMES.includes(q) ? q : 'other');
    for (const k of capHolds(card, now())) out.set(k);
    return Object.keys(HOLD_WORDS).filter(k => out.has(k)).map(k => ({ key: k, ...(out.get(k) === undefined ? {} : { n: out.get(k) }) }));
  }

  // ---- the tap ----
  const refusal = (status, code, error) => ({ ok: false, status, code, error });
  // The card as it is this second, held against the one the page showed. `{ ok, card }`, or why
  // nothing may start. Asked before Face ID and again after it.
  async function fresh(bound) {
    if (!on()) return refusal(503, 'off', RELEASE_WORDS.off);
    if (running()) return refusal(409, 'running', HOLD_WORDS.running);
    const offer = offerNow();
    if (offer === null) return refusal(409, 'none', RELEASE_WORDS.none);
    const was = isBound(bound) ? shown.get(bound) ?? null : null;
    if (was === null || was.commit !== offer.commit) return refusal(409, 'changed', RELEASE_WORDS.changed);
    const res = await within(look(offer.commit), waitMs);
    if (res === null) return refusal(503, 'slow', RELEASE_WORDS.slow);
    if (!running()) note(offer.commit, res);
    if (res.kind !== 'card' || res.card.complete || !sameCard(was, res.card) || readOffer(places.offer)?.commit !== offer.commit) return refusal(409, 'changed', RELEASE_WORDS.changed);
    if (!on()) return refusal(503, 'off', RELEASE_WORDS.off);
    const held = holds(res.card);
    if (held.length > 0) return refusal(409, held[0].key, HOLD_WORDS[held[0].key]);
    return { ok: true, card: res.card };
  }

  const outPath = e => join(outDir, `release-${e.at}-${e.id}.out`);
  async function sweepOuts() {
    const names = (await readdir(outDir).catch(() => [])).filter(n => /^release-\d+-[0-9a-f]{16}\.out$/.test(n)).sort();
    for (const n of names.slice(0, Math.max(0, names.length - KEEP_OUTS))) await unlink(join(outDir, n)).catch(() => {});
  }
  const drop = async e => { starts = starts.filter(x => x !== e); if (claim === e) claim = null; await saveQuietly(); };

  // Starts exactly `card` (what `fresh` just gave). Nothing waits between the look at the holds
  // and the claim, so two taps start one release; the holds are looked at once more right
  // before the script starts, since writing the ledger took a moment.
  async function start({ card, by }) {
    const held = holds(card);
    if (held.length > 0) return refusal(409, held[0].key, HOLD_WORDS[held[0].key]);
    const e = { id: newId(), commit: card.commit, by: oneLine(by, 80), at: now(), finishing: card.finishing, testsSeconds: card.tests_seconds, pid: null, endedAt: null, exit: null, outcome: null, cut: false, code: '', step: null, toldAt: null, startTold: false };
    claim = e;
    starts = [...starts, e].slice(-KEEP_STARTS);
    let fh = null;
    try {
      await save();
      await mkdir(outDir, { recursive: true, mode: 0o700 });
      fh = await open(outPath(e), 'wx', 0o600);
    } catch (err) {
      await fh?.close().catch(() => {});
      log(`release: a start could not be set up (${errorOf(err)})`);
      await drop(e);
      return refusal(507, 'unsaved', RELEASE_WORDS.unsaved);
    }
    const late = holds(card, { mine: e });
    if (late.length > 0 || !on()) {
      await fh.close().catch(() => {});
      await drop(e);
      return late.length > 0 ? refusal(409, late[0].key, HOLD_WORDS[late[0].key]) : refusal(503, 'off', RELEASE_WORDS.off);
    }
    let child;
    try {
      child = spawn(program.file, pythonArgs(places.script, ['--start', card.commit, card.tree, card.chat, card.was]), { cwd: program.cwd, env: program.env, stdio: ['ignore', fh.fd, fh.fd], detached: true });
    } catch (err) {
      await fh.close().catch(() => {});
      log(`release: the script could not be started (${errorOf(err)})`);
      await drop(e);
      return refusal(503, 'spawn', RELEASE_WORDS.spawn);
    }
    const gone = exit => { if (e.gone) return; Object.defineProperty(e, 'gone', { value: true }); e.exit = exit; settle(e).catch(err => log(`release: a run's end could not be read (${errorOf(err)})`)); };
    child.on('error', () => gone(null));
    child.on('exit', code => gone(Number.isInteger(code) ? code : null));
    child.unref?.();
    e.pid = Number.isInteger(child.pid) ? child.pid : null;
    Object.defineProperty(e, 'child', { value: true });
    await fh.close().catch(() => {});
    await saveQuietly();
    log(`release: ${e.by} started the release of ${e.commit.slice(0, 7)} with Face ID${e.finishing ? ' (to finish it)' : ''}; run ${e.id}${e.pid === null ? '' : `, pid ${e.pid}`}`);
    startNext = 0;
    await tellStart(e);
    sweepOuts().catch(() => {});
    return { ok: true, id: e.id };
  }

  // Offered again at each minute while it runs: nothing else keeps him from starting an agent
  // or landing something beside it.
  let startNext = 0;
  async function tellStart(e) {
    if (e.startTold || now() < startNext) return;
    startNext = now() + MIN;
    if (await tellLead({ kind: 'started', id: e.id, commit: e.commit, at: e.at, finishing: e.finishing })) { e.startTold = true; await saveQuietly(); }
  }

  async function tellLead(fields) {
    try { const t = await tell(fields); if (t?.status !== 'made') log(`release: the lead was not told (${fields.kind}: ${t?.status ?? 'none'})`); return t?.status === 'made' || t?.status === 'refused'; } catch (err) { log(`release: the lead was not told (${fields.kind}: ${errorOf(err)})`); return false; }
  }

  // ---- a run's end ----
  // What the script says of a run with no ending and nothing of it alive. `over` false:
  // release-pin may still be at work, so every hold stays. The script names it in `quiet`, or
  // says there that it can't tell (`other` here), and is asked again in a minute, for as long as
  // it says so: the "stuck" push tells of a long one. An answer with no such list can't rule it
  // out: then a run that says release-pin was begun (`moved` null) and names no program waits
  // until release-pin must have given up its own tests, after an hour. No readable answer means
  // the pinned script itself may be half written: the machine, once JUDGE_TRIES looks a minute
  // apart have had none. A busy Mac alone is no reason to send anybody there.
  async function judge(s) {
    const known = verdictOn(s);
    if (known !== null && (known.over || now() - known.at < JUDGE_EVERY_MS)) return known;
    const res = await look(s.commit);
    const quiet = res.kind === 'card' ? res.card.quiet : res.kind === 'no' ? res.quiet : null;
    const tries = res.kind === 'none' ? (known?.tries ?? 0) + 1 : 0;
    const busy = tries > 0 && tries < JUDGE_TRIES ? true : quiet !== null ? quiet.includes('release-pin') || quiet.includes('other') : s.moved === null && s.child === null && now() - s.updated < ORPHAN_MS;
    judged = {
      run: s.run, over: !(busy && (thisBoot(s.started) || tries > 0)), at: now(), tries,
      code: res.kind === 'no' && atMini(res.code, res.moved) ? res.code : '',
      moved: res.kind === 'card' ? res.card.finishing : res.kind === 'no' ? res.moved : null,
      mini: res.kind === 'card' ? false : res.kind === 'no' ? res.mini || atMini(res.code, res.moved) : true
    };
    await saveQuietly();
    return judged;
  }

  // ---- what is still there ----
  // Takes in the end of the newest run, once: one that ended with "moved", or could not tell, is
  // remembered; one that ended well in place, by the release folder's own word too, stands over
  // all the others. One that ended before its move changes nothing. It goes by the end alone:
  // `moved` is null through the tests of every run, those too that then refuse.
  function countEnd() {
    const r = stateNow();
    if (claim !== null || r.kind !== 'state' || r.state.run === counted) return;
    const s = r.state, end = endOf(s);
    if (end === null) return;
    const well = end.outcome === 'ready' || end.outcome === 'untested', pin = well ? quietly(pinNow, null) : null;
    if (well && pin === null) return; // the folder can't be read now: taken in once it can
    counted = s.run;
    if (well && pin === s.commit) standing = standing.filter(e => e.commit !== s.commit).map(e => ({ ...e, under: s.commit }));
    else if (BAD.includes(end.outcome)) standing = [...standing.filter(e => e.commit !== s.commit), { run: s.run, commit: s.commit, outcome: end.outcome, at: s.updated, askedAt: end.cut ? judged.at : 0, soon: false, seen: null, under: null }].slice(-STANDING_MAX);
    saveQuietly();
  }
  // Those that count now.
  const active = () => { const pin = standing.some(e => e.under !== null) ? quietly(pinNow, null) : null; return standing.filter(e => e.under === null || e.under !== pin); };
  // How one stands now: the script's newest word on it, else how its run ended.
  const standsAs = e => (e.seen === null ? e.outcome : e.seen.mini || e.seen.moved === null || atMini(e.seen.code, e.seen.moved) ? 'mini' : e.outcome === 'failed' ? 'failed' : 'after');
  // Asks `--card` about each that is due. Only "it has not moved, and nobody is needed at the
  // machine", with release-pin not at work, ends one, and what was there before it counts again; no
  // usable answer changes nothing. That, and release-pin at work, is asked again after a minute.
  let standAsking = null;
  function askStanding(every) {
    if (standAsking !== null || standing.length === 0 || running() || !hasScript() || quietly(() => killed() === true, false)) return standAsking ?? Promise.resolve();
    const due = active().filter(e => now() - e.askedAt >= (e.soon ? Math.min(every, MIN) : every));
    if (due.length === 0) return Promise.resolve();
    standAsking = (async () => {
      for (const e of due) {
        const res = await look(e.commit);
        if (running() || !standing.includes(e)) return;
        e.askedAt = now();
        const quiet = res.kind === 'card' ? res.card.quiet : res.kind === 'no' ? res.quiet : null;
        e.soon = quiet === null || quiet.includes('release-pin') || quiet.includes('other');
        if (quiet === null) continue;
        const moved = res.kind === 'card' ? res.card.finishing : res.moved, mini = res.kind === 'no' && res.mini;
        if (moved === false && !mini) {
          if (e.soon) continue;
          standing = standing.filter(x => x !== e);
          log(`release: ${e.commit.slice(0, 7)} is not in the release folder any more, and nothing of it is left: it holds Restart Jarvis no longer`);
        } else e.seen = { moved, mini, code: res.kind === 'no' ? res.code : '' };
      }
      await saveQuietly();
    })().catch(err => log(`release: what is left of a release could not be asked (${errorOf(err)})`)).finally(() => { standAsking = null; });
    return standAsking;
  }
  // The end of the newest run as it stands now, or null when nothing of it is left.
  function endNow(s) {
    countEnd();
    const end = endOf(s);
    if (end === null || !BAD.includes(end.outcome) || counted !== s.run) return end;
    const e = standing.find(x => x.run === s.run);
    return e === undefined ? null : { ...end, outcome: standsAs(e), ...(e.seen !== null && atMini(e.seen.code, e.seen.moved) ? { code: e.seen.code } : {}) };
  }

  // { outcome, cut } of a state whose run is over, or null while that can't be said yet.
  function endOf(s) {
    if (s.ending !== null) return { outcome: outcomeOf(s), cut: false };
    const j = verdictOn(s);
    return j?.over === true && !lives(s) ? { outcome: outcomeOf({ ending: null, moved: j.moved, mini: j.mini }), cut: true, ...(j.code ? { code: j.code } : {}) } : null;
  }
  const inPlace = o => o === 'ready' || o === 'untested' || o === 'failed';
  const mineOf = (e, s) => e.pid !== null && s.pid === e.pid && s.commit === e.commit && s.started >= e.at - 5 * SEC;

  async function settle(e) {
    if (claim !== e || e.settling) return;
    Object.defineProperty(e, 'settling', { value: true, writable: true, configurable: true });
    try {
      const r = stateNow();
      let end, s = null;
      if (r.kind === 'unreadable') end = { outcome: 'unsure', cut: true };
      else if (r.kind === 'none' || !mineOf(e, r.state)) end = { outcome: 'unstarted', cut: false };
      else {
        s = r.state;
        // The program it waited for still runs: that is this run, though its script is gone.
        if (s.ending === null && lives(s)) return;
        end = endOf(s);
        if (end === null) { await judge(s); end = endOf(s); }
        if (end === null) return; // release-pin is still at work: asked again at a later look
        // "In place" takes the script's exit code and the release folder's own word as well.
        if (inPlace(end.outcome) && ((e.exit !== null && e.exit !== EXITS[s.ending]) || quietly(pinNow, null) !== s.commit)) end = { outcome: 'unsure', cut: false };
      }
      Object.assign(e, { endedAt: now(), outcome: end.outcome, cut: end.cut, code: end.code ?? s?.code ?? '', step: s?.step ?? null });
      claim = null;
      latest = null;
      await saveQuietly();
      log(`release: run ${e.id} is over: ${e.outcome}${e.cut ? ', cut off' : ''}${e.code === '' ? '' : `, code ${e.code}`}${e.step === null ? '' : `, step ${e.step}`}, exit ${e.exit ?? 'not known'}`);
      try { await alert(endedPush(e)); } catch (err) { log(`release: the push at its end failed (${errorOf(err)})`); }
      await tellDone(e);
    } finally { e.settling = false; }
  }
  async function tellDone(e) {
    if (e.toldAt !== null || now() - e.endedAt > TELL_FOR_MS) return;
    if (await tellLead({ kind: 'done', id: e.id, commit: e.commit, at: e.endedAt, outcome: e.outcome, cut: e.cut, step: e.step, code: e.code })) { e.toldAt = now(); await saveQuietly(); }
  }

  // The one push when the script stands at a step too long, by its own `step_at`. The script is
  // left alone.
  const isStuck = s => stuck !== null && stuck.run === s.run && stuck.step === s.step;
  async function watchStep(s) {
    if (isStuck(s) || now() - s.stepAt < stuckAfter(s.step)) return;
    stuck = { run: s.run, step: s.step };
    await saveQuietly();
    log(`release: it has been at step ${s.step} for ${Math.round((now() - s.stepAt) / MIN)} minutes`);
    try { await alert(STUCK_PUSH); } catch (err) { log(`release: the push that it is stuck failed (${errorOf(err)})`); }
    await tellLead({ kind: 'stuck', id: claim?.id ?? s.run, commit: s.commit, at: now(), step: s.step });
  }

  let passing = false, tellNext = 0;
  async function pass() {
    if (passing) return;
    passing = true;
    try {
      const was = stateNow(), s = was.kind === 'state' && was.state.ending === null ? was.state : null;
      await sameProgram([...(s === null ? [] : [[s.pid, s.started], ...(s.child === null ? [] : [[s.child.pid, s.child.started]])]), ...(claim === null || claim.child === true ? [] : [[claim.pid, claim.at]])]);
      const r = stateNow();
      const p = phase(r);
      if (p === 'running') await watchStep(r.state);
      if (claim !== null && claim.pid !== null) await tellStart(claim);
      if (claim !== null) {
        // One this process started says its own end; one from before a restart is watched here.
        if (claim.gone === true || (claim.child !== true && claim.pid !== null && !alive(claim.pid, claim.at))) await settle(claim);
      } else if (r.kind === 'state' && ['limbo', 'cut'].includes(p) && endOf(r.state) === null && now() - r.state.updated < 14 * DAY) await judge(r.state);
      if (phase(r) === 'limbo') await watchStep(r.state);
      countEnd();
      askStanding(STANDING_EVERY_MS); // not waited for: it may take the script minutes
      const last = starts.at(-1);
      if (last && last.endedAt !== null && last.toldAt === null && now() >= tellNext) { tellNext = now() + MIN; await tellDone(last); }
    } finally { passing = false; }
  }

  async function load() {
    const kept = await store.read();
    starts = (Array.isArray(kept.starts) ? kept.starts : []).map(entryOf).filter(Boolean).slice(-KEEP_STARTS);
    const j = kept.judged;
    if (isObject(j) && typeof j.run === 'string' && ENTRY_ID.test(j.run) && Number.isFinite(j.at)) judged = { run: j.run, over: j.over === true, at: j.at, tries: Number.isSafeInteger(j.tries) ? j.tries : 0, code: typeof j.code === 'string' ? j.code.slice(0, 32) : '', moved: typeof j.moved === 'boolean' ? j.moved : null, mini: j.mini !== false };
    standing = (Array.isArray(kept.standing) ? kept.standing : []).map(standingOf).filter(Boolean).slice(-STANDING_MAX);
    if (typeof kept.counted === 'string' && ENTRY_ID.test(kept.counted)) counted = kept.counted;
    if (isObject(kept.stuck) && typeof kept.stuck.run === 'string' && typeof kept.stuck.step === 'string') stuck = { run: kept.stuck.run, step: kept.stuck.step };
    const open_ = starts.at(-1);
    if (open_ && open_.endedAt === null) {
      claim = open_;
      // The server stopped between the start and writing its pid down: the state file has it.
      const r = stateNow();
      if (claim.pid === null && r.kind === 'state' && r.state.commit === claim.commit && r.state.started >= claim.at - 5 * SEC) claim.pid = r.state.pid;
      log(`release: run ${claim.id} was going when this server stopped; ${claim.pid === null ? 'nothing says that it began' : 'looking at it again'}`);
      // Not waited for: a look at it may take the script minutes, and the server must come up.
      (claim.pid === null ? settle(claim) : pass()).catch(err => log(`release: a run from before the restart could not be read (${errorOf(err)})`));
    }
    return starts.length;
  }

  // Why Restart Jarvis has to wait, in words, or null: a release that runs, or one that moved
  // and is not right (`standing`), whatever ran after it. The switch being off changes neither.
  // The second is over when a release is in place that ended well, when `--card` finds nothing of
  // it left (asked again here, at most each minute), or with the kill file, for someone at the
  // machine. The words send nobody to a button that isn't there.
  function restartHold() {
    if (running()) return RESTART_WORDS.running;
    countEnd();
    const held = active();
    if (held.length === 0 || quietly(() => killed() === true, false)) return null;
    askStanding(STANDING_ASKED_MS);
    // The one to speak of: one that needs the machine before one that can be finished from here.
    const e = [...held].reverse().find(x => standsAs(x) === 'mini') ?? held.at(-1);
    const as = standsAs(e);
    return as === 'mini' || (on() && offerNow()?.commit === e.commit) ? RESTART_WORDS[as] : RESTART_WORDS[`${as}-ask`];
  }

  // ---- the page's picture ----
  function runView(at) {
    const r = stateNow();
    const p = phase(r);
    const s = r.kind === 'state' && (claim === null ? ['running', 'limbo'].includes(p) : mineOf(claim, r.state)) ? r.state : null;
    if (claim === null && s === null) return null;
    const mine = s === null ? claim : [...starts].reverse().find(e => mineOf(e, s)) ?? null;
    const since = s === null ? claim.at : s.stepAt;
    return { commit: (s ?? claim).commit.slice(0, 7), step: s?.step ?? 'lock', minutes: Math.max(0, Math.floor((at - since) / MIN)), of: mine?.testsSeconds ? Math.max(1, Math.round(mine.testsSeconds / 60)) : null, by: mine?.by ?? null, finishing: s?.finishing ?? claim.finishing, early: s !== null && (p === 'limbo' || !isAlive(s.pid)), stuck: s !== null && isStuck(s) };
  }
  function endedView(at) {
    const last = starts.at(-1) ?? null;
    const r = stateNow();
    const s = r.kind === 'state' ? r.state : null;
    // A start that never wrote its state is the newest thing there is to say.
    const alone = last !== null && last.endedAt !== null && (last.outcome === 'unstarted' || last.outcome === 'unsure') && (s === null || last.at >= s.started || mineOf(last, s)) ? last : null;
    let v = null;
    if (alone) v = { commit: last.commit, outcome: last.outcome, cut: last.cut, code: last.code, step: last.step, at: last.endedAt, restartNeeded: s?.restartNeeded ?? null };
    else if (s !== null && ['ended', 'cut'].includes(phase(r))) {
      if (endOf(s) === null) return { checking: true };
      const end = endNow(s);
      if (end === null) return null; // nothing of it is left
      v = { commit: s.commit, ...end, code: end.code ?? s.code, step: s.step, at: s.updated, restartNeeded: s.restartNeeded };
      const pin = quietly(pinNow, null);
      if (inPlace(v.outcome) && pin !== s.commit) { if (pin !== null) return null; v = { ...v, outcome: 'unsure' }; }
    }
    // One that still holds Restart Jarvis is shown for as long as it does.
    if (v === null || (at - v.at >= SHOWN_MS[v.outcome] && !(BAD.includes(v.outcome) && s !== null && standing.some(e => e.run === s.run)))) return null;
    if (v.outcome === 'ready' && quietly(restartedAt, null) > v.at) return null;
    return { ...v, commit: v.commit.slice(0, 7) };
  }

  // Everything the page draws. It asks for a new look when one is due and answers at once with
  // what is known. `cut` says that `checking` is only about a release that was cut off, which can take
  // over an hour to tell: the page asks as often, and says nothing of it. Switched off, it is one word, except while a release runs.
  function view(at = now()) {
    const live = on();
    const run = quietly(() => runView(at), null);
    if (run !== null) return { on: live, run, ended: null, card: null, holds: [], checking: false };
    if (!live) return { on: false, run: null, ended: null, card: null, holds: [], checking: false };
    refresh();
    const e = endedView(at);
    const ended = e?.checking ? null : e;
    // A release from before that still holds Restart Jarvis, whatever came of the newest.
    const held = standing.length === 0 || quietly(() => killed() === true, false) ? null : active().reverse().find(x => x.commit.slice(0, 7) !== ended?.commit) ?? null;
    const still = held === null ? null : { commit: held.commit.slice(0, 7), outcome: standsAs(held) };
    const offer = offerNow();
    const known = offer !== null && latest !== null && latest.commit === offer.commit ? latest : null;
    const first = offer !== null && known === null; // an offer that waits for its first card
    const c = known?.res.kind === 'card' && !known.res.card.complete ? known.res.card : null;
    const same = c !== null && ended !== null && ended.commit === c.commit.slice(0, 7);
    const card = c === null ? null : {
      bound: c.bound, commit: c.commit.slice(0, 7), changes: c.changes, titles: shownTitles(c), counts: c.counts, finishing: c.finishing,
      chatChanges: c.chat_changes, instructionsChange: c.instructions_change, restartNeeded: c.restart_needed,
      testsSeconds: c.tests_seconds, lastPinHours: c.last_pin_hours, at: known.at,
      button: c.finishing ? (same && (ended.outcome === 'untested' || ended.outcome === 'failed') ? 'retest' : 'finish') : same ? 'again' : 'start'
    };
    return { on: true, run: null, ended, still, card, holds: card === null ? [] : holds(c), checking: e?.checking === true || first, ...(e?.checking === true && !first ? { cut: true } : {}) };
  }

  // `lookNow`: the look a page's reading would ask for, at once (the switch just went on). It asks
  // the script for the card and nothing else, by the same rules: switched on, an offer, none running.
  return { load, pass, view, lookNow: refresh, fresh, start, running, mayRun, restartHold, holds, on, there: hasScript, looked: () => asking ?? queue };
}
