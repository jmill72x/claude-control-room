// Whose turn it is in Chat ("single pane" build 60): the one place that says what may ask for his eye
// there beside the messages. Plain functions, checked by web/test/orbit-story-row.test.js; Chat.jsx
// asks once a draw and hands the answer to both that wait for it.
//
// First what waits for him: an approval card, the answer buttons under Jarvis's message, a question of
// Jarvis's. With one of them neither of the other two is there. Then the question of the day at the end
// of the thread (story-row.js), and only without that the line about a new thing (new-here.js). So the
// two are never there together.
import { CHOICE_AGE_MS, newestSaid } from './chat-choices.js';

// What is code, quoted or an address is no question of his own.
const spoken = text => String(text ?? '').replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ').replace(/^\s*>.*$/gm, ' ').replace(/https?:\/\/\S+/g, ' ');
const ASKS = /[?？]["'”’»)\]*_~]*(?=\s|$)/;

// Whether Jarvis asked him something and he has written nothing since. A question past the age at which
// its buttons go too waits no longer, and a routine's message is no question.
export function asksHim(messages, now) {
  const m = newestSaid(messages);
  if (m === null || m.from !== 'jarvis' || (m.meta?.routine ?? null) !== null || !(now - m.at <= CHOICE_AGE_MS)) return false;
  return ASKS.test(spoken(m.text));
}

// 'card', 'choices', 'question', 'reading', 'story' or 'new'.
//   cardsUp  an approval card, or anything else over the message box; `banner` is bannerFor's
//   choices  choicesUnder's; `lost` its line on a tap that did not go
//   story    storyRow's: null for no row, undefined while the question has not been read on this visit
export function whoseTurn({ cardsUp, banner, choices, lost, messages, now, story }) {
  if (cardsUp || banner.tone === 'waiting') return 'card';
  if (choices !== null || lost !== null) return 'choices';
  if (asksHim(messages, now)) return 'question';
  if (story === undefined) return 'reading';
  return story !== null ? 'story' : 'new';
}
