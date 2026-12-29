// "Answer here" (single-pane build 52): which choices of a chat message can be buttons under it.
// This file is there twice, letter for letter: server/lib/choice-rule.mjs decides what a tap may
// send, and web/src/lib/orbit/choice-rule.js what the page draws. A server test holds the two
// equal. No imports, so each can stay a plain copy of the other.
//
// A choice is a line that starts with (a), (b), (c) and so on: two to six of them, in order from
// (a). Any doubt means none for the whole message, and the owner types his answer:
// - one choice, more than six, or one out of its turn;
// - a choice in a code block or in a quoted line is no choice, and a code block among them ends it;
// - a choice with no words, or with a character that shows as nothing or is not of our letters;
// - a choice that is only a no or a go-ahead ("Do it", not "Do it Tuesday"), or that starts with a yes, or has
//   no letter and no digit, or a C&P in it in one of its usual spellings (CNP_SAID): he could take the tap for
//   the OK itself. Both go by lists, so an odd wording gets its button.
// A question about a step which needs his own words (a commit, a landing, a restart, a release, a deletion, a
// post, an email, money, access) has its buttons like any other (the owner, 2026-12-27). `namesStep` finds one by a
// list of words, which misses some, and the page then draws a line that a tap is no OK. Neither is what
// keeps such a step safe: choice-note.mjs is, whose line goes to the lead with each tap and says that it is no OK for any of them.

export const LETTERS = 'abcdef';
export const LABEL_MAX = 60;

const MARK = /^ {0,3}(?:[-*+] {1,4})?(?:\*\*|__)?\(([A-Za-z])\)/;
const FENCE = /^ {0,3}(?:(?:[-*+]|[0-9]{1,9}[.)]) {1,4})?(`{3,}|~{3,})(.*)$/;
const FENCE_END = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const QUOTED = /^ {0,3}>/;
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}]/u;
const OTHER_LETTER = /[^\P{L}\p{Script=Latin}]/u;
// The words by which the owner says go ahead: C&P as it is typed and dictated, and the rest.
const CNP = 'c ?(?:&|\\+|and|n) ?p(?![a-z])';
const YES = 'yes|yep|yup|yeah|ok|okay|sure(?!-)';
const GO = 'go[ -]?ahead|go for it|do it|please do|approved?';
const OKS = `${YES}|${GO}`;
// The beginnings of words, but where the end is written out.
const STEPS = [
  'commit', 'push', 'merg', 'land(?!scap|mark|lord)', 'deploy', 'releas', 'ship', 'publish', 'go(?:es|ing)? live', 'roll(?:s|ed|ing)?[ -]?(?:out|back)',
  'restart', 'reboot', 'relaunch', 'reset', 'install', 'updat', 'upgrad',
  'delet', 'remov', 'eras', 'wip(?:e|ing)', 'trash', 'destroy', 'overwrit',
  'kill', 'stop', 'cancel', 'drop(?!-?down)', 'submi(?:t|ss)',
  'text(?:s|ed|ing)? [a-z]', 'messag(?:es?|ed|ing) [a-z]', 'repl(?:y|ies|ied)',
  'post(?!pon|card|er)', 'e-?mail', 'mail', 'send', 'sent(?![a-z])', 'invit', 'cbs(?![a-z])',
  'spen[dt]', 'pay(?!load)', 'paid', 'buy', 'bought', 'purchas', 'subscri',
  'approv', 'allow', 'grant', 'permi(?:t|ssion)', 'revok', 'access', 'account', 'setting', 'passw', 'passkey', 'credential', 'token', 'secret', 'log[ -]?in(?![a-z])', 'sign[ -]?in(?![a-z])', 'shar(?:e|ing)',
  'enabl', 'disabl', '(?:turn|switch)(?:s|es|ed|ing)?(?: [a-z]+){0,3} o(?:n|ff)(?![a-z])',
  // Softer words for go ahead: a wrong hit costs only the line under the buttons.
  `(?:${GO}|go now|let'?s go|do both|(?:sounds|looks) good|lgtm|my ok(?:ay)?)(?![a-z])`,
  CNP
];
const STEP = new RegExp(`(?<![a-z])(?:(?:un|re|de|auto|pre)-?)?(?:${STEPS.join('|')})`);
// A go-ahead as a whole choice, or in front of a comma or a full stop, small words after it or not. A yes says yes whatever follows it.
const BARE = new RegExp(`^(?:(?:please|jarvis)[ ,]+)?(?:(?:${YES})(?![a-z])|(?:(?:i )?(?:${GO})(?: (?:now|please|jarvis|thanks|thank you|it|this|that|them|both|all|the cards?))*(?:$|[,.;:!?])|(?:no|nope|go|don't|do not|(?:i )?(?:allow(?:ed)?|den(?:y|ied)|confirm(?:ed)?|proceed|agreed?)(?: (?:it|this|that|them|both|all))?)$))`);
// A C&P anywhere in a choice, looser than CNP: with dots, dashes or a slash in it, and in full words, either one first.
const AND = '(?:&(?:amp;)?|\\+|and|n|then)', EACH = '(?: (?:it|this|that|them|both|all))?';
const CNP_SAID = new RegExp(`(?<![a-z])(?:${[
  'c[ .,\'"/-]{0,3}(?:&(?:amp;)?|\\+|and|n)[ .,\'"/-]{0,3}ps?',
  'c[ .\'"/-]{0,3}p(?![0-9])', // with nothing between them; not "Plan C, P2"
  `commit[a-z]{0,4}${EACH}[ ,/-]{1,3}(?:${AND}[ ,-]{0,2}){0,2}push[a-z]{0,3}`,
  `commit[a-z]{0,4}${EACH}(?:&(?:amp;)?|\\+)push[a-z]{0,3}`,
  `push[a-z]{0,3}${EACH}(?: ?[,/&+-] ?(?:${AND}[ ,-]{1,2})?| ${AND}[ ,-]{1,2})commit[a-z]{0,4}`
].join('|')})(?![a-z])`);

// Small letters without accents and without Markdown's marks, one space between words, any dash a "-".
const folded = s => s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[*_`~]/g, '').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();

// Whether a whole text is a go-ahead and nothing else: "C&P", "Yes, go ahead.", "c and p 1a2b3c4".
// Any word more, and it is not. The page asks before it sends one as the owner's story.
const ONLY_OKS = new RegExp(`^(?:(?:${OKS}|go|${CNP})(?![a-z])(?: (?:please|jarvis|now|thanks|thank you|both|all|it|this|that|[0-9a-f]{4,40}|[0-9]{1,3})(?![a-z0-9]))*(?: (?:and|then))?(?: |$))+$`);
export const isGoAhead = text => typeof text === 'string' && text.length <= 120 && ONLY_OKS.test(folded(text).replace(/[^\p{L}\p{N}&+]+/gu, ' ').trim());
// A line as it reads, without Markdown's marks.
const plain = s => s.replace(/\[([^[\]]*)\]\([^()\s]*\)/g, '$1').replace(/[*`~]|__/g, '').replace(/\s+/g, ' ');
const trimEnd = s => { let end = s.length; while (end > 0 && ' ,;/'.includes(s[end - 1])) end -= 1; return s.slice(0, end); };

