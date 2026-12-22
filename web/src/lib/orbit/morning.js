// This morning (board 5afa1e99): the lead's morning brief, or on a Monday the weekly digest, cut
// down to what a glance needs: whether everything ran, up to five lines, and how many more
// there are. The text is the post the Feed tab pins (GET /api/feed), read here line by line.
// Only today's counts, and a text this can't follow shows as the link alone, never as a guess.
//
// The lines' shapes are the routine's (the lead's repo, prompts/brief.md and digest.md). They
// are a model's words, so each is matched loosely, and one that fits nothing is only counted.
// The text is data: every line ends as plain words. Checked by web/test/orbit-morning.test.js.
import { parseInline } from './markdown.js';
import { clock } from './page.js';
import { bodyOf, KIND_LABEL } from './feed.js';

export const MORNING_LINES = 5;
export const MORNING_POLL_MS = 15 * 60_000; // the feed's answer is large, and the brief comes once a day
export const LINE_MAX = 160; // characters a line
const LEAD_MAX = 400;

const pad = n => String(n).padStart(2, '0');
export const dateOf = at => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

// Whether the Overview should read the feed: never yet, or a while ago (or the clock went back).
export const feedDue = (readAt, now) => readAt === null || now < readAt || now - readAt >= MORNING_POLL_MS;

// Today's newest brief or digest among the feed's pins, or null. `at` is the post's time.
export function todaysPost(feed, now) {
  const posts = ['brief', 'digest']
    .map(kind => ({ kind, post: feed?.pinned?.[kind] }))
    .filter(({ post }) => post && typeof post.id === 'string' && Number.isFinite(post.at) && typeof post.text === 'string' && dateOf(post.at) === dateOf(now))
    .sort((a, b) => b.post.at - a.post.at);
  return posts[0] ?? null;
}

const plain = nodes => nodes.map(n => (n.children ? plain(n.children) : n.text ?? '')).join('');
const cut = (s, max) => { const c = [...s]; return c.length > max ? `${c.slice(0, max - 1).join('').trimEnd()}…` : s; };
const words = (s, max = LINE_MAX) => cut(plain(parseInline(s.trim())).replace(/\s+/g, ' ').trim(), max);

