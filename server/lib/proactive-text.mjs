// The proactive check's rules and words (docs/design/2026-11-18-proactive-check.md).
//
// RULES holds every threshold: constants, not config, like the limit warnings' steps.
// checkHit keeps only the typed fields of a hit, each checked: a board id of an
// opaque shape, a priority, a lane, a whole number, a date, a name from config, a limit's
// fixed name, a key name that is a plain name. Anything else from outside (a board
// title, an ask's words, a launchd label, a log line) never passes, and a field that
// fails its check is said in generic words instead. proactiveText builds the event's
// words from checked hits only, and the events module (lib/events.mjs) checks each
// item again on its way out (any caller may hand it hits).
//
// Nothing here imports lib/events.mjs: that module imports this one.
import { resetWords, WEEKLY_STEPS } from './limit-warnings.mjs';
import { TOOL_LABELS } from './approval-wait.mjs';
import { OPAQUE_ID, opaqueId, saidId } from './opaque-id.mjs';
import { BUNDLE_HEADS, TRIP_WHYS, bundleItem, bundleOwner } from './bundle-text.mjs';
import { isDesign, isItem, isRepo, isWorktree } from './ready-note.mjs';

// A board id as it may be said (lib/opaque-id.mjs has the rule and its reasons).
export { OPAQUE_ID, opaqueId, saidId };

export const RULES = Object.freeze({
  // An open P0 or P1 item the check has seen unchanged this many days.
  staleDays: Object.freeze({ P0: 2, P1: 7 }),
  // An open item whose ask (its words and kind) has stood this many days.
  askDays: 3,
  // One launchd job failing on this many distinct runs, or one heal target healed this
  // many times, within repeatDays.
  repeatCount: 3,
  repeatDays: 14,
  // A weekly limit projected over this by its reset, once this share of the week is gone.
  weekProjectedPct: 100,
  weekMinElapsed: 0.25,
  // The session limit at this or more.
  sessionPct: 75,
  // A working Shortcut key this many days or fewer from its idle expiry.
  expiryDays: 7
});

// The order the rules are said in, the event's and the page's.
// Run B's two (board 2f194102; lib/bundle-due.mjs makes their hits): `bundle-soon`, a
// bundle item due tomorrow, and `bundle`, what the bundle path has to tell the owner (the
// breaker tripped, a start held for an owner mismatch, an item offered four times with
// no claim, a claim no run followed, the day's cap reached two days running).
export const RULE_ORDER = Object.freeze(['due', 'bundle', 'bundle-soon', 'ask', 'stale', 'fails', 'heals', 'week', 'session', 'expiry']);
// At most this many named per rule ("and N more"), and this many characters in all.
export const PER_RULE = 5;
export const TEXT_MAX = 1200;

// A name as it may be said: the events module's own rule (lib/events.mjs, SAFE_NAME).
export const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._()'-]{0,59}$/;
// A limit's name as lib/limit-warnings.mjs's ruleFor makes it.
const LIMIT_NAME = /^(?:session|week \([A-Za-z0-9][A-Za-z0-9 .-]{0,23}\))$/;
const DAY_TEXT = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3']);
const LANES = new Set(['idea', 'doing']);
const ASK_KINDS = new Set(['decide', 'do', 'word']);
const STALE_PRIORITIES = new Set(Object.keys(RULES.staleDays));

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const time = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const pick = (v, ok) => (ok(v) ? v : null);
const name = v => (typeof v === 'string' && SAFE_NAME.test(v) ? v : null);
const priority = v => pick(v, x => PRIORITIES.has(x));

