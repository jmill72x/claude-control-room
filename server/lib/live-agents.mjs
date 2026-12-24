// The live agents panel on the Overview (war room slice 1, board 83daafe7): the
// agent runs going right now, from the transcripts the sessions collector already
// reads each minute. No `claude` is started for it: the `claude agents --json` poll
// was dropped on 2026-10-30 (README, "How often the server starts `claude`"), and it
// listed sessions, not the subagents inside them.
//
// A run is a subagent (<session>/subagents/agent-*.jsonl, named by its .meta.json)
// or a run started as `claude -p --agent <slug>` for an agent on the roster. It is
// live while its latest assistant line has not ended it (lib/parse-transcript.mjs,
// endsRun) and some line was written within LIVE_WINDOW_MS, or while it waits on a
// background child of its own (backgroundLive, below; board 6282899a). A run stopped from
// outside (its session closed, a task stopped) writes no final answer, so the window
// is what drops it; until then the page marks it quiet. A stopped task may write an
// interruption mark (seen 2026-11-14 and 11-18), but whether every mark ends a subagent
// is unchecked and the restart warning's safe side is one run too many, so the panel
// doesn't count it as an end; the needs-you asks do (endedThreads, below), since an
// ask made before the mark is over either way.
//
// What the page gets is read-only, and of each run it says no more than the Latest runs
// panel does: the agent's type and its kind (a build, a review or other; kindOf, below),
// the brief's one-line description (never the prompt), when
// the run started and last wrote, its model family, its new tokens, and the name of
// the session that started it. No path, session id or prompt text. Which runs is wider
// than Latest runs (board 5057beb8, Ultron's 11-13 L3; kept as built): that panel lists
// the roster's runs and the lead's helpers, this one every session's live subagents, a
// terminal's own included, since a run going now is what the panel is for and the restart
// warning must be able to say "not known" of one in no named session. When more are
// live than the list holds, the lead's session's and the roster's come first (L4, below). `id` is a hash
// of the transcript's path, a stable key for the page's list and the one handle a
// stop names (war room slice 2, lib/agent-stop.mjs): the lead hashes its own
// subagent paths the same way to find the run (C2).
//
// `stoppable` marks the rows a Stop button may show on: a background subagent (its
// meta says `requestShape: "background"`; a foreground one can't be stopped, its
// parent takes no turn until it returns) of an agent on the roster, in a session
// named as the lead's. The name is only what the page offers: anyone can name a
// session so (Ultron's L4). What a stop can reach is decided by the lead itself,
// which matches the id against its own session's files and stops only its own tasks.
import { pathId } from './path-id.mjs';
import { familyOf } from './hourly.mjs';
import { taskLine, FUTURE_MAX_MS } from './agent-work.mjs';
import { agentKey, NEEDS_YOU_TTL_MS } from './needs-you.mjs';

// A tool call can run 10 minutes (Bash's longest timeout) without a line written,
// so the window is longer than that.
export const LIVE_WINDOW_MS = 15 * 60 * 1000;
// How long a background child keeps its run live with no notice that it ended (board
// 6282899a): the end of a session that exited without its exit line (a crash, a kill -9)
// writes nothing at all, so this is what drops such a run. Over the week to 2026-12-01 the
// longest background command ran 32 minutes (p99 25), a monitor 17.5.
export const BACKGROUND_MAX_MS = 2 * 60 * 60 * 1000;
// A line's time is the writer's clock, and a transcript is a file anything can write. A
// line dated further ahead than this is not read as a time at all (board 5057beb8,
// Ultron's 11-13 L2): one line dated next year kept its run "live" (and at risk in the
// restart warning) until next year, since `now - last` never passed the window. Five
// minutes is far more than two clocks on one machine ever differ. Defined in
// lib/agent-work.mjs (the lead's last request reads it too, board b85ff845) and handed on
// from here, where its other readers import it.
export { FUTURE_MAX_MS };

