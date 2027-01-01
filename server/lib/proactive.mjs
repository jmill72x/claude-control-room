// The proactive check (docs/design/2026-11-18-proactive-check.md; board a77b4757): a
// pass every 5 minutes with no model and no network, over what this server already
// has. It finds hits (an aging board item, a job that keeps failing, a limit heading
// over, a key about to expire), tells each one once, in one event for the lead
// (lib/events.mjs, `proactive`), and shows the current ones on the page's Heads up
// (GET /api/proactive, lib/proactive-routes.mjs). It never writes the board, never
// pushes to a device and never starts anything.
// Each pass also runs Run B's bundle check (lib/bundle-due.mjs; board 2f194102) on the
// board and usage panel it has just read: that module's own gates, ledger and mode decide
// what it does (in soak, as shipped, it only records), and its heads-ups (`bundle-soon`,
// `bundle`) go out with this check's.
//
// The rules' numbers and the words are in lib/proactive-text.mjs. What this module adds:
// - Detectors, each a plain function over one source.
// - The bookkeeping: a hit's key names its subject; it is told once, until the
//   condition clears (the key is forgotten) or changes materially (its fingerprint
//   changes). A source that can't be read this pass keeps its keys and its last hits.
// - Quiet hours (23:00-07:00 local, the events module's): hits found then are held, and
//   the first pass from 07:00 tells every held hit still current, with anything new, in
//   one event. server.mjs also runs a pass at 07:00 (nextQuietEnd).
// - The state file, data/proactive.json, written by lib/sent-store.mjs (0600, a temp file
//   and a rename).
import { createHash } from 'node:crypto';
import { isQuiet, keyHash, jobName, QUIET_START_HOUR, QUIET_END_HOUR } from './events.mjs';
import { ruleFor, windowOf, SESSION_STEPS, NO_RESET_KEEP_MS } from './limit-warnings.mjs';
import { distinctHeals, UNCOUNTED } from './heal.mjs';
import { isDueDate } from '../todos.mjs';
import { RULES, RULE_ORDER, opaqueId, SAFE_NAME, checkHit, checkIdle, IDLE, IDLE_MODELS_MAX, paceFloor } from './proactive-text.mjs';
import { REPO_NAME } from './to-push.mjs';
import { waitWords } from './approval-wait.mjs';
import { readGate } from './usage-gate.mjs';
import { failedSince } from './health.mjs';
import { sessionsMayHideRun, RUN_KINDS } from './live-agents.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const CHECK_EVERY_MS = 5 * MIN;
// Two run times within this are one run: job-status's times wobble by up to 36 s.
export const SAME_RUN_MS = 2 * MIN;
// What the state file keeps at most; past this the oldest go.
export const STATE_MAX = Object.freeze({ board: 3000, jobs: 300, runs: 64, hits: 1000, heads: 64 });
// A reset of the idle back-off that no wake-up or run has used within this goes, so a
// wake-up much later never says an old message or merge (its back-off stays reset).
export const RESET_KEEP_MS = 12 * HOUR;
// A told weekly key with no reset in it is kept this long (a session's: NO_RESET_KEEP_MS).
export const WEEK_NO_RESET_KEEP_MS = DAY;
export const STATE_VERSION = 1;
// The board file unreadable on more passes in a row than this is said once in the log
// (Ultron's L6, 11-18); its last hits stay meanwhile.
export const BOARD_MISSES_SAID = 3;
// What events.proactive answers when it took the hits (Ultron's L1, 11-18). `held` (the
// caps) and `off` (the kill switch) took nothing, so those hits stay unsent and are
// offered again on the next pass. `coalescing` no longer counts (Ultron's N2, 11-18): a
// batch waiting out a window could still be held, dropped or fail, and the events module
// no longer coalesces heads-ups anyway, so only an event that exists is sent.
export const SENT_STATUSES = Object.freeze(['made']);
// How long the idle wake-up may be held as `sessions-partial` before the lead gets one
// heads-up that says so, counted from the last live run (idleStep, tellPartial; Ultron's
// 12-07 re-read of L1, his (a); his 12-08 L1).
export const PARTIAL_TELL_MS = 2 * HOUR;

const OPEN_LANES = new Set(['idea', 'doing']);
// A launchd job's alert key's prefix (lib/alerts.mjs): `cron:launchd:<label>`.
const LAUNCHD_KEY = 'cron:launchd:';
const ASK_KINDS = new Set(['decide', 'do', 'word']);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = v => typeof v === 'number' && Number.isFinite(v);
const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);