// A hit's typed fields for its rule, each checked, or null when the hit is not one this
// module knows (an unknown rule, or a field the rule can't do without).
export function checkHit(h) {
  if (!isObject(h) || typeof h.rule !== 'string') return null;
  switch (h.rule) {
    case 'due':
      if (typeof h.due !== 'string' || !DAY_TEXT.test(h.due) || !whole(h.late, 1, 100000)) return null;
      return { rule: 'due', item: opaqueId(h.item), priority: priority(h.priority), due: h.due, late: h.late };
    case 'ask':
      if (!whole(h.days, RULES.askDays, 100000)) return null;
      return { rule: 'ask', item: opaqueId(h.item), priority: priority(h.priority), kind: pick(h.kind, x => ASK_KINDS.has(x)), days: h.days };
    case 'stale':
      if (!STALE_PRIORITIES.has(h.priority) || !LANES.has(h.lane) || !whole(h.days, RULES.staleDays[h.priority], 100000)) return null;
      return { rule: 'stale', item: opaqueId(h.item), priority: h.priority, lane: h.lane, days: h.days };
    case 'fails':
      if (!whole(h.count, RULES.repeatCount, 100000)) return null;
      return { rule: 'fails', job: name(h.job), count: h.count };
    case 'heals':
      if (!whole(h.count, RULES.repeatCount, 100000)) return null;
      return { rule: 'heals', target: name(h.target), count: h.count };
    case 'week':
      if (typeof h.limit !== 'string' || !LIMIT_NAME.test(h.limit) || h.limit === 'session' || !whole(h.projected, RULES.weekProjectedPct + 1, 100000)) return null;
      // `rateHours`: the span of the recent rate the projection rests on (lib/pace.mjs), in
      // whole hours; null for the straight line.
      return { rule: 'week', limit: h.limit, projected: h.projected, resetsAt: time(h.resetsAt), rateHours: whole(h.rateHours, 1, 10000) ? h.rateHours : null };
    case 'session':
      if (!whole(h.pct, RULES.sessionPct, 1000)) return null;
      return { rule: 'session', pct: h.pct, resetsAt: time(h.resetsAt) };
    case 'expiry':
      if (h.what !== 'shortcut-key' || time(h.expiresAt) === null || !whole(h.days, 0, RULES.expiryDays)) return null;
      return { rule: 'expiry', what: 'shortcut-key', name: name(h.name), expiresAt: h.expiresAt, days: h.days };
    case 'bundle-soon': {
      // A bundle item due tomorrow: its id, its owner's key (on the frozen list) and the date.
      const item = bundleItem(h.item);
      const owner = bundleOwner(h.owner);
      if (item === null || owner === null || typeof h.due !== 'string' || !DAY_TEXT.test(h.due)) return null;
      return { rule: 'bundle-soon', item, owner, due: h.due };
    }
    case 'bundle': {
      if (!BUNDLE_HEADS.includes(h.what)) return null;
      // The breaker: why, when this run of the server tripped it (a fixed word), else null.
      if (h.what === 'tripped') return { rule: 'bundle', what: 'tripped', why: TRIP_WHYS.includes(h.why) ? h.why : null };
      if (h.what === 'cap-two-days') return { rule: 'bundle', what: 'cap-two-days' };
      const item = bundleItem(h.item);
      const owner = bundleOwner(h.owner);
      if (item === null || owner === null || typeof h.due !== 'string' || !DAY_TEXT.test(h.due)) return null;
      return { rule: 'bundle', what: h.what, item, owner, due: h.due };
    }
    default:
      return null;
  }
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const resets = (at, now) => (at === null ? '' : `, resets ${resetWords(at, now)}`);
// An item with no opaque id is "an item", and its details say where to find it; one
// of the mod's shape is named by the time its id starts with.
const itemPart = (h, details) => {
  const said = saidId(h.item);
  if (said === null) return `an item (${details}; see Heads up)`;
  return said === h.item ? `${said} (${details})` : `the item whose id starts ${said} (${details})`;
};

// The words for one rule's hits (all of one rule, at least one), at most PER_RULE named.
function rulePart(rule, hits, now) {
  const shown = hits.slice(0, PER_RULE);
  const more = hits.length - shown.length;
  const tail = more > 0 ? `; and ${more} more` : '';
  const list = (head, part) => `${head}: ${shown.map(part).join(', ')}${more > 0 ? `, and ${more} more` : ''}`;
  switch (rule) {
    case 'due':
      return list(`${plural(hits.length, 'board item')} past due`, h => itemPart(h, `${h.priority ?? 'no priority'}, due ${h.due}`));
    case 'ask':
      return list(`${plural(hits.length, 'ask')} waiting ${RULES.askDays}+ days`, h => itemPart(h, `${h.priority ?? 'no priority'}, ${h.kind ?? 'ask'}, ${h.days} d`));
    case 'stale':
      return list(`${plural(hits.length, 'P0/P1 item')} unchanged`, h => itemPart(h, `${h.priority}, ${h.lane}, ${h.days} d`));
    case 'fails':
      return shown.map(h => `job ${h.job ?? 'a launchd job'} failed ${h.count} times in ${RULES.repeatDays} days`).join('; ') + tail;
    case 'heals':
      return shown.map(h => `${h.target ?? 'a heal target'} healed ${h.count} times in ${RULES.repeatDays} days (a lasting fix is due)`).join('; ') + tail;
    case 'week':
      return shown.map(h => `Claude ${h.limit} projected at ${h.projected}% by its reset${h.rateHours === null ? '' : ` at the last ${h.rateHours} h rate`}${resets(h.resetsAt, now)}`).join('; ') + tail;
    case 'session':
      return shown.map(h => `Claude session at ${h.pct}%${resets(h.resetsAt, now)}`).join('; ') + tail;
    case 'expiry':
      return shown.map(h => `Shortcut key ${h.name ?? 'a Shortcut key'} stops working in ${plural(h.days, 'day')} unless used`).join('; ') + tail;
    case 'bundle-soon':
      return list(`${plural(hits.length, 'bundle')} due tomorrow`, h => itemPart(h, `owner ${h.owner}, due ${h.due}`));
    case 'bundle':
      return shown.map(h => bundlePart(h)).join('; ') + tail;
    default:
      return '';
  }
}

// What the bundle path tells the owner, one hit: fixed words around an id, an owner key
// and a date. For the owner to act on, never an instruction to the lead.
const TRIP_WORDS = Object.freeze({
  ledger: 'its ledger could not be read or written',
  'event-without-offer': 'a stored bundle event matches no line of its ledger',
  'unknown-claims': 'two claims in a day named no bundle event',
  token: "the board's write token was removed, replaced or broken while bundles were on",
  redo: 'a third redo was asked for one item'
});
function bundlePart(h) {
  if (h.what === 'tripped') return `the bundle breaker tripped${h.why === null ? '' : ` (${TRIP_WORDS[h.why]})`}: no bundle is offered or claimed until the owner removes the file bundle-tripped`;
  if (h.what === 'cap-two-days') return "the day's six bundle offers were used up two days running";
  const which = itemPart(h, `owner ${h.owner}, due ${h.due}`);
  if (h.what === 'owner-mismatch') return `bundle ${which} was held for an owner mismatch and is not offered again`;
  if (h.what === 'stuck') return `bundle ${which} was offered four times with no claim and is not offered again`;
  return `bundle ${which} was claimed on an earlier day and is still due: no run finished it`;
}

const MORE = '; and more on the page (Heads up)';

// One event's words for a batch of hits: "Heads up (N): " and one part per rule, in
// RULE_ORDER. Every hit is checked here; one that fails is left out and not counted.
// Cut at a rule's boundary to TEXT_MAX; null when no hit passes.
export function proactiveText(hits, { now = Date.now() } = {}) {
  const checked = (Array.isArray(hits) ? hits : []).map(checkHit).filter(Boolean);
  if (checked.length === 0) return null;
  const head = `Heads up (${checked.length}): `;
  const parts = RULE_ORDER
    .map(rule => checked.filter(h => h.rule === rule))
    .filter(list => list.length > 0)
    .map(list => rulePart(list[0].rule, list, now));
  let text = head + parts.join('; ');
  if (text.length <= TEXT_MAX) return text;
  // Whole parts while they fit with room for the closing words.
  text = head;
  let used = 0;
  for (const p of parts) {
    const next = `${text}${used ? '; ' : ''}${p}`;
    if (next.length + MORE.length > TEXT_MAX) break;
    text = next;
    used++;
  }
  // Not even the first part fits (it can't, with PER_RULE named): cut it.
  if (used === 0) text = (head + parts[0]).slice(0, TEXT_MAX - MORE.length);
  return text + MORE;
}

// ---- the idle wake-up (docs/design/2026-11-19-dynamic-projection-idle-wake.md) ----

const MIN_MS = 60e3;
// Its numbers: constants, like RULES. A wake-up goes when fewer than `builds` build runs
// are live (board 1defcada, Jeff 12-17: two builds at all times while the gates pass; a
// review or a research helper is no build, lib/live-agents.mjs, kindOf), the
// session limit is under `sessionPct`, the all-models weekly limit is under `weekPct`
// now, the board holds an open item with no ask, and all of that has held for
// `settleMs`. A model's own weekly limit holds nothing (Jeff, 2026-12-03): at `weekPct`
// or over it is said in the wake-up, so the lead starts runs on another model.
// Before 12-17 only "no agent run live at all" woke the lead, so hours went by with one
// review running and no build, and no wake-up came.
// Whatever the lead's own session is doing (board 638d21d2, 11-20): a lead busy talking
// still gets the cue to start the next run.
//
// The weekly gate is the percent now and nothing else (Jeff, 2026-11-21: "Yes just
// freaking do it but can the weekly at 90"). The day-ahead projection, its reserve per
// day left and the six-hour pace went: they held the wake-up three days running, at 72%
// weekly on 11-21, with the week's runs not going. The limit warnings still say a fast
// pace; this gate only stops the burn-down near the top.
//
// The spacing: `gapMs` after a wake-up a run followed (the cue worked, so the next may
// come once the board is idle again), `everyMs` after one no run followed, the wait
// doubling after each further one up to `backoffMax` times `everyMs`.
//
// The session is there to be used up, so `sessionPct` is not the proactive check's own 75
// (RULES.sessionPct, a heads-up and nothing more). It is 97: past it, one more reading can
// fill the session, and a new run has nothing left to work with. The count follows the pace
// (`paceFloors`, paceFloor below): the further short of full the session is heading by its
// reset, at its last hour's pace, the more builds the wake-up asks for, never more than
// `buildsMax`. The steps were set from a replay of past sessions, so that a raised count
// seldom fills one early.
export const IDLE = Object.freeze({
  builds: 2,
  buildsMax: 4,
  paceFloors: Object.freeze([Object.freeze({ under: 60, builds: 4 }), Object.freeze({ under: 85, builds: 3 })]),
  sessionPct: 97,
  weekPct: WEEKLY_STEPS[0],
  settleMs: 5 * MIN_MS,
  gapMs: 15 * MIN_MS,
  everyMs: 60 * MIN_MS,
  backoffMax: 4
});
// REMOVE WITH THE LEAD'S OLD USAGE GATE. Until the lead's own gate stops asking the owner
// before each agent start from 75% of the session (its next release), a wake-up over 75%
// at night would have the lead start a run whose card may wait unanswered: a card at night
// may wait unanswered until morning.
// So from `fromHour` to `untilHour`, by this machine's clock, the session's stop stays 75.
// Once that release is live: delete this constant, and sessionBarAt gives IDLE.sessionPct.
export const NIGHT_SESSION = Object.freeze({ pct: 75, fromHour: 23, untilHour: 7 });
// The session percent from which no wake-up goes, at a time.
export function sessionBarAt(at) {
  const h = new Date(at).getHours();
  return h >= NIGHT_SESSION.fromHour || h < NIGHT_SESSION.untilHour ? NIGHT_SESSION.pct : IDLE.sessionPct;
}
// The builds the wake-up keeps going for a session heading for `heading` percent by its
// reset (a whole percent; anything else is "not known", and the count is IDLE.builds).
export const paceFloor = heading => (whole(heading, 0, 100) ? IDLE.paceFloors.find(s => heading < s.under)?.builds ?? IDLE.builds : IDLE.builds);
// How many models' own weekly limits a wake-up names, and how one is named: ruleFor's
// name for a weekly limit (lib/limit-warnings.mjs), never the all-models one.
export const IDLE_MODELS_MAX = 3;
// How many builds of the ready list a wake-up names (lib/ready.mjs, forEvent; NEXT §207).
export const IDLE_READY_MAX = 3;
const MODEL_WEEK = /^week \(((?!all models\))[A-Za-z0-9][A-Za-z0-9 .-]{0,23})\)$/;
const MODEL_PCT_MAX = 1000;

