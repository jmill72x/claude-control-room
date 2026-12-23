// What happened since the owner was last here (GET /api/since; board f2de89a1): builds and
// reviews finished, JarvisOS updates gone live, jobs that failed, new alerts, new questions,
// and the session limit's peak. Counts and roster keys only: no title, task, path, commit,
// job name or alert text.
//
// It is made when a page asks, from what this server already holds. When he was last here is
// the page's to know (web/src/lib/orbit/since.js): it sends the one time to count from, and
// nothing of it is kept.
//
// Each part is one of
//   { state: 'ok', n, part }   counted; `part` when some of it could not be seen ("at least n")
//   { state: 'unread' }        could not be checked: the page says so, and never shows a zero
//   { state: 'off' }           not set up on this server: the page leaves it out
import { ruleFor } from './limit-warnings.mjs';

export const SINCE_MAX_MS = 7 * 24 * 3600e3; // the sessions pass reads the last 7 days
// The usage readings come every five minutes. A longer hole than this can hide the peak.
export const READING_GAP_MS = 30 * 60e3;
// An alert's kinds that have a part of their own here, or that stand only while true now: the
// jobs, the limits (the peak) and a session waiting on an approval (Needs you's own card).
const OWN_PART = new Set(['cron', 'limit', 'projection', 'needs-you']);

const UNREAD = Object.freeze({ state: 'unread' });
const counted = (n, unsure) => (n === 0 && unsure ? UNREAD : { state: 'ok', n, part: unsure });
const okPanel = p => p?.status === 'ok';

// `reads`: `runs()` the last sessions pass's { list (finishedRuns), whole }, or null; `sessions`
// is taken from `panels()`, the cache's snapshot; `live(from)` lib/starts.mjs; `asks(from)`
// lib/ask-log.mjs; `alerts(at)` { alerts } after acks, thrown when either can't be read;
// `told()` the notifier's file (a key's time first told); `history(from)` { ok, readings }.
// `startedAt` is this server's start: an alert posted by hand to the one before it is lost.
export function createSince({ reads, startedAt = 0, now = Date.now, log = console.error }) {
  let failSaid = '';

  function runs(from, to, panels) {
    const last = okPanel(panels.sessions) ? reads.runs() : null;
    if (last === null) return { builds: UNREAD, reviews: UNREAD };
    const mine = last.list.filter(r => r.at > from && r.at <= to);
    const part = kind => {
      const some = mine.filter(r => r.kind === kind);
      const by = new Map();
      for (const r of some) by.set(r.agent, (by.get(r.agent) ?? 0) + 1);
      return { ...counted(some.length, !last.whole || mine.some(r => r.kind === null)), by: [...by].map(([agent, n]) => ({ agent, n })).sort((a, b) => b.n - a.n) };
    };
    return { builds: part('build'), reviews: part('review') };
  }

  // The jobs failing now whose last run was after `from`, and the other alerts raised after it
  // that still stand. One with no time of its own (a credit's end, the board's size) has the
  // time it was first told; one not told yet came in the last few minutes. A service is seen
  // down from this server's start at the earliest (health.mjs, stampDown), so the time it was
  // told counts when that is before.
  async function broken(from, to, panels) {
    const { alerts } = await reads.alerts(to);
    const told = await reads.told();
    const at = a => {
      const first = Number.isFinite(told[a.key]) ? told[a.key] : to;
      return a.kind === 'service' ? Math.min(a.since ?? to, first) : a.since ?? first;
    };
    const fresh = alerts.filter(a => at(a) > from);
    // Credit warnings need their own panel, where there is one.
    const seen = counted(fresh.filter(a => !OWN_PART.has(a.kind)).length, !okPanel(panels.health) || !okPanel(panels.board) || (panels.accountCredits !== undefined && !okPanel(panels.accountCredits)));
    return {
      // The posted jobs (ingestCrons) are read when there are any; their feed may be old.
      jobs: counted(fresh.filter(a => a.kind === 'cron').length, !okPanel(panels.crons) || panels.ingestCrons?.status === 'stale'),
      // After a restart it is "at least", and none found is still none: a restart is no failed read.
      alerts: startedAt > from ? { ...seen, part: true } : seen
    };
  }

  async function session(from, to) {
    const { ok, readings } = await reads.history(from);
    const seen = readings.filter(r => r.t > from && r.t <= to)
      .map(r => ({ t: r.t, pct: (Array.isArray(r.limits) ? r.limits : []).find(l => ruleFor(l?.label)?.full === 'session')?.pct }))
      .filter(r => Number.isFinite(r.pct)).sort((a, b) => a.t - b.t);
    if (seen.length === 0) return UNREAD;
    const times = [from, ...seen.map(r => r.t), to];
    return { state: 'ok', pct: Math.round(Math.max(...seen.map(r => r.pct))), part: !ok || times.some((t, i) => i > 0 && t - times[i - 1] > READING_GAP_MS) };
  }

  // The counts from `since` (ms) to now. More than SINCE_MAX_MS back is counted from there, and
  // `from` says so. One source failing costs its own parts alone.
  async function make(since) {
    const to = now();
    const from = Math.max(since, to - SINCE_MAX_MS);
    const failed = [];
    const guard = async (name, fn, instead) => {
      try { return await fn(); } catch (err) { failed.push(`${name} (${err?.code ?? err?.name ?? 'error'})`); return instead; }
    };
    const panels = await guard('panels', () => reads.panels(to), {});
    const parts = {
      ...await guard('runs', () => runs(from, to, panels), { builds: UNREAD, reviews: UNREAD }),
      live: await guard('starts', () => reads.live(from), UNREAD),
      ...await guard('alerts', () => broken(from, to, panels), { jobs: UNREAD, alerts: UNREAD }),
      asks: await guard('asks', () => reads.asks(from), UNREAD),
      session: await guard('usage', () => session(from, to), UNREAD)
    };
    const said = failed.join(', ');
    if (said !== failSaid && said !== '') log(`since: could not read ${said}`);
    failSaid = said;
    return { from, to, ...parts };
  }
  return { make };
}
