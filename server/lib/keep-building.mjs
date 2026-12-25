// "Keep building until the reset" (NEXT §202; board 226ff963): the owner's yes, with Face ID,
// that the lead's own agent starts need no usage card while a weekly limit is over its line.
// The usage gate in the lead's repo reads the file this module writes and stays silent where
// it would have asked; it never allows anything, and every other check runs as before. This
// file is the yes: what it is, where it is kept, what the page and the lead are told, and
// everything that ends it. Who may give one is lib/keep-building-routes.mjs.
//
// The rule for every doubt: off. Off means that the usage card comes, as before.
//
//   - It ships off: the row `keep` in Switches (lib/switches.mjs) starts off whatever config
//     says. While the row is off nothing is offered, no Face ID is asked and no file is ever
//     written as on. The file is still read, and what should not stand there still ends.
//   - Only `grant` writes a yes that is on, and only the route calls it. Every field comes
//     from this server's own state at that moment: the labels and their percents from its
//     newest usage reading (at most KEEP_FRESH_MS old), the time from its clock, the device
//     from the pairing cookie. Only `until` comes back from the page: this server fixed it
//     when it made the Face ID challenge, the challenge's purpose names it, and it is checked
//     again here: later than now, at most KEEP_MAX_MS from now, and not past the reset.
//   - A yes is offered only for weekly limits from KEEP_FROM percent and under KEEP_CEILING.
//   - It ends for good at the first of: the reset as read at the tap, KEEP_MAX_MS after the
//     tap, a refill (a covered limit back under its percent at the tap), his own tap on Turn
//     off, its row switched off, the device that gave it revoked or no longer an approver, a
//     clock that went back, or a file that is gone or changed. The end is in memory before it
//     is on disk, and a file that still says "on" for a yes this process ended is not left:
//     it is tried again at every look, and while it can be neither ended nor removed and
//     still reads as on, the owner is paged (at once, then hourly) and the page says so.
//     The Feed and the lead are told of an end once its file no longer reads as on, not
//     before, and once each: the ledger holds what is still to be said, so a restart says it.
//   - At KEEP_CEILING percent the yes stays as it is and the gate asks again by itself; this
//     server then sends one notification with how many agents still run.
//   - The file is read at every pass (KEEP_PASS_MS, far more often than the usage readings
//     come) and every look of a page, also while no yes is held. This server leaves only two
//     things at its place: the yes it gave, and an ended one. Any other regular file there (one
//     written by something else, a saved copy put back, one this process did not give and its
//     ledger does not know) is rewritten as ended, or taken away when it has no shape to keep,
//     and the owner is paged. So a planted file lasts one pass, not a day.
//   - The reader here is wider than the gate's, never narrower: every file the gate would
//     honour reads as on here (the shared case file holds both to that), so none is missed.
//   - A yes found at a start counts only when the ledger in server/data names it (its id,
//     times, device and limits), so a file planted or widened before a restart needs a
//     second write elsewhere. The ledger learns of an end before the file does and forgets
//     the yes once the file has it, so no start takes an ended one as given again.
//
// The file is beside the sockets (~/.local/state/jarvis-os), mode 0600: outside the agents'
// sandbox write roots, and guarded whole by the agent fence. It holds no secret; agents can
// read that folder, the device's id in it included (accepted: the id alone gives nothing).
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { writeFile, rename, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { NTFY } from './ntfy-note.mjs';

// The owner's three picks (2026-12-24), each one line here. The gate holds the same three
// in usage_gate.py and takes no file that says otherwise, so changing one means changing
// both, the gate first.
export const KEEP_LABEL_PREFIX = 'Weekly';   // which lines a yes may cover: the weekly ones only
export const KEEP_CEILING = 98;              // percent: from here the cards are back, yes or no
export const KEEP_MAX_MS = 24 * 3600e3;      // the longest one yes may last

// Not his to pick: the gate's own numbers, held equal by the shared case file.
export const KEEP_FROM = 90;                 // the weekly line: a card is due from here
export const KEEP_FRESH_MS = 6 * 60e3;       // readings come every 5 minutes
export const KEEP_AHEAD_MS = 2 * 60e3;       // a reading dated further ahead than this is none
export const KEEP_MAX_LIMITS = 3;
export const KEEP_MAX_BYTES = 2048;
export const KEEP_VERSION = 1;
export const KEEP_FILE = 'keep-building.json';
export const KEEP_ROW = 'keep';
// What it can cost him, by a key the page turns into its one sentence (web: KEEP_COST): at 100%
// of the week Jarvis and every agent stop until the reset. That is the whole cost on a plan
// that stops at its limits; any other plan needs another key and its own sentence. The page
// hands the key back with the tap and the Face ID purpose names it, so a yes is for the cost
// that was shown.
export const KEEP_COST = 'stops';
// A clock put right by a few minutes is every Mac's; one set back further would make it longer.
export const CLOCK_BACK_MS = 5 * 60e3;
// The weekly reset as /usage prints it moves by a minute between readings.
export const KEEP_RESET_SLACK_MS = 2 * 60e3;
export const KEEP_PASS_MS = 30e3;
// A file put there again and again pages once in this long; each one is still ended and logged.
export const KEEP_FOREIGN_GAP_MS = 10 * 60e3;
// A file that can't be ended or removed and still reads as on pages at once, then this often.
export const KEEP_STUCK_GAP_MS = 3600e3;
// Whatever comes and goes at the file's place, that alert goes out once in this long at most;
// one that did not go out is tried again after a pass, then at doubling waits up to this, and
// one with no answer in this long counts as not gone out (a send answers within about 7
// minutes: notify.mjs). The alert of a file nobody gave is tried again the same way.
export const KEEP_STUCK_AGAIN_MS = 10 * 60e3;
export const KEEP_TELL_TRIES = 20;
export const KEEP_LEDGER_MAX_BYTES = 4096;

// Why one ended: the file's own words for it, and what the log, the Feed and the lead read.
export const END_WHY = Object.freeze({
  reset: 'the week reset',
  day: 'its 24 hours were over',
  refill: 'the week was refilled',
  owner: 'it was turned off',
  switch: 'its switch was turned off',
  device: 'the device that gave it may no longer approve',
  clock: "the Mac's clock went back",
  file: 'its file was gone or changed',
  foreign: 'its file was not written by this server'
});

const ID = /^[0-9a-f]{16}$/;
const DEVICE = /^[A-Za-z0-9_-]{1,64}$/;
// The labels lib/parse-usage.mjs makes, as the gate takes them: no line break, no quote.
const LABEL = /^[A-Za-z0-9 \u00b7()-]{1,40}$/;
const FIELDS = 'at,ceiling,device,ended,id,limits,until,v';
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const whole = Number.isSafeInteger;
const codeOf = err => (typeof err?.code === 'string' && /^[A-Z][A-Z0-9_]{0,31}$/.test(err.code) ? err.code : 'error');

export const isKeepLabel = label => typeof label === 'string' && LABEL.test(label) && label.startsWith(KEEP_LABEL_PREFIX);

// A yes as the file holds it, on or ended, or null for anything that is not exactly one. The
// gate's rules for one that is on (usage_gate.py, parse_yes), and nothing stricter: what the
// gate takes passes here with `ended` null. (JSON.parse reads 97.0 as 97 and takes a key
// twice, which the gate refuses: such a file reads as on here, and is ended as not this
// server's, since this server never writes one.)
export function yesOf(raw) {
  if (!isObject(raw) || Object.keys(raw).sort().join() !== FIELDS) return null;
  if (raw.v !== KEEP_VERSION || raw.ceiling !== KEEP_CEILING) return null;
  if (typeof raw.id !== 'string' || !ID.test(raw.id) || typeof raw.device !== 'string' || !DEVICE.test(raw.device)) return null;
  if (!whole(raw.at) || !whole(raw.until) || raw.at <= 0 || raw.until <= raw.at || raw.until - raw.at > KEEP_MAX_MS) return null;
  if (!Array.isArray(raw.limits) || raw.limits.length < 1 || raw.limits.length > KEEP_MAX_LIMITS) return null;
  const limits = [];
  for (const l of raw.limits) {
    if (!isObject(l) || Object.keys(l).sort().join() !== 'from,label') return null;
    if (!isKeepLabel(l.label) || limits.some(x => x.label === l.label)) return null;
    if (!whole(l.from) || l.from < KEEP_FROM || l.from >= KEEP_CEILING) return null;
    limits.push({ label: l.label, from: l.from });
  }
  const e = raw.ended;
  if (e !== null && !(isObject(e) && Object.keys(e).sort().join() === 'at,why' && whole(e.at) && e.at >= raw.at && typeof e.why === 'string' && Object.hasOwn(END_WHY, e.why))) return null;
  return { v: KEEP_VERSION, id: raw.id, device: raw.device, at: raw.at, until: raw.until, ceiling: KEEP_CEILING, limits, ended: e === null ? null : { at: e.at, why: e.why } };
}
// Whether a yes counts at `now` (ms): not ended, given at or before now, and not yet over.
export const isOn = (yes, now) => yes !== null && yes.ended === null && yes.at <= now && now < yes.until;
// The file's whole text: one line, the fields in one order.
export const textOf = yes => `${JSON.stringify({ v: yes.v, id: yes.id, device: yes.device, at: yes.at, until: yes.until, ceiling: yes.ceiling, limits: yes.limits.map(l => ({ label: l.label, from: l.from })), ended: yes.ended })}\n`;

// One look at the file: `{ state, why, yes }`.
//   none  nothing is there
//   odd   something is there that can't be read as a file: a link, a folder, a FIFO, one that
//         is too long, one that would not open. The gate takes none of those either.
//   read  a regular file. `yes` is what it holds when that is exactly a yes, on or ended, else
//         null; `why` says what is wrong with the file itself (another user's, a second name,
//         open to others), or null. The gate takes only one with nothing wrong.
export function readKeepFile(path, { uid = process.getuid() } = {}) {
  const odd = why => ({ state: 'odd', why, yes: null });
  let fd;
  try { fd = openSync(path, OPEN_FLAGS); } catch (err) { return err?.code === 'ENOENT' ? { state: 'none', why: null, yes: null } : odd(codeOf(err)); }
  let raw, why;
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) return odd('not a regular file');
    if (st.size > KEEP_MAX_BYTES) return odd('too long');
    why = st.uid !== uid ? "another user's" : st.nlink !== 1 ? 'it has a second name' : st.mode & 0o077 ? 'others may read or write it' : null;
    const buf = Buffer.alloc(KEEP_MAX_BYTES + 1);
    let got = 0;
    for (;;) {
      const n = readSync(fd, buf, got, buf.length - got, got);
      if (n === 0) break;
      got += n;
      if (got > KEEP_MAX_BYTES) return odd('too long');
    }
    raw = buf.toString('utf8', 0, got);
  } catch (err) {
    return odd(codeOf(err));
  } finally {
    try { closeSync(fd); } catch { /* nothing to do */ }
  }
  let yes = null;
  try { yes = yesOf(JSON.parse(raw)); } catch { yes = null; }
  return { state: 'read', why, yes };
}
// What may not stand at the file's place unless it is the yes this process goes by: any
// regular file that is not an ended yes. Wider than what the gate would take, on purpose.
const claims = f => f.state === 'read' && !(f.yes !== null && f.yes.ended !== null);

