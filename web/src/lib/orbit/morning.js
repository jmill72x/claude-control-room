// This morning (board 5afa1e99): the lead's morning brief, or on a Monday the weekly digest, cut
// down to what a glance needs: whether everything ran, up to five lines, and how many more
// there are. The text is the post the Feed tab pins (GET /api/feed), read here line by line.
// Only today's counts, and a text this can't follow shows as the link alone, never as a guess.
//
// The lines' shapes are the routine's (the lead's repo, jarvis/routine.py, print_report, and
// board_brief in jarvis/status.py). Its code prints every line; a model adds only a sentence to
// a board item, the Heads-up, and a digest's news and post ideas. A line that fits nothing is
// only counted. The text is data: every line ends as plain words, without its hidden
// characters. Checked by web/test/orbit-morning.test.js.
import { parseInline, HIDDEN_CHAR } from './markdown.js';
import { clock } from './page.js';
import { bodyOf, KIND_LABEL } from './feed.js';
import { isMorningId } from './speech.js';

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

// A line without its hidden characters; the ones that part words are a space.
const HIDDEN = new RegExp(HIDDEN_CHAR.source, 'gu');
export const visible = s => s.replace(HIDDEN, c => (/[\t\v\f\u0085\u2028\u2029]/.test(c) ? ' ' : ''));

