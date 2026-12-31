// Whether a message of the owner's holds a plain OK, for WHEN it is handed to the lead and nothing else
// (lib/busy-hold.mjs). THESE WORDS NEVER DECIDE WHETHER ANYTHING IS APPROVED. The lead reads the message
// itself, by his own rules, whatever is found here; no other file may ask this one.
//
// Four questions, each answered so that what is unsure goes at once, as it did before anything was held:
//
// - isPlainOk: may it wait for the end of a turn that his own message began? With a C&P: yes, when no
//   sentence that holds one has a limiting word or a question mark. What its other lines say, and how
//   long it is, is nothing against it: it is read as one, so a limit in it is read with its C&P. A yes, a
//   go ahead, an approved or a letter: only when every word of the message is on a short list.
// - mayChangeOne: might such a message change an OK that came shortly before it, and that the lead may be
//   acting on by now? Then it must not wait behind that one.
// - mayBeOk: is this one that such a message might change? One word that could be an OK is enough. (That a
//   message with no OK in it goes at once behind anything of his asks no words: lib/busy-hold.mjs. Nor are
//   the words asked of a tap whose text is the server's own: see tapThatApprovesNothing there.)
// - setsLimit: might any line of it take something back or set a limit ("C&P. Don't publish the ferns")?
//   Then an Allow does not leave it waiting: the lead goes on with the step, and must see the limit.
//   limitsMore is the same for one behind a tap that approves nothing, where which one it names is no limit.
export const PLAIN_OK_MAX = 60;