// How many of a run's background children count as running at `now`: started, with no
// notice or stop seen (lib/parse-transcript.mjs, `background`), under BACKGROUND_MAX_MS
// old and before a monitor's own timeout; none when the run's session has exited (its own
// transcript's exit line for a `--agent` run, `closedSessions` for a subagent's lead).
// A run waiting on one is live though it ended its turn and wrote nothing for longer than
// LIVE_WINDOW_MS (2026-12-01: Vision's fence run waited 12 minutes on its suite, and the
// idle wake-up at 11:06 ET said no run was live).
export function backgroundLive(t, now, closedSessions) {
  const list = Array.isArray(t?.background) ? t.background : [];
  if (list.length === 0 || t.closed === true) return 0;
  if (t.subagent && closedSessions?.has?.(t.sessionId)) return 0;
  let n = 0;
  for (const b of list) {
    // One dated past FUTURE_MAX_MS ahead is not counted (below): it would run to its
    // ceiling from a start that has not come.
    if (!Number.isFinite(b?.at) || b.at > now + FUTURE_MAX_MS) continue;
    const end = Number.isFinite(b.until) ? Math.min(b.until, b.at + BACKGROUND_MAX_MS) : b.at + BACKGROUND_MAX_MS;
    if (now < end) n += 1;
  }
  return n;
}
// Only bounds a runaway; Jarvis runs a handful at a time.
export const MAX_LIVE = 20;
const LABEL_MAX = 40;

const fold = v => (typeof v === 'string' ? v.trim().toLowerCase() : null);
// A short label: one plain line (taskLine drops controls and reordering marks),
// cut to LABEL_MAX characters.
function label(value) {
  const line = taskLine(value);
  if (line === null) return null;
  const chars = [...line];
  return chars.length <= LABEL_MAX ? line : `${chars.slice(0, LABEL_MAX - 1).join('').trimEnd()}…`;
}

// A run's latest time: its newest request, or a later line (a tool's result) not dated
// past `until` (now + FUTURE_MAX_MS; the records were cut there already).
function lastOf(records, t, until) {
  let last = -Infinity;
  for (const r of records) last = Math.max(last, r.ts);
  return Number.isFinite(t?.lastLineTs) && t.lastLineTs <= until ? Math.max(last, t.lastLineTs) : last;
}

// The row's id: lib/path-id.mjs's hash of the transcript's path (the first 16 hex digits of
// its SHA-256), which the lead recomputes to find a run: never change it.
const idOf = pathId;

// What a live run is, for the idle wake-up's count (board 1defcada; lib/proactive.mjs,
// idleCheck): `build`, a subagent run of a roster agent that is neither the lead nor one of
// the roster's `reviewers` (lib/roster.mjs); `review`, a run of one of the reviewers, a
// subagent or a `--agent` run; `other`, anything else: a helper not on the roster (Explore,
// Plan, general-purpose, web-fetch and the like, read-only research), a run of the lead's
// own type, and a `--agent` run of a non-reviewer (a routine's, not a build started on the
// board). The lead starts builds as subagents of the roster's agents, so only those count.
export const RUN_KINDS = Object.freeze(['build', 'review', 'other']);
function kindOf({ agent, direct }, lead, reviewers) {
  if (agent !== null && reviewers.has(agent.key)) return 'review';
  if (direct || agent === null || agent === lead) return 'other';
  return 'build';
}

