// "Go through them" (docs/next/2026-12-25-go-through-them.md): a button in one of Jarvis's messages that
// opens the owner's open questions one at a time, over the Chat, and Jarvis's own pick first in each.
// Plain functions, no React and no DOM; checked by web/test/orbit-go-through.test.js.
//
// What holds:
// - The run is "Answer one at a time" with a place picked (question-run.js), the same as from Needs you.
//   The number on the button and the run's own count are both `throughList`'s.
// - Go with it is the button of Jarvis's picks (picks.js): the same row, the same refusals and the same
//   tap, for the one question on the screen. What that list gives no button has none here either.
// - And none where the title, the question or the pick names a commit, a push, a release, a restart, a deletion
//   or money (`namesAStep`). Those are answered by the question's own buttons, which are all there then. It goes
//   by a list of words, and errs to no button; the line the lead reads with every answer says it
//   is an OK for none of them (server/lib/answers.mjs, NOT_AN_OK).
import { joinless } from './answers.js';
import { GO, LEFT_THERE, TYPED_THERE, openPicks, picksView, pickTap, pieces } from './picks.js';
import { PLACES, placeFilter } from './places.js';
import { RUN_MIN, runList } from './question-run.js';

// ---- the button in the message ----

// The questions of a place, for the button's number and for the run alike.
export const throughList = (cards, place, { answers, now }) => runList(cards, { filter: placeFilter(place), answers, now });

// What the button says: `n` is throughList's count, null while the board or his answers are not read
// yet. With fewer than two there is nothing to go through, and it opens Needs you.
export function throughLabel(place, n) {
  if (n !== null && n < RUN_MIN) return 'Open: Needs you';
  const some = n === null ? '' : `${n} `;
  return place === 'here' ? `Open: ${some}questions you can answer here` : `Open: ${some}things waiting ${PLACES.find(p => p.id === place).showing}`;
}

// ---- Jarvis's pick, first ----

const STEPS = [
  // a commit or a push
  'commit', 'c ?(?:&|\\+|and|n) ?p(?![a-z])', 'push', 'merg(?:e|ing)', 'land(?:s|ed|ing)?(?![a-z])',
  // a release
  'releas', 'deploy', 'publish', 'ship(?:s|ped|ping)?(?![a-z])', 'go(?:es|ing)? live', 'roll(?:s|ed|ing)?[ -]?(?:out|back)',
  // a restart
  '(?:re|kick)-?(?:start|boot|launch|load)', 'reset', 'shut(?:s|ting)?(?: [a-z]+){0,3}[ -]?down', 'power(?:s|ed|ing)?[ -](?:off|down|cycl)',
  // a deletion
  'delet', 'remov', 'eras', 'wip(?:e|ing)', 'trash', 'destroy', 'overwrit', 'purg', 'prun', 'discard', 'drop(?!-?down)', 'clear(?:s|ed|ing)? (?:out|the|it|all)(?![a-z])', 'get(?:s|ting)? rid', 'thr[oe]w(?:s|n|ing)?(?: [a-z]+){0,3} (?:away|out)',
  // money
  'spen[dt]', 'pay(?!load)', 'paid', 'buy', 'bought', 'purchas', '(?<!in )order', 'subscri', 'renew', 'cost', 'pric(?:e|ing)', 'fees?(?![a-z])', 'charg', 'invoic', 'dollar', 'money', 'budget'
];
const STEP = new RegExp(`(?<![a-z])(?:(?:un|re|de|auto|pre)-?)?(?:${STEPS.join('|')})|[$\u20ac\u00a3\u00a5] ?[0-9]|[0-9] ?(?:usd|eur|bucks)(?![a-z])`);
// Small letters without accents and without Markdown's marks, one space between words.
const folded = s => String(s ?? '').normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[*_`~]/g, '').replace(/\s+/g, ' ');

// Whether agreeing with the pick could be agreeing to one of those steps. What is asked can stand before
// the choices, in the title, or after the last one's first sentence.
export function namesAStep({ title, lead, pick, what }) {
  const last = pieces(what).at(-1)?.text ?? '';
  const after = last.split(/(?<=[.!?;:]) /).slice(1).join(' ');
  return [title, lead, pick.text, after].some(s => STEP.test(folded(s)));
}

// What is drawn of a question whose pick can be agreed with, or null: its card is then as it always
// was, with every choice under it. `lead` is the question's own words, `text` the pick's, whole,
// and `rest` the other choices, whole too. `off` while its button takes no tap, `line` what is said
// under it, never empty so that nothing moves, and `tap` what it sends: the picks
// list's own (pickTap), null while it sends nothing. `alone` says that the pick's letter is not among
// the card's buttons as well.
export const TYPED_HERE = 'You typed an answer below, so nothing goes from here.';
export const LEFT_HERE = "Another answer didn't go. It is below.";
export function pickFirst(card, { answers, reminders = null, now }) {
  if (!card?.answer) return null;
  const cards = { due: [], decide: [card], word: [] };
  const row = picksView(openPicks(null, [card]), cards, { answers, reminders, now }).rows[0];
  if (row.pick === null || namesAStep({ title: card.title, lead: row.lead, pick: row.pick, what: row.what })) return null;
  const go = row.act?.kind === 'go';
  const held = go ? null : { [TYPED_THERE]: TYPED_HERE, [LEFT_THERE]: LEFT_HERE }[row.say[0]] ?? null;
  if (!go && held === null) return null;
  const { letter, text, of } = row.pick;
  return {
    letter, text, of, lead: row.lead, rest: pieces(row.what).filter(p => p.letter !== letter).map(p => ({ letter: p.letter, text: joinless(p.text) })),
    label: go ? row.act.label : GO, off: !go || row.off, line: held ?? row.say[0] ?? `One tap sends (${letter}) to Jarvis, for this question alone.`, tap: go ? pickTap(row, cards) : null, alone: go
  };
}
// The card with the buttons of its other choices alone, for the box under the pick.
export const withoutPick = (card, letter) => ({ ...card, answer: { ...card.answer, choices: card.answer.choices.filter(c => c.letter !== letter) } });
