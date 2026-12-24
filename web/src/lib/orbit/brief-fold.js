// The morning brief and the weekly digest in Chat, folded (NEXT §182): what is stopped or broken in
// the routine's own words, with the rest behind "Read the whole brief".
//
// The fold is made by leaving out, never by picking: a line goes only when it is one of the
// routine's harmless kinds (a board item, a date, an update, the agents' count, the digest's news).
// Everything else stays on the card as it was written, whatever it says, so a line this file does
// not know can't be hidden by it. The routine's own lines are known whole, never by how they begin:
// "The Pi needs a reboot: disk errors" is not the harmless one. The one place where a line goes
// unread is under the headings with words from the web: there every "- " item goes but the known
// failures, for those words are not the routine's. A text that isn't built like a brief at all (no line on how
// the jobs ran, another heading, a block of code or a table) is not folded.
//
// The shapes are the routine's, read with This morning's own patterns (morning.js). The text is
// data: this returns some of its own lines, and Markdown.jsx draws them as it draws the whole.
// Checked by web/test/orbit-brief-fold.test.js.
import { HEADING, ITEM, RAN, UNKNOWN, GAP, SINCE, DATED, REST, visible, dateOf } from './morning.js';
import { KIND_LABEL } from './feed.js';
import { clock } from './page.js';

// The way back: false shows every brief whole, as before, with the things for today under it.
export const FOLD_ON = true;
// Fewer lines than this are not worth a tap.
export const FOLD_MIN = 4;

// The headings each kind has. Any other one, and the text is not one this can follow.
const LISTS = { brief: ['waiting on you', 'due soon'], digest: ['week ahead'] };
const FIXES = { brief: ['needs fixing'], digest: [] };
// Under these a digest has words from the web.
const WEB = { brief: [], digest: [/^claude news$/, /^for [\p{L} ]+$/u, /^worth stealing$/] };

