// What the sheet over the page says of a board item that was tapped by its name (orbit/IdName.jsx;
// docs/next/2026-12-25-names-not-numbers.md). Plain functions, checked by
// web/test/orbit-id-names.test.js.
import { PRIORITIES, cardDetail, cardTitle, firstSentence } from './board.js';
import { oneTitle } from './ask-about.js';
import { opening } from './plain-words.js';
import { laneWord } from './id-names.js';
import { isSent } from './live.js';
import { approvalLine } from './question-run.js';

export const LOOKING = 'Looking in the archive…';
export const UNREAD = 'The archive could not be read just now.';
export const GONE = 'It isn\'t on the board or in its archive any more.';
const WORDS_MAX = 220;

// The approval cards that wait behind the sheet. `waits` is the dashboard's own list (live.js, okWaits),
// read every 30 s; `inChat` how many cards the Chat tab under it has open now, or null where that is
// not known (another tab, or the stream is down), and then the list counts for those too. `text` is the line (null: none),
// `to` the tab that has the card.
export function cardsBehind({ waits, inChat }) {
  const left = waits.filter(w => !isSent(w));
  const chat = inChat ?? left.filter(w => w.chat === true).length;
  return { text: approvalLine({ openCard: chat + left.filter(w => w.chat !== true).length }), to: chat > 0 ? 'chat' : 'overview' };
}

// `view`: the chip's own (createNames, get). `here`: the item as the board has it, or null;
// `kept`: the archive's answer for one that is not there, null while it is on its way. `item` is
// the copy the sheet is about, `words` its first sentence, `note` what stands there instead, and
// `can` whether the Board has it to open. `number` is what the text has: a name is today's, and an
// old message may have meant the item by another.
export function nameSheet({ view, here, kept }) {
  const item = here ?? kept?.item ?? null;
  const archived = here === null;
  const number = view.id.slice(0, 8);
  if (item === null) {
    const gone = kept !== null && kept.error !== true;
    return { item: null, archived, number, title: view.title, line: gone ? 'Gone' : view.lane, words: null, note: kept === null ? LOOKING : gone ? GONE : UNREAD, can: !gone };
  }
  const lane = laneWord(item.lane, archived);
  const words = firstSentence(opening(cardDetail(item)), WORDS_MAX);
  return {
    item, archived, number, title: oneTitle(cardTitle(item).text) || '(no text)', line: PRIORITIES.includes(item.priority) ? `${lane} · ${item.priority}` : lane,
    words: words === '' ? null : words, note: words === '' ? 'It has only its title.' : null, can: true
  };
}
