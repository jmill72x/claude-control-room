// Self-healing loop 3 (design §7, "Loop 3"): a restart of this server due after a merge.
// T2: the loop proposes, and only the owner's tap acts.
//
//   1. Detect. At start the server reads its checkout's HEAD (git-read, read-only): the
//      commit this process runs. Every minute it reads the checkout again (git status:
//      HEAD, the branch, tracked changes, what is pushed), and when the server's files
//      differ between the two commits (server/, plus the two page files read aloud runs in
//      the server: SERVER_PATHS in lib/heal-programs.mjs), a restart is due. A merge that
//      touches only the rest of web/ or docs/ opens nothing (the page is read from disk on
//      every request).
//   2. Propose. One card in Needs you, "An update is ready", with what the commits say they
//      are and when they were put in. It opens only for a checkout that is fit to run
//      (Ultron's M1, 11-15): on `main`, no tracked change or conflict, HEAD a descendant of
//      the running commit, and every commit on origin/main. A card already open when that
//      stops being so stays, with its button off and the reason. So it does while an
//      approval card is open: a command's Allow does not come back after a restart
//      (lib/approvals.mjs, EXACT_LOST). A tappable card is pushed once, counted, never from
//      22:00 to 07:00, and at most 1 an hour and 3 a day across cards (L6). It stays until
//      it is answered or the change is gone; a restart only gets more due, so it never
//      expires. Not now parks it until HEAD moves.
//   3. Act, on a tap only (lib/heal-routes.mjs checks the device). The tap names the commit
//      the page showed, and one that is not the card's now is refused (staleTap): the card
//      keeps its id when HEAD moves, so an old drawing's tap finds it. The card is taken at
//      once (before anything waits); the checkout is read again (fit, and still the card's
//      HEAD, else 409 "it moved", L5); launchd's own record of the job must
//      name this process's pid (`launchctl print`, a T0 read, L9); then a `verifying`
//      ledger line goes in with the expected commit, a one-time ref and the collectors
//      already failing (L3); the tap is answered; and a few seconds later (so the answer
//      and its alert go out first) whatever the page is still sending is let finish, up to
//      2 minutes; the checkout is read once more (L1: moved, unfit, an approval card open or
//      a send that doesn't end means no restart, and the card comes back); the lead is told;
//      and the catalog's fixed program runs: `launchctl kickstart -k gui/<uid>/<label>`, the
//      label config's `self` target, which must be the job launchd started this process as
//      (XPC_SERVICE_NAME, and launchd as the parent). launchd kills this process and starts
//      it again.
//   4. Verify, in the new process. At its start it reads its own HEAD, finds the open
//      `verifying` line, and closes the loop as healed (old and new short hashes on the
//      Loops panel) once HEAD is the expected commit, the checkout is fit, and its first
//      collector pass ended with no failure that wasn't already there at the tap, all
//      within 10 minutes of the tap. Anything else is T3: one high-priority push. If
//      the old process is still here a minute after launchctl said yes (or launchctl
//      timed out), or launchctl failed, the old process pages. How it ended is one event to
//      the lead (lib/events.mjs, `restart`; the words are lib/restart-text.mjs's: hashes and
//      times, nothing a commit says). If no process comes back at all, nothing here can say
//      so: the line he got just before names the time by which it should have, and the
//      watch on the lead's side and the NAS box's page check notice.
//
// Guardrails (design §4): no model and no outside text in the action path (the label is
// config's and must be this process's own, the program is the catalog's; a commit's words
// are only shown); a commit a tap was spent on is never offered again, by this process or a
// later one (the ledger's lines), unless that tap was called off; after a restart that
// needs a look none is offered until a process that started after that tap has ended its
// first pass and the collectors that failed work again; at most 16 restarts in 24 hours,
// inside the day's 20 T2 actions across the loops (a tap that was called off is none); a restart is never offered while a
// restart is being checked, and only a tap ever starts one, so a HEAD that keeps moving
// costs cards, never restarts; the kill switch and config's `heal.enabled` hold every read
// and every tap; "can't tell" never acts.
import { randomBytes } from 'node:crypto';
import { oneLine } from './chat-events.mjs';
import { NTFY } from './ntfy-note.mjs';
import { inQuietHours } from './heal-missed.mjs';
import { parseLaunchdPid } from './health.mjs';
import {
  CATALOG, loadCatalog, toolsFor, CLASS_WORDS, WHY_WORDS, PER_DAY, RESTARTS_PER_DAY, SETTLE_MAX_MS, shortCommit, t2ActsToday
} from './heal.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;

