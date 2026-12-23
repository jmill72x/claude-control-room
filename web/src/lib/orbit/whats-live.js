// "What is live", the one line under the Now chip (board c151649b): the lead's model and
// Claude Code version and how long the session has been up, whether the server runs what
// main holds, and whether the page waits for a build. Plain functions over the payload, checked
// by web/test/orbit-whats-live.test.js. View only: words, no button.
//
// A wrong "live" is worse than none, so "up to date" is said only from a good look not older
// than LOOK_OLD_MS, by the server's own clock; anything else is "not known". The model counts
// only when its answer came after the session started.
import { clock } from './page.js';
import { modelWords, upFor } from './now.js';
import { envelopeOf } from '../format.js';

const HOUR = 60 * 60e3;
// The server looks once a minute (server/lib/whats-live.mjs, LOOK_EVERY_MS).
export const LOOK_OLD_MS = 5 * 60e3;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const finite = Number.isFinite;
const UNKNOWN = 'not known';

// "4:12 PM" today, else "Dec 21, 4:12 PM".
const when = (t, now) => (new Date(t).toDateString() === new Date(now).toDateString() ? clock(t) : `${MONTHS[new Date(t).getMonth()]} ${new Date(t).getDate()}, ${clock(t)}`);

// A build's id opens with when it was made (web/vite.config.js, buildId), or null.
export function builtAt(id) {
  const m = /^([0-9a-z]{8})-[0-9a-f]{8}$/.exec(typeof id === 'string' ? id : '');
  return m ? parseInt(m[1], 36) : null;
}

// The lead: { text, times }, `times` when each reading it rests on was made.
function leadPart({ payload, now }) {
  const health = envelopeOf(payload?.health), sessions = envelopeOf(payload?.sessions);
  const session = health.status === 'ok' ? (Array.isArray(health.data?.services) ? health.data.services : []).find(s => s?.kind === 'session') ?? null : null;
  const on = sessions.status === 'ok' && finite(sessions.data?.agentWork?.leadOn?.at) ? sessions.data.agentWork.leadOn : null;
  const times = [on && sessions.fetchedAt, session && health.fetchedAt].filter(finite);
  if (session?.state === 'down') return { text: 'offline', times };
  const up = session?.state === 'up' ? upFor(session.startedAt, now) : null;
  const names = on === null ? null : `${modelWords(on.model) ?? 'model not known'}, Claude Code ${on.version ?? UNKNOWN}`;
  // Without a start there is no telling whether that answer was this session's.
  if (up === null) return { text: names === null ? UNKNOWN : `last answered ${when(on.at, now)} on ${names}; up time not known`, times };
  if (names === null) return { text: `model not known, ${up}`, times };
  if (on.at < session.startedAt) return { text: `model not known before the first answer, ${up}`, times };
  // A model can be switched with no answer yet to show it, so an older one says when it was.
  return { text: `${names}${now - on.at > HOUR ? ` (last answer ${when(on.at, now)})` : ''}, ${up}`, times };
}

const changes = n => `${n} change${n === 1 ? '' : 's'}`;

// When the last tapped restart was checked and done, today's or yesterday's only, or null.
function updatedAt(loops, now) {
  const last = (Array.isArray(loops?.recent) ? loops.recent : []).find(r => r?.class === 'restart-due' && (r.outcome === 'healed' || r.outcome === 'escalated'));
  return last?.outcome === 'healed' && finite(last.at) && now - last.at < 24 * HOUR ? last.at : null;
}

function serverPart(s, card, updated, now) {
  if (s?.state === 'current') return { text: updated === null ? 'up to date' : `up to date (updated at ${when(updated, now)})`, waits: false };
  if (s?.state === 'behind' && finite(s.behind)) return { text: `${changes(s.behind)} behind, restart due${card ? ' (its card is in Needs you)' : ''}`, waits: true };
  if (s?.state === 'elsewhere') return { text: "runs code that isn't on main", waits: true };
  return { text: UNKNOWN, waits: false };
}

// `mine` is the id of the build this page is from; the look judged the one the server hands
// out. When they differ, this page is an older one, or the look is from before the last build.
function pagePart(p, mine) {
  if (p && mine && typeof p.build === 'string' && p.build !== mine) {
    const [here, there] = [builtAt(mine), builtAt(p.build)];
    if (here !== null && there !== null && here < there) return { text: 'a newer build is out, reload this page', waits: true };
    return { text: UNKNOWN, waits: false };
  }
  if (p?.state === 'current') return { text: 'up to date', waits: false };
  if (p?.state === 'behind' && finite(p.behind)) return { text: `${changes(p.behind)} waiting for a build`, waits: true };
  if (p?.state === 'elsewhere') return { text: "built from files that aren't on main", waits: true };
  return { text: UNKNOWN, waits: false };
}

// { parts: [{ key, label, text, waits }], asOf }, or null before the first payload. `waits` is
// amber. `fresh` is the page's own freshness (page.js): with the server out of reach, or an
// answer gone old, nothing here is known any more.
export function whatsLiveView({ payload, roster, fresh, mine = null, now }) {
  if (!payload) return null;
  const name = roster?.agents?.[0]?.name ?? 'The lead';
  const label = { lead: name, server: 'Server', page: 'Page' };
  if (fresh?.tone !== 'ok') return { parts: Object.keys(label).map(key => ({ key, label: label[key], text: UNKNOWN, waits: false })), asOf: null };
  const lead = leadPart({ payload, now });
  const live = payload.whatsLive;
  const age = finite(live?.at) && finite(payload.serverTime) ? payload.serverTime - live.at : Infinity;
  const seen = Math.abs(age) <= LOOK_OLD_MS ? live : null;
  const card = (Array.isArray(payload.loops?.proposals) ? payload.loops.proposals : []).some(p => p?.class === 'restart-due');
  const server = serverPart(seen?.server, card, updatedAt(payload.loops, now), now), page = pagePart(seen?.page, mine);
  const times = [...lead.times, ...(server.text === UNKNOWN && page.text === UNKNOWN ? [] : [seen.at])];
  return {
    parts: [{ key: 'lead', label: label.lead, text: lead.text, waits: false }, { key: 'server', label: label.server, ...server }, { key: 'page', label: label.page, ...page }],
    asOf: times.length > 0 ? `As of ${when(Math.min(...times), now)}.` : null
  };
}
