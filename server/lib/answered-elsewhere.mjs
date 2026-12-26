// A request answered somewhere else closes its card on the page (2026-11-12: a card
// stayed open after the prompt was allowed in Claude Code's own dialog, and a Deny
// tapped on it a minute later was sent for a request already answered).
//
// One request shows in three places: Claude Code's own prompt, Discord's DM buttons and
// the page. Claude Code tells a channel when a request opens and never when it closes
// (checked in CLI 2.1.322: the only channel notifications are `permission_request` out
// and `permission` in), so the page can't be told. What the server does hear is the
// lead's session moving on, through the needs-you hooks (lib/needs-you.mjs), and what each
// thread of it wrote, through the transcripts (the sessions pass, each minute):
//
//   UserPromptSubmit  the session took its next prompt
//   Stop              its turn ended
//   SessionEnd        it closed
//
// SessionEnd closes every card the channel relayed before it. UserPromptSubmit and Stop
// are the lead's own thread moving on, so they close only the cards that were his own
// thread's: a subagent of his keeps its prompt open while he takes his next prompt (board
// 28644093: Vision's 17:30Z card on 2026-11-26 was closed at the lead's next turn while
// the run still waited). Which threads a card may be comes from the transcripts (lib/
// approval-wait.mjs, cardThreads: every thread whose newest response has an open tool use
// of the card's tool, written just before the card was relayed; more than one when two
// threads each called that tool then, board 48308589):
//
//   the lead's own thread   closed at his UserPromptSubmit or Stop, as before;
//   a subagent's (any one   kept open; it closes once every thread it may be is past it
//   of them)                (threadPast: the tool use has its result, the thread wrote a
//                           request after it, or it stopped), or at SessionEnd;
//   not known yet           (no sessions pass since it was relayed) the close waits for the
//                           next pass, which says which thread it is;
//   no thread found         (a pass read the transcripts and no thread is at it) closed at
//                           his UserPromptSubmit or Stop, as before. Asked again at each
//                           pass while it stays so (board d5aaa1cf): a session that
//                           becomes current later can still give the card its thread.
//
// A card's threads are found once and kept, but a call's line can be written after that pass,
// so a second run that asked for the same command may be missing (board 66075dc2, Ultron's L3
// and L4). They are searched for again at two moments, over the threads the last pass already
// read (no transcript is read for it): before a pass closes a card because its threads are all
// past it, and once a card has waited 10 minutes, before the lead is told which run it is
// (`searchAgain`). A line that is on disk at neither moment can't be known, here or there.
//
// Every card whose threads are all past it closes at the next pass, whoever's it was, and
// within seconds through lib/card-watch.mjs (`closeAnswered`), which reads only the new
// bytes of those threads' transcripts every 2 s while a card is open. Those
// cards close (the store's `closePermissionsElsewhere`, state `elsewhere`), no verdict is
// written and nothing is sent to the channel. PostToolUse is left out on purpose: the
// session's other tool calls and its helpers' post it under the same session id while a
// prompt still waits (seen 2026-11-12, 3 s after a request that then waited 17 minutes).
// The hooks are read the same with the 2026-11-12 entries (no tool or thread) and with
// NEXT.md §28's: only the event and the session.
//
// What this can't do: close the card the moment the prompt is answered in another
// place. The transcript shows the answer only once the call has its result (a denial at
// once; an allowed call when it finishes running) or the thread moved on, and the watch
// reads it a few seconds later; until then the card stays, and a tap on it goes to the
// channel, which hands it to Claude Code, which drops a verdict for a request that is no
// longer open.
//
// Only the lead's session by name counts (`isLeadSession`, the strict test the
// exact-command reports use): another session's turn ending says nothing here.
//
// Cards from before a restart of this server (board ee0bd552): the chat store holds back
// the ones the same channel process relayed (lib/chat-store.mjs, channelHello). The first
// pass that began reading after that judges each by the same transcripts: shown again
// when some thread of the lead's has the card's call open in the card's window (or, in a
// current session, of any age) and has not moved past it; let go when no thread has it
// (its call was answered at the terminal or in Discord while this server was down, or
// the thread moved on) or every one is past it. A pass that began reading before the hello,
// or names no lead session, leaves it held (the store lets it go after RESTORE_JUDGE_MS).
// The test is the
// one that keeps a card open here: an open call is needed for a prompt to wait, though a
// long-running allowed call looks the same (see "What this can't do" above).
import { cardThreads, deniedByChannel, threadPast, STUCK_AFTER_MS } from './approval-wait.mjs';

