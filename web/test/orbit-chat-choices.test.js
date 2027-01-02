// "Answer here" on the page (src/lib/orbit/chat-choices.js, Choices.jsx, chatChoices.js; single-pane
// build 52): what stands under Jarvis's newest message, what a tap sends, and what is said when it did
// not go. The rule of which choices count is held in server/test/chat-choices.test.mjs, over the same
// file. Every message, id and time is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { choiceHolds, choiceMark, choiceNote, choiceOn, choicesUnder, cleanChoice, CHOICE_AGE_MS, createChoiceDesk, HOLD_MS, LINE_HOLD_MS, lineHoldsUntil, LOOK_MS, maybeSent, maybeUndone, newestSaid, NO_CHOICE, NO_HASH, notSent, OFFLINE, PICKS, sendingWords, STOPPED, UNDO_BUTTON } from '../src/lib/orbit/chat-choices.js';
import { holdReload, somethingUnsent } from '../src/orbit/buildWatch.js';
import { choiceLabel, CHOICES_ABOUT, CHOICES_ROW, switchesView } from '../src/lib/orbit/switches.js';

const NOW = new Date(2026, 5, 9, 21, 15).getTime(), MIN = 60e3, HOUR = 60 * MIN;
const ASK = 'Two ways for the bench.\n\n(a) The south wall\n(b) By the pond';
const Q = 'm_question1';
let seq = 0;
const msg = (over = {}) => ({ seq: ++seq, id: `m_other${seq}x`, at: NOW - MIN, from: 'jarvis', kind: 'chat', text: 'Words.', meta: null, ...over });
const ask = (over = {}) => msg({ id: Q, text: ASK, ...over });
const mine = (over = {}) => msg({ from: 'jeff', text: 'Hello.', ...over });
const tapped = (over = {}) => mine({ text: '(b)', at: NOW, meta: { ref: { type: 'choice', id: Q, sentAt: NOW - MIN, letter: 'b', shown: 'a'.repeat(64) } }, ...over });
const word = (over = {}) => ({ run: 'r1', n: 1, on: true, tap: null, lost: null, ...over });
const state = (choice = word(), over = {}) => ({ ...NO_CHOICE, choice: cleanChoice(choice), ...over });
const under = (messages, over = {}) => choicesUnder({ state: state(), messages, now: NOW, ...over });
const src = p => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

test('the choices stand under Jarvis\'s newest message, with their letters and words', () => {
  assert.deepEqual(under([mine(), ask()]), { message: Q, mode: 'ask', text: ASK, choices: [{ letter: 'a', label: 'The south wall' }, { letter: 'b', label: 'By the pond' }], step: false });
  assert.equal(under([msg()]), null, 'none listed');
  assert.equal(under([]), null);
});

test('only the newest: gone when Jarvis has written again, or he has, also one still on its way', () => {
  assert.equal(under([ask(), msg()]), null);
  assert.equal(under([ask(), mine()]), null);
  assert.equal(under([ask(), { clientId: 'p_x', seq: null, id: null, at: NOW, from: 'jeff', kind: 'chat', text: 'x' }]), null);
  assert.equal(under([ask(), tapped()]), null);
  assert.equal(under([mine({ text: ASK })]), null, 'choices he lists himself');
  // An event, a notice, an answered card and a stop are not what either of them wrote.
  const between = ['event', 'notice', 'permission', 'verdict', 'stop'].map(kind => msg({ kind, from: kind === 'verdict' || kind === 'stop' ? 'jeff' : 'system' }));
  assert.equal(under([ask(), ...between]).message, Q);
  assert.equal(newestSaid([msg({ kind: 'event' })]), null);
});

test('never the brief\'s bubble, one that lists choices or not, nor a message before it', () => {
  assert.equal(under([ask({ meta: { routine: 'brief' } })]), null);
  assert.equal(under([ask({ meta: { routine: 'digest' } })]), null);
  assert.equal(under([ask(), msg({ meta: { routine: 'brief' } })]), null);
});