// The lines that may go. The updates' names are the package managers', one word each; a system
// update's ends with its version.
const COUNTS = /^(?:Agents' work: .*|\d+ questions? put off until later\.)$/;
const NAMES = String.raw`[\w.@+:~-]+(?:, [\w.@+:~-]+)*(?:, and \d+ more)?(?: \(\d+ security\))?`;
const RELEASES = String.raw`[^,:()]{0,80}\d[\w.]*(?:, [^,:()]{0,80}\d[\w.]*)*`;
const QUIET = [
  SINCE, DATED, REST,
  new RegExp(`^macOS updates? to install at the mini: ${RELEASES}(?: \\(one restarts the mini, so log in there after\\))?$`),
  new RegExp(`^(?:Homebrew upgrades? waiting for your go|Pi updates? to apply) \\(\\d+\\): ${NAMES}$`),
  /^The Pi needs a reboot to finish its updates\.$/,
  /^\d+ LinkedIn drafts? waits? for your review on the review page\.?$/,
  /^\d+ more dates?(?:, \d+ overdue)?, on the board$/
];
// The posting account's sign-in, which has a line with its last day, the older one with the days
// left. It goes while that is more than two days off. Over, or anything else said of it, it stays.
export const TOKEN_NEAR = 2;
const TOKEN_ON = /^(?:(?:Overdue|Due) )?(\d{4}-\d\d-\d\d): the LinkedIn token\b(.*)$/i;
const TOKEN_IN = /^The LinkedIn token expires in (\d+) days?\.?$/;
// "token", and later on the line that it is over. In two steps: one pattern with ".*" between them
// reads the rest of the line again from every "token" there is.
const TOKEN = /\btoken\b/i;
const OVER = /\b(?:expired|revoked|refused|failed|invalid|couldn't|can't)\b/i;
const ended = item => { const at = item.search(TOKEN); return at !== -1 && OVER.test(item.slice(at)); };
const daysTo = (day, from) => (Date.parse(`${day}T00:00Z`) - Date.parse(`${from}T00:00Z`)) / 864e5;
function harmless(item, day) {
  if (ended(item)) return false;
  const on = TOKEN_ON.exec(item);
  if (on) return on[2] === ' expires' && daysTo(on[1], day) > TOKEN_NEAR;
  return QUIET.some(r => r.test(item)) || Number(TOKEN_IN.exec(item)?.[1] ?? 0) > TOKEN_NEAR;
}
// What the routine itself says went wrong under the web's headings, whole lines only: the
// words around them are not its own, and must not pass for these.
const WEB_BROKEN = [
  /^Couldn't work out [a-z' ]{1,60} \(\w{1,60}\)\.$/,
  /^No news came back(?: this morning)?(?:, though Claude Code's changelog has new releases(?:, up to [\w.]{1,30})?)?\.$/,
  /^Nobody could look for the news this week(?:, though Claude Code's changelog has new releases(?:, up to [\w.]{1,30})?)?\.$/,
  /^The search for more didn't work, so this week's news may be short\.$/,
  /^No post ideas(?: came back this morning|: the search for news didn't work)\.$/,
  /^[A-Z][a-z]{1,20}'s scout (?:didn't post this morning|posted, but its picks couldn't be read here)\.$/
];
// The digest's own last line there. Any other line that is no item stays.
const LAST = /^[A-Z][a-z]{1,20} vets anything before install\.$/;
// Text whose lines can't be taken apart.
const BLOCK = /^(?:```|~~~|\|)/;

const placeOf = (kind, name) => (name === '' ? 'top' : FIXES[kind].includes(name) ? 'fix' : LISTS[kind].includes(name) ? 'list' : WEB[kind].some(r => r.test(name)) ? 'web' : null);

function mayGo(line, place, day) {
  const item = ITEM.exec(line)?.[1] ?? null;
  if (place === 'web') return item === null ? LAST.test(line) : !WEB_BROKEN.some(r => r.test(item));
  if (item === null) return COUNTS.test(line);
  return place === 'list' && harmless(item, day);
}

// The short text, or null when the whole is to show: { short, left }, `left` being how many lines
// are behind the fold. `day` is the day it was written, "YYYY-MM-DD".
export function foldBrief(kind, text, day) {
  if (!Object.hasOwn(LISTS, kind) || typeof text !== 'string') return null;
  const [title, ...lines] = text.replace(/\r\n?/g, '\n').split('\n');
  if (visible(title).trim() !== `**${KIND_LABEL[kind]}**`) return null;
  const sections = [{ place: 'top', name: '', head: null, lines: [] }];
  for (const raw of lines) {
    const line = visible(raw).trim();
    if (BLOCK.test(line)) return null;
    const h = HEADING.exec(line);
    if (h) {
      const name = (h[1] ?? h[2]).trim().replace(/:$/, '').toLowerCase(), place = placeOf(kind, name);
      if (place === null || name === '') return null;
      sections.push({ place, name, head: raw, lines: [] });
    } else sections[sections.length - 1].lines.push({ raw, line });
  }
  // The line on how the jobs ran, where This morning looks for it. Without it nobody knows what
  // the rest leaves out.
  const home = kind === 'digest' ? sections.find(s => s.name === 'week ahead') : sections[0];
  if (!home?.lines.some(({ line }) => (RAN.test(line) || UNKNOWN.test(line)) && !GAP.test(line))) return null;

  let left = 0;
  const kept = sections.map(s => {
    const stay = s.lines.filter(({ line }) => {
      if (line === '') return true;
      const go = mayGo(line, s.place, day);
      if (go) left += 1;
      return !go;
    });
    if (stay.every(({ line }) => line === '')) return '';
    // One blank line where lines went from between two.
    const body = stay.filter(({ line }, i) => line !== '' || (i > 0 && stay[i - 1].line !== ''));
    // The routine's last lines (its Heads-up) stand under no heading of their own: without an item
    // of its list, the list's heading goes from over them.
    const head = s.place === 'fix' || body.some(({ line }) => ITEM.test(line)) ? s.head : null;
    return [head, ...body.map(l => l.raw)].filter(l => l !== null).join('\n').trim();
  });
  return left < FOLD_MIN ? null : { short: kept.filter(Boolean).join('\n\n'), left };
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = n => String(n).padStart(2, '0');

// One such message in the thread: `now` whether it is the one for today, the
// newest of its day, which has the things for today under it; `said`, over the short text: whose
// words these are and when they were written. A brief from an earlier day never says "today".
export function briefView(m, list, now) {
  const kind = m.meta.routine;
  const newer = (Array.isArray(list) ? list : []).some(o => o !== m && o?.from === 'jarvis' && Object.hasOwn(LISTS, o.meta?.routine ?? '') && o.seq > m.seq);
  const today = dateOf(m.at) === dateOf(now);
  const d = new Date(m.at);
  const day = today ? '' : ` on ${WEEKDAYS[d.getDay()]} ${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return {
    called: kind, title: KIND_LABEL[kind], now: today && !newer,
    said: `The routine's words${today ? '' : `${day} at ${clock(m.at)}`}, shortened`
  };
}

// Where the thread opens when such a message is its last: at the end, as always, unless its top
// is then under the bar, for the first line is the one that matters. How far to go back up (0 for
// stay). `top` is the card's top edge, `bar` the lower edge of what covers the thread there, `end`
// how far the thread is from its end; `held`: he has touched the page already, or a search led here.
export const LAND_NEAR = 60;
export const landBy = ({ last, held, end, top, bar }) => (last && !held && end < LAND_NEAR && top < bar + 8 ? Math.round(bar + 8 - top) : 0);
