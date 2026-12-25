// "Outside the setup" ("single pane" build 53): what the projects outside JarvisOS say of
// themselves, from GET /api/outside (server/lib/outside.mjs), as lines under their chips in the row
// of desks and in full on each desk. Plain functions, no React and no DOM; checked by
// web/test/orbit-outside.test.js. Drawn by orbit/Outside.jsx, read by orbit/useOutside.js.
//
// The words are another program's: they are drawn as text, never as Markdown, HTML or a link, and
// nothing here reads them for anything. The two buttons a line may ask for are this page's own.
import { dayNumber, localToday } from '../due.js';
import { when } from './health.js';
import { agentOf } from './board.js';
import { dateWords, reviewHref } from './review-queue.js';

// Where on the Overview the lines stand. 'chips': under each project's chip. null: nowhere there,
// and only on each project's desk. Drawn from Desks.jsx alone, so another place is one line moved.
export const OUTSIDE_AT = 'chips';

export const OUTSIDE_POLL_MS = 60_000;
export const OUTSIDE_TIMEOUT_MS = 15_000;
const LINES_MAX = 3;
const TEXT_MAX = 100;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---- what is known ----

// `failed`: the last read did not come; the lines are then from an earlier one, and say so.
export const NO_OUTSIDE = Object.freeze({ failed: false, rows: [] });

const cleanLine = l => (isObject(l) && typeof l.text === 'string' && l.text.trim() !== '' && [...l.text].length <= TEXT_MAX
  ? { text: l.text.trim(), to: l.to === 'posts' || l.to === 'chat' ? l.to : null } : null);
function cleanRow(r) {
  if (!isObject(r) || typeof r.area !== 'string' || r.area.trim() === '' || typeof r.owner !== 'string' || !Number.isFinite(r.at)) return null;
  const lines = Array.isArray(r.lines) ? r.lines.slice(0, LINES_MAX).map(cleanLine).filter(Boolean) : [];
  const state = r.state === 'silent' || r.state === 'old' ? r.state : 'ok';
  return state !== 'silent' && lines.length === 0 ? null : { area: r.area, owner: r.owner, at: r.at, state, lines: state === 'silent' ? [] : lines };
}

// A folder the server refuses, or that is not there, is no words: the log says why.
export const applyOutside = (state, body) => (!isObject(body) || !Array.isArray(body.rows)
  ? applyOutsideFailure(state, null) : { failed: false, rows: body.rows.map(cleanRow).filter(Boolean) });
// Not paired, not the owner, or a server from before the route: nothing, and what was here goes.
export const applyOutsideFailure = (state, err) => ([401, 403, 404].includes(err?.status) ? NO_OUTSIDE : { ...state, failed: true });

// ---- the words ----

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "Dec 9", on the viewer's clock.
const monthDay = ms => { const d = new Date(ms); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
// "Wed, Jan 6", of a day written "2026-01-06".
function dayWords(day) {
  const d = new Date(dayNumber(day) * 86400000);
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

// What the page knows of the drafts itself, for their owner's desk while that project has written
// no line: "2 posts wait on your review, through Wed, Jan 6." Null unless it is known and there are
// some. A date that is past is left out.
export function draftsLine(posts, today) {
  if (!isObject(posts) || !posts.known || posts.failed || posts.drafts.length === 0) return null;
  const n = posts.drafts.length;
  const last = posts.drafts.map(d => d.id).filter(id => dateWords(id, today) !== null && id >= today).sort().at(-1);
  const until = last === undefined ? '' : `, ${n === 1 ? 'for' : 'through'} ${dayWords(last)}`;
  return `${n === 1 ? '1 post waits' : `${n} posts wait`} on your review${until}.`;
}

// One desk's projects, each `{ key, area, note, silent, lines: [{ text, to }] }`. `note` is the
// grey line under words that are older than their project said they are good for, or that the
// last read did not bring. The drafts' line has no area of its own.
export function outsideOn(key, { outside, posts, now }) {
  const groups = (outside?.rows ?? []).filter(r => r.owner === key).map(r => (r.state === 'silent'
    ? { key: r.area, area: r.area, note: null, silent: true, lines: [{ text: `No word from ${r.area} since ${monthDay(r.at)}.`, to: null }] }
    : { key: r.area, area: r.area, note: r.state === 'old' || outside.failed ? `as of ${when(r.at, now)}` : null, silent: false, lines: r.lines }));
  const drafts = posts?.owner === key && !groups.some(g => !g.silent) ? draftsLine(posts, localToday(new Date(now))) : null;
  return drafts === null ? groups : [{ key: ' drafts', area: null, note: null, silent: false, lines: [{ text: drafts, to: 'posts' }] }, ...groups];
}

// What stands under a chip: the first line there is, its note, and how many more the desk has.
// Null for a desk whose projects say nothing.
export function chipWords(groups) {
  const first = groups.find(g => !g.silent) ?? groups[0];
  if (!first) return null;
  const more = groups.reduce((n, g) => n + g.lines.length, 0) - 1;
  return { text: first.lines[0].text, silent: first.silent, note: [first.note, more > 0 ? `${more} more on its desk` : null].filter(Boolean).join(' · ') || null };
}

// A line's button: the review page, only at an address the page may link to, or the message box
// with these words in it for him to finish. Null for none.
export function lineButton(line, { area, owner, posts, roster }) {
  if (line.to === 'posts') {
    const href = reviewHref(posts?.reviewUrl);
    return href === null ? null : { kind: 'link', words: 'Open the drafts', href };
  }
  const name = line.to === 'chat' ? agentOf(owner, roster)?.name.split(/\s+/)[0] : null;
  return name ? { kind: 'chat', words: `Tell ${name}`, put: `For ${name}, about ${area}: ` } : null;
}
