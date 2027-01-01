// Approval cards left waiting (board e7427be1, 2026-11-26). The lead's own prompt for a
// Bash call opened at 18:31 and blocked his whole session until a restart at 20:02: the
// card's one push went at 18:31, the page's card ended at 18:41 (the channel then held a
// request 10 minutes), the five-minute needs-you alert went to ntfy and #pepper only,
// which ring no phone, the wait itself lapsed at 19:01, and the idle wake-ups at 18:41
// and 19:41 said "no agent run is live". This module holds the pure parts of the fix:
//
// - Which waits are the lead's approval cards (approvalWaits): the needs-you waits of
//   kind `permission` in a session named as the lead's, his own thread's or one of his
//   subagents'. A wait's tool is a fixed label (toolLabel) and the subagent is named only
//   by the roster (describeWait): never an id, a path or a tool's input.
// - What the transcripts say of each wait's thread (threadTimes), for lib/needs-you.mjs's
//   confirmWaits: the newest request each thread wrote.
// - The reminder to the paired devices (createApprovalReminders): the first once a card
//   has waited REMIND_FIRST_MS, then every REMIND_EVERY_MS, at most REMIND_MAX times a
//   card, and never two pushes within REMIND_GAP_MS whatever the cards (one push covers
//   every card due). Quiet hours are the events module's (23:00-07:00 local): a reminder
//   due then waits for 07:00, and goes then if the card still waits, unless config's
//   `approvalReminders.night` says otherwise (below, "at night"). The pushed words are
//   in one fixed shape (reminderBody, isReminderPush): a name from the roster, how long
//   and from an hour on since when, never a tool's name (lib/chat-push.mjs says no push
//   names a tool).
// - The words other parts say of a card (waitWords), and the file the jarvis repo's
//   answer watch reads (fileView): labels, names and times only.
// - A subagent's card the chat keeps open is a wait too, whatever the hooks said
//   (cardWaits, mergeCardWaits; board 3af59c93): the 11-12 hooks name no thread, so
//   another thread's tool use ended the hooks' wait seconds after it opened.
// - The same merged waits as the page gets them (pageWaits; board c096fc21): the Now tab
//   marks the waiting run's row, or names the card once the run has left the list.
// - Which of them the lead is told of, each once (stuckCards; board 8057522c).
//
// A prompt answered in JarvisOS is none of these from the moment the channel took the answer
// (board 383b8656): lib/needs-you.mjs leaves it out of its view, and the chat no longer counts
// its card as open. While the answer is on its way, or if it did not arrive, the wait stays and
// carries `answer` { at, how, state: 'sent' | 'unsure' } (lib/wait-answers.mjs,
// lib/answered-here.mjs), so no words ask for an answer already given.
import { agentKey } from './needs-you.mjs';
import { FUTURE_MAX_MS } from './live-agents.mjs';

const MIN = 60e3;
export const REMIND_FIRST_MS = 10 * MIN;
export const REMIND_EVERY_MS = 30 * MIN;
// Six: at 10, 40, 70, 100, 130 and 160 minutes. A card that waits longer has had six
// pushes and the answer watch's own alerts; more would only teach Jeff to ignore them.
export const REMIND_MAX = 6;
// The floor under every card's schedule, whatever their number (Ultron's lesson on the
// limit warnings: a rate cap under every once-per-key rule).
export const REMIND_GAP_MS = 10 * MIN;
// A push that reached no device is tried again this much later, at most REMIND_MAX
// times in all (a try that reached nothing still counts toward none).
export const REMIND_RETRY_MS = 5 * MIN;
// The file the answer watch reads is current while written in the last this long.
export const FILE_FRESH_MS = 3 * MIN;
export const FILE_VERSION = 1;

