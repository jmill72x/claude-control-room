// The approval cards answered in JarvisOS, for the parts that say or count what still waits
// (board 383b8656, 2026-12-22). A tap ends a card at once, but the call it let go can run on
// for minutes, and the hooks' wait ends only with it: on 12-22 the page said "waiting on your
// OK" for a command allowed two minutes before, and sent the owner to Discord for it. Display,
// counts and reminders only: nothing here answers a card, and nothing on the way to an answer
// reads this.
//
// - `cards(sessionId)`: the chat's requests a prompt of that session may be, for
//   lib/needs-you.mjs, which marks a prompt answered by them (lib/wait-answers.mjs).
// - `untaken()`: the cards answered here whose answer is on its way or did not reach the
//   prompt (the store's `sent`, and `missed`; its requestStates says when), as waits. The chat no longer
//   counts such a card as open and the live hooks close a subagent's wait within seconds, so
//   without this a run could wait on with no place saying so.
// - `runs()`: the subagents' cards whose answer was taken and whose call has not ended.
// - `list(hooks, runs)`: those and the prompts lib/needs-you.mjs marked (`answered`), as one
//   list for the page, each answer once.
// - `noteReport` and `bare`: which prompts have no card; `taken`: a mark checked by the chat's log.
//
// Which threads a card may be comes from lib/answered-elsewhere.mjs while the card is open.
// That forgets them once it is closed, so they are kept here as the answer comes (`note`). A
// card answered before a sessions pass had found them, or before a restart of this server, is
// looked for in the next pass's threads (`pass`), by its tool and time.
import { cardId, cardThreads, cardWaits, toolLabel } from './approval-wait.mjs';
import { bareAt } from './wait-answers.mjs';

export const REPORT_KEEP_MS = 2 * 60e3;
export const REPORTS_MAX = 100;