export const CLASS = 'restart-due';
export const RESTART = 'restart-control-room';
export const ACTIONS = Object.freeze([RESTART]);
export const NAME = 'JarvisOS';
export const CHECK_EVERY_MS = MIN;
// The tap's answer, its log line and its alert go out before launchd kills this process.
export const KICK_DELAY_MS = 3e3;
// Then what the page is still sending is let finish: looked at this often, and past this long
// the restart is called off, never the send.
export const SEND_LOOK_MS = 250;
export const SEND_WAIT_MS = 2 * MIN;
// The lead's line before the restart gets this long to be stored; the restart doesn't hang on it.
export const TELL_WAIT_MS = 2e3;
// And once stored, this long to reach his channel (server.mjs): a line that hasn't is never sent
// by the next server, which has news of its own.
export const TELL_GRACE_MS = 1e3;
// How a restart ended is offered to the lead for this long, each pass, until it is told.
export const TELL_FOR_MS = HOUR;
// A line that says it is back waits this long for the page's build to be known.
export const PAGE_WAIT_MS = 2 * MIN;
// launchctl said yes (or timed out) and this process is still here: the restart didn't happen.
export const NO_RESTART_MS = MIN;
// The new process must have checked the restart within this long of the tap.
export const VERIFY_MS = SETTLE_MAX_MS;
// Card pushes across cards (L6): at most this many an hour and a day.
export const PUSHES_PER_HOUR = 1;
export const PUSHES_PER_DAY = 3;
const COLLECTOR_NAME = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
const names = list => list.filter(n => typeof n === 'string' && COLLECTOR_NAME.test(n)).slice(0, 10);

export const restartPush = n => `An update is ready for JarvisOS (${n} change${n === 1 ? '' : 's'} to its server). Restart it from Needs you when it suits you; nothing waits on it.`;
export const RESTART_PAGE = "A JarvisOS server restart needs a look: it didn't come back as expected. The Loops panel in JarvisOS says why.";
// A tap answered "restarting" whose restart the checkout stopped in the seconds before it
// ran (L1: moved, unfit or unreadable). Its card comes back on the next pass, but that
// card's push is most often held by the card cap (1 an hour), so this one push says it,
// outside the cap (board ee8b767a, Ultron's 11-15 N1). `why` is a WHY_WORDS key.
export const notRestartedPush = why => `The JarvisOS server was not restarted after your tap: ${whyWords(why) ?? 'the checkout changed'}. Needs you shows the card again while a restart is due.`;
// A WHY_WORDS key's words, or null. Own keys only (Ultron's 12-07 L4): a key from a reader
// such as `__proto__` or `toString` must never read an inherited member as words.
const whyWords = why => (typeof why === 'string' && Object.hasOwn(WHY_WORDS, why) ? WHY_WORDS[why] : null);

