// What waits on the owner's own word (board c7492856; NEXT §164): the asks of kind `word` (a
// C&P, a release, a restart the lead asked for in the chat), whose cards take no answer, and the
// one line at the top of Needs you that joins them with the approval cards and the restart card.
//
// - Only his own words in the chat give the OK. The card's one button opens the chat; nothing
//   here sends, readies or suggests words, and the server takes no answer for such an ask.
// - The line is only as good as the lead's record, so with nothing on it, it says that nothing is
//   recorded, never that nothing waits; and until the board is read it says that it is checking.
//   A board or an answer some minutes old says neither: the line gives the time of the last read.
// Plain functions, checked by web/test/orbit-your-word.test.js.
import { clock } from './page.js';
import { readState } from './awake.js';

const DAY = 86400000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pad = n => String(n).padStart(2, '0');

export const isWord = t => t?.ask?.kind === 'word';
export const NONE_RECORDED = 'Nothing is recorded as waiting on your word.';
export const CHECKING = 'Checking what waits on your word…';
export const NOT_READ = "What waits on your word isn't known: the board couldn't be read.";
// Under the words on the card.
export const SAY_IT = 'It counts only in your own words, in Chat. Nothing on this card approves it.';

// "10:28 AM" today, "10:28 AM yesterday", "10:28 AM on Sun 12-20"; null for no time.
export function askedAt(asked, now) {
  const at = typeof asked === 'string' ? Date.parse(asked) : NaN;
  return Number.isFinite(at) ? timeAt(at, now) : null;
}
function timeAt(at, now) {
  const d = new Date(at), today = new Date(now);
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / DAY);
  return `${clock(at)}${days <= 0 ? '' : days === 1 ? ' yesterday' : ` on ${WEEKDAYS[d.getDay()]} ${pad(d.getMonth() + 1)}-${pad(d.getDate())}`}`;
}

// What the line calls an ask: by the word its `what`, or else its title, begins with. Any other
// one is a go-ahead, so a name is never guessed from the middle of its words. An update of
// JarvisOS and a restart of Jarvis are two things, so each is named in full (NEXT §206).
const NAMES = [[/^c ?& ?ps?\b/i, 'C&P'], [/^release\b/i, 'release'], [/^update (?:the )?jarvis ?os\b/i, 'JarvisOS update'], [/^restart (?:the )?jarvis ?os\b/i, 'JarvisOS restart'], [/^restart jarvis\b/i, 'Jarvis restart'], [/^restart\b/i, 'restart']];
export function wordName(card) {
  for (const text of [card.what, card.title]) for (const [starts, name] of NAMES) if (starts.test(String(text ?? '').trim())) return name;
  return 'go-ahead';
}

// The approval cards that wait: the open one shown at the top, those in the list, or one the
// chat still holds that is not shown yet.
export const approvalsUp = cards => Math.max((cards.openCard ?? 0) + (cards.alerts ?? []).filter(c => c.approval === true).length, cards.stillOpen === true ? 1 : 0);

const joined = parts => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

// When reads that are old ({ name, at }) were last made: "the board was last read 10:28 AM", by
// the oldest of them; null for none.
export function readWords(old, now) {
  if (old.length === 0) return null;
  const names = joined(old.map(r => r.name)), time = timeAt(Math.min(...old.map(r => r.at)), now);
  const verb = old.length === 1 && !old[0].name.endsWith('s') ? 'was' : 'were';
  return { names, time, verb, words: `${names} ${verb} last read ${time}` };
}

// The line: `text`, `none` when nothing is on it, and `to`, where a tap goes, the first one it
// names: { approval: true } for the open approval card above the list, { key } for a card in it,
// or null. `loaded` is whether the board was read, `error` that it could not be, `known` whether
// the dashboard's own answer (the approval cards, the restart card) is there; `boardAt` and
// `knownAt` are when each was last read, and `since` when this page last came back (awake.js). A
// read that is old is said, with its time, in place of "nothing" and beside a count.
export function wordLine(cards, { loaded, known, boardAt, knownAt, error = false, since, now }) {
  const approvals = approvalsUp(cards);
  const restarts = (cards.heals ?? []).filter(c => c.restart === true);
  const words = cards.word ?? [];
  const names = words.map(wordName);
  const parts = [
    ...(approvals > 0 ? [plural(approvals, 'approval card')] : []),
    ...(restarts.length > 0 ? [plural(restarts.length, 'update card')] : []),
    ...[...new Set(names)].map(name => plural(names.filter(n => n === name).length, name))
  ];
  const unread = loaded ? null : error ? NOT_READ : CHECKING;
  const reads = [
    ...(loaded ? [{ name: 'the board', at: boardAt, state: readState(boardAt, { now, since }) }] : []),
    ...(known ? [{ name: 'the approval cards', at: knownAt, state: readState(knownAt, { now, since }) }] : [])
  ];
  const lastRead = readWords(reads.filter(r => r.state === 'old'), now)?.words ?? null;
  const again = reads.some(r => r.state === 'checking');
  if (parts.length === 0) return { text: unread ?? (lastRead ? `What waits on your word isn't known: ${lastRead}.` : known && !again ? NONE_RECORDED : CHECKING), none: true, to: null };
  const times = words.map(c => c.asked).filter(a => Number.isFinite(Date.parse(a ?? ''))).sort((a, b) => Date.parse(a) - Date.parse(b));
  const asked = times.length === 0 ? '' : `, ${words.length > 1 ? 'the first ' : ''}asked ${askedAt(times[0], now)}`;
  const listed = (cards.alerts ?? []).find(c => c.approval === true) ?? restarts[0] ?? words[0] ?? null;
  const beside = unread !== null ? (error ? ". The board couldn't be read" : '. Checking the board…')
    : lastRead ? `. ${lastRead[0].toUpperCase()}${lastRead.slice(1)}, so this may have changed` : again ? '. Checking again…' : '';
  return {
    text: `Waiting on your word: ${joined(parts)}${asked}${beside}`,
    none: false,
    to: cards.openCard === 1 ? { approval: true } : listed && { key: listed.key }
  };
}
