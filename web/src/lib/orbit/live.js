// The live agents panel on the Overview (war room slice 1): plain functions over
// the `liveAgents` block the server builds from the transcripts
// (server/lib/live-agents.mjs), checked by web/test/orbit-live.test.js.
import { compactTokens, clock } from './page.js';
import { agentOf } from './board.js';
import { DIRECT_RUN, NO_BRIEF } from './agents.js';
import { plain } from './waiting.js';

// A run that has written nothing for this long is marked quiet: a long tool call, a
// prompt waiting on Jeff, or a run stopped from outside that the server drops when its
// window passes.
export const QUIET_MS = 2 * 60 * 1000;
export const UNNAMED_SESSION = 'unnamed session';

// How long, as the panel says it: 40 s, 12 min, 1 h 05 min.
export function duration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

// The mark on a run silent for QUIET_MS or more, counted from its last line: "quiet 6 min",
// or "waiting on a command 6 min" ("waiting on 2 commands") when the server's `background`
// says it ended its turn to wait on background commands of its own (board 0929e4a8;
// server lib/live-agents.mjs). Null while it is writing. The Now tab and the Restart
// Jarvis sheet (recover.js) both say it this way.
export function quietWords(background, quietFor) {
  if (!(quietFor >= QUIET_MS)) return null;
  const n = Number.isInteger(background) && background > 0 ? background : 0;
  const what = n === 0 ? 'quiet' : n === 1 ? 'waiting on a command' : `waiting on ${n} commands`;
  return `${what} ${duration(quietFor)}`;
}

const MODELS = { opus: 'Opus', fable: 'Fable', sonnet: 'Sonnet', haiku: 'Haiku' };

const HOWS = { allow: 'allowed', deny: 'denied' };
// `refused` is no answer of his: the channel refused the card because nobody answered (NEXT §180).
const isHow = how => how === 'refused' || Object.hasOwn(HOWS, how);
const answerOf = a => (Number.isFinite(a?.at) && isHow(a.how) && (a.state === 'sent' || a.state === 'unsure') ? { at: a.at, how: a.how, state: a.state } : null);
export const isSent = w => w?.answer?.state === 'sent';
// How soon the page reads the dashboard again while an answer is on its way (two minutes at most).
export const SENT_POLL_MS = 3000;

// The approval waits the Now tab reads (board c096fc21): the server's `approvalWaits`
// (server lib/approval-wait.mjs, pageWaits), the hooks' waits and the chat's open cards as
// one list, each prompt once, with the live row it is (`row`, a row's `id`, or null) and
// whether the Chat tab can take the answer (`chat`). A server from before it sends none:
// then the permission waits in `needsYou`, as the tab read them before, with no row and
// `chat` not known (null). Oldest first; names and tools only when plain words.
// `answer` { at, how, state } is on a wait answered in JarvisOS whose answer is on its way
// ('sent') or did not arrive as far as is known ('unsure'), and on no other (board
// 383b8656). One whose answer arrived is no wait: okAnswers has it while its call goes on.
export function okWaits(payload) {
  const fresh = Array.isArray(payload?.approvalWaits);
  const list = fresh ? payload.approvalWaits : (Array.isArray(payload?.needsYou) ? payload.needsYou : []).filter(w => w?.kind === 'permission');
  return list.filter(w => w && Number.isFinite(w.since)).map(w => ({
    who: plain(w.who),
    run: plain(w.run),
    tool: plain(w.tool),
    since: w.since,
    row: fresh && typeof w.row === 'string' && w.row !== '' ? w.row : null,
    chat: fresh ? w.chat === true : null,
    ...(fresh && answerOf(w.answer) ? { answer: answerOf(w.answer) } : {}),
    ...(fresh && noCardWords(w.noCard) ? { noCard: w.noCard } : {}),
    ...(fresh && Number.isFinite(w.refusesAt) ? { refusesAt: w.refusesAt } : {})
  })).sort((a, b) => a.since - b.since);
}

// The prompts answered in JarvisOS whose call has not ended (the server's `approvalsAnswered`,
// pageAnswered), the last answer first: { who, run, tool, since, at, how, row }. [] from a
// server that sends none.
export function okAnswers(payload) {
  return (Array.isArray(payload?.approvalsAnswered) ? payload.approvalsAnswered : []).filter(a => a && Number.isFinite(a.at) && Object.hasOwn(HOWS, a.how)).map(a => ({
    who: plain(a.who), run: plain(a.run), tool: plain(a.tool), since: Number.isFinite(a.since) ? a.since : null, at: a.at, how: a.how,
    row: typeof a.row === 'string' && a.row !== '' ? a.row : null
  })).sort((a, b) => b.at - a.at);
}

