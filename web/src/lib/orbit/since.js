// Since you were last here (board f2de89a1): after two hours or more away, one line at the top
// of the Overview says what finished, went live, failed or was asked meanwhile. The counts are
// the server's (server/lib/since.mjs); when he was last here is this device's to know.
// Checked by web/test/orbit-since.test.js.
//
// The mark: { at, from }, one per browser, in its storage. `at` is when he was last here (a
// load, coming back to the page, or a touch, key or wheel on it, so a page left open all night
// is still away). `from` is the start of a stretch away that he hasn't closed yet, or null.
// Both are times by the server's clock, so a device whose own clock is wrong counts right.
import { clock } from './page.js';
import { agentOf } from './board.js';

export const HERE_KEY = 'jos.since.here';
export const AWAY_MS = 2 * 3600e3;
// The server's time as the page works it out wobbles by a poll or so. Further back than this,
// the clock was set back.
export const BACK_MS = 5 * 60e3;
// Between two notes of him being here, so a finger on the glass isn't a write a frame.
export const NOTE_EVERY_MS = 60e3;
// How soon the counts are asked for again when some could not be checked.
export const AGAIN_MS = 60e3;

export function parseHere(text) {
  let v;
  try { v = JSON.parse(text); } catch { return null; }
  if (!Number.isFinite(v?.at)) return null;
  return { at: v.at, from: Number.isFinite(v.from) && v.from < v.at ? v.from : null };
}

// He is here at `now`: the mark after that. No mark yet, or one ahead of the clock (it was set
// back), starts over and shows nothing. A stretch he hasn't closed stays until another replaces it.
export function hereAt(mark, now) {
  if (mark === null || mark.at - now > BACK_MS) return { at: now, from: null };
  if (now - mark.at >= AWAY_MS) return { at: now, from: mark.at };
  return now - mark.at < NOTE_EVERY_MS ? mark : { ...mark, at: now };
}
export const closed = mark => ({ ...mark, from: null });

// The server's time now, from the last payload and how long this page has had it. Null before
// the first one.
export const serverNow = ({ serverTime, receivedAt, now }) => (Number.isFinite(serverTime) && Number.isFinite(receivedAt) ? serverTime + Math.max(0, now - receivedAt) : null);

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// "Since 11:40 PM", with the day once the time alone could be today's; "In the last 7 days"
// when the server counts no further back than that.
export function sinceWords(from, now, capped = false) {
  if (capped) return 'In the last 7 days';
  return `Since ${now - from < 20 * 3600e3 ? '' : `${WEEKDAYS[new Date(from).getDay()]} `}${clock(from)}`;
}

const list = words => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const some = (part, one, many) => `${part.part ? 'at least ' : ''}${part.n} ${part.n === 1 ? one : many}`;
const found = part => part?.state === 'ok' && part.n > 0;
const unread = part => part === undefined || part?.state === 'unread';

// The strip: null for nothing to show, else { line, rows, unchecked, at }. `answer` is the
// server's, null when the whole read failed (`failed`) or hasn't come yet.
//   rows       [{ key, text, sub, to }], each opening the place that shows it
//   unchecked  whether something could not be checked, to be asked for again
// Nothing found and all of it checked is no strip: it never says all was quiet. The session's
// peak alone is no news either.
export function sinceView({ answer, failed = false, from, now, roster }) {
  if (!answer) return failed ? { line: `${sinceWords(from, now)}: couldn't check what happened.`, rows: [], unchecked: true, at: null } : null;
  const { builds, reviews, live, jobs, alerts, asks, session } = answer;
  const rows = [];
  const add = (key, text, to, sub = null) => rows.push({ key, text, sub, to });
  const missed = [];

  const runs = [found(builds) && some(builds, 'build', 'builds'), found(reviews) && some(reviews, 'review', 'reviews')].filter(Boolean);
  if (runs.length > 0) {
    const by = new Map();
    for (const { agent, n } of [...(found(builds) ? builds.by : []), ...(found(reviews) ? reviews.by : [])]) by.set(agent, (by.get(agent) ?? 0) + n);
    add('runs', `${runs.join(' and ')} finished`, 'runs', [...by].map(([key, n]) => `${agentOf(key, roster)?.name ?? key} ${n}`).join(', '));
  }
  if (unread(builds)) missed.push('the builds');
  if (unread(reviews)) missed.push('the reviews');
  // `back`: this server runs an older version again than one that ran before (server/lib/starts.mjs).
  const back = live?.state === 'ok' && live.back === true;
  if (found(live)) add('live', `${some(live, 'JarvisOS update', 'JarvisOS updates')} went live${back ? ' and a later one was taken back' : ''}`, 'live');
  else if (back) add('live', 'JarvisOS went back to an earlier version', 'live');
  if (unread(live)) missed.push('what went live');
  if (found(jobs)) add('jobs', `${some(jobs, 'job', 'jobs')} failed`, 'alerts', 'Not run clean since');
  if (unread(jobs)) missed.push('the jobs');
  if (found(alerts)) add('alerts', some(alerts, 'new alert', 'new alerts'), 'alerts', 'Still up');
  if (unread(alerts)) missed.push('the alerts');
  if (found(asks)) add('asks', some(asks, 'new question', 'new questions'), 'asks', 'Not answered yet');
  if (unread(asks)) missed.push('the questions');
  if (unread(session)) missed.push('the session limit');
  if (rows.length === 0 && missed.length === 0) return null;
  if (session?.state === 'ok') add('session', `session peaked at ${session.pct}%${session.part ? ' or more' : ''}`, 'usage', session.part ? 'Some readings are missing' : null);

  const parts = [...rows.map(r => r.text), ...(missed.length > 0 ? [`couldn't check ${list(missed)}`] : [])];
  return { line: `${sinceWords(answer.from, now, answer.from > from)}: ${parts.join(', ')}.`, rows, unchecked: missed.length > 0, at: `Counted at ${clock(answer.to)}.` };
}