async function writeWhole(path, text) {
  const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  try {
    await writeFile(tmp, text, { mode: 0o600, flag: 'wx' });
    await rename(tmp, path);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

// ---- the usage reading and the agents' runs, as this server has them ----

// A reading as history.mjs keeps it (`{ t, limits: [{ label, pct, resetsAt }] }`), or null.
const readingOf = r => (isObject(r) && Number.isFinite(r.t) && r.t > 0 && Array.isArray(r.limits) ? r : null);
// A label's one entry in a reading. A label twice means nothing about it can be trusted: null.
function entryOf(r, label) {
  const hits = r.limits.filter(l => isObject(l) && l.label === label);
  return hits.length === 1 ? hits[0] : null;
}
const resetOf = entry => { const t = typeof entry?.resetsAt === 'string' ? Date.parse(entry.resetsAt) : NaN; return whole(t) ? t : null; };

// What a yes given at `at` would be, from one reading: `{ ok, until, cap, limits }` with each
// limit `{ label, from, reset }`, or `{ ok: false, code }`. `cap` says which end is nearer:
// 'reset', or 'day' when the reset is further off than KEEP_MAX_MS.
export function offerFrom(reading, at) {
  const r = readingOf(reading);
  if (r === null) return { ok: false, code: 'unread' };
  if (at - r.t > KEEP_FRESH_MS || r.t - at > KEEP_AHEAD_MS) return { ok: false, code: 'old' };
  const limits = [];
  let high = false, unknown = false;
  for (const l of r.limits) {
    if (!isObject(l) || !isKeepLabel(l.label) || entryOf(r, l.label) !== l) continue;
    if (!whole(l.pct) || l.pct < KEEP_FROM) continue;
    if (l.pct >= KEEP_CEILING) { high = true; continue; }
    const reset = resetOf(l);
    // No yes may outlast the reset, so a limit whose reset is not known gets none.
    if (reset === null || reset <= at) { unknown = true; continue; }
    if (limits.length < KEEP_MAX_LIMITS) limits.push({ label: l.label, from: l.pct, reset });
  }
  if (limits.length === 0) return { ok: false, code: unknown ? 'no-reset' : high ? 'ceiling' : 'under' };
  const reset = Math.min(...limits.map(l => l.reset));
  const until = Math.min(at + KEEP_MAX_MS, reset);
  return { ok: true, until, cap: until === reset ? 'reset' : 'day', limits };
}
// Whether what a page shows of an offer is what this server would give now: the same labels
// in the same order with the same percents, each reset within the reading's own wobble.
export function sameOffer(mine, shown) {
  if (!Array.isArray(shown) || shown.length !== mine.length) return false;
  return mine.every((l, i) => isObject(shown[i]) && shown[i].label === l.label && shown[i].from === l.from && whole(shown[i].reset) && Math.abs(shown[i].reset - l.reset) <= KEEP_RESET_SLACK_MS);
}

// How many of the lead's agent runs began in [from, to), from the sessions panel
// (lib/agent-work.mjs, runs: subagent runs with the time of their first request); null when
// the panel has no list. It counts starts while the yes was on, card or no card: from 95% the
// gate still asks for all but one start a reading, and this server can't see which those were.
export function startedBetween(panel, from, to) {
  const runs = panel?.data?.agentWork?.runs;
  if (!Array.isArray(runs)) return null;
  return runs.filter(r => r?.direct === false && Number.isFinite(r.start) && r.start >= from && r.start < to).length;
}
// How many agent runs are going now (lib/live-agents.mjs), or null when that is not known.
export function runningNow(panel) {
  const live = panel?.data?.liveAgents;
  if (!Array.isArray(live?.runs)) return null;
  return live.runs.length + (whole(live.more) && live.more > 0 ? live.more : 0);
}

// ---- the words ----

const clockOf = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
const dayClock = ms => `${new Date(ms).toLocaleDateString('en-US', { weekday: 'short' })} ${clockOf(ms)}`;
const agents = n => (n === 1 ? '1 agent' : `${n} agents`);
const startedWords = n => (whole(n) && n >= 0 ? ` ${n === 0 ? 'No agent' : agents(n)} started while it was on.` : '');

// What a refusal says to the page (fixed words; lib/keep-building-routes.mjs sends them).
export const KEEP_WORDS = Object.freeze({
  off: 'Keep building is switched off in Switches, so nothing was changed.',
  on: 'Keep building is on already.',
  stale: 'The usage reading changed since this page looked, so nothing was changed. Look again, then tap.',
  under: `No weekly limit is between ${KEEP_FROM}% and ${KEEP_CEILING - 1}% now, so there is nothing to turn on.`,
  ceiling: `The week is at ${KEEP_CEILING}% or more, so this can no longer be turned on.`,
  old: 'The newest usage reading is more than 6 minutes old, so nothing was changed. Try again after the next one.',
  unread: 'There is no usage reading to go by, so nothing was changed.',
  'no-reset': 'The usage reading does not say when the week resets, so nothing was changed.',
  unsaved: 'That could not be saved on the Mac mini, so nothing changed. Try again.',
  none: 'Keep building is not on, so there is nothing to turn off.',
  gone: 'That line is gone already.',
  offUnsaved: 'Off now, but the Mac mini could not save that. It tries again every half minute.'
});

// The one notification at the ceiling, to the devices (lib/chat-push.mjs sends only a body
// that isKeepPush takes, under the limit warnings' rule: lib/limit-warnings.mjs, isLimitPush).
// A tap opens the Overview, where the line shows what runs and each run has its Stop.
export const KEEP_PUSH = /^Keep building: the week is at \d{2,3}%, so the usage card is back\. (?:(?:No agent is|1 agent is|\d{1,3} agents are) still running\. Stopping (?:it|them) is the only way to keep what is left\.|Look at what is still running: stopping it is the only way to keep what is left\.)$/;
export function ceilingPush({ pct, running }) {
  const head = `Keep building: the week is at ${whole(pct) && pct >= 10 && pct <= 999 ? pct : KEEP_CEILING}%, so the usage card is back.`;
  if (!whole(running) || running < 0 || running > 999) return `${head} Look at what is still running: stopping it is the only way to keep what is left.`;
  return `${head} ${running === 0 ? 'No agent is' : running === 1 ? '1 agent is' : `${running} agents are`} still running. Stopping ${running === 1 ? 'it' : 'them'} is the only way to keep what is left.`;
}
export const isKeepPush = body => typeof body === 'string' && KEEP_PUSH.test(body);

// The Feed's line for one change. `by` is the device's paired name (a label he typed), which
// the Feed may show as a switch's line does; the lead's event never has it.
export function feedLine(c) {
  const by = typeof c?.by === 'string' && c.by !== '' ? c.by : null;
  if (c?.kind === 'on') return `Keep building is on until ${dayClock(c.until)}, or ${KEEP_CEILING}% of the week: turned on with Face ID${by ? ` on ${by}` : ''}. Agent starts need no usage card until then.`;
  if (c?.kind === 'ended' && Object.hasOwn(END_WHY, c.why)) return `Keep building ended at ${clockOf(c.at)}: ${c.why === 'owner' && by ? `it was turned off on ${by}` : END_WHY[c.why]}. The usage card is back.${startedWords(c.started)}`;
  if (c?.kind === 'foreign') return `A keep-building file that JarvisOS did not write was on the Mac mini, and was ${c.shaped === true ? 'ended' : 'taken away'} at ${clockOf(c.at)}. Nobody turned it on with Face ID. What wrote it needs a look.`;
  return null;
}
// The alert while a file that should be ended or gone can be made neither and still reads as
// on (Ultron's 12-24 M1): he is told that it may still count, and what ends it. What this
// server could not remove, a plain rm may not either, so the steps are in README.
export const KEEP_STUCK = 'Keep building could not be ended on the Mac mini: its file can\'t be changed or removed, so agent starts may still raise no usage card. JarvisOS tries again every half minute. To end it now, remove ~/.local/state/jarvis-os/keep-building.json at the Mac mini; if it won\'t go, unlock it first (README, "An end that can\'t be saved").';

// The lead's line, for the maker of events to store (lib/events.mjs is the one module that
// stores an event). A tag the lead reads is data to him, so nothing in it can be written by
// anyone else: whole-number times, counts and percents, the first letters of a device's id,
// and keys on a frozen list. No label from the usage panel and no device name. Each says what
// it is not, as every in-process event does.
export const KEEP_KINDS = Object.freeze(['on', 'ended', 'foreign']);
const RECORD = 'This is a record, no message of the owner\'s: it approves nothing, answers nothing else and asks for nothing.';
export function checkKeep(f, now) {
  if (!isObject(f) || !KEEP_KINDS.includes(f.kind)) return null;
  if (!whole(f.at) || f.at <= 0 || f.at > now + 60e3) return null;
  if (f.kind === 'foreign') return { kind: 'foreign', at: f.at, shaped: f.shaped === true };
  if (typeof f.id !== 'string' || !ID.test(f.id) || !whole(f.until) || f.until <= 0) return null;
  if (f.kind === 'on') {
    if (typeof f.device !== 'string' || !DEVICE.test(f.device)) return null;
    if (!Array.isArray(f.pcts) || f.pcts.length < 1 || f.pcts.length > KEEP_MAX_LIMITS || !f.pcts.every(p => whole(p) && p >= KEEP_FROM && p < KEEP_CEILING)) return null;
    return { kind: 'on', id: f.id, at: f.at, until: f.until, device: f.device.slice(0, 6), pcts: [...f.pcts] };
  }
  if (typeof f.why !== 'string' || !Object.hasOwn(END_WHY, f.why)) return null;
  return { kind: 'ended', id: f.id, at: f.at, until: f.until, why: f.why, started: whole(f.started) && f.started >= 0 && f.started <= 9999 ? f.started : null };
}
export function keepText(c) {
  if (c.kind === 'on') return `Keep building: on since ${clockOf(c.at)}, by the owner's tap with Face ID on an approver device (id ${c.device}). Until ${dayClock(c.until)}, or until a covered weekly limit reaches ${KEEP_CEILING}%, the usage gate raises no card for your own start of one agent over the weekly line. It covers ${c.pcts.length === 1 ? 'one weekly limit' : `${c.pcts.length} weekly limits`}, at ${c.pcts.map(p => `${p}%`).join(' and ')} when he tapped. The session limit, a workflow and an agent's own start of another agent still ask, and every other check stands. ${RECORD}`;
  if (c.kind === 'ended') return `Keep building: over since ${clockOf(c.at)}: ${END_WHY[c.why]}. The usage card is back for every agent start over a limit.${startedWords(c.started)} ${RECORD}`;
  return `Keep building: at ${clockOf(c.at)} this server found a file at the switch's place that it did not write, and ${c.shaped ? 'ended it' : 'took it away'}. Nobody turned the switch on with Face ID then, so no agent start is covered. The owner is paged. ${RECORD}`;
}

// ---- the yes ----

const sameLimits = (a, b) => a.length === b.length && a.every((l, i) => l.label === b[i].label && l.from === b[i].from);
const sameYes = (a, b) => a.id === b.id && a.at === b.at && a.until === b.until && a.device === b.device && sameLimits(a.limits, b.limits);
// What the ledger in server/data holds: the yes this server last gave, with its limits (so a
// file rewritten in place with other limits is not the one it gave; Ultron's 12-24 L1), and
// the one it told the ceiling of. `over` is that yes's end (`{ at, why }`) from the moment it
// ends until its file says so too: a yes with one never counts as on again, and a start that
// finds its file still on ends it as itself. Anything else reads as nothing, and so does a
// yes whose `over` can't be read. `unsaid` is the newest end that the Feed or the lead may
// not have heard of (`toFeed`, `toLead`: which of the two), apart from `given` because the yes
// is forgotten once its file is ended, said or not. A ledger from before it was kept has no
// such field: an end that one still names is taken as unsaid.
const givenOf = yes => ({ id: yes.id, at: yes.at, until: yes.until, device: yes.device, limits: yes.limits.map(l => ({ label: l.label, from: l.from })) });
const BY_MAX = 100;
const byOf = by => (typeof by === 'string' && by !== '' && by.length <= BY_MAX ? by : null);
function unsaidOf(u) {
  if (!isObject(u) || typeof u.id !== 'string' || !ID.test(u.id) || !whole(u.at) || u.at <= 0 || !whole(u.until) || u.until <= 0) return null;
  if (typeof u.why !== 'string' || !Object.hasOwn(END_WHY, u.why) || (u.toFeed !== true && u.toLead !== true)) return null;
  return { id: u.id, at: u.at, until: u.until, why: u.why, by: byOf(u.by), started: whole(u.started) && u.started >= 0 ? u.started : null, toFeed: u.toFeed === true, toLead: u.toLead === true };
}
function ledgerOf(raw) {
  const g = isObject(raw?.given) ? raw.given : null;
  const yes = g === null ? null : yesOf({ v: KEEP_VERSION, id: g.id, device: g.device, at: g.at, until: g.until, ceiling: KEEP_CEILING, limits: g.limits, ended: raw.over ?? null });
  const over = yes === null ? null : yes.ended;
  const unsaid = raw?.unsaid === undefined && over !== null ? { id: yes.id, at: over.at, until: yes.until, why: over.why, toFeed: true, toLead: true } : raw?.unsaid;
  return { v: 1, given: yes === null ? null : givenOf(yes), ceiling: typeof raw?.ceiling === 'string' && ID.test(raw.ceiling) ? raw.ceiling : null, over, unsaid: unsaidOf(unsaid) };
}

// `ledger`: a file of this server's own (lib/sent-store.mjs: read, write). `enabled()`: the
// Switches row. `approver(id)`: whether that device is paired and may approve now; null while
// that isn't known, which ends nothing. `reading()`: the newest usage reading. `sessions()`:
// the sessions panel. `inFeed(line, since)`: whether the Feed has that very line from `since`
// or later; asked only of an end that an earlier process may have said. Outward, each one
// optional and none awaited by a look: `feed(line)` puts a line in the Feed, `tell(fields)`
// makes the lead's event and answers `{ status }` (an end told twice is one event there:
// lib/events.mjs, keepBuilding),
// `push(body)` sends the ceiling's notification and answers `{ reached }`, `page({ message,
// ntfyTitle })` is the alert that reaches him wherever he is (a title of lib/ntfy-note.mjs);
// it throws, or answers `sent: false`, when it reached nothing.
export function createKeepBuilding({ path, ledger, enabled = () => false, approver = () => null, reading = () => null, sessions = () => null, inFeed = async () => false, feed = () => {}, tell = async () => ({ status: 'off' }), push = async () => null, page = async () => null, now = () => Date.now(), uid = process.getuid(), log = console.log, newId = () => randomBytes(8).toString('hex') }) {
  let mine = null;          // the yes this process goes by, on or ended
  let unsaved = false;      // its end is not on disk yet
  let seen = -Infinity;     // the latest time a look found
  let kept = ledgerOf(null);
  let oddSpell = null;      // what was last said of something there that is no file
  let foreignAt = null;     // when the owner was last paged of a file not this server's
  let foreignOwed = null;   // the change that page has not gone out for yet
  let foreignBusy = false;
  let stuckSpell = null;    // why such a file last could not be made to go
  let stuck = null;         // { since, told }: a file that can't be ended or removed still reads as on
  let stuckPaged = null;    // when that alert last went out, whichever spell it was in
  let owedBefore = null;    // the id of the end the ledger owed at the start: said or not, unknown
  let handed = null;        // the id of the end this process has handed to the Feed and the lead
  let another = null;       // another file stood in the yes's place: said once it is written over
  let ledgerDue = false;    // the ledger on disk is behind `kept`: written again at a look
  const owed = [];          // events the lead has not been given yet
  let telling = false;
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };
  const later = fn => { Promise.resolve().then(fn).catch(() => {}); };

  const rowOn = () => { try { return enabled() === true; } catch { return false; } };
  const mayStill = () => { try { const v = approver(mine.device); return v === true || v === null ? v : false; } catch { return false; } };
  const newest = () => { try { return readingOf(reading()); } catch { return null; } };
  const panel = () => { try { return sessions(); } catch { return null; } };
  const startedOf = yes => startedBetween(panel(), yes.at, yes.ended === null ? Infinity : yes.ended.at);

  // The lead's events, one at a time and each until it is made or refused for good.
  async function flush() {
    if (telling) return;
    telling = true;
    try {
      while (owed.length > 0) {
        const next = owed[0];
        let status = 'failed';
        try { status = (await tell(next.fields))?.status ?? 'failed'; } catch { status = 'failed'; }
        if (status === 'made' || status === 'refused') { owed.shift(); await said(next.end, 'toLead'); continue; }
        next.tries += 1;
        if (next.tries < KEEP_TELL_TRIES) break;
        owed.shift();
        await said(next.end, 'toLead');
        log(`keep-building: the lead was not told of one change (${next.fields.kind}) after ${KEEP_TELL_TRIES} tries: ${String(status).slice(0, 16)}`);
      }
    } finally { telling = false; }
  }
  function announce(change, fields) {
    const line = feedLine(change);
    if (line !== null) later(() => feed(line));
    owed.push({ fields, tries: 0 });
    later(flush);
  }

  // One of the two has heard of the end `id`, so the ledger no longer owes it that. Any other
  // id (an older yes's, or none: a change that is no end) changes nothing.
  function said(id, whom) {
    return serial(async () => {
      if (kept.unsaid === null || kept.unsaid.id !== id) return;
      const left = { ...kept.unsaid, [whom]: false };
      kept = { ...kept, unsaid: left.toFeed || left.toLead ? left : null };
      await writeKept();
    });
  }
  // The end the ledger still owes, said (inside the queue): once a process, and never while the
  // file reads as on, since "the usage card is back" would not be true yet (N5). It does not
  // wait for the end to be on disk: a folder at the file's place, or a file that can't be
  // changed and is past its own time, silences no card. Each of the two is struck off once it
  // has heard. A server that stops before that says it at the next start, where the Feed is
  // read first and the lead's event goes by the yes's id, so neither has it twice.
  function sayEnd() {
    const e = kept.unsaid;
    if (e === null || e.id === handed) return;
    const f = readKeepFile(path, { uid });
    if (f.yes !== null && isOn(f.yes, now())) return;
    handed = e.id;
    if (e.toFeed) later(async () => {
      const line = feedLine({ kind: 'ended', at: e.at, why: e.why, by: e.by, started: e.started });
      try { if (!(e.id === owedBefore && await inFeed(line, e.at))) await feed(line); } catch { /* as for every line of the Feed: its sender logs a failure */ }
      await said(e.id, 'toFeed');
    });
    if (e.toLead) {
      owed.push({ fields: { kind: 'ended', id: e.id, at: e.at, until: e.until, why: e.why, started: e.started }, tries: 0, end: e.id });
      later(flush);
    }
  }

  // The ledger as it should stand now (inside the queue). One that could not be written is
  // written again at each look, so a yes that is over is not left named as given.
  async function writeKept() {
    try { await ledger.write(kept); ledgerDue = false; } catch (err) {
      if (!ledgerDue) log(`keep-building: the ledger could not be written (${codeOf(err)}); every look tries again`);
      ledgerDue = true;
    }
  }

  // A file that should be ended or gone and could be made neither (Ultron's 12-24 M1). While it
  // still reads as a yes that is on it may still count, whatever this process holds. So the
  // owner is paged at the first failure and again each KEEP_STUCK_GAP_MS, and the page shows it
  // (view().stuck). It is over once the file is gone, reads ended, or no longer counts: the look
  // after the write that worked finds nothing left to do, and says so (look's last line).
  //
  // The alert's own times outlast the spell (N2), so a file that comes and goes can't have him
  // paged more than once in KEEP_STUCK_AGAIN_MS. An alert that reached nothing (`sent: false`,
  // or a throw) does not count as one (N4): it is tried again after a pass, then at doubling
  // waits up to KEEP_STUCK_AGAIN_MS, and never two at a time. A send with no answer in
  // KEEP_STUCK_AGAIN_MS counts as one that reached nothing, so it can't silence the next.
  const within = (since, ms, at) => since !== null && at >= since && at - since < ms;
  function sender(what) {
    let going = null;        // { at }: the try on its way
    let missed = null;       // { at, n }: tries that did not go out, since the last that did
    const miss = at => {
      if (missed === null) log(`keep-building: ${what} reached nothing; it is tried again at the next look, then less often`);
      missed = { at, n: (missed?.n ?? 0) + 1 };
    };
    return {
      ready(at) {
        if (going !== null) {
          if (within(going.at, KEEP_STUCK_AGAIN_MS, at)) return false;
          miss(going.at);
          going = null;
        }
        return missed === null || !within(missed.at, Math.min(KEEP_PASS_MS * 2 ** (missed.n - 1), KEEP_STUCK_AGAIN_MS), at);
      },
      send(at, alert, out) {
        const mine = { at };
        going = mine;
        later(async () => {
          let sent = false;
          // (`maybe`: notify.mjs's word for a post that may have gone, which a second try would double.)
          try { const r = await page(alert); sent = r?.sent !== false || r?.maybe === true; } catch { sent = false; }
          const given = going !== mine;
          if (!given) going = null;
          // One given up on that went out after all counts; its failure was counted already.
          if (sent) { missed = null; out(at); } else if (!given) miss(now());
        });
      }
    };
  }
  const stuckAlert = sender('that alert');
  const foreignAlert = sender('the alert of a file it did not write');
  function unstuck() {
    if (stuck === null) return;
    stuck = null;
    log(`keep-building: ${KEEP_FILE} is gone, reads ended or no longer counts; the usage card is back`);
  }
  function stillThere(code) {
    const at = now();
    const f = readKeepFile(path, { uid });
    if (!(f.yes !== null && isOn(f.yes, at))) { unstuck(); return; }
    if (stuck === null) stuck = { since: at, told: false };
    if (within(stuckPaged, stuck.told ? KEEP_STUCK_GAP_MS : KEEP_STUCK_AGAIN_MS, at) || !stuckAlert.ready(at)) return;
    const spell = stuck;
    log(`keep-building: ${KEEP_FILE} can't be ended or taken away (${code}) and still reads as on, so the usage card may stay silenced; the owner is paged, and again each hour while it lasts`);
    stuckAlert.send(at, { message: KEEP_STUCK, ntfyTitle: NTFY.keepStuck }, out => { stuckPaged = out; spell.told = true; });
  }

  // The end on disk: the file rewritten as ended, or taken away; a file that can be neither is
  // tried again at each look. In this process the yes is over whatever comes of it. Once it is
  // on disk the ledger forgets the yes, so a saved copy of its file put back is nothing at the
  // next start, and is said as a file this server did not write. (What the Feed and the lead
  // have not heard of its end stays in the ledger until they have: sayEnd.)
  function endSaved() {
    unsaved = false;
    const other = another;
    another = null;
    if (other !== null) sayForeign(other.at, other.shaped);
    sayEnd();
  }
  function saveEnd() {
    return serial(async () => {
      const last = mine;
      if (last === null || last.ended === null) return true;
      let saved = true;
      try { await writeWhole(path, textOf(last)); } catch (err) {
        if (stuck === null) log(`keep-building: the end of the yes could not be written (${codeOf(err)}); its file is taken away instead`);
        try { await unlink(path); } catch (e) {
          if (e?.code !== 'ENOENT') { saved = false; unsaved = true; stillThere(codeOf(e)); }
        }
      }
      if (!saved) { sayEnd(); return false; }
      endSaved();
      if (kept.over !== null) { kept = { ...kept, given: null, over: null }; await writeKept(); }
      return true;
    });
  }
  // `foreign`: another file stood in its place (`{ at, shaped }`), which the end writes over.
  function end(why, { by = null, foreign = null } = {}) {
    if (mine === null || mine.ended !== null) return serial(async () => !unsaved);
    const at = now();
    // Its own time is its end, however late the look that finds it.
    mine = { ...mine, ended: { at: Math.max(mine.at, why === 'reset' || why === 'day' ? mine.until : at), why } };
    unsaved = true;
    const started = startedOf(mine);
    const last = mine;
    log(`keep-building: over: ${END_WHY[why]}`);
    another = foreign;
    // The ledger first (N3): were the file written first, a failure or a stop between the two
    // would leave a yes that is over named as given, and the next start would take it again.
    kept = { ...kept, given: givenOf(last), over: last.ended, unsaid: { id: last.id, at: last.ended.at, until: last.until, why, by: byOf(by), started, toFeed: true, toLead: true } };
    serial(writeKept);
    return saveEnd();
  }

  // Something stood at the file's place that this server did not put there. The owner is
  // paged, once in KEEP_FOREIGN_GAP_MS; the log has every one. A page that reached nothing
  // stays owed: every look tries it again, with the waits of the alert above.
  function pageForeign(at) {
    if (foreignOwed === null || !foreignAlert.ready(at)) return;
    const change = foreignOwed;
    foreignAlert.send(at, { message: feedLine(change), ntfyTitle: NTFY.keepForeign }, out => { foreignAt = out; if (foreignOwed === change) foreignOwed = null; });
  }
  function sayForeign(at, shaped) {
    if (foreignAt !== null && at >= foreignAt && at - foreignAt < KEEP_FOREIGN_GAP_MS) {
      log('keep-building: another file this server did not write was there, and went the same way (the owner was paged of the first)');
      return;
    }
    foreignAt = at;
    const change = { kind: 'foreign', at, shaped };
    log(`keep-building: a file this server did not write was at ${KEEP_FILE}'s place and was ${shaped ? 'ended' : 'taken away'}; the owner is paged`);
    foreignOwed = change;
    pageForeign(at);
    owed.push({ fields: change, tries: 0 });
    later(flush);
  }
  // It goes: as an ended yes when it has the shape of one, else altogether.
  function endForeign(at) {
    if (foreignBusy) return;
    foreignBusy = true;
    serial(async () => {
      try {
        // Read again, in turn: a yes given meanwhile is this server's own, and its look judges it.
        const f = readKeepFile(path, { uid });
        if (!claims(f) || (mine !== null && mine.ended === null)) return;
        const shaped = f.yes !== null;
        if (shaped) {
          const record = { ...f.yes, ended: { at: Math.max(at, f.yes.at), why: 'foreign' } };
          try { await writeWhole(path, textOf(record)); } catch { await unlink(path); }
          // The line the page shows until it is seen.
          mine = record;
          unsaved = false;
        } else {
          await unlink(path);
        }
        stuckSpell = null;
        sayForeign(at, shaped);
        sayEnd();
      } catch (err) {
        const code = codeOf(err);
        if (code !== 'ENOENT' && stuckSpell !== code) { stuckSpell = code; log(`keep-building: a file this server did not write could not be ended or taken away (${code}); every look tries again`); }
        if (code !== 'ENOENT') stillThere(code);
        sayEnd();
      } finally { foreignBusy = false; }
    }).catch(() => {});
  }

  // The ceiling, once for a yes (the ledger remembers across a restart): the gate asks again by
  // itself, and the one thing left to save the rest is stopping what runs.
  function atCeiling(r) {
    if (r === null || !(r.t >= mine.at)) return null;
    let top = null;
    for (const l of mine.limits) {
      const e = entryOf(r, l.label);
      if (e !== null && Number.isFinite(e.pct) && e.pct >= KEEP_CEILING) top = Math.max(top ?? 0, Math.floor(e.pct));
    }
    return top;
  }
  function ceilingCheck() {
    if (kept.ceiling === mine.id) return;
    const top = atCeiling(newest());
    if (top === null) return;
    kept = { ...kept, ceiling: mine.id };
    const body = ceilingPush({ pct: top, running: runningNow(panel()) });
    log(`keep-building: a covered limit is at ${top}%, so the gate asks again; the owner is told once`);
    later(async () => {
      let reached = 0;
      try { reached = (await push(body))?.reached ?? 0; } catch { reached = 0; }
      if (!(reached > 0)) await page({ message: body, ntfyTitle: NTFY.limit });
    });
    const next = kept;
    serial(() => ledger.write(next)).catch(err => log(`keep-building: the ledger could not be written (${codeOf(err)}); the ceiling may be told again after a restart`));
  }

  // Whether the yes counts now: 'on' or 'off'. Anything that ends it ends it here, and
  // anything else at the file's place goes here, so neither is ever found and left standing.
  function look() {
    const at = now();
    pageForeign(at);
    const f = readKeepFile(path, { uid });
    if (f.state !== 'odd') oddSpell = null;
    else if (oddSpell !== f.why) { oddSpell = f.why; log(`keep-building: ${KEEP_FILE} is there but is no file this server or the gate reads (${f.why}); it counts for nothing`); }
    if (mine !== null && mine.ended === null) {
      const back = seen - at > CLOCK_BACK_MS;
      seen = Math.max(seen, at);
      const own = f.state === 'read' && f.why === null && f.yes !== null && f.yes.ended === null && sameYes(f.yes, mine);
      const r = newest();
      const refilled = () => r !== null && r.t >= mine.at && mine.limits.some(l => { const e = entryOf(r, l.label); return e !== null && Number.isFinite(e.pct) && e.pct < l.from; });
      const why = at < mine.at || back ? 'clock'
        : !(at < mine.until) ? (mine.until - mine.at === KEEP_MAX_MS ? 'day' : 'reset')
          : !own ? 'file'
            : !rowOn() ? 'switch'
              : mayStill() === false ? 'device'
                : refilled() ? 'refill'
                  : null;
      if (why === null) { ceilingCheck(); return 'on'; }
      // Another file in its place is said as that, once the end below has written over it.
      end(why, { foreign: !own && claims(f) ? { at, shaped: f.yes !== null } : null }).catch(() => {});
      return 'off';
    }
    if (ledgerDue) serial(() => (ledgerDue ? writeKept() : null));
    if (unsaved) saveEnd().catch(() => {});
    else if (claims(f)) endForeign(at);
    else {
      unstuck();
      if (kept.unsaid !== null && kept.unsaid.id !== handed) serial(async () => sayEnd());
    }
    return 'off';
  }

  const offer = at => (rowOn() ? offerFrom(newest(), at) : { ok: false, code: 'off' });
  const current = () => (mine === null ? null : { ...mine, limits: mine.limits.map(l => ({ ...l })), ended: mine.ended === null ? null : { ...mine.ended } });

  return {
    // Once, at the start: the ledger, then what the file holds. A yes there counts only when
    // the ledger names it; anything else that should not stand goes at this first look.
    async load() {
      try { kept = ledgerOf(await ledger.read()); } catch { kept = ledgerOf(null); }
      owedBefore = kept.unsaid?.id ?? null;
      const f = readKeepFile(path, { uid });
      const g = kept.given;
      const given = g !== null && f.state === 'read' && f.yes !== null && f.yes.ended === null && sameYes(f.yes, g);
      // One that ended keeps its line for the page until it is seen: it gives nothing.
      if (f.state === 'read' && f.yes !== null && f.yes.ended !== null) mine = f.yes;
      else if (given && kept.over !== null) {
        // Its end reached the ledger and not the file before the last process stopped: it is
        // ended now as what it is, this server's own, and nobody is paged of a file not its own.
        mine = { ...f.yes, ended: kept.over };
        unsaved = true;
      } else if (given && f.why === null) mine = f.yes;
      // An entry whose file is not that yes, on or being ended here, is forgotten (N3): it
      // named nothing that counts at this start, and may not at a later one either. An end it
      // still owes stays: the look below has it said, or a later one, once nothing reads as on.
      if (g !== null && (mine === null || mine.ended !== null) && !unsaved) {
        kept = { ...kept, given: null, over: null };
        serial(writeKept);
      }
      if (look() === 'on') log(`keep-building: on until ${new Date(mine.until).toISOString()}, as this server gave it before this start`);
      return current();
    },
    look,
    // Resolves once no write this module started is still under way (its tests wait on this
    // and not on a clock, which a busy Mac outruns).
    async idle() { let q; do { q = queue; await q; await new Promise(ok => setImmediate(ok)); } while (q !== queue || telling); },
    // Every KEEP_PASS_MS: one look, and the events still owed to the lead.
    async pass() { look(); await flush(); },
    current,
    offer,
    // What the page draws, after one look. The routes add what the asking device may do.
    view() {
      const state = look();
      const at = now();
      const r = newest();
      const out = { row: rowOn() ? 'on' : 'off', from: KEEP_FROM, ceiling: KEEP_CEILING, maxMs: KEEP_MAX_MS, cost: KEEP_COST, offer: null, on: null, ended: null, stuck: stuck === null ? null : { since: stuck.since } };
      if (state === 'on') {
        const limits = mine.limits.map(l => { const e = r === null ? null : entryOf(r, l.label); return { label: l.label, from: l.from, pct: e !== null && Number.isFinite(e.pct) ? e.pct : null, reset: resetOf(e) }; });
        out.on = { id: mine.id, at: mine.at, until: mine.until, cap: mine.until - mine.at === KEEP_MAX_MS ? 'day' : 'reset', limits, readAt: r?.t ?? null, started: startedOf(mine), atCeiling: atCeiling(r) !== null, running: runningNow(panel()) };
        return out;
      }
      // His own Turn off needs no line: he was there.
      if (mine !== null && mine.ended !== null && mine.ended.why !== 'owner') out.ended = { id: mine.id, at: mine.ended.at, why: mine.ended.why, started: mine.ended.why === 'foreign' ? null : startedOf(mine) };
      const o = offer(at);
      if (o.ok) out.offer = { until: o.until, cap: o.cap, limits: o.limits };
      return out;
    },
    // Given by a tap with Face ID on `device` (its id; `by` is its name, for the Feed). `until`
    // is the end the challenge fixed; `limits` what the page showed (`{ label, from }` each).
    grant({ device, by = null, until, limits }) {
      return serial(async () => {
        const no = (status, code) => ({ ok: false, status, code, error: KEEP_WORDS[code] });
        const at = now();
        if (!rowOn()) return no(409, 'off');
        if (look() === 'on') return no(409, 'on');
        // Not while the last one's end is not on disk: its file may still say on, and the
        // ledger says of it that it is over, which a new entry would write away (N3).
        if (unsaved) return no(507, 'unsaved');
        const o = offerFrom(newest(), at);
        if (!o.ok) return no(409, o.code);
        const own = o.limits.map(l => ({ label: l.label, from: l.from }));
        if (!Array.isArray(limits) || !limits.every(isObject) || !sameLimits(own, limits)) return no(409, 'stale');
        // Later than now, at most a day from now, and not past the reset as it reads now.
        if (!whole(until) || !(until > at) || until - at > KEEP_MAX_MS || until > Math.min(...o.limits.map(l => l.reset))) return no(409, 'stale');
        const yes = yesOf({ v: KEEP_VERSION, id: newId(), device, at, until, ceiling: KEEP_CEILING, limits: own, ended: null });
        if (yes === null || !isOn(yes, at)) return no(409, 'stale');
        // The ledger first: a yes on disk that it does not name would not outlive a restart.
        const before = kept;
        // It owes no older end from here: this process still says what it has in hand, and after
        // a restart "it is over" would be read as said of the new one.
        const ledgered = { v: 1, given: givenOf(yes), ceiling: null, over: null, unsaid: null };
        try { await ledger.write(ledgered); } catch (err) { log(`keep-building: the ledger could not be written (${codeOf(err)}), so nothing changed`); return no(507, 'unsaved'); }
        kept = ledgered;
        // A yes that did not reach its file is not left named as given (N3): the ledger goes
        // back to what it held, which named none (no yes was on, and no end was under way).
        const unsavedYes = async () => { kept = before; await writeKept(); return no(507, 'unsaved'); };
        // What stands there now is written over. A file that is not an ended yes is still said,
        // once it is gone.
        const there = readKeepFile(path, { uid });
        try { await writeWhole(path, textOf(yes)); } catch (err) { log(`keep-building: a yes could not be written (${codeOf(err)}), so nothing changed`); return unsavedYes(); }
        // It counts once it reads back as written, with nothing wrong with the file.
        const back = readKeepFile(path, { uid });
        if (!(back.state === 'read' && back.why === null && back.yes !== null && back.yes.ended === null && sameYes(back.yes, yes))) {
          log(`keep-building: a yes did not read back (${back.why ?? back.state}), so nothing changed`);
          await unlink(path).catch(() => {});
          return unsavedYes();
        }
        if (claims(there)) sayForeign(at, there.yes !== null);
        mine = yes;
        unsaved = false;
        stuck = null;
        seen = at;
        log(`keep-building: on until ${new Date(until).toISOString()}, by a tap with Face ID`);
        announce({ kind: 'on', at, until, by }, { kind: 'on', id: yes.id, at, until, device: yes.device, pcts: own.map(l => l.from) });
        return { ok: true, yes: current() };
      });
    },
    // His own tap, with no Face ID. `id`: the yes the page showed.
    async stop({ id, by = null }) {
      if (mine === null || mine.id !== id || mine.ended !== null) return { ok: false, status: 409, code: 'none', error: KEEP_WORDS.none };
      return (await end('owner', { by })) ? { ok: true } : { ok: true, note: KEEP_WORDS.offUnsaved };
    },
    // The ended line was seen: it goes from every device, and its file with it.
    seen({ id }) {
      return serial(async () => {
        if (mine === null || mine.id !== id || mine.ended === null) return { ok: false, status: 409, code: 'gone', error: KEEP_WORDS.gone };
        // An end that is not on disk yet stays this process's to write: the line stays with it.
        if (unsaved) return { ok: false, status: 507, code: 'unsaved', error: KEEP_WORDS.unsaved };
        const f = readKeepFile(path, { uid });
        if (f.state === 'read' && f.yes !== null && f.yes.id === id && f.yes.ended !== null) await unlink(path).catch(() => {});
        mine = null;
        unsaved = false;
        return { ok: true };
      });
    }
  };
}