// `status()` is the heal runner's (lib/heal-runner.mjs): one switch for every loop.
// `killed()` is the runner's own kill switch (its `killed`: the heal-off file), read
// here only to tell the owner's switch from anything else that turned heals off: the
// runner's status names the catalog or the ledger before it reads the file, so a status
// of `off` can hide a kill file the owner put there (Ultron's 12-07 re-read of L3). It
// answers readKillFile's `{ there, why }` (lib/kill-file.mjs, the switch's `.read`), so a
// file that can't be read is told from one that is there (Ultron's 12-08 L2): only `why`
// 'file' is the owner's; an error, or a read that throws, is a heals problem, and the
// tap's "restarting" is put right by a push. Not given: the status alone decides.
// `git` is lib/heal-programs.mjs's checkout reader ({ head(), checkout(from),
// changed(from, to), updates(from, to) }), or null when git-read isn't set up. `launchctlPrint(label)` is
// the read-only `launchctl print`. `runProgram(entry, { uid, label })` runs the entry's
// catalog program (runSelfRestart). `self` is what this process knows of itself:
// `label` (launchd's XPC_SERVICE_NAME), `launchd` (its parent is launchd) and `pid`.
// `firstPass()` resolves with the registry's first pass ({ failed: [names] });
// `failingNow()` names the collectors failing at this moment. `defer(fn, ms)` is
// setTimeout; `notify(message, { priority, ntfyTitle })` pushes (ntfy gets only the title,
// lib/ntfy-note.mjs; #pepper the message). `openCard()` is whether an approval card he can
// allow is open, `sending()` how many requests that write are on their way in
// (lib/open-writes.mjs); one that throws counts as yes, since the restart is what can wait.
// `pageBuild()` is what lib/whats-live.mjs found of the page, `{ state, behind }`. `tell(line)`
// hands the lead's event over (lib/restart-text.mjs, checkRestart) and answers { status }.
export function createRestartLoop({
  settings,
  ledger,
  status,
  killed = null,
  git = null,
  launchctlPrint = async () => { throw new Error('no launchctl print'); },
  runProgram,
  self = { label: null, launchd: false, pid: process.pid },
  firstPass = () => new Promise(() => {}),
  failingNow = () => [],
  uid = process.getuid(),
  catalogEntries = CATALOG,
  startedAt = Date.now(),
  now = () => Date.now(),
  log = console.error,
  notify = async () => ({ sent: false }),
  defer = (fn, ms) => setTimeout(fn, ms),
  // Told the commit this process runs once start() has read it, null when it can't
  // (lib/starts.mjs). Its failure is its own: a restart is checked all the same.
  onCommit = async () => {},
  openCard = () => false,
  sending = () => 0,
  pageBuild = () => null,
  tell = async () => ({ status: 'off' })
}) {
  let catalogProblem = null;
  let entry = null, tools = null;
  try {
    const catalog = loadCatalog(catalogEntries);
    entry = catalog.get(RESTART) ?? null;
    if (!entry) throw new Error('the catalog has no restart-control-room entry');
    tools = toolsFor(entry, {
      'git:read': (what, from, to) => (what === 'head' ? git.head() : what === 'checkout' ? git.checkout(from) : what === 'updates' ? git.updates(from, to) : git.changed(from, to)),
      'launchctl:print': label => launchctlPrint(label),
      // The only launchctl write in this file: the catalog's own arguments, filled in with
      // this user's uid and config's self target's label (lib/heal.mjs, programArgs).
      'launchctl:kickstart-kill': label => runProgram(entry, { uid, label })
    });
  } catch (err) {
    catalogProblem = err?.message ?? String(err);
  }

  let startCommit = null;   // the commit this process runs, read at start
  let started = false;      // start() has read it (or failed to)
  let checked = false;      // start() has dealt with any restart to check
  let passed = false;       // this process has ended its first collector pass
  let firstFailed = null;   // the names that failed in it, null while that isn't known
  let due = null;           // what waits for a restart: { merges, at }, `at` when the newest of it was first seen here
  let card = null;          // the one card: { id, head, moved, merges, files, updates, putInAt, blockedWhy, state, detectedAt, announcedAt }
  let restarting = null;    // this process, after a tap: { ref, expected, at }
  let verifying = null;     // the new process, checking a restart: { ref, expected, from, at, deadline }
  let checking = false;     // a pass is reading git
  let known = null;         // the last HEAD but this process's: { head, changed, updates }
  let declinedHead = null;  // Not now parks the card until HEAD moves
  const spentHeads = new Set(); // one attempt per instance: the HEADs a tap was spent on
  const said = new Set();   // log lines said once

  const target = () => [...(settings?.targets?.values?.() ?? [])].find(t => t.kind === 'self' && t.actions.has(RESTART)) ?? null;
  const selfOk = t => Boolean(t) && self?.launchd === true && typeof self?.label === 'string' && self.label === t.label;
  const ready = () => !catalogProblem && settings?.enabled === true && git !== null && started && checked;
  const on = () => ready() && status().status === 'on' && !settings.off.has(RESTART) && selfOk(target()) && startCommit !== null;
  // Whether the owner's own switch is what keeps on() off: heals or this action off in
  // config, or the kill file, read directly (the heal runner's `killed`), since the
  // runner's status says `off` for a catalog or ledger problem before it reads the file.
  // Only a file that is there is the owner's (Ultron's 12-08 L2 on §84): a kill file that
  // can't be read (EACCES, ENOTDIR, ...) reads as on to the runner, so heals stop, but no
  // one put it there, and calling it his switch called a tapped restart off unsaid. So an
  // answer of readKillFile's shape (`{ there, why }`, the switch's `.read`) is his only
  // with `why` 'file'; a plain true or false is taken as it is; a read that throws is no
  // file of his either.
  const killedNow = () => {
    if (typeof killed !== 'function') return status().status === 'killed';
    let r;
    try { r = killed(); } catch { return false; }
    // readKillFile gives `why` 'file' only with `there` true.
    return r !== null && typeof r === 'object' ? r.why === 'file' : r === true;
  };
  const ownSwitchOff = () => settings?.enabled !== true || settings.off.has(RESTART) || killedNow();
  const once = line => { if (!said.has(line)) { said.add(line); log(line); } };

  // The lines a restart ended with, oldest first, and the tap's own line behind one.
  const ends = () => ledger.lines().filter(l => l.class === CLASS && typeof l.ref === 'string' && (l.outcome === 'healed' || l.outcome === 'escalated'));
  const tapOf = l => ledger.lines().find(x => x.class === CLASS && x.outcome === 'verifying' && x.ref === l.ref) ?? l;
  // One restart a commit, whatever came of it, in this process or an earlier one.
  const spent = head => spentHeads.has(head) || ends().some(l => l.expected === head);
  // The last restart needs a look (a WHY_WORDS key), or null. What clears it is a process that
  // started after that tap and came through its first pass, with the collectors that failed
  // then working now: a server that can't start, or that keeps failing, never offers another.
  function troubleNow() {
    const last = ends().at(-1);
    if (!last || last.outcome !== 'escalated') return null;
    const tap = tapOf(last);
    let failing;
    try { failing = failingNow(); } catch { failing = null; }
    // One that failed before the tap too is not the restart's.
    const down = (Array.isArray(last.failed) ? last.failed : []).filter(n => !tap.failing?.includes?.(n));
    // Which one it was may not be known: then all of them must have come through that first pass.
    const clean = Array.isArray(firstFailed) && firstFailed.every(n => tap.failing?.includes?.(n));
    const works = Array.isArray(failing) && !down.some(n => (n === 'unknown' ? !clean : failing.includes(n)));
    return startedAt > tap.at && passed && works ? null : last.why;
  }
  const cardOpen = () => { try { return openCard() !== false; } catch { return true; } };
  const stillSending = () => { try { return sending() !== 0; } catch { return true; } };
  // What keeps the card's button off now, past the checkout: a WHY_WORDS key or null.
  const heldBy = () => (troubleNow() !== null ? 'trouble' : cardOpen() ? 'card-open' : null);

  // How the last restarts ended, to the lead: offered at once and at each pass until his
  // events have it (they keep each `ref`, so a later process never tells it twice).
  const told = new Set();
  async function tellEnds() {
    const at = now();
    for (const l of ends()) {
      if (told.has(l.ref) || at - l.at >= TELL_FOR_MS) continue;
      let page = null;
      try { page = pageBuild(); } catch { page = null; }
      const back = l.outcome === 'healed';
      if (back && (page?.state ?? 'unknown') === 'unknown' && at - l.at < PAGE_WAIT_MS) continue;
      let r = null;
      try { r = await tell({ kind: back ? 'back' : 'trouble', ref: l.ref, tappedAt: tapOf(l).at, at: l.at, from: l.from, to: l.expected, got: l.got ?? null, ...(back ? { page } : { why: l.why }) }); } catch { r = null; }
      if (['made', 'known', 'refused'].includes(r?.status)) told.add(l.ref);
    }
  }
  const tellSoon = () => { tellEnds().catch(() => {}); };
  const pageWaits = () => { try { return pageBuild()?.state === 'behind'; } catch { return false; } };

  // A line about the card (its marks and the closes that page no one), so always T2.
  const lineOf = (outcome, why, at, extra = {}) => ({
    at, class: CLASS, action: RESTART, tier: 'T2', target: target().id, since: startedAt, detectedAt: card.detectedAt, outcome, why, ...extra
  });
  async function append(line) {
    try { await ledger.append(line); return true; } catch (err) {
      log(`heal: the ledger line could not be written (${err?.code ?? err?.name ?? 'error'})`);
      return false;
    }
  }
  async function page(why) {
    try { await notify(RESTART_PAGE, { priority: 'high', ntfyTitle: NTFY.restartPage }); } catch (err) { log(`heal: the page could not be sent (${err?.code ?? err?.name ?? why})`); }
  }

  async function closeCard(outcome, why, at, extra = {}) {
    const line = lineOf(outcome, why, at, { from: startCommit, expected: card.head, ...extra });
    card = null;
    log(`heal: ${RESTART} ${outcome} (${why})`);
    await append(line);
  }

  // A restart's last line: written before the page, so a process that dies after it
  // never pages twice. `r` holds the ref that pairs it with its `verifying` line.
  // `paged: false` leaves the page to the caller (resume sends one for all, L7).
  async function closeRestart(r, outcome, why, at, extra = {}, { paged = true } = {}) {
    if (restarting === r) restarting = null;
    if (verifying === r) verifying = null;
    if (card?.state === 'restarting') card = null;
    log(`heal: ${RESTART} ${outcome} (${why})${outcome === 'escalated' && paged ? '; paged' : ''}`);
    const written = await append({
      at, class: CLASS, action: RESTART, tier: outcome === 'escalated' ? 'T3' : 'T2', target: r.target, since: r.since,
      detectedAt: r.detectedAt, outcome, why, ref: r.ref, from: r.from, expected: r.expected, ...extra
    });
    if (outcome !== 'cleared') tellSoon();
    // Called off after he was told that it was happening: that it did not, once.
    else if (r.told) Promise.resolve().then(() => tell({ kind: 'off', ref: r.ref, tappedAt: r.at, at, from: r.from, to: r.expected, why })).catch(() => {});
    if (outcome === 'escalated' && paged) await page(why);
    return written;
  }

  // The new process: the restart a tap started, if its line has no closing line yet.
  // Every line it closes as escalated shares one page (L7). One whose closing line can't be
  // written (a full disk) is found open by every later start: then the page owed since the tap
  // is what goes out, once (heal-ledger.mjs). A line from before that has none, and pages each time.
  async function resume() {
    const lines = ledger.lines().filter(l => l.class === CLASS && typeof l.ref === 'string');
    const closed = new Set(lines.filter(l => l.outcome !== 'verifying').map(l => l.ref));
    const open = lines.filter(l => l.outcome === 'verifying' && !closed.has(l.ref));
    if (!open.length) return;
    const rec = l => ({
      ref: l.ref, target: l.target, since: l.since, detectedAt: l.detectedAt, from: l.from, expected: l.expected,
      before: Array.isArray(l.failing) ? l.failing : [], at: l.at, deadline: l.at + VERIFY_MS
    });
    let escalated = 0, unwritten = false;
    const close = async (v, outcome, why, at, extra) => {
      if (outcome === 'escalated') escalated++;
      if (!(await closeRestart(v, outcome, why, at, extra, { paged: false }))) unwritten = true;
    };
    try {
      // Heals that can't run here can't check it: say so once, and close it (L4).
      const st = catalogProblem ? 'off' : status().status;
      if (st !== 'on' && st !== 'killed') {
        log(`heal: a restart can't be checked: heals are ${st}`);
        for (const l of open) await close(rec(l), 'escalated', 'heals-off-unchecked', now());
        return;
      }
      // Only the newest can be this restart; an older open one was never checked.
      for (const l of open.slice(0, -1)) await close(rec(l), 'escalated', 'not-checked', now());
      const v = rec(open[open.length - 1]);
      verifying = v;
      const at = now();
      if (at > v.deadline) return await close(v, 'escalated', 'not-checked', at, { got: startCommit });
      if (startCommit === null) return await close(v, 'escalated', 'git-unreadable', at);
      if (startCommit !== v.expected) return await close(v, 'escalated', 'wrong-commit', at, { got: startCommit });
      // HEAD alone isn't enough (M1): the checkout it came back on must be fit to run.
      let fit;
      try { fit = await tools['git:read']('checkout', startCommit); } catch {
        return await close(v, 'escalated', 'git-unreadable', now(), { got: startCommit });
      }
      // A commit made since this process read its own, and not pushed yet, is the lead at work
      // on the next one: nothing this process runs.
      if (fit.why && !(fit.why === 'not-pushed' && fit.head !== startCommit)) return await close(v, 'escalated', fit.why, now(), { got: startCommit });
      log(`heal: ${RESTART}: back on ${shortCommit(startCommit)}; waiting for the first pass`);
      let timer = null;
      const late = new Promise(resolve => { timer = defer(() => resolve(null), v.deadline - at); });
      const pass = await Promise.race([Promise.resolve().then(firstPass).catch(() => ({ failed: null })), late]);
      clearTimeout(timer);
      const end = now();
      if (!pass) return await close(v, 'escalated', 'slow-start', end, { got: startCommit });
      // Decided on the raw list (L2): anything but a list is a failure, and so is any name
      // not already failing at the tap (L3). Only clean names reach the ledger.
      const raw = Array.isArray(pass.failed) ? pass.failed : null;
      const fresh = raw === null ? ['unknown'] : raw.filter(n => !v.before.includes(n));
      const failed = raw === null ? ['unknown'] : names(raw);
      if (fresh.length) return await close(v, 'escalated', 'first-pass', end, { got: startCommit, failed: failed.length ? failed : ['unknown'] });
      return await close(v, 'healed', 'restarted', end, { got: startCommit, ...(failed.length ? { failed } : {}) });
    } finally {
      const first = escalated || !unwritten ? await ledger.takePage() : true;
      if (escalated && (first || !unwritten || !open.some(l => l.owed === true))) await page('resume');
      else if (escalated) log('heal: an earlier start has paged for this restart already');
    }
  }

  // The checkout as a restart needs it (M1), or null when it can't be read.
  async function readCheckout() {
    try { return await tools['git:read']('checkout', startCommit); } catch (err) {
      once(`heal: the checkout could not be read (${err?.code ?? err?.name ?? 'error'}); no restart until it can`);
      return null;
    }
  }

  // After a tap, a few seconds on: what is being sent first, the precondition once more (L1),
  // the lead's line, then the program. `since` is when this first ran for the tap.
  async function kick(r, since = now()) {
    if (restarting !== r) return;
    // The tap was answered "restarting": say that it didn't, at default priority.
    const sayNot = async why => {
      try { await notify(notRestartedPush(why), { priority: 'default', ntfyTitle: NTFY.restartNot }); } catch (err) { log(`heal: the not-restarted push failed (${err?.code ?? err?.name ?? 'error'})`); }
    };
    // on() holds the self check too; runSelfRestart checks the label at use.
    if (!on()) {
      // Off in the seconds before it ran: no attempt was made, so the card may come back
      // once heals are on again. Switched off by the owner (the kill file there, or heals or
      // this action off in config): his own act, so no push. Anything else that turned on()
      // off (the ledger, the catalog, the self check, the start commit, a kill file that
      // can't be read) is no act of his, and the tap's "restarting" is put right by the push
      // (Ultron's 12-07 L3; his 12-08 L2).
      spentHeads.delete(r.expected);
      const why = ownSwitchOff() ? 'heals-off' : 'heals-unready';
      await closeRestart(r, 'cleared', why, now());
      if (why !== 'heals-off') await sayNot(why);
      return;
    }
    // No attempt was made: the card comes back at the next pass.
    const callOff = async (why, extra = {}) => {
      spentHeads.delete(r.expected);
      await closeRestart(r, 'cleared', why, now(), extra);
      await sayNot(why);
    };
    // A message, a file or an answer to a card that is still on its way in: the restart waits
    // for it, and is given up before the send is.
    const again = () => {
      if (now() - since >= SEND_WAIT_MS) return callOff('sending');
      defer(() => kick(r, since).catch(err => log(`heal: the restart failed (${err?.message ?? err})`)), SEND_LOOK_MS);
    };
    if (stillSending()) return again();
    const co = await readCheckout();
    if (!co || co.head !== r.expected || co.why) return callOff(!co ? 'git-unreadable' : co.why ?? 'moved', co ? { got: co.head } : {});
    if (cardOpen()) return callOff('card-open');
    // One that began during that read: again from the top.
    if (stillSending()) return again();
    // The one line that can reach the lead if nothing comes back. Stored before launchd is
    // asked, and never what keeps the restart from happening. It takes a second or two, so all
    // of the above is asked once more after it; he is told if it is called off after all.
    if (r.told !== true) {
      r.told = true;
      let timer = null;
      await Promise.race([
        Promise.resolve().then(() => tell({ kind: 'going', ref: r.ref, tappedAt: r.at, at: now(), by: r.at + VERIFY_MS, from: r.from, to: r.expected })).catch(() => {}),
        new Promise(ok => { timer = defer(ok, TELL_WAIT_MS); })
      ]);
      clearTimeout(timer);
      return kick(r, since);
    }
    try {
      await tools['launchctl:kickstart-kill'](target().label);
    } catch (err) {
      // A launchctl that took too long may still be restarting this process: leave the
      // tap open, and let the minute's check or the new process decide (L8).
      if (err?.code !== 'timeout') {
        log(`heal: the catalog's program for ${RESTART} failed (${err?.code ?? err?.signal ?? 'error'})`);
        return closeRestart(r, 'escalated', err?.code === 'not-self' ? 'not-self' : 'restart-failed', now());
      }
      log(`heal: launchctl took too long for ${RESTART}; waiting to see whether this process is restarted`);
    }
    // Normally this process is gone before it gets here. Nothing else closes this
    // restart in this process, so no check of `restarting`.
    defer(() => closeRestart(r, 'escalated', 'no-restart', now()).catch(() => {}), NO_RESTART_MS);
  }

  // The rate limits for a tap (design §4.6).
  function tapStop(at) {
    const lines = ledger.lines();
    const acts = t2ActsToday(lines, at);
    if (acts.filter(l => l.class === CLASS && l.outcome === 'verifying').length >= RESTARTS_PER_DAY) return 'cap-restarts';
    if (acts.length >= PER_DAY) return 'cap-day';
    return null;
  }

  // Why a tap made on an older drawing of the card can't count, or null. `shown` is the short
  // commit the page showed. A page from before it was sent names none: its tap counts only while
  // the card has never shown another commit, for then whatever it drew was this one.
  const staleTap = shown => (shown === undefined ? card.moved : shown !== shortCommit(card.head))
    ? `another change came in since this card was drawn, so nothing was restarted. The card now shows ${shortCommit(card.head)}${shown === undefined ? '; reload the page, look again, then tap.' : ': look again, then tap.'}` : null;

  // Card pushes, counted by the ledger's `proposed` marks so a restart doesn't reset them (L6).
  function pushWait(at) {
    if (inQuietHours(at)) return 'night';
    const pushes = ledger.lines().filter(l => l.class === CLASS && l.outcome === 'proposed');
    if (pushes.filter(l => at - l.at < HOUR).length >= PUSHES_PER_HOUR) return 'cap';
    if (pushes.filter(l => at - l.at < DAY).length >= PUSHES_PER_DAY) return 'cap';
    return null;
  }

  return {
    catalogProblem: () => catalogProblem,
    commit: () => startCommit,

    // Once, at start, after the ledger is loaded: this process's commit, then any
    // restart to check. Not awaited by the server (the check waits for the first pass).
    async start() {
      if (git && !catalogProblem) {
        try { startCommit = await tools['git:read']('head'); } catch (err) {
          log(`heal: the checkout's commit could not be read at start (${err?.code ?? err?.name ?? 'error'}); no restart cards in this run`);
        }
      }
      started = true;
      Promise.resolve().then(firstPass).then(r => { passed = true; firstFailed = Array.isArray(r?.failed) ? r.failed : null; }, () => {});
      Promise.resolve().then(() => onCommit(startCommit)).catch(err => log(`starts: this start was not noted (${err?.code ?? err?.name ?? 'error'})`));
      try { await resume(); } finally { checked = true; }
      const t = target();
      if (t && settings?.enabled === true && !catalogProblem) {
        if (!git) log(`heal: ${RESTART} needs toPush.gitRead (git-read) to read the checkout; no restart cards`);
        else if (!selfOk(t)) log(`heal: this server is not running as the launchd job heal.targets.${t.id} names; no restart cards`);
        else if (startCommit) log(`heal: ${RESTART} watches the checkout from ${shortCommit(startCommit)}`);
      }
    },

    // Every minute: is a restart due? Nothing is read while heals are off.
    async pass() {
      tellSoon();
      // While a restart is being checked, on() is false (start() hasn't finished).
      if (!on() || restarting || checking) return;
      checking = true;
      try {
        const at = now();
        const co = await readCheckout();
        if (!co) return;
        // A tap may have taken the card while git was read (M1 of loop 2).
        if (!on() || (card && card.state !== 'waiting')) return;
        const head = co.head;
        if (head === startCommit) {
          due = null;
          if (card) await closeCard('cleared', 'back-on-start', at);
          return;
        }
        // What changed between two commits never does, so it is read once for a HEAD.
        let changed;
        try {
          if (known?.head !== head) known = { head, changed: await tools['git:read']('changed', startCommit, head), updates: null };
          changed = known.changed;
        } catch (err) {
          once(`heal: what changed in the checkout could not be read (${err?.code ?? err?.name ?? 'error'})`);
          return;
        }
        if (!on() || (card && card.state !== 'waiting')) return;
        if (changed.files === 0) {
          due = null;
          if (card) await closeCard('cleared', 'no-server-change', at, { expected: head });
          return;
        }
        // Put in when this server first saw it: a commit's own time can be days before. A later
        // merge that leaves the server's files alone doesn't move it.
        if (due?.merges !== changed.merges) due = { merges: changed.merges, at };
        if (head === declinedHead || spent(head)) return;
        // A card opens only for what can be restarted onto now.
        const trouble = troubleNow();
        if (!card && (co.why || trouble !== null)) {
          once(`heal: a restart is due for ${shortCommit(head)}, but no card is offered: ${whyWords(co.why ?? 'trouble')}`);
          return;
        }
        if (known.updates === null) {
          let updates = [];
          try { updates = await tools['git:read']('updates', startCommit, head); } catch (err) {
            once(`heal: what the update says it is could not be read (${err?.code ?? err?.name ?? 'error'})`);
          }
          if (!on() || (card && card.state !== 'waiting')) return;
          known.updates = updates;
        }
        const fields = { head, merges: changed.merges, files: changed.files, updates: known.updates, putInAt: due.at, blockedWhy: co.why ?? null };
        if (!card) {
          card = { id: randomBytes(16).toString('hex'), ...fields, moved: false, state: 'waiting', detectedAt: at, announcedAt: null, pushWait: null };
          log(`heal: a restart card: ${changed.merges} merge${changed.merges === 1 ? '' : 's'} since ${shortCommit(startCommit)} touch the server's files`);
        } else {
          if (head !== card.head) card.moved = true;
          Object.assign(card, fields);
        }
        // Only a card that can be tapped is pushed, and not past the caps.
        if (card.announcedAt === null && !card.blockedWhy && heldBy() === null) {
          card.pushWait = pushWait(at);
          if (card.pushWait === null && await append(lineOf('proposed', 'due', at, { expected: head }))) {
            card.announcedAt = at;
            try { await notify(restartPush(card.merges), { priority: 'default', ntfyTitle: NTFY.restartCard }); } catch (err) { log(`heal: the card's push failed (${err?.code ?? err?.name ?? 'error'})`); }
          }
        }
      } finally {
        checking = false;
      }
    },

    // Whether a card with this id is this loop's (the routes ask, for Not now).
    has: id => card !== null && card.id === id,

    // A tap on Restart, on a card that showed the commit `shown` (undefined: the page named none).
    // Answers { status, ok, error?, name?, ... } for the route.
    async approve(id, action, by, shown) {
      const at = now();
      if (catalogProblem || settings?.enabled !== true) return { status: 503, error: 'heals are not set up on this server' };
      const st = status();
      if (st.status !== 'on') return { status: 503, error: `heals are off: ${st.why ?? 'not on'}` };
      if (!card || card.id !== id) return { status: 404, error: 'that card is no longer open; the page shows the ones that are' };
      if (card.state !== 'waiting') return { status: 409, error: 'that card was already answered' };
      if (action !== RESTART) return { status: 400, error: 'that card does not offer that action' };
      if (settings.off.has(RESTART)) return { status: 403, error: `${RESTART} is off in config.json` };
      const stale = staleTap(shown);
      if (stale !== null) return { status: 409, error: stale, name: NAME };
      const capped = tapStop(at);
      if (capped) return { status: 429, error: `not now: ${whyWords(capped)}`, name: NAME };
      const held = heldBy();
      if (held !== null) return { status: 409, error: whyWords(held), name: NAME };
      // Taken here, before anything waits: a second tap, from any device, finds it taken,
      // and a pass during the reads below leaves it alone (loop 2's M1).
      const c = card;
      c.state = 'acting';
      const back = () => { if (card === c) c.state = 'waiting'; };

      let co, changed, pid;
      try {
        co = await tools['git:read']('checkout', startCommit);
        if (co.head !== startCommit) changed = await tools['git:read']('changed', startCommit, co.head);
      } catch {
        back();
        return { status: 503, error: "the checkout couldn't be read, so nothing was restarted", name: NAME };
      }
      // launchd's own record of the job must name this process (L9). A T0 read.
      try { pid = parseLaunchdPid(await tools['launchctl:print'](target().label)); } catch { pid = null; }
      if (!on()) { back(); return { status: 503, error: `heals are off: ${status().why ?? 'not on'}` }; }
      const head = co.head;
      if (head === startCommit) {
        await closeCard('cleared', 'back-on-start', at);
        return { status: 409, error: 'the checkout is back on the commit this server runs, so no restart is needed', name: NAME };
      }
      if (changed.files === 0) {
        await closeCard('cleared', 'no-server-change', at, { expected: head });
        return { status: 409, error: "the new commits change none of the server's files, so no restart is needed", name: NAME };
      }
      // What the new commits say they are comes with the next pass, a minute on at most.
      const moved = head !== c.head;
      Object.assign(c, { head, merges: changed.merges, files: changed.files, blockedWhy: co.why ?? null, ...(moved ? { moved: true, updates: [], putInAt: at } : {}) });
      if (co.why) { back(); return { status: 409, error: `not restarted: ${whyWords(co.why) ?? 'the checkout is not fit to run'}`, name: NAME }; }
      if (moved) { back(); return { status: 409, error: 'it moved: another merge came in since the card was drawn; look again', name: NAME }; }
      if (pid !== self.pid) { back(); return { status: 409, error: `not restarted: ${whyWords('not-own-pid')}`, name: NAME }; }
      const r = { ref: randomBytes(8).toString('hex'), target: target().id, since: startedAt, detectedAt: c.detectedAt, from: startCommit, expected: head, at };
      // The line first: the new process checks the restart by it. The collectors failing
      // now go in it, so the new process pages only for new failures (L3).
      const owed = await ledger.owePage();
      let failing = [];
      try { failing = names(Array.isArray(failingNow()) ? failingNow() : []); } catch { failing = []; }
      if (!(await append({ ...lineOf('verifying', 'tapped', at), ref: r.ref, from: startCommit, expected: head, merges: changed.merges, by, failing, ...(owed ? { owed } : {}) }))) {
        back();
        return { status: 503, error: "the heal ledger couldn't be written, so nothing was restarted" };
      }
      spentHeads.add(head);
      c.state = 'restarting';
      restarting = r;
      defer(() => kick(r).catch(err => log(`heal: the restart failed (${err?.message ?? err})`)), KICK_DELAY_MS);
      log(oneLine(`heal: ${RESTART} tapped by ${by}: restarting from ${shortCommit(startCommit)} onto ${shortCommit(head)} in ${KICK_DELAY_MS / 1000} s`));
      return { status: 202, ok: true, name: NAME, action: RESTART, card: CLASS, from: shortCommit(startCommit), to: shortCommit(head), checkBy: at + VERIFY_MS };
    },

    // Not now: the card closes until HEAD moves again.
    async decline(id, by) {
      const at = now();
      if (catalogProblem || settings?.enabled !== true) return { status: 503, error: 'heals are not set up on this server' };
      if (!card || card.id !== id) return { status: 404, error: 'that card is no longer open; the page shows the ones that are' };
      if (card.state !== 'waiting') return { status: 409, error: 'that card was already answered' };
      card.state = 'acting';
      declinedHead = card.head;
      await closeCard('declined', 'not-now', at, { by });
      return { status: 200, ok: true, name: NAME, action: 'not-now', card: CLASS };
    },

    // The page's part (lib/heal.mjs, withLoopParts): no label, path or hash past 7 characters.
    view() {
      const at = now();
      const live = on();
      const st = status();
      const off = live ? null : catalogProblem ? 'the catalog was refused at start' : (st.status !== 'on' ? (st.why ?? 'heals are off') : 'heals are off');
      const base = { name: NAME, class: CLASS, classLabel: CLASS_WORDS[CLASS], action: RESTART, tier: 'T2', nextCheckAt: null, holdUntil: null };
      const why = card === null ? null : card.blockedWhy ?? heldBy();
      const open = [];
      if (card) open.push({ ...base, step: 'acting', ...(card.state === 'restarting' ? { restarting: true } : { waiting: true }), detectedAt: card.detectedAt });
      if (verifying) open.push({ ...base, step: 'verifying', restarted: true, detectedAt: verifying.detectedAt, checkBy: verifying.deadline });
      return {
        proposals: card ? [{
          id: card.id,
          name: NAME,
          class: CLASS,
          classLabel: CLASS_WORDS[CLASS],
          tier: 'T2',
          merges: card.merges,
          files: card.files,
          // What the commits say they are, newest first (UPDATES_MAX of them), and when the
          // newest was first seen here. `page`: main's page is newer than the one served.
          updates: card.updates,
          putInAt: card.putInAt,
          page: pageWaits(),
          from: shortCommit(startCommit),
          to: shortCommit(card.head),
          actions: [RESTART],
          state: card.state,
          sending: card.state === 'restarting' && stillSending(),
          proposedAt: card.detectedAt,
          announcedAt: card.announcedAt,
          pushWait: card.announcedAt === null ? (why !== null ? 'blocked' : card.pushWait) : null,
          expiresAt: null,
          canAct: live && card.state === 'waiting' && why === null,
          // Not now stays on while the checkout blocks Restart, so a blocked card can be
          // dismissed (Jeff, 2026-11-15: option b). It still parks the card until HEAD moves.
          canDecline: live && card.state === 'waiting',
          blocked: off ?? (why !== null ? whyWords(why) ?? 'the checkout is not fit to run' : null)
        }] : [],
        open,
        generatedAt: at
      };
    }
  };
}
