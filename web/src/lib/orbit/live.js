// The live agents panel on the Overview (war room slice 1): plain functions over
// the `liveAgents` block the server builds from the transcripts
// (server/lib/live-agents.mjs), checked by web/test/orbit-live.test.js.
import { compactTokens } from './page.js';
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

// The approval waits the Now tab reads (board c096fc21): the server's `approvalWaits`
// (server lib/approval-wait.mjs, pageWaits), the hooks' waits and the chat's open cards as
// one list, each prompt once, with the live row it is (`row`, a row's `id`, or null) and
// whether the Chat tab can take the answer (`chat`). A server from before it sends none:
// then the permission waits in `needsYou`, as the tab read them before, with no row and
// `chat` not known (null). Oldest first; names and tools only when plain words.
export function okWaits(payload) {
  const fresh = Array.isArray(payload?.approvalWaits);
  const list = fresh ? payload.approvalWaits : (Array.isArray(payload?.needsYou) ? payload.needsYou : []).filter(w => w?.kind === 'permission');
  return list.filter(w => w && Number.isFinite(w.since)).map(w => ({
    who: plain(w.who),
    run: plain(w.run),
    tool: plain(w.tool),
    since: w.since,
    row: fresh && typeof w.row === 'string' && w.row !== '' ? w.row : null,
    chat: fresh ? w.chat === true : null
  })).sort((a, b) => a.since - b.since);
}

// "Ultron is waiting on your OK (Bash) 2 h 05 min": whose prompt (the subagent's, else the
// session's), its tool's label, and how long since its card.
export function okWords(w, now) {
  return `${w.run ?? w.who ?? 'A session'} is waiting on your OK${w.tool ? ` (${w.tool})` : ''} ${duration(now - w.since)}`;
}

// The live rows. With `waits` (okWaits), a row a wait names (`row` is its `id`) is marked
// "waiting on your OK 12 min", counted from the card, in place of "quiet" or "waiting on a
// command", and at once: the run is stopped on a prompt, not silent for a while.
export function liveRows({ live, roster, now, waits = [] }) {
  const runs = Array.isArray(live?.runs) ? live.runs.filter(r => Number.isFinite(r?.start)) : [];
  const okFor = id => (typeof id === 'string' && Array.isArray(waits) ? waits.find(w => w?.row === id && Number.isFinite(w.since)) ?? null : null);
  return runs.map((r, i) => {
    // A subagent of a type not on the roster goes by its type (general-purpose, Explore).
    const agent = r.agent ? agentOf(r.agent, roster) : { key: null, name: r.type ?? 'subagent', index: -1 };
    const last = Number.isFinite(r.last) ? r.last : r.start;
    const quietFor = now - last;
    const ok = okFor(r.id);
    return {
      key: r.id ?? `${r.type}-${r.start}-${i}`,
      // A Stop button may show (war room slice 2): the lead's background agent, by the server's mark.
      id: typeof r.id === 'string' ? r.id : null,
      stoppable: r.stoppable === true && typeof r.id === 'string',
      agent,
      name: agent.name,
      task: r.task ?? (r.direct ? DIRECT_RUN : NO_BRIEF),
      running: duration(now - r.start),
      model: MODELS[r.model] ?? null,
      tokens: Number.isFinite(r.tokens) ? `${compactTokens(r.tokens)} tokens` : null,
      session: r.direct ? DIRECT_RUN.toLowerCase() : `in ${r.session ?? UNNAMED_SESSION}`,
      quiet: ok ? `waiting on your OK ${duration(now - ok.since)}` : quietWords(r.background, quietFor),
      ok: ok !== null
    };
  });
}

// The panel's subtitle: how many are running, and how many the list leaves out.
export function liveSummary(live) {
  const shown = Array.isArray(live?.runs) ? live.runs.length : 0;
  const total = shown + (Number.isFinite(live?.more) ? live.more : 0);
  if (total === 0) return 'none running';
  return `${total} running${total > shown ? `, ${shown} shown` : ''}`;
}

// The Now tab's line for the approval cards no row shows (board e7427be1; board c096fc21):
// the oldest of the waits (okWaits) whose run is not a marked row in `rows` (liveRows), named,
// with how long and where to answer. It stands in for "No agents running." when no run is
// live (on 11-30 a run stuck on a card for nine hours left the list after 15 minutes, and
// the tab said nothing of it), and sits under the list when some are: the lead's own card,
// or a run that left. Null when none is left over.
export function approvalNote(waits, now, rows = []) {
  const marked = new Set((Array.isArray(rows) ? rows : []).filter(r => r?.ok === true && typeof r.id === 'string').map(r => r.id));
  const left = (Array.isArray(waits) ? waits : []).filter(w => w && Number.isFinite(w.since) && !(typeof w.row === 'string' && marked.has(w.row))).sort((a, b) => a.since - b.since);
  if (left.length === 0) return null;
  const first = left[0];
  const more = left.length - 1;
  const where = first.chat === true ? 'Answer it on the Chat tab.' : first.chat === false ? 'Answer it in Discord or the terminal.' : 'Needs you has it.';
  return `${okWords(first, now)}. ${where}${more > 0 ? ` ${more} more card${more === 1 ? ' waits' : 's wait'} too.` : ''}`;
}
