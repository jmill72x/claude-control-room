// Events (Jarvis OS pillar 3, slice 1: "a failed job wakes Jarvis"). An event is a
// short line from `system` in the chat store (kind `event`) that the channel hands to
// the lead's live session. Design: ~/.local/state/jarvis/designs/2026-11-11-jos-pillar3-events.md,
// sections 6 and 7 (Ultron's review and the owner's decisions).
//
// What may make one, and what it may say:
// - The notifier, after acks: only `cron:launchd:*` failures and `service:*` outages,
//   never the lead's own session (`service:session:*`), never an ingested cron and
//   never the needs-you, limit, projection or credits alerts; and the board's size
//   steps (`board:size:*`, board 4a5bcb4d, type `board-size`, source `board`): three
//   whole numbers in fixed words (boardSizeText), once a board day per step, the top
//   step at any hour. Counted toward the 6 an hour and 30 a day like a job failure.
// - The proactive check (lib/proactive.mjs, `proactive`): its hits' typed fields, said by
//   lib/proactive-text.mjs; its idle wake-up (`idle`), and the heads-up that the wake-up
//   has been held a long while by partial sessions reads (`idlePartial`).
// - Somebody at JarvisOS again after two hours or more (lib/here.mjs; `back`): the kind of device, whole
//   hours and two counts in that module's fixed words, which say that it is no message and no OK. Never
//   a time of day or a device's name. Source `presence`, type `heads-up`, at any hour, six a day. The
//   idle wake-up and a card left waiting end with that module's sentence on when one was last touched.
// - The event socket (lib/event-socket.mjs): a typed body from a source on config's
//   allowlist, empty by default.
// - The notifier, once every limit it told full has reset (`limitReset`): one fixed
//   line saying so, and that messages may have come in while he was out. Source
//   `limit`, type `limit-reset`; no count, no time, no message's words.
// - The board's write token (lib/board-token.mjs, routes.mjs; `board`): its token was
//   replaced, its file removed, its file can't be used, or a write was refused for it;
//   and at a start, that the file was removed or written while this server was down.
//   Fixed words with whole numbers and a time; never the token, a header, a route or a
//   path. Each event name is told at most once an hour and 6 times a day, later ones
//   counted into the next, and none counts toward anyone else's caps (boards 3ad5dadb,
//   e5e837ed, be178c63, 01c44f6a).
// - Run B's bundle offer (lib/bundle-due.mjs; `bundleDue`, handed out once by
//   takeBundleDue): an item's opaque id, an owner key on a frozen list and a count, in
//   fixed words. Source `bundle`, type `bundle-due`, a 30-minute life, counted by the
//   bundle ledger and toward no cap here (board 2f194102).
// - A subagent's approval card that has waited 10 minutes (lib/approval-wait.mjs,
//   stuckCards; `cards`): the run's roster name, a fixed tool label, the card's short id,
//   how long, since when and as of when, and which run it is: the row id of the one it can
//   be, or how many it may be. Never the command, its description or any other text of the
//   request. Source `card`, type `heads-up`, once a card and across a restart, at any
//   hour, six an hour and 24 a day of its own; delivered only while that card still waits
//   (board 8057522c).
// - A tapped restart of this server (lib/heal-restart.mjs; `restart`): that it is happening now,
//   and how it ended, in lib/restart-text.mjs's fixed words with commits, times and a count.
//   Never what a commit says of itself. Source `server`, type `heads-up`, each once for a tap
//   and across a restart, at any hour, under caps of its own.
// - A device's own check of the page, started there by a tap (lib/device-checks.mjs;
//   `deviceCheck`): which checks passed and which did not, in lib/device-check-text.mjs's fixed
//   words with whole numbers and versions. Never the device's name or anything a page showed.
//   Source `device`, type `heads-up`, at any hour, under caps of its own.
// - What he tapped on "Try it once" (lib/tried.mjs; `tried`): Worked or Hide for things of a
//   fixed list, by kind of device, in lib/tried-text.mjs's fixed words. The same source and type,
//   under caps of its own; his own words about one go as his chat message, never here.
// - A part of the page that a device could not draw (lib/page-broke.mjs; `pageBroke`): the part, the
//   kinds of device, counts, times, the page build's time, an error's class and messages' numbers, in
//   lib/page-broke-text.mjs's fixed words. Never an error's message, a stack or anything a page showed.
//   The same source and type, under caps of its own.
// - Several taps of one device refused for one reason (lib/taps-refused.mjs; `tapsRefused`): the kind of
//   device, a count, the times and the reason, in lib/taps-refused-text.mjs's fixed words. Never what a
//   card asked. The same source and type, once an hour for a reason.
// - Where a week's approval cards came from (lib/card-week.mjs; `cardWeek`): days, roster names, kinds of
//   step and counts, in that module's fixed words. Never what a card asked. Source `server`, type
//   `heads-up`, one in 24 hours whoever asks.
// - A fire drill of this server (lib/drill.mjs; `drill`): that one starts in a minute, that it
//   was called off, and its result, in lib/drill-text.mjs's fixed words with times, a count and
//   keys of fixed lists. Never a device's name. Source `server`, type `heads-up`, at any hour,
//   under caps of its own; the line that it is about to start is never delivered by a later process.
// - A release started from the page (lib/release-run.mjs; `releaseNews`): that it began, how it
//   ended, or that it is stuck, in lib/release-text.mjs's fixed words with ids and a code of a
//   fixed list. Never a line of the script's own. The same source and type, under caps of its own.
// - "Keep building until the reset" (lib/keep-building.mjs; `keepBuilding`): that the owner turned
//   it on with Face ID, that it ended and why, or that a file not this server's was ended, in that
//   module's fixed words with times, percents and counts. Never a limit's label or a device's
//   name. The same source and type, under caps of its own; each says that it approves nothing.
// - A promise of the lead's that is late (lib/owes.mjs; `owesLate`): its id, when it was said and due,
//   and why it is late, in that module's fixed words. Never its label. The same source and type, under
//   caps of its own.
// The words come from fixed templates with typed fields only. A job is named only by
// config's own `jobs` entry for its label (Ultron's M1, 11-11: a launchd label is a plist
// file name any same-user program can choose); otherwise "a launchd job". A cron's `last`
// words, a label, a log line or any other outside text never go in.
//
// Limits, all enforced here, on the server:
// - Dedupe by alert key while the condition lives (a ledger of its own, data/events.json,
//   separate from the push ledger so neither failing blocks the other).
// - A burst within 60 s of a source's last event is coalesced into one event at the
//   window's end; the candidates of one pass are one event.
// - At most 6 an hour per source and 30 a day in all (rolling). Past that the candidate
//   is held and counted; once the source is under its caps again, one "N held back"
//   summary goes out, which counts toward no cap and never starts another summary.
//   The proactive check's heads-ups have a day cap of their own (8) and count toward
//   neither the 30 nor anyone else's, so they can never push out a job failure or an
//   outage (Ultron's L2, 11-18).
// - Quiet hours 23:00-07:00 (local) hold events that are not failures until 07:00.
//   Slice 1 has only failures; the hook is there for the counted sources.
// - The kill switch, a file (`~/.local/state/jarvis-os/events-off`): while it exists
//   nothing is delivered (checked at delivery), and what would have been made is only
//   counted: at most one "N suppressed" line an hour, stored `off`, never delivered, even
//   after the file goes (Ultron's L5).
// - At delivery an event must be under 2 h old and, if it came from an alert, at least
//   one of its alert keys must still be live (unacked and present at the last pass).
// - A daily triage budget (`takeTriage`), for slice 2's headless runs.
import { readFile, writeFile, rename, unlink, mkdir } from 'node:fs/promises';
import { killFileThere } from './kill-file.mjs';
import { NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR } from './night.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { dirname } from 'node:path';
import { prune as pruneKeys } from './push-alerts.mjs';
import { clockTime } from './chat-socket.mjs';
import { KIND as LIMIT_STEP, WARNING_BODY } from './limit-warnings.mjs';
import { proactiveText, checkHit, checkIdle, idleText, partialText, IDLE } from './proactive-text.mjs';
import { backText, hereWords } from './here.mjs';
import { BUNDLE_SOURCE, BUNDLE_EVENT, checkBundle, bundleText } from './bundle-text.mjs';
import { BOARD_STEPS } from './alerts.mjs';
import { STILL_RUNNING_MS, PI_TOKENS, piFaultOf } from './health.mjs';
import { checkRestart, restartText } from './restart-text.mjs';
import { checkDrill, drillText } from './drill-text.mjs';
import { checkRelease, releaseText } from './release-text.mjs';
import { cardWeekText } from './card-week.mjs';
import { checkKeep, keepText } from './keep-building.mjs';
import { checkLate, lateText } from './owes.mjs';
import { checkReport, reportText } from './device-check-text.mjs';
import { triedText } from './tried-text.mjs';
import { brokeText } from './page-broke-text.mjs';
import { tapsText } from './taps-refused-text.mjs';
import { ROW_ID, TOOL_LABELS, cardId, minutesOf, waitedWords } from './approval-wait.mjs';
import { CHANGE_WORDS, MORE_WORDS, SIGNS_MAX } from './card-line.mjs';
import { PRESSURE_HIGH_SHARE } from '../todos.mjs';

const HOUR = 3600e3, DAY = 24 * HOUR;
export const COALESCE_MS = 60e3;
export const PER_SOURCE_HOURLY = 6;
export const DAILY_TOTAL = 30;
// The proactive check's own day cap, outside DAILY_TOTAL.
export const PROACTIVE_DAILY = 8;
// The idle wake-up (lib/proactive.mjs): at most one in IDLE_GAP_MS and IDLE_DAILY in any
// 24 hours, whoever asks. The check's own spacing (a quarter of an hour after a wake-up
// a run followed, an hour and more after one none did) sits inside these; they are the
// floor if it ever asks more often. Its events count toward neither the heads-ups' 8
// nor the others' 30, under a name of their own in the ledger. 48 a day is one each half
// hour around the clock (nights may be on, 11-20): a day of half-hour runs, each started
// on a wake-up, stays under it (board 638d21d2).
export const IDLE_GAP_MS = IDLE.gapMs;
export const IDLE_DAILY = 48;
export const IDLE_LEDGER = 'proactive-idle';
// The heads-up that the idle wake-up is held by partial sessions reads (lib/proactive.mjs,
// `idlePartial`; Ultron's 12-07 re-read of L1): the check sends one a spell; this is the
// floor whoever asks, one in PARTIAL_GAP_MS. Counted under a name of its own, toward
// neither the heads-ups' 8 nor the others' 30. A `proactive-` name, so no socket source
// can take it (reservedSource): the allowlist is this code, not config.
export const PARTIAL_LEDGER = 'proactive-idle-partial';
export const PARTIAL_GAP_MS = 2 * HOUR;
// Somebody at JarvisOS again (lib/here.mjs, which finds at most one in two hours): six in any 24 hours,
// under a `proactive-` name too, and a short life, since it says that he is there now.
export const BACK_LEDGER = 'proactive-back';
export const BACK_DAILY = 6;
export const BACK_EVENT_TTL_MS = 15 * 60e3;
// A run of refused taps (lib/taps-refused.mjs): one an hour for a reason, each under a `proactive-` name of
// its own, and twelve in any 24 hours for all of them.
export const TAPS_LEDGER = 'proactive-taps-';
export const TAPS_DAILY = 12;
// Where a week's approval cards came from (lib/card-week.mjs, which tells of each week once).
export const CARD_WEEK_LEDGER = 'proactive-card-week';
export const EVENT_TTL_MS = 2 * HOUR;
// An idle wake-up's life (Ultron's L4, 11-19): it says the board sat idle a moment ago,
// and the check sends another later while that still holds, so an old one would only
// tell the lead something that may have stopped being true.
export const IDLE_EVENT_TTL_MS = 15 * 60e3;
// A bundle offer's life (Run B, board 2f194102; lib/bundle-due.mjs): past it the offer
// is held in the bundle ledger and made again later, so an old one is never delivered.
export const BUNDLE_EVENT_TTL_MS = 30 * 60e3;
export const QUIET_START_HOUR = NIGHT_FROM_HOUR;
export const QUIET_END_HOUR = NIGHT_UNTIL_HOUR;
export const TRIAGE_PER_DAY = 10;
export const REF_TTL_MS = DAY;
// How many names one coalesced event lists before "and N more".
export const LIST_MAX = 8;
// Quiet-held candidates kept at most; past this they count as held back (Ultron's L5).
export const QUIET_MAX = 100;
// One "suppressed" line at most this often while the kill switch is on.
export const SUPPRESSED_EVERY_MS = HOUR;