export function buildLiveAgents({ transcripts, sessionNames, closedSessions = null, roster, now = Date.now() }) {
  const agents = Array.isArray(roster?.agents) ? roster.agents : [];
  const reviewers = new Set(Array.isArray(roster?.reviewers) ? roster.reviewers : []);
  const byWord = new Map();
  for (const a of agents) {
    byWord.set(fold(a.key), a);
    byWord.set(fold(a.name), a);
  }
  const rosterAgent = word => byWord.get(fold(word)) ?? null;
  const lead = agents[0] ?? null;
  const isLeadName = name => lead !== null && name !== null && name !== undefined && (fold(name) === fold(lead.name) || fold(name) === fold(lead.key));
  // The session a subagent belongs to, by its `claude -n` name: the roster's
  // spelling when it is an agent's, else the name itself; null when unnamed.
  const sessionOf = id => {
    const name = sessionNames?.get?.(id);
    return rosterAgent(name)?.name ?? label(name);
  };

  const live = [];
  // The rows that come first when the list is cut (L4, below): by the row object.
  const first = new Set();
  // Live subagent runs with no .meta.json: not shown (no type or brief to show), but
  // counted in `unplaced` below, since nothing says whose they are (Ultron's L1 on §28).
  let bare = 0;
  const until = now + FUTURE_MAX_MS;
  for (const t of Array.isArray(transcripts) ? transcripts : []) {
    if (!t) continue;
    // A request dated past `until` is no request here (FUTURE_MAX_MS): not its time, and
    // not its tokens or model either, since nothing else about the line can be trusted.
    const records = Array.isArray(t.records) ? t.records.filter(r => Number.isFinite(r?.ts) && Number.isFinite(r?.tokens) && r.ts <= until) : [];
    if (records.length === 0) continue;
    // Live: not ended and a line within the window, or waiting on a background child.
    const background = backgroundLive(t, now, closedSessions);
    if (background === 0 && (t.ended || now - lastOf(records, t, until) > LIVE_WINDOW_MS)) continue;

    let row, ours;
    if (t.subagent) {
      if (!t.meta) {
        bare += 1;
        continue;
      }
      const agent = rosterAgent(t.meta.agentType);
      const inLead = isLeadName(sessionNames?.get?.(t.sessionId));
      const stoppable = agent !== null && agent !== lead && t.meta.requestShape === 'background' && inLead;
      row = { agent: agent?.key ?? null, type: label(t.meta.agentType), kind: kindOf({ agent, direct: false }, lead, reviewers), direct: false, task: taskLine(t.meta.description), session: sessionOf(t.sessionId), stoppable };
      ours = inLead || agent !== null;
    } else {
      const agent = typeof t.agentSetting === 'string' ? agents.find(a => a.key === t.agentSetting) : null;
      if (!agent) continue;
      row = { agent: agent.key, type: agent.key, kind: kindOf({ agent, direct: true }, lead, reviewers), direct: true, task: null, session: null, stoppable: false };
      ours = true;
    }

    let start = Infinity, tokens = 0, latest = null;
    for (const r of records) {
      start = Math.min(start, r.ts);
      tokens += r.tokens;
      if (latest === null || r.ts > latest.ts) latest = r;
    }
    const last = lastOf(records, t, until);
    // `background`: how many children it waits on, only when it ended its turn to wait for
    // them (board 0929e4a8): the page then says "waiting on a command", not "quiet". A run
    // still in its turn is left unmarked, though a child of its own runs: its silence may be
    // a long call of its own or a prompt waiting on Jeff, so "quiet" stays the true word.
    const out = { id: idOf(t.filePath), ...row, start, last, tokens, model: familyOf(latest.model), ...(background > 0 && t.ended === true ? { background } : {}) };
    live.push(out);
    if (ours) first.add(out);
  }

  const newestFirst = (a, b) => b.start - a.start;
  live.sort(newestFirst);
  // `unplaced`: live subagent runs in no named session. A subagent is placed in its
  // session by that session's `claude -n` name alone, so the lead's current session before
  // its first name line (or with that line unread) puts his runs here, not under his name.
  // Restart Jarvis can't tell those from another terminal's, so any counts as "not known"
  // (lib/jarvis-recover.mjs, runsAtRisk; board 54b191ec, Ultron's M1). Over all live
  // runs, not only the MAX_LIVE sent, and with the live runs that have no meta file (in
  // any session: unshown, so no confirm can name them).
  const unplaced = live.filter(r => !r.direct && r.session === null).length + bare;
  // Past MAX_LIVE, which runs are sent (board 5057beb8, Ultron's 11-13 L4): the ones in the
  // session named as the lead's and the roster's agents' come before any other session's
  // helpers, each group newest first, so twenty helpers of another terminal can't push
  // the lead's runs off the list. The list itself stays newest first. (The restart warning
  // reads a cut list as "not known" either way: lib/jarvis-recover.mjs, `more`.)
  const kept = live.length <= MAX_LIVE ? live : [...live.filter(r => first.has(r)), ...live.filter(r => !first.has(r))].slice(0, MAX_LIVE).sort(newestFirst);
  return { windowMs: LIVE_WINDOW_MS, more: Math.max(0, live.length - MAX_LIVE), runs: kept, unplaced };
}