// A wake-up's fields, each a whole number in its range, or null when one is not:
// `workable` open items with no ask, `p0` and `p1` of them, `doing` of them in that
// lane, the `session` percent, the all-models weekly percent `week` (a wake-up always
// has one: with no all-models weekly limit read there is none; Ultron's L1, 11-19; said
// rounded, so up to the step itself),
// `unanswered`, the wake-ups made since a run was last seen, and the live runs by kind
// (board 1defcada): `builds` (under the count its `heading` gives, IDLE.builds with none,
// or there is no wake-up), `reviews` and
// `others` (lib/live-agents.mjs, kindOf; a run whose kind can't be told, one with no meta
// file, is an other). No id, no word from
// the board. Two more when the back-off started again since the last wake-up (board
// e10a01ed), each kept only when it passes and left out otherwise (the wake-up still
// goes): `ownerAt`, the time of the owner's last chat message since then, and `moved`,
// how many repos' branches moved since then (1 or more). And while a subagent of the
// lead's waits on an approval card (board e7427be1; lib/approval-wait.mjs): `waitWho`,
// the session's roster name, `waitRun` the subagent's, `waitTool` a fixed tool label and
// `waitMin` the whole minutes it has waited; the card is kept with the first and the
// last, and a run or a tool that fails its check is left out; the wake-up then says the
// card after the build count.
// And `models` (Jeff, 12-03), the models whose own weekly limit is at
// IDLE.weekPct or over: `[{ name, pct }]`, the name ruleFor's (`week (Fable)`), the
// percent whole. Each is kept only when it passes, the first IDLE_MODELS_MAX of them,
// and the field is left out when none does (the wake-up still goes).
// And `ready` (NEXT §207), the builds of the ready list that could start now, as lib/ready.mjs
// gives them: `[{ id, repo, worktree, design, tree, waited }]`, a board item's id, a repo's name, a
// worktree's folder name, a design file's name, whether that folder is there (`worktree` is null
// when it is not: a name with no folder behind it is not said) and whether the list made the entry
// ready after it had waited on the owner's yes. Each is kept only when every part passes its
// shape, the first IDLE_READY_MAX of them, and the field is left out when none does (the wake-up
// still goes). No title and no word of the board.
export function checkIdle(f) {
  if (!isObject(f) || !whole(f.workable, 1, 100000)) return null;
  for (const k of ['p0', 'p1', 'doing']) if (!whole(f[k], 0, f.workable)) return null;
  if (!whole(f.session, 0, IDLE.sessionPct - 1) || !whole(f.unanswered, 0, 100000)) return null;
  if (!whole(f.week, 0, IDLE.weekPct)) return null;
  // `heading` (NEXT §204): where the session ends at its last hour's pace, a whole
  // percent, left out when it is not known. The count the builds must be under is its own
  // (paceFloor), never a field: a wake-up can't claim a count its heading doesn't give.
  const heading = whole(f.heading, 0, 100) ? f.heading : null;
  if (!whole(f.builds, 0, paceFloor(heading) - 1) || !whole(f.reviews, 0, 100000) || !whole(f.others, 0, 100000)) return null;
  const out = { workable: f.workable, p0: f.p0, p1: f.p1, doing: f.doing, session: f.session, week: f.week, unanswered: f.unanswered, builds: f.builds, reviews: f.reviews, others: f.others };
  if (heading !== null) out.heading = heading;
  if (time(f.ownerAt) !== null) out.ownerAt = f.ownerAt;
  if (whole(f.moved, 1, 1000)) out.moved = f.moved;
  const isName = v => typeof v === 'string' && SAFE_NAME.test(v);
  if (isName(f.waitWho) && whole(f.waitMin, 0, 100000)) {
    out.waitWho = f.waitWho;
    out.waitMin = f.waitMin;
    if (isName(f.waitRun)) out.waitRun = f.waitRun;
    if (TOOL_LABELS.includes(f.waitTool)) out.waitTool = f.waitTool;
  }
  if (Array.isArray(f.models)) {
    const models = f.models
      .filter(m => typeof m?.name === 'string' && MODEL_WEEK.test(m.name) && whole(m.pct, IDLE.weekPct, MODEL_PCT_MAX))
      .slice(0, IDLE_MODELS_MAX).map(m => ({ name: m.name, pct: m.pct }));
    if (models.length > 0) out.models = models;
  }
  if (Array.isArray(f.ready)) {
    const ready = f.ready
      .filter(r => isObject(r) && isItem(r.id) && isRepo(r.repo) && (r.tree === true ? isWorktree(r.worktree) : r.tree === false && r.worktree === null) && isDesign(r.design) && typeof r.waited === 'boolean')
      .slice(0, IDLE_READY_MAX).map(r => ({ id: r.id, repo: r.repo, worktree: r.worktree, design: r.design, tree: r.tree, waited: r.waited }));
    if (ready.length > 0) out.ready = ready;
  }
  return out;
}

