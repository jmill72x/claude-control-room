// Whether a message of the owner's holds a plain OK, for WHEN it is handed to the lead and nothing else
// (lib/busy-hold.mjs). THESE WORDS NEVER DECIDE WHETHER ANYTHING IS APPROVED. The lead reads the message
// itself, by his own rules, whatever is found here; no other file may ask this one.
//
// Six questions, each answered so that what is unsure goes at once, as it did before anything was held:
//
// - isPlainOk: may it wait for the end of a turn that his own message began? With a C&P: yes, when no
//   sentence that holds one has a limiting word or a question mark. What its other lines say, and how
//   long it is, is nothing against it: it is read as one, so a limit in it is read with its C&P. A yes, a
//   go ahead, a "do it", an approved or a letter: only when every word of the message is on a short list.
// - stepOf: does it ask for one step, in so few and so plain words that they can hold nothing else ("restart it",
//   "and restart the pump")? A landing, a sending, a start, an install, or work like running the tests.
// - mayChangeStep: might such a step change what an earlier message of his let start, and not only come on top?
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
const AHEAD = /(?<![\p{L}\p{N}'])(?:go ahead|go for it|do (?:it|that|both|all)|please do|(?:sounds|looks) good)(?![\p{L}\p{N}'])/gu;
const YES = ['yes', 'yep', 'yeah', 'yup', 'sure'];
const CORE = new Set(['candp', 'goahead', 'approved', 'ok', 'okay', ...YES]);
const FILL = new Set(['and', 'all', 'both', 'to', 'please', 'thanks', 'great', 'perfect', 'jarvis']);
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
const LEAVES_OUT = 'exclud\\p{L}+|ignor\\p{L}+|omit\\p{L}*|minus|besides|apart\\s+from|aside\\s+from|other\\s+than';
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
// "Do that" says which one, too, and "ok both" after "yes to all" would be fewer. "Yes to both" only answers two
// questions, so it waits.
const POINTS = word('do (?:that|all)'), BOTH = word('both'), OK_OR_DO = word('ok|okay|do');
const points = s => POINTS.test(s) || (BOTH.test(s) && OK_OR_DO.test(s));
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
  if (!all.some(holdsCp)) return LETTER.test(plain(m.text)) || /\d/.test(m.text) || points(plain(m.text));
  if (showsMore(m)) return true;
  if (all.some(s => saysAll(s) !== s) && all.some(limits)) return true;
  return all.some(s => begins(s) || (holdsCp(s) ? changes(s) || limits(s) : UNDOES.test(s) || (HOLDS_BACK.test(s) && LANDING.test(s))));
}

// ---- behind an Allow ----

// Words that may take back or limit, wherever they stand in a line. Wide on purpose: one too many only
// means that the message goes when it went before. ("At once" is no limit; "do that once the ferns are in" is.)
const MAY_LIMIT = word(`\\p{L}+n't|cannot|cant|wont|shouldnt|doesnt|isnt|arent|didnt|wouldnt|havent|nothing|none|neither|nor|avoid|${LEAVES_OUT}|drop|forget|scratch|never ?mind|actually|rather|yet|sorry|tomorrow|tonight|first|(?<!(?<![\\p{L}\\p{N}'])at )once|pause|delay|remove|hang on`);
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