// How one run stands, for "Tell me when it's done" (lib/tell-when.mjs; NEXT §199): { agent (a
// roster key or null), start, how, at }, or null with nothing to read. `how` is null while it
// goes on, else
//   'ended'    a final answer, an interruption mark (a stop), or its session closed
//   'trouble'  its last word is Claude Code's own, that the API refused or failed
//   'quiet'    none of these, and nothing written for LIVE_WINDOW_MS. Most stops write a mark (10
//              of 11 in the two weeks to 2026-12-24); the rest, and a crash, write nothing. So
//              does a run that waits on an approval card: the caller holds this one meanwhile.
// A bell is told once, so this is slower than the list above, which mends itself a minute later:
// nothing counts until SETTLE_MS without a line or a background child (its notice wakes the run
// a moment after the child is gone), and a line well after the end means the run was woken.
export const SETTLE_MS = 60e3;
const TAIL_MS = 30e3; // what follows an end: the handback's own result, the session's last lines
export function runState(t, { roster, closedSessions = null, now = Date.now() } = {}) {
  const until = now + FUTURE_MAX_MS;
  const records = Array.isArray(t?.records) ? t.records.filter(r => Number.isFinite(r?.ts) && r.ts <= until) : [];
  if (records.length === 0) return null;
  const word = fold(t.subagent ? t.meta?.agentType : t.agentSetting);
  const agents = Array.isArray(roster?.agents) ? roster.agents : [];
  const agent = word === null ? null : agents.find(a => fold(a.key) === word || fold(a.name) === word) ?? null;
  const start = records.reduce((min, r) => Math.min(min, r.ts), Infinity);
  const last = lastOf(records, t, until);
  const is = (how, at = last) => ({ agent: agent?.key ?? null, start, how, at });
  const stopped = Number.isFinite(t.stoppedAt) && t.stoppedAt <= until ? t.stoppedAt : null;
  const end = () => is(t.ended && t.apiFailed === true ? 'trouble' : 'ended', stopped ?? last);
  if (now - last < SETTLE_MS) return is(null);
  if (t.closed === true || (t.subagent && closedSessions?.has?.(t.sessionId))) return end();
  // With the children of a handback that did not end it, and words that have just woken it
  // (lib/parse-transcript.mjs, `behind` and `woken`): the list above reads neither.
  const waits = { ...t, background: [...(t.background ?? []), ...(t.behind ?? [])] };
  if (backgroundLive(waits, now) > 0 || backgroundLive(waits, now - SETTLE_MS) > 0) return is(null);
  const silent = now - last > LIVE_WINDOW_MS;
  if (t.woken === true && !silent) return is(null);
  if (stopped !== null && (silent || last - stopped <= TAIL_MS)) return end();
  return is(silent ? 'quiet' : null);
}

// The builds and reviews that have finished, for the counts since the owner was last here
// (lib/since.mjs; board f2de89a1): [{ agent (a roster key), kind, at }]. Kept in the server,
// never on the page's payload. Finished is a final answer with no background child left
// running, so a run that was stopped, or whose session closed under it, is in neither list. A
// run with no meta file finished too, but nothing says as what: `kind` and `agent` null.
export function finishedRuns({ transcripts, closedSessions = null, roster, now = Date.now() }) {
  const agents = Array.isArray(roster?.agents) ? roster.agents : [];
  const reviewers = new Set(Array.isArray(roster?.reviewers) ? roster.reviewers : []);
  const until = now + FUTURE_MAX_MS;
  const out = [];
  for (const t of Array.isArray(transcripts) ? transcripts : []) {
    if (!t?.ended || !Number.isFinite(t.stoppedAt) || t.stoppedAt > until || !(t.records?.length > 0)) continue;
    if (backgroundLive(t, now, closedSessions) > 0) continue;
    const word = fold(t.subagent ? t.meta?.agentType : t.agentSetting);
    const agent = agents.find(a => word !== null && (fold(a.key) === word || fold(a.name) === word)) ?? null;
    const kind = t.subagent && !t.meta ? null : kindOf({ agent, direct: !t.subagent }, agents[0] ?? null, reviewers);
    if (kind !== 'other') out.push({ agent: agent?.key ?? null, kind, at: Math.min(t.stoppedAt, now) });
  }
  return out;
}

// Whether a sessions pass missed something (Ultron's M1 on d8f27c49, board 54b191ec): a
// transcript or .meta.json that could not be read (the panel's `unreadablePaths`), or a
// root that could not be listed (`unavailableRoots`). Either may hold a live run, and the
// live list would come back short with nothing else to say so; a panel without both lists
// can't show it was whole. `data` is the sessions panel's data. Read by the restart
// warning (lib/jarvis-recover.mjs) and the idle wake-up (lib/proactive.mjs, idleCheck;
// board ee36c2b0), so that a missed transcript never reads as "no run is live".
export const sessionsMissedSome = data => !Array.isArray(data?.unreadablePaths) || !Array.isArray(data?.unavailableRoots)
  || data.unreadablePaths.length > 0 || data.unavailableRoots.length > 0;

// How recently a transcript must have been written for a failed read of it, or of its
// .meta.json, to hide a run that is live now (Ultron's 12-07 L1): a run is live for
// LIVE_WINDOW_MS after its last line, or BACKGROUND_MAX_MS after a background child
// started, and a line's time may stand FUTURE_MAX_MS ahead of the file's own mtime.
// Older than this, the file can hold no live run, however it failed.
export const MISSED_RECENT_MS = Math.max(LIVE_WINDOW_MS, BACKGROUND_MAX_MS) + FUTURE_MAX_MS;