export const MOVED_EVENTS = Object.freeze(['UserPromptSubmit', 'Stop', 'SessionEnd']);
// The lead's own thread moving on: closes only his own thread's cards.
const OWN_EVENTS = new Set(['UserPromptSubmit', 'Stop']);
// A card a pass found no thread for.
const NONE = Object.freeze({ none: true });
// At most this many cards' threads are kept (the store keeps at most 50 open).
export const REFS_MAX = 200;
// The passes run each minute. With none for this long (the transcripts can't be read), a
// card whose thread is not known closes at the lead's turn as before, and one whose close
// was waiting for a pass closes at the next hook event.
export const PASS_FRESH_MS = 3 * 60e3;
// How long a Bash card whose command matches no call waits before the pass takes its
// threads by tool and time (board 71bdc8ad, Ultron's M1 and L1): a call line can reach the
// transcript well after its prompt opens (25 s on 2026-12-17).
export const LATE_WRITE_GRACE_MS = 90e3;
// A card the channel refused because nobody answered (NEXT §180): how long after it a pass may
// first say that its call ended there and then, how long after it a call still open brings its
// wait back, and when a card no pass could tell of is left as it is.
export const REFUSED_LOOK_MS = 15e3;
export const REFUSED_RAN_MS = 90e3;
export const REFUSED_GIVE_UP_MS = 10 * 60e3;