const maybe = more => new RegExp(`(?<![\\p{L}\\p{N}])(?:yes|yep|yeah|yup|ok|okay|sure|approved?|go ahead|go for it|do (?:it|that|both|all)|${more})(?![\\p{L}\\p{N}])|\\u{1F44D}|\\u{1F44C}|\\u2705`, 'u');
const MAYBE = maybe('land|merge|ship');
const NUMBERS = /^[\s\d,.&#]*\d[\s\d,.&#]*(?:and[\s\d,.&#]+)*$/;
export function mayBeOk(m) {
  if (typeof m?.text !== 'string') return false;
  const text = plain(m.text);
  return LETTER.test(text) || text.search(CP) !== -1 || MAYBE.test(text) || (text.length <= PLAIN_OK_MAX && NUMBERS.test(text)) || isPlainOk(m);
}

// ---- one step, asked for in plain words ----

// What the verbs of a landing, a sending, a start and an install do. A verb with two may be either, so it is
// never taken for something else than one of them. An empty list: work ("run the tests", "update the notes") that
// may be wanted as a part of whatever runs. A verb that is not here ("stop", "remove", "use", "change") asks for
// no step.
const VERBS = {
  land: ['land'], merge: ['land'], commit: ['land'], push: ['land', 'send'], ship: ['land', 'send'], deploy: ['land', 'start'], publish: ['land', 'send'],
  send: ['send'], post: ['send'], submit: ['send'], restart: ['start'], reboot: ['start'], relaunch: ['start'], start: ['start'], launch: ['start', 'send'],
  install: ['install'], upgrade: ['install'], update: [], run: [], rerun: [], build: []
};
// Any form of one, for what an earlier message or the lead's question names. Wider than VERBS, since here one
// too many only means that a message goes when it went before.
const FORMS = Object.entries({
  land: 'land(?:s|ed|ing)?', merge: 'merg(?:es?|ed|ing)', commit: 'commit(?:s|ted|ting)?', push: 'push(?:es|ed|ing)?', ship: 'ship(?:s|ped|ping)?|releas(?:es?|ed|ing)',
  deploy: 'deploy(?:s|ed|ing)?', publish: 'publish(?:es|ed|ing)?', send: 'send(?:s|ing)?|sent|e?-?mail(?:s|ed|ing)?|forward(?:s|ed|ing)?|shar(?:es?|ed|ing)',
  post: 'post(?:s|ed|ing)?', submit: 'submit(?:s|ted|ting)?', restart: 're-?start(?:s|ed|ing)?|bounc(?:es?|ed|ing)|reload(?:s|ed|ing)?|cycl(?:es?|ed|ing)',
  reboot: 'reboot(?:s|ed|ing)?', relaunch: 'relaunch(?:es|ed|ing)?', start: 'start(?:s|ed|ing)?', launch: 'launch(?:es|ed|ing)?', install: '(?:re-?)?install(?:s|ed|ing)?',
  upgrade: 'upgrad(?:es?|ed|ing)', update: 'updat(?:es?|ed|ing)', run: 'run(?:s|ning)?|ran', rerun: 're-?run(?:s|ning)?', build: 'build(?:s|ing)?|built'
}).map(([verb, forms]) => [word(forms), verb]);
const withCp = text => plain(text).replace(CP, 'candp');
const verbsIn = text => { const t = withCp(text); return [...FORMS.filter(([re]) => re.test(t)).map(([, verb]) => verb), ...(holdsCp(t) ? ['land'] : [])]; };
// What else an earlier message may ask for that a step can turn round: other words for a sending, and the opposites
// of a start and an install. Never asked of the lead's question: one about a stop is no offer to start.
const TURNED = Object.entries({
  send: 'repl(?:y|ies|ied|ying)|respond(?:s|ed|ing)?|text(?:s|ed|ing)?|messag(?:es?|ed|ing)|tell(?:s|ing)?|told',
  start: 'stop(?:s|ped|ping)?|kill(?:s|ed|ing)?|shut(?:s|ting)?|(?:tak(?:es?|ing|en)|took)(?:\\s+\\S+){0,6}?\\s+down', install: 'uninstall(?:s|ed|ing)?'
}).map(([kind, forms]) => [word(forms), kind]);
const kindsIn = text => [...verbsIn(text).flatMap(v => VERBS[v]), ...TURNED.filter(([re]) => re.test(plain(text))).map(([, kind]) => kind)];

const ADDS = new Set(['and', 'also', 'plus']);
const ANSWERS = new Set(['goahead', ...YES]);
const LEADS = new Set([...ADDS, ...ANSWERS, 'then', 'now', 'ok', 'okay', 'please', 'thanks', 'great', 'perfect', 'jarvis', ',']);
// How far he is, in front of the step ("updated and restart"). Such a word changes nothing; what follows it with an
// "and" does not come on top of anything.
const STATUS = /^(?:done|ready|(?:updat|finish|fix|mend|sav|test|check|clean|water)(?:ed|ing))$/;
const TAILS = new Set(['now', 'please', 'too', 'also', 'aswell', 'again', 'thanks', 'thankyou', 'jarvis', ',']);
const THEM = new Set(['it', 'them', 'that', 'this', 'these', 'those', 'both', 'all', 'everything']);
const THE = new Set(['the', 'my', 'your', 'our', 'that', 'this', 'these', 'those', 'both', 'all']);
export const STEP_NAME_MAX = 5;
// Words that a thing's name does not have here: where, when, how, to whom and which of several.
const NO_NAME = new Set(('the a an my your our and or nor then so than as while when whenever once before during since till to in on at for from with by of into onto over under back off out up down about around through per via like '
  + 'it them me him her us you i we they he she is are was be been has have had do does did can could should would will may must '
  + 'today soon early earlier monday tuesday wednesday thursday friday saturday sunday morning noon afternoon evening night midnight week weekend month hour minute minutes hours '
  + 'one ones right wrong correct proper real actual same different new newer newest old older oldest latest previous current original second third last other others rest half some any more less fewer most again '
  + 'alone solo beforehand prior ahead next stay stays waits holding skipping leaving pending fail fails failed broke broken bad insted tmr tmrw').split(' '));
// "Quietly", but not "the weekly list".
const HOW = /(?<!^(?:dai|week|month|year))ly$/;

// The one step that a message asks for, or null when it is no such message: { verb, kinds, names, adds, answers }.
// Short, in one sentence beside which stand only words of yes and thanks, with no limit anywhere and no question:
// a verb of VERBS, and behind it nothing, "it" and the like (`names` is empty), or "the" with a few words that say
// which thing. `adds`: he says that it comes on top ("and restart the pump", "restart the pump too"). `answers`:
// it begins as a yes.
export function stepOf(m) {
  if (typeof m?.text !== 'string' || m.text.length > PLAIN_OK_MAX || (m.attachments?.length ?? 0) > 0) return null;
  const all = sentences(m.text.trim());
  // (A C&P, a question mark and a sign are in no list below, so they end it there.)
  if (all.some(limits)) return null;
  let step = null, answers = false;
  for (const s of all) {
    const words = s.replace(AHEAD, ' goahead ').replace(/(?<![\p{L}\p{N}])as well(?![\p{L}\p{N}])/gu, 'aswell').replace(/(?<![\p{L}\p{N}])thank you(?![\p{L}\p{N}])/gu, 'thankyou')
      .replace(/[.!]+\s*$/, '').replace(/,/g, ' , ').split(/\s+/).filter(Boolean);
    let at = 0;
    while (at < words.length && (LEADS.has(words[at]) || STATUS.test(words[at]))) at += 1;
    const lead = words.slice(0, at), rest = words.slice(at + 1), tail = [];
    if (step === null) answers ||= lead.some(w => ANSWERS.has(w));
    if (at === words.length) continue;
    if (step !== null || !Object.hasOwn(VERBS, words[at])) return null;
    while (rest.length > 0 && TAILS.has(rest.at(-1))) tail.push(rest.pop());
    // "Start again" may mean: scrap that.
    if (words[at] === 'start' && tail.includes('again')) return null;
    if (rest.length > 1 || !rest.every(w => THEM.has(w))) {
      if (!THE.has(rest[0])) return null;
      while (THE.has(rest[0])) rest.shift();
      if (rest.length < 1 || rest.length > STEP_NAME_MAX || !rest.every(w => /^\p{L}[\p{L}'-]*$/u.test(w) && !NO_NAME.has(w) && !HOW.test(w))) return null;
    } else rest.length = 0;
    // ("Go ahead and restart it", "updated, and restart it": that "and" adds nothing.)
    const before = i => lead.slice(0, i).findLast(w => w !== ',') ?? '';
    const adds = lead.some((w, i) => ADDS.has(w) && before(i) !== 'goahead' && !STATUS.test(before(i))) || tail.some(w => w === 'too' || w === 'also' || w === 'aswell');
    step = { verb: words[at], kinds: VERBS[words[at]], names: rest, adds, answers };
  }
  return step;
}

const questionsIn = text => (typeof text === 'string' ? sentences(text).filter(s => s.includes('?')) : []);
export const asksAnything = text => questionsIn(text).length > 0;
// The lead's own words: no quoted line (nor the lines that go on from it), no code, and nothing between quotation
// marks. One that is never closed goes to the end.
const ownWords = text => text.replace(/^[ \t]*(?:[-*][ \t]+)?>.*(?:\n[ \t]*\S.*)*/gm, ' quoted ').replace(/`[^`]*(?:`|$)|"[^"]*(?:"|$)|\u201C[^\u201D]*(?:\u201D|$)|(?<![\p{L}\p{N}])['\u2018](?:[^'\u2019\n]|(?<=\p{L})['\u2019](?=\p{L}))*['\u2019]/gu, ' quoted ');
// A question that offers a step, by its first words, with the step's verb right behind them. "Did you want me to
// land the ferns?" and "when did you last restart it?" offer none: he may ask them while he does another thing.
const OFFERS = /^[^\p{L}\p{N}]*(?:(?:and|also|so|then|now|ok|okay|done|landed|fine|good|great)[^\p{L}\p{N}]+)*(?:(?:is\s+it\s+)?ok(?:ay)?\s+to|shall\s+i|should\s+i|may\s+i|(?:do\s+you\s+)?want\s+me\s+to|(?=candp\s+for(?!\p{L})))\s*(?:(?:also|now|then|be|go\s+ahead\s+and)\s+)*(\S+)/u;
const OR = word('or|which|either');
const POINTER = /^\s+(?:it|them)(?![\p{L}\p{N}'])/u;
// Whether the lead's message `text` offered that step: such a question has its verb (or a C&P, for a landing) and
// neither a limit nor another choice, and every word that `step` names the thing by. With "it" or "them" right behind
// the verb the thing's name may stand in the sentence before ("OK to land the moss when it is ready?" has its own).
export function asksFor(text, step) {
  if (typeof text !== 'string') return false;
  const all = sentences(ownWords(text));
  return all.some((s, i) => {
    const [offer = '', verb] = (s.includes('?') && !OR.test(s) && !limits(s) && OFFERS.exec(s)) || [];
    if (verb === undefined || !(verbsIn(verb).includes(step.verb) || (holdsCp(verb) && step.kinds.includes('land')))) return false;
    const said = new Set((POINTER.test(s.slice(offer.length)) && i > 0 ? `${all[i - 1]} ${s}` : s).split(/[^\p{L}\p{N}'-]+/u));
    return step.names.every(w => said.has(w));
  });
}

// Might `step` change what the owner's earlier message `x` let start, and not only come on top of it? Unsure is yes.
//
// - `x` names a step of the same kind: yes, always ("restart the fern pump", then "restart the gate pump").
// - Work, like "run the tests": yes. It may be wanted as a part of what runs.
// - He says that it comes on top, and names the thing ("and restart the pump"): no, whatever else `x` says. With "it"
//   he may mean the very thing that runs.
// - `x` is a C&P with nothing beside it: no.
// - `x` can be a yes: yes, since to what is not known here. So with an answer to an approval card, a stop, and a
//   message with no text.
// - It begins as a yes itself ("yes, restart the pump"): no.
// - Behind any other words: yes, since they may have asked for this in words of no list ("get the pump going").
export function mayChangeStep(step, x) {
  const said = x?.kind === 'chat' && typeof x.text === 'string' ? x.text : '';
  if (step.kinds.length === 0 || kindsIn(said).some(k => step.kinds.includes(k))) return true;
  if (addsOne(step)) return false;
  return !isBareCp(said) && (said.trim() === '' || saysYes(said) || !step.answers);
}
export const addsOne = step => step.adds && step.names.length > 0;
const SAYS_YES = maybe('(?:sounds|looks) good|please do');
// The words of a yes, a letter or numbers, with any C&P in the message left out.
const saysYes = text => { const t = plain(text).replace(CP, ' '); return LETTER.test(t) || SAYS_YES.test(t) || (text.length <= PLAIN_OK_MAX && NUMBERS.test(t)); };
// (An OK of these words alone has a C&P in it, since no other word of a yes is among them.)
const isBareCp = text => isPlainOk({ text }) && withCp(text).split(/[^\p{L}\p{N}']+/u).filter(Boolean).every(w => w === 'candp' || FILL.has(w) || /^\d{1,2}$/.test(w));