// Whether a sessions pass missed something that could hide a live run, for the idle
// wake-up (lib/proactive.mjs, idleCheck; Ultron's 12-07 L1): a root it could not list, or
// any of `unreadableRecent` (collectors/sessions.mjs): a folder it could not list, a
// transcript it could not stat, or a transcript or .meta.json it could not read whose
// transcript was written within MISSED_RECENT_MS. A path that can never be read (a broken
// meta file, an unreadable transcript from last week, a malformed Cowork session file,
// which no live run is read from) held the wake-up for days under sessionsMissedSome.
// Anything but a count of exactly 0 can't show the read was whole. The restart warning
// keeps the wider rule (sessionsMissedSome): there "not known" costs one more confirm.
export const sessionsMayHideRun = data => !Array.isArray(data?.unavailableRoots) || data.unavailableRoots.length > 0
  || data.unreadableRecent !== 0;

// The subagent threads that have stopped, for the needs-you asks (lib/needs-you.mjs,
// endThreads; board 2c49fcfa, Ultron's L1 on §28): Map<session id, Map<agentKey of the
// agent id, when it stopped>>. A subagent's transcript is <session>/subagents/
// agent-<agent id>.jsonl, the id its hooks send as `agent_id`; it stopped at its final
// answer or at an interruption mark (lib/parse-transcript.mjs, stoppedAt). A stop older
// than an ask's lapse can end no ask, so it is left out. So is one dated more than
// FUTURE_MAX_MS ahead (board d057ed73, Ultron's 12-05 L7): a stop that has not happened
// ends no ask and puts no thread past its card.
const AGENT_FILE = /(?:^|\/)agent-([^/]+)\.jsonl$/;
export function endedThreads(transcripts, now = Date.now()) {
  const out = new Map();
  for (const t of Array.isArray(transcripts) ? transcripts : []) {
    if (!t?.subagent || typeof t.sessionId !== 'string' || !Number.isFinite(t.stoppedAt)) continue;
    if (now - t.stoppedAt >= NEEDS_YOU_TTL_MS || t.stoppedAt > now + FUTURE_MAX_MS) continue;
    const id = typeof t.filePath === 'string' ? AGENT_FILE.exec(t.filePath)?.[1] : null;
    if (!id) continue;
    if (!out.has(t.sessionId)) out.set(t.sessionId, new Map());
    out.get(t.sessionId).set(agentKey(id), t.stoppedAt);
  }
  return out;
}

// Each subagent transcript's row id (the `id` buildLiveAgents gives its row) by its thread:
// Map<session id, Map<agentKey of the agent id, row id>>, for the page's approval waits
// (lib/approval-wait.mjs, pageWaits; board c096fc21): a card a pass put on one subagent's
// thread names that run's row, so the Now tab can mark it "waiting on your OK". The map is
// kept in the server, never sent: the page gets only the row id it already has, and the lead
// the one row of a card left waiting (stuckCards; board 0f77afb8). When one thread
// has two files (a resumed run), the one that wrote last, by its newest request not dated
// more than FUTURE_MAX_MS ahead (Ultron's 12-05 L7: a file with one line dated next year
// would else be "the one that wrote last" for good, and its row the card's).
export function runIds(transcripts, now = Date.now()) {
  const out = new Map();
  const newest = new Map();
  const until = now + FUTURE_MAX_MS;
  for (const t of Array.isArray(transcripts) ? transcripts : []) {
    if (!t?.subagent || typeof t.sessionId !== 'string' || t.sessionId === '') continue;
    const file = typeof t.filePath === 'string' ? AGENT_FILE.exec(t.filePath)?.[1] : null;
    if (!file) continue;
    let last = -Infinity;
    for (const r of Array.isArray(t.records) ? t.records : []) if (Number.isFinite(r?.ts) && r.ts > last && r.ts <= until) last = r.ts;
    const key = agentKey(file);
    const seen = `${t.sessionId}\n${key}`;
    if (newest.has(seen) && newest.get(seen) > last) continue;
    newest.set(seen, last);
    if (!out.has(t.sessionId)) out.set(t.sessionId, new Map());
    out.get(t.sessionId).set(key, idOf(t.filePath));
  }
  return out;
}
