// "Jarvis is working" ("single pane" build 86): whether a turn of the lead's own runs now, since
// when, and how many steps it has taken. It hears the events the hooks already post to
// /api/ingest/needs-you (checkNeedsYou's value: { event, sessionId, agent, kind, at, ms }) and keeps
// times and a count, nothing else: no tool's name, no command, no text, and it writes no file.
//
//   UserPromptSubmit          opens a turn; one that runs already goes on, from its own start
//   PostToolUse(Failure)      a step, only from a post that says whose it is: one that carries the key
//                             `agent_id`, null for the session's own thread. A subagent posts under
//                             its session's id, so a step without the key may be a helper's, and does
//                             nothing here. The hooks of before deploy/add-needs-you-matching.py
//                             send no key at all: with them no step ever counts
//   Stop, SessionEnd          end it, and so does an idle_prompt notice, when one comes
//
// `active` is the other sign of life: when the session's own transcript last got a request to the model
// (the sessions pass, each minute; lib/approval-wait.mjs, threadTimes `main`). A subagent writes to a
// file of its own, and a background run's hand-back is a line with no request in it, so neither moves
// that time. It keeps an open turn alive, and opens none.
//
// Which session is the lead's is asked as the answer is read (`isLead`), because the sessions pass that
// names it can come after its events.
//
// A turn with no sign of its own for TURN_QUIET_MS is not known to run, so it is never "working". That is the
// real bound on what a turn that never posts its Stop can look like: a lead that hangs or was killed, a
// turn broken off in the terminal, an API error, a sign-in that lapsed. One long step looks the same.
// The hooks run async, so posts can come out of order; `at` (when the hook ran) decides.
export const TURN_QUIET_MS = 10 * 60e3;
// The off switch: false, and the chat's status has no `turn`, as before.
export const TURN_ON = true;
// A session's times are kept this long after its last event, and at most this many sessions'.
export const TURN_KEEP_MS = 60 * 60e3;
export const TURN_MAX_SESSIONS = 50;
// A time further ahead of the clock than this was written before the clock was set back.
export const TURN_AHEAD_MS = 60e3;

const STEPS = new Set(['PostToolUse', 'PostToolUseFailure']);
const ENDS = new Set(['Stop', 'SessionEnd']);
const endsTurn = v => ENDS.has(v.event) || (v.event === 'Notification' && v.kind === 'idle');
const NONE = Object.freeze({ running: false, since: null, lastStepAt: null, steps: 0 });

// A turn that goes on at `at`: from its own start, or, after a silence that long, from one not known (the
// old turn may have been broken off, which posts no Stop).
const goOn = (s, at) => ({ ...s, since: at - s.lastAt < TURN_QUIET_MS ? s.since : null, lastAt: Math.max(at, s.lastAt), lastStepAt: Math.max(at, s.lastStepAt ?? at) });
const known = (s, now) => (s && s.lastAt <= now + TURN_AHEAD_MS ? s : null);