// A source name on the socket's allowlist, and the in-process ones.
export const SOURCE_NAME = /^[a-z][a-z0-9-]{0,31}$/;
export const ALERT_SOURCES = Object.freeze({ launchd: 'job failure', service: 'service outage', limit: 'limit warning', proactive: 'heads-up' });
// The proactive check (lib/proactive.mjs): an in-process source, never a socket name,
// and neither is any name starting `proactive-` (the ledger counts idle wake-ups under
// IDLE_LEDGER, so a socket source of that name would share their hour; Ultron's L3, 11-19).
export const PROACTIVE_SOURCE = 'proactive';
// The board's write token (lib/board-token.mjs; boards 3ad5dadb and e5e837ed): an
// in-process source too. What may be told, each with the name its event carries and is
// counted under in the ledger, so no socket source may be named `board` or `board-`
// anything either.
export const BOARD_SOURCE = 'board';
// Three more since board be178c63 (Ultron's 12-02 B-L1 and B-L4, and board 01c44f6a): a
// file that can't be used has an event of its own, and the two things the token's marker
// finds at a start (the file removed, or written, while this server was down) are told
// under the names of the two they are, in words that say when they were seen, since when
// they happened is not known. And one since board d057ed73 (Ultron's 12-05 L8): the
// marker itself could not be kept while a token is on, told under the broken file's name
// (the token's set-up is what is broken), so the channel needs no name it does not have.
export const BOARD_EVENTS = Object.freeze({
  'token-changed': 'board-token-changed',
  'token-off': 'board-token-off',
  'write-refused': 'board-write-refused',
  'token-broken': 'board-token-broken',
  'token-off-down': 'board-token-off',
  'token-written-down': 'board-token-changed',
  'marker-failed': 'board-token-broken'
});
// Why a write was refused (lib/board-token.mjs, BOARD_REFUSALS' kinds), as the event says
// it, and `port`: a token sent to the TCP port, which takes none (BOARD_TOKEN_ON_TCP). That
// one is refused whatever was asked for, a read or a page included, so an event that counts
// one says "requests" (boardText).
export const BOARD_REASONS = Object.freeze({
  none: 'with no token', wrong: 'with a wrong token', broken: "while the token file can't be used",
  port: 'with a token sent to the TCP port, which takes none'
});
// Each event name at most once in BOARD_GAP_MS and BOARD_DAILY times in any 24 hours.
// The first is told at once; later ones are counted and told as one event once the hour
// is over (at the notifier's next pass), so a loop of refused writes is one event an
// hour, never a flood, and never uses up a job failure's place in the day's 30.
export const BOARD_GAP_MS = HOUR;
export const BOARD_DAILY = 6;
const BOARD_LEDGERS = new Set(Object.values(BOARD_EVENTS));
// The Discord switch (lib/discord-switch-watch.mjs; board bd50bcd2, Retire Discord Phase
// 1, Ultron's 12-15 M7): an in-process source. Each flip the watch sees (either way, and
// a start that finds it on with no record) is one `discord-switch` event; feed lines
// that disagree with the switch's read are one `discord-feed-disagrees`. Fixed words
// with a time and a whole number, never a path or a post's text. Each name is told at
// once, at most DISCORD_HOURLY an hour and DISCORD_DAILY a day, counted under its own
// name; past that the newest is held (one in memory per name, a later one taking its
// place) and told at a later pass, so the lead always hears where the switch stands now.
export const DISCORD_SOURCE = 'discord';
export const DISCORD_EVENTS = Object.freeze({
  on: 'discord-switch',
  off: 'discord-switch',
  'start-on': 'discord-switch',
  'disagree-posting': 'discord-feed-disagrees',
  'disagree-skipping': 'discord-feed-disagrees',
  counted: 'discord-counted'
});
// `counted` (lib/retire.mjs: the alerts of the days after the switch, once) goes out as a heads-up, a
// name the lead's channel already knows.
const DISCORD_COUNTS = Object.freeze(['days', 'alerts', 'sent', 'ntfy', 'held', 'none', 'critical', 'criticalSent', 'criticalNtfy', 'criticalHeld', 'criticalNone', 'again', 'late', 'stops']);
const COUNT_STOPS = 3; // how many of its stops are named with their times
export const DISCORD_HOURLY = 6;
export const DISCORD_DAILY = 24;
const DISCORD_LEDGERS = new Set(Object.values(DISCORD_EVENTS));
// A subagent's approval card left waiting (board 8057522c): an in-process source. Its type
// is `heads-up`, a name the lead's channel already knows, so the source is what tells it
// from the proactive check's. Counted under a name of its own with the hourly cap every
// source has and a day of its own, so a bad night of job failures can't use up its place
// and cards can't use up theirs.
export const CARD_SOURCE = 'card';
export const CARD_LEDGER = 'card-waiting';
export const CARD_HOURLY = PER_SOURCE_HOURLY;
export const CARD_DAILY = 24;
// The Pi's faults (lib/health.mjs, piFaultOf): events of source `service`, held, coalesced and
// counted under a name of their own, so that a Pi that comes and goes uses up neither the other
// services' hour nor the failed jobs' day. No socket source can have a colon in its name.
export const PI_LEDGER = 'service:pi';
export const PI_HOURLY = 3;
export const PI_DAILY = 8;
// A lost disk goes past those caps, so that a count never hides it: one an hour, which is counted
// apart, so that a disk that comes and goes can't flood him either.
export const PI_DISK_LEDGER = 'service:pi-disk';
const ledgerOf = c => (c.source === 'service' && c.fault ? PI_LEDGER : c.source);
const sourceOf = name => (name === PI_LEDGER ? 'service' : name);
// How long a told card is remembered: past the 7 days the chat store keeps one at most.
export const CARD_KEEP_MS = 8 * DAY;
// A tapped restart of this server (lib/heal-restart.mjs): an in-process source, with a type the
// lead's channel already knows, as a card's. Two lines a restart and 16 restarts a day
// (heal.mjs, RESTARTS_PER_DAY) stay under the day's cap; both are only the floor whoever asks.
export const SERVER_SOURCE = 'server';
export const RESTART_LEDGER = 'server-restart';
export const RESTART_HOURLY = 20;
export const RESTART_DAILY = 60;
// A line about trouble (an update that needs a look, or a yes that something other than the owner
// or its hours ended) still goes when those are full: it is the one he must not miss. Its own
// caps, counted in the same ledger, so that a loop of trouble can't flood him either.
export const RESTART_TROUBLE_HOURLY = RESTART_HOURLY + 5;
export const RESTART_TROUBLE_DAILY = RESTART_DAILY + 10;
const aboutTrouble = c => c.kind === 'trouble' || (c.kind === 'shut' && c.why !== 'owner' && c.why !== 'time');
// How long a told restart is remembered: past the hour the loop goes on offering one.
export const RESTART_KEEP_MS = 2 * DAY;
// The line that it is happening now is worth nothing once the next one is due (its `by`).
export const RESTART_GOING_TTL_MS = 10 * 60e3;
// A fire drill of this server (lib/drill.mjs): the same source, counted under a name of its own
// (its first word is `server`, so no other program can post under it). A drill is three lines
// at most and one a day goes dark; the caps are a floor against a page gone wrong.
export const DRILL_LEDGER = 'server-drill';
export const DRILL_HOURLY = 6;
export const DRILL_DAILY = 12;
// A release started from the page (lib/release-run.mjs): the same source, under a name of its
// own. Three starts a day, and what finishes one, are two or three lines each.
export const RELEASE_LEDGER = 'server-release';
export const RELEASE_HOURLY = 12;
export const RELEASE_DAILY = 30;
// "Keep building until the reset" (lib/keep-building.mjs): the same source, under a name of its
// own. One tap a day and its end are two lines; the caps are a floor against a file put back
// again and again.
export const KEEP_LEDGER = 'server-keep';
export const KEEP_HOURLY = 6;
export const KEEP_DAILY = 20;
// A promise of the lead's that is late (lib/owes.mjs): the same source, under a name of its own. Twenty
// can be open and each is told once; held ones are offered again.
export const OWES_LEDGER = 'server-owes';
export const OWES_HOURLY = 6;
export const OWES_DAILY = 20;
// A device's own check of the page (lib/device-checks.mjs): an in-process source, with a type
// the lead's channel already knows. Each is a tap and a minute's wait, so the caps are a floor
// against a page gone wrong; none counts toward anyone else's.
export const DEVICE_SOURCE = 'device';
export const DEVICE_LEDGER = 'device-check';
export const DEVICE_HOURLY = 6;
export const DEVICE_DAILY = 20;
// The taps on "Try it once", gathered (lib/tried.mjs): held ones are offered again. No other
// program can post under it (reservedSource, by its first word).
export const TRIED_LEDGER = 'device-try';
export const TRIED_HOURLY = 6;
export const TRIED_DAILY = 20;
// What a page could not draw (lib/page-broke.mjs): one an hour for a part and a build, held ones
// offered again. The caps are the floor for a build that breaks many parts at once.
export const BROKE_LEDGER = 'device-broke';
export const BROKE_HOURLY = 6;
export const BROKE_DAILY = 20;
// Claude Code's own request ids: five letters, never an l. Any other id a channel relays
// stays out of the words.
const SHORT_CARD_ID = /^[a-km-z]{5}$/;
const reservedSource = name => Object.hasOwn(ALERT_SOURCES, name) || name === PRESENCE_SOURCE || name.startsWith(`${PROACTIVE_SOURCE}-`)
  || name === BOARD_SOURCE || name.startsWith(`${BOARD_SOURCE}-`)
  || name === DISCORD_SOURCE || name.startsWith(`${DISCORD_SOURCE}-`)
  // Run B's (lib/bundle-text.mjs): `bundle-due` is made in this process only, by the one
  // caller server.mjs hands the maker to (takeBundleDue, below).
  || name === BUNDLE_SOURCE || name.startsWith(`${BUNDLE_SOURCE}-`)
  || name === CARD_SOURCE || name.startsWith(`${CARD_SOURCE}-`)
  || name === SERVER_SOURCE || name.startsWith(`${SERVER_SOURCE}-`)
  || name === DEVICE_SOURCE || name.startsWith(`${DEVICE_SOURCE}-`);
// For the socket's post (below) and the tests.
export const isReservedSource = name => typeof name !== 'string' || reservedSource(name);
// What a limit warning's event says when its words are not in the fixed shape.
export const LIMIT_WORDS = 'a limit warning';
// The "limit reset" event's words: fixed, and a fact, not an instruction (an event is
// data to the lead; Ultron's 11-20 M1): the lead's own style says what to do on it. The
// jarvis repo's answer watch sends its own `answer-watch` event, with a count, when a
// message of the owner's went unanswered; this one goes after every reset that
// followed a full line, whether or not anything waits, and names nothing.
export const RESET_WORDS = 'Limit reset: Jarvis is back under the Claude limit; messages may have come in while he was at the limit.';
// Presence (lib/shortcut-routes.mjs): what a paired Shortcut may report, each a fixed
// word. The Shortcut sends the name alone; no text of its own ever reaches an event.
export const PRESENCE_SOURCE = 'presence';
export const PRESENCE_EVENTS = Object.freeze({ 'arrived-home': 'arrived home' });
// A name that may appear in an event's words: plain ASCII, one short line.
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._()'-]{0,59}$/;
const SAFE_REF = /^[A-Za-z0-9_-]{1,64}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const safeName = v => (typeof v === 'string' && SAFE_NAME.test(v.trim()) ? v.trim() : null);

// An alert key as it may leave this process: a short hash, never the key (which holds
// the label as launchd read it).
export const keyHash = key => createHash('sha256').update(String(key)).digest('hex').slice(0, 16);

export const isQuiet = (at, start = QUIET_START_HOUR, end = QUIET_END_HOUR) => {
  const h = new Date(at).getHours();
  return start > end ? (h >= start || h < end) : (h >= start && h < end);
};

// ---- the templates ----

// A job's name in an event: config's own entry for the label (never an inherited
// property: 'constructor' is no job), when it is a plain name; else nothing, and the
// caller says "a launchd job". The label itself is never used.
export function jobName(label, { jobNames = {} } = {}) {
  if (typeof label !== 'string' || !isObject(jobNames) || !Object.hasOwn(jobNames, label)) return null;
  const entry = jobNames[label];
  return isObject(entry) && Object.hasOwn(entry, 'name') ? safeName(entry.name) : null;
}

