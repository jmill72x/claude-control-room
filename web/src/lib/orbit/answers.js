// An answer on a Needs you card (board 06cc2ce3; server/lib/answers.mjs has the rules).
// A board item that asks something takes its answer on its own card: typed or dictated
// words, one of a decision's (a)/(b) choices, or Yes or No when it lists none. What goes out is a
// chat message that names the item: his words, the item's id and the sha256 of the question
// as this page showed it (questionText). A button sends a token (yes, no, a letter), never
// its label, because the label is the board's text and agents can write to the board. The
// server refuses an answer whose question changed, and the words stay here.
//
// Plain functions and a small controller (createAnswerDesk) with the page's calls passed
// in, checked by web/test/orbit-answers.test.js; useAnswers.js and AnswerBox.jsx only wire
// and draw. The server's copies of questionText and askChoices are held to these by
// server/test/answers.test.mjs.
//
// A step to take ("do") has two buttons (board f4d73848): Done, his report that he did it, and
// Send me the steps, which asks and answers nothing: it goes alone, whatever is in the box, and
// the card keeps its Done. Not now (put-off.js) goes through this desk too, so a card has one
// thing on its way at a time and one place for what came of it; it is no message to anyone.
//
// Drop it (drop-it.js) ends a question without an answer. The desk holds it UNDO_MS before it goes, so
// Undo there has nothing to take back; after that it stands like an answer, and can be answered after
// all the way any answer is given again.
//
// What Jarvis replies to an answer, or to a request for the steps, comes with it (reply.js;
// board 0e9c1b7d) and shows on the card. It is words to read and no more: it never settles a
// question, and nothing on the card is sent because of it. What came of the last week's answers
// is outcomes.js's.
import { REF_TEXT_MAX } from './ask-about.js';
import { sendBody, isStaleRefusal, newClientId, sha256Hex, writtenAt } from './chat.js';
import { cleanAway } from './put-off.js';
import { DROP, DROP_ON, DROPPED_SAID, DROPPING, UNDO_MS } from './drop-it.js';
import { cleanReply, repliedLine, replyView } from './reply.js';

// The steps no tap or words on a card can settle, on this card and a failure's: the server's
// SAFETY_STEPS (lib/answers.mjs) in plain words. A server test holds the two lists together.
export const STILL_ASKS = 'He still asks you before he commits, pushes, deploys, publishes, posts, emails, writes to CBS, changes an account or setting, deletes, restarts or spends.';

export const QUESTION_CHANGED = 'This question changed. Read it again.';
export const ANSWERS_POLL_MS = 30_000;
// A read with no answer by then counts as failed.
export const ANSWERS_TIMEOUT_MS = 15_000;
// The most of an answer that is read back: the chat's own cap on a message from the page (server
// MAX_PAGE_TEXT). The box takes REF_TEXT_MAX: past that the end of his words would not reach Jarvis.
export const ANSWER_MAX = 8000;
// A board id the server will name to the lead (server/lib/opaque-id.mjs): a UUID, or the
// mod's 13-digit time and short random part. Any other item keeps "Open on the board" only.
export const OPAQUE_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9]{13}-[a-z0-9]{6,12})$/;
export const CHOICE_LETTERS = 'abcdef';
export const CHOICE_LABEL_MAX = 60;
const CHOICE = /^(?:yes|no|[a-f]|done|steps|drop)$/;
export const STEPS = 'steps';
const PRINT = /^[a-f0-9]{64}$/;
const MESSAGE_ID = /^m_[a-z0-9]{6,24}$/;
// How long a card's buttons are held after its question changes while the page is open, and
// after Answer again brings them back: a finger already on its way to Yes would otherwise
// answer words nobody has read, or replace an answer with the second tap of a double tap.
export const QUESTION_HOLD_MS = 1000;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = v => (typeof v === 'string' ? v : '');
const without = (o, k) => { const { [k]: gone, ...rest } = o; void gone; return rest; };

// ---- the question ----

// The question as its card shows it, as one string: the id, the kind, what to do, why, and
// the title. An item with no title of its own is titled from its text, so then the text
// counts, whole. Hashed here and on the server; the two must be the same string.
export function questionText(t) {
  const title = str(t?.title).trim();
  return JSON.stringify(['ask-1', str(t?.id), str(t?.ask?.kind), str(t?.ask?.what), str(t?.ask?.why), title, title ? '' : str(t?.text)]);
}