// "You allowed Jarvis's call (Bash) at 11:42 AM.": `w` names whose, `a` is the answer.
const answeredWords = (w, a) => `You ${HOWS[a.how]} ${w.run ?? w.who ?? 'a session'}'s call${w.tool ? ` (${w.tool})` : ''} at ${clock(a.at)}.`;
export const AT_THE_MINI = 'the terminal at the Mac mini';
// Where an approval card is answered that the page can't take. The Claude app shows the prompts of a session with
// Remote Control: the lead's is started with it, unless it was turned off by hand, and another session may
// have it or not. Nothing tells the server which, so both places are named, and never the app alone.
export const APP_OR_MINI = 'the Claude app or at the Mac mini';
// A prompt that has no card in JarvisOS, by the server's `noCard`: 'discord' while Discord still
// takes an answer, 'terminal' once it is switched off; null for a wait without the field.
export const noCardWords = at => (at === 'discord' ? `It has no card here. Answer it in Discord, in ${APP_OR_MINI}.` : at === 'terminal' ? `It has no card here. Answer it in ${APP_OR_MINI}.` : null);
// What is known of an answer that has not been seen to arrive. A card that refused itself whose call
// did not end with it was allowed at the terminal and runs, or the refusal never reached the prompt.
export const unsureWords = (name, a) => a.how === 'refused' ? `Its card refused itself at ${clock(a.at)}, but the call still looks open: it is running, or still waiting for your answer in ${APP_OR_MINI}.` : `You ${HOWS[a.how]} it at ${clock(a.at)}, but it is not known that the answer reached ${name}. If the prompt is still there, answer it in ${APP_OR_MINI}.`;

// What a card costs that nobody answers, where the channel refuses it by itself (`refusesAt`; NEXT
// §180). Null for a card that waits until it is answered, and once the time is past.
export const refusesWords = (w, now) => (Number.isFinite(w?.refusesAt) && w.refusesAt > now ? `It refuses itself at ${clock(w.refusesAt)}` : null);

// "Ultron is waiting on your OK (Bash) 2 h 05 min": whose prompt (the subagent's, else the
// session's), its tool's label, and how long since its card.
export function okWords(w, now) {
  return `${w.run ?? w.who ?? 'A session'} is waiting on your OK${w.tool ? ` (${w.tool})` : ''} ${duration(now - w.since)}`;
}

// ---- builds and reviews (the home screen's "what is running", board 4a8037e0) ----

// What a live run is, as the server's `kind` says it (board 1defcada: server
// lib/live-agents.mjs, kindOf): a build (a roster agent's subagent run, the lead's and the
// reviewers' excepted), a review (a run of one of config's `roster.reviewers`), or other (a
// helper, a routine's run, the lead's own type). The page never works a kind out for
// itself: which agents review is in config only, so a server from before it, which sends
// no `kind`, gets null and no mark.
export const RUN_KINDS = Object.freeze(['build', 'review', 'other']);
export const runKind = r => (typeof r?.kind === 'string' && RUN_KINDS.includes(r.kind) ? r.kind : null);
// The row's mark; an `other` run has none (a helper or a routine's run is neither).
export const KIND_MARKS = Object.freeze({ build: 'Build', review: 'Review' });

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const noHeld = () => ({ build: 0, review: 0, since: null, names: { build: [], review: [] } });
const unknownKinds = () => ({ known: false, build: 0, review: 0, other: 0, names: { build: [], review: [] }, held: noHeld() });

// When the oldest approval card (okWaits) that names this run (`row` is its `id`) opened;
// null when none does. The Now tab's rows match a wait to a run the same way (liveRows).
const heldSince = (id, waits) => {
  if (typeof id !== 'string' || !Array.isArray(waits)) return null;
  let since = null;
  for (const w of waits) if (w?.row === id && Number.isFinite(w.since) && !isSent(w) && (since === null || w.since < since)) since = w.since;
  return since;
};