// A job whose run has gone on past the watch's two hours (lib/health.mjs, STILL_RUNNING_MS) didn't
// fail: its exit code is the run before's, so it is not said.
const LONG_RUN = `still running after ${STILL_RUNNING_MS / HOUR} h`;
const jobPart = c => `${c.subject ?? 'a launchd job'}${c.stillRunning === true ? ` (${LONG_RUN})` : Number.isInteger(c.exit) ? ` (exit ${c.exit})` : ''} at ${clockTime(c.since)}`;
// The Pi's fault in that table's own words (health.mjs, PI_TOKENS), or null for any other service.
const piWords = (c, field) => (typeof c.fault === 'string' && Object.hasOwn(PI_TOKENS, c.fault) ? PI_TOKENS[c.fault][field] ?? null : null);
const servicePart = c => `${c.subject ?? 'a service'} since ${clockTime(c.since)}`;
// Its faults keep their start across a restart, so one can be days old when it is told: then with its day.
const piSince = (c, now) => `since ${clockTime(c.since)}${now - c.since >= DAY ? ` on ${localDay(c.since)}` : ''}`;
const presencePart = c => `${PRESENCE_EVENTS[c.what] ?? 'a report'} at ${clockTime(c.since)} (from ${c.subject ? `the Shortcut key ${c.subject}` : 'a Shortcut key'})`;

const listed = (items, part) => {
  const shown = items.slice(0, LIST_MAX).map(part);
  const more = items.length - shown.length;
  return shown.join('; ') + (more > 0 ? `; and ${more} more` : '');
};

// The words for one event made of one or more candidates of one source.
export function eventText(source, items, { title = null, now = Date.now() } = {}) {
  const n = items.length;
  if (source === 'launchd') {
    if (n === 1) {
      const c = items[0];
      if (c.stillRunning === true) return `Job ${c.subject ?? 'a launchd job'} is ${LONG_RUN}, at ${clockTime(c.since)}`;
      return `Job ${c.subject ?? 'a launchd job'} failed${Number.isInteger(c.exit) ? ` (exit ${c.exit})` : ''} at ${clockTime(c.since)}`;
    }
    return `${n} jobs ${items.some(c => c.stillRunning === true) ? 'failed or are still running' : 'failed'}: ${listed(items, jobPart)}`;
  }
  if (source === 'service') {
    const name = items[0].subject ?? 'a service';
    // One Pi (health.mjs takes no second), so several of its faults are of one service.
    if (items.every(c => piWords(c, 'alert'))) {
      if (n === 1) return `Service ${name} ${piWords(items[0], 'alert')}, ${piSince(items[0], now)}`;
      return `Service ${name} has ${n} faults: ${listed(items, c => `${piWords(c, 'label')} ${piSince(c, now)}`)}`;
    }
    if (n === 1) return `Service ${name} is down since ${clockTime(items[0].since)}`;
    return `${n} services are down: ${listed(items, servicePart)}`;
  }
  // A limit warning's own line (lib/limit-warnings.mjs), checked on the way in and
  // again here: a candidate held overnight comes back from the ledger's file.
  // The reset's own fixed line (`reset`, set only by limitReset below).
  if (source === 'limit') return listed(items, c => (c.reset === true ? RESET_WORDS : typeof c.words === 'string' && WARNING_BODY.test(c.words) ? c.words : LIMIT_WORDS));
  // The proactive check's hits (lib/proactive-text.mjs): typed fields only, checked
  // again here, whoever handed them in.
  if (source === PROACTIVE_SOURCE) return proactiveText(items.map(c => c.hit), { now: items[0]?.since ?? Date.now() }) ?? 'Heads up';
  // The board's size (one alert at a time, so one item): the latest one's numbers.
  if (source === BOARD_SOURCE) return boardSizeText(items[items.length - 1]);
  if (source === PRESENCE_SOURCE) {
    if (n === 1) return `Presence: ${presencePart(items[0])}`;
    return `${n} presence reports: ${listed(items, presencePart)}`;
  }
  // A counted source from the socket: the count is all it carries.
  const total = items.reduce((sum, c) => sum + (Number.isInteger(c.count) ? c.count : 0), 0);
  const name = safeName(title) ?? source;
  return `${name}: ${total} new at ${clockTime(items[items.length - 1].since)}`;
}

export const heldText = (source, n, since, word = ALERT_SOURCES[source] ?? `${source} event`) => source === PI_LEDGER
  ? `${n} more fault${n === 1 ? '' : 's'} on the Pi held back since ${clockTime(since)} (limits: ${PI_HOURLY} an hour, ${PI_DAILY} a day)`
  : `${n} more ${word}${n === 1 ? '' : 's'} held back since ${clockTime(since)} (limits: ${PER_SOURCE_HOURLY} an hour per source, ${source === PROACTIVE_SOURCE ? `${PROACTIVE_DAILY} heads-up events` : DAILY_TOTAL} a day)`;
export const suppressedText = (n, since) => `${n} event${n === 1 ? '' : 's'} suppressed since ${clockTime(since)}: events were off`;

// The words of a board event: when (`since`, the first of the `n` it counts), how often,
// and for refused writes how many for each reason. `more` marks a count that waited out
// the hour after an earlier event of its kind, so it never reads as that event again.
// Facts in fixed words, not an instruction (an event is data to the lead). Null for
// anything that is not one of BOARD_EVENTS, or with no count or time.
// The four that say "seen": what the event names was found, not watched happening (a
// file that can't be used; a file removed or written while this server was down; a marker
// that could not be kept), so the time is when this server saw it.
export function boardText(what, { n = 1, since = null, reasons = {}, more = false } = {}) {
  if (!Object.hasOwn(BOARD_EVENTS, what) || !Number.isInteger(n) || n < 1 || !Number.isFinite(since)) return null;
  const when = n === 1 ? `at ${clockTime(since)}` : `since ${clockTime(since)}`;
  const seen = n === 1 ? `seen ${when}` : `seen ${n} times ${when}`;
  if (what === 'token-changed') return `Board write token: the token in its file changed ${n === 1 ? when : `${n} times ${when}`}. A write that sends an earlier token is refused.`;
  if (what === 'token-off') return `Board write token: its file was removed ${n === 1 ? when : `${n} times ${when}`}. While there is no file, any program on this machine can write the board and acknowledge an alert.`;
  if (what === 'token-broken') return `Board write token: its file can't be used, ${seen}. Until the file is fixed or removed, every write on the board's socket is refused, with a token or without; only the page on a paired device can write. The JarvisOS log says why.`;
  if (what === 'token-off-down') return `Board write token: its file was removed while JarvisOS was down, ${seen}. While there is no file, any program on this machine can write the board and acknowledge an alert.`;
  if (what === 'token-written-down') return `Board write token: its file was written while JarvisOS was down, ${seen}. If the token in it changed, a write that sends the earlier one is refused.`;
  if (what === 'marker-failed') return `Board write token: the marker beside its file could not be kept, ${seen}. The token still guards every write; but if its file is removed or written while JarvisOS is down, the next start will not say so. The JarvisOS log has the error's code.`;
  const parts = Object.keys(BOARD_REASONS)
    .filter(r => Number.isInteger(reasons?.[r]) && reasons[r] > 0)
    .map(r => `${reasons[r]} ${BOARD_REASONS[r]}`);
  // One refused for a token at the port need not be a write, or for the board, and the log
  // says "another route" for any but the four write routes, so it doesn't name each.
  const [kind, to, log] = Number.isInteger(reasons?.port) && reasons.port > 0 ? ['request', '', 'has the details'] : ['write', ' to the board or the acks', 'names each route'];
  return `Board write token: ${n}${more === true ? ' more' : ''} ${kind}${n === 1 ? '' : 's'}${to} refused ${when}${parts.length ? ` (${parts.join(', ')})` : ''}. The JarvisOS log ${log}.`;
}

// ---- the board's size (board 4a5bcb4d) ----

// The typed fields of a board size alert (lib/alerts.mjs): its step, whole percent, and
// the save body and limit in KB, each a whole number in range; null for anything else.
const wholeIn = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
// The Discord switch's fields as an event may carry them: `since` (when this server first
// saw the switch in its state, ms) always; `n` (how many feed posts disagree, a whole
// number of at least 1) for the two disagree kinds only. Null for anything else.
export function checkDiscord(what, fields) {
  if (!Object.hasOwn(DISCORD_EVENTS, what) || !isObject(fields) || !Number.isFinite(fields.since)) return null;
  if (what === 'counted') {
    if (typeof fields.whole !== 'boolean' || !DISCORD_COUNTS.every(k => Number.isInteger(fields[k]) && fields[k] >= 0)) return null;
    if (typeof fields.other !== 'boolean' || !Array.isArray(fields.gaps) || !fields.gaps.every(g => isObject(g) && Number.isFinite(g.from) && Number.isFinite(g.to))) return null;
    return { since: fields.since, whole: fields.whole, other: fields.other, gaps: fields.gaps.slice(0, COUNT_STOPS).map(({ from, to }) => ({ from, to })), ...Object.fromEntries(DISCORD_COUNTS.map(k => [k, Math.min(fields[k], COUNT_MAX)])) };
  }
  const disagree = DISCORD_EVENTS[what] === DISCORD_EVENTS['disagree-posting'];
  if (!disagree) return { since: fields.since };
  if (!Number.isInteger(fields.n) || fields.n < 1) return null;
  return { since: fields.since, n: Math.min(fields.n, COUNT_MAX) };
}

// Why the count of the alerts is not whole: its stops with their times, and whatever else.
const dayClock = at => { const d = new Date(at), two = n => String(n).padStart(2, '0'); return `${two(d.getMonth() + 1)}-${two(d.getDate())} ${clockTime(at)}`; };
function notWhole({ gaps, stops, other }) {
  const why = [];
  if (gaps.length > 0) why.push(`It did not run from ${gaps.map(g => `${dayClock(g.from)} to ${dayClock(g.to)}`).join(', from ')}${stops > gaps.length ? `, and ${stops - gaps.length} more time${stops - gaps.length === 1 ? '' : 's'}` : ''}.`);
  if (other || gaps.length === 0) why.push(gaps.length === 0 ? 'What it missed, and when, is not known.' : 'It is not complete for another reason too.');
  return `The count is not complete, so there may have been more. ${why.join(' ')}`;
}

// The words of a Discord switch event: facts in fixed words, not an instruction (an
// event is data to the lead). `changes` counts the flips folded into one held event,
// the first of them at `firstAt`. Null for anything checkDiscord refuses.
export function discordText(what, fields, { changes = 1, firstAt = null } = {}) {
  const f = checkDiscord(what, fields);
  if (f === null) return null;
  const t = clockTime(f.since);
  if (what === 'counted') return `Alerts since Discord went off ${f.days} days ago: ${f.alerts}. Sent to a device: ${f.sent}. By ntfy alone: ${f.ntfy}. ${f.late > 0 ? `Of these, sent more than an hour late: ${f.late}. ` : ''}Not sent to a device, held by a push limit: ${f.held}. Taken by no device: ${f.none}. Critical: ${f.critical}, of which sent to a device: ${f.criticalSent}, by ntfy alone: ${f.criticalNtfy}, held by a push limit: ${f.criticalHeld}, taken by no device: ${f.criticalNone}. A script's own ntfy is not counted here. Repeats of alerts nobody had opened: ${f.again}. Sent means that a push service took it, not that it was seen, and nothing was counted while JarvisOS was down.${f.whole ? '' : ` ${notWhole(f)}`} The card on the Overview is gone now.`;
  const posts = n => `${n} feed post${n === 1 ? '' : 's'}`;
  if (what === 'disagree-posting') return `Discord switch: Discord reads switched off since ${t} (the discord-feeds-off file), but ${posts(f.n)} since then went to Discord all the same; the poster may not be reading the switch. The JarvisOS log has the line.`;
  if (what === 'disagree-skipping') return `Discord switch: Discord reads on since ${t} (no discord-feeds-off file), but ${posts(f.n)} since then were kept from Discord as if it were switched off. The JarvisOS log has the line.`;
  const folded = Number.isInteger(changes) && changes > 1 && Number.isFinite(firstAt)
    ? ` It changed ${changes} times since ${clockTime(firstAt)}; this is where it stands now.` : '';
  if (what === 'on') return `Discord switch: Discord is switched off (the discord-feeds-off file is in the JarvisOS state folder), first seen by the JarvisOS server at ${t}. Posts stay in the Feed tab, and the server's alerts go to the paired devices.${folded}`;
  if (what === 'off') return `Discord switch: Discord is switched back on (the discord-feeds-off file is gone), first seen by the JarvisOS server at ${t}. Posts and alerts go to Discord again.${folded}`;
  return `Discord switch: the JarvisOS server started at ${t} with Discord switched off (the discord-feeds-off file is in the JarvisOS state folder) and no record of when that began. Posts stay in the Feed tab.${folded}`;
}