const HEADING = /^(?:\*\*([^*]+)\*\*|#{1,6} (.+))$/;
const ITEM = /^[-*] +(.*)$/;
// "All 25 jobs ran clean.", "23 of 25 jobs ran clean.", "All 25 jobs: 24 ran clean."
const RAN = /\b\d+ jobs?\b[^.]*\bran clean\b/;
const ALL_RAN = /^(?:All quiet\b.*?|All )\d+ jobs? ran clean\b/;
const SINCE = / *\(listed since (\d{4}-\d\d-\d\d)\) *$/;
const DATED = /^(?:(?:Overdue|Due) )?\d{4}-\d\d-\d\d:/;
const UPDATE = /^(macOS|Homebrew|Pi) (?:updates?|upgrades?)\b[^:(]*(?:\((\d+)\))?/;
const REBOOT = /^The Pi needs a reboot\b/;
const OTHER = /^(?:\d+ LinkedIn drafts?\b|The LinkedIn token\b|Heads-up:)/;

// The text under each heading: [{ name, lines }], the first with no name.
function sectionsOf(text) {
  const out = [{ name: '', lines: [] }];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    const h = HEADING.exec(line);
    if (h) out.push({ name: (h[1] ?? h[2]).trim().replace(/:$/, '').toLowerCase(), lines: [] });
    else if (line !== '') out[out.length - 1].lines.push(line);
  }
  return out;
}

// { lead, allRan, rows: [{ key, kind: 'fix' | 'update' | 'new', text }], more, moreNew }, or null
// when no line says whether the jobs ran. `day` is the post's own date.
export function readBrief({ kind, text, day }) {
  const sections = sectionsOf(text);
  // A digest opens its first section with that line; a brief says it above every heading. Words
  // above it (a run's leftover progress notes) are passed over.
  const home = kind === 'digest' ? sections.find(s => s.name === 'week ahead') : sections[0];
  const at = home ? home.lines.findIndex(l => RAN.test(l)) : -1;
  if (at < 0) return null;
  const lead = words(home.lines[at].replace(ITEM, '$1'), LEAD_MAX);

  const fix = [], updates = [], fresh = [];
  let restart = false, count = 0;
  const take = (line, broken) => {
    const text = ITEM.exec(line)?.[1] ?? (/^Heads-up:/.test(line) ? line : null);
    if (text === null) return broken;
    count++;
    const since = SINCE.exec(text);
    const update = UPDATE.exec(text);
    if (since) { if (since[1] === day) fresh.push(text.replace(SINCE, '')); }
    else if (update) { updates.push(`${update[1]}${update[2] ? ` (${update[2]})` : ''}`); restart ||= /\brestarts the mini\b/.test(text); }
    else if (REBOOT.test(text)) updates.push('a Pi reboot');
    else if (broken && !DATED.test(text) && !OTHER.test(text)) { fix.push(text); return true; }
    return false;
  };
  if (kind === 'digest') {
    // It has no "Needs fixing" heading: its problems are the first lines, up to one that isn't.
    let broken = true;
    for (const line of home.lines.slice(at + 1)) broken = take(line, broken);
    for (const s of sections.slice(sections.indexOf(home) + 1)) for (const line of s.lines) take(line, false);
  } else for (const s of sections) for (const line of s === home ? s.lines.slice(at + 1) : s.lines) take(line, s.name === 'needs fixing');

  // What each row stands for: the updates' one row, for all their lines.
  const all = [
    ...fix.map(t => ({ kind: 'fix', text: words(t), lines: 1 })),
    ...(updates.length ? [{ kind: 'update', text: words(`${updates.join(', ')}${restart ? '. One restarts the mini.' : ''}`), lines: updates.length }] : []),
    ...fresh.map(t => ({ kind: 'new', text: words(t), lines: 1 }))
  ];
  const rows = all.slice(0, MORNING_LINES).map((r, i) => ({ key: i, ...r }));
  return {
    lead, allRan: ALL_RAN.test(lead), rows,
    more: count - rows.reduce((n, r) => n + r.lines, 0),
    moreNew: fresh.length - rows.filter(r => r.kind === 'new').length
  };
}

// The routine keeps each post as a file named for its day, which the Feed's Files may list. The
// link opens that one; else the Feed, where the same post is pinned at the top.
export const paperName = (kind, at) => `${kind}-${dateOf(at)}.md`;
export function fullLink(name, papers) {
  const hits = (Array.isArray(papers) ? papers : []).filter(p => name !== null && p.name === name);
  return hits.length === 1 && hits[0].state === 'ok' ? `#feed/files/${hits[0].id}` : '#feed';
}

const KIND_WORDS = { fix: 'Fix', update: 'Updates', new: 'New' };
// The card, or null when there is none to show today. `phase` is the feed's (useFeed.js).
export function morningView({ feed, phase }, now) {
  if (phase === 'unpaired' || phase === 'forbidden') return null;
  const today = todaysPost(feed, now);
  if (!today) return null;
  const { kind, post } = today;
  const day = dateOf(post.at);
  const brief = readBrief({ kind, text: bodyOf(post), day });
  const called = kind === 'digest' ? 'digest' : 'brief';
  const since = kind === 'digest' ? "last week's digest" : 'the last brief';
  let foot = null;
  if (brief) {
    const nothing = !brief.rows.some(r => r.kind === 'new') && brief.moreNew === 0 ? `Nothing new since ${since}.` : null;
    const more = brief.more > 0 ? `${brief.more} more line${brief.more === 1 ? '' : 's'} in the full ${called}${brief.moreNew > 0 ? `, ${brief.moreNew} of them new since ${since}` : ''}.` : null;
    foot = [nothing, more].filter(Boolean).join(' ') || null;
  }
  return {
    id: post.id, name: paperName(kind, post.at), sub: `${KIND_LABEL[kind]} · ${clock(post.at)}`, open: `Open the full ${called}`,
    lead: brief?.lead ?? null, allRan: brief?.allRan ?? null, foot,
    rows: (brief?.rows ?? []).map(r => ({ ...r, label: KIND_WORDS[r.kind] }))
  };
}

// The card read on this device: the post's id, so the next one opens by itself. Storage can be
// missing or throw (a private window), and then the card simply stays open.
export const MORNING_KEY = 'ccr.orbit.morning-read';
export function readMark(storage) { try { return storage?.getItem(MORNING_KEY) ?? null; } catch { return null; } }
export function writeMark(storage, id) { try { if (id === null) storage?.removeItem(MORNING_KEY); else storage?.setItem(MORNING_KEY, id); } catch { /* a per-viewer convenience only */ } }
