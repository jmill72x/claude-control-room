// Self-healing loop 3 (design §7, "Loop 3"): a restart of this server due after a merge.
// T2: the loop proposes, and only the owner acts: with a tap on the card, or with one yes to a
// night of updates, given with Face ID ("Let updates in until 7 AM", lib/updates-yes.mjs).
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
//      23:00 to 07:00, and at most 1 an hour and 3 a day across cards (L6). It stays until
//      it is answered or the change is gone; a restart only gets more due, so it never
//      expires. Not now parks it until HEAD moves.
//   3. Act, on a tap (or by the timed yes, below) only (lib/heal-routes.mjs checks the device). The tap names the commit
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
//   The timed yes. While it counts, each look that finds a card open restarts onto its commit by
//   the same steps 3 and 4, with no tap, when all of this holds: the commit is exactly
//   origin/main as this Mac last saw it and was there at the look before too; no approval card or
//   prompt of any kind is open; nothing is being sent; no fire drill is planned or waits for its
//   answers; no Restart Jarvis runs; the lead's channel is connected, so that he hears of it; no
//   pairing or Face ID check is open (timedHoldOf); the last restart needs no look; the day's
//   limits leave room, and 4 restarts for taps. All of it is asked again
//   at the last moment, and a restart called off then is tried again ten minutes on at the
//   earliest; its card is back at once, so that a tap needn't wait for the next look. A commit is restarted onto once, as with a tap. The first restart that needs a look,
//   the yes's own or a tap's, ends it for the night; the page and the lead's lines are a tap's.
//   So does a start of this server that no restart explains: one that finds the yes on and no open
//   `verifying` line is a crash, a restart of the Mac, one by hand or a drill's return, and nobody
//   has looked at why. A tap leaves such a line, so a tapped restart keeps the yes.
//
//   The day's yes (lib/updates-day.mjs; docs/readme/updates-go-in-by-themselves-by-day.md) is a
//   second one, given by its row in Switches and standing until he turns it off or the first
//   trouble does. In its hours it goes by every rule of the timed yes above. Where both count, the
//   day's goes first. With none given, nothing here is different.
//
//   Since the day's yes, for both (Ultron's review of 12-25): nothing attached to a message that
//   is not sent yet, and no answer inside its Undo (dayHoldOf); a look counts towards the two only
//   while the checkout is fit, so pushed; the lead gets one line when a restart by a yes is called
//   off because the checkout changed under it (CHECKOUT_OFF: once for a commit and a cause), and
//   one when an update has waited HELD_LEAD_MS; by day the owner gets one push after
//   HELD_OWNER_MS, never in the quiet hours (by the night's yes too when the lead is the one who
//   can't be told, LEAD_DEAF; in the morning at the latest). And the witness: before the server goes down, the
//   update's ref goes into each yes's own file, and the next process keeps a yes only when its
//   file names the open line and no start has taken it yet (`taken`, below).
//
// Guardrails (design §4): no model and no outside text in the action path (the label is
// config's and must be this process's own, the program is the catalog's; a commit's words
// are only shown); a commit a tap was spent on is never offered again, by this process or a
// later one (the ledger's lines), unless that tap was called off; after a restart that
// needs a look none is offered until a process that started after that tap has ended its
// first pass and the collectors that failed work again; at most 16 restarts in 24 hours,
// inside the day's 20 T2 actions across the loops (a tap that was called off is none); a restart is never offered while a
// restart is being checked, and only a tap or the timed yes ever starts one, so a HEAD that keeps
// moving costs cards, never restarts (by the yes, at most the day's 16); the kill switch and config's `heal.enabled` hold every read
// and every tap; "can't tell" never acts.
import { randomBytes, createHash } from 'node:crypto';
import { oneLine } from './chat-events.mjs';
import { NTFY } from './ntfy-note.mjs';
import { inQuietHours } from './heal-missed.mjs';
import { endOf, offeredAt, CLOCK_BACK_MS } from './updates-yes.mjs';
import { dayTurn, DAY_START_WHY } from './updates-day.mjs';
import { parseLaunchdPid, parseLaunchctlPrint } from './health.mjs';
import {
  CATALOG, loadCatalog, toolsFor, CLASS_WORDS, WHY_WORDS, PER_DAY, RESTARTS_PER_DAY, TIMED_RESTARTS_PER_DAY, SETTLE_MAX_MS, shortCommit, t2ActsToday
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
// By a yes it must also be taken by his channel, which gets TAKEN_WAIT_MS (lib/restart-line.mjs):
// this is longer, so that "not taken" is an answer and only a store that hangs is none.
export const TELL_TAKEN_WAIT_MS = 8e3;
// And once stored, this long to reach his channel (server.mjs): a line that hasn't is never sent
// by the next server, which has news of its own.
export const TELL_GRACE_MS = 1e3;
// How a restart ended is offered to the lead for this long, each pass, until it is told.
export const TELL_FOR_MS = HOUR;
// A line that says it is back waits this long for the page's build to be known.
export const PAGE_WAIT_MS = 2 * MIN;
// launchctl said yes (or timed out) and this process is still here: the restart didn't happen.
export const NO_RESTART_MS = MIN;
// By the timed yes (lib/updates-yes.mjs): the checkout must have been on the same commit for this
// many looks in a row, so that two landings close together make one restart; and after a restart
// that was called off, or refused, the next try waits this long.
export const TIMED_LOOKS = 2;
export const TIMED_AGAIN_MS = 10 * MIN;
// A restart by a yes that is called off for one of these was fit a moment before: the checkout
// changed under it. The lead gets one line, once for a commit and a cause (Ultron's M1 of 12-25).
export const CHECKOUT_OFF = Object.freeze(['dirty-tree', 'not-main', 'not-ancestor', 'moved']);
// The same for a tap on Update now: the owner is told on his page or by a push, but only the lead can put
// the checkout right. Not `moved`: a landing, and the card comes back with it.
// An update that is due while a yes counts and has not gone in: the lead is told once after this
// long, and by the day's yes the owner once after that long, outside the quiet hours.
export const HELD_LEAD_MS = 15 * MIN;
export const HELD_OWNER_MS = HOUR;
// What went in by it is on the page until this long after its night.
export const NIGHT_SHOWN_MS = 5 * HOUR;
// What `landed` found counts for this long: past it, "can't tell".
export const LANDED_FRESH_MS = 2 * MIN;
// The new process must have checked the restart within this long of the tap.
export const VERIFY_MS = SETTLE_MAX_MS;
// Card pushes across cards (L6): at most this many an hour and a day.
export const PUSHES_PER_HOUR = 1;
export const PUSHES_PER_DAY = 3;
const COLLECTOR_NAME = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
const names = list => list.filter(n => typeof n === 'string' && COLLECTOR_NAME.test(n)).slice(0, 10);

export const restartPush = n => `An update is ready for JarvisOS (${n} change${n === 1 ? '' : 's'} to its server). Tap Update now in Needs you when it suits you; nothing waits on it.`;
// What he reads calls this an update, never a restart: "Restart Jarvis" is another thing (NEXT
// §206; server/test/update-words.test.mjs). The names in the code and on file stay as they were.
export const RESTART_PAGE = "A JarvisOS update needs a look: JarvisOS didn't come back as expected. The Loops panel in JarvisOS says why.";
// The same page when this process is still the one that runs: the update is not in.
export const NOT_IN_PAGE = 'A JarvisOS update did not go in: the version from before is still running. The Loops panel in JarvisOS says why.';
export const NOT_IN = Object.freeze(['not-self', 'restart-failed', 'no-restart']);
// A tap answered "restarting" whose restart the checkout stopped in the seconds before it
// ran (L1: moved, unfit or unreadable). Its card comes back on the next pass, but that
// card's push is most often held by the card cap (1 an hour), so this one push says it,
// outside the cap (board ee8b767a, Ultron's 11-15 N1). `why` is a WHY_WORDS key.
export const notRestartedPush = why => `The JarvisOS update did not go in after your tap: ${whyWords(why) ?? 'the checkout changed'}. The version from before is still running. Needs you shows the card again while an update is ready.`;
// A WHY_WORDS key's words, or null. Own keys only (Ultron's 12-07 L4): a key from a reader
// such as `__proto__` or `toString` must never read an inherited member as words.
const whyWords = why => (typeof why === 'string' && Object.hasOwn(WHY_WORDS, why) ? WHY_WORDS[why] : null);
// What an update that goes in by itself waits for, on the owner's phone: git's words said plainly,
// the rest as they are.
export const TIMED_WAITS = Object.freeze({
  'not-pushed': 'the newest change is not on GitHub yet',
  'not-level': "the Mac mini's copy is not the same as GitHub's yet",
  'dirty-tree': "the Mac mini's copy has changes that are not finished",
  'not-main': "the Mac mini's copy is not on its main version now",
  'not-ancestor': "the Mac mini's copy does not follow from the version that runs now",
  'cap-day': `JarvisOS has done the day's ${PER_DAY} repairs and updates`,
  moved: 'another change is just coming in',
  'git-unreadable': "the Mac mini's copy could not be read"
});
export const timedWaitsWords = why => (typeof why === 'string' && Object.hasOwn(TIMED_WAITS, why) ? TIMED_WAITS[why] : whyWords(why));
// By the day's yes, once: an update that has waited HELD_OWNER_MS. `why` in the words above.
// `at` is when it is said: a wait that began on an earlier day says which (it lasted the night).
const clockOf = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
const WEEKDAYS = Object.freeze(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
const dayWord = (since, at) => {
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(since).setHours(0, 0, 0, 0)) / 86400e3);
  return !(days > 0) ? '' : days === 1 ? ' yesterday' : days < 7 ? ` on ${WEEKDAYS[new Date(since).getDay()]}` : ` on ${new Date(since).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`;
};
export const heldPush = (since, why, at = since) => `A JarvisOS update has waited since ${clockOf(since)}${dayWord(since, at)} to go in by itself: ${why}. The line at the top of the Overview says so until it is in, and Jarvis is told as well.`;
// The same, by either yes, when it waits because the lead can't be told: then nobody else can say
// so, and the line above would promise that he is. By the night's yes too, once: after
// HELD_OWNER_MS, or in the morning when that falls in the quiet hours.
export const LEAD_DEAF = Object.freeze(['no-channel', 'not-told']);
export const deafPush = (since, why, at = since) => `A JarvisOS update has waited since ${clockOf(since)}${dayWord(since, at)} to go in by itself: ${why}. JarvisOS runs on the version from before; the update's card in Needs you has Update now.`;
// The day's yes ended, and not by his tap or an update's trouble (that one has its own page): once.
// `unsteady` is said once the update it is about was checked, and not when that update itself
// needed a look, which pages him (tellStopped).
const DAY_STOPPED = Object.freeze({
  unsteady: 'an update went in, and JarvisOS then stopped and started once more before the update was checked',
  start: 'JarvisOS stopped and started again with no update under way',
  drill: 'the fire drill took JarvisOS down and brought it back, and every start like that turns this off',
  reboot: 'the Mac mini started up again, and every start like that turns this off',
  'heals-off': 'updates by the card were off',
  device: 'the device that allowed it may no longer approve',
  clock: "the Mac's clock went back",
  file: "the Mac's note of it was gone or changed",
  unsaved: 'the Mac could not write an update down'
});
// `night`: until when they are still let in for the night, or null.
export const dayStoppedPush = (why, night = null) => (typeof why === 'string' && Object.hasOwn(DAY_STOPPED, why) ? `Updates no longer go in by themselves by day: ${DAY_STOPPED[why]}. ${night === null ? 'They wait for your tap, as before.' : `Until ${clockOf(night)} they still do, as you let them in for the night; after that they wait for your tap.`} Back on is on the line at the top of the Overview, with Face ID.` : null);