test('none at twelve hours and more, with a card up, with the row off, and with a server that says nothing of them', () => {
  assert.notEqual(under([ask({ at: NOW - CHOICE_AGE_MS })]), null);
  assert.equal(under([ask({ at: NOW - CHOICE_AGE_MS - 1 })]), null);
  assert.equal(CHOICE_AGE_MS, 12 * HOUR);
  assert.equal(under([ask({ at: 'noon' })]), null);
  assert.equal(under([ask()], { cardsUp: true }), null);
  assert.equal(under([ask()], { state: state(word({ on: false })) }), null);
  assert.equal(under([ask()], { state: NO_CHOICE }), null);
  for (const v of [undefined, null, {}, { on: true }, { run: 'x', n: '1', on: true }]) assert.equal(cleanChoice(v), null);
  assert.equal(cleanChoice(word({ on: 'yes' })).on, false);
  assert.equal(cleanChoice(word({ tap: { message: 'x', letter: 'b' } })).tap, null);
  assert.equal(cleanChoice(word({ tap: { message: Q, letter: 'z' } })).tap, null);
});

test('while a tap waits: "Sending (b)…" with Undo, on every device, a card up or not', () => {
  const waits = state(word({ tap: { message: Q, letter: 'b', left: 9000 } }));
  assert.deepEqual(under([ask()], { state: waits }), { message: Q, mode: 'wait', letter: 'b', undo: true });
  assert.deepEqual(under([ask()], { state: waits, cardsUp: true }), { message: Q, mode: 'wait', letter: 'b', undo: true });
  assert.deepEqual(under([ask()], { state: { ...state(), busy: { what: 'tap', message: Q, letter: 'b' } } }), { message: Q, mode: 'wait', letter: 'b', undo: false }, 'on its way: no Undo until the server has it');
  assert.equal(under([ask()], { state: { ...waits, busy: { what: 'undo', message: Q, letter: 'b' } } }).undo, false, 'an Undo is tapped once');
  assert.equal(under([ask()], { state: { ...state(), busy: { what: 'undo', message: Q, letter: 'b' } } }), null, 'no buttons until its answer is in');
  assert.deepEqual([sendingWords('b'), UNDO_BUTTON], ['Sending (b)…', 'Undo']);
});

test('his bubble: "(b)", and the small line that says which message it answers', () => {
  assert.equal(choiceMark(tapped()), 'answers Jarvis, 9:14 PM');
  assert.equal(choiceMark(tapped({ meta: { ref: { ...tapped().meta.ref, sentAt: NOW - 11 * HOUR - 12 * HOUR } } })), 'answers Jarvis, Mon 10:15 PM');
  assert.deepEqual(choiceOn(tapped()), { message: Q, letter: 'b', sentAt: NOW - MIN });
  for (const m of [mine(), tapped({ from: 'jarvis' }), mine({ meta: { ref: { type: 'item', id: 'x' } } }), null]) assert.equal(choiceMark(m), null);
});

// ---- the desk ----

function desk({ online = true, answer = () => ({ ok: true, choice: word({ n: 2, tap: { message: Q, letter: 'b' } }) }), hash = async s => `hash of ${s.length}` } = {}) {
  const w = { online, calls: [], now: NOW, answer };
  const call = what => async body => { w.calls.push([what, body]); return w.answer(what, body); };
  w.d = createChoiceDesk({ api: { tap: call('tap'), undo: call('undo') }, hash, online: () => w.online, now: () => w.now });
  w.d.heard(word());
  w.note = (messages = [ask()]) => choiceNote({ state: w.d.get(), messages, now: w.now })?.text ?? null;
  w.under = (messages = [ask()]) => choicesUnder({ state: w.d.get(), messages, now: w.now });
  return w;
}
const no = (status, error, choice) => () => { throw Object.assign(new Error(error), { status, body: { error, ...(choice ? { choice } : {}) } }); };
const TAP = { message: Q, letter: 'b', text: ASK };

test('a tap sends the message, the letter and the hash of the text as drawn, and never the words', async () => {
  const w = desk();
  await w.d.tap(TAP);
  assert.deepEqual(w.calls, [['tap', { do: 'tap', message: Q, letter: 'b', shown: `hash of ${ASK.length}`, composedAt: NOW }]]);
  assert.deepEqual([w.under().mode, w.under().undo, w.note()], ['wait', true, null]);
  await w.d.undo({ message: Q, letter: 'b' });
  assert.deepEqual(w.calls[1], ['undo', { do: 'undo', message: Q }]);
});

