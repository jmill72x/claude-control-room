// The live agents panel on the Overview (war room slice 1): plain functions over
// the `liveAgents` block the server builds from the transcripts
// (server/lib/live-agents.mjs), checked by web/test/orbit-live.test.js.
import { compactTokens } from './page.js';
import { agentOf } from './board.js';
import { DIRECT_RUN, NO_BRIEF } from './agents.js';
import { approvalTitle } from './waiting.js';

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

export function liveRows({ live, roster, now }) {
  const runs = Array.isArray(live?.runs) ? live.runs.filter(r => Number.isFinite(r?.start)) : [];
  return runs.map((r, i) => {
    // A subagent of a type not on the roster goes by its type (general-purpose, Explore).
    const agent = r.agent ? agentOf(r.agent, roster) : { key: null, name: r.type ?? 'subagent', index: -1 };
    const last = Number.isFinite(r.last) ? r.last : r.start;
    const quietFor = now - last;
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
      quiet: quietWords(r.background, quietFor)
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

// The Now tab's line when no run is live but an approval card waits (board e7427be1):
// the oldest permission wait in the server's `needsYou`, named, with how long. Null
// when none waits, so the tab says "No agents running." as before.
export function approvalNote(needsYou, now) {
  const waits = (Array.isArray(needsYou) ? needsYou : []).filter(w => w?.kind === 'permission' && Number.isFinite(w.since)).sort((a, b) => a.since - b.since);
  if (waits.length === 0) return null;
  const more = waits.length - 1;
  return `No agent is working: ${approvalTitle(waits[0])}, for ${duration(now - waits[0].since)}.${more > 0 ? ` ${more} more card${more === 1 ? ' waits' : 's wait'} too.` : ''} Needs you has it.`;
}