// `store` is the chat store; `refsOf(requestId)` answered-elsewhere's; `isLead(sessionId)`;
// `waitParts()` cardWaits' parts at this moment ({ leadName, pastOf, typeOf, rosterName }).
// A card of a channel process that is gone is no wait and no run: its prompt went with it.
export function createAnsweredHere({ store, refsOf = () => null, isLead = () => false, waitParts = () => ({}) }) {
  const threads = new Map(); // cardId -> the threads the card may be
  const states = () => { try { return store.requestStates() ?? []; } catch { return []; } };
  // The newest answered card of a request id (one can come round again).
  const newest = id => states().filter(c => c.requestId === id && Number.isFinite(c.answeredAt)).sort((a, b) => b.relayedAt - a.relayedAt)[0] ?? null;
  // An answered card's threads are the kept ones or none: another card may have its request id
  // by now.
  const known = c => {
    if (Number.isFinite(c.answeredAt)) return threads.get(cardId(c)) ?? null;
    let refs = null;
    try { refs = refsOf(c.requestId); } catch { refs = null; }
    return refs;
  };

  // A store event: an answer, whose card's threads are kept while they are still known. The
  // answer's own message comes first, before the channel can take it.
  function note(e) {
    const id = e?.type === 'message' && e.message?.kind === 'verdict' ? e.message.meta?.requestId : e?.type === 'permission-closed' && e.request?.state === 'refused' ? e.request.requestId : null;
    if (typeof id !== 'string') return;
    const c = newest(id);
    let refs = null;
    try { refs = refsOf(id); } catch { refs = null; }
    if (c && Array.isArray(refs) && refs.length > 0) threads.set(cardId(c), refs);
  }

  // The command reports of the last two minutes, a time each and nothing of the command: which of
  // the lead's Bash prompts have no card (bareAt; Ultron's M1).
  let reports = [];
  function noteReport(sessionId, at) {
    let lead = false;
    try { lead = isLead(sessionId) === true; } catch { lead = false; }
    if (!lead || !Number.isFinite(at)) return;
    reports = [...reports.filter(r => at - r.at < REPORT_KEEP_MS), { sessionId, at }].slice(-REPORTS_MAX);
  }

  // A sessions pass: `read` its threads (threadTimes) and `sessions` the lead's ids.
  function pass({ read, sessions }) {
    const answered = states().filter(c => Number.isFinite(c.answeredAt));
    const ids = new Set(answered.map(cardId));
    for (const id of threads.keys()) if (!ids.has(id)) threads.delete(id);
    for (const c of answered) {
      if (threads.has(cardId(c))) continue;
      const found = cardThreads(read, sessions, c.tool, c.relayedAt);
      if (found.length > 0) threads.set(cardId(c), found);
    }
  }

  // cardWaits over some of the answered cards, each with its answer.
  // (One the channel refused because nobody answered is no answer of the owner's, so it is never
  // among `runs` or in `list`. Until its call is known to have ended with it, it is among
  // `untaken`, as an answer that may not have reached the prompt. NEXT §180.)
  const waitsOf = test => states().filter(c => Number.isFinite(c.answeredAt) && c.here === true && test(c)).flatMap(c => {
    const [w] = cardWaits([c], { ...waitParts(), threadsOf: () => known(c) });
    return w ? [{ ...w, answer: { at: c.answeredAt, how: c.how, state: c.state } }] : [];
  });

  // The threads of that session a card may be (null for its own thread), and whether each was found
  // by the card's own command: nothing while they are not known.
  const threadsIn = (c, sessionId) => {
    const refs = known(c);
    if (!Array.isArray(refs) || refs.length === 0) return {};
    return { threads: refs.filter(r => r.sessionId === sessionId).map(r => r.agent ?? null), exact: refs.every(r => typeof r.key === 'string') };
  };

  const runOf = c => {
    if (c === null) return null;
    const [w] = cardWaits([c], { ...waitParts(), pastOf: () => false, threadsOf: () => known(c) });
    return w?.run ?? null;
  };

  const runs = () => waitsOf(c => c.state === 'taken' && c.how !== 'refused').filter(w => w.own === false);

  return {
    note,
    pass,
    cards(sessionId) {
      let lead = false;
      try { lead = isLead(sessionId) === true; } catch { lead = false; }
      if (!lead) return [];
      return states().filter(c => {
        if (c.state === 'over') return false;
        const refs = known(c);
        return !Array.isArray(refs) || refs.length === 0 || refs.some(r => r.sessionId === sessionId);
      }).map(c => ({ id: cardId(c), tool: c.tool, label: toolLabel(c.tool), run: Number.isFinite(c.answeredAt) ? runOf(c) : null, relayedAt: c.relayedAt, state: c.state, answeredAt: c.answeredAt ?? null, how: c.how ?? null, ...threadsIn(c, sessionId) }));
    },
    noteReport,
    // The roster name of the subagent whose card a request still open here is, or null when it is
    // the lead's own, may be, or is not known: for the line about one that refused itself.
    runName: p => { const run = runOf({ requestId: p.requestId, tool: p.tool, relayedAt: p.relayedAt }); return run === 'a subagent' ? null : run; },
    // Whether the prompt of that session whose Notification came `at` may be one with no card.
    bare: (sessionId, at) => bareAt(reports.filter(r => r.sessionId === sessionId).map(r => r.at), states().filter(c => c.tool === 'Bash').map(c => c.relayedAt), at),
    // Whether the chat's own log says that the channel took this answer (a prompt's mark read back
    // after a restart; Ultron's L2).
    taken: ans => states().some(c => c.state === 'taken' && cardId(c) === ans?.card && c.answeredAt === ans.at && c.how === ans.how),
    untaken: () => waitsOf(c => c.state === 'sent' || c.missed === true),
    runs,
    // The threads a card answered here may be, by its request id: the newest card's.
    refsOf(requestId) {
      const c = newest(requestId);
      return c ? known(c) : null;
    },
    // `hooks` are needs-you's `answered`. A prompt whose card is among the runs is that run's.
    // The rest show while their wait lasts: the lead's own, or a subagent's by the name its
    // card had then.
    list(hooks) {
      const mine = runs();
      const have = new Set(mine.map(w => `${w.key}:${w.since}`));
      const rest = (Array.isArray(hooks) ? hooks : []).filter(h => h.ans.how !== 'refused' && !have.has(h.ans.card)).map(h => ({ key: h.key, who: h.who, run: h.ans.run, tool: h.ans.tool, since: h.since, own: h.ans.run === null, answer: { at: h.ans.at, how: h.ans.how } }));
      return [...mine, ...rest];
    }
  };
}
