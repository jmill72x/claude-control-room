// Whose turn it is in Chat ("single pane" build 60): the one place that says what may ask for his eye
// there beside the messages. Plain functions, checked by web/test/orbit-story-row.test.js; Chat.jsx
// asks once a draw and hands the answer to both that wait for it.
//
// First what waits for him: an approval card, the answer buttons under Jarvis's message, a question of
// Jarvis's, the line about cards that refused themselves (RefusedHere.jsx: it stands whatever else does), and
// the line that leads back to an earlier question (still-open.js).
// With one of them neither of the other two is there, but for that last line: two hours old it holds them back no
// more, and stands over the message box beside the one that has its turn. Then the question of the day at the end
// of the thread (story-row.js), and only without that the line about a new thing (new-here.js): never both.
import { CHOICE_AGE_MS, newestSaid } from './chat-choices.js';

// What is code, quoted or an address is no question of his own.
const spoken = text => String(text ?? '').replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ').replace(/^[^\S\n]*>.*$/gm, ' ').replace(/https?:\/\/\S+/g, ' ');
const ASKS = /[?？]["'”’»)\]*_~]*(?=\s|$)/;

// Whether a message of Jarvis's asks something: the one rule for it, still-open.js's too.
export const asks = text => ASKS.test(spoken(text));

// Whether Jarvis asked him something and he has written nothing since. A question past the age at which
// its buttons go too waits no longer, and a routine's message is no question.
export function asksHim(messages, now) {
  const m = newestSaid(messages);
  if (m === null || m.from !== 'jarvis' || (m.meta?.routine ?? null) !== null || !(now - m.at <= CHOICE_AGE_MS)) return false;
  return asks(m.text);
}

// 'card', 'choices', 'question', 'refused', 'open', 'reading', 'story' or 'new'.
//   cardsUp  an approval card, or anything else over the message box; `banner` is bannerFor's
//   choices  choicesUnder's; `lost` its line on a tap that did not go
//   refused  whether the line about refused cards is there, or what it says after a tap
//   open     how an earlier question of Jarvis's that is still open stands ('first', 'beside' or false)
//   story    storyRow's: null for no row, undefined while the question has not been read on this visit
export function whoseTurn({ cardsUp, banner, choices, lost, messages, now, refused = false, open = false, story }) {
  if (cardsUp || banner.tone === 'waiting') return 'card';
  if (choices !== null || lost !== null) return 'choices';
  if (asksHim(messages, now)) return 'question';
  if (refused) return 'refused';
  if (open === 'first') return 'open';
  if (story === undefined) return 'reading';
  return story !== null ? 'story' : 'new';
}