test('one thing at a time: a second tap while the first is on its way sends nothing', async () => {
  const w = desk();
  const first = w.d.tap(TAP);
  await w.d.tap({ ...TAP, letter: 'a' });
  await w.d.undo({ message: Q, letter: 'b' });
  await first;
  assert.equal(w.calls.length, 1);
});

test('with no network nothing is sent, nothing is kept for later, and it says so', async () => {
  const w = desk({ online: false });
  await w.d.tap(TAP);
  assert.deepEqual(w.calls, []);
  assert.equal(w.note(), 'Your (b) was not sent. You\'re offline, and it is not waiting either. Tap again when you\'re back.');
  assert.equal(w.under().mode, 'ask', 'the buttons are there still');
  w.online = true;
  w.d.heard(word({ n: 2 }));
  assert.deepEqual(w.calls, [], 'and back on the network nothing goes by itself');
  assert.equal(w.note(), notSent('b', OFFLINE));
  await w.d.tap(TAP);
  assert.equal(w.note(), null, 'the next tap ends the line');
});

test('refused by the server: its words, and the buttons as the server now says', async () => {
  const w = desk({ answer: no(409, 'Jarvis has written since. Read it again.', word({ n: 5, on: false })) });
  await w.d.tap(TAP);
  assert.equal(w.note(), 'Your (b) was not sent. Jarvis has written since. Read it again.');
  assert.equal(w.under(), null);
  w.d.close(choiceNote({ state: w.d.get(), messages: [], now: NOW }).key);
  assert.equal(w.note(), null, 'closed');
});

test('no answer at all: it may have gone, and it says that until the server or the thread knows better', async () => {
  const w = desk({ answer: () => { throw new TypeError('Failed to fetch'); } });
  await w.d.tap(TAP);
  assert.equal(w.note(), 'JarvisOS did not answer, so your (b) may not have gone. If it did, it shows here.');
  assert.equal(w.note([ask(), tapped()]), null, 'it shows');
  w.d.heard(word({ n: 2, tap: { message: Q, letter: 'b' } }));
  assert.equal(w.note(), null, 'it waits');
  const bad = desk({ answer: no(502, 'HTTP 502') });
  await bad.d.tap(TAP);
  assert.equal(bad.note(), maybeSent('b'));
  const undo = desk();
  await undo.d.tap(TAP);
  undo.answer = () => { throw new TypeError('x'); };
  await undo.d.undo({ message: Q, letter: 'b' });
  assert.equal(undo.under().undo, true, 'it waits still, so Undo is there');
  undo.d.heard(word({ n: 3 }));
  assert.equal(undo.note(), maybeUndone('b'));
});

test('a page that can\'t hash sends nothing', async () => {
  const w = desk({ hash: async () => { throw new Error('no secure context'); } });
  await w.d.tap(TAP);
  assert.deepEqual([w.calls, w.note()], [[], notSent('b', NO_HASH)]);
});

test('dropped on the server while it waited: every page says why, until he closes it', () => {
  const w = desk();
  w.d.heard(word({ n: 2, tap: { message: Q, letter: 'b' } }));
  w.d.heard(word({ n: 3, lost: { message: Q, letter: 'b', at: NOW, say: 'Jarvis has written since. Read it again.' } }));
  assert.equal(w.note(), 'Your (b) was not sent. Jarvis has written since. Read it again.');
  w.d.close(`lost:${NOW}`);
  assert.equal(w.note(), null);
  w.d.heard(word({ n: 4, lost: { message: Q, letter: 'a', at: NOW + 1, say: 'x' } }));
  assert.equal(w.note(), 'Your (a) was not sent. x');
});

test('the server stopped while it waited: said after a moment, unless it had gone; an Undo is no stop', () => {
  const w = desk();
  w.d.heard(word({ n: 2, tap: { message: Q, letter: 'b' } }));
  w.d.heard(word({ run: 'r2', n: 0 }));
  assert.equal(w.note(), null, 'not yet: the thread may still bring it');
  w.now += LOOK_MS;
  assert.equal(w.note([ask(), tapped()]), null);
  assert.equal(w.note(), notSent('b', STOPPED));
  const u = desk();
  u.d.heard(word({ n: 2, tap: { message: Q, letter: 'b' } }));
  u.d.heard(word({ n: 3 }));
  u.d.heard(word({ run: 'r2', n: 0 }));
  u.now += LOOK_MS;
  assert.equal(u.note(), null);
});