// A time as the wake-up says it: the server's 24-hour clock and its zone's short name
// ("21:04 EST", "21:04 GMT+9"), the zone left out if Intl gives none.
export function clockWords(at) {
  const d = new Date(at);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  let zone = '';
  try { zone = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).find(p => p.type === 'timeZoneName')?.value ?? ''; } catch { zone = ''; }
  return zone ? `${hm} ${zone}` : hm;
}

// The wake-up's words: facts in a fixed order, numbers only; null for fields that fail. An item whose
// question the owner dropped has no ask either, and the count can't tell it from the others: only
// the lead's line on the item does (dropIs, lib/answers.mjs).
export const DROPPED_NOTE = 'One that says its question was dropped is not workable while it says so.';
export function idleText(fields) {
  const f = checkIdle(fields);
  if (!f) return null;
  const urgent = [f.p0 > 0 ? `${f.p0} P0` : null, f.p1 > 0 ? `${f.p1} P1` : null].filter(Boolean).join(', ');
  const detail = [urgent, f.doing > 0 ? `${f.doing} in doing` : ''].filter(Boolean).join('; ');
  return `${waitLead(f)} ${plural(f.workable, 'open board item')} ${f.workable === 1 ? 'has' : 'have'} no ask${detail ? ` (${detail})` : ''}. ${DROPPED_NOTE} `
    + `Session at ${f.session}%; weekly (all models) at ${f.week}%.`
    + paceWords(f)
    + modelWords(f)
    + (f.unanswered > 0 ? ` ${plural(f.unanswered, 'idle event')} since the last run.` : '')
    + changedWords(f)
    + readyWords(f);
}