// The live runs counted by kind, with the names of the agents building and reviewing
// (each once, most recent start first). `known` is false when a row the list draws has no
// kind (a server from before board 1defcada) or the list is cut (`more`, past the
// server's 20): a count the page can't finish is never shown as a smaller one. No block
// at all is null. No run at all is known: nothing is building.
// With `waits` (okWaits), `held` counts the builds and reviews stopped on an approval card
// (board 4a8037e0, the 12-21 slice): how many of each, the oldest card's time (`since`),
// and per agent the oldest card of its runs ({ name, since }). A server that sends no
// `approvalWaits`, or none with a `row`, holds nothing: the band reads as before.
export function runKinds(live, roster, waits = []) {
  if (!live || !Array.isArray(live.runs)) return null;
  const runs = live.runs.filter(r => Number.isFinite(r?.start)).sort((a, b) => b.start - a.start);
  const counts = { build: 0, review: 0, other: 0 };
  const names = { build: [], review: [] };
  const held = noHeld();
  const cut = Number.isFinite(live.more) && live.more > 0;
  for (const r of runs) {
    const k = runKind(r);
    if (k === null) return unknownKinds();
    counts[k] += 1;
    if (k !== 'other') {
      const name = (r.agent ? agentOf(r.agent, roster)?.name : null) ?? r.type ?? 'subagent';
      if (!names[k].includes(name)) names[k].push(name);
      const since = heldSince(r.id, waits);
      if (since !== null) {
        held[k] += 1;
        if (held.since === null || since < held.since) held.since = since;
        const have = held.names[k].find(h => h.name === name);
        if (!have) held.names[k].push({ name, since });
        else if (since < have.since) have.since = since;
      }
    }
  }
  if (cut) return unknownKinds();
  return { known: true, ...counts, names, held };
}

// The band's words for the builds and reviews stopped on a card, oldest card first:
// "waiting on your OK 40 min" when the one run is, "both"/"all waiting on your OK 40 min"
// when every one is, else "1 waiting on your OK 40 min". Null when none is, the kinds are
// not known, or no clock is given.
export function heldWords(k, now) {
  const h = k?.known ? k.held : null;
  const n = h ? h.build + h.review : 0;
  if (!(n > 0) || !Number.isFinite(h.since) || !Number.isFinite(now)) return null;
  const total = k.build + k.review;
  const who = n < total ? `${n} ` : total === 1 ? '' : total === 2 ? 'both ' : 'all ';
  return `${who}waiting on your OK ${duration(now - h.since)}`;
}

// The band's words: "2 builds, 1 review", "1 build", "no builds, 1 review", "no builds".
// Builds always lead (they are what the lead keeps going); an `other` run is left out
// here, the Now tab counts it. With the clock, a build or review stopped on a card adds
// heldWords: "1 build, waiting on your OK 40 min". Null when the kinds are not known.
export function kindLine(k, now) {
  if (!k?.known) return null;
  const parts = [k.build === 0 ? 'no builds' : plural(k.build, 'build')];
  if (k.review > 0) parts.push(plural(k.review, 'review'));
  const held = heldWords(k, now);
  if (held) parts.push(held);
  return parts.join(', ');
}

// The live rows. With `waits` (okWaits), a row a wait names (`row` is its `id`) is marked
// "waiting on your OK 12 min", counted from the card, in place of "quiet" or "waiting on a
// command", and at once: the run is stopped on a prompt, not silent for a while. One whose
// prompt was answered in JarvisOS says that in its place, "you allowed it at 11:42 AM", while
// the call goes on (`answered`, okAnswers) or the answer is on its way.
export function liveRows({ live, roster, now, waits = [], answered = [] }) {
  const runs = Array.isArray(live?.runs) ? live.runs.filter(r => Number.isFinite(r?.start)) : [];
  const okFor = id => (typeof id === 'string' && Array.isArray(waits) ? waits.find(w => w?.row === id && Number.isFinite(w.since) && !isSent(w)) ?? null : null);
  const answerFor = id => (typeof id === 'string' ? (Array.isArray(answered) ? answered.find(a => a?.row === id) : null) ?? (Array.isArray(waits) ? waits.find(w => w?.row === id && isSent(w))?.answer : null) ?? null : null);
  return runs.map((r, i) => {
    // A subagent of a type not on the roster goes by its type (general-purpose, Explore).
    const agent = r.agent ? agentOf(r.agent, roster) : { key: null, name: r.type ?? 'subagent', index: -1 };
    const last = Number.isFinite(r.last) ? r.last : r.start;
    const quietFor = now - last;
    const ok = okFor(r.id);
    const ans = ok ? null : answerFor(r.id);
    return {
      key: r.id ?? `${r.type}-${r.start}-${i}`,
      // A Stop button may show (war room slice 2): the lead's background agent, by the server's mark.
      id: typeof r.id === 'string' ? r.id : null,
      stoppable: r.stoppable === true && typeof r.id === 'string',
      // "Tell me when it's done" (Bell.jsx): a roster agent's run, never the lead's, as the server takes it.
      bell: agent.index > 0 && typeof r.id === 'string',
      agent,
      name: agent.name,
      // "Build" or "Review" beside the name, from the server's kind; null for any other run
      // and from a server that sends no kind.
      kind: KIND_MARKS[runKind(r)] ?? null,
      task: r.task ?? (r.direct ? DIRECT_RUN : NO_BRIEF),
      running: duration(now - r.start),
      model: MODELS[r.model] ?? null,
      tokens: Number.isFinite(r.tokens) ? `${compactTokens(r.tokens)} tokens` : null,
      session: r.direct ? DIRECT_RUN.toLowerCase() : `in ${r.session ?? UNNAMED_SESSION}`,
      quiet: ok ? `waiting on your OK ${duration(now - ok.since)}` : ans ? ans.how === 'refused' ? `its card refused itself at ${clock(ans.at)}` : `you ${HOWS[ans.how]} it at ${clock(ans.at)}` : quietWords(r.background, quietFor),
      ok: ok !== null,
      answered: ans !== null
    };
  });
}