test('an older word of the same server changes nothing, and an answer after the pairing ended neither', async () => {
  const w = desk();
  w.d.heard(word({ n: 7, tap: { message: Q, letter: 'b' } }));
  w.d.heard(word({ n: 6 }));
  assert.equal(w.under().mode, 'wait');
  let letGo;
  const late = desk({ answer: () => new Promise(ok => { letGo = ok; }) });
  const going = late.d.tap(TAP);
  await new Promise(ok => setImmediate(ok));
  late.d.clear();
  letGo({ ok: true, choice: word({ n: 2, tap: { message: Q, letter: 'b' } }) });
  await going;
  assert.deepEqual(late.d.get(), NO_CHOICE);
});

test('a new build\'s reload waits while a tap is on its way or waits, and for its line until he closes it, an hour at most', async () => {
  const w = desk();
  const holds = () => choiceHolds(w.d.get());
  const until = (messages = [ask()]) => lineHoldsUntil({ state: w.d.get(), messages });
  assert.equal(choiceHolds(NO_CHOICE), false);
  assert.deepEqual([holds(), until()], [false, null]);
  const going = w.d.tap(TAP);
  assert.equal(holds(), true, 'on its way');
  await going;
  assert.deepEqual([holds(), until()], [true, null], 'it waits');
  const ended = w.now;
  w.d.heard(word({ run: 'r2', n: 0 }));
  assert.deepEqual([w.note(), holds(), until()], [null, false, ended + HOUR], 'the server came back: its line is about to come');
  assert.equal(until([ask(), tapped()]), null, 'it had gone');
  w.now += LOOK_MS;
  assert.deepEqual([w.note(), until()], [notSent('b', STOPPED), ended + HOUR], 'an hour from the line, however long it stands');
  w.d.close(choiceNote({ state: w.d.get(), messages: [ask()], now: w.now }).key);
  assert.equal(until(), null);
  w.d.heard(word({ run: 'r2', n: 1, lost: { message: Q, letter: 'a', at: NOW + 7, say: 'x' } }));
  assert.deepEqual([until(), LINE_HOLD_MS], [NOW + 7 + HOUR, HOUR]);
});

test('that line holds the reload back, but is nothing unsent: the device check starts beside it', t => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = { activeElement: null };
  t.after(() => { if (had) Object.defineProperty(globalThis, 'document', had); else delete globalThis.document; });
  holdReload('chat-choice-line', true, { unsent: false });
  assert.equal(somethingUnsent('device-check'), false);
  holdReload('chat-choice', true);
  assert.deepEqual([somethingUnsent('device-check'), somethingUnsent('chat-choice')], [true, false], 'a tap that waits is');
  holdReload('chat-choice', false);
  holdReload('chat-choice-line', false);
  assert.equal(somethingUnsent('device-check'), false);
  // A reload goes by every hold, of either kind.
  assert.match(src('orbit/buildWatch.js'), /const isBusy = \(\) => holds\.size > 0 \|\| isTyping\(document\.activeElement\);/);
});

test('a question about a step has the line that a tap only picks, under its buttons; any other has none', () => {
  const step = text => under([ask({ text })])?.step;
  assert.equal(step(ASK), false);
  for (const text of ['Which account?\n(a) The first\n(b) The second', 'I can install it. When?\n(a) Now\n(b) Tonight', '(a) Land it now\n(b) Wait', '(a) Leave the setting\n(b) Wait']) assert.equal(step(text), true, text);
  assert.equal(under([ask({ text: 'Install it?\n(a) Yes\n(b) No' })]), null);
  assert.equal(PICKS, 'A tap picks. It is not your go-ahead.');
  const s = src('orbit/Choices.jsx');
  assert.match(s, /\{view\.step && <p id="o-choices-step" className="o-choices-step">\{PICKS\}<\/p>\}/);
  assert.match(s, /aria-describedby=\{view\.step \? 'o-choices-step' : undefined\}/);
});

// ---- how it is drawn and wired ----