// The builds of the ready list that could start, as the wake-up says them, last: " Ready to start,
// by the ready list (1): item <id>, repo <name>, worktree <name>, design <name>. The ready list
// is a program's record, not the owner's OK for anything." Each entry in that one shape, an id as
// it may be said (saidId), "no worktree yet" in the name's place where the folder is not there,
// and "(it had waited on the owner's yes)" after one the list made ready by itself. Facts only, as
// the rest of the wake-up: what the lead does with them is his standing orders'. Empty with none.
export const READY_TAIL = 'The ready list is a program\'s record, not the owner\'s OK for anything.';
export const READY_WAITED = '(it had waited on the owner\'s yes)';
function readyWords(f) {
  if (f.ready === undefined) return '';
  const one = r => `item ${saidId(r.id)}, repo ${r.repo}, ${r.tree ? `worktree ${r.worktree}` : 'no worktree yet'}, design ${r.design}${r.waited ? ` ${READY_WAITED}` : ''}`;
  return ` Ready to start, by the ready list (${f.ready.length}): ${f.ready.map(one).join('; ')}. ${READY_TAIL}`;
}

// The heads-up that the idle wake-up has been held a long while because the sessions read
// keeps missing something that could hide a live run (lib/proactive.mjs, `sessions-partial`;
// Ultron's 12-07 re-read of L1, his (a)): a folder that can never be listed held the
// wake-up for good, and only the service log said so. Fixed words and the time the spell
// began, never a path, a code or a count from the read. Null when `since` is no time.
export function partialText(since) {
  if (!Number.isFinite(since)) return null;
  return `Idle wake-up held since ${clockWords(since)}: the sessions read keeps missing a transcript folder or a recently written transcript, `
    + 'so a live run could hide in what it missed, and no idle wake-up goes until a read is whole. '
    + 'The JarvisOS server\'s log names what it could not read (its "sessions:" line).';
}

