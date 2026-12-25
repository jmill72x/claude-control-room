// Whether a new build can start, and why not, for the Now tab's "up next" part (board
// 93133dbf). Read-only: it says what the idle wake-up's own check says (lib/proactive.mjs,
// idleCheck), so the page and the wake-up can't disagree, and it wakes nobody. Sent as
// `builds` in GET /api/proactive, behind that route's device check, never in /api/dashboard.
//
// idleCheck stops at its first reason, and "enough builds are live" comes before the limits
// and the cards. So it is asked twice: once as it stands, for `enough`, and once as if no
// run were live, for the reason a further build would meet.
import { idleCheck, paceNow } from './proactive.mjs';
import { IDLE, sessionBarAt } from './proactive-text.mjs';
import { readGate } from './usage-gate.mjs';
import { ruleFor, windowOf } from './limit-warnings.mjs';
import { isQuiet, QUIET_START_HOUR, QUIET_END_HOUR } from './events.mjs';

const NO_RUNS = Object.freeze({ status: 'ok', data: { liveAgents: { runs: [], more: 0, unplaced: 0 }, unavailableRoots: [], unreadableRecent: 0 } });
// An item with no ask, so the board is never the reason here: `noWork` says that apart.
const SOME_WORK = Object.freeze([{ lane: 'idea' }]);

// `sessions` and `usage` are the cache's panels, `approvals` the lead's waits
// (lib/approval-wait.mjs, approvalWaits), `idle` the check's own view (createProactive's
// view().idle: its switch and what its last pass found), `stopped` whether a kill file
// stops the wake-up now, `orderAt` when the marked order last changed, or null.
//   floor      the builds the wake-up keeps going now (IDLE.builds, or more by the session's pace)
//   enough     true with that many live, false below it, null when the list can't tell
//   hold       the first thing in the way of another build, or null:
//                { why: 'card', since, tool }        the lead's own approval card
//                { why: 'usage' }                    the limits were not read
//                { why: 'session' | 'week', pct, bar, resetsAt }
//              or, only the wake-up being held (`asks: false`; the lead may still start one):
//                { why: 'off' | 'stopped' | 'quiet' (`until`, an hour) | 'runs' | 'no-work' }
//   limits     { session, week, sessionBar, weekBar } when both were read, else null
//   heading    where the session is heading at its last hour's pace (lib/pace.mjs,
//              sessionHeading), as of the last reading, or null: nothing fair to say
//   askedAt, askAgainAt   when the wake-up last went and, while it waits, when it may again
//   night      { reminders, from, until }: what the quiet hours going on, or the next ones, do to
//              an approval card's reminder ('hold' | 'awake' | 'always', `reminders`;
//              lib/approval-wait.mjs, readReminderConfig), and when they start and end. For
//              Before bed on the Overview; nothing here reminds anyone
export function buildRoom({ sessions, usage, approvals = [], idle = null, stopped = false, orderAt = null, reminders = 'hold', now }) {
  const asIs = idleCheck({ sessions, usage, todos: SOME_WORK, now, approvals: [] }).state;
  const enough = asIs === 'running' ? true : asIs === 'sessions-not-current' || asIs === 'sessions-partial' ? null : false;
  // A card answered in JarvisOS, its answer on the way, waits on nobody.
  const waits = (Array.isArray(approvals) ? approvals : []).filter(w => w?.answer?.state !== 'sent');
  const next = idleCheck({ sessions: NO_RUNS, usage, todos: SOME_WORK, now, approvals: waits });
  const gate = readGate(usage);
  // The count and the session's stop are this moment's (paceNow): the count rises with a
  // session heading for well under full, and the stop is the night's own while that stands.
  const { bar, floor } = paceNow(usage, now);
  const out = { floor, enough, hold: null, limits: null, heading: null, askedAt: null, askAgainAt: null, orderAt: Number.isFinite(orderAt) ? orderAt : null, night: { reminders, ...quietSpan(now) } };
  if (gate.state === 'ok') out.heading = stopOfNow(gate.session.heading ?? null, bar);
  if (gate.state === 'ok') out.limits = { session: Math.floor(gate.session.pct), week: Math.floor(gate.all.pct), sessionBar: bar, weekBar: IDLE.weekPct };
  const stops = {
    'approval-wait': () => ({ why: 'card', since: next.wait.since, ...(typeof next.wait.tool === 'string' ? { tool: next.wait.tool } : {}) }),
    'usage-not-current': () => ({ why: 'usage' }),
    'session-high': () => ({ why: 'session', pct: Math.floor(next.pct), bar: next.bar, resetsAt: windowOf(gate.session.resetsAt) }),
    'week-high': () => ({ why: 'week', pct: Math.floor(next.limit.pct), bar: IDLE.weekPct, resetsAt: weekReset(usage) })
  };
  if (Object.hasOwn(stops, next.state)) out.hold = stops[next.state]();
  else if (idle?.on !== true) out.hold = { why: 'off', asks: false };
  else if (stopped) out.hold = { why: 'stopped', asks: false };
  else if (idle.quietHours === true && isQuiet(now)) out.hold = { why: 'quiet', asks: false, from: QUIET_START_HOUR, until: QUIET_END_HOUR };
  else if (enough === null) out.hold = { why: 'runs', asks: false };
  else if (idle.state === 'no-work') out.hold = { why: 'no-work', asks: false };
  if (out.hold === null) {
    if (Number.isFinite(idle?.lastSentAt) && idle.lastSentAt <= now) out.askedAt = idle.lastSentAt;
    if (idle?.state === 'waiting' && Number.isFinite(idle.nextAt) && idle.nextAt > now) out.askAgainAt = idle.nextAt;
  }
  return out;
}

// A heading's stop times are for the stop of its reading. One that falls where the stop is
// another (the night's begins or ends before it) would be said beside the wrong percent, so
// it is left out: the page then says nothing of when.
function stopOfNow(heading, bar) {
  if (heading === null || [heading.stopFrom, heading.stopBy].every(t => !Number.isFinite(t) || sessionBarAt(t) === bar)) return heading;
  return { ...heading, stopFrom: null, stopBy: null };
}

// The quiet hours going on at `now`, or the next ones, by this machine's calendar.
function quietSpan(now) {
  const d = new Date(now), day = d.getDate() - (d.getHours() < QUIET_END_HOUR ? 1 : 0);
  const at = (date, hour) => new Date(d.getFullYear(), d.getMonth(), date, hour).getTime();
  return { from: at(day, QUIET_START_HOUR), until: at(day + 1, QUIET_END_HOUR) };
}

// The reset of the all-models weekly limit readGate took: the highest, should there be two.
function weekReset(usage) {
  const all = usage.data.limits.filter(l => ruleFor(l?.label)?.full === 'weekly' && Number.isFinite(l.pct));
  return windowOf(all.reduce((a, b) => (b.pct > a.pct ? b : a)).resetsAt);
}