// A stuck card (lib/approval-wait.mjs, stuckCards) as an event may carry it: `key`, the
// card's hash (its request id with its relay time, since an id can come round again); `id`,
// only in Claude Code's own shape; `run`, a plain name; `tool`, one of the fixed labels;
// `since`; `runs`, how many runs it may be, or null; `row`, the one run's live row id (16
// hex), only when `runs` is 1. Null for anything else.
export function checkCard(c, at) {
  if (!isObject(c) || typeof c.card !== 'string' || c.card === '' || !Number.isFinite(c.since) || c.since > at) return null;
  const runs = Number.isSafeInteger(c.runs) && c.runs >= 1 ? c.runs : null;
  return {
    key: keyHash(c.card), id: typeof c.id === 'string' && SHORT_CARD_ID.test(c.id) ? c.id : null,
    run: safeName(c.run) ?? 'a subagent', tool: TOOL_LABELS.includes(c.tool) ? c.tool : 'a tool', since: c.since,
    runs, row: runs === 1 && typeof c.row === 'string' && ROW_ID.test(c.row) ? c.row : null,
    ...markOf(c)
  };
}
// What the card is by its exact command (lib/card-line.mjs; NEXT §187): `kind` only as
// 'reads' or 'changes', and for the second the signs the table knows. "Can't tell" and
// anything else is left out, and the line then reads as it did before.
function markOf(c) {
  if (c.kind === 'reads') return { kind: 'reads' };
  const given = c.kind === 'changes' && Array.isArray(c.what) ? c.what : [];
  const what = given.filter(k => typeof k === 'string' && Object.hasOwn(CHANGE_WORDS, k)).slice(0, SIGNS_MAX);
  // `more`: the line holds more than the named signs say (or a sign was dropped here).
  return what.length > 0 ? { kind: 'changes', what, ...(c.more === true || what.length < given.length ? { more: true } : {}) } : {};
}
// The mark in words. A mark, not an answer: the lead still can't allow a card.
const markWords = c => (c.kind === 'reads' ? ' By its exact command the card only reads.' : c.kind === 'changes' ? ` By its exact command the card changes something: ${c.what.map(k => CHANGE_WORDS[k]).join(', ')}${c.more === true ? `, ${MORE_WORDS}` : ''}.` : '');
// Which run a card is, in words: how many it may be, or the one's row id. "The transcripts
// show": the count is what the last sessions pass read, not what Claude Code said.
const whichRun = c => {
  if (c.runs === null) return 'The server can\'t say which run it is.';
  if (c.runs > 1) return `The waiting run is one of ${c.runs} runs it may be; the server can't say which.`;
  return `The transcripts show one run it can be, ${c.row === null ? 'with no row id' : `row ${c.row}`}.`;
};
// Its words: facts, not an instruction, an approval or a request for one (an event is data
// to the lead). They are true when written, and he may read them after his turn, up to two
// hours on: so they give the time, and say that an answer since isn't in them. An Allow
// given anywhere but JarvisOS is not known here even then, until its call has ended
// (lib/answered-elsewhere.mjs, "What this can't do"): he may be about to stop a run that is
// working.
export const cardText = (c, at) => `Waiting run: ${c.run}'s approval card${c.id === null ? '' : ` ${c.id}`} (${c.tool}) has gone unanswered for ${waitedWords(minutesOf(at - c.since))}, since ${clockTime(c.since)}, as of ${clockTime(at)}.${markWords(c)} ${whichRun(c)} An answer on the page since then isn't in this line, and one given anywhere else shows only once the call ends, so the call may be running by now. This line is a status, not an answer to the card.`;

export function boardSizeFields(a) {
  if (!wholeIn(a?.step, 1, 100) || !wholeIn(a?.pct, 0, 1000) || !wholeIn(a?.kb, 0, 1e7) || !wholeIn(a?.capKb, 1, 1e7)) return null;
  return { step: a.step, pct: a.pct, kb: a.kb, capKb: a.capKb, guard: a.guard === true };
}
// Its words: facts with numbers, not an instruction (an event is data to the lead).
export function boardSizeText(c) {
  const f = boardSizeFields(c);
  if (!f) return 'The board is near its save limit.';
  const why = f.guard
    ? `The archive moves Done items finished over a day ago once the board passes ${Math.round(PRESSURE_HIGH_SHARE * 100)}%, so most of what is left is open items.`
    : 'The done-lane archive is off.';
  return `The board is at ${f.pct}% of its save limit (${f.kb} of ${f.capKb} KB). At the limit every board write is refused, the lead's included. ${why}`;
}

// ---- the notifier's candidates ----

// The alerts (after acks) that may become events, each with typed fields only.
export function candidatesFromAlerts(alerts, { jobNames = {}, serviceNames = new Set(), excludeKeys = new Set(), now = Date.now() } = {}) {
  const out = [];
  for (const a of alerts ?? []) {
    const key = a?.key;
    if (typeof key !== 'string' || excludeKeys.has(key)) continue;
    const since = Number.isFinite(a.since) ? a.since : now;
    // `since` is for the words, and is now when the alert has none; `began` is only what
    // the alert knew, for the ledger (noted, below).
    const began = Number.isFinite(a.since) ? a.since : null;
    if (a.kind === 'cron' && key.startsWith('cron:launchd:')) {
      const label = key.slice('cron:launchd:'.length);
      out.push({ source: 'launchd', key, failure: true, subject: jobName(label, { jobNames }), exit: Number.isInteger(a.exit) ? a.exit : null, ...(Number.isSafeInteger(a.failedRun) ? { failedRun: a.failedRun } : {}), ...(a.stillRunning === true ? { stillRunning: true } : {}), since, began });
    } else if (a.kind === 'service' && key.startsWith('service:') && !key.startsWith('service:session:')) {
      // `service:<kind>:<name>` (lib/health.mjs): the name only when config lists it.
      // The Pi's has its fault after that, a word of a fixed list (health.mjs, piFaultOf).
      const pi = piFaultOf(key);
      const name = pi ? pi.name : key.split(':').slice(2).join(':');
      out.push({ source: 'service', key, failure: true, subject: serviceNames.has(name) ? safeName(name) : null, ...(pi ? { fault: pi.fault } : {}), since, began });
    } else if (a.kind === LIMIT_STEP && key.startsWith(`${LIMIT_STEP}:`) && typeof a.text === 'string' && WARNING_BODY.test(a.text)) {
      // A limit warning (lib/limit-warnings.mjs): not a failure, so quiet hours hold
      // it. Its words are numbers in a fixed shape; a line in any other shape makes
      // no event. `until` is its window's reset: past it, a held one is dropped. The
      // full line ("Jarvis is at the session limit…") is not in that shape, so it makes
      // none: the lead is the one at the limit, and the reset's event follows it.
      out.push({ source: 'limit', key, failure: false, words: a.text, until: Number.isFinite(a.resetsAt) ? a.resetsAt : null, since });
    } else if (a.kind === 'board' && key.startsWith('board:size:') && boardSizeFields(a)) {
      // The board's size step (lib/alerts.mjs; board 4a5bcb4d): three whole numbers, said
      // in fixed words (boardSizeText). The top step goes out at any hour (`immediate`):
      // past the limit every board write fails. `covers` are the lower steps of its day,
      // recorded with it so a fall back to one is not told again that day.
      const f = boardSizeFields(a);
      out.push({ source: BOARD_SOURCE, key, failure: false, immediate: f.step >= BOARD_STEPS[BOARD_STEPS.length - 1], ...f, covers: (Array.isArray(a.covers) ? a.covers : []).filter(k => typeof k === 'string' && k.startsWith('board:size:')), since });
    }
  }
  return out;
}

// ---- the socket's sources (config `events.sources`) ----

// config.events = { sources: { "<name>": { "title": "NAS drop", "failure": false } },
//                   excludeKeys: ["service:launchd:X"], triagePerDay: 10 }
export function readEventsConfig(config) {
  const problems = [];
  const out = { sources: new Map(), excludeKeys: new Set(), triagePerDay: TRIAGE_PER_DAY, problems };
  const raw = config?.events;
  if (raw === undefined || raw === null) return out;
  if (!isObject(raw)) { problems.push('events is not an object'); return out; }
  if (raw.sources !== undefined && !isObject(raw.sources)) problems.push('events.sources is not an object');
  for (const [name, s] of Object.entries(isObject(raw.sources) ? raw.sources : {})) {
    if (!SOURCE_NAME.test(name) || reservedSource(name)) { problems.push(`events.sources: ${JSON.stringify(name)} is not a source name (a-z, 0-9 and -, not launchd, service, limit, proactive, proactive-anything, board, board-anything, bundle, bundle-anything, card, card-anything, discord, discord-anything, server, server-anything, device, device-anything or presence)`); continue; }
    const title = safeName(s?.title);
    if (!title) { problems.push(`events.sources.${name}: title must be a plain name of at most 60 characters`); continue; }
    out.sources.set(name, { title, failure: s.failure === true });
  }
  if (raw.excludeKeys !== undefined) {
    if (!Array.isArray(raw.excludeKeys)) problems.push('events.excludeKeys is not a list');
    else for (const k of raw.excludeKeys) if (typeof k === 'string' && k) out.excludeKeys.add(k);
  }
  if (raw.triagePerDay !== undefined) {
    if (Number.isInteger(raw.triagePerDay) && raw.triagePerDay >= 0 && raw.triagePerDay <= 200) out.triagePerDay = raw.triagePerDay;
    else problems.push('events.triagePerDay must be a whole number from 0 to 200');
  }
  return out;
}

// What a socket body must be: `{ source, count, ref? }` and nothing else.
export const EVENT_FIELDS = new Set(['source', 'count', 'ref']);
export const COUNT_MAX = 10000;
export function checkEventBody(body, sources) {
  if (!isObject(body)) return { ok: false, status: 400, error: 'the body must be an object' };
  for (const k of Object.keys(body)) if (!EVENT_FIELDS.has(k)) return { ok: false, status: 400, error: 'the body may hold only source, count and ref' };
  if (typeof body.source !== 'string' || !SOURCE_NAME.test(body.source) || !sources.has(body.source)) return { ok: false, status: 403, error: 'not a source on the allowlist' };
  if (!Number.isInteger(body.count) || body.count < 1 || body.count > COUNT_MAX) return { ok: false, status: 400, error: `count must be a whole number from 1 to ${COUNT_MAX}` };
  if (body.ref !== undefined && (typeof body.ref !== 'string' || !SAFE_REF.test(body.ref))) return { ok: false, status: 400, error: 'ref must be an opaque id (letters, digits, _ and -, at most 64)' };
  return { ok: true, source: body.source, count: body.count, ref: body.ref ?? null };
}

// ---- the ledger and the limiter ----

const emptyLedger = () => ({ v: 1, keys: {}, refs: {}, cards: {}, restarts: {}, made: [], held: {}, quiet: [], quietOver: {}, suppressed: { n: 0, since: null, lineAt: null }, triage: { day: null, used: 0 } });

// One candidate's entry under its alert's key: when it went in, and of the failure the event
// tells of, when it began (`began`), a job's exit code and which run it was (each only when the
// alert knew it), so a later failure under the same key can be told from this one
// (lib/findings.mjs). Written once a red spell.
const failureFields = v => ({ ...(Number.isInteger(v.exit) ? { exit: v.exit } : {}), ...(Number.isSafeInteger(v.failedRun) ? { failedRun: v.failedRun } : {}) });
const noted = (c, at) => ({ at, ...(Number.isFinite(c.began) ? { since: c.began } : {}), ...failureFields(c) });