// The models whose own weekly limit is high, as the wake-up says them: " Fable weekly
// at 95%: runs on other models only." Information for the lead's choice of model, never
// a hold. A name the panel gave that is not plain reads "One model". Empty when none.
function modelWords(f) {
  if (f.models === undefined) return '';
  const who = m => { const w = MODEL_WEEK.exec(m.name)[1]; return w === 'one model' ? 'One model' : w; };
  return ` ${f.models.map(m => `${who(m)} weekly at ${m.pct}%`).join(', ')}: runs on other models only.`;
}

// The wake-up's first sentence (board 1defcada): how many build runs are live, under
// IDLE.builds, with the reviews and other runs beside them ("Builds below 2: 0 build runs
// live (1 review)."); then, when a subagent of the lead's waits on an approval card, that
// card.
function waitLead(f) {
  const beside = [f.reviews > 0 ? plural(f.reviews, 'review') : null, f.others > 0 ? plural(f.others, 'other run') : null].filter(Boolean).join(', ');
  const builds = `Builds below ${paceFloor(f.heading)}: ${plural(f.builds, 'build run')} live${beside ? ` (${beside})` : ''}.`;
  if (f.waitWho === undefined) return builds;
  const subject = f.waitRun ?? f.waitWho;
  const where = f.waitRun !== undefined ? ` in ${f.waitWho}'s session` : '';
  return `${builds} Waiting on an approval card: ${subject}'s card${f.waitTool !== undefined ? ` (${f.waitTool})` : ''}${where} has waited ${plural(f.waitMin, 'minute')} unanswered.`;
}

// Where the session is heading, as the wake-up says it: " At the last hour's pace the
// session is heading for 58% by its reset, so the build count is 4, not 2." The count is
// said only when the pace raised it. Empty with no heading.
function paceWords(f) {
  if (f.heading === undefined) return '';
  const floor = paceFloor(f.heading);
  return ` At the last hour's pace the session is heading for ${f.heading}% by its reset${floor > IDLE.builds ? `, so the build count is ${floor}, not ${IDLE.builds}` : ''}.`;
}

// What started the back-off again, as the wake-up says it: " Since the last wake-up: the
// owner wrote in the chat (last at 21:04 EST); 3 repos moved on their branch (a merge
// or a commit)." Empty when neither did.
function changedWords(f) {
  const parts = [
    f.ownerAt !== undefined ? `the owner wrote in the chat (last at ${clockWords(f.ownerAt)})` : null,
    f.moved !== undefined ? `${f.moved === 1 ? '1 repo moved on its branch' : `${f.moved} repos moved on their branch`} (a merge or a commit)` : null
  ].filter(Boolean);
  return parts.length ? ` Since the last wake-up: ${parts.join('; ')}.` : '';
}