// The tools a card's words may name; any other is "an MCP tool" or "a tool" (the same
// rule as the answer watch's tool_label, jarvis/answer_watch.py).
export const NAMED_TOOLS = Object.freeze(['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Agent', 'Task']);
export const TOOL_LABELS = Object.freeze([...NAMED_TOOLS, 'an MCP tool', 'a tool']);
export function toolLabel(name) {
  if (typeof name !== 'string' || name === '') return null;
  if (NAMED_TOOLS.includes(name)) return name;
  return name.startsWith('mcp__') ? 'an MCP tool' : 'a tool';
}
// A name from the roster, as the words may carry it.
const SAFE_NAME = /^[A-Za-z][A-Za-z0-9 ._'-]{0,39}$/;
const safeName = v => (typeof v === 'string' && SAFE_NAME.test(v) ? v : null);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// The newest request each thread wrote, from the sessions pass's transcripts:
// Map<session id, { main, agents: Map<agentKey, time>, types: Map<agentKey, agent type>,
// mainOpen, agentsOpen: Map<agentKey, open tool uses> }>. `main` is the session's own
// transcript's (-Infinity when it has no request yet), left undefined when that transcript
// was not among them. A subagent's key is the hash of the id in its file's name
// (agent-<id>.jsonl), as its hooks send it. The open tool uses ([{ name, at }], lib/
// parse-transcript.mjs, openTools) are the newest response's that have no result yet: the
// newest transcript's when a session has two own files.
//
// A request dated more than FUTURE_MAX_MS past `now` is no time here (board d057ed73,
// Ultron's 12-05 L7; the live list has had the rule since 5057beb8). A line's time is its
// writer's clock and a transcript is a file anything can write: one line dated next year
// made its thread's newest time next year, so the thread read as past every card
// (threadPast) and as having answered every wait (lib/needs-you.mjs, confirmWaits), and a
// forged line could close a card nobody answered. Such a line is passed over; the
// thread's time is its newest line that is not ahead.
const AGENT_FILE = /(?:^|\/)agent-([^/]+)\.jsonl$/;
const usesOf = list => (Array.isArray(list) ? list.filter(u => isObject(u) && typeof u.name === 'string' && Number.isFinite(u.at)) : []);
const openOf = t => usesOf(t.openTools);
// The calls a channel's Deny ended (parse-transcript.mjs, deniedTools), on the session's entry
// under `denied` with their thread; an entry with none has no such field.
const noteDenied = (e, agent, t) => { for (const u of usesOf(t.deniedTools)) (e.denied ??= []).push({ agent, ...u }); };
export function threadTimes(transcripts, now = Date.now()) {
  const out = new Map();
  const until = now + FUTURE_MAX_MS;
  const entry = sid => {
    if (!out.has(sid)) out.set(sid, { main: undefined, agents: new Map(), types: new Map(), mainOpen: undefined, agentsOpen: new Map() });
    return out.get(sid);
  };
  for (const t of Array.isArray(transcripts) ? transcripts : []) {
    if (!isObject(t) || typeof t.sessionId !== 'string' || t.sessionId === '') continue;
    let last = -Infinity;
    for (const r of Array.isArray(t.records) ? t.records : []) if (Number.isFinite(r?.ts) && r.ts > last && r.ts <= until) last = r.ts;
    const e = entry(t.sessionId);
    if (t.subagent) {
      const id = typeof t.filePath === 'string' ? AGENT_FILE.exec(t.filePath)?.[1] : null;
      if (!id) continue;
      const key = agentKey(id);
      noteDenied(e, key, t);
      if (!(e.agents.get(key) > last)) e.agentsOpen.set(key, openOf(t));
      e.agents.set(key, Math.max(e.agents.get(key) ?? -Infinity, last));
      if (typeof t.meta?.agentType === 'string') e.types.set(key, t.meta.agentType);
    } else {
      noteDenied(e, null, t);
      if (!(e.main > last)) e.mainOpen = openOf(t);
      e.main = Math.max(e.main ?? -Infinity, last);
    }
  }
  return out;
}

// ---- which thread a permission card is ----

// A thread's tool use is a card's when it was written from CARD_NEAR_MS before the card
// was relayed to CARD_SKEW_MS after: Claude Code writes the tool use, then runs the
// PreToolUse hooks and, in auto mode, the classifier, then shows the prompt.
export const CARD_NEAR_MS = 2 * MIN;
export const CARD_SKEW_MS = 5e3;

// Which threads of `sessions` (the lead's session ids) a card for `tool` relayed at `at`
// may be: every thread whose newest response has an open tool use of that name in the
// window above, each once (its use nearest to `at`), the session's own thread first. In a
// session of `current` (the ones written since the channel's current process said hello),
// an open tool use of that name written up to CARD_SKEW_MS after `at` counts however old
// it is (board 7d284b3a, Ultron's M1 on 48308589): a prompt opens when the call before it
// in the same response has run, so two Bash calls in one response, the first taking 5
// minutes, relay the second's card 5 minutes after its call. Only in a current session: a
// session of an older process keeps the calls it left open when it ended open for good,
// and one of those would hold every later card of that tool.
// Answers [{ sessionId, agent (null: the session's own thread), name, toolAt, key }], empty
// when none is; `key` only for a call found by the card's command key (`match`, below).
// All of them, not the nearest (board 48308589): two threads can each hold an open call of
// one tool around one card, the lead's own running and a subagent's waiting at its prompt,
// and a card matched to the wrong one closed when that one finished while the
// right one still waited. The card is answered only once every one of them is past it
// (threadPast). An open tool use alone never says a prompt waits (a running tool looks
// the same).
//
// `match` (board 71bdc8ad): a Bash card's command key (lib/call-match.mjs). An open call
// whose own key differs is another command, so never the card's: on 2026-12-17 the lead's
// call line reached his transcript about 25 s after the prompt opened, and until then a
// subagent's open Bash was the only call of the tool a pass could have found. A call with
// no key (no command to compare), and every call for a card whose command is not known,
// count as before.
export function cardThreads(threads, sessions, tool, at, current = null, match = undefined) {
  if (typeof tool !== 'string' || tool === '' || !Number.isFinite(at) || !(threads instanceof Map)) return [];
  const anyAge = current instanceof Set ? current : new Set();
  const out = [];
  const consider = (sessionId, agent, newest, open) => {
    if (!Array.isArray(open)) return;
    let best = null;
    for (const u of open) {
      if (u.name !== tool || u.at > at + CARD_SKEW_MS) continue;
      if (typeof match === 'string' && typeof u.key === 'string' && u.key !== match) continue;
      if (u.at < at - CARD_NEAR_MS && !anyAge.has(sessionId)) continue;
      // The thread wrote no request after its tool use (it is the newest response's).
      if (Number.isFinite(newest) && newest > u.at) continue;
      if (best === null || Math.abs(at - u.at) < Math.abs(at - best.at)) best = u;
    }
    if (best !== null) out.push({ sessionId, agent, name: best.name, toolAt: best.at, ...(typeof match === 'string' && best.key === match ? { key: match } : {}) });
  };
  for (const sid of new Set(Array.isArray(sessions) ? sessions : [])) {
    const t = threads.get(sid);
    if (!isObject(t)) continue;
    consider(sid, null, t.main, t.mainOpen);
    for (const [key, open] of t.agentsOpen instanceof Map ? t.agentsOpen : []) consider(sid, key, t.agents instanceof Map ? t.agents.get(key) : undefined, open);
  }
  return out;
}

// Whether a thread a card may be (one of cardThreads' answers) has gone past it: its call
// is not open in its newest response any more (it has its result: allowed and run, or
// denied), or the thread wrote a request after it, or it stopped (`stoppedAt`,
// lib/live-agents.mjs endedThreads' times for the session: Map<agentKey, time>). Answers true, false (still at it), or null when this
// pass did not read that thread.
//
// "Its call" is the one with the card's command when the thread was found by it (`key`;
// board 0f77afb8): another Bash call of the same response still running no longer makes an
// answered card look open. With no key (another tool, or a Bash card taken by tool and
// time) it is any call of that name, since which of two parallel calls the card is for is
// not known, and closing the wrong one's card is worse than keeping it.
export function threadPast(threads, ref, stopped = null) {
  if (!isObject(ref) || !(threads instanceof Map)) return null;
  const t = threads.get(ref.sessionId);
  if (!isObject(t)) return null;
  const own = ref.agent === null;
  const newest = own ? t.main : t.agents instanceof Map ? t.agents.get(ref.agent) : undefined;
  if (!(Number.isFinite(newest) || newest === -Infinity)) return null;
  if (newest > ref.toolAt) return true;
  const stop = !own && stopped instanceof Map ? stopped.get(ref.agent) : undefined;
  if (Number.isFinite(stop) && stop >= ref.toolAt) return true;
  const open = own ? t.mainOpen : t.agentsOpen instanceof Map ? t.agentsOpen.get(ref.agent) : undefined;
  if (!Array.isArray(open)) return null;
  return !open.some(u => u.name === ref.name && (typeof ref.key !== 'string' || typeof u.key !== 'string' || u.key === ref.key));
}

// Whether that very call of a thread (`ref`, as cardThreads gives it) was ended by a Deny that came
// through a channel, by the transcripts of this pass.
export const deniedByChannel = (threads, ref) => (threads instanceof Map ? threads.get(ref?.sessionId)?.denied ?? [] : [])
  .some(u => u.agent === ref.agent && u.name === ref.name && u.at === ref.toolAt && (typeof ref.key !== 'string' || u.key === ref.key));

// Whether an open card in the chat can take the answer for a permission wait, so the
// reminder may send the owner there (board 88c1d4ec, Ultron's L4; it was any open card of
// the wait's tool label, Deny-only ones and other sessions' included, and "an MCP tool"
// matched any MCP tool). `wait` is lib/needs-you.mjs's permissionThread: { sessionId, asks:
// [{ agent, tool }], hint }; `card` is { tool, canAllow } (canAllow: lib/approvals.mjs's
// view, as the page offers Allow); `threads` the threads a sessions pass found for the
// card (lib/answered-elsewhere.mjs, threadsOf: [{ sessionId, agent }], or null before one
// judged it). True only when Allow is offered there, a pass put the card in the wait's
// session, and: with an ask, the oldest ask's (the one the push names) tool by its own
// name and its thread; with none (hooks that name no tool), its hint's label, and with
// neither ask nor hint, no card (Ultron's L2 on jos/card-lows: any Allow card in the
// session counted; none is the safer of his two options, since such a wait names no tool
// and no card was relayed in the two minutes before it, so no card there is known to be
// its; hasCardFor adds the wait that can be one card only). Anything not known is no card: the words then name the other places.
export function cardTakesWait(wait, card, threads) {
  if (!isObject(wait) || !isObject(card) || card.canAllow !== true || typeof card.tool !== 'string') return false;
  if (typeof wait.sessionId !== 'string' || !Array.isArray(threads)) return false;
  const here = threads.filter(t => isObject(t) && t.sessionId === wait.sessionId);
  if (here.length === 0) return false;
  const first = (Array.isArray(wait.asks) ? wait.asks : []).find(a => isObject(a));
  if (first) return first.tool === card.tool && here.some(t => (t.agent ?? null) === (first.agent ?? null));
  return typeof wait.hint === 'string' && toolLabel(card.tool) === wait.hint;
}

// The reminder's `hasCard` from the server's parts: `waitThread(key)` (needs-you's
// permissionThread), `openCards()` (the chat's open cards), `canAllow(card)` (approvals'
// view) and `threadsOf(requestId)` (answered-elsewhere's). A part that throws makes the
// reminder count no card (createApprovalReminders).
// A wait from the chat's own card (cardWaits, board 3af59c93) is that card: the page can
// take the answer while it is still open there and offers Allow. So is the hooks' wait whose
// prompt can be only one of the chat's cards, by time (`card`, lib/wait-answers.mjs; board
// 383b8656): before a sessions pass has found the card's threads, up to a minute, nothing else
// ties the two, and the words sent the owner to the terminal for a card on the page.
export const hasCardFor = ({ waitThread, openCards, canAllow, threadsOf }) => w => {
  if (typeof w?.requestId === 'string') return (openCards() ?? []).some(p => isObject(p) && p.requestId === w.requestId && canAllow(p) === true);
  const wait = waitThread(w?.key);
  if (!isObject(wait) || wait.noCard === true) return false;
  if (typeof wait.card === 'string' && (openCards() ?? []).some(p => isObject(p) && cardId(p) === wait.card && canAllow(p) === true)) return true;
  return (openCards() ?? []).some(p => isObject(p) && cardTakesWait(wait, { tool: p.tool, canAllow: canAllow(p) === true }, threadsOf(p.requestId) ?? null));
};

// A permission wait's tool and the subagent that asked, for the page and the words: the
// oldest open ask's (lib/needs-you.mjs), else the chat card's hint the wait opened with.
// `typeOf(sessionId, agentKey)` answers a subagent's type; `rosterName(word)` the
// roster's name for it or null. A subagent not on the roster is "a subagent".
// `w.unsure` (lib/wait-answers.mjs, judgeAsks): whose prompt is left can't be told, so nobody is
// named: "a subagent" when it is surely one's, else no run, as for a card that may be the lead's.
export function describeWait(w, asks, { typeOf = () => null, rosterName = () => null } = {}) {
  const first = (Array.isArray(asks) ? asks : []).find(a => isObject(a));
  if (first && w.unsure) return { tool: toolLabel(first.tool), run: w.unsure === 'sub' ? 'a subagent' : null };
  if (first) {
    const run = first.agent === null || first.agent === undefined ? null : (safeName(rosterName(typeOf(w.sessionId, first.agent))) ?? 'a subagent');
    return { tool: toolLabel(first.tool), run };
  }
  return { tool: toolLabel(w.hint ?? null), run: null };
}

// The lead's approval cards from the needs-you view (needsYouView with detailFor):
// [{ key, who, run, tool, since }], oldest first. `own` is true for the lead's own
// thread, and for a wait whose thread is not known (no ask: the hooks before board
// 9fb32c4d's entries, which clear such a wait on any tool use, so one that lasts is the
// lead's own prompt or one nothing else in his session is past).
// With `threadOf(key)` (needs-you's permissionThread), each wait also says whether the
// hooks named its thread (board 3af59c93, Ultron's M1): `thread` 'own' (the oldest open
// ask is the session's own thread's), 'sub' (a subagent's), or null (no ask: the 11-12
// hooks, which name none). `run: null` alone can't tell the lead's own named prompt from
// an unnamed one, and only an unnamed one may give way to a subagent's card
// (mergeCardWaits). A threadOf that throws or answers nothing is null.
// `card` is the one card of the chat the prompt can be, when there is just one, and `noCard` (only
// when true) says that it has none there (both permissionThread's).
export function approvalWaits(view, leadName, { threadOf } = {}) {
  if (typeof leadName !== 'string' || leadName === '') return [];
  const threadFor = key => { try { return threadOf(key); } catch { return null; } };
  const cardOf = t => (typeof t?.card === 'string' ? { card: t.card } : t?.noCard === true ? { noCard: true } : {});
  const judgedOf = t => (t?.judged === true ? { judged: true, ...(t.unsure ? { unsure: t.unsure } : {}) } : {});
  const threadWord = t => {
    if (t?.unsure) return t.unsure === 'sub' ? 'sub' : null;
    const first = (isObject(t) && Array.isArray(t.asks) ? t.asks : []).find(a => isObject(a));
    if (!first) return null;
    return typeof first.agent === 'string' && first.agent !== '' ? 'sub' : 'own';
  };
  return (Array.isArray(view) ? view : [])
    .filter(w => isObject(w) && w.kind === 'permission' && w.who === leadName && Number.isFinite(w.since))
    .map(w => [w, typeof threadOf === 'function' ? threadFor(w.key) : null])
    .map(([w, t]) => ({ key: w.key, who: w.who, run: typeof w.run === 'string' ? w.run : null, tool: TOOL_LABELS.includes(w.tool) ? w.tool : null, since: w.since, own: typeof w.run !== 'string', ...(typeof threadOf === 'function' ? { thread: threadWord(t) } : {}), ...cardOf(t), ...judgedOf(t), ...answerOf(w) }))
    .sort((a, b) => a.since - b.since);
}

// The subagents' approval cards from the chat itself (board 3af59c93, 2026-12-01). On
// 11-30 at 23:06 ET Ultron's background run in the lead's session stopped at a Bash
// prompt. Its card was relayed, pushed once and kept open all night, and Jeff allowed it
// at 08:17. But the needs-you wait that approvalWaits reads opened at 23:06:38 and closed
// twelve seconds later: the live hooks are still the 11-12 entries, which name no thread
// (NEXT.md §28's add-needs-you-matching.py was never applied), so another thread's
// PostToolUse in the same session ended it. So approvalWaits had nothing, and no reminder
// went to the devices. The run wrote nothing more, so after 15 minutes it left the live
// agents list (lib/live-agents.mjs), and every idle wake-up from 05:55 on said "no agent
// run is live".
//
// The chat's own record needs no hook. A card a sessions pass matched to threads of the
// lead's (lib/answered-elsewhere.mjs, refsOf: cardThreads' answer) stays open until every
// one of them is past it, and that is the same test that kept ozbmn open all night. Each
// such card is a wait here: [{ key, requestId, who, run, tool, since, own }], plus
// `runs` (the subagents' names it may be) for mergeCardWaits' pairing.
// `cards` is the chat store's closablePermissions() (open, or timed out on the page while
// Claude Code may still wait: the wait is real either way; hasCardFor says whether the
// page can still take the answer). `threadsOf(requestId)` answers null before a pass judged
// the card and [] when it found no thread; neither is a wait. `pastOf(ref)` (threadPast
// over the latest pass) drops a thread already past the card: the refs are kept as
// the card's first pass found them (Ultron's M1; lib/answered-elsewhere.mjs, searchAgain, may
// add to them), so a lead's own call that was running beside the prompt and has since ended no
// longer makes the card ambiguous. A
// card none of whose threads is left is no wait (the next pass closes it).
// Whose: only subagent threads left, the subagent's (`own: false`, `run` its roster name,
// "a subagent" when two names or none); any thread of the lead's own left, `own: true`
// and no run (Ultron's M1: fail toward the idle wake-up's hold and the answer watch's
// cause, never name a subagent for what may be his own prompt).
// `typeOf(sessionId, agentKey)` and `rosterName(word)` name the subagent as describeWait
// does.
//
// `sessionAt` is the chat store's permissionSessionAt: when the current channel session
// began (null before any hello). A card relayed before it is no wait (board fab14fd3,
// Ultron's L1 on 3af59c93): its channel process, and the Claude Code process that held the
// prompt, are gone (a new process's hello, or the old one's bye). The store already ends
// every open card then, but a card the page had timed out stays closable, and its threads
// still look held in the old transcript (nothing writes there again), so it was a wait
// until the store forgot it at 7 days. A restart of this server with the same channel
// process keeps that session's start (chat-store.mjs, channelHello), so its cards stay.
//
// What it can't tell, like every transcript read (lib/answered-elsewhere.mjs, "What this
// can't do"): a prompt answered in Discord or the terminal whose call then runs a long time
// looks like a prompt still waiting until the call ends.
export function cardWaits(cards, { threadsOf, leadName, pastOf = () => false, typeOf = () => null, rosterName = () => null, sessionAt = null } = {}) {
  if (typeof leadName !== 'string' || leadName === '' || typeof threadsOf !== 'function') return [];
  const out = [];
  for (const p of Array.isArray(cards) ? cards : []) {
    if (!isObject(p) || typeof p.requestId !== 'string' || p.requestId === '' || !Number.isFinite(p.relayedAt)) continue;
    if (Number.isFinite(sessionAt) && p.relayedAt < sessionAt) continue;
    let threads = null;
    try { threads = threadsOf(p.requestId); } catch { threads = null; }
    if (!Array.isArray(threads)) continue;
    const known = threads.filter(t => {
      if (!isObject(t) || typeof t.sessionId !== 'string') return false;
      let past = false;
      try { past = pastOf(t) === true; } catch { past = false; }
      return !past;
    });
    if (known.length === 0) continue;
    const subs = known.filter(t => typeof t.agent === 'string' && t.agent !== '');
    const runs = [...new Set(subs.map(t => {
      let type = null, name = null;
      try { type = typeOf(t.sessionId, t.agent); } catch { type = null; }
      try { name = safeName(rosterName(type)); } catch { name = null; }
      return name ?? 'a subagent';
    }))];
    const base = { key: `${CARD_KEY}${p.requestId}`, requestId: p.requestId, who: leadName, tool: toolLabel(p.tool), since: p.relayedAt, runs, ...refusesOf(p) };
    if (subs.length < known.length) out.push({ ...base, run: null, own: true });
    else out.push({ ...base, run: runs.length === 1 ? runs[0] : 'a subagent', own: false });
  }
  return out.sort((a, b) => a.since - b.since);
}

// approvalWaits' list (from the hooks) and cardWaits' (from the chat) as one list, each
// prompt once, oldest first, without the cards' `runs`. The hooks' wait comes a few
// seconds after the card is relayed (Notification is sent 6 s after the prompt shows), so
// a pair is matched when they began within CARD_NEAR_MS of each other, by the tool when
// both name one. The hooks waits that name their thread pair first (Ultron's M1):
//   - named a subagent's (`thread` 'sub', or a `run` from older callers): pairs with a
//     card that may be that run (its `run`, or one of its `runs`); the hooks' wait stays
//     (its key carries its reminder count, and the hooks know the thread);
//   - named the lead's own (`thread` 'own'): pairs with a card that may be his (`own`);
//     the hooks' wait stays, never relabeled as a subagent's;
// then the ones that name no thread (`thread` null: the 11-12 hooks, `own` by default):
//   - with a subagent card near it and no card near it that may be the lead's own: one
//     prompt, and the card's wait stays, since it says whose it is;
//   - else with a card near it that may be his own: one prompt, the hooks' wait stays.
// A card left unpaired is a wait of its own (a card that may be the lead's is `own`), and
// each wait or card pairs at most once.
// A hooks wait that names no thread (`thread` null) has its tool only from the chat's
// newest open card when it opened (server.mjs, cardToolHint; lib/needs-you.mjs, hint), which
// may be another prompt's card. So it pairs by time alone (board 068c7504, Ultron's L2 on
// 3af59c93): with the tool required, a hint taken from the wrong card left the prompt's own
// card unpaired, and one prompt counted twice.
// The wait kept for a pair says which wait it stood in for (`twin`, waitId of the other),
// so the reminders keep one schedule for the prompt whichever of the two is kept, now or
// later (createApprovalReminders; Ultron's L2: a mixed card that turned into a subagent's,
// or a hooks wait that ended beside its card, put a new key in the reminders at, say, 165
// minutes, and firstSchedule then sent a 7th push).
// Every wait with a card also carries that card's own time (`cardSince`), whichever of the
// two is kept: the hooks' `since` is seconds off it, and the page must know which wait is
// the card it shows (board 4a8037e0; Ultron's M1, 12-21: matched by the nearest time, one
// agent's name could go on another's card).
// A hooks wait that says which card it is (`card`: the only one it can be) pairs with that card
// and no other, before any of the above (board 383b8656): with two cards seconds apart, one of
// them answered, the nearest was not always the one that is left. One known to have no card
// (`noCard`) pairs with none: beside a subagent's card it was hidden behind that card.
// An ask of hooks that name the thread was weighed against the cards already (`judged`): with no
// `card` it pairs only with one that can be that thread's alone, since a card two threads may be
// would take its name (Ultron's M1 and M2, 12-25). With one that no sessions pass has found the
// threads of yet, it says that card's time itself, so the page does not count the two apart.
export const waitId = w => `${w.key}:${w.since}`;
// A chat card's own id, from its request (`{ requestId, relayedAt }`): the waitId of the wait
// cardWaits makes of it, so a hooks wait kept for the pair names it too (`twin`). The time is
// in it, because a request id can come round again.
const CARD_KEY = 'card:';
export const cardId = p => waitId({ key: `${CARD_KEY}${p.requestId}`, since: p.relayedAt });
// A wait's `answer` as it goes on (the header), checked: nothing for a wait with none.
const ANSWER_STATES = ['sent', 'unsure'];
const answerOf = w => {
  const a = w?.answer;
  if (!isObject(a) || !Number.isFinite(a.at) || !['allow', 'deny', 'refused'].includes(a.how)) return {};
  return { answer: { at: a.at, how: a.how, ...(ANSWER_STATES.includes(a.state) ? { state: a.state } : {}) } };
};
// When the channel refuses a wait's card if nobody answers it (`refusesAt`; NEXT §180): nothing for
// a wait whose card never refuses itself, or with no card.
const refusesOf = w => (Number.isFinite(w?.refusesAt) ? { refusesAt: w.refusesAt } : {});
// Every id a wait goes by: its own, and its pair's.
const idsOf = w => (typeof w.twin === 'string' ? [waitId(w), w.twin] : [waitId(w)]);
export function mergeCardWaits(hookWaits, cardList) {
  const hooks = (Array.isArray(hookWaits) ? hookWaits : []).filter(w => isObject(w) && Number.isFinite(w.since));
  const cards = (Array.isArray(cardList) ? cardList : []).filter(w => isObject(w) && Number.isFinite(w.since));
  const near = (a, b) => Math.abs(a.since - b.since) <= CARD_NEAR_MS && (a.tool === null || b.tool === null || a.tool === b.tool);
  const nearInTime = (a, b) => Math.abs(a.since - b.since) <= CARD_NEAR_MS;
  const used = new Set();
  const free = test => cards.find(c => !used.has(c) && test(c));
  const mayBe = (c, run) => c.run === run || (Array.isArray(c.runs) && c.runs.includes(run));
  const named = h => h.thread === 'sub' || h.thread === 'own' || (h.thread === undefined && typeof h.run === 'string');
  const out = new Map(); // hooks wait -> the wait kept for it
  const pair = (h, c, keep) => { used.add(c); out.set(h, { ...keep, twin: waitId(keep === h ? c : h), cardSince: c.since, ...refusesOf(c), ...answerOf(c), ...answerOf(h) }); };
  for (const h of hooks) {
    if (h.noCard === true) { out.set(h, h); continue; }
    const c = typeof h.card === 'string' ? free(x => waitId(x) === h.card) : undefined;
    if (c) pair(h, c, (named(h) && !h.unsure) || c.own === true ? h : c);
    else if (h.judged === true && typeof h.card === 'string') out.set(h, { ...h, cardSince: Number(h.card.slice(h.card.lastIndexOf(':') + 1)) });
  }
  for (const h of hooks.filter(x => !out.has(x) && named(x))) {
    const sub = h.thread === 'sub' || (h.thread === undefined && typeof h.run === 'string');
    const alone = c => h.judged !== true || (Array.isArray(c.runs) ? c.runs : []).length === (sub ? 1 : 0);
    const twin = sub ? free(c => near(c, h) && alone(c) && typeof h.run === 'string' && mayBe(c, h.run)) : free(c => near(c, h) && alone(c) && c.own === true);
    if (twin) pair(h, twin, h);
    else out.set(h, h);
  }
  for (const h of hooks.filter(x => !out.has(x) && !named(x))) {
    if (h.judged === true) { out.set(h, h); continue; }
    const close = h.thread === null ? nearInTime : near;
    const subCard = free(c => close(c, h) && c.own !== true);
    const ownCard = free(c => close(c, h) && c.own === true);
    if (subCard && !ownCard) pair(h, subCard, subCard);
    else if (ownCard) pair(h, ownCard, h);
    else out.set(h, h);
  }
  const strip = ({ runs, card, judged, unsure, ...w }) => { void runs; void card; void judged; void unsure; return w; };
  const kept = hooks.map(h => out.get(h)).concat(cards.filter(c => !used.has(c)).map(c => ({ ...c, cardSince: c.since })));
  return kept.map(strip).sort((a, b) => a.since - b.since);
}

// ---- the page's approval waits ----

// The approval waits as the page's Now tab reads them (board c096fc21, NEXT.md §70). On
// 11-30 a run stuck on a card for nine hours wrote nothing after its prompt, so after 15
// minutes it left the live list (lib/live-agents.mjs), and the tab's empty line read the
// page's `needsYou`, the hooks' waits only, which the 11-12 hooks had closed twelve
// seconds in. So the tab said "No agents running." all night. The merged waits
// (approvalWaitsNow: the hooks' and the chat's cards, mergeCardWaits) were there; they fed
// the reminders, the answer watch's file and the idle wake-up, never the page.
//
// `waits` is that merged list (the lead's). `view` is needs-you's view: its permission
// waits in sessions not the lead's (`leadName`) are added as they are, so the tab loses
// none it showed before. Each wait goes out as { who, run, tool, since, cardSince, row,
// chat }, oldest first, and nothing else: `who` and `run` roster names (or "a subagent")
// that pass SAFE_NAME, `tool` one of TOOL_LABELS, `cardSince` when its card in the chat was
// relayed (mergeCardWaits; null with no card), which is how the Overview knows the wait its
// open card is, `row` the live row id of the one subagent run the prompt is (or null), and
// `chat` whether the Chat tab can take the answer now (`chatFor(wait)`, the reminders'
// hasCard). Never a key, a request id, a session id or an
// agent id: the row id is the hash the live list already sends.
// The row: `rowOf({ sessionId, agent })` (lib/live-agents.mjs, runIds) for
//   - a card wait (`requestId`) that is a subagent's (`own: false`): its threads
//     (`refsOf(requestId)`, answered-elsewhere's refsOf) less the ones past it (`pastOf`),
//     and only when one subagent thread is left. Two runs it may be: no row, since marking
//     both would say one waits that doesn't; the line under the list names it.
//   - a hooks wait the §28 hooks named a subagent's (`thread` 'sub'): its oldest ask's
//     thread (`threadOf(key)`, needs-you's permissionThread).
// The lead's own waits, and a card that may be his, have no row: the lead is not a row.
// Any part that throws gives no row (or no chat), never a dropped wait.
// `answer` { at, how, state } goes with a wait answered here whose answer is on its way or did
// not arrive (the header); no other wait has the field. Nor has any but one of the lead's with no
// card in the chat `noCard`: where it can be answered, 'discord' (there, or as below) or,
// with Discord switched off (`discord()` false), 'terminal' (the page's words name the Claude app too).
export const ROW_ID = /^[0-9a-f]{16}$/;
// The threads a card may still be, each once: its refs (refsOf) less the ones past it, as
// [{ sessionId, agent (null: the session's own thread) }].
function threadsLeft(refs, pastOf) {
  const left = new Map();
  for (const t of Array.isArray(refs) ? refs : []) {
    if (!isObject(t) || typeof t.sessionId !== 'string') continue;
    let past = false;
    try { past = pastOf(t) === true; } catch { past = false; }
    const agent = typeof t.agent === 'string' && t.agent !== '' ? t.agent : null;
    if (!past) left.set(`${t.sessionId}\n${agent ?? ''}`, { sessionId: t.sessionId, agent });
  }
  return [...left.values()];
}
export function pageWaits(waits, { view = [], leadName = null, rowOf = () => null, refsOf = () => null, pastOf = () => false, threadOf = () => null, chatFor = () => false, discord = () => false } = {}) {
  const tryOr = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
  const rowFor = ref => {
    const id = tryOr(() => rowOf(ref), null);
    return typeof id === 'string' && ROW_ID.test(id) ? id : null;
  };
  const refOf = w => {
    if (typeof w.requestId === 'string') {
      if (w.own !== false) return null;
      const subs = threadsLeft(tryOr(() => refsOf(w.requestId), null), pastOf).filter(t => t.agent !== null);
      return subs.length === 1 ? subs[0] : null;
    }
    if (w.thread !== 'sub') return null;
    const t = tryOr(() => threadOf(w.key), null);
    const first = (isObject(t) && !t.unsure && Array.isArray(t.asks) ? t.asks : []).find(a => isObject(a));
    return isObject(t) && typeof t.sessionId === 'string' && typeof first?.agent === 'string' && first.agent !== '' ? { sessionId: t.sessionId, agent: first.agent } : null;
  };
  const lead = (Array.isArray(waits) ? waits : []).filter(w => isObject(w) && Number.isFinite(w.since));
  const others = (Array.isArray(view) ? view : []).filter(w => isObject(w) && w.kind === 'permission' && Number.isFinite(w.since) && !(typeof leadName === 'string' && leadName !== '' && w.who === leadName));
  return [...lead, ...others].map(w => {
    const ref = refOf(w);
    return {
      who: safeName(w.who),
      run: safeName(w.run),
      tool: TOOL_LABELS.includes(w.tool) ? w.tool : null,
      since: w.since,
      cardSince: Number.isFinite(w.cardSince) ? w.cardSince : null,
      row: ref ? rowFor(ref) : null,
      chat: tryOr(() => chatFor(w), false) === true,
      ...answerOf(w),
      ...refusesOf(w),
      ...(w.noCard === true ? { noCard: tryOr(() => discord(), false) === true ? 'discord' : 'terminal' } : {})
    };
  }).sort((a, b) => a.since - b.since);
}
// The prompts answered in JarvisOS whose call has not ended (lib/answered-here.mjs, `list`), as
// the page gets them beside the waits (`approvalsAnswered`): [{ who, run, tool, since, at, how,
// row }], the last answer first. The same rules for what goes out.
export function pageAnswered(list, { rowOf, refsOf, pastOf } = {}) {
  return pageWaits(list, { rowOf, refsOf, pastOf }).filter(w => w.answer).map(w => ({ who: w.who, run: w.run, tool: w.tool, since: w.since, at: w.answer.at, how: w.answer.how, row: w.row })).sort((a, b) => b.at - a.at);
}

export const minutesOf = (ms) => Math.max(0, Math.floor(ms / MIN));

// One card in words: "Jarvis's approval card (Bash), open 42 min", "Vision's approval
// card (Bash, in Jarvis's session), open 42 min".
export function waitWords(w, now) {
  const subject = w.run ?? w.who;
  const what = [w.tool, w.run ? `in ${w.who}'s session` : null].filter(Boolean).join(', ');
  return `${subject}'s approval card${what ? ` (${what})` : ''}, open ${minutesOf(now - w.since)} min`;
}

// ---- the reminder ----

export const REMINDER_TAIL = 'Answer it in Needs you in JarvisOS.';
// When no card in the chat can take the answer (its window ended, or a restart of this
// server didn't bring it back; board ee0bd552), the words name the places left. Only the lead's cards
// are reminded of. His session is started with Remote Control, so the Claude app shows its prompts, but it
// can be started without and nothing tells this server: so the Mac mini is named too, never the app alone.
export const REMINDER_TAIL_NO_CARD = 'Answer it in the Claude app or at the Mac mini.';
// The same for a prompt that never had a card here (`noCard`), until Discord is switched off: its
// permission messages still work, and the owner may be out (Ultron's L5 on board 383b8656).
export const REMINDER_TAIL_DISCORD = 'Answer it in Discord, in the Claude app or at the Mac mini.';
const REMINDER_SHAPE = /^[A-Za-z][A-Za-z0-9 ._'-]{0,39} has waited (?:\d{1,2} min|\d{1,3} h(?: \d{1,2} min)?) on an approval card\.(?: Stopped since (?:[1-9]|1[0-2]):[0-5]\d [ap]m\.)?(?: It refuses itself at (?:[1-9]|1[0-2]):[0-5]\d [ap]m\.)?(?: \d{1,2} more cards? (?:is|are) waiting too\.)? Answer it in (?:Needs you in JarvisOS|the Claude app or at the Mac mini|Discord, in the Claude app or at the Mac mini)\.$/;
// A wait's length as the push says it: "42 min" under an hour, then "7 h 55 min" (or
// "2 h"), so a card left all night reads at a glance (board e7427be1, the 12-18 night:
// the 07:00 reminder said "475 min").
export function waitedWords(mins) {
  if (!(mins >= 60)) return `${mins} min`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
// A time of day in this server's local time, "11:04 pm".
export function clockOf(ms) {
  const d = new Date(ms);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`;
}
// The push's words: the oldest due card's name (the subagent's, else the session's) and
// how long it has waited, from an hour on with the time it opened ("Stopped since 11:04
// pm.": the morning after a night held by quiet hours says when the freeze began), how
// many more cards wait, and where to answer: the page only with `card` true (a card there
// is open for it). Always " on an approval card." in it: web/public/sw.js tags it by that.
export function reminderBody(waits, now, { card = false, discord = false } = {}) {
  const list = (Array.isArray(waits) ? waits : []).filter(w => isObject(w) && Number.isFinite(w.since));
  if (list.length === 0) return null;
  const first = list[0];
  const name = safeName(first.run) ?? safeName(first.who) ?? 'Jarvis';
  const mins = Math.min(9999, minutesOf(now - first.since));
  const more = Math.min(99, list.length - 1);
  const since = mins >= 60 ? ` Stopped since ${clockOf(first.since)}.` : '';
  const over = Number.isFinite(first.refusesAt) && first.refusesAt > now ? ` It refuses itself at ${clockOf(first.refusesAt)}.` : '';
  const body = `${name} has waited ${waitedWords(mins)} on an approval card.${since}${over}${more > 0 ? ` ${more} more card${more === 1 ? ' is' : 's are'} waiting too.` : ''} ${card === true ? REMINDER_TAIL : discord === true && first.noCard === true ? REMINDER_TAIL_DISCORD : REMINDER_TAIL_NO_CARD}`;
  return isReminderPush(body) ? body : null;
}
export const isReminderPush = body => typeof body === 'string' && REMINDER_SHAPE.test(body);

// A card's schedule when this process first sees it. A card is normally seen in its first
// minute: none sent, the first due at REMIND_FIRST_MS. One first seen later was open before
// a restart (lib/needs-you.mjs, restore; board cf9b6496), and the last process may have sent
// the reminders whose times have passed, which it didn't say: all but the latest of those
// count as sent, and the latest is due now, so the restart sends one and the six stay six.
// One past all six gets none (the answer watch's alerts carry on).
export function firstSchedule(since, now) {
  let passed = 0;
  while (passed < REMIND_MAX && now >= since + REMIND_FIRST_MS + passed * REMIND_EVERY_MS) passed++;
  if (passed === 0) return { count: 0, nextAt: since + REMIND_FIRST_MS };
  if (passed >= REMIND_MAX && now >= since + REMIND_FIRST_MS + REMIND_MAX * REMIND_EVERY_MS) return { count: REMIND_MAX, nextAt: Infinity };
  return { count: passed - 1, nextAt: now };
}

// ---- at night (board e7427be1, the 12-18 night) ----
//
// On 2026-12-18 the lead's own Bash card opened at 23:04 local, 43 s after the owner's last
// message, and blocked his session until 08:06. Its one push went at 23:04; the reminder
// due at 23:14 waited for 07:00 under quiet hours, as built (§54), and the owner answered
// the third. What quiet hours do to a reminder is the owner's call, so it is a setting,
// config's `approvalReminders.night`, and the default keeps the old rule:
//   'hold'    every reminder due in quiet hours waits for 07:00 (the default).
//   'awake'   one due in quiet hours goes while the owner was using JarvisOS in the last
//             AWAKE_MS (ownerSeen: a device that takes pushes had its Chat tab open, or
//             made a signed-in request), else it waits as with 'hold'. On 12-18 the 23:14
//             reminder would have gone, the 23:44 one waited.
//   'always'  every reminder goes at its time, as the answer watch's "Jarvis is not
//             answering" alerts already do.
// Every other rule (six at most, the 10-minute gap) holds whatever the setting, and the
// sixth is never sent in quiet hours: it waits for 07:00, so a card left all night gets
// its morning line under every setting.
export const NIGHT_POLICIES = Object.freeze(['hold', 'awake', 'always']);
export const AWAKE_MS = 30 * MIN;
// The start line's words for each (server.mjs).
export const NIGHT_WORDS = Object.freeze({
  hold: 'held to 07:00',
  awake: `sent while JarvisOS was used in the last ${AWAKE_MS / MIN} min, else held to 07:00`,
  always: 'sent at their times'
});

export function readReminderConfig(config) {
  const problems = [];
  const out = night => ({ night, problems });
  const raw = config?.approvalReminders;
  if (raw === undefined || raw === null) return out('hold');
  if (!isObject(raw)) { problems.push('approvalReminders is not an object; reminders keep to quiet hours'); return out('hold'); }
  for (const k of Object.keys(raw)) if (k !== 'night') problems.push(`approvalReminders.${k} is not a setting (only "night"); it is ignored`);
  if (raw.night === undefined) return out('hold');
  if (!NIGHT_POLICIES.includes(raw.night)) {
    problems.push(`approvalReminders.night must be ${NIGHT_POLICIES.join(', ')}; reminders keep to quiet hours`);
    return out('hold');
  }
  return out(raw.night);
}

// When the owner was last seen using JarvisOS, from the server's parts: `devices()` the
// paired devices ([{ id, lastSeenAt, push, revokedAt }], lib/chat-devices.mjs, list) and
// `lastStream(id)` the chat routes' ('open', the time its last stream closed, or null).
// Only a device that takes pushes counts (lib/repush.mjs's M1 rule: a desktop page that
// takes none can sit open all night). Answers a time (`now` for an open Chat tab; a time
// ahead of the clock is read as now) or null. A part that throws counts as no sign.
export function ownerSeen({ devices = () => [], lastStream = () => null } = {}) {
  return now => {
    let list = [];
    try { list = devices(); } catch { list = []; }
    let best = null;
    for (const d of Array.isArray(list) ? list : []) {
      if (!isObject(d) || d.push !== true || d.revokedAt) continue;
      let s = null;
      try { s = lastStream(d.id); } catch { s = null; }
      if (s === 'open') return now;
      for (const t of [s, d.lastSeenAt]) if (Number.isFinite(t) && (best === null || Math.min(t, now) > best)) best = Math.min(t, now);
    }
    return best;
  };
}

// Why a reminder due in quiet hours goes now, or null when it waits for 07:00.
export function nightThrough(night, seenAt, now) {
  if (night === 'always') return 'night: always';
  if (night !== 'awake') return null;
  let seen = null;
  try { seen = seenAt(now); } catch { seen = null; }
  if (!Number.isFinite(seen) || now - seen >= AWAKE_MS) return null;
  return `night: awake, JarvisOS seen ${minutesOf(now - seen)} min ago`;
}

// The reminders: `push(body, { cards })` sends one to every paired device (lib/chat-push.mjs,
// approvalReminder) and answers { tried, reached, counted }; `cards` is each wait's card in the
// chat by its id, or null, for "Tell the device in my hand first" (lib/front.mjs). `step(waits, now)` runs each minute
// with approvalWaits' list. `quiet(now)` is the events module's isQuiet (server.mjs passes
// it; not imported here, so lib/chat-push.mjs can read the shape without the events
// module). In memory only: the waits themselves are (a restart forgets
// them, lib/needs-you.mjs). A card is known by its key and start, so a new prompt in the
// same session is a new card. `hasCard(w)` says whether the chat has an open card that can
// take the answer for the wait the push names (server.mjs, with cardTakesWait); one
// that throws counts as none, and so does none given: the words never send the owner to a card
// that isn't there. `discord()` says whether Discord still takes an answer (not switched off).
// A wait mergeCardWaits kept for a pair carries its twin's id too (`twin`): both ids lead to
// one schedule, so the prompt's count goes on whichever of the two is kept (board 068c7504).
// When both had a schedule of their own, the one with more pushes sent is kept.
// `night` says what quiet hours do to a due reminder, as a value of NIGHT_POLICIES or a function
// that answers one, asked at each due reminder (server.mjs passes the Switches' `night` row,
// lib/switches.mjs, so a change counts with no restart; one that throws or answers anything off
// the list reads as 'hold'): 'hold' waits for
// 07:00 (the default, as before), 'always' sends it, 'awake' sends it while `seenAt(now)`
// (ownerSeen) is under AWAKE_MS old and holds it otherwise. A reminder sent in quiet hours
// says why in its log line.
// `told(id)` says whether a reminder that covered the wait with this id (it was one of the due
// ones, named or in "and N more") was taken by a counted device (`counted`), until the wait
// ends. Never read from its count: a restart fills that in with reminders this process knows
// nothing of (firstSchedule), and a pair's two waits share it whichever card they are.
// `short(id)` says whether that card has the night's shorter limit (lib/chat-push.mjs, shortCard): it refuses
// itself soon and rang as often as it may, so it gets no reminder while it has. (No longer than two
// minutes past its time, whatever became of the refusal.)
export function createApprovalReminders({ short = () => false, push, log = console.log, quiet = () => false, hasCard = () => false, discord = () => false, night = 'hold', seenAt = () => null } = {}) {
  const cards = new Map(); // waitId -> { count, nextAt } (a pair's two ids share one)
  const reminded = new Set(); // the ids of the waits a reminder that reached a counted device covered
  let lastPushAt = null;
  let quietSaid = false;
  let sending = false;
  const idOf = waitId;
  const nightNow = () => {
    let v = night;
    if (typeof night === 'function') { try { v = night(); } catch { v = 'hold'; } }
    return NIGHT_POLICIES.includes(v) ? v : 'hold';
  };

  async function step(waits, now) {
    const list = (Array.isArray(waits) ? waits : []).filter(w => isObject(w) && typeof w.key === 'string' && Number.isFinite(w.since));
    const live = new Set(list.flatMap(idsOf));
    for (const id of cards.keys()) if (!live.has(id)) cards.delete(id);
    for (const id of reminded) if (!live.has(id)) reminded.delete(id);
    for (const w of list) {
      const ids = idsOf(w);
      const had = ids.map(id => cards.get(id)).filter(Boolean).sort((a, b) => b.count - a.count || b.nextAt - a.nextAt);
      const s = had[0] ?? firstSchedule(w.since, now);
      for (const id of ids) cards.set(id, s);
    }
    // One just answered here, the answer on its way: asked of nobody until it is known to have
    // missed (two minutes at most).
    const due = list.filter(w => { const c = cards.get(idOf(w)); return w.answer?.state !== 'sent' && !idsOf(w).some(id => short(id)) && c.count < REMIND_MAX && now >= c.nextAt; });
    if (due.length === 0) { quietSaid = false; return { status: 'none' }; }
    let nightWhy = null;
    if (quiet(now)) {
      // The last of a card's six is kept for 07:00, so a card left all night always gets
      // its morning line ("Stopped since ...") whatever the night did.
      const last = due.some(w => cards.get(idOf(w)).count >= REMIND_MAX - 1);
      nightWhy = last ? null : nightThrough(nightNow(), seenAt, now);
      if (nightWhy === null) {
        if (!quietSaid) log(`approval-wait: a reminder for ${waitWords(due[0], now)} waits for the end of quiet hours`);
        quietSaid = true;
        return { status: 'quiet' };
      }
    }
    quietSaid = false;
    if (lastPushAt !== null && now - lastPushAt < REMIND_GAP_MS) return { status: 'gap' };
    if (typeof push !== 'function' || sending) return { status: 'off' };
    let card = false, dc = false;
    try { card = hasCard(due[0]) === true; } catch { card = false; }
    try { dc = discord() === true; } catch { dc = false; }
    const body = reminderBody(due, now, { card, discord: dc });
    if (!body) return { status: 'refused' };
    sending = true;
    let r;
    const told = due.map(w => idsOf(w).find(id => id.startsWith(CARD_KEY)) ?? null);
    try { r = await push(body, { cards: told }); } catch { r = { tried: 0, reached: 0, failed: true }; } finally { sending = false; }
    const tried = Number.isInteger(r?.tried) ? r.tried : 0;
    const reached = Number.isInteger(r?.reached) ? r.reached : 0;
    if (tried === 0 && !r?.failed) {
      // Push is off or no device takes one: nothing to try; the card's time moves on.
      for (const w of due) cards.get(idOf(w)).nextAt = now + REMIND_EVERY_MS;
      log(`approval-wait: no device takes a push, so no reminder went for ${waitWords(due[0], now)}`);
      return { status: 'no-devices' };
    }
    lastPushAt = now;
    if (reached === 0) {
      for (const w of due) cards.get(idOf(w)).nextAt = now + REMIND_RETRY_MS;
      log(`approval-wait: a reminder for ${waitWords(due[0], now)} reached none of ${tried} device${tried === 1 ? '' : 's'}; tried again in ${REMIND_RETRY_MS / MIN} min`);
      return { status: 'missed' };
    }
    if (Number.isInteger(r.counted) && r.counted > 0) for (const id of due.flatMap(idsOf)) reminded.add(id);
    for (const c of new Set(due.map(w => cards.get(idOf(w))))) {
      c.count++;
      c.nextAt = now + REMIND_EVERY_MS;
    }
    const c0 = cards.get(idOf(due[0]));
    log(`approval-wait: a reminder went to ${reached} of ${tried} device${tried === 1 ? '' : 's'} for ${waitWords(due[0], now)}${due.length > 1 ? ` and ${due.length - 1} more` : ''} (reminder ${c0.count} of ${REMIND_MAX}${c0.count === REMIND_MAX ? ', the last' : ''})${nightWhy ? `, in quiet hours (${nightWhy})` : ''}`);
    return { status: 'sent', reached, tried };
  }

  return { step, told: id => reminded.has(id), size: () => new Set(cards.values()).size };
}

// Whether a counted device was told of this very wait's card: an approval push queued while
// it was open landed (`cardLanded(id)`, lib/chat-push.mjs), or a reminder that covered it did
// (`reminded(id)`, createApprovalReminders' told). The card is the wait itself (cardWaits) or
// the one mergeCardWaits paired it with (`twin`), never just any card of the same tool that is
// open. A wait with no card in the chat is a no.
export const pushedFor = ({ cardLanded, reminded }) => w => {
  const id = idsOf(w).find(i => i.startsWith(CARD_KEY));
  return id !== undefined && (cardLanded(id) === true || reminded(id) === true);
};

// ---- telling the lead of a subagent's card (board 8057522c) ----

// On 2026-12-22 a subagent of the lead's sat on one card from 02:44 to 03:37 while the lead
// went on saying its run was working. The card was a wait here the whole time, but a wait
// went only to the owner's devices, the page and the answer watch's file. So once a
// subagent's card has waited STUCK_AFTER_MS the lead gets one event of it
// (lib/events.mjs, `cards`), and he can stop that run and start it again another way.
export const STUCK_AFTER_MS = 10 * MIN;
// The cards due: from mergeCardWaits' list, each wait that is a subagent's (`own` false; one
// that may be the lead's own prompt is his, and he can't read an event while it blocks him)
// and has a card in the chat, whichever of a pair was kept, once that card has waited long
// enough by its own time (`cardSince`). Answers [{ card, id, run, tool, since, runs, row }]:
// `card` is cardId, `id` the request id alone. A wait with no card in the chat is none of
// these: answered or closed there, or never relayed, so there is nothing to name.
//
// Two runs can share a name, and the name alone could have the lead stop the healthy one
// (board 0f77afb8). So `runs` is how many runs the card may be: its threads (`refsOf`) less
// the ones past it (`pastOf`), or null when that isn't known (no threads given, or the
// lead's own thread is among them). `row` is the live row id (`rowOf`, as pageWaits' row)
// when it is exactly one, else null: the first 16 hex characters of the sha256 of the run's
// transcript path, which the page and a stop tag carry already. The lead matches it to his
// own runs with the channel's stop-match.mjs. A card all of whose threads are past it is
// none of these: the pass closes it.
// `kindOf(id)`: what the card is by its exact command ({ kind, what }; lib/card-line.mjs,
// NEXT §187), passed on as it is for the event to check; nothing when it gives none.
export function stuckCards(waits, now, { refsOf = () => null, pastOf = () => false, rowOf = () => null, kindOf = () => null } = {}) {
  const out = [];
  for (const w of Array.isArray(waits) ? waits : []) {
    if (!isObject(w) || w.own !== false || w.answer?.state === 'sent' || !Number.isFinite(w.cardSince) || !(now - w.cardSince >= STUCK_AFTER_MS)) continue;
    const card = idsOf(w).find(i => i.startsWith(CARD_KEY));
    if (card === undefined) continue;
    const id = card.slice(CARD_KEY.length, card.lastIndexOf(':'));
    let refs = null, row = null;
    try { refs = refsOf(id); } catch { refs = null; }
    const left = threadsLeft(refs, pastOf);
    if (left.length === 0 && Array.isArray(refs) && refs.length > 0) continue;
    const runs = left.length > 0 && left.every(t => t.agent !== null) ? left.length : null;
    if (runs === 1) try { row = rowOf(left[0]); } catch { row = null; }
    let mark = null;
    try { mark = kindOf(id); } catch { mark = null; }
    out.push({ card, id, run: w.run, tool: w.tool, since: w.cardSince, runs, row: typeof row === 'string' && ROW_ID.test(row) ? row : null, ...(isObject(mark) && typeof mark.kind === 'string' ? { kind: mark.kind, what: Array.isArray(mark.what) ? mark.what : [], ...(mark.more === true ? { more: true } : {}) } : {}) });
  }
  return out;
}

// ---- the answer watch's file ----

// data/approval-waits.json (0600, written each minute): what the jarvis repo's answer
// watch reads to name a card in its alert. Labels, roster names and times only.
// `card` (board e4ff133c): whether the Chat tab can take the answer for that wait now
// (`hasCard(w)`, the reminders' own test: an open card there that offers Allow), so the
// answer watch can name the chat only while that is true, as the reminder push does; its
// words always named it. True or false, never left out; a test that throws, or none
// given, is false: the words then send nobody to a card that isn't there. The version
// stays 1: the reader takes the fields it knows, and one from before this reads the file
// as it did. A wait just answered in JarvisOS, the answer on its way, is left out (board
// 383b8656).
// `pushed` (board d7138927): whether a counted device was told of that very wait's
// card, by an approval push or a reminder (`pushed(w)`, pushedFor above). The jarvis
// repo's prompt-wait leaves its own ping out only for a wait with `card` and `pushed` both
// true. `card` alone can't say it: a card is open whether or not its push landed. The same
// rule: never left out, and false for anything not known, so a doubt sends the ping.
export function fileView(waits, now, { hasCard = null, pushed = null } = {}) {
  const yes = (test, w) => {
    if (typeof test !== 'function') return false;
    try { return test(w) === true; } catch { return false; }
  };
  return {
    version: FILE_VERSION,
    at: now,
    waits: (Array.isArray(waits) ? waits : []).filter(w => w?.answer?.state !== 'sent').map(w => ({ who: w.who, run: w.run, tool: w.tool, since: w.since, own: w.own, card: yes(hasCard, w), pushed: yes(pushed, w) }))
  };
}