const TAIL = new Set([' ', '\t', '\n', '\r', ',', ';', '/']);
// A choice's words without what joins them to the next one: "keep it, or" is "keep it". A scan
// from the end, so a long run of spaces costs one pass.
export function joinless(piece) {
  let end = piece.length;
  const back = () => { while (end > 0 && TAIL.has(piece[end - 1])) end--; };
  back();
  for (const word of ['or', 'and']) {
    if (end > word.length && piece.slice(end - word.length, end).toLowerCase() === word && TAIL.has(piece[end - word.length - 1])) { end -= word.length; back(); break; }
  }
  return piece.slice(0, end).trim();
}
function labelOf(piece) {
  const cps = Array.from(joinless(piece));
  return cps.length > CHOICE_LABEL_MAX ? `${cps.slice(0, CHOICE_LABEL_MAX - 1).join('').trimEnd()}…` : cps.join('');
}
// The (a)/(b) choices in an ask's words: each marker in order from (a), two to six of them.
// A marker out of turn is only text. The label is the button's face; the letter is sent.
export function askChoices(what) {
  const s = str(what);
  const marks = [];
  for (let i = 0; i + 2 < s.length && marks.length < CHOICE_LETTERS.length; i++) {
    if (s[i] !== '(' || s[i + 2] !== ')') continue;
    if (s[i + 1].toLowerCase() !== CHOICE_LETTERS[marks.length]) continue;
    marks.push(i);
    i += 2;
  }
  if (marks.length < 2) return [];
  return marks.map((at, n) => ({ letter: CHOICE_LETTERS[n], label: labelOf(s.slice(at + 3, n + 1 < marks.length ? marks[n + 1] : s.length)) }));
}

// What an item's card can take: its id, the question to hash, and its buttons. A decision
// gets a button for each choice its ask lists, or Yes and No when it lists none (a Yes to
// "(a) this or (b) that" says neither, and the server refuses it); a `task` gets Done and Send
// me the steps. Null for an id the server won't name: that card keeps "Open on the board" only.
// Null too for any other kind: a `word` ask waits for his own words in the chat (your-word.js).
export function answerFor(t) {
  if (typeof t?.id !== 'string' || !OPAQUE_ID.test(t.id) || !isObject(t.ask)) return null;
  if (t.ask.kind !== 'decide' && t.ask.kind !== 'do') return null;
  const decide = t.ask.kind === 'decide';
  const choices = decide ? askChoices(t.ask.what) : [];
  return { item: t.id, question: questionText(t), yesNo: decide && choices.length === 0, choices, task: t.ask.kind === 'do' };
}

// Every card's question by item id, for the controller (setQuestions).
export function questionsOf(items) {
  const out = {};
  for (const t of Array.isArray(items) ? items : []) {
    if (!t || t.lane === 'done' || !isObject(t.ask)) continue;
    const a = answerFor(t);
    if (a) out[a.item] = a.question;
  }
  return out;
}

// ---- what the server says ----

// One answer from GET /api/answers, checked field by field; null for anything else, a request
// for the steps too, unless `steps` asks for one.
export function cleanAnswer(a, steps = false) {
  if (!isObject(a) || typeof a.item !== 'string' || !OPAQUE_ID.test(a.item) || typeof a.shown !== 'string' || !PRINT.test(a.shown) || !Number.isFinite(a.at)) return null;
  const choice = a.choice === null || a.choice === undefined ? null : typeof a.choice === 'string' && CHOICE.test(a.choice) ? a.choice : undefined;
  if (choice === undefined || (choice === STEPS) !== steps) return null;
  return {
    // The answer's message id: what "Answer again" says it replaces. Without one (a server
    // from before it) the card offers no Answer again.
    id: typeof a.id === 'string' && MESSAGE_ID.test(a.id) ? a.id : null,
    item: a.item, shown: a.shown, at: a.at, choice,
    text: typeof a.text === 'string' && a.text.trim() ? a.text.slice(0, ANSWER_MAX) : null,
    state: a.state === 'queued' ? 'queued' : 'delivered',
    device: typeof a.device === 'string' && a.device.trim() ? a.device.slice(0, 40) : null,
    again: a.again === true, reply: cleanReply(a.reply)
  };
}

// How many characters of each open question show as nothing, by item id, as the server
// counted them (`hidden` in GET /api/answers): whole numbers from 1, on ids it may name.
export function cleanHidden(raw) {
  const out = {};
  if (!isObject(raw)) return out;
  for (const [item, n] of Object.entries(raw)) if (OPAQUE_ID.test(item) && Number.isSafeInteger(n) && n > 0) out[item] = n;
  return out;
}
export const hiddenWords = n => (n > 0 ? `This question has ${n} hidden character${n === 1 ? '' : 's'}: its words may not be all there is to read.` : null);

// The send's body: the chat's own (sendBody: the client id, the words, when they were
// written, whether this attempt is a tap on Send now or Try again) plus `about`. `replaces`
// is the id of the answer an "Answer again" replaces.
export function answerBody({ item, shown, clientId, at, text, choice = null, replaces = null }, { confirmed = false } = {}) {
  return { ...sendBody({ clientId, text, at }, { confirmed }), about: { item, shown, ...(choice ? { choice } : {}), ...(replaces ? { replaces } : {}) } };
}

// ---- the words ----

// "Yes", "No", "Done", "(b)" for a token; null for none.
const TAPS = { yes: 'Yes', no: 'No', done: 'Done', steps: 'Send me the steps', drop: 'Drop it' };
export const tapWord = choice => (typeof choice !== 'string' || !CHOICE.test(choice) ? null : TAPS[choice] ?? `(${choice})`);