// What must be over before a restart that nobody taps for, past the card's own rules: a WHY_WORDS
// key, or null when all is quiet. The checks are server.mjs's: `cards()` how many approval cards
// and prompts are open, `drill()` a fire drill, `recovering()` a Restart Jarvis under way (first
// of the two: the channel is down because of it), `hears()` whether the lead's channel is there to
// hear the line before the restart, `faceId()` a pairing, a passkey's set-up or a Face ID check,
// all of which a restart forgets. Only the plain quiet answer counts; one that throws holds too
// (holdNow).
export function timedHoldOf({ cards, drill, recovering, hears, faceId }) {
  if (cards() !== 0) return 'card-open';
  if (drill() !== false) return 'drill';
  if (recovering() !== false) return 'recover';
  if (hears() !== true) return 'no-channel';
  return faceId() !== false ? 'face-id' : null;
}
// What else must be over before a restart by a yes, the day's first and since 12-25 the night's
// too, when he may be in the middle of
// something: `files()` whether a photo, a file or a voice note waits on this server for its
// message (a restart forgets it, and the send then fails), `undo()` whether an answer he tapped is
// inside its Undo (a restart drops an answer in Chat unsent, and the seconds the server is away
// are taken from the Undo of a tap under Up next). A message that is being sent holds every
// restart already (`sending`). Only the plain quiet answer counts.
export function dayHoldOf({ files, undo }) {
  if (files() !== false) return 'upload';
  return undo() !== false ? 'undo' : null;
}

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
// `yes` is the timed yes (lib/updates-yes.mjs), null when there is none to give; `timedHold()` is
// what else must be quiet for a restart by it, a WHY_WORDS key or null (timedHoldOf). One that
// throws or isn't given holds. `leadHears()` is whether the lead's channel is connected now, since a
// hold names only the first of what holds. `day` is the day's yes (lib/updates-day.mjs), null when there is
// none; `dayHold()` what must be quiet for a restart by either yes besides (dayHoldOf), held to
// the same. `startWas()` says what a start that no update explains was, for the day's yes alone:
// 'drill', 'reboot' or 'start' (lib/updates-day.mjs, startKind).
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
  // (lib/starts.mjs), and answers the starts before this one, oldest first: [{ at, commit }].
  // Its failure is its own: a restart is checked all the same. The timed yes needs its answer.
  onCommit = async () => {},
  openCard = () => false,
  // Whether a release started from the page runs (lib/release-run.mjs, running): a restart waits.
  releasing = () => false,
  sending = () => 0,
  pageBuild = () => null,
  tell = async () => ({ status: 'off' }),
  yes = null,
  timedHold = () => 'not-known',
  leadHears = () => false,
  day = null,
  dayHold = () => 'not-known',
  startWas = () => 'start'
}) {
  let catalogProblem = null;
  let entry = null, tools = null;
  try {
    const catalog = loadCatalog(catalogEntries);
    entry = catalog.get(RESTART) ?? null;
    if (!entry) throw new Error('the catalog has no restart-control-room entry');
    tools = toolsFor(entry, {
      'git:read': (what, from, to) => (what === 'head' ? git.head() : what === 'checkout' ? git.checkout(from) : what === 'upstream' ? git.upstream() : what === 'updates' ? git.updates(from, to) : git.changed(from, to)),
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
  let yesesRead = false;    // start() has ended the yeses that this start ends: only then are they told of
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
  let steady = { head: null, looks: 0 }; // the HEAD of the last looks, and how many in a row found it
  let timedAfter = -Infinity; // no restart by the timed yes before this
  let untold = null;        // the yes whose last restart was called off because the lead could not be told
  let lastOff = null;       // the last restart by a yes that was called off: { head, why }
  let deaf = null;          // the same, while the lead can't be told: { since, why, head, said }
  let waitSaid = null;      // the last push that named the card's button for one of those: { head, at }
  let held = null;          // an update that is due while a yes counts and is not in: { since, why, head, lead, owner, missed: when the owner's push reached nobody }
  const offSaid = new Set(); // the call-offs the lead has, by yes, cause and commit
  const stopSaid = new Set(); // the day's yeses whose end the owner was pushed
  let news = null;          // what the night's updates say they are: { key, updates, merges }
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
  const releaseGoing = () => { try { return releasing() !== false; } catch { return true; } };
  const stillSending = () => { try { return sending() !== 0; } catch { return true; } };
  // What keeps the card's button off now, past the checkout: a WHY_WORDS key or null.
  const heldBy = () => (troubleNow() !== null ? 'trouble' : releaseGoing() ? 'release' : cardOpen() ? 'card-open' : null);

  // ---- the timed yes, and the day's ----

  // One yes's state: 'on', 'wait' (who may approve isn't known yet), for the day's also 'rest'
  // (it stands, and this is not one of its hours), or 'off'. The first trouble ends it, whoever
  // started that restart, and so does the loop itself being off; both are looked for here again,
  // from the ledger, so a process that died before it could end the yes leaves none standing.
  function stateOf(y) {
    if (y === null) return 'off';
    try {
      const s = y.look();
      if (s !== 'on' && s !== 'wait' && s !== 'rest') return 'off';
      const c = y.current();
      const why = ends().some(l => l.outcome === 'escalated' && l.at >= c.at) ? 'trouble' : checked && !on() ? 'heals-off' : null;
      if (why === null) return s;
      endOne(y, why);
    } catch { /* off */ }
    return 'off';
  }
  const yesNow = () => stateOf(yes);
  // Until when updates are let in for the night, while they are, or null: what is said of the
  // day's yes once it is over depends on it.
  const nightEnd = () => (yesNow() === 'off' ? null : yes.current().until);
  function endOne(y, why) {
    try { y?.end(why)?.catch?.(() => {}); } catch (err) { log(`heal: ${y === day ? "the day's yes" : 'the timed yes'} could not be ended (${err?.code ?? err?.name ?? 'error'})`); }
  }
  // Trouble, and a restart that can't be written down, end both.
  const endYes = why => { endOne(yes, why); endOne(day, why); };
  // The yes a restart with no tap would go by now, or null: the day's in its hours, since it
  // holds for more, else the night's. `{ s, id, byDay }`, `s` 'on' or 'wait'.
  function acting() {
    for (const y of [day, yes]) {
      const s = stateOf(y);
      if (s === 'on' || s === 'wait') return { s, id: y.current().id, byDay: y === day };
    }
    return null;
  }
  const holdOf = fn => { try { const h = fn(); return h === null ? null : typeof h === 'string' && Object.hasOwn(WHY_WORDS, h) ? h : 'not-known'; } catch { return 'not-known'; } };
  const holdNow = () => holdOf(timedHold) ?? holdOf(dayHold);
  // The witness beside each yes (lib/updates-yes.mjs, markYes): the update under way before the
  // server goes down, null once it is checked or called off. A yes it can't be written beside
  // would not be taken by the next process, so it is over now.
  async function witness(going) {
    for (const y of [yes, day]) {
      if (y === null) continue;
      let ok = false;
      try { ok = await y.mark(going); } catch { ok = false; }
      if (ok !== true && going !== null) endOne(y, 'unsaved');
    }
  }
  // A restart by a yes that was called off: what the update waits for in the ten minutes until the
  // next try. And the lead's one line when the checkout changed under it (CHECKOUT_OFF), unless he
  // was told that it was going, for then closeRestart says that it is not. `r`: { yes, day, from,
  // expected, at }, `yes` null for a tap, which has no next try of its own.
  function calledOff(r, why, { said = false } = {}) {
    if (r.yes) lastOff = { head: r.expected, why };
    const key = `${r.yes ?? 'tap'}:${why}:${r.expected}`;
    if (said || !CHECKOUT_OFF.includes(why) || (!r.yes && why === 'moved') || offSaid.has(key)) return;
    offSaid.add(key);
    // His events keep the ref, so a later process says it no second time either.
    const ref = createHash('sha256').update(key).digest('hex').slice(0, 16);
    Promise.resolve().then(() => tell({ kind: 'off', ref, tappedAt: r.at, at: now(), from: r.from, to: r.expected, why, once: true, ...howOf(r) }))
      .then(a => { if (!['made', 'known', 'refused'].includes(a?.status)) offSaid.delete(key); }, () => { offSaid.delete(key); });
  }
  // An update that is due while a yes counts and is not in, noted at each look: since when it
  // could have gone in by a yes, and what keeps it out now (`why`, a key with words or not; `off`
  // when that is what called the last try off). A wait begins only while a yes counts, and one
  // that lasts past the yes's hours keeps when it began: nothing is said of it while no yes counts,
  // and what was said stays said until it is in, gone, or no yes stands.
  function noteHeld(at, head, why, off = false) {
    if (acting() === null) {
      if (!stands()) held = null;
      return;
    }
    held ??= { ref: randomBytes(8).toString('hex'), since: null, why: null, off: false, head, lead: false, owner: false, missed: null };
    held.since ??= at;
    Object.assign(held, { why, off, head });
    // The part of the wait in which the lead can't be told, which may outlast the night's yes. A
    // try that is due (null) or minutes off ('soon') ends it no more than it ends the wait; nor does
    // another reason by itself, since only the first of what holds is named: he must be there to
    // hear, with no line of the last try that he did not take.
    if (LEAD_DEAF.includes(why)) deaf = { since: deaf?.since ?? at, why, head, said: deaf?.said === true };
    else if (why !== null && why !== 'soon' && untold !== acting()?.id && hearsNow()) deaf = null;
  }
  const hearsNow = () => { try { return leadHears() === true; } catch { return false; } };
  // Resolves to whether it went anywhere. A post that may have gone counts, as in notify.mjs.
  const pushHeld = async words => {
    try {
      const r = await notify(words, { priority: 'default', ntfyTitle: NTFY.updateWaits });
      return r?.sent === true || r?.discord?.maybe === true;
    } catch (err) { log(`heal: the push that an update waits failed (${err?.code ?? err?.name ?? 'error'})`); return false; }
  };
  // The morning after a night whose update waited because the lead could not be told, with its yes
  // over by time and no other in its place: the card's push says why it is not in. Null when there
  // is nothing of that to say. Only for the commit that waited, and once.
  function missedNight(at, head) {
    const d = deaf;
    if (d === null || inQuietHours(at)) return null;
    deaf = null;
    const y = yes?.current?.() ?? null;
    if (d.head !== head || y?.ended?.why !== 'time' || y.until <= d.since || at - d.since < HELD_LEAD_MS || d.said) return null;
    return deafPush(d.since, whyWords(d.why), at);
  }
  // Said once for it: to the lead after HELD_LEAD_MS, at any hour; to the owner after
  // HELD_OWNER_MS, outside the quiet hours: by the day's yes whatever it waits for, by the night's
  // when it is that the lead can't be told. Only a wait that has words: 'soon' is minutes.
  async function tellHeld(at) {
    const h = held, a = acting();
    const words = timedWaitsWords(h?.why);
    if (h === null || h.since === null || a === null || words === null) return;
    if (!h.lead && at - h.since >= HELD_LEAD_MS) {
      h.lead = true;
      let r = null;
      try { r = await tell({ kind: 'held', ref: h.ref, tappedAt: h.since, at, from: startCommit, to: h.head, why: h.why, ...howOf({ yes: a.id, day: a.byDay }) }); } catch { r = null; }
      if (!['made', 'known', 'refused'].includes(r?.status)) h.lead = false;
    }
    const cant = LEAD_DEAF.includes(h.why);
    const from = a.byDay ? h.since : cant ? deaf?.since ?? at : null;
    if (h.missed !== null && h.missed < dayTurn(at).from) Object.assign(h, { owner: false, missed: null });
    if (from !== null && !h.owner && at - from >= HELD_OWNER_MS && !inQuietHours(at)) {
      // Tried once a day. One that reached nobody leaves the morning's push, or the card's own, to go;
      // while the day's yes counts neither does, so this one is tried again the next day. No look
      // runs beside this one (`checking`), so none of those can go while this one is under way.
      h.owner = true;
      if (!(await pushHeld((cant ? deafPush : heldPush)(from, words, at)))) { h.missed = at; return; }
      if (deaf !== null) deaf.said = true;
      if (cant) waitSaid = { head: h.head, at };
    }
  }
  // The day's yes ended, by something other than his tap or an update's trouble: one push, from
  // the process that ended it, outside the quiet hours. `unsteady` waits until the update it is
  // about was checked: one that came up clean in the end sends no page, so this push is the word
  // he gets, and one that needed a look pages him by itself, so this push is left out.
  async function tellStopped(at) {
    let y = null;
    try { y = day?.current?.() ?? null; } catch { y = null; }
    if (y === null || y.ended === null || y.ended.at < startedAt || stopSaid.has(y.id) || inQuietHours(at)) return;
    if (y.ended.why === 'unsteady') {
      if (!checked) return;
      if (ends().some(l => l.outcome === 'escalated' && l.at >= startedAt)) { stopSaid.add(y.id); return; }
    }
    stopSaid.add(y.id);
    const words = dayStoppedPush(y.ended.why, nightEnd());
    if (words === null) return;
    try { await notify(words, { priority: 'default', ntfyTitle: NTFY.updatesByDayOff }); } catch (err) { log(`heal: the push that updates by day stopped failed (${err?.code ?? err?.name ?? 'error'})`); }
  }
  // Whether the commit is exactly origin/main as this Mac last saw it; "can't tell" is no.
  async function level(head) {
    try { return (await tools['git:read']('upstream')) === head; } catch { return false; }
  }
  // Why a restart begun by a yes can't go on, or null: that same yes must still count, in its
  // hours. Nothing here waits.
  const timedStop = r => { const y = r.day ? day : yes; return stateOf(y) !== 'on' || y.current()?.id !== r.yes ? 'yes-over' : holdNow(r.day); };
  // What keeps a yes from restarting onto the open card's commit now, or null.
  async function timedWhy(at) {
    const c = card;
    const quick = () => {
      const a = acting();
      return a === null ? 'yes-over' : a.s === 'wait' ? 'not-known'
        : card !== c || c === null || c.state !== 'waiting' ? 'moved'
        : c.blockedWhy ?? heldBy() ?? holdNow(a.byDay) ?? (stillSending() ? 'sending' : null);
    };
    const why = quick();
    if (why !== null) return why;
    if (steady.head !== c.head || steady.looks < TIMED_LOOKS || at < timedAfter) return untold === acting()?.id ? 'not-told' : 'soon'; // 'soon' has no words: only a matter of time
    const capped = tapStop(at) ?? (restartsToday(at) >= TIMED_RESTARTS_PER_DAY ? 'cap-timed' : null);
    if (capped) return capped;
    if (!(await level(c.head))) return 'not-level';
    return quick();
  }
  // Each look with a card open: the restart, when nothing is in its way.
  async function timedLook(at) {
    if (card === null) return;
    const c = card;
    if (acting() === null) return noteHeld(at, c.head, null);
    const why = await timedWhy(at);
    c.timedWhy = why;
    // In the ten minutes after a try was called off, what called it off is what it waits for.
    const off = why === 'not-told' || (why === 'soon' && at < timedAfter && lastOff?.head === c.head);
    noteHeld(at, c.head, off && why === 'soon' ? lastOff.why : why, off);
    if (why !== null) return;
    const a = acting();
    if (a?.s !== 'on') return;
    const expected = c.head, begun = now();
    const r = await act(c, { at: begun, timed: a.id, byDay: a.byDay });
    if (r.status === 202) return;
    timedAfter = now() + TIMED_AGAIN_MS;
    log(`heal: ${RESTART} by ${a.byDay ? "the day's yes" : 'the timed yes'} was not begun (${r.status}: ${r.error})`);
    // The checkout was fit at this look's own read a moment ago.
    if (typeof r.why === 'string') calledOff({ yes: a.id, day: a.byDay, from: startCommit, expected, at: begun }, r.why);
  }
  // The restarts a yes brought in, oldest first: { at, from, to }.
  const wentIn = id => ends().filter(l => l.outcome === 'healed' && tapOf(l).yes === id).map(l => ({ at: l.at, from: l.from, to: l.expected }));
  // What they say they are, for the page alone, read once for each of them.
  async function readNews() {
    const y = yes?.current?.() ?? null;
    const went = y === null ? [] : wentIn(y.id);
    if (!went.length) return;
    const from = went[0].from, to = went.at(-1).to, key = `${from}..${to}`;
    if (news?.key === key) return;
    news = { key, updates: [], merges: null };
    try {
      const { merges } = await tools['git:read']('changed', from, to);
      news = { key, updates: await tools['git:read']('updates', from, to), merges };
    } catch { /* the times are there without them */ }
  }
  // The page's part: the yes that is on, or the last one until noon of its morning.
  function nightView(at) {
    const s = yesNow();
    const y = yes?.current?.() ?? null;
    if (y === null || (s === 'off' && !(at < y.until + NIGHT_SHOWN_MS))) return null;
    const went = wentIn(y.id);
    const mineNews = went.length && news?.key === `${went[0].from}..${went.at(-1).to}` ? news : null;
    return {
      id: y.id, on: s !== 'off', at: y.at, until: y.until,
      ended: y.ended === null ? null : { at: y.ended.at, why: y.ended.why },
      waits: s !== 'off' && untold === y.id && due !== null ? whyWords('not-told') : null,
      went: went.map(w => ({ at: w.at, to: shortCommit(w.to) })),
      updates: mineNews?.updates ?? [], merges: mineNews?.merges ?? null
    };
  }
  // The day's part of the page: the yes while it stands, with what went in today and when its
  // hours next turn; or, once something other than his own tap ended it, that and why, until he
  // turns it back on or leaves it off. Null with none, so the page then gets nothing new.
  function dayView(at) {
    if (day === null) return null;
    const s = stateOf(day);
    const y = day.current();
    if (y === null || y.ended?.why === 'owner') return null;
    const turn = dayTurn(at);
    const hours = s === 'on' || s === 'wait';
    const heldWhy = hours && held !== null && held.since !== null ? timedWaitsWords(held.why) : null;
    return {
      id: y.id, on: s !== 'off', hours, next: turn.next, at: y.at,
      ended: y.ended === null ? null : { at: y.ended.at, why: y.ended.why },
      waits: s !== 'off' && untold === y.id && due !== null ? whyWords('not-told') : null,
      // An update that is due and not in: since when it could have gone in, and what it waits
      // for (`off`: the last try was called off for that, and the next is ten minutes on).
      held: heldWhy === null ? null : { since: held.since, why: heldWhy, off: held.off },
      // What went in by itself today, under this yes or one before it.
      went: ends().filter(l => l.outcome === 'healed' && l.at >= turn.from && tapOf(l).why === 'by-day').map(l => ({ at: l.at, to: shortCommit(l.expected) }))
    };
  }
  // Whether the day's yes may be given now: null, 'trouble' while the last update needs a look,
  // or 'unready' while this loop could not act on one.
  // 'going' while an update is on its way: from the moment its card is taken (its line names no
  // yes that is given after it: `carries`) until the new process has checked it.
  const dayMay = () => (day === null ? 'unready' : verifying !== null ? 'going' : !on() ? 'unready' : troubleNow() !== null ? 'trouble' : restarting !== null || (card !== null && card.state !== 'waiting') ? 'going' : null);
  // A yes itself, to the lead: when it was given, and when and why it ended. Offered at each
  // pass for an hour, like the ends below; his events keep each, so none is told twice.
  // What the other yes still lets in, for the line that this one is over.
  function otherOf(from) {
    if (from !== day) return stateOf(day) === 'off' ? {} : { byDay: true };
    const night = nightEnd();
    return night === null ? {} : { night };
  }
  async function tellOne(from) {
    const y = from?.current?.() ?? null;
    if (y === null) return;
    const line = y.ended === null ? { kind: 'open', at: y.at } : { kind: 'shut', at: y.ended.at, why: y.ended.why };
    const key = `${y.id}:${line.kind}`;
    if (told.has(key) || now() - line.at >= TELL_FOR_MS) return;
    let r = null;
    try { r = await tell({ ...line, ref: y.id, ...(from === day ? { day: true } : { until: y.until }), ...(line.kind === 'shut' ? otherOf(from) : {}) }); } catch { r = null; }
    if (['made', 'known', 'refused'].includes(r?.status)) told.add(key);
  }
  async function tellYes() {
    if (!yesesRead) return; // the start may still end one of them, and what is said of one names the other
    await tellOne(yes);
    if (day !== null) await tellOne(day);
  }

  // What a line to the lead says of a restart nobody tapped for: by a yes, and whether the day's.
  const howOf = r => ({ ...(r.yes ? { timed: true } : {}), ...(r.yes && r.day ? { day: true } : {}) });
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
      try { r = await tell({ kind: back ? 'back' : 'trouble', ref: l.ref, tappedAt: tapOf(l).at, at: l.at, from: l.from, to: l.expected, got: l.got ?? null, ...howOf({ yes: tapOf(l).yes, day: tapOf(l).why === 'by-day' }), ...(back ? { page } : { why: l.why }) }); } catch { r = null; }
      if (['made', 'known', 'refused'].includes(r?.status)) told.add(l.ref);
    }
  }
  const tellSoon = () => { tellEnds().then(tellYes).catch(() => {}); };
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
    try { await notify(NOT_IN.includes(why) ? NOT_IN_PAGE : RESTART_PAGE, { priority: 'high', ntfyTitle: NTFY.restartPage }); } catch (err) { log(`heal: the page could not be sent (${err?.code ?? err?.name ?? why})`); }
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
  // `keep`: a restart by a yes that was called off. Its card stays, as it was before, once the line
  // is on file and no yes's file names this update any longer, so that what a tap then writes there
  // comes after. Until then it is taken.
  async function closeRestart(r, outcome, why, at, extra = {}, { paged = true, keep = false } = {}) {
    if (restarting === r) restarting = null;
    if (verifying === r) verifying = null;
    const kept = keep && card?.state === 'restarting' ? card : null;
    if (kept === null && card?.state === 'restarting') card = null;
    // The first trouble ends the timed yes, before anything here can fail. Else this update is
    // over, and no yes's file names it any longer.
    let unnamed = null;
    if (outcome === 'escalated') endYes('trouble');
    else unnamed = witness(null).catch(() => {});
    log(`heal: ${RESTART} ${outcome} (${why})${outcome === 'escalated' && paged ? '; paged' : ''}`);
    const written = await append({
      at, class: CLASS, action: RESTART, tier: outcome === 'escalated' ? 'T3' : 'T2', target: r.target, since: r.since,
      detectedAt: r.detectedAt, outcome, why, ref: r.ref, from: r.from, expected: r.expected, ...extra
    });
    if (kept !== null) {
      await unnamed;
      if (card === kept) Object.assign(kept, { state: 'waiting', timedWhy: why });
    }
    if (outcome !== 'cleared') tellSoon();
    // Called off after he was told that it was happening: that it did not, once.
    else if (r.told) Promise.resolve().then(() => tell({ kind: 'off', ref: r.ref, tappedAt: r.at, at, from: r.from, to: r.expected, why, ...howOf(r) })).catch(() => {});
    if (outcome === 'escalated' && paged) await page(why);
    return written;
  }

  // The restarts begun and not closed, oldest first.
  function openRestarts() {
    const lines = ledger.lines().filter(l => l.class === CLASS && typeof l.ref === 'string');
    const closed = new Set(lines.filter(l => l.outcome !== 'verifying').map(l => l.ref));
    return lines.filter(l => l.outcome === 'verifying' && !closed.has(l.ref));
  }

  // The new process, before it waits for anything: does a restart of this loop explain this start?
  // If none does, a yes that is on is over (Ultron's M2 on §196): a server that came back, was
  // checked and then crashed left no trouble on file. One begun "later" than now means that the
  // clock was set back in between.
  const stands = () => [yes, day].some(y => y?.current?.()?.ended === null);
  // Such a start is trouble for the night's yes; for the day's it is said as what it was: a
  // planned fire drill's return, the Mac starting, or neither (lib/updates-day.mjs, DAY_END_WHY).
  const startWhy = () => { try { const was = startWas(); return DAY_START_WHY.includes(was) ? was : 'start'; } catch { return 'start'; } };
  // The Mac starting is the whole story only for launchd's first run of this job since it was
  // loaded. A later run came after starts that failed, and one launchd can't vouch for is not
  // known to be the first (no answer, no count, or a job that is not this process): neither is
  // said in a reboot's calm words.
  const firstRun = async () => {
    try {
      const raw = await tools['launchctl:print'](self.label);
      return parseLaunchdPid(raw) === self.pid && parseLaunchctlPrint(raw).runs === 1;
    } catch { return false; }
  };
  const taking = []; // what this start still writes of a yes: a witness marked as taken, the day's end after a look at launchd
  const endAtStart = () => {
    endOne(yes, 'trouble');
    const was = startWhy();
    if (was !== 'reboot' || day?.current?.()?.ended !== null) return endOne(day, was);
    taking.push(firstRun().then(first => endOne(day, first ? 'reboot' : 'start')));
  };
  const SECOND_START = 'heal: this server started before since the restart that is being checked (or that can\'t be told), so updates wait for a tap again';
  function yesAtStart() {
    if (!stands()) return;
    const open = openRestarts();
    if (open.length === 0) {
      log('heal: this server was started by no restart of its own (a crash, the Mac, by hand, a fire drill), so updates wait for a tap again');
      endAtStart();
    } else if (open.some(l => l.at - now() > CLOCK_BACK_MS)) endYes('clock');
    else for (const y of [yes, day]) takeAtStart(y, open);
  }
  // A yes outlives an update only as the one the process that began the update had. That process
  // wrote the update's ref and time into the yes's own file (the witness, `going`: act), where
  // the agents' sandbox can't write, and for the day's yes the yes's id into the update's line
  // (`carries`). So a line written into the ledger explains no start, and a file put there while
  // the server ran, which that process never took, is not taken by the next one either. A
  // witness is taken once: the start that finds it taken is the second since that update, which
  // came back and stopped before its check was over.
  function takeAtStart(y, open) {
    const c = y?.current?.() ?? null;
    if (c === null || c.ended !== null) return;
    const l = open.at(-1), g = c.going ?? null;
    if (g === null || g.ref !== l.ref || g.at !== l.at || (y === day && !open.some(o => o.carries === c.id))) {
      log(y === day ? "heal: the day's yes on file is not the one this server had when its update began, so updates wait for a tap by day too" : 'heal: the yes on file is not the one this server had when its update began, so updates wait for a tap again');
      endOne(y, 'file');
    } else if (g.taken) {
      // An update is behind this one: it came back and did not stay up. Trouble for the night's
      // yes; the day's says it as what it was, since the update may yet be checked clean.
      once(SECOND_START);
      endOne(y, y === day ? 'unsteady' : 'trouble');
    } else {
      taking.push(Promise.resolve().then(() => y.mark({ ...g, taken: true })).then(ok => { if (ok !== true) endOne(y, 'unsaved'); }, () => endOne(y, 'unsaved')));
    }
  }
  // The same once this start's commit is known: the open line explains one start only (Ultron's
  // A-L1). The start before this one must be the process that began that restart, so on the commit
  // it was made from. On any other this is a second start since (it came back, and stopped before
  // its check was over), and with none known it can't be told: over, both times. The day's yes
  // says a second start as that (`unsteady`); one that can't be told stays trouble.
  function yesAtSecondStart(before) {
    const open = openRestarts().at(-1);
    if (!stands() || open === undefined) return;
    const last = Array.isArray(before) ? before.at(-1)?.commit : undefined;
    if (typeof open.from === 'string' && last === open.from) return;
    once(SECOND_START);
    endOne(yes, 'trouble');
    endOne(day, typeof open.from === 'string' && typeof last === 'string' ? 'unsteady' : 'trouble');
  }

  // The new process: the restart a tap started, if its line has no closing line yet.
  // Every line it closes as escalated shares one page (L7). One whose closing line can't be
  // written (a full disk) is found open by every later start: then the page owed since the tap
  // is what goes out, once (heal-ledger.mjs). A line from before that has none, and pages each time.
  async function resume() {
    const open = openRestarts();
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
  // A look that could not read the checkout, while an update is known to be due (one waits
  // already, or its card is open): that is what it waits for now, said like any other wait.
  // `head` is the checkout's commit where that much could be read.
  async function unread(at, head = null) {
    const due = held?.head ?? (card?.state === 'waiting' ? card.head : null);
    const to = head ?? due;
    if (due === null || to === declinedHead || spent(to)) return;
    noteHeld(at, to, 'git-unreadable');
    await tellHeld(at);
  }

  // After a tap, a few seconds on: what is being sent first, the precondition once more (L1),
  // the lead's line, then the program. `since` is when this first ran for the tap.
  async function kick(r, since = now()) {
    if (restarting !== r) return;
    // The tap was answered "restarting": say that it didn't, at default priority. By the timed
    // yes nobody was told that it was happening but the lead, so he alone is told that it isn't.
    const sayNot = async why => {
      if (r.yes) timedAfter = now() + TIMED_AGAIN_MS;
      calledOff(r, why, { said: r.told === true });
      if (r.yes) return;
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
    // No attempt was made: a tap's card comes back at the next pass, a yes's stays, so that Update
    // now is there again at once.
    const callOff = async (why, extra = {}) => {
      spentHeads.delete(r.expected);
      if (r.yes) timedAfter = now() + TIMED_AGAIN_MS; // before the card is back, for a look under way
      await closeRestart(r, 'cleared', why, now(), extra, { keep: Boolean(r.yes) });
      await sayNot(why);
    };
    // A message, a file or an answer to a card that is still on its way in: the restart waits
    // for it, and is given up before the send is.
    const again = () => {
      if (now() - since >= SEND_WAIT_MS) return callOff('sending');
      defer(() => kick(r, since).catch(err => log(`heal: the restart failed (${err?.message ?? err})`)), SEND_LOOK_MS);
    };
    if (stillSending()) return again();
    const isLevel = !r.yes || await level(r.expected);
    const co = await readCheckout();
    if (!co || co.head !== r.expected || co.why) return callOff(!co ? 'git-unreadable' : co.why ?? 'moved', co ? { got: co.head } : {});
    if (!isLevel) return callOff('not-level');
    const stop = r.yes ? timedStop(r) : null;
    if (stop !== null) return callOff(stop);
    if (releaseGoing()) return callOff('release');
    if (cardOpen()) return callOff('card-open');
    // One that began during that read: again from the top.
    if (stillSending()) return again();
    // The one line that can reach the lead if nothing comes back. Stored before launchd is
    // asked. It never keeps a tapped restart from happening: the owner is there then. By the timed
    // yes nobody is, and that line is what the lead's own watch starts from, so unless his channel
    // has acknowledged it (his events off, past their cap, failed, no answer in time, or stored
    // and not taken: lib/restart-line.mjs) there is no restart (Ultron's A-M1). It takes seconds,
    // so all of the above is asked once more after it; he is told if it is called off after all,
    // also when the line may still reach him.
    if (r.told !== true) {
      r.told = true;
      let timer = null;
      const answer = await Promise.race([
        Promise.resolve().then(() => tell({ kind: 'going', ref: r.ref, tappedAt: r.at, at: now(), by: r.at + VERIFY_MS, from: r.from, to: r.expected, ...howOf(r) })).catch(() => null),
        new Promise(ok => { timer = defer(() => ok(null), r.yes ? TELL_TAKEN_WAIT_MS : TELL_WAIT_MS); })
      ]);
      clearTimeout(timer);
      if (r.yes) {
        untold = answer?.taken === true ? null : r.yes;
        if (untold !== null) {
          const stored = answer?.status === 'made' || answer?.status === 'known';
          log(`heal: ${RESTART} by ${r.day ? "the day's yes" : 'the timed yes'}: the lead could not be told first (${stored ? 'his channel did not take the line' : typeof answer?.status === 'string' ? answer.status : 'no answer'})`);
          // Any other answer says that he has no such line, so there is nothing to take back.
          if (typeof answer?.status === 'string' && !stored) r.told = false;
          return callOff('not-told');
        }
      }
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
    if (restartsToday(at) >= RESTARTS_PER_DAY) return 'cap-restarts';
    if (t2ActsToday(ledger.lines(), at).length >= PER_DAY) return 'cap-day';
    return null;
  }
  // The restarts of 24 hours, tapped and timed; one that was called off is none.
  const restartsToday = at => t2ActsToday(ledger.lines(), at).filter(l => l.class === CLASS && l.outcome === 'verifying').length;

  // Why a tap made on an older drawing of the card can't count, or null. `shown` is the short
  // commit the page showed. A page from before it was sent names none: its tap counts only while
  // the card has never shown another commit, for then whatever it drew was this one.
  const staleTap = shown => (shown === undefined ? card.moved : shown !== shortCommit(card.head))
    ? `another change came in since this card was drawn, so nothing was updated. The card now shows ${shortCommit(card.head)}${shown === undefined ? '; reload the page, look again, then tap.' : ': look again, then tap.'}` : null;

  // Card pushes, counted by the ledger's `proposed` marks so a restart doesn't reset them (L6).
  function pushWait(at) {
    if (inQuietHours(at)) return 'night';
    const pushes = ledger.lines().filter(l => l.class === CLASS && l.outcome === 'proposed');
    if (pushes.filter(l => at - l.at < HOUR).length >= PUSHES_PER_HOUR) return 'cap';
    if (pushes.filter(l => at - l.at < DAY).length >= PUSHES_PER_DAY) return 'cap';
    return null;
  }

  // A restart onto the card's commit, once whoever asked for it may: `by` a device's name (a tap),
  // or `timed` the id of the yes that counts for it. Takes the card before anything waits.
  async function act(c, { at, by = null, timed = null, byDay = false }) {
    // A second tap, from any device, finds it taken, and a pass during the reads below leaves it
    // alone (loop 2's M1).
    c.state = 'acting';
    const back = () => { if (card === c) c.state = 'waiting'; };

    let co, changed, pid;
    try {
      co = await tools['git:read']('checkout', startCommit);
      if (co.head !== startCommit) changed = await tools['git:read']('changed', startCommit, co.head);
    } catch {
      back();
      return { status: 503, error: "the checkout couldn't be read, so nothing was updated", name: NAME };
    }
    // launchd's own record of the job must name this process (L9). A T0 read.
    try { pid = parseLaunchdPid(await tools['launchctl:print'](target().label)); } catch { pid = null; }
    if (!on()) { back(); return { status: 503, error: `heals are off: ${status().why ?? 'not on'}` }; }
    const head = co.head;
    if (head === startCommit) {
      await closeCard('cleared', 'back-on-start', at);
      return { status: 409, error: 'the checkout is back on the commit this server runs, so no update is needed', name: NAME };
    }
    if (changed.files === 0) {
      await closeCard('cleared', 'no-server-change', at, { expected: head });
      return { status: 409, error: "the new commits change none of the server's files, so no update is needed", name: NAME };
    }
    // What the new commits say they are comes with the next pass, a minute on at most.
    const moved = head !== c.head;
    Object.assign(c, { head, merges: changed.merges, files: changed.files, blockedWhy: co.why ?? null, ...(moved ? { moved: true, updates: [], putInAt: at } : {}) });
    // `why`, for a yes alone: what the checkout was a moment after the look that found it fit.
    const offWhy = why => (timed === null ? {} : { why });
    if (co.why && timed === null) calledOff({ yes: null, from: startCommit, expected: head, at }, co.why);
    if (co.why) { back(); return { status: 409, error: `not updated: ${whyWords(co.why) ?? 'the checkout is not fit to run'}`, name: NAME, ...offWhy(co.why) }; }
    if (moved) { back(); return { status: 409, error: 'it moved: another merge came in since the card was drawn; look again', name: NAME, ...offWhy('moved') }; }
    if (pid !== self.pid) { back(); return { status: 409, error: `not updated: ${whyWords('not-own-pid')}`, name: NAME }; }
    const r = { ref: randomBytes(8).toString('hex'), target: target().id, since: startedAt, detectedAt: c.detectedAt, from: startCommit, expected: head, at, yes: timed, day: timed !== null && byDay };
    // The line first: the new process checks the restart by it. The collectors failing
    // now go in it, so the new process pages only for new failures (L3).
    const owed = await ledger.owePage();
    let failing = [];
    try { failing = names(Array.isArray(failingNow()) ? failingNow() : []); } catch { failing = []; }
    // The day's yes that stands now, whoever began this: the next process takes no other (`carried`).
    let stood = null;
    try { stood = day?.current?.() ?? null; } catch { stood = null; }
    const carries = stood !== null && stood.ended === null ? { carries: stood.id } : {};
    if (!(await append({ ...lineOf('verifying', timed === null ? 'tapped' : r.day ? 'by-day' : 'timed', at), ref: r.ref, from: startCommit, expected: head, merges: changed.merges, by, failing, ...(timed === null ? {} : { yes: timed }), ...carries, ...(owed ? { owed } : {}) }))) {
      back();
      // A disk that keeps no line can't keep a yes to one try a commit either.
      if (timed !== null) endYes('unsaved');
      return { status: 503, error: "the heal ledger couldn't be written, so nothing was updated" };
    }
    // Then the witness beside each yes that stands, before anything is asked of launchd: the next
    // process takes a yes only when its own file names this line.
    await witness({ ref: r.ref, at, taken: false });
    spentHeads.add(head);
    c.state = 'restarting';
    restarting = r;
    defer(() => kick(r).catch(err => log(`heal: the restart failed (${err?.message ?? err})`)), KICK_DELAY_MS);
    log(oneLine(`heal: ${RESTART} ${timed === null ? `tapped by ${by}` : r.day ? "by the day's yes" : 'by the timed yes'}: restarting from ${shortCommit(startCommit)} onto ${shortCommit(head)} in ${KICK_DELAY_MS / 1000} s`));
    return { status: 202, ok: true, name: NAME, action: RESTART, card: CLASS, from: shortCommit(startCommit), to: shortCommit(head), checkBy: at + VERIFY_MS };
  }

  // Whether this server's next start would run other code than it runs now, for a fire drill, whose
  // return is such a start (Ultron's M1 on §191): 'waiting' when the checkout's HEAD differs from
  // the running commit in the server's files, 'none' when not, 'unknown' when that can't be told:
  // no read, or a checkout with changes or off main, where HEAD does not say what would start.
  // Read whether heals are on or not: it only looks.
  let landed = { state: 'unknown', at: -Infinity };
  async function lookLanded() {
    let state = 'unknown';
    try {
      const co = await tools['git:read']('checkout', startCommit);
      if (co.why !== 'dirty-tree' && co.why !== 'not-main') state = co.head === startCommit || (await tools['git:read']('changed', startCommit, co.head)).files === 0 ? 'none' : 'waiting';
    } catch { state = 'unknown'; }
    landed = { state, at: now() };
    return state;
  }

  // The end a yes given now would have, or null while none can be given: only on an open card,
  // in its hours, and never while a restart needs a look.
  function letInUntil(at) {
    if (yes === null || !on() || card === null || card.state !== 'waiting' || !offeredAt(at) || troubleNow() !== null || yesNow() !== 'off') return null;
    return endOf(at);
  }

  return {
    letInUntil: () => letInUntil(now()),
    dayMay,
    // Whether a restart of this server is under way, tapped or timed: from the moment one is taken
    // up (its last looks included) until the new process has checked it, and in a new process from
    // its first moment, before it has read whether it has one to check. A release waits for it.
    going: () => !checked || (card !== null && card.state !== 'waiting'),
    lookLanded,
    landed: () => (now() - landed.at < LANDED_FRESH_MS ? landed.state : 'unknown'),
    // How the first restart that ended after `at` did, tapped or timed: 'healed', 'escalated', or
    // null while none has. For "Tell me when it's done" (lib/tell-when.mjs).
    endSince: at => ends().find(l => l.at > at)?.outcome ?? null,
    // Told of a yes just given or ended: the lead hears of it now, not at the next pass.
    // One given in the seconds before the server goes down for an update gets that update's
    // witness too (the night's: the day's is not given then, dayMay), so it is kept as before.
    yesChanged: () => { if (restarting !== null) witness({ ref: restarting.ref, at: restarting.at, taken: false }).catch(() => {}); tellSoon(); },
    catalogProblem: () => catalogProblem,
    commit: () => startCommit,

    // Once, at start, after the ledger is loaded: this process's commit, then any
    // restart to check. Not awaited by the server (the check waits for the first pass).
    async start() {
      yesAtStart();
      await Promise.all(taking);
      if (git && !catalogProblem) {
        try { startCommit = await tools['git:read']('head'); } catch (err) {
          log(`heal: the checkout's commit could not be read at start (${err?.code ?? err?.name ?? 'error'}); no restart cards in this run`);
        }
      }
      started = true;
      Promise.resolve().then(firstPass).then(r => { passed = true; firstFailed = Array.isArray(r?.failed) ? r.failed : null; }, () => {});
      const before = Promise.resolve().then(() => onCommit(startCommit)).catch(err => log(`starts: this start was not noted (${err?.code ?? err?.name ?? 'error'})`));
      // Nothing goes in by the yes before `checked` is set below.
      if (stands()) yesAtSecondStart(await before);
      yesesRead = true;
      tellYes().catch(() => {});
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
      yesNow();
      stateOf(day);
      tellSoon();
      await tellStopped(now());
      // While a restart is being checked, on() is false (start() hasn't finished).
      if (!on() || restarting || checking) return;
      checking = true;
      try {
        const at = now();
        const co = await readCheckout();
        if (!co) return await unread(at);
        // A tap may have taken the card while git was read (M1 of loop 2).
        if (!on() || (card && card.state !== 'waiting')) return;
        const head = co.head;
        // A look counts towards a yes's two only while the checkout is fit, so once the commit is
        // pushed: one made minutes ago and pushed a moment ago waits its two looks from the push.
        steady = { head, looks: co.why ? 0 : steady.head === head ? steady.looks + 1 : 1 };
        await readNews();
        if (!on() || (card && card.state !== 'waiting')) return;
        if (head === startCommit) {
          due = null;
          held = deaf = null;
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
          return await unread(at, head);
        }
        if (!on() || (card && card.state !== 'waiting')) return;
        if (changed.files === 0) {
          due = null;
          held = deaf = null;
          if (card) await closeCard('cleared', 'no-server-change', at, { expected: head });
          return;
        }
        // Put in when this server first saw it: a commit's own time can be days before. A later
        // merge that leaves the server's files alone doesn't move it.
        if (due?.merges !== changed.merges) due = { merges: changed.merges, at };
        // Parked by his Not now, or tried already: nothing a yes waits to put in.
        if (head === declinedHead || spent(head)) { held = deaf = null; return; }
        // A card opens only for what can be restarted onto now.
        const trouble = troubleNow();
        if (!card && (co.why || trouble !== null)) {
          once(`heal: a restart is due for ${shortCommit(head)}, but no card is offered: ${whyWords(co.why ?? 'trouble')}`);
          // With no card there is nothing to say for what it waits: the day's line and the lead do.
          noteHeld(at, head, co.why ?? 'trouble');
          await tellHeld(at);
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
        // Only a card that can be tapped is pushed, and not past the caps; none while updates go in
        // by themselves.
        const a = acting();
        const missed = a === null && !card.blockedWhy && heldBy() === null ? missedNight(at, head) : null;
        if (a !== null) card.pushWait = a.byDay ? 'by-day' : 'timed';
        else if (missed !== null) {
          // In place of the card's own push, and also when that one went before he let updates in.
          // It is no part of the caps: it answers for a night, so there is one a morning at most.
          await append(lineOf('proposed', 'due', at, { expected: head }));
          Object.assign(card, { announcedAt: at, pushWait: null });
          await pushHeld(missed);
        } else if (card.announcedAt === null && waitSaid?.head === head) {
          // That push named this commit's card and its button: he is not told of it twice.
          Object.assign(card, { announcedAt: waitSaid.at, pushWait: null });
        } else if (card.announcedAt === null && !card.blockedWhy && heldBy() === null) {
          card.pushWait = pushWait(at);
          if (card.pushWait === null && await append(lineOf('proposed', 'due', at, { expected: head }))) {
            card.announcedAt = at;
            try { await notify(restartPush(card.merges), { priority: 'default', ntfyTitle: NTFY.restartCard }); } catch (err) { log(`heal: the card's push failed (${err?.code ?? err?.name ?? 'error'})`); }
          }
        }
        await timedLook(at);
        await tellHeld(at);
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
      if (settings.off.has(RESTART)) return { status: 403, error: 'updates by the card are off in config.json' };
      const stale = staleTap(shown);
      if (stale !== null) return { status: 409, error: stale, name: NAME };
      const capped = tapStop(at);
      if (capped) return { status: 429, error: `not now: ${whyWords(capped)}`, name: NAME };
      const held = heldBy();
      if (held !== null) return { status: 409, error: whyWords(held), name: NAME };
      return act(card, { at, by });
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
      const a = card === null ? null : acting();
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
          // The timed yes: until when one could be given now, or what holds the restart it allows.
          letIn: letInUntil(at),
          timed: a !== null,
          timedWaits: a !== null && card.state === 'waiting' ? timedWaitsWords(card.timedWhy) : null,
          ...(a?.byDay ? { byDay: true } : {}),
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
        night: nightView(at),
        day: dayView(at),
        generatedAt: at
      };
    }
  };
}
