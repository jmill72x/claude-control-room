// What came of each answer (board 0e9c1b7d): the folded line under Needs you, "Your answers · 6
// this week". Once Jarvis takes a question off, its card goes and the answer's trace with it;
// this keeps the last seven days in sight. The server joins his replies and reads where each
// question stands from the board as it is now (server/lib/answers.mjs, outcomes); this file
// words it. Nobody stores when a question was taken off, so the page never says one. Plain
// functions, checked by web/test/orbit-outcomes.test.js; Outcomes.jsx draws them.
import { answeredAt, cleanAnswer, tapWord } from './answers.js';
import { DROP, DROPPED_SAID } from './drop-it.js';
import { repliedLine, replyView } from './reply.js';
import { cardTitle } from './board.js';
import { isWord } from './your-word.js';

const STATUS = {
  waiting: 'Waiting for Jarvis',
  replied: 'Jarvis replied',
  done: 'Done',
  off: 'Off your list',
  new: 'Asks again'
};
const ON = new Set(['board', 'archive']);

// GET /api/answers's `outcomes`, checked field by field, or null for a server from before it.
export function cleanOutcomes(raw) {
  if (raw === null || typeof raw !== 'object' || !Array.isArray(raw.list) || !Number.isSafeInteger(raw.count) || raw.count < 0) return null;
  const list = [];
  for (const o of raw.list) {
    const a = cleanAnswer(o);
    if (!a || a.id === null || o.status === 'replied' || !Object.hasOwn(STATUS, o.status)) continue;
    list.push({ ...a, status: o.status, on: ON.has(o.on) ? o.on : null, since: o.since === true, was: o.was ?? null });
  }
  const count = Math.max(raw.count, list.length);
  const here = list.filter(o => o.choice === DROP).length; // all there is to go by with an older server
  return { count, dropped: Number.isSafeInteger(raw.dropped) && raw.dropped >= here && raw.dropped <= count ? raw.dropped : here, list };
}

// A question he dropped is in the list, and in no count of answers.
const lineOf = ({ count, dropped }) => (dropped === count ? `Questions you dropped · ${count} this week`
  : `Your answers · ${count - dropped} this week${dropped > 0 ? ` · ${dropped} dropped` : ''}`);

// The same while the week's card counts his answers (week.js): no second figure for nearly the same days.
// The card counts none that he dropped, so that one stays.
const bareOf = got => (got.dropped === got.count ? lineOf(got) : `Your answers this week${got.dropped > 0 ? ` · ${got.dropped} dropped` : ''}`);

// What a row says when it is open, under his own words.
// `word`: the item now waits for his own words in the chat (your-word.js), so no card of it takes an answer.
function noteOf(o, away, word) {
  if (o.choice === DROP && !(word && o.status !== 'done')) {
    if (o.status === 'waiting') return 'Its card is in Needs you until Jarvis takes the question off. To answer it after all, use the button on the card.';
    if (o.status === 'off') return o.on === null ? 'The item is no longer on the board.' : 'The item is still open on the board. To get the question back, tell Jarvis in the Chat tab to ask it again.';
  }
  if (word && (o.status === 'new' || o.status === 'waiting')) return `${o.reply ? '' : 'Jarvis wrote no reply to this answer. '}The item now waits for your own words, in Chat.`;
  if (o.status === 'waiting' && away) return `${o.reply ? '' : 'No reply yet. '}You put the question off, so its card comes back that morning.`;
  if (o.status === 'waiting') return o.reply ? 'The question is still on its card in Needs you. If he asks you something, reply in the Chat tab or tap Answer again on the card.' : 'No reply yet. The question is still on its card in Needs you.';
  const none = o.reply ? '' : 'Jarvis wrote no reply to this answer. ';
  if (o.status === 'done') return `${none}${o.on === 'archive' ? 'The item is finished, and in the board\'s archive now.' : 'The item is finished.'}`;
  if (o.status === 'off') return `${none}${o.on === null ? 'The item is no longer on the board.' : 'The item is still open on the board, and asks you nothing now.'}`;
  return `${none}Its question has new words, or another took its place. ${o.since ? 'You answered that one too.' : away ? 'You put that one off.' : 'It is on its card in Needs you.'}`;
}

// The folded line and its rows: null with a server from before this, or with no answers.
// `state` is the answer desk's, `todos` the board as this page has it (an item's title),
// `away` the ids put off now.
export function outcomesView(state, todos, away, now) {
  const got = state?.can === true ? cleanOutcomes(state.outcomes ?? null) : null;
  if (got === null || got.count === 0) return null;
  const byId = new Map((Array.isArray(todos) ? todos : []).filter(Boolean).map(t => [t.id, t]));
  return {
    line: lineOf(got), bare: bareOf(got),
    more: got.count > got.list.length ? `The newest ${got.list.length} are listed.` : null,
    rows: got.list.map(o => {
      const item = byId.get(o.item) ?? null;
      const known = item ?? (o.was !== null && typeof o.was === 'object' ? o.was : null);
      const tap = o.choice === DROP ? null : tapWord(o.choice); // its line says "Dropped 3:10 PM"
      return {
        id: o.id, item: o.item, title: (known && cardTitle(known).text) || 'An item that left the board',
        // Not "waiting" once he has replied: the reply may be a question.
        status: o.status === 'waiting' && o.reply ? 'replied' : o.status,
        word: STATUS[o.status === 'waiting' && o.reply ? 'replied' : o.status],
        said: o.choice === DROP ? DROPPED_SAID : [tap, o.text].filter(Boolean).join(': ') || null, tap, words: o.text,
        when: `${answeredAt(o, now)}${o.reply ? `. ${repliedLine(o.reply, now)}` : ''}`,
        reply: replyView(o.reply, now), note: noteOf(o, away.includes(o.item), isWord(item) && item.lane !== 'done'), open: item !== null,
        // The archive's copy has its own address (page.js, routeHash).
        archived: item === null && o.on === 'archive'
      };
    })
  };
}