// The card's line once answered. Queued is said only while the lead is offline: a send is
// "queued" for a moment on its way to him even when he is there. Once he has replied nothing
// says who waits for whom: his reply may be the result, or a question.
export function answeredLine(a, now, { online = true } = {}) {
  const said = answeredAt(a, now);
  if (a.reply) return `${said}. ${repliedLine(a.reply, now)}`;
  return a.state === 'queued' && !online ? `${said}, queued until Jarvis is back` : `${said}, waiting for Jarvis`;
}
// "Answered 3:10 PM", and "Dropped 3:10 PM" for one that is no answer.
export const answeredAt = (a, now) => `${a.choice === DROP ? 'Dropped' : 'Answered'} ${writtenAt(a.at, now)}`;

// The card's line once he asked for the steps, which come as a chat message, and with a server
// that joins the replies (`here`) at the end of the card too.
export function askedLine(s, now, { online = true, here = false } = {}) {
  const at = writtenAt(s.at, now);
  if (s.reply) return `You asked for the steps ${at}. ${repliedLine(s.reply, now)}, below.`;
  return s.state === 'queued' && !online ? `You asked for the steps ${at}, queued until Jarvis is back.` : `You asked for the steps ${at}. Jarvis sends them in the Chat tab${here ? ', and they show here' : ''}.`;
}

// A chat bubble that is an answer from a card (the server's `meta.about` on one of the
// owner's messages): its tap, for the bubble of a tap that carried no words, and whether it
// asked for something and answered nothing: the steps, or that he stops asking. Null otherwise.
export function answerMark(m) {
  const a = m?.meta?.about;
  if (m?.from !== 'jeff' || m?.kind !== 'chat' || !isObject(a) || typeof a.item !== 'string' || !OPAQUE_ID.test(a.item)) return null;
  return { tap: a.choice === DROP ? DROPPED_SAID : tapWord(a.choice ?? null), again: isObject(a.replaces), asked: a.choice === STEPS || a.choice === DROP };
}

// ---- the state ----

// `can`: null until the first read answers, true on a paired device, false where answers
// can't be read (not paired, not the owner, a server from before the route): no box then.
// `answers` by item id; `drafts` the words typed and not sent; `titles` the card's title
// for each draft, as it read when he typed; `notes` what a send came back with; `busy`
// the items with a send on its way; `prints` the hash of each question this page showed (null
// for one that can't be made here);
// `hidden` how many characters of each question show as nothing (the server's count);
// `held` the items whose question changed, or whose Answer again was tapped, a moment ago,
// their buttons off (QUESTION_HOLD_MS);
// `reworded` the items whose question changed on this page and whose new words he has not
// been shown yet: their buttons stay off until he has (hold());
// `again` the answer each "Answer again" is replacing, by item id;
// `steps` each request for the steps by item id, and `away` what is put off (put-off.js,
// cleanAway): null, both, with a server from before them, whose cards say so;
// `drop` whether this server takes Drop it; `dropping` each question he dropped that has not gone
// yet, by item id ({ card, at, sending });
// `awayNote` why a Bring back did not go;
// `outcomes` what came of the last week's answers as the server sent it (outcomes.js checks
// it), null with a server from before it.
export const NO_ANSWERS = Object.freeze({ can: null, online: true, failed: false, answers: {}, drafts: {}, titles: {}, notes: {}, busy: {}, prints: {}, hidden: {}, held: {}, reworded: {}, again: {}, steps: null, away: null, awayNote: null, drop: false, dropping: {}, outcomes: null });

// Said on a card whose question changed while an answer to its earlier words was on its
// way, and went through.
export const SENT_BEFORE_CHANGE = 'This question changed after you answered it. Your answer went to the earlier words. Read it again.';
export const DROPPED_BEFORE_CHANGE = 'This question changed after you dropped it, so it asks again. Read it again.';
export const STEPS_BEFORE_CHANGE = 'This question changed after you asked for the steps. Your request was about the earlier words. Read it again.';

// Whether a card (answerFor's) draws the button for this token.
const offered = (card, choice) => (choice === DROP ? true : choice === 'yes' || choice === 'no' ? card.yesNo === true
  : choice === 'done' || choice === STEPS ? card.task === true : (card.choices ?? []).some(c => c.letter === choice));

// What a tap that did not go is called: "Your Yes was not sent.", or null for no tap.
export const lostTap = choice => (choice === STEPS ? 'Your request for the steps was not sent.' : tapWord(choice) ? `Your ${tapWord(choice)} was not sent.` : null);

// Whether `a`, an item's newest answer or null, is one to the question this page shows, whose
// hash is `print` (none while it isn't made, or can't be: the server's word stands then).
const answersIt = (a, print) => a !== null && (print === undefined || print === null || a.shown === print);
export const ANSWERED_BEFORE = 'This was answered before these words were sent:';

