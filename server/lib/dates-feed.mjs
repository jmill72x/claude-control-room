// "Your dates in Calendar" (docs/readme/your-dates-in-calendar.md): the board's open items that have a
// date and an ask, as a calendar (RFC 5545) the owner's devices subscribe to. Text in, text out: no file,
// no clock, no request. Served by lib/dates-routes.mjs.
//
// What holds:
// - Of an item only its title and where it is done leave the board. Its question's words, text, tag, owner
//   and id do not: the UID is a hash of the id. Widgets and other apps on the device may show an entry.
// - Board words are data. Each is one line, without control characters or ones that hide or turn text,
//   and escaped, so none can start a line, a property or an entry.
// - The same board gives the same bytes, on any day and in any order of its items: nothing here is the time.
// - A board that can't be read whole throws, and never makes a calendar with less in it: an empty one
//   would take every entry off his phone. So does an empty list, which is a lost board, not a clear desk.
// - Whole days only, shown as free. No alarm, no time of day, no guest, no link.
import { createHash } from 'node:crypto';
import { idText, isDueDate } from '../todos.mjs';
import { cutWhole } from './chat-devices.mjs';
import { stripHiddenChars } from './hidden-chars.mjs';

// The switch: false, and the address answers 404.
export const DATES_ON = true;
export const DATES_MAX = 60;
export const TITLE_MAX = 80;
// An item with no title goes by this, never by its question.
export const NO_TITLE = 'A question with no title';
// Where an ask is done (ASK_PLACES in todos.mjs), as it stands after the title.
export const PLACE_WORDS = Object.freeze({ here: 'in JarvisOS', mini: 'at the mini', pi: 'at the Pi', web: 'on a website' });

const LANES = ['idea', 'doing', 'done'];
const none = v => v === undefined || v === null || v === '';
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
// In fixed words: a message of JSON.parse's own quotes the file.
const damaged = why => Object.assign(new Error(`the board is not whole: ${why}`), { code: 'BOARD_UNREADABLE' });

// The items that go in: open, with a date and an ask. Everything the board's own save refuses is damage
// here (a hand-edited or half-written file), never an item quietly left out.
function datedAsks(raw) {
  let list;
  try { list = JSON.parse(raw); } catch { throw damaged('it does not parse'); }
  if (!Array.isArray(list) || list.length === 0) throw damaged('it holds no list of items');
  const ids = new Set(), out = [];
  for (const t of list) {
    const id = isObject(t) ? idText(t.id) : null;
    if (id === null || id === '' || ids.has(id)) throw damaged('an item has no id of its own');
    ids.add(id);
    if (!LANES.includes(t.lane)) throw damaged('an item is in no lane');
    if (!none(t.due) && !isDueDate(t.due)) throw damaged('an item\'s date is not one');
    if (!none(t.ask) && (!isObject(t.ask) || typeof t.ask.what !== 'string' || t.ask.what.trim() === '')) throw damaged('an ask has no words');
    if (t.lane !== 'done' && !none(t.due) && !none(t.ask)) out.push({ uid: uidOf(id), day: t.due.replaceAll('-', ''), title: t.title, where: t.ask.where });
  }
  return out.sort((a, b) => (a.day + a.uid < b.day + b.uid ? -1 : 1));
}

// ---- words ----

const uidOf = id => `${createHash('sha256').update(id).digest('hex').slice(0, 32)}@jarvisos`;
// What an emoji is made with, of the characters that show as nothing: the joiner and the selectors.
const IN_EMOJI = new Set([0x200d, ...Array.from({ length: 16 }, (_, i) => 0xfe00 + i)]);
// One line of plain words; what broke it into lines (any of Unicode's) is a space, and what can't be seen
// goes. '' when nothing in it can be seen.
function plain(s) {
  if (typeof s !== 'string') return '';
  const line = s.toWellFormed().replace(/[\t-\r\u0085\p{Z}]+/gu, ' ');
  if (stripHiddenChars(line).text.trim() === '') return '';
  return stripHiddenChars(line, { keep: IN_EMOJI }).text.replace(/ +/g, ' ').trim();
}
const cut = (s, max) => (s.length <= max ? s : `${cutWhole(s, max - 1).trimEnd()}\u2026`);
const escaped = s => s.replace(/[\\;,]/g, c => `\\${c}`);

// A content line in pieces of 75 octets at the most, each after the first behind a space, and no
// character cut in two.
function folded(line) {
  let out = '', size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > 75) { out += '\r\n '; size = 1; }
    out += ch;
    size += n;
  }
  return out;
}

// DTSTAMP is asked for by the format. Fixed, because the time of asking would make every answer another one.
const entry = ({ uid, day, summary }) => [
  'BEGIN:VEVENT', `UID:${uid}`, 'DTSTAMP:20260101T000000Z', `DTSTART;VALUE=DATE:${day}`, `SUMMARY:${escaped(summary)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT'
];

function eventOf({ uid, day, title, where }) {
  const place = Object.hasOwn(PLACE_WORDS, where ?? '') ? ` (${PLACE_WORDS[where]})` : '';
  return entry({ uid, day, summary: `${cut(plain(title) || NO_TITLE, TITLE_MAX)}${place}` });
}

// `raw`: the board's file as read. The nearest DATES_MAX, then one line for the rest, on the first day left out.
export function datesFeed(raw) {
  const all = datedAsks(raw), more = all.length - DATES_MAX;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JarvisOS//Your dates//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Jarvis',
    ...all.slice(0, DATES_MAX).flatMap(eventOf),
    ...(more > 0 ? entry({ uid: 'more@jarvisos', day: all[DATES_MAX].day, summary: `and ${more} more, in JarvisOS` }) : []),
    'END:VCALENDAR'
  ].map(l => `${folded(l)}\r\n`).join('');
}
