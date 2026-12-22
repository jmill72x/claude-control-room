// The post drafts that wait on you, in Needs you (board 73fbf9a2): what the page makes of
// GET /api/review-queue (server/lib/review-queue.mjs). A draft is read here in full and
// answered on the review page alone: nothing on this page approves, edits or rejects one.
// The answer is checked again here, draft by draft. The text is another program's words, so
// it is shown as plain text, never as Markdown or HTML. Checked by
// web/test/orbit-review-queue.test.js.
import { dayNumber } from '../due.js';
import { agentOf } from './board.js';

export const POSTS_POLL_MS = 60_000;
// A read with no answer by then counts as failed.
export const POSTS_TIMEOUT_MS = 15_000;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const count = v => (Number.isInteger(v) && v > 0 ? v : 0);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---- what is known ----

// `known`: an answer has come (drafts, or that there are none for this device). `failed`:
// the last read did not; the drafts are then from an earlier one.
export const NO_POSTS = Object.freeze({ known: false, failed: false, drafts: [], unreadable: 0, more: 0, reviewUrl: null, owner: null });
const NONE = Object.freeze({ ...NO_POSTS, known: true });

const cleanDraft = d => (!isObject(d) || typeof d.id !== 'string' || !ID.test(d.id) || typeof d.text !== 'string' ? null : {
  id: d.id,
  title: typeof d.title === 'string' && d.title.trim() ? d.title.trim() : null,
  text: d.text,
  created: Number.isFinite(d.created) ? d.created : null,
  editedAt: Number.isFinite(d.editedAt) ? d.editedAt : null,
  dryRun: d.dryRun === true,
  media: typeof d.media === 'string' ? d.media : null,
  hidden: count(d.hidden),
  // Anything but a plain no is held: the careful words cost nothing.
  held: d.held !== false
});

// A read that failed. A refusal (not paired, not the owner, a server from before the route)
// means this device has no drafts; anything else keeps what is shown and says so.
export function applyPostsFailure(state, err) {
  return [401, 403, 404].includes(err?.status) ? NONE : { ...state, failed: true };
}

// An answer. 'off' is no drafts. A folder the server could not read (any other status) is a
// failed read, never "no drafts".
export function applyPosts(state, body) {
  if (body?.status === 'off') return NONE;
  if (body?.status !== 'ok' || !Array.isArray(body.drafts)) return applyPostsFailure(state, null);
  const drafts = body.drafts.map(cleanDraft).filter(Boolean);
  return {
    known: true, failed: false, drafts,
    unreadable: count(body.unreadable) + (body.drafts.length - drafts.length), more: count(body.more),
    reviewUrl: typeof body.reviewUrl === 'string' ? body.reviewUrl : null, owner: typeof body.owner === 'string' ? body.owner : null
  };
}

// ---- the link ----

// The review page's own page for a draft, or its first page with no id. Null for an
// address that isn't plain https, or an id that isn't one: then there is no link at all.
export function reviewHref(reviewUrl, id = null) {
  let u;
  try { u = new URL(reviewUrl); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) return null;
  const base = `${u.origin}${u.pathname}`.replace(/\/+$/, '');
  if (id === null) return `${base}/`;
  return typeof id === 'string' && ID.test(id) ? `${base}/review/${id}` : null;
}

// ---- the words ----

// A draft's date is its id, when that is a day ("2026-05-13"): how many days from today it
// is. Null for any other id.
function daysOff(id, today) {
  const d = dayNumber(id);
  const t = dayNumber(today);
  return d === null || t === null || new Date(d * 86400000).toISOString().slice(0, 10) !== id ? null : d - t;
}

// "Dated Wed 05-13", "Dated today", "18 days past its date". Null with no date.
export function dateWords(id, today) {
  const d = dayNumber(id);
  const diff = daysOff(id, today);
  if (diff === null) return null;
  if (diff === 0) return 'Dated today';
  if (diff < 0) return `${plural(-diff, 'day')} past its date`;
  return `Dated ${WEEKDAYS[((d % 7) + 7 + 4) % 7]} ${id.slice(0, 4) === today.slice(0, 4) ? id.slice(5) : id}`; // 1970-01-01 was a Thursday
}

// "Fri 05-01" on the viewer's clock.
function dayOf(ms) {
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, '0');
  return `${WEEKDAYS[d.getDay()]} ${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// The line of facts over a draft. Characters are counted as the review page counts them.
export function postFacts(d) {
  return [
    plural(d.text.length, 'character'),
    // Counted by the server; the text is shown as it is.
    d.hidden > 0 ? `has ${plural(d.hidden, 'hidden character')}` : null,
    d.editedAt !== null ? `last edited ${dayOf(d.editedAt)}` : d.created !== null ? `written ${dayOf(d.created)}` : null,
    d.media === null ? null : d.media === 'image' ? 'has an image' : d.media === 'video' ? 'has a video' : 'has a file',
    d.dryRun ? 'a dry run: approving it posts nothing' : null
  ].filter(Boolean).join(' · ');
}

export const READ_HERE = 'Read it here. Approve, edit or reject on the review page.';
export const HELD_HERE = 'The review page is holding this one. Open it before doing anything.';
export const UNCHECKED_POSTS = "Couldn't check the drafts just now.";

// A title for a draft whose file has none: the start of its first line.
const firstLine = s => {
  const line = s.split('\n').find(l => l.trim() !== '')?.trim() ?? '';
  const chars = Array.from(line);
  return chars.length > 80 ? `${chars.slice(0, 79).join('').trimEnd()}…` : line;
};

const card = (key, owner, rest) => ({ key, group: 'posts', look: 'post', chip: 'Post', why: null, owner, fallback: 'P', itemId: null, alert: null, ...rest });

// One card a draft, in the server's order (the oldest date first), then one for the files
// that hold no draft this page can show: a draft may be waiting in one, so it is said.
export function postCards(state, { today, roster } = {}) {
  if (!isObject(state)) return [];
  const owner = agentOf(state.owner, roster);
  const cards = state.drafts.map(d => card(`post:${d.id}`, owner, {
    title: d.title ?? (firstLine(d.text) || 'A draft with no title'),
    sub: [d.held ? 'On hold' : null, dateWords(d.id, today)].filter(Boolean).join(' · ') || null,
    // Dated today or earlier: never out of sight (waiting.js, inSight; board d6cc41df).
    urgent: (daysOff(d.id, today) ?? 1) <= 0,
    what: d.held ? HELD_HERE : READ_HERE,
    meta: 'a post draft',
    post: { text: d.text, facts: postFacts(d), href: reviewHref(state.reviewUrl, d.id) }
  }));
  const parts = [
    state.unreadable > 0 ? `${plural(state.unreadable, 'draft file')} couldn't be read here` : null,
    state.more > 0 ? `${plural(state.more, 'more draft')} not shown here` : null
  ].filter(Boolean);
  if (parts.length > 0) {
    cards.push(card('post-files', owner, { title: parts.join(', and '), sub: null, what: 'The review page lists every draft. Open it to see them.', meta: 'post drafts', post: { text: null, facts: null, href: reviewHref(state.reviewUrl) } }));
  }
  return cards;
}

// What Needs you takes from the state: the cards, a line to add when the last read failed,
// and whether the page can't say that no draft waits (none read yet, or the last read
// failed). With no state at all (a caller from before this) there is nothing to be unsure of.
export function postsView(state, opts) {
  if (!isObject(state)) return { cards: [], notes: [], unsure: false };
  return { cards: postCards(state, opts), notes: state.failed ? [UNCHECKED_POSTS] : [], unsure: !state.known || state.failed };
}