test('the buttons: held for 700 ms after they came, moved or scrolled, asked again at the tap; the words are text', () => {
  const s = src('orbit/Choices.jsx');
  // Another question over the same choices starts the pause again: the view as a whole, its text too.
  assert.match(s, /const shape = JSON\.stringify\(view\);/);
  const other = under([ask({ text: ASK.replace('Two ways', 'Two bad ways') })]), was = under([ask()]);
  assert.deepEqual(other.choices, was.choices);
  assert.notEqual(JSON.stringify(other), JSON.stringify(was));
  assert.equal(HOLD_MS, 700);
  assert.match(s, /const fresh = useHeld\(shape, HOLD_MS\);\s*const place = usePlace\(HOLD_MS\);\s*const scroll = useScrolled\(HOLD_MS\);\s*const off = fresh \|\| place\.held \|\| scroll\.on;/);
  assert.match(s, /const tap = act => \(\) => \{ if \(off \|\| scroll\.now\(\) \|\| !place\.free\(\)\) return; tapped\.current = true; act\(\); \};/);
  assert.equal(s.match(/onClick=\{tap\(/g).length, 2);
  assert.equal(s.match(/onClick/g).length, 2);
  assert.equal(s.match(/ref=\{place\.row\}/g).length, 2);
  assert.match(s, /<bdi className="o-choice-words">\{c\.label\}<\/bdi>/);
  assert.doesNotMatch(s, /dangerouslySetInnerHTML|style=/);
});

test('the wiring: each status, the pairing\'s end, one message\'s row, no confirmed re-send', () => {
  const chat = src('orbit/Chat.jsx'), hook = src('orbit/useChat.js');
  assert.match(hook, /setStatus\(s\);\s*choiceDesk\.heard\(s\?\.choice\);/);
  assert.match(hook, /const lineUntil = lineHoldsUntil\(\{ state: choice, messages \}\);\s*useEffect\(\(\) => \{\s*const left = lineUntil === null \? 0 : Math\.min\(lineUntil - Date\.now\(\), LINE_HOLD_MS\);\s*if \(left <= 0\) return undefined;\s*holdReload\('chat-choice-line', true, \{ unsent: false \}\);\s*const timer = setTimeout\(\(\) => holdReload\('chat-choice-line', false\), left\);\s*return \(\) => \{ clearTimeout\(timer\); holdReload\('chat-choice-line', false\); \};\s*\}, \[lineUntil\]\);/);
  assert.match(hook, /const choice = useChoiceDesk\(\);\s*const choosing = choiceHolds\(choice\);\s*useEffect\(\(\) => \{\s*holdReload\('chat-choice', choosing\);\s*return \(\) => holdReload\('chat-choice', false\);\s*\}, \[choosing\]\);/);
  assert.match(hook, /choiceDesk\.clear\(\);\s*names\.clear\(\);/);
  assert.match(chat, /const choices = tried\('choices', \(\) => choicesUnder\(\{ state: choiceState, messages, now, cardsUp \}\), null\);/);
  assert.match(chat, /choices=\{choices !== null && choices\.message === row\.message\.id \? choices : null\}/);
  assert.match(chat, /\{mine && choiceMark\(m\) && <span className="o-chat-via">\{choiceMark\(m\)\}<\/span>\}/);
  assert.match(src('orbit/chatApi.js'), /sendChoice = body => fetch\('\/api\/chat\/choice',\s*\{ method: 'POST', headers: JSON_HEADERS, body: JSON\.stringify\(body\), signal: AbortSignal\.timeout\(ANSWER_TIMEOUT_MS\) \}\)\.then\(answer\);/);
  assert.doesNotMatch(src('lib/orbit/chat-choices.js'), /confirmed|localStorage|setInterval|setTimeout/);
});

test('its row in Switches says what it does, and each way of it', () => {
  const v = switchesView({ approver: true, passkey: true, rows: [{ id: 'choices', value: 'on', from: 'config', at: null, by: null, odd: false, can: true }] });
  assert.deepEqual(v.rows.map(r => [r.name, r.state, r.source, r.choices.map(c => c.value)]), [['Answer buttons in Chat', 'on', CHOICES_ABOUT, ['off']]]);
  assert.deepEqual(['on', 'off'].map(value => choiceLabel({ id: CHOICES_ROW }, { value })), ['Turn it on', 'Turn it off']);
});
