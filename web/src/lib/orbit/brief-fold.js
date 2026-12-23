// The morning brief and the weekly digest in Chat, folded (NEXT §182): what is stopped or broken in
// the routine's own words, with the rest behind "Read the whole brief".
//
// The fold is made by leaving out, never by picking: a line goes only when it is one of the
// routine's harmless kinds (a board item, a date, an update, the agents' count, the digest's news).
// Everything else stays on the card as it was written, whatever it says, so a line this file does
// not know can't be hidden by it. A text that isn't built like a brief at all (no line on how
// the jobs ran, another heading, a block of code or a table) is not folded.
//
// The shapes are the routine's, read with This morning's own patterns (morning.js). The text is
// data: this returns some of its own lines, and Markdown.jsx draws them as it draws the whole.
// Checked by web/test/orbit-brief-fold.test.js.
import { HEADING, ITEM, RAN, UNKNOWN, GAP, SINCE, DATED, UPDATE, REBOOT, OTHER, REST, visible, dateOf } from './morning.js';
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

// The lines that may go.
const COUNTS = /^(?:Agents' work: .*|\d+ questions? put off until later\.)$/;
const QUIET = [SINCE, DATED, UPDATE, REBOOT, OTHER, REST];
// A date that is over and stopped something: the posting account's sign-in.
const ENDED = /\btoken has expired\b/i;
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
const COPY_REFUSED = /^Jarvis ?OS chat copy refused: /;
// Text whose lines can't be taken apart.
const BLOCK = /^(?:```|~~~|\|)/;

const placeOf = (kind, name) => (name === '' ? 'top' : FIXES[kind].includes(name) ? 'fix' : LISTS[kind].includes(name) ? 'list' : WEB[kind].some(r => r.test(name)) ? 'web' : null);

function mayGo(line, place) {
  const item = ITEM.exec(line)?.[1] ?? null;
  if (place === 'web') return item === null ? !COPY_REFUSED.test(line) : !WEB_BROKEN.some(r => r.test(item));
  if (item === null) return COUNTS.test(line);
  return place === 'list' && !ENDED.test(item) && QUIET.some(r => r.test(item));
}

// The short text, or null when the whole is to show: { short, left }, `left` being how many lines
// are behind the fold.
export function foldBrief(kind, text) {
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
      const go = mayGo(line, s.place);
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