// What a card draws: null for no box; `answered` with its line, the tap and his words; or
// `ask` with the draft, the buttons and what the last send came back with. An answer counts
// only for the question this page shows (its hash); one for an older wording does not.
// `hold`: no button takes a tap yet, for a moment or, with `reworded`, until he has been shown
// the new words: that is what the card says right above its buttons then. `replacing`: he
// tapped Answer again, and the next send says which answer it replaces. `unsent`: he sent
// something and it did not go, which the closed card says too. `done` and `steps`: the two
// buttons of a step to take; `asked`: he asked for the steps, so there is one. `later`: whether
// Not now takes a tap: with words in the box or a send that did not go it would hide them.
// `drop`: whether Drop it is drawn; it takes a tap when Not now does. `dropped` on an answered card: he
// dropped the question, and `undo` while that has not gone.
// `reply`: what Jarvis replied to the answer, or to the request for the steps (replyView).
export function answerView(state, card, now) {
  if (!card || state?.can !== true) return null;
  const a = state.answers[card.item] ?? null;
  const print = state.prints[card.question];
  const draft = state.drafts[card.item] ?? '';
  const note = state.notes[card.item] ?? null;
  const hidden = state.hidden?.[card.item] ?? 0;
  const answered = answersIt(a, print);
  const replacing = answered && a.id !== null && state.again?.[card.item] === a.id;
  if (answered && !replacing) {
    return {
      mode: 'answered', dropped: a.choice === DROP, undo: false, line: answeredLine(a, now, { online: state.online }), queued: a.state === 'queued' && !state.online,
      tap: tapWord(a.choice), words: a.text, hidden, again: a.again === true, canAgain: a.id !== null, reply: replyView(a.reply, now),
      // A tap made here that did not go, because another answer was there first.
      lost: note?.kind === 'answered' ? note.tap ?? null : null,
      // Words typed here that did not go, because another device answered first.
      kept: draft.trim() !== '' ? { text: draft, note: note?.kind === 'answered' ? note.text : ANSWERED_BEFORE } : null
    };
  }
  const drop = state.dropping?.[card.item] ?? null;
  if (drop !== null && drop.card.question === card.question) {
    return { mode: 'answered', dropped: true, undo: !drop.sending, line: DROPPING, queued: false, tap: null, words: null, hidden, again: false, canAgain: false, reply: null, lost: null, kept: null };
  }
  const busy = state.busy[card.item] === true;
  const changed = state.reworded?.[card.item] === true;
  const hold = changed || state.held?.[card.item] === true;
  const task = card.task === true && Array.isArray(card.choices) && state.steps !== null;
  const s = task ? state.steps[card.item] ?? null : null;
  const asked = answersIt(s, print) && !replacing ? askedLine(s, now, { online: state.online, here: isObject(state.outcomes) }) : null;
  return {
    mode: 'ask', draft, busy, hold, hidden, yesNo: card.yesNo === true, choices: card.choices ?? [],
    canSend: !busy && !hold && draft.trim() !== '',
    done: task, steps: task && asked === null && !replacing, asked, reply: asked !== null ? replyView(s.reply, now) : null,
    later: !busy && !hold && !replacing && draft.trim() === '' && note?.unsent !== true, typed: draft.trim() !== '' || note?.unsent === true, drop: DROP_ON && state.drop === true && !replacing,
    reworded: !changed ? null : note?.kind === 'changed' ? note.text : QUESTION_CHANGED,
    unsent: note?.unsent === true,
    replacing: replacing ? { line: `Your next answer replaces the one of ${writtenAt(a.at, now)}${tapWord(a.choice) ? ` (${tapWord(a.choice)})` : ''}. Jarvis is told which.` } : null,
    // For a moment before the card turns to the other answer, a lost tap is said as one.
    note: note ? { text: note.kind === 'answered' && note.tap && draft.trim() === '' ? note.tap : note.text, action: note.action ?? null } : null
  };
}

// Whether he dropped this card's question, sent or still to go: it is in no count then.
export const isDropped = (state, card, now) => answerView(state, card, now)?.dropped === true;

// The items whose last send did not go: their cards never wait behind "Show all" (waitingView).
// None where no card draws a box to say so in.
export const unsentItems = state => (state?.can !== true ? [] : Object.keys(state.notes).filter(item => state.notes[item].unsent === true));

// Words typed for a card that is no longer on the list (its item was finished, removed or
// asks nothing now): shown above the list until he discards them, so nothing typed is lost.
// `items` is every item id with a card now, `away` the ones put off (another device's tap,
// since Not now waits for an empty box here).
export const KEPT_GONE = 'This question is no longer waiting on you, so your answer was not sent.';
export const KEPT_AWAY = 'This question was put off on another device, and these words were not sent.';
export function keptDrafts(state, items, away = []) {
  const here = new Set(items);
  return Object.entries(state?.drafts ?? {})
    .filter(([item, text]) => !here.has(item) && typeof text === 'string' && text.trim() !== '')
    .map(([item, text]) => ({ item, title: state.titles?.[item] ?? null, text, note: away.includes(item) ? KEPT_AWAY : KEPT_GONE }));
}

// ---- the controller ----