// The panel's subtitle: how many are running, and how many the list leaves out. With the
// kinds known (runKinds), what they are: "3 running: 2 builds, 1 review", every kind with
// a run, `other` last.
export function liveSummary(live, roster) {
  const shown = Array.isArray(live?.runs) ? live.runs.length : 0;
  const total = shown + (Number.isFinite(live?.more) ? live.more : 0);
  if (total === 0) return 'none running';
  const k = runKinds(live, roster);
  const what = k?.known
    ? [['build', 'build'], ['review', 'review'], ['other', 'other']].filter(([key]) => k[key] > 0).map(([key, word]) => plural(k[key], word)).join(', ')
    : '';
  return `${total} running${total > shown ? `, ${shown} shown` : ''}${what ? `: ${what}` : ''}`;
}

// The Now tab's line for the approval cards no row shows (board e7427be1; board c096fc21):
// the oldest of the waits (okWaits) whose run is not a marked row in `rows` (liveRows), named,
// with how long and where to answer. It stands in for "No agents running." when no run is
// live (on 11-30 a run stuck on a card for nine hours left the list after 15 minutes, and
// the tab said nothing of it), and sits under the list when some are: the lead's own card,
// or a run that left. Null when none is left over.
// An open card the page can answer is in Needs you; one it can't take is answered
// elsewhere (APP_OR_MINI). With none open, the last prompt answered in JarvisOS whose call goes on
// (`answered`, okAnswers) and is no row's: "You allowed Jarvis's call (Bash) at 11:42 AM. It is
// running." Only the session's own call is said to run: a subagent's wait can end before or
// after its call does.
export function approvalNote(waits, now, rows = [], answered = []) {
  const marked = new Set((Array.isArray(rows) ? rows : []).filter(r => r?.ok === true && typeof r.id === 'string').map(r => r.id));
  const said = new Set((Array.isArray(rows) ? rows : []).filter(r => (r?.ok === true || r?.answered === true) && typeof r.id === 'string').map(r => r.id));
  const left = (Array.isArray(waits) ? waits : []).filter(w => w && !isSent(w) && Number.isFinite(w.since) && !(typeof w.row === 'string' && marked.has(w.row))).sort((a, b) => a.since - b.since);
  if (left.length === 0) {
    const free = w => w && !(typeof w.row === 'string' && said.has(w.row));
    const sent = (Array.isArray(waits) ? waits : []).filter(w => isSent(w) && free(w)).sort((a, b) => b.answer.at - a.answer.at)[0];
    if (sent) return sent.answer.how === 'refused' ? `The card for ${sent.run ?? sent.who ?? 'a session'}'s call${sent.tool ? ` (${sent.tool})` : ''} refused itself at ${clock(sent.answer.at)}. The refusal is on its way.` : `${answeredWords(sent, sent.answer)} The answer is on its way.`;
    const a = (Array.isArray(answered) ? answered : []).find(free);
    return a ? `${answeredWords(a, a)}${a.how === 'allow' && a.run === null ? ' It is running.' : ''}` : null;
  }
  const first = left[0];
  const more = left.length - 1;
  const where = first.answer ? unsureWords(first.run ?? first.who ?? 'the session', first.answer) : first.chat === true ? 'Answer it in Needs you.' : first.noCard ? noCardWords(first.noCard) : first.chat === false ? `Answer it in ${APP_OR_MINI}.` : 'Needs you has it.';
  return `${okWords(first, now)}. ${where}${more > 0 ? ` ${more} more card${more === 1 ? ' waits' : 's wait'} too.` : ''}`;
}
