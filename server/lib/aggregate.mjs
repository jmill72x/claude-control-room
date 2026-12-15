import { basename } from 'node:path';
import { pathId } from './path-id.mjs';
import { FUTURE_MAX_MS } from './agent-work.mjs';

const WEEK = 7 * 24 * 3600 * 1000;

const MODEL_NAMES = [
  [/opus/i, 'Opus'], [/sonnet/i, 'Sonnet'], [/haiku/i, 'Haiku'], [/fable/i, 'Fable']
];

function prettyModel(id) {
  for (const [re, name] of MODEL_NAMES) if (re.test(id)) return name;
  return id;
}

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

// Day bucketing is by CALENDAR day, not elapsed milliseconds. An elapsed-hours
// floor mislabels Mon 23:00 as "Yest" when read on Wed 01:00 — only ~26h have
// passed, but it is two calendar days back.
function calendarDaysBetween(ts, now) {
  const a = new Date(ts), b = new Date(now);
  const dayA = new Date(a.getFullYear(), a.getMonth(), a.getDate());
  const dayB = new Date(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((dayB - dayA) / (24 * 3600 * 1000));
}

function whenLabel(ts, now) {
  const days = calendarDaysBetween(ts, now);
  const d = new Date(ts);
  if (days === 0) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  if (days === 1) return 'Yest';
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
}

export function aggregate(sessions, now = Date.now(), opts = {}) {
  const cutoff = now - (opts.windowMs ?? WEEK);
  // A request dated further ahead than FUTURE_MAX_MS is no request here, as on the agents'
  // panel (lib/agent-work.mjs) and the live list (Ultron's 12-06 low 5 on §79): one such
  // line counted its tokens, set a session's "when" and model, and put it first among the
  // recent sessions for as long as it stood ahead of the clock.
  const until = now + FUTURE_MAX_MS;

  const live = sessions.map(s => ({
    ...s,
    records: s.records.filter(r => r.ts >= cutoff && r.ts <= until)
  })).filter(s => s.records.length > 0);

  const grandTotal = live.reduce((sum, s) => sum + s.records.reduce((a, r) => a + r.tokens, 0), 0);

  const modelTotals = new Map();
  const modelCacheReadTotals = new Map();
  const surfaceTotals = new Map();
  const projectTotals = new Map();
  const projectCacheReadTotals = new Map();

  for (const s of live) {
    const sessionTokens = s.records.reduce((a, r) => a + r.tokens, 0);
    const sessionCacheRead = s.records.reduce((a, r) => a + (r.cacheReadTokens ?? 0), 0);
    for (const r of s.records) {
      const m = prettyModel(r.model);
      modelTotals.set(m, (modelTotals.get(m) ?? 0) + r.tokens);
      modelCacheReadTotals.set(m, (modelCacheReadTotals.get(m) ?? 0) + (r.cacheReadTokens ?? 0));
    }
    surfaceTotals.set(s.surface, (surfaceTotals.get(s.surface) ?? 0) + sessionTokens);
    const project = s.cwd ? basename(s.cwd) : 'unknown';
    projectTotals.set(project, (projectTotals.get(project) ?? 0) + sessionTokens);
    projectCacheReadTotals.set(project, (projectCacheReadTotals.get(project) ?? 0) + sessionCacheRead);
  }

  // cacheReadTokens rides alongside `tokens` here (not rendered in the UI yet,
  // see parse-transcript.mjs) so the figure is preserved for later use instead
  // of being discarded during aggregation.
  const byModel = [...modelTotals.entries()]
    .map(([name, tokens]) => ({ name, tokens, pct: pct(tokens, grandTotal), cacheReadTokens: modelCacheReadTotals.get(name) ?? 0 }))
    .sort((a, b) => b.tokens - a.tokens);

  const measurableTotal = (surfaceTotals.get('Cowork') ?? 0) + (surfaceTotals.get('Code') ?? 0);
  const bySurface = [
    { name: 'Cowork', tokens: surfaceTotals.get('Cowork') ?? 0, measurable: true },
    { name: 'Code', tokens: surfaceTotals.get('Code') ?? 0, measurable: true },
    { name: 'Chat', tokens: null, measurable: false }
  ].map(s => ({ ...s, pct: s.measurable ? pct(s.tokens, measurableTotal) : null }));

  const ranked = [...projectTotals.entries()].sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, 3);
  const rest = ranked.slice(3);
  const byProject = top.map(([name, tokens]) => ({ name, tokens, pct: pct(tokens, grandTotal), cacheReadTokens: projectCacheReadTotals.get(name) ?? 0 }));
  if (rest.length > 0) {
    const tokens = rest.reduce((a, [, t]) => a + t, 0);
    const cacheReadTokens = rest.reduce((a, [name]) => a + (projectCacheReadTotals.get(name) ?? 0), 0);
    byProject.push({ name: 'Other', tokens, pct: pct(tokens, grandTotal), cacheReadTokens });
  }

  const recentSessions = live
    .map(s => {
      const tokens = s.records.reduce((a, r) => a + r.tokens, 0);
      // `when` and `model` must describe the SAME record. Picking the model by
      // array index while picking the time by max ts lets them disagree whenever
      // records are not in ascending order — which nothing guarantees.
      const newest = s.records.reduce((a, r) => (r.ts > a.ts ? r : a), s.records[0]);
      return {
        // A parent transcript and each of its sub-agent transcripts all
        // share one sessionId — Claude Code writes them as separate FILES —
        // so sessionId alone is not unique per row here, one row per file.
        // filePath (attached by collectSessions, one walk entry per file) is
        // unique by construction and stable across polls, so prefer it; fall
        // back to sessionId, and only to null, for callers (tests, or any
        // future producer) that do not supply a filePath.
        // Sent as its hash (lib/path-id.mjs; board 5057beb8, Ultron's L5): a row
        // key needs to be stable and unique, never readable, and the path names
        // the owner's home, project and session to every device on the tailnet.
        id: pathId(s.filePath ?? s.sessionId ?? null),
        when: whenLabel(newest.ts, now),
        title: s.title ?? (s.cwd ? basename(s.cwd) : 'Untitled'),
        surface: s.surface,
        model: prettyModel(newest.model),
        tokens,
        pct: pct(tokens, grandTotal),
        ts: newest.ts
      };
    })
    .sort((a, b) => b.ts - a.ts)
    // `ts` is a sort key, not part of the contract — strip it before returning.
    .map(({ ts, ...rest }) => rest)
    .slice(0, 5);

  return { byModel, bySurface, byProject, recentSessions };
}