const plain = text => text.normalize('NFKC').toLowerCase().replace(/[\u2018\u2019]/g, '\'');
const word = list => new RegExp(`(?<![\\p{L}\\p{N}'])(?:${list})(?![\\p{L}\\p{N}']|&)`, 'u');
// "C&P" as he types and dictates it: C&P, C & P, C and P, C n P, CNP. "C&P'd" tells of one, and is none.
const CP = /(?<![\p{L}\p{N}])c\s*(?:&|\+|and|n)\s*p(?!'?[\p{L}\p{N}])/gu;
const AHEAD = /(?<![\p{L}\p{N}])go ahead(?![\p{L}\p{N}])/gu;
const CORE = new Set(['candp', 'goahead', 'yes', 'approved']);
const FILL = new Set(['and', 'all', 'both', 'to', 'please', 'thanks', 'jarvis']);
// A choice's letter alone: b, (b), b). As many letters as a choice has (lib/choice-rule.mjs).
const LETTER = /^\s*\(?[a-f]\)?[.!]?\s*$/;

const LIMITS = 'no|nope|not|don\'?t|never|stop|wait|hold|cancel|except|but|only|just|skip|leave|later|until|till|after|if|unless|without|instead';
const LIMITED = word(LIMITS);
const NO_SIGN = /[?\u{1F44E}\u274C\u{1F6D1}\u270B]/u;

// ---- the sentences ----

// A link is no word of his: only the marks that end it are.
const linkOut = url => { let n = url.length; while (n > 0 && '?!.,;)'.includes(url[n - 1])) n -= 1; return `link${url.slice(n)}`; };
// The lines and sentences, "C&P" written `candp`. Only a full stop, a question mark or an exclamation mark
// parts two in a line: what follows a dash, a comma or "..." still belongs to the C&P in front of it. The
// number of a list's row stays with its row.
function sentences(text) {
  const out = [];
  for (const line of plain(text).replace(/https?:\/\/\S+/g, linkOut).replace(CP, 'candp').split(/[\n\r\u2028\u2029]+/)) {
    let kept = '';
    for (const part of line.split(/(?<=[^.\s][.!?]|[!?])\s+/)) {
      kept = kept === '' ? part : `${kept} ${part}`;
      if (/^\s*\(?\d{1,2}[.)]\s*$/.test(kept)) continue;
      out.push(kept);
      kept = '';
    }
    if (kept.trim() !== '') out.push(kept);
  }
  return out.filter(s => s.trim() !== '');
}
const holdsCp = s => /(?<![\p{L}\p{N}])candp(?![\p{L}\p{N}])/u.test(s);

export function isPlainOk(m) {
  if (typeof m?.text !== 'string') return false;
  const withCp = sentences(m.text).filter(holdsCp);
  if (withCp.length > 0) return withCp.every(s => !LIMITED.test(s) && !NO_SIGN.test(s));
  if (m.text.length > PLAIN_OK_MAX || (m.attachments?.length ?? 0) > 0) return false;
  const text = plain(m.text);
  if (LETTER.test(text)) return true;
  // Only these marks part words. Any other (a question mark, a dash) may turn it round, and stays in its word.
  const words = text.replace(AHEAD, ' goahead ').split(/[\s,.;:()&#!]+/).filter(Boolean);
  return words.some(w => CORE.has(w)) && words.every(w => CORE.has(w) || FILL.has(w) || /^\d{1,2}$/.test(w));
}

// ---- behind another OK ----

// How a line that takes something back may begin, behind any "and", "oh" or "please".
const LEAVES_OUT = 'exclud\\p{L}+|minus|apart\\s+from|other\\s+than';
const TAKES_BACK = new RegExp(`^(?:${LIMITS}|${LEAVES_OUT}|i mean|actually|undo|revert|scratch|never ?mind|sorry|forget|drop|on second thought|i changed my mind)(?![\\p{L}\\p{N}'])`, 'u');
const LEAD_IN = /^(?:[^\p{L}\p{N}]+|\d{1,2}(?=[.)\s])|(?:and|also|then|or|so|oh|ok|okay|well|hey|hm+|um+|uh+|yes|yeah|please|thanks|maybe|jarvis)(?![\p{L}\p{N}']))/u;
// Behind a comma or a dash only what is an order: "that was great, leave the hedge". "I don't really need
// it" is none.
const ORDERS = /^(?:leave|skip|hold|cancel|stop|wait|undo|revert|forget|drop|don'?t(?! (?:really|need|know|think|like|care|mind|get|see|understand|have)(?![\p{L}\p{N}])))(?![\p{L}\p{N}'])/u;
const strip = s => { let at = s; for (let cut = LEAD_IN.exec(at); cut !== null; cut = LEAD_IN.exec(at)) at = at.slice(cut[0].length); return at; };
const begins = s => TAKES_BACK.test(strip(s)) || s.split(/[,;:()\u2013\u2014]|\s-+\s/).slice(1).some(p => ORDERS.test(strip(p)));
// The same in the middle of a sentence, when it is plainly about a landing: "the first should not land".
const UNDOES = word('undo|revert|roll (?:it|that|this) back|take (?:it|that|this) back|changed my mind|second thoughts?');
const HOLDS_BACK = word('don\'?t|do not|shouldn\'?t|should not|mustn\'?t|must not|stop|wait|hold|cancel|skip|leave|except|only|until|unless|before');
const LANDING = word('land|landed|landing|merged?|merging|commit|committed|committing|ship|shipped|shipping|deploy|deployed|publish|published');
// The C&P's own sentence says which one, or only speaks of a C&P. (A number of times or minutes is no choice.)
const TIMES = /(?<!\d)\d{1,4}(?:st|nd|rd|th)?\s*(?:x|times?|min|mins|minutes?|hours?|hrs?|days?|am|pm)(?![\p{L}\p{N}])/gu;
const WHICH = word('ones?|two|three|four|five|six|seven|eight|nine|ten|first|second|third|last|former|latter|rest|others?|half');
// "Whatever is ready" and the like right behind a C&P mean all of it, so they change no earlier one. Only where
// the phrase ends there: "whatever is ready for the ferns", "whatever is ready now in the garden" and "whatever
// is ready and tested" name some. A count ("all eight") is none of these, since it may be fewer than an earlier
// "all" let go.
const NOW_READY = '(?:\'s|\\s+is|\\s+are)\\s+(?:ready(?:\\s+to\\s+(?:go|land))?|waiting(?:\\s+(?:for|on)\\s+me)?|staged|there)';
const YOU_HAVE = '\\s+you(?:\'ve(?:\\s+got)?|\\s+have(?:\\s+got)?|\\s+got)(?:\\s+(?:ready|waiting|staged))?';
const END = '(?![\\p{L}\\p{N}\'])';
const NO_PART = `(?!(?:[\\s,]+(?:and|also|then|now|too|again|please)${END})*[\\s,]*(?:in|for|from|about|on)${END})`;
const WHOLE = new RegExp(`candp\\s+(?:${[
  `(?:whatever|what|anything)(?:${NOW_READY}|${YOU_HAVE}|\\s+there\\s+is)`, `anything\\s+that${NOW_READY}`, 'whatever',
  'the\\s+(?:whole\\s+)?lot', 'the\\s+whole\\s+(?:thing|batch|bunch|list)', '\'?em(?:\\s+all)?',
  '(?:every|each)(?:\\s+single)?\\s+one(?:\\s+of\\s+(?:them|these|those))?', 'each\\s+of\\s+(?:them|these|those)',
  'all(?:\\s+of)?\\s+(?:the|your)\\s+(?:ready\\s+ones|ones\\s+(?:that\\s+are\\s+)?ready)'
].join('|')})(?=\\s*(?:$|[.!]|,${NO_PART}|(?:too|again|now|please)${END}${NO_PART}|(?:thanks|thank|yes|jarvis)${END}|and${END}${NO_PART}(?!\\s+(?:\\p{L}+ed|is|are|has|have|green|safe|small|good|done|ok|okay)${END})))`, 'gu');
const saysAll = s => s.replace(WHOLE, 'candp all');
const GOES_ON = /candp\s*(?:$|[.,!]|(?:all|everything|both|it|them|this|that|these|those|and|too|again|now|please|thanks|thank|yes|jarvis)(?![\p{L}\p{N}']))/u;
const SPEAKS_OF = /(?:^|[^\p{L}\p{N}'])(?:(?:the|an?|your|my|this|that|every|to|you|i|we|did|of|about|with|for|on|by|from|\p{L}+n'?t)\s+candp|\p{L}+\s*:\s*candp)/u;
const ASKS = /^[^\p{L}\p{N}]*(?:why|how|what|when|where|who|which|did|does|do|is|are|was|were|has|have|should|could|can|would|will)(?![\p{L}\p{N}'])/u;
const MEANS = word('i mean');
function changes(said) {
  const s = saysAll(said);
  return MEANS.test(s) || /\d/.test(s.replace(TIMES, ' ')) || WHICH.test(s) || s.split(/(?=candp)/).some(p => p.startsWith('candp') && !GOES_ON.test(p)) || SPEAKS_OF.test(s) || ASKS.test(s);
}

// A picture or a file may show what its message's words don't say; a voice note's sound is its words.
const showsMore = m => (m.attachments ?? []).some(a => typeof a?.type !== 'string' || !a.type.startsWith('audio/'));
// Asked of a message that isPlainOk is true of. A limit in the C&P's own sentence counts in any words ("C&P all,
// excluding the ferns"). In another line it does only as a take-back, since he writes much else there; but beside
// the words that saysAll knows ("whatever is ready") in any words too, as those used to change one by themselves.
export function mayChangeOne(m) {
  const all = sentences(m.text);
  if (!all.some(holdsCp)) return LETTER.test(plain(m.text)) || /\d/.test(m.text);
  if (showsMore(m)) return true;
  if (all.some(s => saysAll(s) !== s) && all.some(limits)) return true;
  return all.some(s => begins(s) || (holdsCp(s) ? changes(s) || limits(s) : UNDOES.test(s) || (HOLDS_BACK.test(s) && LANDING.test(s))));
}

// ---- behind an Allow ----

// Words that may take back or limit, wherever they stand in a line. Wide on purpose: one too many only
// means that the message goes when it went before.
const MAY_LIMIT = word(`\\p{L}+n't|cannot|cant|wont|shouldnt|doesnt|isnt|arent|didnt|wouldnt|havent|nothing|none|neither|nor|avoid|${LEAVES_OUT}|drop|forget|scratch|never ?mind|actually|rather|yet|sorry|tomorrow|tonight|first|(?<!at )once|pause|delay|remove|hang on`);
// "Keep the ferns back". (Two looks, so that a long text of nothing but "keep" stays quick.)
const KEEP = word('keep'), BACK = word('back');
// Thumbs down, a cross (three kinds), a stop sign, a raised hand, no entry (two), pause.
const NO_HAND = /[\u{1F44E}\u274C\u2717\u2716\u{1F6D1}\u270B\u{1F6AB}\u26D4\u23F8]/u;
// Asked of a message that isPlainOk is true of. What only says which ("C&P 2") is no limit. A photo or a file may
// hold one.
const limits = s => LIMITED.test(s) || begins(s) || UNDOES.test(s) || HOLDS_BACK.test(s) || MAY_LIMIT.test(s) || (KEEP.test(s) && BACK.test(s)) || NO_HAND.test(s);
export const setsLimit = m => showsMore(m) || sentences(m.text).some(limits);

// ---- behind a tap that approves nothing ----

// The same, but that "first" in the C&P's own sentence only says which one ("C&P the first"): there is no
// earlier OK that it could change. Asked of a message that isPlainOk is true of.
const FIRST = /(?<![\p{L}\p{N}'])first(?![\p{L}\p{N}'])/gu;
export const limitsMore = m => showsMore(m) || sentences(m.text).some(s => limits(holdsCp(s) ? s.replace(FIRST, ' ') : s));

const MAYBE = /(?<![\p{L}\p{N}])(?:yes|yep|yeah|yup|ok|okay|sure|approved?|land|merge|ship|go ahead|go for it|do (?:it|that|both|all))(?![\p{L}\p{N}])|\u{1F44D}|\u{1F44C}|\u2705/u;
const NUMBERS = /^[\s\d,.&#]*\d[\s\d,.&#]*(?:and[\s\d,.&#]+)*$/;
export function mayBeOk(m) {
  if (typeof m?.text !== 'string') return false;
  const text = plain(m.text);
  return LETTER.test(text) || text.search(CP) !== -1 || MAYBE.test(text) || (text.length <= PLAIN_OK_MAX && NUMBERS.test(text));
}