// "2026-11-18", the local day of `at`.
export function localDay(at) {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Whole days from one local day to a later one (dates only, no clock: DST-proof).
export function daysBetween(from, to) {
  const ms = d => { const [y, m, x] = d.split('-').map(Number); return Date.UTC(y, m - 1, x); };
  return Math.round((ms(to) - ms(from)) / DAY);
}
// The band a count is told at: 3, 6, 12, 24, ... (a hit fires again only on a new band).
export function band(count, first = RULES.repeatCount) {
  if (!Number.isInteger(count) || count < first) return null;
  let b = first;
  while (b * 2 <= count) b *= 2;
  return b;
}
// The next 07:00 local after `now`, plus a few seconds so the pass is past the edge.
export function nextQuietEnd(now, end = QUIET_END_HOUR) {
  const d = new Date(now);
  d.setHours(end, 0, 5, 0);
  if (d.getTime() <= now) { d.setDate(d.getDate() + 1); d.setHours(end, 0, 5, 0); }
  return d.getTime();
}

// One extra pass at a given time (board e10a01ed): when the owner writes, or a pass
// says a reset's wait ends (`idleNextAt`), server.mjs asks for a pass then, so the
// wake-up comes at the end of the settle, not up to 5 minutes after. Only the earliest
// asked is kept; a time already past, or more than `maxAheadMs` off, is not taken (the
// 5-minute passes cover it). The timer is unref'd.
export function createSoonPass({ run, clock = () => Date.now(), maxAheadMs = 20 * MIN, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null;
  let dueAt = null;
  return {
    at(time) {
      const now = clock();
      if (!finite(time) || time <= now || time - now > maxAheadMs) return false;
      if (timer !== null && dueAt <= time) return false;
      if (timer !== null) clearTimer(timer);
      dueAt = time;
      timer = setTimer(() => { timer = null; dueAt = null; return run(); }, time - now);
      timer?.unref?.();
      return true;
    },
    get dueAt() { return dueAt; }
  };
}

// config.proactive = { "enabled": true }. Absent is unset (off); false is off.
export function readProactiveConfig(config) {
  const problems = [];
  const raw = config?.proactive;
  if (raw === undefined || raw === null) return { on: false, state: 'unset', problems };
  if (!isObject(raw)) { problems.push('proactive is not an object; the proactive check stays off'); return { on: false, state: 'off', problems }; }
  for (const k of Object.keys(raw)) if (k !== 'enabled' && k !== 'idle') problems.push(`proactive.${k} is not a setting (only "enabled" and "idle"); it is ignored`);
  const idle = readIdleConfig(raw.idle, problems);
  if (raw.enabled === true) return { on: true, state: 'on', idle, problems };
  if (raw.enabled !== false && raw.enabled !== undefined) problems.push('proactive.enabled must be true or false; the proactive check stays off');
  return { on: false, state: 'off', idle, problems };
}

// proactive.idle = { "enabled": true, "quietHours": true }: the idle wake-up. Absent or
// not enabled, none goes. `quietHours` (true unless it is exactly false) keeps
// 23:00-07:00 free of them; false lets them go at night too.
function readIdleConfig(raw, problems) {
  const off = { on: false, quietHours: true };
  if (raw === undefined || raw === null) return off;
  if (!isObject(raw)) { problems.push('proactive.idle is not an object; the idle wake-up stays off'); return off; }
  for (const k of Object.keys(raw)) if (k !== 'enabled' && k !== 'quietHours') problems.push(`proactive.idle.${k} is not a setting (only "enabled" and "quietHours"); it is ignored`);
  if (raw.quietHours !== undefined && typeof raw.quietHours !== 'boolean') problems.push('proactive.idle.quietHours must be true or false; quiet hours stay on');
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') problems.push('proactive.idle.enabled must be true or false; the idle wake-up stays off');
  return { on: raw.enabled === true, quietHours: raw.quietHours !== false };
}

// Whether passes run, and the start line (Ultron's L5, 11-18). A hit reaches someone
// only through the events path (the lead) or GET /api/proactive (a paired device); the
// server makes both only with the chat on, so with neither there is nobody to tell and
// no pass runs, rather than a page nobody can read.
const hh = h => `${String(h).padStart(2, '0')}:00`;
// `reviewers`: the roster's review agents' keys (lib/roster.mjs), whose runs never count as
// builds (board 1defcada); the line says them, or that none is set, since with none every
// roster agent's run but the lead's counts as one, a review too.
export function proactiveStart({ settings, events = false, devices = false, killFile = false, reviewers = null }) {
  if (!settings?.on) return { run: false, line: `proactive: ${settings?.state ?? 'off'}` };
  if (!events && !devices) return { run: false, line: 'proactive: on in config, but no passes run: the chat is off, so there is no events path and no paired device to read the hits' };
  const where = events ? 'events on' : "events off: hits show only on a paired device's Heads up";
  const kill = killFile ? ' (the kill file is there: no passes)' : '';
  const reviews = !Array.isArray(reviewers) ? '' : reviewers.length > 0 ? `, reviews by ${reviewers.join(', ')} are no builds` : ', no roster.reviewers in config: every roster agent\'s run but the lead\'s is a build';
  const idle = !settings.idle?.on ? 'idle wake-up off' : `idle wake-up on (${settings.idle.quietHours ? `not ${hh(QUIET_START_HOUR)}-${hh(QUIET_END_HOUR)}` : 'nights too'}; below ${IDLE.builds} builds, up to ${IDLE.buildsMax} by the session's pace${reviews})`;
  return { run: true, line: `proactive: on, every ${CHECK_EVERY_MS / MIN} min, quiet ${hh(QUIET_START_HOUR)}-${hh(QUIET_END_HOUR)} held to ${hh(QUIET_END_HOUR)}; ${where}; ${idle}${kill}` };
}

// ---- the detectors ----

// An item's fingerprint for "unchanged": every field a writer edits, but not the ask's
// `where`: saying where an ask is done is no progress on it, and labelling the board's
// asks in one go would start every P0's and P1's clock again (board 44267fad). Nor its `asked`
// (asking him again is no progress), nor the item's `next`, a place in the order of builds.
const withoutPlace = ask => { if (!isObject(ask)) return ask ?? null; const { where: _where, asked: _asked, ...rest } = ask; return rest; };
const itemPrint = t => hash([t.text ?? null, t.title ?? null, t.lane ?? null, t.tag ?? null, t.priority ?? null, t.owner ?? null, t.due ?? null, withoutPlace(t.ask)]);
const askPrint = ask => hash([ask.what, ask.kind ?? null]);

// The board's hits, and what the check keeps of it for next time. `seen` is a Map of
// item id to { fp, since, ask, askSince } from the last pass (only open P0/P1 items and
// open items with an ask are kept). A fingerprint first seen now starts its clock now.
// `skipDue(id, due)` says an item's past-due hit is left out this pass: a bundle with a
// live offer or claim (lib/bundle-due.mjs, skipDue; Run B, Ultron's 12-16 M1: never in
// soak, and only for an offer inside its 30 minutes or a claim made that same day, so
// nothing overdue goes silent).
export function boardHits({ todos, seen = new Map(), now, skipDue = () => false, putOff = () => false }) {
  const next = new Map();
  const hits = [];
  const today = localDay(now);
  for (const t of Array.isArray(todos) ? todos : []) {
    if (!isObject(t) || !OPEN_LANES.has(t.lane)) continue;
    const key = typeof t.id === 'number' && Number.isFinite(t.id) ? String(t.id) : t.id;
    if (typeof key !== 'string' || key === '' || next.has(key)) continue;
    // Said only when it has an opaque shape (proactive-text.mjs, OPAQUE_ID): the key
    // stays the id, so the bookkeeping is the same either way.
    const item = opaqueId(key);
    const priority = ['P0', 'P1', 'P2', 'P3'].includes(t.priority) ? t.priority : null;
    if (isDueDate(t.due) && t.due < today && skipDue(key, t.due) !== true) {
      hits.push({ key: `due:${key}`, fp: t.due, rule: 'due', item, priority, due: t.due, late: daysBetween(t.due, today) });
    }
    // Put off by the owner (lib/put-off.mjs): its clocks start anew each pass, so nobody hears
    // of it now, nor on the morning it comes back.
    const prev = putOff(t, now) === true ? undefined : seen.get(key);
    const entry = {};
    if (Object.hasOwn(RULES.staleDays, priority ?? '')) {
      const fp = itemPrint(t);
      entry.fp = fp;
      entry.since = prev && prev.fp === fp && finite(prev.since) && prev.since <= now ? prev.since : now;
      const days = Math.floor((now - entry.since) / DAY);
      if (days >= RULES.staleDays[priority]) hits.push({ key: `stale:${key}`, fp: priority, rule: 'stale', item, priority, lane: t.lane, days });
    }
    if (isObject(t.ask) && typeof t.ask.what === 'string' && t.ask.what.trim() !== '') {
      const fp = askPrint(t.ask);
      entry.ask = fp;
      entry.askSince = prev && prev.ask === fp && finite(prev.askSince) && prev.askSince <= now ? prev.askSince : now;
      const days = Math.floor((now - entry.askSince) / DAY);
      if (days >= RULES.askDays) hits.push({ key: `ask:${key}`, fp, rule: 'ask', item, priority, kind: ASK_KINDS.has(t.ask.kind) ? t.ask.kind : null, days });
    }
    if (entry.fp !== undefined || entry.ask !== undefined) next.set(key, entry);
  }
  return { hits, seen: next };
}

// Failed runs per launchd job (the crons panel after the overlay and the heal runner).
// `jobs` is a Map of label hash to { failing, lastRun, runs } from the last pass. A failed
// run is a row with ok false and no heal hold ahead, counted once per run time (two
// within SAME_RUN_MS are one), or, with no run time, once per turn from not failing to
// failing. A run that is only still going after two hours (`stillRunning`) is no failed run yet:
// it counts when it ends as one. A job missing from the panel keeps its record until its runs age out. A job
// whose alert key (`cron:launchd:<label>`) is in config's `events.excludeKeys` is not
// counted at all and its record goes, as the events module skips it (Ultron's L3, 11-18).
export function jobHits({ crons, jobs = new Map(), now, jobNames = {}, excludeKeys = new Set() }) {
  const excluded = new Set();
  for (const k of excludeKeys) if (typeof k === 'string' && k.startsWith(LAUNCHD_KEY)) excluded.add(keyHash(k.slice(LAUNCHD_KEY.length)));
  const next = new Map();
  for (const [h, st] of jobs) if (!excluded.has(h)) next.set(h, { failing: st.failing, lastRun: st.lastRun, runs: [...st.runs] });
  const named = new Map();
  for (const c of Array.isArray(crons) ? crons : []) {
    if (!isObject(c) || typeof c.label !== 'string' || c.label === '') continue;
    const h = keyHash(c.label);
    if (excluded.has(h)) continue;
    named.set(h, c.label);
    const st = next.get(h) ?? { failing: false, lastRun: null, runs: [] };
    const held = finite(c.holdUntil) && c.holdUntil > now;
    if (c.ok === false && !held && c.stillRunning !== true) {
      const run = finite(failedSince(c)) ? failedSince(c) : null;
      let fresh;
      if (run === null) fresh = !st.failing;
      else if (st.lastRun === null) fresh = !st.failing;
      else fresh = Math.abs(run - st.lastRun) > SAME_RUN_MS;
      if (fresh) st.runs.push(run ?? now);
      if (run !== null) st.lastRun = run;
      st.failing = true;
    } else if (c.ok === true) {
      st.failing = false;
    }
    next.set(h, st);
  }
  const hits = [];
  for (const [h, st] of next) {
    st.runs = st.runs.filter(t => finite(t) && now - t < RULES.repeatDays * DAY && t <= now + MIN).sort((a, b) => a - b).slice(-STATE_MAX.runs);
    if (st.runs.length === 0 && !st.failing) { next.delete(h); continue; }
    const b = band(st.runs.length);
    if (b === null) continue;
    hits.push({ key: `fails:${h}`, fp: String(b), rule: 'fails', job: named.has(h) ? jobName(named.get(h), { jobNames }) : null, count: st.runs.length });
  }
  return { hits, jobs: next };
}

// The heal ledger's healed instances (lib/heal.mjs, distinctHeals) per target in the
// last 14 days: the self-healing design's "3 in 14 days" (§5.6). `nameOf(target)` is
// the target's name from config, or null. An update that went in (loop 3's, by a tap or by a yes) answered
// no fault, so it is no repair and is left out before the instances are told apart.
export function healHits({ lines, now, nameOf = () => null }) {
  const counts = new Map();
  for (const l of distinctHeals((Array.isArray(lines) ? lines : []).filter(l => !UNCOUNTED.has(l.class)))) {
    if (!finite(l.at) || now - l.at >= RULES.repeatDays * DAY || typeof l.target !== 'string') continue;
    counts.set(l.target, (counts.get(l.target) ?? 0) + 1);
  }
  const hits = [];
  for (const [target, count] of counts) {
    const b = band(count);
    if (b === null) continue;
    hits.push({ key: `heals:${target}`, fp: String(b), rule: 'heals', target: nameOf(target), count });
  }
  return hits;
}

// The usage panel's limits ({ label, pct, resetsAt, pace }). A told usage key is kept
// until its window ends (`keepUntil`), so a reading that dips and returns tells nothing
// twice. A session hit at a limit warning's first step or over is `silent`: that warning
// already makes the lead's event (lib/limit-warnings.mjs), and the phone's push.
export function usageHits({ limits, now }) {
  const hits = [];
  for (const l of Array.isArray(limits) ? limits : []) {
    const rule = ruleFor(l?.label);
    if (!rule || !finite(l.pct)) continue;
    const win = windowOf(l.resetsAt);
    if (win !== null && win <= now) continue;
    if (rule.name === 'session') {
      if (l.pct < RULES.sessionPct) continue;
      hits.push({ key: `session:${win ?? '-'}`, fp: '1', rule: 'session', pct: Math.round(l.pct), resetsAt: win, keepUntil: win ?? now + NO_RESET_KEEP_MS, silent: l.pct >= SESSION_STEPS[0] });
    } else {
      const p = l.pace;
      if (!finite(p?.projectedPct) || !(p.projectedPct > RULES.weekProjectedPct) || !finite(p.elapsed) || p.elapsed < RULES.weekMinElapsed) continue;
      // With the span of the recent rate it rests on, when it does (lib/pace.mjs).
      const rateHours = p.basis === 'recent' && p.basisMs > 0 ? Math.max(1, Math.round(p.basisMs / HOUR)) : null;
      hits.push({ key: `week:${l.label}:${win ?? '-'}`, fp: '1', rule: 'week', limit: rule.name, projected: Math.round(p.projectedPct), rateHours, resetsAt: win, keepUntil: win ?? now + WEEK_NO_RESET_KEEP_MS });
    }
  }
  return hits;
}

// Working Shortcut keys (lib/shortcut-keys.mjs, list) whose idle expiry is near.
export function expiryHits({ keys, now }) {
  const hits = [];
  for (const k of Array.isArray(keys) ? keys : []) {
    if (!isObject(k) || k.revokedAt || k.expired || !finite(k.expiresAt) || typeof k.id !== 'string' || k.id === '') continue;
    const left = k.expiresAt - now;
    if (left <= 0 || left > RULES.expiryDays * DAY) continue;
    hits.push({ key: `key-expiry:${k.id}`, fp: localDay(k.expiresAt), rule: 'expiry', what: 'shortcut-key', name: typeof k.name === 'string' && SAFE_NAME.test(k.name) ? k.name : null, expiresAt: k.expiresAt, days: Math.ceil(left / DAY) });
  }
  return hits;
}

// ---- the idle wake-up (docs/design/2026-11-19-dynamic-projection-idle-wake.md) ----

// Whether the board sits idle with room to work, from this pass's readings: `sessions`
// and `usage` are the cache's panels ({ status, data }), `todos` the board file's list
// or null when it could not be read. The answer is `{ state }`, the first of these that
// holds, and with `idle` the wake-up's `fields` (lib/proactive-text.mjs, checkIdle):
//   sessions-not-current  the live agents list was not read this pass
//   running               IDLE.builds build runs or more are live (lib/live-agents.mjs,
//                         each row's `kind`; board 1defcada), counting as one a row of no
//                         known kind and a live subagent the list could not show
//                         (`unplaced` with no row: one with no .meta.json), or the list
//                         was cut at MAX_LIVE (`more`); with the list's `runs`. Reviews
//                         and research helpers never hold the wake-up: with fewer builds
//                         it goes on (the rest of this list) and says the counts
//   sessions-partial      the pass that made the list missed a root, a folder, or a
//                         transcript or meta file written in the last ~2 hours, or the
//                         panel can't show that it didn't (no `unplaced` count, no list
//                         of roots, no `unreadableRecent` of 0): a run may be live that
//                         the list leaves out (board ee36c2b0; lib/live-agents.mjs,
//                         sessionsMayHideRun; Ultron's 12-07 L1)
//   approval-wait         the lead's own thread waits on an approval card (board
//                         e7427be1; lib/approval-wait.mjs, `approvals`, own): an event
//                         can't reach him until it is answered, and would say something
//                         stale when it did; `wait` is the oldest such card, for the log
//   usage-not-current     the usage panel was not read this pass, or has no session
//                         limit, or no all-models weekly limit with a percent (Ultron's
//                         L1, 11-19)
//   session-high          the session limit is at its stop or over (IDLE.sessionPct; with
//                         its `pct` and that `bar`)
//   week-high             the weekly limit that covers every model is at IDLE.weekPct or
//                         over now (Jeff, 11-21: no projection, no reserve, no pace);
//                         `limit` is its name (lib/limit-warnings.mjs, ruleFor) and pct,
//                         for the log line (heldWords)
//   board-unreadable      the board file could not be read
//   no-work               no open item (idea or doing) without an ask
// Only the all-models weekly limit holds the wake-up (Jeff, 12-03: runs on one model
// should not stop because another model's own weekly limit is high; that day all models
// stood at 76% and one model's at 95%, and the wake-up was held). A model's own weekly
// limit never holds it, at 100% either: one at IDLE.weekPct or over goes in the fields
// as `models` (its ruleFor name and whole percent, highest first, IDLE_MODELS_MAX at
// most), and the wake-up says it so the lead starts runs on another model. With no
// all-models limit read the usage can't tell, whatever the models' own limits say.
// A source that can't be read never reads as idle. The lead's own session is not read
// (board 638d21d2, 11-20): a lead talking with the owner still gets the cue, since the
// runs it starts are what burn the board down. A card a subagent of his waits on goes
// in the wake-up's fields (`waitWho`, `waitRun`, `waitTool`, `waitMin`: the oldest), so
// it says the card after the build count; `approvals` is approvalWaits' list. The live
// runs by kind go in the fields too (`builds`, `reviews`, `others`).
export function idleCheck({ sessions, usage, todos, now, approvals = [] }) {
  const live = sessions?.status === 'ok' ? sessions.data?.liveAgents : null;
  if (!isObject(live) || !Array.isArray(live.runs)) return { state: 'sessions-not-current' };
  const { bar, heading, floor } = paceNow(usage, now);
  // Builds below IDLE.builds (board 1defcada, Jeff 12-17): a review or a research helper
  // live no longer holds the wake-up; only IDLE.builds runs that are, or may be, builds do.
  // A row with no kind the list knows may be one, and so may a live subagent with no meta
  // file (`unplaced` past the listed rows in no named session); a list cut at MAX_LIVE
  // (`more`) holds, since its unlisted rows can't be counted.
  const runs = live.runs;
  if (Number.isInteger(live.more) && live.more > 0) return { state: 'running', runs };
  const count = kind => runs.filter(r => r?.kind === kind).length;
  const builds = count('build');
  const unknown = runs.filter(r => !RUN_KINDS.includes(r?.kind)).length;
  if (builds + unknown >= floor) return { state: 'running', runs };
  // Fewer listed is "builds below" only when the read missed nothing that could hold a
  // live run (board ee36c2b0; Ultron's 12-07 L1: a path that never reads, a week-old
  // transcript, a broken meta file, held the wake-up for days).
  if (!Number.isInteger(live.unplaced) || sessionsMayHideRun(sessions.data)) return { state: 'sessions-partial' };
  const bare = bareRuns(live);
  if (builds + unknown + bare >= floor) return { state: 'running', runs };
  const kinds = { builds, reviews: count('review'), others: count('other') + unknown + bare };
  const waits = (Array.isArray(approvals) ? approvals : []).filter(w => isObject(w) && finite(w.since) && typeof w.who === 'string');
  const own = waits.find(w => w.own === true);
  if (own) return { state: 'approval-wait', wait: own, now };
  // (One just answered in JarvisOS, the answer on its way, is not said to wait.)
  const sub = waits.find(w => w.answer?.state !== 'sent') ?? null;

  // The panel as the gate reads it (lib/usage-gate.mjs, readGate), the same reading the
  // usage-gate alert says when it holds here (lib/alerts.mjs).
  const gate = readGate(usage);
  if (gate.state === 'not-read' || gate.state === 'no-session') return { state: 'usage-not-current' };
  const { session } = gate;
  if (session.pct >= bar) return { state: 'session-high', pct: session.pct, bar };
  if (gate.state !== 'ok') return { state: 'usage-not-current' };
  const { all } = gate;
  const models = gate.models.filter(m => m.pct >= IDLE.weekPct).map(m => ({ name: m.name, pct: Math.round(m.pct) }));
  if (all.pct >= IDLE.weekPct) return { state: 'week-high', limit: all };

  if (!Array.isArray(todos)) return { state: 'board-unreadable' };
  const fields = { workable: 0, p0: 0, p1: 0, doing: 0, session: Math.round(session.pct), week: Math.round(all.pct), ...kinds, ...(heading === null ? {} : { heading }) };
  if (models.length > 0) fields.models = models.sort((a, b) => b.pct - a.pct).slice(0, IDLE_MODELS_MAX);
  if (sub) Object.assign(fields, { waitWho: sub.who, waitMin: Math.max(0, Math.floor((now - sub.since) / MIN)), ...(sub.run ? { waitRun: sub.run } : {}), ...(sub.tool ? { waitTool: sub.tool } : {}) });
  for (const t of todos) {
    if (!isObject(t) || !OPEN_LANES.has(t.lane) || (t.ask !== undefined && t.ask !== null)) continue;
    fields.workable++;
    if (t.priority === 'P0') fields.p0++;
    if (t.priority === 'P1') fields.p1++;
    if (t.lane === 'doing') fields.doing++;
  }
  return fields.workable === 0 ? { state: 'no-work' } : { state: 'idle', fields };
}

// The session's stop, and at `now` the build count the pace gives (NEXT §204):
// { bar, heading, floor }. `heading` is where the session ends at its last hour's pace, a
// whole percent: the top of the usage panel's own `heading` (lib/pace.mjs, sessionHeading:
// the fastest third of the hour, so the count rises only when even that falls short), or
// null when the panel has none (an uneven hour, the window's first hour), its window is
// over, or a limit would hold the wake-up anyway. `floor` is then IDLE.builds: the count
// rises only where a wake-up can go, so two builds at a held limit still read as enough.
export function paceNow(usage, now) {
  const bar = IDLE.sessionPct;
  const gate = readGate(usage);
  const h = gate.state === 'ok' && gate.session.pct < bar && gate.all.pct < IDLE.weekPct ? gate.session.heading : null;
  const heading = isObject(h) && finite(h.high) && h.high >= 0 && finite(h.endsAt) && h.endsAt > now ? Math.round(Math.min(100, h.high)) : null;
  return { bar, heading, floor: paceFloor(heading) };
}

// Whether the live runs answer the last wake-up (board 6221fa3c, Ultron's 11-20 L1): a run
// in the lead's own session (lib/live-agents.mjs gives a session named as the lead's the
// roster's name, `leadName`), not a routine's (`direct`), that started at or after the
// wake-up went (`sentAt`). A run of another session, a routine's, or the lead's from
// before is no answer: when any live run counted, a lead that could not act (blocked on
// every repo) was woken again at the 15-minute gap whenever a terminal ran something, up to
// the ledger's 48 a day. A lead run in a session not yet named (before its name line) is
// left out too: the back-off then runs on, the safe side. With no wake-up sent yet, any
// run of the lead's counts.
export function answersWakeUp(runs, leadName, sentAt) {
  if (typeof leadName !== 'string' || leadName === '') return false;
  return (Array.isArray(runs) ? runs : []).some(r => isObject(r) && r.direct !== true && r.session === leadName
    && finite(r.start) && (!finite(sentAt) || r.start >= sentAt));
}

// The live runs a sessions panel read this pass lists ([] when it was not read), and
// whether a row is, or may be, a build (lib/live-agents.mjs, kindOf: a row of no known kind
// may be one).
const listedRuns = s => (s?.status === 'ok' && Array.isArray(s.data?.liveAgents?.runs) ? s.data.liveAgents.runs : []);
const mayBuild = r => isObject(r) && (r.kind === 'build' || !RUN_KINDS.includes(r.kind));
// The live subagents with no meta file, past the listed rows in no named session: each may
// be a build. And the count idleCheck holds against the builds to keep going, for a
// sessions panel it found whole: the listed builds, the rows of no known kind, and those.
const bareRuns = live => Math.max(0, live.unplaced - live.runs.filter(r => r?.direct !== true && r?.session === null).length);
const liveBuilds = s => s.data.liveAgents.runs.filter(r => r?.kind === 'build' || !RUN_KINDS.includes(r?.kind)).length + bareRuns(s.data.liveAgents);

// How many builds run, as idleCheck counts them, or null when nobody can tell (lib/filled.mjs).
// At IDLE.builds or more it is "at least": a list that was cut has more.
export function buildsLive(sessions) {
  const live = sessions?.status === 'ok' ? sessions.data?.liveAgents : null;
  if (!isObject(live) || !Array.isArray(live.runs)) return null;
  const listed = live.runs.filter(r => r?.kind === 'build' || !RUN_KINDS.includes(r?.kind)).length;
  if (Number.isInteger(live.more) && live.more > 0) return Math.max(listed, IDLE.builds);
  if (listed >= IDLE.builds) return listed;
  return !Number.isInteger(live.unplaced) || sessionsMayHideRun(sessions.data) ? null : liveBuilds(sessions);
}

// The lead's last request from a sessions panel read this pass, or null (for the view).
const leadLastOf = s => (s?.status === 'ok' && finite(s.data?.agentWork?.leadLast) ? s.data.agentWork.leadLast : null);

// A span as the log says it: "40 min", "2 h", "2 h 35 min" (whole minutes, rounded).
export function spanWords(ms) {
  const m = Math.max(0, Math.round(ms / MIN));
  if (m < 60) return `${m} min`;
  return m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
const tenth = v => Math.round(v * 10) / 10;

// What holds the idle wake-up, as the log line says it (board 5c27ade0): the reason's
// numbers from this pass, never a name or a title from outside. `found` is idleCheck's
// answer, or for the step's own reasons `{ state, nextAt, unanswered, now }`.
export function heldWords(found) {
  switch (found?.state) {
    case 'killed': return 'the kill file idle-off, or the all-stop autonomy-off, is there';
    case 'sessions-not-current': return 'the live agents list was not read this pass';
    case 'sessions-partial': return 'the sessions read missed a folder or a recent transcript this pass, so a run may be live';
    case 'approval-wait': return `${found.wait ? waitWords(found.wait, found.now) : 'an approval card of the lead\'s'} waits on the owner, and a wake-up can't reach the lead until it is answered`;
    case 'usage-not-current': return 'the usage panel was not read this pass, or has no session or all-models weekly percent';
    case 'session-high': return `the session limit at ${tenth(found.pct)}%, its bar ${found.bar ?? IDLE.sessionPct}%`;
    case 'week-high': return `${found.limit?.name ?? 'a weekly limit'} at ${tenth(found.limit?.pct)}%, its bar ${IDLE.weekPct}%`;
    case 'board-unreadable': return 'the board file could not be read';
    case 'no-work': return 'no open item without an ask';
    case 'quiet-hours': return `quiet ${hh(QUIET_START_HOUR)}-${hh(QUIET_END_HOUR)}, nights off in config; the ${hh(QUIET_END_HOUR)} pass decides afresh`;
    case 'waiting': return `${found.reset ? 'the back-off started again since the last one' : found.unanswered === 0 ? 'a run followed the last one' : `${found.unanswered} unanswered since the last run`}; the next in ${spanWords(found.nextAt - found.now)}`;
    case 'no-events': return 'the events module is off';
    default: return found?.state ?? 'unknown';
  }
}

// The reasons that hold the wake-up and are logged once a spell. Not here: `running`
// (the burn-down is working, and the spell it interrupts goes on when it ends),
// `settling` (one pass by design after any run), `off` (said at start), and `sent` /
// `not-sent`, which have their own lines.
export const HELD_STATES = Object.freeze(['killed', 'sessions-not-current', 'sessions-partial', 'approval-wait', 'usage-not-current', 'session-high', 'week-high', 'board-unreadable', 'no-work', 'quiet-hours', 'waiting', 'no-events']);

// A heal target's name for a hit (config's `heal.targets`, a Map by label of { id,
// label }): its job's name from config's `jobs`, else its id when that is a plain name.
export function targetNamer(targets, jobNames = {}) {
  return id => {
    if (typeof id !== 'string') return null;
    for (const t of targets?.values?.() ?? []) {
      if (t?.id !== id) continue;
      return jobName(t.label, { jobNames }) ?? (SAFE_NAME.test(id) ? id : null);
    }
    return null;
  };
}

// Which source a key belongs to, for "could it be seen this pass".
const SOURCE_OF = { due: 'board', ask: 'board', stale: 'board', fails: 'jobs', heals: 'heals', week: 'usage', session: 'usage', 'key-expiry': 'keys', 'bundle-soon': 'bundles', bundle: 'bundles' };
export const sourceOf = key => { const kind = String(key).split(':')[0]; return Object.hasOwn(SOURCE_OF, kind) ? SOURCE_OF[kind] : null; };

// ---- the state file ----

const emptyIdle = () => ({ since: null, sentAt: null, unanswered: 0 });
// What resets the idle wake-up's back-off (board e10a01ed): the owner's last chat message
// seen (`ownerSeen`), each repo's branch and commit as hashes (`heads`, by repo name), and
// the reset waiting for the next wake-up (`reset`: when it began, the owner's last
// message in it, the repos that moved), or null.
const emptyWake = () => ({ ownerSeen: null, heads: new Map(), reset: null });
const emptyState = () => ({ board: new Map(), jobs: new Map(), hits: new Map(), idle: emptyIdle(), wake: emptyWake() });
const entries = v => (Array.isArray(v) ? v.filter(e => Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' && isObject(e[1])) : []);
const timeOrNull = v => (finite(v) ? v : null);

// The file's contents, cleaned entry by entry; anything unreadable is left out.
export function cleanState(raw) {
  const s = emptyState();
  if (!isObject(raw) || raw.v !== STATE_VERSION) return s;
  for (const [id, e] of entries(raw.board).slice(-STATE_MAX.board)) {
    const out = {};
    if (typeof e.fp === 'string' && finite(e.since)) { out.fp = e.fp; out.since = e.since; }
    if (typeof e.ask === 'string' && finite(e.askSince)) { out.ask = e.ask; out.askSince = e.askSince; }
    if (out.fp !== undefined || out.ask !== undefined) s.board.set(id, out);
  }
  for (const [h, e] of entries(raw.jobs).slice(-STATE_MAX.jobs)) {
    if (!/^[0-9a-f]{16}$/.test(h)) continue;
    s.jobs.set(h, { failing: e.failing === true, lastRun: timeOrNull(e.lastRun), runs: (Array.isArray(e.runs) ? e.runs : []).filter(finite).slice(-STATE_MAX.runs) });
  }
  for (const [key, e] of entries(raw.hits).slice(-STATE_MAX.hits)) {
    if (sourceOf(key) === null || typeof e.fp !== 'string' || !finite(e.firstAt)) continue;
    s.hits.set(key, { fp: e.fp, firstAt: e.firstAt, toldAt: timeOrNull(e.toldAt), heldAt: timeOrNull(e.heldAt), keepUntil: timeOrNull(e.keepUntil), silent: e.silent === true });
  }
  // The idle wake-up's: since when the board has sat idle, when the last one went, and
  // how many went since a run was last seen.
  if (isObject(raw.idle)) s.idle = { since: timeOrNull(raw.idle.since), sentAt: timeOrNull(raw.idle.sentAt), unanswered: Number.isInteger(raw.idle.unanswered) && raw.idle.unanswered > 0 ? Math.min(raw.idle.unanswered, 1000) : 0, ...(raw.idle.busy === true ? { busy: true } : {}) };
  // The back-off's reset (board e10a01ed). A file from before it has no `wake`: the
  // owner's messages then count from the last wake-up, and each repo is first seen now.
  if (isObject(raw.wake)) {
    s.wake.ownerSeen = timeOrNull(raw.wake.ownerSeen);
    for (const [name, e] of entries(raw.wake.heads).slice(-STATE_MAX.heads)) {
      if (REPO_NAME.test(name) && HASH16.test(e.b ?? '') && HASH16.test(e.c ?? '')) s.wake.heads.set(name, { b: e.b, c: e.c });
    }
    const r = raw.wake.reset;
    if (isObject(r) && finite(r.at)) {
      const repos = [...new Set((Array.isArray(r.repos) ? r.repos : []).filter(n => typeof n === 'string' && REPO_NAME.test(n)))].slice(0, STATE_MAX.heads);
      s.wake.reset = { at: r.at, ownerAt: timeOrNull(r.ownerAt), repos };
    }
  }
  return s;
}
const HASH16 = /^[0-9a-f]{16}$/;
const stateToFile = s => ({ v: STATE_VERSION, board: [...s.board], jobs: [...s.jobs], hits: [...s.hits], idle: { ...s.idle }, wake: { ownerSeen: s.wake.ownerSeen, heads: [...s.wake.heads], reset: s.wake.reset && { ...s.wake.reset, repos: [...s.wake.reset.repos] } } });

// ---- the check ----

// `readBoard()` gives the board file's text (never the board store, whose read can
// write); `snapshot()` the cache's panels; `healLines()` the heal ledger's lines;
// `healTargetName(id)` a target's name from config; `shortcutKeys()` the keys' list or
// null; `store` { read, write } (lib/sent-store.mjs); `events()` the events module or
// null (the chat off); `excludeKeys` config's `events.excludeKeys`; `killed()` the kill
// file.
export function createProactive({
  settings = { on: false, state: 'unset' },
  readBoard,
  // Whether the owner put a board item off (lib/put-off.mjs, holds): its open ask and its
  // standing still are not hits until it is back. One past its due date can't be put off.
  putOff = () => false,
  snapshot = () => ({}),
  healLines = () => [],
  healTargetName = () => null,
  shortcutKeys = () => null,
  store,
  events = () => null,
  jobNames = {},
  excludeKeys = new Set(),
  killed = () => false,
  // The idle wake-up's own kill file (`idle-off`).
  idleKilled = () => false,
  // Run B's bundle check (lib/bundle-due.mjs; board 2f194102), or null: each pass runs its
  // `step` on this pass's board and usage panel, takes its heads-ups (`hits`) and asks it
  // which past-due hits to leave out (`skipDue`).
  bundle = null,
  // What starts the idle back-off again (board e10a01ed): the times of the first and the
  // last of the owner's chat messages after a time, `{ first, last }` or null
  // (lib/chat-store.mjs, ownerChatAfter), and each repo's branch and commit
  // (collectors/to-push.mjs, heads: a Map by repo name of { branch, oid }).
  ownerChat = () => null,
  repoHeads = () => null,
  // The lead's approval cards (lib/approval-wait.mjs, approvalWaits): [{ who, run, tool,
  // since, own }], or [] when none waits.
  approvalWaits = () => [],
  // The lead's roster name (roster.agents[0].name): only a run of his own session answers
  // an idle wake-up (answersWakeUp, board 6221fa3c). None: no run answers one.
  leadName = null,
  // "Used it all?" (lib/filled.mjs): told each pass's readings, to count idle minutes. It gives
  // nothing back, and nothing here reads it.
  onPass = null,
  // The builds of the ready list that could start now (lib/ready.mjs, forEvent; NEXT §207), for
  // the wake-up to name: a list, or a promise of one. It changes nothing of when a wake-up goes,
  // and one that fails, or gives no list, only leaves the names out.
  ready = () => [],
  clock = () => Date.now(),
  log = console.log
}) {
  let state = emptyState();
  const idleSettings = settings.idle ?? { on: false, quietHours: true };
  // What the idle rule found on the last pass, for the view; and the last status that
  // left a wake-up unsent, so the log says each spell once.
  let idleNow = { state: idleSettings.on ? 'not checked yet' : 'off' };
  let idleUnsentSaid = null;
  // The spell the wake-up is held in (board 5c27ade0): its reason, when it was first seen
  // and whether a line said it. A held line when the reason changes and the new one holds
  // a second pass in a row, a "no longer held" line when a wake-up is next offered;
  // nothing on the passes between. `heard` is a new reason seen on one pass: a reason that
  // flips back and forth (usage-not-current and week-high, Ultron's 11-21 low) or lasts one
  // pass is never said, and the passes the spell does not count (a run, the settle) neither
  // confirm nor forget it. A wake-up sent opens the waiting spell unsaid (its own line gives
  // the next time). In memory only, so the second pass after a restart says what holds it.
  // A said spell that a one-pass reason keeps interrupting is said once more after
  // FLIPS_SAID such flips, naming both (Ultron's 11-21 L1), so a flip is not invisible.
  // The waiting spell a wake-up opens unsaid keeps no count.
  let held = null;
  let heard = null;
  const FLIPS_SAID = 6;
  function holdFor(found, now) {
    if (held?.reason === found.state) {
      if (heard && finite(held.flips) && !held.flipSaid && ++held.flips >= FLIPS_SAID) {
        held.flipSaid = true;
        log(`proactive: the idle wake-up is held (${held.reason}), flipping pass to pass with ${heard.reason}`);
      }
      heard = null;
      return;
    }
    if (heard?.reason !== found.state) { heard = { reason: found.state, since: now }; return; }
    held = { reason: found.state, since: heard.since, said: true, flips: 0, flipSaid: false };
    log(`proactive: the idle wake-up is held (${found.state}): ${heldWords(found)}`);
  }
  function holdEnds(now) {
    if (held?.said) log(`proactive: the idle wake-up is no longer held (${held.reason}, first seen ${spanWords(now - held.since)} ago)`);
    held = null;
    heard = null;
  }
  // This pass's board list (null when unreadable) and panels, for the idle rule.
  let boardNow = null;
  let snapNow = {};
  let loaded = false;
  let savedText = null;
  // Each source's hits from the last pass that could read it, for the page while it can't.
  const lastHits = { board: [], jobs: [], heals: [], usage: [], keys: [], bundles: [] };
  const sources = { board: 'not read yet', jobs: 'not read yet', heals: 'not read yet', usage: 'not read yet', keys: 'not read yet', bundles: bundle ? 'not read yet' : 'none' };
  // When each source was last read, for a row the page shows from an earlier read.
  const readAt = { board: null, jobs: null, heals: null, usage: null, keys: null, bundles: null };
  // The bundle step's failure, said once a spell.
  let bundleFailSaid = false;
  // Passes in a row the board file could not be read, and whether that was said.
  let boardMisses = 0;
  let boardSaid = false;
  let checkedAt = null;
  let lastDelivery = null;
  // The last status that left hits unsent (or 'error' when the event could not be
  // made), so the log says each spell once (Ultron's N3, 11-18, for the error).
  let unsentSaid = null;
  let current = [];
  let queue = Promise.resolve();
  const serial = fn => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };

  async function load() {
    try { state = cleanState(await store.read()); } catch { state = emptyState(); }
    savedText = JSON.stringify(stateToFile(state));
    loaded = true;
  }

  async function save() {
    const text = JSON.stringify(stateToFile(state));
    if (text === savedText) return;
    try {
      await store.write(stateToFile(state));
      savedText = text;
    } catch (err) {
      // The state in memory stands; the next pass writes it again.
      log(`proactive: the state was not saved (${err?.code ?? err?.name ?? 'error'})`);
    }
  }

  // Read every source; a source that can't be read keeps its last hits.
  async function gather(now) {
    let todos = null;
    let why = 'not a list';
    try {
      const parsed = JSON.parse(await readBoard());
      if (Array.isArray(parsed)) todos = parsed;
    } catch (err) { why = err?.code ?? err?.name ?? 'error'; }
    boardNow = todos;
    const snap = snapshot() ?? {};
    snapNow = snap;
    // The bundle check (Run B) before the board's hits, so the past-due hits below see
    // this pass's offers. Its heads-ups need the board: with none read they stay as they
    // were. It never throws by its own word; a failure here costs the pass nothing.
    if (bundle) {
      try {
        await bundle.step({ todos, usage: snap.usage, now });
        if (todos) {
          lastHits.bundles = bundle.hits({ todos, now });
          sources.bundles = 'ok';
        } else sources.bundles = 'not current';
        bundleFailSaid = false;
      } catch (err) {
        sources.bundles = 'not current';
        if (!bundleFailSaid) log(`proactive: the bundle check failed (${err?.code ?? err?.name ?? 'error'}); tried again each pass`);
        bundleFailSaid = true;
      }
    }
    const skipDue = (id, due) => { try { return bundle ? bundle.skipDue(id, due, now) === true : false; } catch { return false; } };
    if (todos) {
      const r = boardHits({ todos, seen: state.board, now, skipDue, putOff });
      state.board = r.seen;
      lastHits.board = r.hits;
      sources.board = 'ok';
      if (boardSaid) log('proactive: the board file can be read again');
      boardMisses = 0;
      boardSaid = false;
    } else {
      sources.board = 'unreadable';
      boardMisses++;
      // Said once a spell, by its error's code or name only (never the file's text).
      if (boardMisses > BOARD_MISSES_SAID && !boardSaid) {
        boardSaid = true;
        log(`proactive: the board file could not be read on ${boardMisses} passes in a row (${why}); its last hits stay until it can`);
      }
    }

    const crons = snap.crons;
    if (crons?.status === 'ok' && Array.isArray(crons.data)) {
      const r = jobHits({ crons: crons.data, jobs: state.jobs, now, jobNames, excludeKeys });
      state.jobs = r.jobs;
      lastHits.jobs = r.hits;
      sources.jobs = 'ok';
    } else sources.jobs = 'not current';

    try {
      lastHits.heals = healHits({ lines: healLines(), now, nameOf: healTargetName });
      sources.heals = 'ok';
    } catch { sources.heals = 'unreadable'; }

    const usage = snap.usage;
    if (usage?.status === 'ok' && Array.isArray(usage.data?.limits)) {
      lastHits.usage = usageHits({ limits: usage.data.limits, now });
      sources.usage = 'ok';
    } else sources.usage = 'not current';

    // No list (the Shortcut keys off) is none: their hits clear. A list that throws is
    // not current: their hits stay (Ultron's L4, 11-18).
    try {
      const keys = shortcutKeys();
      lastHits.keys = keys ? expiryHits({ keys, now }) : [];
      sources.keys = keys ? 'ok' : 'none';
    } catch { sources.keys = 'not current'; }

    for (const src of Object.keys(sources)) if (isCurrent(src)) readAt[src] = now;

    // Only hits whose fields pass the words' checks go anywhere.
    return Object.values(lastHits).flat().filter(h => checkHit(h) !== null);
  }

  // Whether a source was read this pass (none, for the keys and the bundles, is a reading too).
  const isCurrent = src => sources[src] === 'ok' || ((src === 'keys' || src === 'bundles') && sources[src] === 'none');

  // The idle rule, after the hits: at most one wake-up, when the board has sat idle
  // with room to work for IDLE.settleMs, whatever the lead's own session is doing (board
  // 638d21d2). Not at night unless config says so, and never held for the morning: the
  // 07:00 pass decides afresh. After a wake-up a run followed, the next waits IDLE.gapMs;
  // after one no run followed, IDLE.everyMs, doubling (to IDLE.backoffMax times) with
  // each further one. A build run of the lead's own session started since the last one,
  // seen live, sets the count back to none (answersWakeUp); IDLE.builds build runs live
  // hold it, whoever's, and a review or a helper does neither (board 1defcada).
  async function idleStep(now) {
    if (!idleSettings.on) return { state: 'off' };
    const r = await idleRule(now);
    if (HELD_STATES.includes(r.state)) holdFor(r.state === 'waiting' ? { state: 'waiting', nextAt: r.nextAt, unanswered: r.unanswered, reset: Boolean(r.reset), now } : r.found ?? r, now);
    if (r.state === 'running') partialRun();
    if (r.state === 'sessions-partial') {
      partialFrom ??= now;
      await tellPartial(now);
    }
    return r.found ? { state: r.state } : r;
  }

  // A folder that can never be listed holds the wake-up as `sessions-partial` for good, and
  // only the service log said so (Ultron's 12-07 re-read of L1; Jarvis picked his (a)).
  // Once it has held PARTIAL_TELL_MS with builds below IDLE.builds, the lead gets one heads-up event
  // (lib/events.mjs, idlePartial), on a pass that finds it again. The count starts at the
  // later of the spell's start (`held`, holdFor: from when the reason was first seen; a
  // one-pass flip between does not end it) and `partialFrom`, the first sessions-partial
  // pass since the last pass that found a run live (Ultron's 12-08 L1 on §84): a run
  // between doesn't end the held spell, and counting from the spell's start told the lead
  // "held 2 h" one pass after a long run ended, when the wake-up had been held a few
  // minutes. A run also opens a new count's one heads-up (`told` is cleared), so a read
  // still partial 2 h after the run tells again. Once a count: a new spell (another reason
  // in between, or a wake-up offered) may tell again too. Not made (the kill switch, quiet
  // hours, the module's own spacing, a store that refuses it): asked again each pass, and
  // said in the log once a status.
  let partialFrom = null;
  // `told` and `toldStatus` are read only on a sessions-partial spell (tellPartial), so a
  // run clears them on whatever spell holds; another reason's spell never reads them.
  function partialRun() {
    partialFrom = null;
    if (held) {
      held.told = false;
      held.toldStatus = null;
    }
  }
  async function tellPartial(now) {
    if (held?.reason !== 'sessions-partial' || held.told === true) return;
    // idleStep set `partialFrom` on this pass if no earlier one had.
    const from = Math.max(held.since, partialFrom);
    if (now - from < PARTIAL_TELL_MS) return;
    const ev = events();
    if (!ev || typeof ev.idlePartial !== 'function') return;
    let status;
    try {
      const r = await ev.idlePartial({ since: from }, { nights: !idleSettings.quietHours });
      status = typeof r?.status === 'string' ? r.status : 'unknown';
    } catch (err) {
      status = `error, ${err?.code ?? err?.name ?? 'error'}`;
    }
    if (SENT_STATUSES.includes(status)) {
      held.told = true;
      log(`proactive: the idle wake-up has been held (sessions-partial) ${spanWords(now - from)}; a heads-up to the lead's event (${status})`);
    } else if (held.toldStatus !== status) {
      held.toldStatus = status;
      log(`proactive: the heads-up that the idle wake-up is held (sessions-partial) was not sent (${status}); offered again each pass`);
    }
  }

  // What happened since the last wake-up that may have freed work (board e10a01ed, 11-24:
  // a wake-up found every repo blocked behind a staged branch, the owner's C&P freed three
  // eight minutes later, and the back-off kept the next one two hours off). Two signals:
  // a chat message from the owner newer than the last wake-up and the last one seen; and
  // a repo whose checkout's branch moved to another commit (a merge or a commit landing),
  // the same branch as last read. Either sets the back-off to none (`unanswered` 0) and
  // starts a reset, which the next wake-up says and ends. A live run ends one unsaid: the
  // lead is working. The marks move every pass, a run's included, so nothing counts twice.
  // A repo first seen, or on another branch than last time, is a new mark, not a move.
  function noteSignals(now, running) {
    const w = state.wake;
    const sentAt = state.idle.sentAt;
    // The first message since the marks is the settle's start; the last is the words'.
    // With no mark yet (no wake-up made and no message seen), the newest is the mark.
    let owner = null;
    const after = Math.max(w.ownerSeen ?? -Infinity, sentAt ?? -Infinity);
    let got = null;
    try { got = ownerChat(after); } catch { got = null; }
    // A message stamped more than a minute ahead (the clock set back) is not read, so it
    // can't hold the mark ahead of every later one.
    if (isObject(got) && finite(got.first) && finite(got.last) && got.first > after && got.last <= now + MIN) {
      if (after !== -Infinity) owner = got;
      w.ownerSeen = got.last;
    }
    const moved = [];
    let heads = null;
    try { heads = repoHeads(); } catch { heads = null; }
    if (heads instanceof Map) {
      for (const [name, h] of heads) {
        if (typeof name !== 'string' || !REPO_NAME.test(name) || !isObject(h) || typeof h.branch !== 'string' || typeof h.oid !== 'string') continue;
        const mark = { b: hash(['branch', h.branch]), c: hash(['commit', h.oid]) };
        const was = w.heads.get(name);
        if (was && was.b === mark.b && was.c !== mark.c) moved.push(name);
        w.heads.delete(name);
        w.heads.set(name, mark);
      }
      while (w.heads.size > STATE_MAX.heads) w.heads.delete(w.heads.keys().next().value);
    }
    if (w.reset && now - w.reset.at > RESET_KEEP_MS) w.reset = null;
    if (running) { w.reset = null; return; }
    if (owner === null && moved.length === 0) return;
    const before = state.idle.unanswered;
    state.idle.unanswered = 0;
    const started = !w.reset;
    // The settle counts from the first signal of a reset: the owner's message, or the
    // pass that saw a repo move. Later ones never push it out, so a long chat can't hold
    // the wake-up off (board 638d21d2's lesson).
    const r = w.reset ?? { at: owner?.first ?? now, ownerAt: null, repos: [] };
    if (owner !== null) r.ownerAt = Math.max(r.ownerAt ?? owner.last, owner.last);
    for (const name of moved) if (!r.repos.includes(name)) r.repos.push(name);
    w.reset = r;
    if (started) {
      const what = [owner !== null ? 'the owner wrote in the chat' : null, moved.length > 0 ? `${moved.length === 1 ? 'a repo moved on its branch' : `${moved.length} repos moved on their branch`} (${moved.join(', ')})` : null].filter(Boolean).join('; ');
      log(`proactive: the idle wake-up's back-off starts again (${what}; ${before} unanswered before); the next once idle ${spanWords(IDLE.settleMs)} from it`);
    }
  }

  // The rule itself: its state for the view, and for a state idleCheck gave, `found`.
  async function idleRule(now) {
    const idle = state.idle;
    if (idleKilled()) { idle.since = null; return { state: 'killed' }; }
    let approvals = [];
    try { approvals = approvalWaits() ?? []; } catch { approvals = []; }
    const found = idleCheck({ sessions: snapNow.sessions, usage: snapNow.usage, todos: boardNow, now, approvals });
    // A build of the lead's started since the last wake-up answers it, whether or not
    // IDLE.builds are live now (board 1defcada): one build started on a wake-up, with the
    // second still missing, brings the next after IDLE.gapMs, not the back-off. A review
    // or a helper answers nothing.
    if (answersWakeUp(listedRuns(snapNow.sessions).filter(mayBuild), leadName, idle.sentAt)) idle.unanswered = 0;
    noteSignals(now, found.state === 'running');
    // The view gets the state only; the log line its numbers too.
    if (found.state !== 'idle') { idle.since = null; return { state: found.state, found }; }
    if (!finite(idle.since) || idle.since > now) idle.since = now;
    // A wake-up that went with IDLE.builds or more live (`busy`) asked for builds beyond the
    // ones the room always has, and its back-off is that ask's. When the live builds next
    // fall under IDLE.builds the room is idle in the plain sense, and hours of back-off are
    // not for that: it starts again, once, as after any signal (the settle from this pass,
    // and IDLE.gapMs since the last wake-up as ever).
    const liveNow = liveBuilds(snapNow.sessions);
    if (idle.busy === true && liveNow < IDLE.builds) {
      delete idle.busy;
      const before = idle.unanswered;
      idle.unanswered = 0;
      if (!state.wake.reset) state.wake.reset = { at: now, ownerAt: null, repos: [] };
      log(`proactive: the idle wake-up's back-off starts again (the live builds fell under ${IDLE.builds} after a wake-up that asked for more; ${before} unanswered before); the next once idle ${spanWords(IDLE.settleMs)} from it`);
    }
    const reset = state.wake.reset;
    const base = { since: idle.since, ...found.fields, unanswered: idle.unanswered, ...(reset ? { reset: { at: reset.at, ownerAt: reset.ownerAt, moved: reset.repos.length } } : {}) };
    // With a reset, a wait says when it ends, so server.mjs can run a pass then rather
    // than up to 5 minutes later (createSoonPass).
    if (now - idle.since < IDLE.settleMs) return { state: 'settling', ...base, ...(reset ? { nextAt: idle.since + IDLE.settleMs } : {}) };
    if (idleSettings.quietHours && isQuiet(now)) return { state: 'quiet-hours', ...base };
    if (reset && now - reset.at < IDLE.settleMs) return { state: 'settling', ...base, nextAt: reset.at + IDLE.settleMs };
    // A quarter of an hour after one a run followed; one hour after one none did, two
    // after a second, then four.
    const wait = idle.unanswered === 0 ? IDLE.gapMs : IDLE.everyMs * Math.min(IDLE.backoffMax, 2 ** (idle.unanswered - 1));
    if (finite(idle.sentAt) && idle.sentAt <= now && now - idle.sentAt < wait) return { state: 'waiting', ...base, nextAt: idle.sentAt + wait };
    const ev = events();
    if (!ev) return { state: 'no-events', ...base };
    // Offered: whatever held it is over.
    holdEnds(now);
    let status;
    try {
      const said = reset ? { ownerAt: reset.ownerAt, moved: reset.repos.length } : {};
      let named = [];
      try { named = await ready(); } catch { named = []; }
      const r = await ev.idle(checkIdle({ ...found.fields, unanswered: idle.unanswered, ...said, ...(Array.isArray(named) && named.length > 0 ? { ready: named } : {}) }), { nights: !idleSettings.quietHours });
      status = typeof r?.status === 'string' ? r.status : 'unknown';
    } catch (err) {
      status = 'error';
      if (idleUnsentSaid !== 'error') log(`proactive: the idle wake-up was not made (${err?.code ?? err?.name ?? 'error'}); tried again each pass`);
    }
    if (SENT_STATUSES.includes(status)) {
      idle.sentAt = now;
      idle.unanswered++;
      if (liveNow >= IDLE.builds) idle.busy = true; else delete idle.busy;
      // Said: the next reset needs a new signal.
      state.wake.reset = null;
      idleUnsentSaid = null;
      const backoff = IDLE.everyMs * Math.min(IDLE.backoffMax, 2 ** (idle.unanswered - 1));
      // A model's own weekly limit that was high and held nothing, by ruleFor's name.
      const models = (found.fields.models ?? []).map(m => `${m.name} at ${m.pct}%`).join(', ');
      const f = found.fields;
      log(`proactive: an idle wake-up to the lead's event (${status}): ${f.builds} build run${f.builds === 1 ? '' : 's'} live (${f.reviews} review${f.reviews === 1 ? '' : 's'}, ${f.others} other)${f.heading === undefined ? '' : `, the count ${paceFloor(f.heading)} with the session heading for ${f.heading}%`}; ${found.fields.workable} open item${found.fields.workable === 1 ? '' : 's'} with no ask${models ? `; ${models} said, not a hold` : ''}; the next no sooner than ${spanWords(IDLE.gapMs)} on if a run follows, else ${spanWords(backoff)}`);
      held = { reason: 'waiting', since: now, said: false };
      return { state: 'sent', ...base, sentAt: now };
    }
    if (status !== 'error' && idleUnsentSaid !== status) log(`proactive: the idle wake-up was not sent (${status}); offered again each pass`);
    idleUnsentSaid = status;
    return { state: 'not-sent', ...base, why: status };
  }

  let passFailSaid = false;
  // Not waited for: a count whose file hangs can't hold up this check's queue. Its readings are
  // taken before the first wait, and it catches its own errors, so nothing is left unhandled.
  async function tellPass(now) {
    if (!onPass) return;
    let approvals = [];
    try { approvals = approvalWaits() ?? []; } catch { approvals = []; } // as idleRule takes it
    try {
      await onPass({ sessions: snapNow.sessions, usage: snapNow.usage, todos: boardNow, approvals, rule: idleNow.state, now });
      passFailSaid = false;
    } catch (err) {
      if (!passFailSaid) log(`proactive: the idle minutes were not counted (${err?.code ?? err?.name ?? 'error'}); the check goes on`);
      passFailSaid = true;
    }
  }

  // One pass: read, keep the books, tell what is new (or hold it for the night).
  function pass() {
    return serial(async () => {
      if (!settings.on) return { status: settings.state ?? 'off' };
      if (killed()) return { status: 'killed' };
      if (!loaded) await load();
      const now = clock();
      const found = await gather(now);
      checkedAt = now;
      const byKey = new Map(found.map(h => [h.key, h]));
      // Forget what cleared: not found now, its source seen this pass, and past any keep.
      for (const [key, e] of state.hits) {
        if (byKey.has(key)) continue;
        if (isCurrent(sourceOf(key)) && !(finite(e.keepUntil) && now < e.keepUntil)) state.hits.delete(key);
      }
      for (const h of found) {
        const e = state.hits.get(h.key);
        if (!e) state.hits.set(h.key, { fp: h.fp, firstAt: now, toldAt: null, heldAt: null, keepUntil: finite(h.keepUntil) ? h.keepUntil : null, silent: false });
        else if (e.fp !== h.fp) Object.assign(e, { fp: h.fp, toldAt: null, heldAt: null, silent: false });
      }
      while (state.hits.size > STATE_MAX.hits) {
        const oldest = [...state.hits].filter(([k]) => !byKey.has(k)).sort((a, b) => a[1].firstAt - b[1].firstAt)[0];
        if (!oldest) break;
        state.hits.delete(oldest[0]);
      }
      current = found;
      // Untold hits: a silent one is told by its limit warning; the rest go now, or wait
      // for 07:00.
      const untold = found.filter(h => state.hits.get(h.key).toldAt === null);
      for (const h of untold.filter(x => x.silent)) Object.assign(state.hits.get(h.key), { toldAt: now, heldAt: null, silent: true });
      const due = untold.filter(h => !h.silent);
      let told = 0;
      if (due.length > 0 && isQuiet(now)) {
        for (const h of due) { const e = state.hits.get(h.key); e.heldAt ??= now; }
      } else if (due.length > 0) {
        const ev = events();
        if (ev) {
          let status = null;
          try {
            const r = await ev.proactive(due.map(checkHit));
            status = typeof r?.status === 'string' ? r.status : 'unknown';
          } catch (err) {
            // Unsent: the next pass tries again. Said once a spell, not every 5 minutes.
            if (unsentSaid !== 'error') log(`proactive: the event was not made (${err?.code ?? err?.name ?? 'error'}); tried again each pass`);
            unsentSaid = 'error';
          }
          if (status !== null) {
            lastDelivery = { at: now, count: due.length, status };
            const n = `${due.length} heads-up${due.length === 1 ? '' : 's'}`;
            if (SENT_STATUSES.includes(status)) {
              // Sent means the events module made the event (it is stored and goes to
              // the lead's channel), not that the lead has read it.
              for (const h of due) Object.assign(state.hits.get(h.key), { toldAt: now, heldAt: null });
              told = due.length;
              unsentSaid = null;
              log(`proactive: ${n} to the lead's event (${status})`);
            } else if (unsentSaid !== status) {
              unsentSaid = status;
              log(`proactive: ${n} not sent (${status}); offered again each pass`);
            }
          }
        }
      }
      idleNow = await idleStep(now);
      await save();
      void tellPass(now);
      // A reset's wait ending before the next 5-minute pass: when (createSoonPass).
      const soon = idleNow.reset && (idleNow.state === 'settling' || idleNow.state === 'waiting') && finite(idleNow.nextAt) ? { idleNextAt: idleNow.nextAt } : {};
      return { status: 'on', hits: found.length, told, waiting: due.length - told, quiet: isQuiet(now), ...soon };
    });
  }

  const bundleView = () => { try { return bundle ? bundle.view() : null; } catch { return null; } };

  // The read-only view for GET /api/proactive and the page: typed fields only, a key
  // only as its hash.
  function view() {
    const now = clock();
    const status = !settings.on ? (settings.state ?? 'off') : killed() ? 'killed' : 'on';
    const why = status === 'unset' ? 'config has no proactive block'
      : status === 'off' ? 'config turns the proactive check off'
      : status === 'killed' ? 'the kill file proactive-off, or the all-stop autonomy-off, is there'
      : null;
    const order = new Map(RULE_ORDER.map((r, i) => [r, i]));
    // A usage hit whose window has ended says nothing true, whatever the last pass found.
    // A hit from a source this pass could not read is marked, with when it was read
    // (Ultron's L4, 11-18).
    const hits = status !== 'on' ? [] : current
      .map(h => {
        const e = state.hits.get(h.key);
        const fields = checkHit(h);
        if (!fields || !e || (finite(fields.resetsAt) && fields.resetsAt <= now)) return null;
        const src = sourceOf(h.key);
        return { id: keyHash(h.key), ...fields, firstAt: e.firstAt, toldAt: e.toldAt, heldAt: e.heldAt, silent: e.silent, current: isCurrent(src), readAt: readAt[src] };
      })
      .filter(Boolean)
      .sort((a, b) => order.get(a.rule) - order.get(b.rule) || (a.firstAt - b.firstAt));
    return {
      status, why, checkedAt, every: CHECK_EVERY_MS,
      quiet: { start: QUIET_START_HOUR, end: QUIET_END_HOUR, now: isQuiet(now) },
      events: Boolean(events()),
      sources: { ...sources },
      rules: RULES,
      // The idle wake-up: its switch, what the last pass found (a state and whole numbers
      // only), when one last went, and its numbers. `leadLast`: the lead's last request as
      // the last pass's sessions panel had it (lib/agent-work.mjs), or null; shown for a
      // check, it holds nothing (board 638d21d2; b85ff845).
      idle: { on: idleSettings.on, quietHours: idleSettings.quietHours, ...(status === 'on' ? idleNow : { state: idleSettings.on ? status : 'off' }), lastSentAt: state.idle.sentAt, leadLast: leadLastOf(snapNow.sessions), rules: IDLE },
      delivery: lastDelivery,
      // Run B's bundle check (lib/bundle-due.mjs, view): its mode, what the last pass
      // found, whether its breaker is tripped and which kill files stop it. Null with none.
      bundle: bundleView(),
      hits,
      generatedAt: now
    };
  }

  return { load, pass, view, get state() { return state; } };
}