// One session's times after one event. `s` is { open, since, promptAt, lastAt, lastStepAt, steps, endedAt }
// or null; an event that says nothing new gives `s` back.
export function noteTurn(s, value, now) {
  const at = Math.min(value.at ?? now, now);
  const old = known(s, now);
  const endedAt = old?.endedAt ?? null;
  const late = endedAt !== null && at <= endedAt;
  if (value.event === 'UserPromptSubmit') {
    if (late) return old;
    if (old?.open && at - old.lastAt < TURN_QUIET_MS) {
      // A prompt whose post came after its first step's is the turn's real start; one from long before is not.
      const since = old.since !== null && at < old.since && old.since - at <= TURN_QUIET_MS ? at : old.since;
      return { ...old, since, promptAt: Math.max(at, old.promptAt ?? at), lastAt: Math.max(at, old.lastAt) };
    }
    return { open: true, since: at, promptAt: at, lastAt: at, lastStepAt: null, steps: 0, endedAt };
  }
  if (STEPS.has(value.event)) {
    if (late || value.agent !== null) return old;
    if (old?.open) return { ...goOn(old, at), steps: old.steps + 1 };
    // Its own start, when the end of the turn before is known; the step began after that end.
    const since = endedAt === null ? null : Math.max(endedAt, at - (value.ms ?? 0));
    return { open: true, since, promptAt: null, lastAt: at, lastStepAt: at, steps: 1, endedAt };
  }
  if (endsTurn(value)) {
    // (An end from before the turn that runs says nothing of it.)
    if (late || (old?.open && old.since !== null && at < old.since)) return old;
    // An end whose post came after the next turn's first event: that turn goes on, from its prompt.
    if (old?.open && at < old.lastAt) return { ...old, since: old.promptAt !== null && old.promptAt > at ? old.promptAt : old.lastAt - at < TURN_QUIET_MS ? at : null, endedAt: at };
    return { open: false, since: null, promptAt: null, lastAt: at, lastStepAt: null, steps: 0, endedAt: at };
  }
  return old;
}

// One session's times once its own transcript is known to have moved at `at`: an open turn's last sign of
// life. Never one that ended or that nobody saw begin, and no count of steps.
export function noteActive(s, at, now) {
  if (!s?.open || known(s, now) === null || !Number.isFinite(at) || at <= s.lastAt || at > now + TURN_AHEAD_MS) return s;
  return goOn(s, Math.min(at, now));
}

// One session's answer: { running, since, lastStepAt, steps }.
export function turnView(s, now) {
  if (!s?.open || now - s.lastAt >= TURN_QUIET_MS || s.lastAt - now > TURN_AHEAD_MS) return NONE;
  return { running: true, since: s.since, lastStepAt: s.lastStepAt, steps: s.steps };
}

// `isLead(sessionId)` is the strict test, by name. `subscribe(fn)` hears when the lead's turn opens or
// ends, so an open page learns it at once; a step tells nobody, and going quiet is read at the next status.
export function createLeadTurn({ isLead = () => false, now = () => Date.now(), on = TURN_ON } = {}) {
  const sessions = new Map();
  const listeners = new Set();
  const lead = id => { try { return isLead(id) === true; } catch { return false; } };
  // The lead's session that moved last says how he is, at rest or not: a session that was killed in the
  // middle of a turn is not heard over a newer one at rest.
  const view = (t = now()) => {
    if (!on) return null;
    let last = null;
    for (const [id, s] of sessions) if ((last === null || s.lastAt > last.lastAt) && known(s, t) !== null && lead(id)) last = s;
    return turnView(last, t);
  };
  const put = (id, next, t) => {
    const a = view(t);
    sessions.delete(id);
    if (next !== null) sessions.set(id, next);
    for (const [k, s] of sessions) if (t - s.lastAt >= TURN_KEEP_MS || sessions.size > TURN_MAX_SESSIONS) sessions.delete(k);
    const b = view(t);
    if (a.running !== b.running || a.since !== b.since) for (const fn of listeners) try { fn(); } catch { /* a page's stream, never the hook's post */ }
  };
  return {
    view,
    note(value) {
      if (!on || !value || typeof value.sessionId !== 'string' || typeof value.agent === 'string') return;
      const t = now(), was = sessions.get(value.sessionId) ?? null, next = noteTurn(was, value, t);
      if (next !== was) put(value.sessionId, next, t);
    },
    // From the sessions pass: the time of the newest request in the session's own transcript.
    active(sessionId, at) {
      if (!on) return;
      const t = now(), was = sessions.get(sessionId) ?? null, next = noteActive(was, at, t);
      if (next !== was) put(sessionId, next, t);
    },
    // When the hooks last said a turn of this session ended, or null (lib/busy-hold.mjs).
    endedAt: sessionId => sessions.get(sessionId)?.endedAt ?? null,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  };
}
