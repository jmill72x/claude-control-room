// "Still open" (docs/readme/still-open.md): a question of Jarvis's that later messages pushed out of sight
// in Chat, and the row above the composer that leads back to it. Plain
// functions, no React and no DOM; checked by web/test/orbit-still-open.test.js. Drawn by orbit/StillOpen.jsx.
//
// - What asks: a message of Jarvis's, not a routine's, with a sentence that ends in a question mark (`asks` in chat-turn.js,
//   which also says whether his last message does), or with choices that get answer buttons. A status with one in it counts too: the cross is for that.
// - The row never shows words of the message. He answers what he reads there, and a short row can leave out who said it, or
//   what else was asked.
// - It is open while he has written nothing in Chat since. A tap elsewhere that comes into the thread as
//   his message (an answer on a card, Ask me again), or one from a Shortcut, is no answer to it, nor is one he wrote before it.
// - The line only goes there: nothing here answers, sends or readies words.
import { CHOICE_AGE_MS, newestSaid } from './chat-choices.js';
import { asks } from './chat-turn.js';
import { choicesOf } from './choice-rule.js';
import { FROM_CHAT, dayOf } from './new-here.js';
import { readState } from './awake.js';
import { clock } from './page.js';
import { waits } from './waiting.js';
import { askedAt, isWord } from './your-word.js';

// THE ONE SWITCH: false, and a build of the page, and there is no such line.
export const STILL_OPEN_ON = true;
export const STILL_OPEN_KEY = 'jos-still-open';
// So long it keeps the question of the day and the line about a new thing waiting; after that it stands beside them.
export const HOLDS_MS = 2 * 60 * 60e3;

// ---- which message ----

// Whether he wrote it in Chat, for Jarvis: typed, spoken, or a tap on a choice. What a button elsewhere
// put into the thread is none (`plain`: In plain words on a board item), nor is what a Shortcut sent (a shared photo): he may not have seen the question.
const wrote = m => (m.meta?.shortcut ?? null) === null && (m.meta?.plain ?? null) === null && (m.meta?.about ?? null) === null && (m.meta?.finding ?? null) === null && ((m.meta?.ref ?? null) === null || FROM_CHAT.has(m.meta.ref.type));

// When he tapped Send: a question that crossed with it came after. With no time known, after all that is there.
const sentAt = ({ meta }) => [meta?.composedAt, meta?.tappedAt].find(Number.isFinite) ?? Infinity;

// The newest question he has written nothing since: { id, at }, or null for none. Null too when it is what
// either of them said last: then it stands at the end of the thread, with its buttons if it has some.
export function openAsk(messages) {
  let since = -Infinity; // when he wrote what came after
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.kind !== 'chat') continue;
    if (m.from === 'jeff') { if (wrote(m)) since = Math.max(since, sentAt(m)); continue; }
    if (m.from !== 'jarvis' || (m.meta?.routine ?? null) !== null) continue;
    if (since >= m.at) return null;
    if (asks(m.text) || choicesOf(m.text).length > 0) return newestSaid(messages) === m ? null : { id: m.id, at: m.at };
  }
  return null;
}

// Whether its line stands: not past the age at which its buttons would go too, and not closed on this device.
export const stands = (ask, { now, closed = null }) => STILL_OPEN_ON && ask !== null && now - ask.at <= CHOICE_AGE_MS && ask.id !== closed;

// How it stands: 'first', before the question of the day and the new thing; 'beside' them once it has held them back
// for HOLDS_MS; false for not at all. And whether it is drawn on this turn (chat-turn.js).
export const standing = (ask, at) => (!stands(ask, at) ? false : at.now - ask.at <= HOLDS_MS ? 'first' : 'beside');
const LATER = ['reading', 'story', 'new'];
export const drawnOn = (turn, up) => turn === 'open' || (up === 'beside' && LATER.includes(turn));

// The one id this device keeps, checked.
export const parseClosed = raw => (typeof raw === 'string' && /^m_[a-z0-9]{6,24}$/.test(raw) ? raw : null);

// ---- under it: what waits on his own word (your-word.js) ----

// { n, first }: how many asks on the board only his own words can settle, and when the first was asked (a
// time, or null). Null for none, and for a board that was not read just now.
export function wordsWaiting({ todos, loaded, readAt, since, now }) {
  if (!loaded || readState(readAt, { now, since }) !== 'ok') return null;
  const own = todos.filter(t => waits(t) && isWord(t));
  const times = own.map(t => Date.parse(t.ask.asked ?? '')).filter(Number.isFinite);
  return own.length === 0 ? null : { n: own.length, first: times.length > 0 ? Math.min(...times) : null };
}

// ---- its words ----

export const SHOW = 'Show';
export const CLOSE = 'Close this line';
export const askLine = (ask, now) => `Jarvis asked something at ${askedAt(new Date(ask.at).toISOString(), now)}.`;
// The day alone, or the time of one from today: the row has two short lines on a phone.
const sinceWhen = (at, now) => { const d = new Date(at); return dayOf(at) === dayOf(now) ? clock(at) : `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function wordsLine(words, now) {
  return `${words.n} ${words.n === 1 ? 'ask' : 'asks'} on the board ${words.n === 1 ? 'waits' : 'wait'} on your word${words.first === null ? '' : `, since ${sinceWhen(words.first, now)}`}.`;
}