function cleanLedger(raw) {
  const l = emptyLedger();
  if (!isObject(raw)) return l;
  if (isObject(raw.keys)) for (const [k, v] of Object.entries(raw.keys)) if (Number.isFinite(v?.at)) l.keys[k] = { at: v.at, ...(Number.isFinite(v.since) ? { since: v.since } : {}), ...failureFields(v) };
  if (isObject(raw.refs)) for (const [k, v] of Object.entries(raw.refs)) if (Number.isFinite(v)) l.refs[k] = v;
  if (isObject(raw.cards)) for (const [k, v] of Object.entries(raw.cards)) if (Number.isFinite(v)) l.cards[k] = v;
  if (isObject(raw.restarts)) for (const [k, v] of Object.entries(raw.restarts)) if (Number.isFinite(v)) l.restarts[k] = v;
  if (Array.isArray(raw.made)) l.made = raw.made.filter(e => isObject(e) && typeof e.source === 'string' && Number.isFinite(e.at)).map(e => ({ source: e.source, at: e.at }));
  if (isObject(raw.held)) for (const [s, h] of Object.entries(raw.held)) if (Number.isInteger(h?.n) && h.n > 0 && Number.isFinite(h.since)) l.held[s] = { n: h.n, since: h.since };
  if (Array.isArray(raw.quiet)) l.quiet = raw.quiet.filter(c => isObject(c) && typeof c.source === 'string').slice(0, QUIET_MAX);
  if (isObject(raw.quietOver)) for (const [s, h] of Object.entries(raw.quietOver)) if (Number.isInteger(h?.n) && h.n > 0 && Number.isFinite(h.since)) l.quietOver[s] = { n: h.n, since: h.since };
  if (isObject(raw.suppressed) && Number.isInteger(raw.suppressed.n) && raw.suppressed.n >= 0) {
    l.suppressed = { n: raw.suppressed.n, since: Number.isFinite(raw.suppressed.since) ? raw.suppressed.since : null, lineAt: Number.isFinite(raw.suppressed.lineAt) ? raw.suppressed.lineAt : null };
  }
  if (isObject(raw.triage) && Number.isInteger(raw.triage.used)) l.triage = { day: typeof raw.triage.day === 'string' ? raw.triage.day : null, used: raw.triage.used };
  return l;
}