// `store` is the chat store. `note({ event, sessionId, at })` takes a needs-you event as
// lib/needs-you.mjs checked it and answers how many cards it closed; `pass({ threads,
// sessions, stopped, readAt, written })` takes each sessions pass's threads (lib/
// approval-wait.mjs, threadTimes), the lead's session ids, the stopped subagents
// (Map<session id, Map<agentKey, time>>), when the pass began reading and when each of the
// lead's sessions last wrote (Map<session id, newest mtime of its files>; a session written
// since the channel's hello, the store's `permissionSessionAt`, is current, and an open call
// in it of any age can be a card's), and answers how many it closed.
// `at` is when the hook ran (never trusted past this clock); without one, now.
// `assess(p)` is the approvals gate's, for a held-back card shown again.
export function createAnsweredElsewhere({ store, isLeadSession = () => false, now = () => Date.now(), log = console.log, assess = undefined } = {}) {
  // requestId -> cardThreads' answer (a non-empty list), or NONE.
  const refs = new Map();
  // requestId -> { event }: a card the lead's own thread moved past before any pass said
  // whose it is.
  const deferred = new Map();
  let lastPassAt = null;
  // What the last pass read, for `search`: { threads, sessions, before, current }.
  let lastLook = null;
  const isSubagents = ref => Array.isArray(ref) && ref.some(r => r.agent !== null);

  const close = (ids, event, why) => {
    if (ids.size === 0) return 0;
    let closed = [];
    try { closed = store.closePermissionsElsewhere({ upTo: now() + 1, event, ids }) ?? []; } catch { closed = []; }
    for (const id of closed) { refs.delete(id); deferred.delete(id); }
    if (closed.length > 0) log(`chat: ${closed.length} permission card${closed.length === 1 ? '' : 's'} closed, answered somewhere else or no longer asked (${why}): ${closed.join(', ')}`);
    return closed.length;
  };

  function note(value) {
    if (!value || !MOVED_EVENTS.includes(value.event)) return 0;
    let lead = false;
    try { lead = isLeadSession(value.sessionId) === true; } catch { lead = false; }
    if (!lead) return 0;
    const at = now();
    const upTo = Number.isSafeInteger(value.at) ? Math.min(value.at, at) : at;
    const why = `the lead's session moved on: ${value.event}`;
    const fresh = lastPassAt !== null && at - lastPassAt < PASS_FRESH_MS;
    let n = 0;
    if (!fresh && deferred.size > 0) {
      const stale = new Map();
      for (const [id, d] of deferred) {
        if (!stale.has(d.event)) stale.set(d.event, new Set());
        stale.get(d.event).add(id);
      }
      deferred.clear();
      for (const [event, ids] of stale) n += close(ids, event, `the lead's session moved on: ${event}; no sessions pass said whose it was`);
    }
    if (!OWN_EVENTS.has(value.event)) {
      let closed = [];
      try { closed = store.closePermissionsElsewhere({ upTo, event: value.event }) ?? []; } catch { closed = []; }
      for (const id of closed) { refs.delete(id); deferred.delete(id); }
      if (closed.length > 0) log(`chat: ${closed.length} permission card${closed.length === 1 ? '' : 's'} closed, answered somewhere else or no longer asked (${why}): ${closed.join(', ')}`);
      return n + closed.length;
    }
    let cards = [];
    try { cards = store.closablePermissions() ?? []; } catch { cards = []; }
    const now_ = new Set(), kept = [];
    for (const p of cards) {
      if (!(p.relayedAt < upTo)) continue;
      const ref = refs.get(p.requestId);
      if (isSubagents(ref)) kept.push(p.requestId);
      else if (ref === undefined && fresh) deferred.set(p.requestId, { event: value.event });
      else now_.add(p.requestId);
    }
    if (kept.length > 0) log(`chat: ${kept.length} permission card${kept.length === 1 ? '' : 's'} kept open at the lead's ${value.event}: a subagent's, and its thread has not moved past it: ${kept.join(', ')}`);
    return n + close(now_, value.event, why);
  }

  // The threads an open card may be, by what a pass read: [] when none is at it, or null when
  // it can't be said yet (its line may still be unwritten). `had` is the threads found for it
  // before, when it is searched for again.
  function search(p, look, had = null) {
    const find = match => { try { return cardThreads(look.threads, look.sessions, p.tool, p.relayedAt, look.current(), match) ?? []; } catch { return []; } };
    // (`p.match`: a Bash card's command key, so another command's open call is never
    // taken for its own; board 71bdc8ad.)
    const found = find(p.match);
    if (found.length > 0 || typeof p.match !== 'string') return found;
    // Its command was seen once: another command's call is not its own, however late.
    if (had?.some(r => typeof r.key === 'string')) return [];
    // No call of the card's own command (board 71bdc8ad, Ultron's L1 and M1). Its line
    // may not be written yet (25 s late on 2026-12-17): under LATE_WRITE_GRACE_MS the
    // card is not judged at this pass, as before its first one (a turn of the lead's
    // defers it). Past the grace, a key that matches nothing is more likely a preview
    // whose command differs from the transcript's than a line still unwritten, so the
    // card takes its threads by tool and time, as before the key, and says so once:
    // otherwise a subagent's card would close at the lead's turn and the lead's own
    // card would drop out of the waits and their reminders.
    if (!(look.before - p.relayedAt >= LATE_WRITE_GRACE_MS)) return null;
    const byName = find(undefined);
    if (byName.length > 0 && had === null) log(`chat: card ${p.requestId}: no call in the lead's threads has its command ${Math.round(LATE_WRITE_GRACE_MS / 1e3)} s on, so its thread is taken by tool and time (the preview's command may differ from the transcript's)`);
    return byName;
  }
  const keep = (id, found) => {
    refs.set(id, found);
    while (refs.size > REFS_MAX) refs.delete(refs.keys().next().value);
  };

  // Before the lead is told of the cards that have waited STUCK_AFTER_MS (server.mjs, each
  // minute): the threads the last pass shows for each of them join the ones found first, so
  // the event counts a run whose line came late. One thread is kept once, with its newer call.
  function searchAgain(at) {
    let cards = [];
    try { cards = store.closablePermissions() ?? []; } catch { return; }
    for (const p of cards) {
      const had = refs.get(p.requestId);
      // (Threads found: some pass has run, so `lastLook` is there.)
      if (!Array.isArray(had) || !(at - p.relayedAt >= STUCK_AFTER_MS)) continue;
      const byThread = new Map([...had, ...(search(p, lastLook, had) ?? [])].map(r => [JSON.stringify([r.sessionId, r.agent]), r]));
      keep(p.requestId, [...byThread.values()]);
    }
  }

  function pass({ threads, sessions = [], stopped = null, readAt = null, written = null } = {}) {
    // A pass that can't say whose a card is (no transcripts, no session of the lead's
    // named) is no pass here.
    if (!(threads instanceof Map) || !Array.isArray(sessions) || sessions.length === 0) return 0;
    const passAt = now();
    // Only a card relayed before the transcripts were read can be judged by them: its
    // tool use was on disk by then. A later one waits for the next pass.
    const before = Number.isFinite(readAt) ? Math.min(readAt, passAt) : passAt;
    let sessionsNow = null;
    const current = () => (sessionsNow ??= currentSessions(written));
    lastLook = { threads, sessions, before, current };
    settleHeld(threads, sessions, stopped, before, current);
    let cards = [];
    try { cards = store.closablePermissions() ?? []; } catch { return 0; }
    lastPassAt = passAt;
    judgeRefused(threads, stopped, before);
    const live = new Set([...cards, ...toJudge()].map(p => p.requestId));
    for (const id of refs.keys()) if (!live.has(id)) refs.delete(id);
    for (const id of deferred.keys()) if (!live.has(id)) deferred.delete(id);
    const past = new Set(), byEvent = new Map(), kept = [];
    for (const p of cards) {
      let ref = refs.get(p.requestId);
      // "No thread found" is asked again at every pass, never kept (board d5aaa1cf, Ultron's
      // 11-27 L1): which sessions are current can change after a card's first pass. A
      // session that had written nothing since the channel's hello then (its lead waiting
      // at the very prompt the card is for, after the channel restarted mid-call) is not
      // current, so its open call, older than the window, was no thread of the card's; once
      // it writes again it is, and a NONE kept from the first pass closed the card at the
      // lead's next turn while that call still waited. Threads once found are kept as
      // found (cardWaits and the page read them, and threadPast judges each).
      if (ref === undefined || ref === NONE) {
        if (!(p.relayedAt < before)) continue;
        const found = search(p, lastLook);
        if (found === null) continue;
        ref = found.length > 0 ? found : NONE;
        keep(p.requestId, ref);
      }
      const wait = deferred.get(p.requestId);
      if (ref !== NONE) {
        // Past only when every thread it may be is past it: one still at it, or not read
        // this pass, keeps it.
        const isPast = r => { try { return threadPast(threads, r, stopped instanceof Map ? stopped.get(r.sessionId) : null) === true; } catch { return false; } };
        if (ref.every(isPast)) {
          // Unless a thread whose call line came after they were found is still at it.
          const left = (search(p, lastLook, ref) ?? []).filter(r => !isPast(r));
          if (left.length === 0) { past.add(p.requestId); continue; }
          ref = left;
          keep(p.requestId, ref);
          log(`chat: card ${p.requestId} stays open: the threads found for it are past it, and ${left.length} more that may be its own ${left.length === 1 ? 'is' : 'are'} still at it`);
        }
      }
      if (!wait) continue;
      if (isSubagents(ref)) { deferred.delete(p.requestId); kept.push(p.requestId); continue; }
      if (!byEvent.has(wait.event)) byEvent.set(wait.event, new Set());
      byEvent.get(wait.event).add(p.requestId);
    }
    if (kept.length > 0) log(`chat: ${kept.length} permission card${kept.length === 1 ? '' : 's'} kept open after the lead's turn: a subagent's, and its thread has not moved past it: ${kept.join(', ')}`);
    let n = close(past, 'its own thread', 'its own thread moved past it');
    for (const [event, ids] of byEvent) n += close(ids, event, `the lead's session moved on: ${event}`);
    return n;
  }

  // The refused cards that no pass has judged yet (NEXT §180). The channel says "refused" for any
  // card it never saw an answer to, and an answer given at the terminal is one. The Deny reaches the
  // call at once, so its thread is past it at the next pass, and the call's own result is that Deny:
  // `sure`. One that ended any other way may have been allowed there and have run: not known. A call
  // that a pass saw open after that was not ended by the Deny, so it is never `sure` later (`seen`). One found by its own
  // command that is still open well after the refusal is running, since it had been allowed, or it
  // still waits, since the Deny never reached it: `open`, and the store has its wait back.
  // None is said of a card whose thread was never found.
  const toJudge = () => { try { return store.refusedToJudge?.() ?? []; } catch { return []; } };
  function judgeRefused(threads, stopped, before) {
    for (const p of toJudge()) {
      if (!(p.refusedAt + REFUSED_LOOK_MS <= before)) continue;
      const ref = refs.get(p.requestId);
      const known = Array.isArray(ref) ? ref : [];
      const states = known.map(r => { try { return threadPast(threads, r, stopped instanceof Map ? stopped.get(r.sessionId) : null); } catch { return null; } });
      const open = states.some(s => s === false);
      if (open && p.seenOpen !== true) store.judgeRefused(p.requestId, p.relayedAt, 'seen');
      let what;
      if (known.length > 0 && states.every(s => s === true)) what = p.seenOpen !== true && known.every(r => deniedByChannel(threads, r)) ? 'sure' : null;
      else if (known.length === 1 && typeof known[0].key === 'string' && open && p.refusedAt + REFUSED_RAN_MS <= before) what = 'open';
      else if (known.length === 0 || p.refusedAt + REFUSED_GIVE_UP_MS <= before) what = null;
      if (what === undefined) continue;
      store.judgeRefused(p.requestId, p.relayedAt, what);
      if (what === 'open') log(`chat: card ${p.requestId} was refused by the channel, and its call is still open: it runs, or the refusal never reached the prompt, so its wait is back`);
    }
  }

  // The held-back cards from before a restart (the header): each one the store put back
  // before `before` is shown again or let go, or left for the next pass.
  function settleHeld(threads, sessions, stopped, before, current) {
    let held = [];
    try { held = typeof store.restoringPermissions === 'function' ? store.restoringPermissions() ?? [] : []; } catch { held = []; }
    if (held.length === 0) return;
    const decisions = new Map(), why = new Map();
    for (const r of held) {
      if (!(Number.isFinite(r?.restoredAt) && r.restoredAt <= before)) continue;
      let ts = [];
      try { ts = cardThreads(threads, sessions, r.tool, r.relayedAt, current()); } catch { ts = []; }
      if (!Array.isArray(ts) || ts.length === 0) { decisions.set(r.requestId, false); why.set(r.requestId, 'none'); continue; }
      // (A thread cardThreads found was read this pass, so each answer is true or false.)
      const states = ts.map(t => { try { return threadPast(threads, t, stopped instanceof Map ? stopped.get(t.sessionId) : null); } catch { return null; } });
      if (states.some(g => g === false)) decisions.set(r.requestId, true);
      else { decisions.set(r.requestId, false); why.set(r.requestId, 'past'); }
    }
    if (decisions.size === 0) return;
    let out = { opened: [], dropped: [] };
    try { out = store.settleRestored(decisions, assess ? { assess } : {}) ?? out; } catch (err) { log(`chat: the cards from before the restart could not be put back (${err?.name ?? 'error'})`); return; }
    // (The loop below then finds each shown card's threads as for any new card.)
    if (out.opened.length > 0) log(`chat: ${out.opened.length} permission card${out.opened.length === 1 ? '' : 's'} from before the restart shown again (the lead's transcripts show the call still open): ${out.opened.join(', ')}`);
    const gone = out.dropped;
    const words = gone.every(id => why.get(id) === 'none') ? 'no thread of the lead\'s has its call open' : gone.every(id => why.get(id) === 'past') ? 'its thread moved past it' : 'no call still open, out of its window, answered here or crowded out';
    if (gone.length > 0) log(`chat: ${gone.length} permission card${gone.length === 1 ? '' : 's'} from before the restart not shown again (${words}): ${gone.join(', ')}`);
  }

  // The lead's sessions written since the channel's current process said hello.
  function currentSessions(written) {
    const out = new Set();
    let helloAt = null;
    try { helloAt = store.permissionSessionAt; } catch { helloAt = null; }
    if (!Number.isFinite(helloAt) || !(written instanceof Map)) return out;
    for (const [sid, t] of written) if (Number.isFinite(t) && t >= helloAt) out.add(sid);
    return out;
  }

  // lib/card-watch.mjs found these cards answered in their threads' transcripts (every
  // thread a card may be is past it): they close now, as a pass would close them. Not searched
  // for again here: the watch has just read every one of the lead's transcripts, later than
  // the last pass did, and holds a card while any call of its tool is open in one of them.
  // `ids` is a Set (the store closes nothing for anything else).
  const closeAnswered = ids => close(ids, 'its own thread', 'its thread\'s transcript shows the call answered');

  // The threads a pass found for an open card (cardThreads' answer: [{ sessionId, agent }]
  // copies), [] when it found none, or null before any pass judged it: for the reminder's
  // words (server.mjs; board 88c1d4ec, Ultron's L4).
  const threadsOf = requestId => {
    const ref = refs.get(requestId);
    if (ref === undefined) return null;
    return ref === NONE ? [] : ref.map(r => ({ sessionId: r.sessionId, agent: r.agent }));
  };

  // The same, with each thread's tool, its call's time and, when it was found by the card's
  // command, that key ({ sessionId, agent, name, toolAt, key } copies), so a caller can ask
  // threadPast of each (lib/approval-wait.mjs, cardWaits; board 3af59c93).
  const refsOf = requestId => {
    const ref = refs.get(requestId);
    if (ref === undefined) return null;
    return ref === NONE ? [] : ref.map(r => ({ sessionId: r.sessionId, agent: r.agent, name: r.name, toolAt: r.toolAt, ...(typeof r.key === 'string' ? { key: r.key } : {}) }));
  };

  return { note, pass, searchAgain, closeAnswered, threadsOf, refsOf, size: () => ({ refs: refs.size, deferred: deferred.size }) };
}