// The choice's words for a button: its first line, without what joins it to the next choice, its
// first LABEL_MAX characters.
function labelOf(line) {
  let s = trimEnd(plain(line).replace(/^[\s:.\u2013\u2014-]+/, ''));
  for (const word of [' or', ' and']) if (s.toLowerCase().endsWith(word)) { s = trimEnd(s.slice(0, -word.length)); break; }
  const all = Array.from(s);
  return all.length > LABEL_MAX ? `${all.slice(0, LABEL_MAX - 1).join('').trimEnd()}\u2026` : s;
}

const sentences = lines => lines.flatMap(line => line.split(/(?<=[.!?:]) +/)).filter(s => s.trim() !== '');
// What asks, and the sentence in front of it ("I can do it now or tonight. When?").
const ASKS = /[?:]["')*_ ]*$/;
const asked = list => list.filter((s, i) => ASKS.test(s) || (i + 1 < list.length && ASKS.test(list[i + 1])));

const NONE = Object.freeze({ choices: Object.freeze([]), step: false });
// The message's choices, [{ letter, label }], or none.
export const choicesOf = text => [...read(text).choices];
// Whether one of its choices, or what asks about them, names a step that needs the owner's own words.
// False for a message with no choices.
export const namesStep = text => read(text).step;

function read(text) {
  if (typeof text !== 'string') return NONE;
  const lines = text.split(/\r\n|[\r\n]/);
  const marks = [];
  const before = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence !== null) {
      const end = FENCE_END.exec(line);
      if (end !== null && end[1][0] === fence[0] && end[1].length >= fence.length) fence = null;
      continue;
    }
    const open = FENCE.exec(line);
    if (open !== null && !(open[1][0] === '`' && open[2].includes('`'))) {
      if (marks.length > 0) return NONE;
      fence = open[1];
      continue;
    }
    if (QUOTED.test(line)) continue;
    // Code in a line that runs on into the next one.
    if (line.split('`').length % 2 === 0) return NONE;
    const mark = MARK.exec(line);
    if (mark !== null) marks.push({ letter: mark[1].toLowerCase(), at: i, from: mark[0].length });
    else if (marks.length === 0) before.push(line);
  }
  if (fence !== null || marks.length < 2 || marks.length > LETTERS.length || marks.some((m, n) => m.letter !== LETTERS[n])) return NONE;

  // Up to the next choice; the last one's words end with its paragraph.
  const last = marks.at(-1).at;
  let end = last + 1;
  while (end < lines.length && lines[end].trim() !== '') end += 1;
  const lead = sentences(before);
  const asks = [...asked(lead), ...lead.slice(-1), ...asked(sentences(lines.slice(end).filter(line => !QUOTED.test(line))))];
  let step = asks.some(s => STEP.test(folded(s)));
  // One more choice inside a line, which would have no button.
  const next = new RegExp(`(?:^|\\s)\\(${'abcdefg'[marks.length]}\\)`, 'i');
  const out = [];
  for (let n = 0; n < marks.length; n++) {
    const { letter, at, from } = marks[n];
    const words = [lines[at].slice(from), ...lines.slice(at + 1, marks[n + 1]?.at ?? end)].join('\n');
    const label = labelOf(lines[at].slice(from));
    if (label === '' || HIDDEN.test(words.replace(/[\n\t]/g, ' ')) || OTHER_LETTER.test(words) || next.test(words)) return NONE;
    // As it reads on the page: without a link's address, and for BARE without the marks around it.
    const low = folded(plain(words));
    const said = folded(label).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (said === '' || CNP_SAID.test(low) || BARE.test(said)) return NONE;
    step ||= STEP.test(low);
    out.push({ letter, label });
  }
  return { choices: out, step };
}