const localDay = at => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function createEvents({
  store,
  ledgerPath,
  killSwitchPath,
  sources = new Map(),
  triagePerDay = TRIAGE_PER_DAY,
  clock = () => Date.now(),
  log = console.log,
  // What is known of the last touch on an iPhone or iPad (lib/here.mjs, said), or null.
  here = () => null,
  setTimer = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  // A dangling link counts as there (lib/kill-file.mjs; board e6477a55). No path, no switch
  // (an empty one reads as "no such file").
  killed = () => typeof killSwitchPath === 'string' && killFileThere(killSwitchPath)
}) {
  const bornAt = clock();
  let ledger = emptyLedger();
  const lastAt = new Map();      // source -> when its last event was made (this run)
  const pending = new Map();     // source -> { items, timer } waiting out a coalesce window
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };

  async function save() {
    if (!ledgerPath) return;
    const tmp = `${ledgerPath}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
    try {
      await mkdir(dirname(ledgerPath), { recursive: true });
      await writeFile(tmp, JSON.stringify(ledger, null, 2), { mode: 0o600, flag: 'wx' });
      await rename(tmp, ledgerPath);
    } catch (err) {
      await unlink(tmp).catch(() => {});
      // The ledger in memory stands; the next pass writes it again.
      log(`events: the ledger was not saved (${err?.code ?? err?.message ?? err})`);
    }
  }

  async function load() {
    if (!ledgerPath) return ledger;
    try { ledger = cleanLedger(JSON.parse(await readFile(ledgerPath, 'utf8'))); } catch (err) {
      if (err?.code !== 'ENOENT') log('events: the ledger could not be read; starting from an empty one');
      ledger = emptyLedger();
    }
    return ledger;
  }

  const trimMade = at => { ledger.made = ledger.made.filter(e => at - e.at < DAY); };
  // The day's count: the proactive check's own, or everyone else's (L2).
  const capped = (source, at) => {
    trimMade(at);
    const hour = ledger.made.filter(e => e.source === source && at - e.at < HOUR).length;
    if (source === PI_DISK_LEDGER) return hour >= 1;
    if (source === PI_LEDGER) return hour >= PI_HOURLY || ledger.made.filter(e => e.source === PI_LEDGER).length >= PI_DAILY;
    if (hour >= PER_SOURCE_HOURLY) return true;
    const own = source === PROACTIVE_SOURCE;
    // The idle wake-ups, the partial-read heads-ups (every `proactive-` name), the
    // board's, the switch's, the cards', the Pi's, the restarts' and the device checks' are counted
    // under names of their own.
    const day = ledger.made.filter(e => !e.source.startsWith(`${PROACTIVE_SOURCE}-`) && !BOARD_LEDGERS.has(e.source) && !DISCORD_LEDGERS.has(e.source) && e.source !== PI_LEDGER && e.source !== PI_DISK_LEDGER && e.source !== CARD_LEDGER && e.source !== RESTART_LEDGER && e.source !== DEVICE_LEDGER && e.source !== TRIED_LEDGER && e.source !== BROKE_LEDGER && e.source !== DRILL_LEDGER && e.source !== RELEASE_LEDGER && e.source !== KEEP_LEDGER && e.source !== OWES_LEDGER && (e.source === PROACTIVE_SOURCE) === own).length;
    return day >= (own ? PROACTIVE_DAILY : DAILY_TOTAL);
  };

  const hereNow = () => { try { return hereWords(here()); } catch { return ''; } };
  const titleOf = source => sources.get(source)?.title ?? null;

  // One stored event. `counted` events go toward the caps; a summary does not.
  // `countAs` is the name it is counted under in the ledger, when not its source.
  // `offer` is a bundle offer's id (bundleDue, below), kept in the event's meta so a claim
  // finds its ledger line by it; no other event carries one. `card` is a stuck card's hash
  // (cards, below), which its delivery is judged by, and `restart` which line of a restart it is.
  // `clientId`: a name of the event's own; the store makes one message of it however often it is
  // asked, a restart in between included (lib/chat-store.mjs).
  async function append({ source, type, text, items = [], state = null, counted = true, countAs = source, offer = null, card = null, restart = null, drill = null, clientId = null }) {
    const at = clock();
    const keys = items.map(c => c.key).filter(Boolean).map(keyHash);
    const meta = { event: { v: 1, source, type, count: type === 'count' ? items.reduce((s, c) => s + (c.count ?? 0), 0) : items.length, keys, live: keys.length > 0, ...(offer === null ? {} : { offer }), ...(card === null ? {} : { card }), ...(restart === null ? {} : { restart }), ...(drill === null ? {} : { drill }) } };
    // Live before it is stored: the channel's stream checks liveness as the store
    // announces it, which is now. If the store refuses it, those keys go again, so the
    // next pass tries anew rather than deduping a failure nobody heard of (Ultron's L2).
    const added = [];
    for (const c of items) if (c.key && !Object.hasOwn(ledger.keys, c.key)) { ledger.keys[c.key] = noted(c, at); added.push(c.key); }
    let m;
    try {
      m = await store.append({ from: 'system', kind: 'event', text, meta, state, ...(clientId === null ? {} : { clientId }) });
    } catch (err) {
      for (const k of added) delete ledger.keys[k];
      throw err;
    }
    if (counted && state !== 'off') ledger.made.push({ source: countAs, at });
    lastAt.set(countAs === PI_LEDGER || countAs === PI_DISK_LEDGER ? PI_LEDGER : source, at);
    return m;
  }

  // A presence event is named by what it reports, when every item says the same.
  const typeFor = (source, items = []) => {
    if (source === 'launchd') return 'job-failed';
    if (source === 'service') return 'service-down';
    if (source === 'limit') return items.every(c => c.reset === true) ? 'limit-reset' : 'limit-warning';
    if (source === PROACTIVE_SOURCE) return 'heads-up';
    if (source === BOARD_SOURCE) return 'board-size';
    if (source !== PRESENCE_SOURCE) return 'count';
    const whats = new Set(items.map(c => c.what));
    return whats.size === 1 && Object.hasOwn(PRESENCE_EVENTS, items[0].what) ? items[0].what : 'presence';
  };

  // The kill switch is on: nothing is made, only counted (and deduped, so a condition
  // that lives on doesn't count again each pass). `flushSuppressed` writes the line.
  function suppress(items) {
    const at = clock();
    for (const c of items) if (c.key) ledger.keys[c.key] = noted(c, at);
    if (ledger.suppressed.n === 0) ledger.suppressed.since = at;
    ledger.suppressed.n += Math.max(1, items.length);
  }

  // At most one "suppressed" line an hour while the switch is on, and the rest once it
  // is off. Stored `off`: never delivered, counted toward no cap.
  async function flushSuppressed() {
    const at = clock();
    const s = ledger.suppressed;
    if (s.n === 0) return 0;
    if (killed() && s.lineAt !== null && at - s.lineAt < SUPPRESSED_EVERY_MS) return 0;
    const n = s.n;
    const since = s.since ?? at;
    ledger.suppressed = { n: 0, since: null, lineAt: at };
    await append({ source: 'events', type: 'suppressed', text: suppressedText(n, since), counted: false, state: 'off' });
    return 1;
  }

  // Candidates of one source, past dedupe and the kill switch: coalesce, quiet hours, caps.
  // Here and in `make` and `release`, `source` is the name they are counted under (ledgerOf).
  async function admit(source, items) {
    const at = clock();
    if (items.length === 0) return { made: 0, held: 0, waiting: 0 };
    // Not a failure, in quiet hours: kept until 07:00 (flush releases it). A presence
    // report is never kept: an arrival told the next morning says nothing true.
    const atOnce = c => c.failure || c.immediate === true || !isQuiet(at);
    const loud = items.filter(atOnce);
    const hushed = items.filter(c => !atOnce(c));
    for (const c of hushed) {
      // One held copy per alert: a condition that cleared and came back during the
      // night takes the place of its earlier copy.
      const earlier = c.key ? ledger.quiet.findIndex(q => q.key === c.key) : -1;
      if (earlier >= 0) { ledger.quiet[earlier] = c; continue; }
      if (ledger.quiet.length < QUIET_MAX) { ledger.quiet.push(c); continue; }
      // Bounded: one past the limit is only counted, and at 07:00 the count joins the
      // held-back summary (so a flood at night is one line in the morning, not many).
      const h = ledger.quietOver[source] ?? { n: 0, since: at };
      h.n += 1;
      ledger.quietOver[source] = h;
    }
    if (loud.length === 0) return { made: 0, held: 0, waiting: 0, quiet: hushed.length };
    // Within 60 s of this source's last event: wait out the window, then one event.
    const last = lastAt.get(source);
    if (last !== undefined && at - last < COALESCE_MS) {
      const p = pending.get(source) ?? { items: [], timer: null };
      p.items.push(...loud);
      if (!p.timer) p.timer = setTimer(() => { flushSource(source).catch(err => log(`events: a coalesced event failed (${err?.message ?? err})`)); }, last + COALESCE_MS - at);
      pending.set(source, p);
      return { made: 0, held: 0, waiting: loud.length };
    }
    return make(source, loud);
  }

  async function make(source, items, countAs = source) {
    const at = clock();
    if (capped(countAs, at)) {
      const disk = source === PI_LEDGER && countAs === source ? items.filter(c => c.fault === 'DISK_LOST') : [];
      if (disk.length > 0 && !capped(PI_DISK_LEDGER, at)) {
        const told = await make(source, disk, PI_DISK_LEDGER), rest = items.filter(c => !disk.includes(c));
        return rest.length === 0 ? told : { ...told, held: (await make(source, rest)).held };
      }
      // Counted by what it would have said: a coalesced event of three failures is three.
      const h = ledger.held[source] ?? { n: 0, since: at };
      h.n += items.length;
      ledger.held[source] = h;
      log(`events: a ${source} event held back by the caps (${h.n} held)`);
      return { made: 0, held: 1, waiting: 0 };
    }
    const from = sourceOf(source);
    await append({ source: from, type: typeFor(from, items), text: eventText(from, items, { title: titleOf(source), now: at }), items, countAs });
    return { made: 1, held: 0, waiting: 0 };
  }

  // A coalesce window's end: what gathered becomes one event.
  const flushSource = source => serial(async () => {
    const p = pending.get(source);
    pending.delete(source);
    if (!p || p.items.length === 0) return { made: 0 };
    if (killed()) {
      suppress(p.items);
      await flushSuppressed();
      await save();
      return { made: 0, off: 1 };
    }
    // Deduped only once made (or held): a refused append has already taken its keys
    // back, and they must not come back here (Ultron's final read, L-b).
    const r = await make(source, p.items);
    for (const c of p.items) if (c.key) ledger.keys[c.key] = noted(c, clock());
    for (const c of p.items) if (Array.isArray(c.covers)) for (const k of c.covers) ledger.keys[k] = { at: clock() };
    await save();
    return r;
  });

  // Held summaries once a source is under its caps again, and quiet events after 07:00.
  async function release() {
    const at = clock();
    let summaries = 0;
    for (const [source, h] of Object.entries(ledger.held)) {
      if (capped(source, at)) continue;
      delete ledger.held[source];
      // While the switch is on, the held count joins the suppressed one.
      if (killed()) { ledger.suppressed.n += h.n; ledger.suppressed.since ??= h.since; continue; }
      const word = ALERT_SOURCES[source] ?? `${titleOf(source) ?? source} event`;
      // Never held and never counted, so it can't start another summary.
      await append({ source: sourceOf(source), type: 'held-back', text: heldText(source, h.n, h.since, word), counted: false, countAs: source });
      summaries++;
    }
    if (!isQuiet(at)) {
      for (const [source, over] of Object.entries(ledger.quietOver)) {
        const h = ledger.held[source] ?? { n: 0, since: over.since };
        h.n += over.n;
        ledger.held[source] = h;
      }
      ledger.quietOver = {};
    }
    if (ledger.quiet.length > 0 && !isQuiet(at)) {
      const bySource = new Map();
      // A held alert whose condition cleared overnight (its key is forgotten), or whose
      // window has ended (`until`), says nothing true in the morning: it is dropped.
      const stillTrue = c => !(c.key && !Object.hasOwn(ledger.keys, c.key)) && !(Number.isFinite(c.until) && c.until <= at);
      for (const c of ledger.quiet.filter(stillTrue)) bySource.set(c.source, [...(bySource.get(c.source) ?? []), c]);
      ledger.quiet = [];
      for (const [source, items] of bySource) {
        if (killed()) suppress(items);
        else await make(source, items);
      }
    }
    // The board's counted ones (below), once their hour is over. A store that refuses
    // one never costs this pass: the count stays for the next.
    for (const what of [...boardHeld.keys()]) {
      if (killed()) {
        const h = boardHeld.get(what);
        boardHeld.delete(what);
        ledger.suppressed.n += h.n;
        ledger.suppressed.since ??= h.since;
        continue;
      }
      try { await boardFlush(what, at); } catch (err) { log(`events: a board event failed (${err?.code ?? err?.name ?? 'error'})`); }
    }
    // The Discord switch's held ones (below), likewise.
    for (const name of [...discordHeld.keys()]) {
      if (killed()) {
        const h = discordHeld.get(name);
        discordHeld.delete(name);
        ledger.suppressed.n += h.changes;
        ledger.suppressed.since ??= h.firstAt;
        continue;
      }
      try { await discordFlush(name, at); } catch (err) { log(`events: a discord switch event failed (${err?.code ?? err?.name ?? 'error'})`); }
    }
    await flushSuppressed();
    return summaries;
  }

  // ---- the board's write token (lib/board-token.mjs, routes.mjs) ----

  // What waits to be told, in memory only: what -> { n, since, reasons, more }. A restart
  // loses a count that was waiting; the log has each refusal's line either way.
  const boardHeld = new Map();
  const boardHold = (what, reason, at) => {
    const h = boardHeld.get(what) ?? { n: 0, since: at, reasons: {}, more: false };
    h.n += 1;
    if (reason !== null) h.reasons[reason] = (h.reasons[reason] ?? 0) + 1;
    boardHeld.set(what, h);
  };
  // One event for what waits, when none of its kind was made in the last hour and
  // fewer than BOARD_DAILY in the last day. Counted under its own name in the ledger.
  async function boardFlush(what, at) {
    const h = boardHeld.get(what);
    if (!h) return false;
    const name = BOARD_EVENTS[what];
    trimMade(at);
    const made = ledger.made.filter(e => e.source === name);
    if (made.length >= BOARD_DAILY || made.some(e => at - e.at < BOARD_GAP_MS)) return false;
    boardHeld.delete(what);
    try {
      await append({ source: BOARD_SOURCE, type: name, text: boardText(what, h), items: [{ source: BOARD_SOURCE, failure: false, since: h.since }], countAs: name });
    } catch (err) {
      // Not told: the count goes back, for the next pass.
      boardHeld.set(what, h);
      throw err;
    }
    return true;
  }

  // One thing the board's write token has to tell (BOARD_EVENTS): a token change's word
  // (lib/board-token.mjs, BOARD_TOKEN_CHANGES), or `write-refused` with its `reason` (a
  // key of BOARD_REASONS). No alert
  // key, so only the 2-hour life is checked at delivery. Told at any hour: the lead is
  // told, not the owner's phone. `made` when its event went out now; `held` when one of
  // its kind went out within the hour (or 6 in the day), and this one is counted into
  // the next; `off` while the kill switch is on, counted likewise and written as
  // suppressed at the next pass. Nothing is saved for one that is only counted, so a
  // loop of refused writes costs no file write.
  function board(what, { reason = null } = {}) {
    return serial(async () => {
      if (!Object.hasOwn(BOARD_EVENTS, what)) return { status: 'refused' };
      const refusal = what === 'write-refused';
      if (refusal ? !Object.hasOwn(BOARD_REASONS, reason) : reason !== null) return { status: 'refused' };
      const at = clock();
      boardHold(what, reason, at);
      if (killed()) return { status: 'off' };
      if (!(await boardFlush(what, at))) {
        // It waits behind an earlier event of its kind, so its own will say "more".
        boardHeld.get(what).more = true;
        return { status: 'held' };
      }
      await save();
      return { status: 'made' };
    });
  }

  // ---- the Discord switch (lib/discord-switch-watch.mjs) ----

  // What waits to be told, in memory only: name -> { what, fields, changes, firstAt }.
  // One a name: a later one takes its place (the switch's newest state, the newest
  // count), and a switch event remembers how many flips it stands for.
  const discordHeld = new Map();
  const discordHold = (what, fields) => {
    const name = DISCORD_EVENTS[what];
    const h = discordHeld.get(name);
    discordHeld.set(name, { what, fields, changes: (h?.changes ?? 0) + 1, firstAt: h?.firstAt ?? fields.since });
    return name;
  };
  // One event for what waits under `name`, when fewer than DISCORD_HOURLY of its name
  // were made in the last hour and fewer than DISCORD_DAILY in the last day.
  async function discordFlush(name, at) {
    const h = discordHeld.get(name);
    if (!h) return false;
    trimMade(at);
    const made = ledger.made.filter(e => e.source === name);
    if (made.length >= DISCORD_DAILY || made.filter(e => at - e.at < HOUR).length >= DISCORD_HOURLY) return false;
    discordHeld.delete(name);
    try {
      await append({ source: DISCORD_SOURCE, type: h.what === 'counted' ? 'heads-up' : name, text: discordText(h.what, h.fields, h), items: [{ source: DISCORD_SOURCE, failure: false, since: h.fields.since }], countAs: name, ...(h.what === 'counted' ? { clientId: `discord-counted:${h.fields.since}` } : {}) });
    } catch (err) {
      // Not told: it waits again for the next pass. Every caller is on the serial queue,
      // so no newer one can have come meanwhile.
      discordHeld.set(name, h);
      throw err;
    }
    return true;
  }

  // One thing the Discord switch's watch has to tell (DISCORD_EVENTS), with its fields
  // (checkDiscord). No alert key, so only the 2-hour life is checked at delivery. Told at
  // any hour: the lead is told, not the owner's phone. `made` when its event went out
  // now; `held` when its name's caps are reached, or the store refused it (logged), and
  // it waits for a later pass; `off` while the kill switch is on, counted as suppressed
  // at the next pass; `refused` for a name or fields that are not one of these.
  function discord(what, fields) {
    return serial(async () => {
      const checked = checkDiscord(what, fields);
      if (checked === null) return { status: 'refused' };
      const at = clock();
      const name = discordHold(what, checked);
      if (killed()) return { status: 'off' };
      let made;
      try { made = await discordFlush(name, at); } catch (err) {
        log(`events: a discord switch event failed (${err?.code ?? err?.name ?? 'error'}); it is tried again at the next pass`);
        return { status: 'held' };
      }
      if (!made) return { status: 'held' };
      await save();
      return { status: 'made' };
    });
  }

  // ---- a subagent's approval card left waiting (board 8057522c) ----

  // The cards due (lib/approval-wait.mjs, stuckCards), offered each minute for as long as
  // they wait: one event for each card this ledger has not told of. Told at any hour (the
  // lead is told, not the owner's phone, which had the card's own push). One not made is
  // neither held nor counted, since the next minute offers it again while it still waits:
  // the kill switch is on (`off`), CARD_HOURLY or CARD_DAILY is reached (`held`), or the
  // store refused it (`failed`). The ledger has the card before the event is stored, so a
  // server stopped between the two tells it never rather than twice. That holds only once the
  // ledger is on disk: when it can't be saved (save() logs it and goes on) and the server
  // then restarts, a card that still waits is told again.
  let cardsHeldSaid = false;
  function cards(due) {
    return serial(async () => {
      const at = clock();
      const out = { made: 0, held: 0, off: 0, failed: 0 };
      for (const [k, t] of Object.entries(ledger.cards)) if (at - t >= CARD_KEEP_MS) delete ledger.cards[k];
      for (const raw of Array.isArray(due) ? due : []) {
        const c = checkCard(raw, at);
        if (c === null || Object.hasOwn(ledger.cards, c.key)) continue;
        if (killed()) { out.off++; continue; }
        trimMade(at);
        const made = ledger.made.filter(e => e.source === CARD_LEDGER);
        if (made.length >= CARD_DAILY || made.filter(e => at - e.at < HOUR).length >= CARD_HOURLY) {
          out.held++;
          if (!cardsHeldSaid) log(`events: a waiting card's event is held back by its caps (${CARD_HOURLY} an hour, ${CARD_DAILY} a day); it goes once there is room, if the card still waits`);
          cardsHeldSaid = true;
          continue;
        }
        ledger.cards[c.key] = at;
        await save();
        try {
          await append({ source: CARD_SOURCE, type: 'heads-up', text: cardText(c, at) + hereNow(), items: [{ source: CARD_SOURCE, failure: false, since: c.since }], countAs: CARD_LEDGER, card: c.key });
        } catch (err) {
          delete ledger.cards[c.key];
          await save();
          log(`events: a waiting card's event failed (${err?.code ?? err?.name ?? 'error'}); it is tried again at the next pass`);
          out.failed++;
          continue;
        }
        await save();
        cardsHeldSaid = false;
        log(`events: one made for the lead: a subagent's card left waiting (${c.id ?? 'no short id'}, ${c.run}, ${minutesOf(at - c.since)} min)`);
        out.made++;
      }
      return out;
    });
  }
  // Whether the card with this hash still waits, as the chat store has it now: open there
  // (or timed out on the page, while Claude Code may still wait), or held since a restart
  // until a sessions pass judges it. A store that can't say is a no.
  const cardStillWaits = key => {
    try { return [...store.closablePermissions(), ...store.restoringPermissions()].some(p => keyHash(cardId(p)) === key); } catch { return false; }
  };

  // ---- a tapped restart of this server (lib/heal-restart.mjs) ----

  // One line of one restart (lib/restart-text.mjs, checkRestart): `made`, or `known` when this
  // ledger has it, which a later process finds too. As for the cards, the ledger has it before
  // the event is stored, and one not made is offered again by the loop: `off` with the kill
  // switch on, `held` past its caps, `failed` when the store refused it. `refused`: not one.
  function restart(fields) {
    return serial(async () => {
      const at = clock();
      const c = checkRestart(fields, at);
      if (c === null) return { status: 'refused' };
      const key = `${c.ref}:${['going', 'off', 'open', 'shut', 'held'].includes(c.kind) ? c.kind : 'end'}`;
      for (const [k, t] of Object.entries(ledger.restarts)) if (at - t >= RESTART_KEEP_MS) delete ledger.restarts[k];
      if (Object.hasOwn(ledger.restarts, key)) return { status: 'known' };
      if (killed()) return { status: 'off' };
      trimMade(at);
      const made = ledger.made.filter(e => e.source === RESTART_LEDGER);
      const [hourly, daily] = aboutTrouble(c) ? [RESTART_TROUBLE_HOURLY, RESTART_TROUBLE_DAILY] : [RESTART_HOURLY, RESTART_DAILY];
      if (made.length >= daily || made.filter(e => at - e.at < HOUR).length >= hourly) return { status: 'held' };
      ledger.restarts[key] = at;
      await save();
      let m;
      try {
        m = await append({ source: SERVER_SOURCE, type: 'heads-up', text: restartText(fields, at), items: [{ source: SERVER_SOURCE, failure: false, since: c.at }], countAs: RESTART_LEDGER, restart: c.kind });
      } catch (err) {
        delete ledger.restarts[key];
        await save();
        log(`events: a restart's event failed (${err?.code ?? err?.name ?? 'error'})`);
        return { status: 'failed' };
      }
      await save();
      log(`events: one made for the lead: the server's restart (${c.kind}${c.from === null ? '' : `, ${c.from} to ${c.to}`})`);
      // Which one it is, for the line that must be taken before the server goes down (lib/restart-line.mjs).
      return c.kind === 'going' && c.timed === true ? { status: 'made', id: m?.id ?? null, seq: m?.seq ?? null } : { status: 'made' };
    });
  }

  // One device check's result (lib/device-check-text.mjs, checkReport): `made`; `refused` when it
  // is no report; `off` with the kill switch on, `held` past its caps, `failed` when the store
  // refused it. The page says each, and he can send it again: nothing is kept to try later.
  function deviceCheck(body, userAgent = '') {
    return serial(async () => {
      const at = clock();
      const report = checkReport(body);
      if (report === null) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      trimMade(at);
      const made = ledger.made.filter(e => e.source === DEVICE_LEDGER);
      if (made.length >= DEVICE_DAILY || made.filter(e => at - e.at < HOUR).length >= DEVICE_HOURLY) return { status: 'held' };
      try {
        await append({ source: DEVICE_SOURCE, type: 'heads-up', text: reportText(report, userAgent), items: [{ source: DEVICE_SOURCE, failure: false, since: at }], countAs: DEVICE_LEDGER });
      } catch (err) {
        log(`events: a device check's event failed (${err?.code ?? err?.name ?? 'error'})`);
        return { status: 'failed' };
      }
      await save();
      log('events: one made for the lead: a device checked the page');
      return { status: 'made' };
    });
  }

  // The taps on Worked and Hide of one sitting (lib/tried-text.mjs, triedText), with deviceCheck's
  // answers; lib/tried.mjs keeps them until one is `made`.
  function tried(fields) {
    return serial(async () => {
      const at = clock();
      const text = triedText(fields);
      if (text === null) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      trimMade(at);
      const made = ledger.made.filter(e => e.source === TRIED_LEDGER);
      if (made.length >= TRIED_DAILY || made.filter(e => at - e.at < HOUR).length >= TRIED_HOURLY) return { status: 'held' };
      try {
        await append({ source: DEVICE_SOURCE, type: 'heads-up', text, items: [{ source: DEVICE_SOURCE, failure: false, since: at }], countAs: TRIED_LEDGER });
      } catch (err) {
        log(`events: an event about things he tried failed (${err?.code ?? err?.name ?? 'error'})`);
        return { status: 'failed' };
      }
      await save();
      log(`events: one made for the lead: ${fields.taps.length} tap${fields.taps.length === 1 ? '' : 's'} on Try it once`);
      return { status: 'made' };
    });
  }

  // One part of one page build that could not be drawn (lib/page-broke-text.mjs, brokeText), with
  // deviceCheck's answers; lib/page-broke.mjs offers one again until it is `made`.
  function pageBroke(entry) {
    return serial(async () => {
      const at = clock();
      const text = brokeText(entry, at);
      if (text === null) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      trimMade(at);
      const made = ledger.made.filter(e => e.source === BROKE_LEDGER);
      if (made.length >= BROKE_DAILY || made.filter(e => at - e.at < HOUR).length >= BROKE_HOURLY) return { status: 'held' };
      try {
        await append({ source: DEVICE_SOURCE, type: 'heads-up', text, items: [{ source: DEVICE_SOURCE, failure: false, since: at }], countAs: BROKE_LEDGER });
      } catch (err) {
        log(`events: an event about a part of the page failed (${err?.code ?? err?.name ?? 'error'})`);
        return { status: 'failed' };
      }
      await save();
      log(`events: one made for the lead: the page broke (${entry.part})`);
      return { status: 'made' };
    });
  }

  // One line of a fire drill (lib/drill-text.mjs, checkDrill): `made`, with the stored message's
  // `seq`, so lib/drill.mjs can see whether the lead's channel took it; `refused` when it is no
  // such line; `off` with the kill switch on, `held` past its caps, `failed` when the store
  // refused it. Nothing is kept to try later: the drill itself decides what a line not made means.
  function drill(fields) {
    return serial(async () => {
      const at = clock();
      const c = checkDrill(fields, at);
      if (c === null) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      trimMade(at);
      const made = ledger.made.filter(e => e.source === DRILL_LEDGER);
      if (made.length >= DRILL_DAILY || made.filter(e => at - e.at < HOUR).length >= DRILL_HOURLY) return { status: 'held' };
      let m = null;
      try {
        m = await append({ source: SERVER_SOURCE, type: 'heads-up', text: drillText(c), items: [{ source: SERVER_SOURCE, failure: false, since: c.at }], countAs: DRILL_LEDGER, drill: c.kind });
      } catch (err) {
        log(`events: a fire drill's event failed (${err?.code ?? err?.name ?? 'error'})`);
        return { status: 'failed' };
      }
      await save();
      log(`events: one made for the lead: a fire drill (${c.kind})`);
      return { status: 'made', seq: Number.isInteger(m?.seq) ? m.seq : null };
    });
  }

  // One line of a release (lib/release-text.mjs, checkRelease), with drill's answers;
  // lib/release-run.mjs offers how one ended again until it is `made`. (`release` above lets
  // held-back events go; it is another thing.)
  function releaseNews(fields) {
    return serial(async () => {
      const at = clock();
      const c = checkRelease(fields, at);
      if (c === null) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      trimMade(at);
      const made = ledger.made.filter(e => e.source === RELEASE_LEDGER);
      if (made.length >= RELEASE_DAILY || made.filter(e => at - e.at < HOUR).length >= RELEASE_HOURLY) return { status: 'held' };
      try {
        await append({ source: SERVER_SOURCE, type: 'heads-up', text: releaseText(c), items: [{ source: SERVER_SOURCE, failure: false, since: c.at }], countAs: RELEASE_LEDGER });
      } catch (err) {
        log(`events: a release's event failed (${err?.code ?? err?.name ?? 'error'})`);
        return { status: 'failed' };
      }
      await save();
      log(`events: one made for the lead: a release (${c.kind})`);
      return { status: 'made' };
    });
  }

  // One line of "Keep building until the reset" (lib/keep-building.mjs, checkKeep), with
  // releaseNews's answers; that module offers one again until it is `made` or `refused`.
  function keepBuilding(fields) {
    return serial(async () => {
      const at = clock();
      const c = checkKeep(fields, at);
      if (c === null) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      trimMade(at);
      const made = ledger.made.filter(e => e.source === KEEP_LEDGER);
      if (made.length >= KEEP_DAILY || made.filter(e => at - e.at < HOUR).length >= KEEP_HOURLY) return { status: 'held' };
      try {
        // An end goes by its yes's id: one told again after a restart is still one event.
        await append({ source: SERVER_SOURCE, type: 'heads-up', text: keepText(c), items: [{ source: SERVER_SOURCE, failure: false, since: c.at }], countAs: KEEP_LEDGER, ...(c.kind === 'ended' ? { clientId: `keep-ended-${c.id}` } : {}) });
      } catch (err) {
        log(`events: a keep-building event failed (${err?.code ?? err?.name ?? 'error'})`);
        return { status: 'failed' };
      }
      await save();
      log(`events: one made for the lead: keep building (${c.kind})`);
      return { status: 'made' };
    });
  }

  // A promise that is late (lib/owes.mjs, checkLate), with keepBuilding's answers; that module offers it
  // again until it is `made` or `refused`. It goes by its id and when it was said: offered again after a
  // restart, it is still one event.
  function owesLate(fields) {
    return serial(async () => {
      const at = clock();
      const c = checkLate(fields);
      if (c === null) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      trimMade(at);
      const made = ledger.made.filter(e => e.source === OWES_LEDGER);
      if (made.length >= OWES_DAILY || made.filter(e => at - e.at < HOUR).length >= OWES_HOURLY) return { status: 'held' };
      try {
        await append({ source: SERVER_SOURCE, type: 'heads-up', text: lateText(c), items: [{ source: SERVER_SOURCE, failure: false, since: at }], countAs: OWES_LEDGER, clientId: `owes-late-${c.id}-${c.saidAt}` });
      } catch (err) {
        log(`events: an event about a late promise failed (${err?.code ?? err?.name ?? 'error'})`);
        return { status: 'failed' };
      }
      await save();
      log('events: one made for the lead: a promise is late');
      return { status: 'made' };
    });
  }

  const isPending = key =>[...pending.values()].some(p => p.items.some(c => c.key === key));

  // The notifier's pass: `alerts` after acks, `observable` the sources it could see.
  function fromAlerts(alerts, { observable = new Set(), jobNames = {}, serviceNames = new Set(), excludeKeys = new Set() } = {}) {
    return serial(async () => {
      const at = clock();
      // A key whose condition cleared (and whose source could be seen) is forgotten,
      // so a return is new again; an acked alert is absent, so it is forgotten too.
      ledger.keys = pruneKeys(ledger.keys, alerts, observable);
      const fresh = candidatesFromAlerts(alerts, { jobNames, serviceNames, excludeKeys, now: at })
        .filter(c => !Object.hasOwn(ledger.keys, c.key) && !isPending(c.key));
      const out = { made: 0, held: 0, waiting: 0, off: 0, summaries: 0 };
      const bySource = new Map();
      for (const c of fresh) bySource.set(ledgerOf(c), [...(bySource.get(ledgerOf(c)) ?? []), c]);
      for (const [source, items] of bySource) {
        if (killed()) {
          suppress(items);
          out.off++;
          continue;
        }
        const r = await admit(source, items);
        out.made += r.made; out.held += r.held; out.waiting += r.waiting;
      }
      // Dedupe from now on, except what waits out a coalesce window: its keys go in
      // when it is made, so a restart inside the window finds it new again.
      for (const c of fresh) if (!isPending(c.key)) ledger.keys[c.key] = noted(c, at);
      // A board size step's lower steps of the same day count as told with it.
      for (const c of fresh) if (!isPending(c.key) && Array.isArray(c.covers)) for (const k of c.covers) ledger.keys[k] = { at };
      out.summaries = await release();
      await save();
      return out;
    });
  }

  // A post on the event socket, already checked (checkEventBody). It only ever stores an
  // event of type `count` (typeFor gives every name outside this process's own that
  // type), and a name this process keeps for itself is refused here too, whatever the
  // caller's allowlist says (Ultron's 12-16 L8; pinned in test/bundle-events.test.mjs).
  function post({ source, count, ref = null }) {
    return serial(async () => {
      if (isReservedSource(source)) return { status: 'refused' };
      const at = clock();
      for (const [k, t] of Object.entries(ledger.refs)) if (at - t >= REF_TTL_MS) delete ledger.refs[k];
      const refKey = ref ? `${source}:${ref}` : null;
      if (refKey && Object.hasOwn(ledger.refs, refKey)) return { status: 'duplicate' };
      if (refKey) ledger.refs[refKey] = at;
      const item = { source, failure: sources.get(source)?.failure === true, count, since: at };
      let status;
      if (killed()) {
        suppress([item]);
        await flushSuppressed();
        status = 'off';
      } else {
        const r = await admit(source, [item]);
        status = r.made ? 'made' : r.held ? 'held' : r.waiting ? 'coalescing' : 'quiet';
        await release();
      }
      await save();
      return { status };
    });
  }

  // A presence report from a paired Shortcut (lib/shortcut-routes.mjs, which has
  // already checked `what` and debounced it). Typed fields only: the fixed word and
  // the key's name when it is a plain one. The caps, the coalesce window and the kill
  // switch apply; quiet hours do not.
  function presence({ what, subject = null }) {
    return serial(async () => {
      if (!Object.hasOwn(PRESENCE_EVENTS, what)) return { status: 'refused' };
      const item = { source: PRESENCE_SOURCE, failure: false, immediate: true, what, subject: safeName(subject), since: clock() };
      let status;
      if (killed()) {
        suppress([item]);
        await flushSuppressed();
        status = 'off';
      } else {
        const r = await admit(PRESENCE_SOURCE, [item]);
        status = r.made ? 'made' : r.held ? 'held' : 'coalescing';
        await release();
      }
      await save();
      return { status };
    });
  }

  // The proactive check's new hits of one pass (lib/proactive.mjs), as one event. Each
  // hit is kept only as its checked typed fields (checkHit) and carries no alert key: the
  // check keeps its own keys, so this ledger never holds one it could not forget, and
  // liveness is not checked at delivery (the 2-hour life is). The check holds its own
  // hits through quiet hours and tells them at 07:00, so quiet hours don't apply here,
  // and neither does the 60 s coalesce window (Ultron's N2, 11-18): a coalesced batch
  // was marked told before its event existed, and the window's end could still hold it
  // (caps), drop it (kill switch) or fail. One pass is already one event, and the check
  // runs every 5 minutes, so the event is made now or not at all. With the kill switch
  // on (`off`) or the caps reached (`held`) nothing is taken and nothing is counted,
  // neither suppressed nor held back: the check marks a hit sent only on `made` and
  // offers the rest again on its next pass (Ultron's L1, 11-18), so counting them here
  // would count one hit every 5 minutes. A store that refuses the event throws, and the
  // check offers those hits again too.
  function proactive(hits) {
    return serial(async () => {
      const at = clock();
      const items = (Array.isArray(hits) ? hits : []).map(checkHit).filter(Boolean)
        .map(hit => ({ source: PROACTIVE_SOURCE, failure: false, hit, since: at }));
      if (items.length === 0) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      if (capped(PROACTIVE_SOURCE, at)) return { status: 'held' };
      await append({ source: PROACTIVE_SOURCE, type: 'heads-up', text: eventText(PROACTIVE_SOURCE, items), items });
      await release();
      await save();
      return { status: 'made' };
    });
  }

  // The idle wake-up (lib/proactive.mjs): one event of fixed words built from whole
  // numbers (lib/proactive-text.mjs, checkIdle and idleText, checked here whoever
  // calls). Source `proactive`, type `idle`, no alert key, a life of IDLE_EVENT_TTL_MS.
  // Made now or not at all: no window, no hold for the morning, and nothing counted
  // when it is not made, since the check asks again on a later pass. Quiet hours are
  // checked here too, whoever calls (Ultron's L5, 11-19): from 23:00 to 07:00 the answer
  // is `quiet` unless the caller passes `nights: true` (the check does, when config's
  // `proactive.idle.quietHours` is false). `held` is the spacing: one was made within
  // IDLE_GAP_MS, or IDLE_DAILY in the last 24 hours.
  function idle(fields, { nights = false } = {}) {
    return serial(async () => {
      const at = clock();
      const checked = checkIdle(fields);
      if (!checked) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      if (nights !== true && isQuiet(at)) return { status: 'quiet' };
      trimMade(at);
      const made = ledger.made.filter(e => e.source === IDLE_LEDGER);
      if (made.length >= IDLE_DAILY || made.some(e => at - e.at < IDLE_GAP_MS)) return { status: 'held' };
      await append({ source: PROACTIVE_SOURCE, type: 'idle', text: idleText(checked) + hereNow(), items: [{ source: PROACTIVE_SOURCE, failure: false, since: at }], countAs: IDLE_LEDGER });
      await save();
      return { status: 'made' };
    });
  }

  // An iPhone or iPad touched again after two hours or more (lib/here.mjs, checkBack and backText): made
  // now or not at all, since one told later would no longer be true. `off` with the kill switch on,
  // `held` past the day's cap, `failed` when the store refused it. The source is `presence`, as for
  // his own report that he came home, so the page doesn't count it as something new for him to read.
  function back(fields) {
    return serial(async () => {
      const at = clock();
      const text = backText(fields);
      if (text === null) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      trimMade(at);
      if (ledger.made.filter(e => e.source === BACK_LEDGER).length >= BACK_DAILY) return { status: 'held' };
      try {
        await append({ source: PRESENCE_SOURCE, type: 'heads-up', text, items: [{ source: PRESENCE_SOURCE, failure: false, since: at }], countAs: BACK_LEDGER });
      } catch (err) {
        log(`events: an event of a device's touch failed (${err?.code ?? err?.name ?? 'error'})`);
        return { status: 'failed' };
      }
      // (No line in the log: that would be one more record of when he was here.)
      await save();
      return { status: 'made' };
    });
  }

  // Several taps of one device refused for one reason (lib/taps-refused-text.mjs, tapsText), with
  // deviceCheck's answers. `held` by the hour says `at`: when the reason was last told.
  function tapsRefused(run) {
    return serial(async () => {
      const at = clock();
      const text = tapsText(run);
      if (text === null) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      trimMade(at);
      const name = `${TAPS_LEDGER}${run.why}`;
      const last = ledger.made.findLast(e => e.source === name && at - e.at < HOUR);
      if (last) return { status: 'held', at: last.at };
      if (ledger.made.filter(e => e.source.startsWith(TAPS_LEDGER)).length >= TAPS_DAILY) return { status: 'held' };
      try {
        await append({ source: DEVICE_SOURCE, type: 'heads-up', text, items: [{ source: DEVICE_SOURCE, failure: false, since: at }], countAs: name });
      } catch (err) {
        log(`events: an event about refused taps failed (${err?.code ?? err?.name ?? 'error'})`);
        return { status: 'failed' };
      }
      await save();
      log(`events: one made for the lead: taps refused (${run.why})`);
      return { status: 'made' };
    });
  }

  // Where a week's approval cards came from (lib/card-week.mjs, cardWeekText), with deviceCheck's answers; that
  // module offers one again until it is `made`.
  function cardWeek(fields) {
    return serial(async () => {
      const at = clock();
      const text = cardWeekText(fields);
      if (text === null) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      trimMade(at);
      if (ledger.made.some(e => e.source === CARD_WEEK_LEDGER)) return { status: 'held' };
      try {
        await append({ source: SERVER_SOURCE, type: 'heads-up', text, items: [{ source: SERVER_SOURCE, failure: false, since: at }], countAs: CARD_WEEK_LEDGER });
      } catch (err) {
        log(`events: the event about the week's cards failed (${err?.code ?? err?.name ?? 'error'})`);
        return { status: 'failed' };
      }
      await save();
      log('events: one made for the lead: where the approval cards came from in a week');
      return { status: 'made' };
    });
  }

  // The idle wake-up held by partial sessions reads for a long while (lib/proactive.mjs;
  // Ultron's 12-07 re-read of L1, his (a)): one event of fixed words and the time the
  // spell began (lib/proactive-text.mjs, partialText). Source `proactive`, type
  // `heads-up` (a name the lead's channel already knows), no alert key, the usual 2-hour
  // life. Made now or not at all, like the wake-up: nothing counted when it is not made,
  // since the check asks again each pass. Quiet hours as for the wake-up (`nights`). `held`
  // is the spacing: one was made within PARTIAL_GAP_MS.
  function idlePartial(fields, opts) {
    return serial(async () => {
      const at = clock();
      const since = isObject(fields) ? fields.since : null;
      if (!Number.isFinite(since) || since > at) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      if (opts?.nights !== true && isQuiet(at)) return { status: 'quiet' };
      trimMade(at);
      if (ledger.made.some(e => e.source === PARTIAL_LEDGER && at - e.at < PARTIAL_GAP_MS)) return { status: 'held' };
      await append({ source: PROACTIVE_SOURCE, type: 'heads-up', text: partialText(since), items: [{ source: PROACTIVE_SOURCE, failure: false, since }], countAs: PARTIAL_LEDGER });
      await save();
      return { status: 'made' };
    });
  }

  // The notifier's "limit reset" (collectors/notifier.mjs): every limit it told full
  // has reset. One item of fixed words (RESET_WORDS) and no alert key, so liveness is
  // not checked at delivery, only the 2-hour life. Told at any hour (`immediate`):
  // messages that waited out the limit should not wait for 07:00 as well. The coalesce
  // window, the caps (as source `limit`) and the kill switch apply, as for a post.
  function limitReset() {
    return serial(async () => {
      const item = { source: 'limit', immediate: true, reset: true, since: clock() };
      let status;
      if (killed()) {
        suppress([item]);
        await flushSuppressed();
        status = 'off';
      } else {
        const r = await admit('limit', [item]);
        status = r.made ? 'made' : r.held ? 'held' : 'coalescing';
        await release();
      }
      await save();
      return { status };
    });
  }

  // A bundle offer (Run B, board 2f194102; lib/bundle-due.mjs): one event of fixed words
  // built from an item's opaque id, an owner key on a frozen list and a whole number
  // (lib/bundle-text.mjs, checkBundle and bundleText, checked here whoever calls).
  // Source `bundle`, type `bundle-due`, no alert key, a life of BUNDLE_EVENT_TTL_MS. Its
  // meta carries the offer's id, minted by the caller before this is asked (Ultron's M3),
  // and the answer names the stored message, so the caller can note it. Made now or not
  // at all, and never between 23:00 and 07:00. It counts toward no cap here and takes no
  // place in anyone's day (Ultron's L4): the bundle ledger counts its own six a day.
  // Not on the object this module hands out: takeBundleDue gives it once (Ultron's L3).
  function bundleDue(fields) {
    return serial(async () => {
      const at = clock();
      const checked = checkBundle(fields);
      if (!checked) return { status: 'refused' };
      if (killed()) return { status: 'off' };
      if (isQuiet(at)) return { status: 'quiet' };
      const m = await append({ source: BUNDLE_SOURCE, type: BUNDLE_EVENT, text: bundleText(checked), items: [{ source: BUNDLE_SOURCE, failure: false, since: at }], counted: false, offer: checked.offer });
      return { status: 'made', id: m.id, seq: m.seq };
    });
  }
  // The maker, once: server.mjs takes it for lib/bundle-due.mjs before any other holder
  // gets this module's object; every later call answers null (pinned by a source test).
  let bundleTaken = false;
  const takeBundleDue = () => {
    if (bundleTaken) return null;
    bundleTaken = true;
    return bundleDue;
  };

  // Whether a stored event may go to the channel now (chat-socket's toInbound).
  function deliverable(m, at = clock()) {
    if (m?.kind !== 'event' || m.from !== 'system') return false;
    if (m.state === 'off' || m.state === 'undelivered') return false;
    if (killed()) return false;
    const ev = m.meta?.event;
    const ttl = ev?.source === PROACTIVE_SOURCE && ev.type === 'idle' ? IDLE_EVENT_TTL_MS
      : ev?.source === BUNDLE_SOURCE && ev.type === BUNDLE_EVENT ? BUNDLE_EVENT_TTL_MS
      : ev?.source === PRESENCE_SOURCE && ev.type === 'heads-up' ? BACK_EVENT_TTL_MS
      : ev?.source === SERVER_SOURCE && (ev.restart === 'going' || ev.drill === 'going') ? RESTART_GOING_TTL_MS
      : EVENT_TTL_MS;
    if (!(at - m.at < ttl)) return false;
    // "Being restarted now" from the process before this one is over: how it ended is next.
    // And so is "a fire drill starts in a minute": the process that reads this came after it.
    if (ev?.source === SERVER_SOURCE && (ev.restart === 'going' || ev.drill === 'going') && m.at < bornAt) return false;
    // A card answered since says nothing true: the lead would stop a run that went on.
    if (ev?.source === CARD_SOURCE && !cardStillWaits(ev.card)) return false;
    if (ev?.live) {
      const live = new Set(Object.keys(ledger.keys).map(keyHash));
      if (!(ev.keys ?? []).some(h => live.has(h))) return false;
    }
    return true;
  }

  // One headless triage run's worth of today's budget (slice 2), or false.
  function takeTriage() {
    return serial(async () => {
      const day = localDay(clock());
      if (ledger.triage.day !== day) ledger.triage = { day, used: 0 };
      if (ledger.triage.used >= triagePerDay) return false;
      ledger.triage.used++;
      await save();
      return true;
    });
  }

  return {
    load, fromAlerts, post, presence, proactive, idle, idlePartial, limitReset, board, discord, cards, restart, deviceCheck, tried, pageBroke, tapsRefused, cardWeek, drill, releaseNews, keepBuilding, owesLate, deliverable, takeTriage, killed, takeBundleDue,
    // Whether an alert's key is in the ledger, or waits out a coalesce window: the lead
    // has been, or is about to be, told of it (the notifier's heal hold, Ultron's L4).
    knows: key => typeof key === 'string' && (Object.hasOwn(ledger.keys, key) || isPending(key)),
    // An alert's key as the ledger has it, for the failure cards (lib/findings.mjs): `at`,
    // when it went in, and of the failure it went in for `since`, when it began, `exit` and
    // `failedRun` (each null when it was not known, or the entry is from before it was kept).
    // Null: not yet (one waiting out a window included), or it recovered since.
    known: key => {
      const k = typeof key === 'string' && Object.hasOwn(ledger.keys, key) ? ledger.keys[key] : null;
      return Number.isFinite(k?.at) ? { at: k.at, since: Number.isFinite(k.since) ? k.since : null, exit: k.exit ?? null, failedRun: k.failedRun ?? null } : null;
    },
    back,
    flushNow: source => flushSource(source),
    release: () => serial(async () => { const n = await release(); await save(); return n; }),
    get ledger() { return ledger; }
  };
}