// `api`: { list(), send(body), putOff(body) }, each rejecting with an error that carries
// `status` and the answer's `body`. `hash` makes the sha256 of a string. `onState` gets each new state;
// `onChanged` is called when the server says the question changed (the page reads the board
// again). One send per item at a time; a second tap while one is on its way does nothing.
// `setTimer(fn, ms)` ends a hold.
//
// A send belongs to the question it was made for (Ultron's 12-22 read). What a failed or
// held send keeps for Send now and Try again (`pending`) holds its own copy of that
// question, and the desk remembers the question each card last showed. When a card's
// question changes: a held tap is dropped and named ("Your Yes was not sent."), typed words
// stay in the box, and nothing of that card sends until he has been shown the new words
// (hold()), and for QUESTION_HOLD_MS after. A second alone was not enough (12-22): with the
// question scrolled out of sight, the buttons went off for a moment and came back under words
// he had never seen. A retry whose question is no longer the card's sends nothing either,
// whichever of the two noticed first.
export function createAnswerDesk({ api, hash = sha256Hex, clock = () => Date.now(), newId = newClientId, onState = () => {}, onChanged = () => {}, setTimer = (fn, ms) => setTimeout(fn, ms) }) {
  let state = NO_ANSWERS;
  let questions = {};
  let loading = false;
  let sends = 0;
  const pending = new Map();   // item -> { clientId, at, text, choice, question, replaces }: the last send not yet through
  const holds = new Map();     // item -> the number of its newest hold, while its buttons wait
  let holdCount = 0;
  const set = patch => { state = { ...state, ...patch }; onState(state); };
  // `unsent`: something he sent did not go, not only words he had typed. `tap` names a button's.
  const changedNote = (choice, unsent = true) => ({ kind: 'changed', text: lostTap(choice) ? `${QUESTION_CHANGED} ${lostTap(choice)}` : QUESTION_CHANGED, unsent, tap: lostTap(choice) });

  // The wait before an item's buttons take a tap, started (or started again) now; the
  // caller puts the item in `held`, and the timer of its newest wait takes it out. Told by a
  // number and not by the time: a clock set back meanwhile would leave the buttons off for good.
  function startHold(item) {
    const mine = (holdCount += 1);
    holds.set(item, mine);
    setTimer(() => { if (holds.get(item) === mine) { holds.delete(item); set({ held: without(state.held, item) }); } }, QUESTION_HOLD_MS);
  }

  // A card's question is no longer the one this desk knew for it. A send on its way is
  // left to its own outcome (send() says what became of it); one held for a retry is dropped.
  function moved(item) {
    const flying = state.busy[item] === true;
    const drop = flying ? null : state.dropping[item] ?? null;
    const had = flying ? null : pending.get(item) ?? (drop && { choice: DROP });
    if (!flying) pending.delete(item);
    startHold(item);
    const typed = (state.drafts[item] ?? '').trim() !== '';
    const said = state.notes[item]?.kind === 'changed';
    set({
      held: { ...state.held, [item]: true },
      reworded: { ...state.reworded, [item]: true },
      again: without(state.again, item),
      ...(drop ? { dropping: without(state.dropping, item) } : {}), // it was the earlier words he dropped
      // Kept when something of his was held or is in the box; a tap that was held is named.
      notes: !flying && (had || (typed && !said)) ? { ...state.notes, [item]: changedNote(had?.choice ?? null, drop !== null || state.notes[item]?.unsent === true) } : state.notes
    });
  }
  // Take a card's question as the one it shows now; true when that is a change.
  function showing(item, question) {
    const known = questions[item];
    if (known === question) return false;
    questions = { ...questions, [item]: question };
    if (typeof known !== 'string') return false;
    moved(item);
    return true;
  }

  // A send that did not go, on a card whose question has its answer now: another device's, or
  // that very send, which landed while the server's word on it was lost. Nothing waits to be
  // sent then, so the "Not sent" goes, with the card's kept place and what a retry held. A tap
  // that lost to another answer is still named on the open card, and his words stay there,
  // unless they are the answer. Not while Answer again is open on it: that send is still his. Nor
  // before the hash of the question on the card is known: the answer may be to its earlier words.
  // A request for the steps that turns out to be there settles the same way.
  function settleAnswered() {
    for (const item of unsentItems(state)) {
      const q = questions[item];
      if (typeof q !== 'string' || !(q in state.prints)) continue;
      if (pending.get(item)?.choice === STEPS && answersIt(state.steps?.[item] ?? null, state.prints[q])) {
        pending.delete(item);
        set({ notes: without(state.notes, item) });
        continue;
      }
      const a = state.answers[item] ?? null;
      if (!answersIt(a, state.prints[q]) || (a.id !== null && state.again[item] === a.id)) continue;
      const had = pending.get(item) ?? null;
      const tap = state.notes[item].tap;
      const went = had !== null && had.choice === a.choice && had.text.trim() === (a.text ?? '').trim();
      pending.delete(item);
      set({
        notes: went || tap === null ? without(state.notes, item) : { ...state.notes, [item]: { kind: 'answered', tap, text: ANSWERED_BEFORE } },
        ...(went && state.drafts[item] === had.text ? { drafts: without(state.drafts, item), titles: without(state.titles, item) } : {})
      });
    }
  }

  // The hash of the question this page shows for each item the server says something of, so the
  // card knows whether that is about what it shows.
  async function wanted() {
    for (const item of new Set([...Object.keys(state.answers), ...Object.keys(state.steps ?? {}), ...Object.keys(state.away?.items ?? {})])) {
      const q = questions[item];
      if (typeof q !== 'string' || q in state.prints) continue;
      let p = null; // no secure context: the server's word stands
      try { p = await hash(q); } catch { /* as above */ }
      set({ prints: { ...state.prints, [q]: p } });
    }
    settleAnswered();
  }

  // One read at a time. A read that began before a send went through may not hold that
  // answer, so its list is dropped and read again (`sends` moved under it): the card never
  // flips back to its box between the send and the next read.
  async function load() {
    if (loading) return;
    loading = true;
    try {
      for (;;) {
        const before = sends;
        const body = await api.list();
        if (before !== sends) continue;
        const answers = {};
        for (const raw of Array.isArray(body?.answers) ? body.answers : []) { const a = cleanAnswer(raw); if (a) answers[a.item] = a; }
        const steps = Array.isArray(body?.steps) ? {} : null;
        for (const raw of steps ? body.steps : []) { const s = cleanAnswer(raw, true); if (s) steps[s.item] = s; }
        // An Answer again whose answer is no longer the newest (another device answered
        // again) is let go: the card shows the newest.
        const again = Object.fromEntries(Object.entries(state.again).filter(([item, id]) => answers[item]?.id === id));
        set({ can: true, failed: false, online: body?.online !== false, answers, steps, drop: body?.drop === true, away: cleanAway(body?.putOff), hidden: cleanHidden(body?.hidden), again, outcomes: isObject(body?.outcomes) ? body.outcomes : null });
        break;
      }
      await wanted();
    } catch (err) {
      if ([401, 403, 404].includes(err?.status)) set({ can: false, failed: false, answers: {}, hidden: {}, again: {}, steps: null, away: null, drop: false, outcomes: null });
      else set({ failed: true });
    } finally {
      loading = false;
    }
  }

  // Every card's question as the page shows it now (questionsOf). One that differs from
  // what its card showed before has changed under him: moved(). One that is gone is remembered:
  // cleared and asked anew on the same item, it comes back on the same card, still open.
  function setQuestions(map) {
    const next = isObject(map) ? map : {};
    const was = questions;
    questions = { ...was, ...next };
    for (const [item, q] of Object.entries(next)) if (typeof was[item] === 'string' && was[item] !== q) moved(item);
    wanted();
  }

  // The page has just put this card's question before him, from its top: "Show the new words",
  // a closed card opened, a question that comes up in "Answer one at a time". That settles a
  // rewording, and the buttons wait the same moment (the second tap of a double tap).
  function hold(item) {
    startHold(item);
    set({ held: { ...state.held, [item]: true }, reworded: without(state.reworded, item) });
  }

  // "Answer again" on an answered card: the box comes back, and the next send names the
  // answer it replaces. The buttons come back where the finger is, so they wait the same
  // QUESTION_HOLD_MS: the second tap of a double tap on Answer again replaces nothing.
  // keepAnswer puts the card back as it was.
  function again(item) {
    const a = state.answers[item];
    if (typeof a?.id !== 'string' || state.busy[item] === true) return;
    startHold(item);
    set({ again: { ...state.again, [item]: a.id }, held: { ...state.held, [item]: true }, notes: without(state.notes, item) });
  }
  function keepAnswer(item) {
    pending.delete(item);
    set({ again: without(state.again, item), notes: without(state.notes, item) });
  }

  function setDraft(item, text, title = null) {
    if (typeof item !== 'string' || typeof text !== 'string') return;
    set({ drafts: { ...state.drafts, [item]: text.slice(0, REF_TEXT_MAX) }, titles: typeof title === 'string' ? { ...state.titles, [item]: title } : state.titles });
  }

  function discard(item) {
    pending.delete(item);
    set({ drafts: without(state.drafts, item), titles: without(state.titles, item), notes: without(state.notes, item) });
  }

  // `card` is answerFor's. `choice`: a button's token. `confirmed`: a tap on Send now or
  // Try again, which sends what the earlier attempt held when the words are still the same
  // (the same client id, so one that did land is not doubled, and the time it was written).
  // Resolves to { choice } once it went through for the question the card still shows, to
  // nothing otherwise: "Answer one at a time" (question-run.js) goes on to the next then. A
  // request for the steps answers nothing, so it resolves to nothing and the card stays.
  const send = (card, how) => deliver(card, how);
  // `drop` is the held Drop it whose time has come (goDrop): the only way that token goes out the first
  // time, and nothing else of the card goes while one is held.
  async function deliver(card, { choice = null, confirmed = false } = {}, drop = null) {
    const item = card?.item;
    if (typeof item !== 'string' || typeof card.question !== 'string' || state.busy[item] === true) return;
    if ((choice === DROP) !== (drop !== null) || (state.dropping[item] ?? null) !== drop) return;
    // The card shows another question than a moment ago: nothing goes, and it is held.
    if (showing(item, card.question)) return;
    if (drop === null && (holds.has(item) || state.reworded[item] === true)) return;
    // Only a button this card draws: a letter its ask lists, or Yes and No when it lists none.
    if (choice !== null && !offered(card, choice)) return;
    const had = pending.get(item) ?? null;
    if (confirmed) {
      // Send now and Try again send what was held, for the question it was held for.
      if (!had) { if (state.notes[item]?.action) set({ notes: without(state.notes, item) }); return; }
      if (had.question !== card.question) {
        pending.delete(item);
        set({ notes: { ...state.notes, [item]: changedNote(had.choice) } });
        return;
      }
    }
    const tap = choice ?? (confirmed ? had.choice : null);
    const steps = tap === STEPS;
    const text = steps || tap === DROP ? '' : state.drafts[item] ?? '';
    if (tap === null && text.trim() === '') return;
    const at = drop?.at ?? clock();
    const replaces = state.again[item] ?? null;
    const same = had && had.text === text && had.choice === tap && had.question === card.question && had.replaces === replaces;
    const p = same ? had : { clientId: newId(at), at, text, choice: tap, question: card.question, replaces };
    pending.set(item, p);
    set({ busy: { ...state.busy, [item]: true }, notes: without(state.notes, item) });
    let note = null;
    try {
      // Known already, it goes in this very turn: a page that is being closed has no other.
      const shown = state.prints[p.question] ?? await hash(p.question);
      const res = await api.send(answerBody({ item, shown, clientId: p.clientId, at: p.at, text: p.text, choice: p.choice, replaces: p.replaces }, { confirmed }));
      pending.delete(item);
      sends += 1;
      const id = typeof res?.id === 'string' && MESSAGE_ID.test(res.id) ? res.id : null;
      // The question changed while this was on its way, and the server took it first: it
      // answered the words he read, and the card now asks something else.
      const since = typeof questions[item] === 'string' && questions[item] !== p.question;
      if (steps) {
        set({
          busy: without(state.busy, item), notes: since ? { ...state.notes, [item]: { kind: 'changed', text: STEPS_BEFORE_CHANGE } } : state.notes,
          steps: { ...state.steps, [item]: { id, item, shown, at: p.at, choice: STEPS, text: null, state: 'queued', device: null, again: false, reply: null } }
        });
        load();
        return;
      }
      set({
        busy: without(state.busy, item), again: without(state.again, item),
        // Words typed beside a Drop it went nowhere: they stay.
        ...(tap === DROP ? {} : { drafts: without(state.drafts, item), titles: without(state.titles, item) }),
        notes: since ? { ...state.notes, [item]: { kind: 'changed', text: tap === DROP ? DROPPED_BEFORE_CHANGE : SENT_BEFORE_CHANGE } } : state.notes,
        answers: { ...state.answers, [item]: { id, item, shown, at: p.at, choice: p.choice, text: p.text.trim() ? p.text : null, state: 'queued', device: null, again: p.replaces !== null, reply: null } }
      });
      load();
      return since ? undefined : { choice: p.choice };
    } catch (err) {
      const body = err?.body;
      const notSent = tap === DROP ? 'Not dropped' : 'Not sent';
      if (err?.status === 409 && body?.changed === true) {
        pending.delete(item);
        note = changedNote(p.choice);
        try { onChanged(); } catch { /* the page's own */ }
      } else if (err?.status === 409 && body?.asked === true) {
        // Asked already, on another device or a moment ago: the card says so once it is read.
        pending.delete(item);
        const s = cleanAnswer(body.steps, true);
        sends += 1;
        set({ busy: without(state.busy, item), ...(s ? { steps: { ...state.steps, [item]: s } } : {}) });
        await load();
        return;
      } else if (err?.status === 409 && body?.answered === true && tap === DROP && body.answer?.choice === DROP) {
        // Dropped on another device as well: that is what he wanted.
        pending.delete(item);
        const a = cleanAnswer(body.answer);
        sends += 1;
        set({ busy: without(state.busy, item), ...(a ? { answers: { ...state.answers, [item]: a } } : {}) });
        await load();
        return;
      } else if (err?.status === 409 && body?.answered === true) {
        pending.delete(item);
        note = {
          kind: 'answered', tap: lostTap(p.choice),
          text: p.replaces ? 'A newer answer was already there, so these words were not sent:' : 'This was answered on another device first, so these words were not sent:'
        };
        sends += 1; // a read already on its way may be older than that answer
        set({ again: without(state.again, item) });
        load();
      } else if (isStaleRefusal(err)) {
        note = { kind: 'stale', text: `Written ${writtenAt(p.at, clock())}, not sent.`, action: 'Send now', unsent: true, tap: lostTap(p.choice) };
      } else if (err?.status === 401) {
        pending.delete(item);
        note = { kind: 'failed', text: `${notSent}: this device is not paired any more.`, unsent: true, tap: lostTap(p.choice) };
      } else if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) {
        pending.delete(item);
        note = { kind: 'failed', text: `${notSent}: ${err.message}.`, unsent: true, tap: lostTap(p.choice) };
      } else {
        note = { kind: 'failed', text: `${notSent}: the server did not answer.`, action: 'Try again', unsent: true, tap: lostTap(p.choice) };
      }
    }
    set({ busy: without(state.busy, item), notes: { ...state.notes, [item]: note } });
    wanted(); // a read may have brought the answer while this was on its way
  }

  // Drop it, confirmed on the card: held UNDO_MS, then sent. Under the rules of Not now, since what is
  // in the box would be left behind. True once it is held. A question reworded meanwhile is not dropped
  // (moved()), and one that was answered on another device keeps that answer.
  function drop(card) {
    const item = card?.item;
    if (typeof item !== 'string' || typeof card.question !== 'string' || state.busy[item] === true || state.dropping[item]) return false;
    if (showing(item, card.question)) return false;
    const view = answerView(state, card, clock());
    if (view?.mode !== 'ask' || view.drop !== true || view.later !== true || holds.has(item)) return false;
    const held = { card, at: clock(), sending: false };
    pending.delete(item);
    set({ dropping: { ...state.dropping, [item]: held }, notes: without(state.notes, item) });
    if (!state.prints[card.question]) Promise.resolve(hash(card.question)).then(p => set({ prints: { ...state.prints, [card.question]: p } }), () => {});
    setTimer(() => { if (state.dropping[item] === held) goDrop(item); }, UNDO_MS);
    return true;
  }
  // Its card reads "Dropped" until the server has said what became of it.
  async function goDrop(item) {
    const held = { ...state.dropping[item], sending: true };
    set({ dropping: { ...state.dropping, [item]: held } });
    await deliver(held.card, { choice: DROP }, held);
    if (state.dropping[item] === held) set({ dropping: without(state.dropping, item) });
  }
  // Nothing has gone, so nothing is told. The buttons come back where Undo was, and wait.
  function undoDrop(item) {
    if (!state.dropping[item] || state.dropping[item].sending) return;
    startHold(item);
    set({ dropping: without(state.dropping, item), held: { ...state.held, [item]: true } });
  }
  // The page is put away or closed: a phone may never run the timer then, so what is held goes now.
  function flushDrops() {
    for (const [item, d] of Object.entries(state.dropping)) if (!d.sending) goDrop(item);
  }

  // What the server says is put off now, taken as a read is.
  const awayNow = body => { const away = cleanAway(body?.putOff); sends += 1; return away ? { away } : {}; };
  const awayFailed = err => (err?.status === 404 || err?.status === 405 ? 'the server does not know Not now yet' : err?.status === 401 ? 'this device is not paired any more' : Number.isInteger(err?.status) ? String(err.message).replace(/\.$/, '') : 'the server did not answer');

  // Not now: the question on the card, put off until `until` (a day). Under the rules of a
  // send, and with nothing of his on the card that would be hidden with it. Resolves to true
  // once it is away. Nothing is tried again by itself.
  async function notNow(card, until) {
    const item = card?.item;
    if (typeof item !== 'string' || typeof card.question !== 'string' || state.busy[item] === true || state.away === null) return false;
    if (showing(item, card.question)) return false;
    const view = answerView(state, card, clock());
    if (view?.mode !== 'ask' || view.later !== true || holds.has(item)) return false;
    set({ busy: { ...state.busy, [item]: true }, notes: without(state.notes, item) });
    let note;
    try {
      const shown = await hash(card.question);
      const body = await api.putOff({ item, shown, until });
      set({ busy: without(state.busy, item), prints: { ...state.prints, [card.question]: shown }, ...awayNow(body) });
      load();
      return true;
    } catch (err) {
      if (err?.status === 409 && err.body?.changed === true) {
        note = changedNote(null, false);
        try { onChanged(); } catch { /* the page's own */ }
      } else {
        note = { kind: 'away', text: `Not put off: ${awayFailed(err)}.` };
        if (err?.body?.putOff) set(awayNow(err.body));
      }
    }
    set({ busy: without(state.busy, item), notes: { ...state.notes, [item]: note } });
    load(); // it may have been put off with the server's word on it lost
    return false;
  }

  async function bringBack(item) {
    if (typeof item !== 'string' || state.busy[item] === true || state.away === null) return;
    set({ busy: { ...state.busy, [item]: true }, awayNote: null });
    let awayNote = null;
    try { set(awayNow(await api.putOff({ item, until: null }))); } catch (err) { awayNote = `Not brought back: ${awayFailed(err)}.`; }
    set({ busy: without(state.busy, item), awayNote });
    load();
  }

  return { load, send, setDraft, discard, setQuestions, hold, again, keepAnswer, notNow, bringBack, drop, undoDrop, flushDrops, get state() { return state; } };
}