// The exported ones are the fold's in Chat too (brief-fold.js).
export const HEADING = /^(?:\*\*([^*]+)\*\*|#{1,6} (.+))$/;
export const ITEM = /^[-*] +(.*)$/;
// "All 25 jobs ran clean.", "23 of 25 jobs ran clean.", "All 25 jobs: 24 ran clean."
export const RAN = /\b\d+ jobs?\b[^.]*\bran clean\b/;
// The first line when nobody could tell how they ran.
export const UNKNOWN = /^(?:- )?Couldn't (?:tell|work out) how the jobs ran\b/;
// Every one of them: no other number may come first ("All quiet — 23 of 25 jobs ran clean.").
const ALL_RAN = /^All (?:quiet\b\D*)?\d+ jobs? ran clean\b/;
// What a run that failed left out, said by the routine near the top: "Claude's news and post
// ideas are missing today (the run timed out)."
export const GAP = /^(?:Claude's [a-z ]+ (?:is|are) missing today\b|This failed its own check\b)/;
export const SINCE = /\(listed since (\d{4}-\d\d-\d\d)\) *$/;
export const DATED = /^(?:(?:Overdue|Due) )?\d{4}-\d\d-\d\d:/;
const UPDATE = /^(macOS updates? to install|Homebrew upgrades? waiting|Pi updates? to apply)\b[^:(]*(?:\((\d+)\))?/;
const REBOOT = /^The Pi needs a reboot\b/;
const OTHER = /^(?:\d+ LinkedIn drafts? waits?\b|The LinkedIn token expires in \d+ days?\b|\d+ more dates?\b)/;
// The board items the post counts and doesn't list: "80 more waiting on you, on the board:
// 22 P1, 58 lower; 1 new today".
export const REST = /^(\d+) more waiting on you\b/;
const REST_NEW = /; (\d+) new today$/;
// What isn't an item and still says something: counted as a line of the post.
const PROSE = /^(?:Heads-up|Agents' work):/;
// A part of the post its code couldn't make, said where that part would be: a problem too.
const FAILED_PART = /^Couldn't work out\b/;
// With one of these, nobody knows that nothing is new.
const NO_BOARD = /^(?:The board couldn't be read:|Couldn't work out what waits on you\b)/;

// The text under each heading: [{ name, lines }], the first with no name.
function sectionsOf(text) {
  const out = [{ name: '', lines: [] }];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = visible(raw).trim();
    const h = HEADING.exec(line);
    if (h) out.push({ name: (h[1] ?? h[2]).trim().replace(/:$/, '').toLowerCase(), lines: [] });
    else if (line !== '') out[out.length - 1].lines.push(line);
  }
  return out;
}

// { lead, allRan, rows: [{ key, kind: 'gap' | 'fix' | 'update' | 'new', text }], more, moreNew,
// board, nothingNew }, or null when no line says how the jobs ran. `day` is the post's own
// date. `more` counts the post's lines with no row, `moreNew` the new ones of them, and
// `board` is { count, fresh } for the items it leaves on the board. `nothingNew` is true only
// when that is known.
export function readBrief({ kind, text, day }) {
  const sections = sectionsOf(text);
  // A digest opens its first section with that line; a brief says it above every heading. Words
  // above it (a run's leftover progress notes) are passed over.
  const home = kind === 'digest' ? sections.find(s => s.name === 'week ahead') : sections[0];
  const at = home ? home.lines.findIndex(l => (RAN.test(l) || UNKNOWN.test(l)) && !GAP.test(l)) : -1;
  if (at < 0) return null;
  const lead = words(home.lines[at].replace(ITEM, '$1'), LEAD_MAX);

  // Above the first heading: a digest's stand over "Week ahead", a brief's around its first line.
  const gaps = sections[0].lines.filter(l => GAP.test(l));
  const fix = [], updates = [], fresh = [];
  const board = { count: 0, fresh: 0 };
  let restart = false, count = 0, sure = !gaps.some(l => l.startsWith('This failed'));
  // One line, and whether the next may still be one of the problems. `fixes` is the "Needs
  // fixing" part, where every item is one, whatever its words.
  const take = (line, broken, fixes = false) => {
    const text = ITEM.exec(line)?.[1] ?? null;
    if (text === null) { if (PROSE.test(line)) count++; return broken; }
    if (NO_BOARD.test(text)) sure = false;
    const rest = fixes ? null : REST.exec(text);
    if (rest) {
      const n = REST_NEW.exec(text);
      board.count += Number(rest[1]);
      board.fresh += Number(n?.[1] ?? 0);
      if (!n && /\bnew\b/.test(text)) sure = false; // said in words this can't read
      return false;
    }
    count++;
    if (fixes || FAILED_PART.test(text)) { fix.push(text); return broken; }
    const since = SINCE.exec(text);
    const update = UPDATE.exec(text);
    if (since) { if (since[1] === day) fresh.push(text.replace(SINCE, '').trimEnd()); }
    else if (update) { updates.push(`${update[1].split(' ')[0]}${update[2] ? ` (${update[2]})` : ''}`); restart ||= /\brestarts the mini\b/.test(text); }
    else if (REBOOT.test(text)) updates.push('a Pi reboot');
    else if (broken && !DATED.test(text) && !OTHER.test(text)) { fix.push(text); return true; }
    return false;
  };
  if (kind === 'digest') {
    // It has no "Needs fixing" heading: its problems are the first lines, up to one that isn't.
    let broken = true;
    for (const line of home.lines.slice(at + 1)) broken = take(line, broken);
    // The rest is news, post ideas and picks, in words from the web: counted, never a row.
    for (const s of sections.slice(sections.indexOf(home) + 1)) count += s.lines.filter(l => ITEM.test(l)).length;
  } else for (const s of sections) for (const line of s === home ? s.lines.slice(at + 1) : s.lines) take(line, false, s.name === 'needs fixing');

  // What each row stands for: the updates' one row, for all their lines. What is missing takes
  // none of the five.
  const all = [
    ...fix.map(t => ({ kind: 'fix', text: words(t), lines: 1 })),
    ...(updates.length ? [{ kind: 'update', text: words(`${updates.join(', ')}${restart ? '. One restarts the mini.' : ''}`), lines: updates.length }] : []),
    ...fresh.map(t => ({ kind: 'new', text: words(t), lines: 1 }))
  ];
  const rows = [...gaps.map(t => ({ kind: 'gap', text: words(t), lines: 0 })), ...all.slice(0, MORNING_LINES)].map((r, i) => ({ key: i, ...r }));
  return {
    lead, allRan: ALL_RAN.test(lead), rows,
    more: count - rows.reduce((n, r) => n + r.lines, 0),
    moreNew: fresh.length - rows.filter(r => r.kind === 'new').length,
    board, nothingNew: sure && fresh.length === 0 && board.fresh === 0
  };
}

// The routine keeps each post as a file named for its day, which the Feed's Files may list. The
// link opens that one; else the Feed, where the same post is pinned at the top, and then it says
// that instead of promising the full one.
const FEED = '#feed';
export const paperName = (kind, at) => `${kind}-${dateOf(at)}.md`;
export function fullLink(name, papers) {
  const hits = (Array.isArray(papers) ? papers : []).filter(p => name !== null && p.name === name);
  return hits.length === 1 && hits[0].state === 'ok' ? `#feed/files/${hits[0].id}` : FEED;
}
export const openWords = (view, href) => (href === FEED ? 'Read it in the Feed' : `Open the full ${view.called}`);

const KIND_WORDS = { gap: 'Missing', fix: 'Fix', update: 'Updates', new: 'New' };
// ", 2 of them new today", or ", new today" when that is all of them.
const freshOf = (n, of) => (n === 0 ? '' : `, ${n === of ? '' : `${n} of them `}new today`);
// The card, or null when there is none to show today. `phase` is the feed's (useFeed.js).
export function morningView({ feed, phase }, now) {
  if (phase === 'unpaired' || phase === 'forbidden') return null;
  const today = todaysPost(feed, now);
  if (!today) return null;
  const { kind, post } = today;
  const day = dateOf(post.at);
  const brief = readBrief({ kind, text: bodyOf(post), day });
  const called = kind === 'digest' ? 'digest' : 'brief';
  let foot = null;
  if (brief) {
    const { more, moreNew, board } = brief;
    foot = [
      brief.nothingNew ? 'Nothing new today.' : null,
      more > 0 ? `${more} more line${more === 1 ? '' : 's'} in the full ${called}${freshOf(moreNew, more)}.` : null,
      board.count > 0 ? `${board.count} more waiting on you on the board${freshOf(board.fresh, board.count)}.` : null
    ].filter(Boolean).join(' ') || null;
  }
  return {
    id: post.id, name: paperName(kind, post.at), sub: `${KIND_LABEL[kind]} · ${clock(post.at)}`, called,
    lead: brief?.lead ?? null, allRan: brief?.allRan ?? null, foot,
    rows: (brief?.rows ?? []).map(r => ({ ...r, label: KIND_WORDS[r.kind] }))
  };
}

// ---- Listen ----
//
// The words are the server's (GET /api/morning-words, server/lib/morning-words.mjs), made from
// the board and the alerts as they are now; the page only holds them, with the id to ask the
// Mac's voice for. They are read again every minute while the Overview is in view.
export const WORDS_POLL_MS = 60_000;

// What the server answered, when it can be read aloud today: today's own words, under an id
// of the server's. Yesterday's, from a page left open overnight, are nobody's morning.
export function wordsToday(words, now) {
  const ok = words !== null && typeof words === 'object' && isMorningId(words.id) && typeof words.text === 'string' && words.text !== '' && words.day === dateOf(now);
  return ok ? words : null;
}

// The Listen button: whether it shows, and whether it is Stop, or still waiting for the Mac's
// audio. `speaking` and `loading` are the speaker's; the words can be made anew while the old
// ones are being read, so any of This morning's ids counts as this button's.
export function listenView({ words, canSpeak, speaking, loading }) {
  const on = isMorningId(speaking);
  return { shown: on || (words !== null && canSpeak === true), on, busy: on && loading === speaking };
}

// The card on a day with no brief: a line that says so, and Listen. Only from 5 AM, once both
// reads agree there is none, and never where no feed is kept.
export const NO_BRIEF_FROM_HOUR = 5;
export function noBriefView({ feed, phase }, words, now) {
  if (phase !== 'ok' || feed?.status !== 'ok' || todaysPost(feed, now) !== null || new Date(now).getHours() < NO_BRIEF_FROM_HOUR) return null;
  if (wordsToday(words, now)?.brief !== 'none') return null;
  return { id: null, name: null, sub: 'No brief today', called: 'brief', lead: null, allRan: null, rows: [], foot: 'Listen reads what waits on you now.' };
}

// The card stays while it is being read aloud, whatever becomes of its view (a day with no
// brief and a failed read of the feed, a device no longer let in, midnight): without it there
// is no Stop, and the page would cut the voice off. Stop alone, with nothing of the brief on it.
const PLAYING_VIEW = Object.freeze({ id: null, name: null, sub: 'Reading aloud', called: 'brief', lead: null, allRan: null, rows: [], foot: null });
// The things for today (TodayThree.jsx) are not on that one: they would come and go with the voice.
export const takesThree = view => view !== PLAYING_VIEW;
export const keepWhileReading =(view, speaking) => view ?? (isMorningId(speaking) ? PLAYING_VIEW : null);

// The card read on this device: the post's id, so the next one opens by itself. Storage can be
// missing or throw (a private window), and then the card simply stays open.
export const MORNING_KEY = 'ccr.orbit.morning-read';
export function readMark(storage) { try { return storage?.getItem(MORNING_KEY) ?? null; } catch { return null; } }
export function writeMark(storage, id) { try { if (id === null) storage?.removeItem(MORNING_KEY); else storage?.setItem(MORNING_KEY, id); } catch { /* a per-viewer convenience only */ } }
