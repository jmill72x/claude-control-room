// The question of the day at the end of the Chat ("single pane" build 60; src/lib/orbit/story-row.js,
// chat-turn.js, story-place.js; StoryRow.jsx, storyBox.js): whose turn it is there, what the row shows,
// when it keeps away, and the message box while he answers. The words, the parts and the sends are
// orbit-story-question.test.js's, the server's half server/test/story-question.test.mjs's. Every
// question, answer and message is invented; the storage and the server are the test's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { asksHim, whoseTurn } from '../src/lib/orbit/chat-turn.js';
import { ANSWER, LINE_ACTS, NOTE_GOES, NOTE_HERE, NOTE_KEPT, NOTE_STAYS, OK_JARVIS, TALK_MS, answerBlock, discardWords, editedAt, isAnswer, isBegun, noteKeptLine, okVoice, okWritten, rowWaits, sameBox, storyRow, storySetting, stripWords } from '../src/lib/orbit/story-row.js';
import { isGoAhead } from '../src/lib/orbit/choice-rule.js';
import { isOldSend, sendBody, unsentWords } from '../src/lib/orbit/chat.js';
import { unsentLine } from '../src/lib/orbit/send-files.js';
import { noteForSend } from '../src/lib/orbit/voice.js';
import { composedAtOf, sendMeta, staleSend } from '../../server/lib/chat-late.mjs';
import { leadText } from '../../server/lib/lead-text.mjs';
import { OFF_NOTE, PARTS_MAX, PART_MAX, TOO_LONG, answerBox, createStoryDesk } from '../src/lib/orbit/story-question.js';
import { STORY_IN_CHAT } from '../src/lib/orbit/story-place.js';
import { CHOICE_AGE_MS } from '../src/lib/orbit/chat-choices.js';
import { EMPTY_DRAFT, createDraft, earlier } from '../src/lib/orbit/chat-draft.js';
import { createOutBox } from '../src/lib/orbit/out-box.js';
import { holdsBack } from '../src/lib/orbit/new-here.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const NOW = new Date(2026, 5, 1, 11, 5).getTime(); // Mon, Jun 1, 2026
const KITE = { id: 'kite', shown: 'a'.repeat(16), text: 'Tell me about a time a kite got away.' };
const CANOE = { id: 'canoe', shown: 'b'.repeat(16), text: 'Tell me about a time a canoe sank.' };
const said = (over = {}) => ({ day: '2026-06-01', mode: 'ask', question: KITE, time: null, zone: 'UTC', skips: 0, to: [], online: true, ...over });
const sentAt = (at = NOW, over = {}) => said({ mode: 'answered', question: null, sent: { at, queued: false }, next: '2026-06-02', ...over });
const fail = (status, body = null) => Object.assign(new Error('x'), { status, body });
const tick = () => new Promise(ok => setImmediate(ok));

// One device's storage and a server; `open()` is a page of it.
function device(story = said()) {
  const kept = new Map();
  const d = {
    now: NOW, story, sent: [], sets: [], fails: null, set: null, send: async () => ({ id: 'm_1' }), kept,
    open() {
      const desk = createStoryDesk({
        api: {
          get: async () => { if (d.fails) throw d.fails; return { story: d.story }; },
          set: async b => { d.sets.push(b); if (d.set) d.story = d.set(b); return { story: d.story }; },
          send: b => { d.sent.push(b); return d.send(b); }
        },
        store: () => ({ getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) }),
        now: () => d.now, zone: () => 'UTC', setTimer: fn => setImmediate(fn)
      });
      const row = (over = {}) => storyRow({ state: desk.get(), now: d.now, ...over });
      const ref = q => ({ type: 'story', id: q.id, shown: q.shown, title: q.text ?? q.question, asks: null });
      const type = (q, text) => desk.write({ id: q.id, shown: q.shown, question: q.text }, text);
      return { desk, row, ref, type, box: q => answerBox(desk.get(), ref(q)) };
    }
  };
  return d;
}

// ---- whose turn ----

const J = (text, over = {}) => ({ id: 'm_1', seq: 1, from: 'jarvis', kind: 'chat', text, at: NOW - 60e3, ...over });
const ME = (text, over = {}) => ({ id: 'm_2', seq: 2, from: 'jeff', kind: 'chat', text, at: NOW - 30e3, ...over });
const QUIET = { tone: 'online' };
const turn = over => whoseTurn({ cardsUp: false, banner: QUIET, choices: null, lost: null, messages: [J('Done.')], now: NOW, story: null, ...over });
const ASK = { kind: 'ask' };

test('an approval card, answer buttons and a question of Jarvis\'s go before both; then the question of the day; then the new thing', () => {
  assert.equal(turn({}), 'new');
  assert.equal(turn({ story: ASK }), 'story');
  assert.equal(turn({ story: undefined }), 'reading', 'neither, until the question is read');
  const asks = [J('Paint it red or blue?')], choices = { options: [] };
  for (const story of [ASK, null, undefined]) {
    assert.equal(turn({ story, cardsUp: true, choices, lost: 'x', messages: asks }), 'card');
    assert.equal(turn({ story, banner: { tone: 'waiting' } }), 'card', 'a request the page has no card for yet');
    assert.equal(turn({ story, choices, messages: asks }), 'choices');
    assert.equal(turn({ story, lost: 'Not sent.' }), 'choices');
    assert.equal(turn({ story, messages: asks }), 'question');
    assert.equal(turn({ story, refused: true }), 'refused', 'the line about cards that refused themselves');
    assert.equal(turn({ story, refused: true, cardsUp: true }), 'card', 'an open card before that too');
    assert.equal(turn({ story, open: 'first' }), 'open', 'an earlier question that is still open');
    assert.equal(turn({ story, open: 'beside' }), turn({ story }), 'which holds nothing back when it has done so for long');
    for (const open of ['first', 'beside', false]) assert.equal(turn({ story, open, messages: asks }), 'question', 'the last message asks: that one');
    assert.equal(turn({ story, open: 'first', refused: true }), 'refused');
    assert.equal(turn({ story, open: 'first', choices }), 'choices');
    assert.equal(turn({ story, open: 'first', cardsUp: true }), 'card');
  }
});

test('the line about a new thing is held on every turn but its own, so the two are never there together', () => {
  const about = t => ({ cardsUp: t !== 'new' && t !== 'reading', choices: null, lost: null, jump: null, away: false, banner: QUIET, messages: [J('Done.')], draft: EMPTY_DRAFT, box: { adding: 0, aside: null, noting: false } });
  for (const t of ['card', 'choices', 'question', 'refused', 'open', 'story']) assert.equal(holdsBack(about(t)), 'card', t);
  const chat = src('orbit/Chat.jsx');
  assert.equal(chat.match(/whoseTurn\(/g).length, 1, 'one place asks');
  assert.match(chat, /const turn = tried\('story', \(\) => whoseTurn\(\{ cardsUp, banner, choices, lost: choiceLost, messages, now, refused: refused\.up, open: open\.up, story: tale\.view \}\), 'reading'\);/);
  assert.match(chat, /const storyUp = useRowUp\(turn === 'story' && !tale\.waits, here && jump === null && at === null\);/);
  assert.match(chat, /ready=\{here && turn !== 'reading'\}/);
  assert.match(chat, /about=\{\{ cardsUp: turn !== 'new' && turn !== 'reading',/);
  // It goes in the very draw in which its turn does, and stands in the thread: before the bottom bar, with the cards in that.
  assert.match(src('orbit/StoryRow.jsx'), /return wanted && on;\n\}/);
  assert.match(chat, /<\/ol>\n\s*<RefusedHere [^\n]*\/>\n\s*\{storyUp && <StoryRow [^\n]*\/>\}\n\s*<div className="o-chat-bottom" ref=\{bottom\}/);
});

test('a question of his: one that ends a sentence in what Jarvis said last, not older than its buttons would be', () => {
  for (const text of ['Shall I?', 'Shall I? Say when.', '**Red or blue?**', 'He asked "why?" and left.', 'First.\n\nSecond?\n\n- red\n- blue']) assert.equal(asksHim([J(text)], NOW), true, text);
  for (const text of ['Done.', '', 'See https://example.com/a?b=c for it.', 'Run `ls ? now` first.','> Shall I?\n\nI did.', '```\nwhy?\n```\nDone.']) assert.equal(asksHim([J(text)], NOW), false, text);
  assert.equal(asksHim([J('Shall I?'), ME('Yes.')], NOW), false, 'answered');
  assert.equal(asksHim([J('Done.'), ME('Is it?')], NOW), false, 'a question he asks waits for Jarvis, not for him');
  assert.equal(asksHim([J('Shall I?', { meta: { routine: 'digest' } })], NOW), false);
  assert.equal(asksHim([J('Shall I?', { at: NOW - CHOICE_AGE_MS })], NOW), true);
  assert.equal(asksHim([J('Shall I?', { at: NOW - CHOICE_AGE_MS - 1 })], NOW), false);
  assert.equal(asksHim([], NOW), false);
});

// ---- when it keeps away ----

const BOX = { adding: 0, aside: null, noting: false };
test('with anything in the message box, or a voice note running, there is no row', () => {
  const waits = (draft = {}, box = {}, messages = [J('Done.')]) => rowWaits({ draft: { ...EMPTY_DRAFT, ...draft }, box: { ...BOX, ...box }, messages, now: NOW });
  assert.equal(waits(), false);
  for (const draft of [{ text: 'a' }, { text: ' ' }, { files: [{}] }, { replyTo: 'm_1' }, { ref: { type: 'item' } }]) assert.equal(waits(draft), true, JSON.stringify(draft));
  for (const box of [{ adding: 1 }, { aside: {} }, { noting: true }]) assert.equal(waits({}, box), true, JSON.stringify(box));
  // A message of his that Jarvis may still be answering, or one that has not gone.
  assert.equal(waits({}, {}, [ME('Hello')]), true);
  assert.equal(waits({}, {}, [ME('Hello', { at: NOW - TALK_MS })]), false);
  assert.equal(waits({}, {}, [ME('Hello', { seq: null, at: NOW - TALK_MS })]), true);
  assert.equal(waits({}, {}, [ME('It fell.', { meta: { ref: { type: 'story', id: 'kite' } } })]), false, 'the answer itself: "Told" may stand under it');
});

// ---- the row ----

test('the question with its three buttons; none before the server is heard, with the questions off, or while he answers', async () => {
  const d = device(), p = d.open();
  assert.equal(p.row(), null);
  assert.equal(await p.desk.load(), true);
  assert.deepEqual(p.row(), { kind: 'ask', id: 'kite', shown: KITE.shown, question: KITE.text, held: false, title: 'Today\'s question, for your posts', note: null, say: null });
  assert.equal(p.row({ ref: p.ref(KITE) }), null, 'it stands over the message box');
  assert.equal(p.row({ ref: { type: 'item' } }).kind, 'ask');
  for (const mode of ['empty', 'unread', 'closed', 'none', 'skipped', 'swapping', 'stopped']) { d.story = said({ mode, question: null, next: null }); await p.desk.load(); assert.equal(p.row(), null, mode); }
  d.story = null; await p.desk.load();
  assert.equal(p.row({ spoke: true }), null);
});

test('a server that is not reached leaves no row: a read says whether it was heard', async () => {
  const d = device(), p = d.open();
  for (const err of [new Error('offline'), fail(500)]) { d.fails = err; assert.equal(await p.desk.load(), false); assert.equal(p.row(), null); }
  for (const err of [fail(401), fail(404)]) { d.fails = err; assert.equal(await p.desk.load(), true); assert.equal(p.row(), null); }
  assert.match(src('orbit/StoryRow.jsx'), /read === null \? undefined : read === false \? null : tried\('story', \(\) => storyRow\(/);
});

test('what the row says of itself: brought back, the pause that is near, and the fifth Not today', async () => {
  const d = device(said({ kept: true })), p = d.open();
  await p.desk.load();
  assert.match(p.row().say, /not put another question here yet/);
  d.story = said({ skips: 4 }); await p.desk.load();
  assert.equal(p.row().say, 'One more "Not today" pauses the questions.');
  d.set = () => said({ mode: 'stopped', question: null, next: null, skips: 5 });
  await p.desk.tap({ skip: true });
  assert.equal(d.sets.at(-1).skip, true);
  assert.equal(p.row(), null, 'on a visit that did not ask him, no word of it');
  const line = p.row({ spoke: true });
  assert.deepEqual([line.kind, line.act, LINE_ACTS[line.act]], ['line', 'on', ['Turn it on', { on: true }]]);
  assert.deepEqual([storySetting(p.desk.get()).label, storySetting(p.desk.get()).act], ['Turn it on', { on: true }], 'and Chat\'s settings have the way back on every visit');
});

test('Not today, Another, and an answer: the line that is left, on the visit that asked', async () => {
  const d = device(sentAt()), p = d.open();
  await p.desk.load();
  assert.equal(p.row(), null);
  assert.equal(p.row({ spoke: true }).say, 'Told 11:05 AM');
  d.story = sentAt(NOW, { online: false, sent: { at: NOW, queued: true } }); await p.desk.load();
  assert.equal(p.row({ spoke: true }).say, 'Told 11:05 AM. Jarvis is away and gets it when he is back.');
  d.story = said({ mode: 'skipped', question: null, next: '2026-06-02' }); await p.desk.load();
  assert.deepEqual([p.row({ spoke: true }).say, p.row({ spoke: true }).act], ['Not today. The next question comes tomorrow.', 'back']);
  assert.deepEqual(LINE_ACTS.back, ['Bring it back', { skip: false }]);
  d.story = said({ mode: 'swapping', question: null, next: null }); await p.desk.load();
  assert.equal(p.row({ spoke: true }).kind, 'line');
  d.story = said({ mode: 'filing', question: null, next: null, sent: { at: NOW - 60e3, queued: false } }); await p.desk.load();
  assert.equal(p.row().kind, 'line', 'what holds the next question back is said on every visit');
});

test('answered on the other device meanwhile: the question goes from this one, and words already written stay with their way to go', async () => {
  const d = device(), p = d.open();
  await p.desk.load();
  assert.equal(p.row().kind, 'ask');
  d.story = sentAt(); await p.desk.load();
  assert.equal(p.row(), null);
  d.story = said(); await p.desk.load();
  p.type(KITE, 'It fell in the sea.');
  d.story = sentAt(); await p.desk.load(); await tick();
  assert.deepEqual([p.box(KITE).today, p.box(KITE).text, p.box(KITE).canSend], [false, 'It fell in the sea.', true]);
  assert.deepEqual([p.row().kind, p.row().title], ['kept', 'Not sent yet, for an earlier question']);
  assert.match(src('orbit/StoryRow.jsx'), /messages\.findLast\(m => m\.meta\?\.ref\?\.type === 'story'\)\?\.id/, 'its message in the thread has the page look again');
});

test('a question with markup, a link or an id is text, letter for letter', async () => {
  const text = '<img src=x onerror=alert(1)> **Tell** me about [a time](https://example.com) `0a1b2c3d` <b>it</b> went wrong.';
  const d = device(said({ question: { ...KITE, text } })), p = d.open();
  await p.desk.load();
  assert.equal(p.row().question, text);
  const jsx = src('orbit/StoryRow.jsx');
  assert.match(jsx, /<bdi>\{view\.question\}<\/bdi>/);
  assert.match(jsx, /<bdi className="o-qstrip-q" tabIndex=\{0\}>\{about\.title\}<\/bdi>/);
  assert.doesNotMatch(jsx, /dangerouslySetInnerHTML|Markdown\b(?!, no)|IdName|<a |console\.|Notification|fetch\(|scrollTo|scrollTop =/);
});

// ---- the words ----

test('his words are kept with their question over a reload, also when it is another day\'s, and are thrown away only on the second tap', async () => {
  const d = device();
  let p = d.open();
  await p.desk.load();
  p.type(KITE, 'It fell in the sea.');
  p = d.open(); await p.desk.load();
  assert.deepEqual([p.row().kind, p.row().words, p.row().title, p.box(KITE).text], ['kept', 5, 'Today\'s question, for your posts', 'It fell in the sea.']);
  d.now += 24 * 3600e3; d.story = said({ day: '2026-06-02', question: CANOE });
  p = d.open(); await p.desk.load();
  assert.deepEqual([p.row().kind, p.row().id, p.row().question], ['kept', 'kite', KITE.text], 'before the new question, which waits');
  assert.equal(stripWords({ box: { ...p.box(KITE), note: null }, blocked: null, voice: false, unkept: false }).top, 'Answers an earlier question');
  p.desk.discard('kite');
  assert.deepEqual([p.row().kind, p.row().id], ['ask', 'canoe']);
  const jsx = src('orbit/StoryRow.jsx');
  assert.equal(jsx.match(/story\.discard\(/g).length, 1);
  assert.match(jsx, /\{view\.kind === 'kept' && asking && \([\s\S]*?story\.discard\(view\.id\)/);
  assert.deepEqual([discardWords(1), discardWords(5), discardWords(0)], ['Discard this word', 'Discard these 5 words', 'Discard the rest']);
  d.story = null; p.type(KITE, 'Again.'); await p.desk.load();
  assert.deepEqual([p.row().kind, p.row().note], ['kept', OFF_NOTE], 'with the questions off, his words can still be read');
});

test('Send: today\'s question is answered at once, the words are gone from the device, and one that fails keeps them', async () => {
  const d = device(), p = d.open();
  await p.desk.load();
  p.type(KITE, 'It fell in the sea.');
  await tick();
  d.send = async () => { throw fail(500); };
  await p.desk.send('kite');
  assert.deepEqual([p.box(KITE).text, p.row().kind, typeof p.box(KITE).note], ['It fell in the sea.', 'kept', 'string']);
  let during = null;
  d.send = async () => { during = p.box(KITE); return { id: 'm_1' }; };
  d.fails = new Error('offline'); // the read after it does not come through
  await tick(); await p.desk.send('kite');
  assert.equal(during.sending, true);
  assert.deepEqual(d.sent.at(-1).ref, { type: 'story', id: 'kite', shown: KITE.shown });
  assert.equal(p.row({ spoke: true }).say, 'Told 11:05 AM', 'the question is not asked again');
  assert.equal(p.box(KITE).text, '');
});

test('a long answer is taken whole, and one too long to go is kept and says so over the box', async () => {
  const d = device(), p = d.open();
  await p.desk.load(); await tick();
  const most = 'x'.repeat(PART_MAX * PARTS_MAX);
  p.type(KITE, most); await tick();
  assert.deepEqual([p.box(KITE).canSend, p.box(KITE).text.length], [true, most.length]);
  p.type(KITE, `${most}x`); await tick();
  assert.deepEqual([p.box(KITE).canSend, p.box(KITE).text.length], [false, most.length + 1]);
  assert.ok([p.box(KITE).note, p.box(KITE).more].includes(TOO_LONG));
});

// ---- the message box ----

function chatBox() {
  const draft = createDraft();
  const box = createOutBox({ draft, setTimer: () => 1, clearTimer: () => {} });
  return { draft, box };
}

test('Answer takes an empty box alone, names the question there and holds Send for the tap that did it', () => {
  const ref = { type: 'story', id: 'kite', shown: KITE.shown, title: KITE.text, asks: null };
  const a = chatBox();
  assert.equal(a.box.answer(ref), true);
  assert.deepEqual([a.draft.get().ref, a.draft.get().text, a.box.get().held], [ref, '', true]);
  assert.equal(a.box.answer({ ...ref, id: 'canoe' }), false, 'nor over another answer');
  for (const put of [b => b.draft.setText('Buy milk'), b => b.draft.setFiles([{ id: 1 }]), b => b.draft.setRef({ type: 'item', id: 'x' })]) {
    const b = chatBox();
    put(b);
    const was = b.draft.get();
    assert.equal(b.box.answer(ref), false);
    assert.equal(b.draft.get(), was, 'what was there is there, untouched');
  }
  assert.deepEqual([isAnswer(ref), isAnswer({ type: 'item' }), isAnswer(null)], [true, false, false]);
});

test('an answer\'s words are never the message\'s, nor the other way round: one door writes, one sends', () => {
  const chat = src('orbit/Chat.jsx'), box = src('orbit/storyBox.js');
  assert.match(chat, /const \{ setFiles, setRef \} = draft;\nconst setText = writeBox;/);
  assert.doesNotMatch(chat, /draft\.setText/);
  assert.match(chat, /const text = answer \? answer\.text : plain;/);
  assert.match(chat, /if \(answer\) \{ if \(answer\.tried \|\| !isGoAhead\(text\)\) sendAnswer\(true\); else setOkFor\(\{ id: ref\.id, text \}\); return; \}\n\s*chat\.send\(/, 'before chat.send, which has the message');
  assert.match(chat, /if \(asStory\) sendBox\(\);\n(?:\s*\/\/[^\n]*\n)*\s*else \{ chat\.send\(\{ text: text\.trim\(\), [^\n]*\}\); dropAnswer\(\); \}/);
  assert.match(chat, /const pasteResult = async \(id, command\) => \{\n\s*if \(answer\) \{/);
  // The clipboard's answer takes its time: he may have tapped Answer by then.
  assert.match(chat, /await readClip\([^\n]*\n\s*if \(reads\.current[^\n]*\n\s*if \(boxNow\(\) !== null\) \{ setPasted\(\{ note: PASTE_ELSEWHERE, added: null \}\); return; \}/);
  assert.doesNotMatch(box.replace(/^\s*\/\/.*$/gm, ''), /chat\.send|localStorage/);
  // The box empties once the server has the answer, not at the tap: with a card up it keeps its height, from before the send.
  assert.match(chat, /if \(cardsRef\.current\) \{ still\.current = true; setFolded\(true\); \}\n\s*if \(asStory\) sendBox\(\);/);
  // The question can't be put back while a note's words are on their way, and putting it back drops no recording.
  assert.match(chat, /<AnswerStrip about=\{ref\} [^\n]* tight=\{cardsUp\} busy=\{notePending\(note\)\} onBack=\{\(\) => \{ setPasted\(null\);/);
  assert.match(src('orbit/StoryRow.jsx'), /aria-label=\{PUT_BACK\} disabled=\{box\.sending \|\| busy\}/);
  // Answer itself sends nothing: only Send and Enter reach sendBox.
  assert.doesNotMatch(src('orbit/StoryRow.jsx'), /sendBox|story\.send|chat\.send/);
  assert.match(src('orbit/StoryRow.jsx'), /\{button\(ANSWER, \(\) => openAnswer\(view\), ' o-cbtn-primary'\)\}/);
  assert.equal(ANSWER, 'Answer');
});

test('nothing goes with an answer but its words, and the strip says why Send waits', () => {
  const free = { files: 0, preparing: 0, replyTo: false, audio: false };
  assert.equal(answerBlock(free), null);
  for (const [k, v] of [['files', 1], ['preparing', 1], ['replyTo', true], ['audio', true]]) assert.equal(typeof answerBlock({ ...free, [k]: v }), 'string', k);
  const box = { today: true, sending: false, note: null, more: null };
  const strip = over => stripWords({ box, blocked: null, voice: false, unkept: false, notKept: 'Not kept.', ...over });
  assert.deepEqual([strip().top, strip().bad], ['Answers today\'s question', false]);
  // What stays on the device is the typed words; a recording does not, and the strip says so.
  assert.equal(strip().say, 'Type or dictate, then tap Send. Until then your words stay on this device.');
  assert.match(strip({ mic: true }).say, /^Type, dictate or record, .* typed words stay on this device\. A recording goes to the Mac, which deletes it after about an hour\.$/);
  assert.equal(strip({ mic: true, voice: true }).say, 'Jarvis gets your words, not the recording. The Mac deletes that after about an hour.');
  assert.match(src('orbit/Chat.jsx'), /<AnswerStrip [^\n]* mic=\{voiceOn\}/);
  assert.deepEqual(strip({ unkept: true }), { top: 'Answers today\'s question', say: 'Not kept.', bad: true });
  assert.equal(strip({ blocked: 'No.', unkept: true }).say, 'No.');
  assert.equal(strip({ box: { ...box, sending: true, label: 'Sending' }, blocked: 'No.' }).say, 'Sending');
  assert.match(src('orbit/Chat.jsx'), /\? answer\.canSend && blocked === null && !noteWaits\(note\)/);
});

// ---- the page's own box: a voice note, an answer not begun, an OK ----

// storyBox.js with a storage and a server of the test's own; one page, so the tests start it over.
async function page(story = said()) {
  const kept = new Map(), sent = [];
  globalThis.window = { localStorage: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) } };
  let post = async () => ({ id: 'm_1' });
  globalThis.fetch = async (url, init) => {
    if (url === '/api/story') return { ok: true, json: async () => ({ story }) };
    sent.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: post };
  };
  const box = await import('../src/orbit/storyBox.js');
  const { story: desk } = await import('../src/orbit/storyDesk.js');
  const { draft } = await import('../src/orbit/chatDraft.js');
  draft.set(EMPTY_DRAFT);
  desk.hide();
  await desk.load();
  const on = q => draft.setRef({ type: 'story', id: q.id, shown: q.shown, title: q.text, asks: null });
  return { ...box, kept, desk, draft, sent, on, words: q => desk.get().drafts[q.id]?.text ?? '', ref: () => draft.get().ref, posts: fn => { post = fn; } };
}
const ITEM = { type: 'item', id: 'x', title: 'The shed door', shown: 'c'.repeat(16) };

test('a voice note\'s words go to what it was begun for, whatever stands over the box by then', async () => {
  const p = await page();
  p.on(KITE);
  p.writeBox('It was windy.');
  const mine = p.boxNow();
  assert.equal(sameBox(mine, p.ref()), true);
  p.draft.setRef(ITEM); // Ask Jarvis, on an item
  p.writeBox('What is left here?');
  assert.equal(sameBox(mine, p.ref()), false);
  assert.equal(p.keepNote(mine, ' The string broke. '), true);
  assert.deepEqual([p.words(KITE), p.draft.get().text, p.ref()], ['It was windy. The string broke.', 'What is left here?', ITEM]);
  assert.match(p.kept.values().next().value, /The string broke/, 'and on the device, as typed words are');
  // Nothing over the box, and another question there.
  p.draft.setRef(null);
  assert.deepEqual([sameBox(mine, null), sameBox(null, null), sameBox(null, ITEM)], [false, true, true]);
  p.on(CANOE);
  assert.deepEqual([sameBox(mine, p.ref()), sameBox(null, p.ref())], [false, false]);
  p.keepNote(mine, 'Then it sank.');
  assert.deepEqual([p.words(KITE), p.words(CANOE)], ['It was windy. The string broke. Then it sank.', '']);
  // One begun for a message stays the message's.
  p.keepNote(null, 'Please.');
  assert.deepEqual([p.draft.get().text, p.words(CANOE)], ['What is left here? Please.', '']);
});

test('a failed note\'s words keep the time they were spoken in the message, the oldest of two', async () => {
  const p = await page(), at = () => p.draft.get().written;
  p.keepNote(null, 'Yes.', null, 5000); assert.deepEqual([p.draft.get().text, at()], ['Yes.', 5000]);
  p.keepNote(null, 'And no.', null, 7000); assert.equal(at(), 5000);
  p.keepNote(null, 'Now.'); assert.equal(at(), 5000);
  p.keepNote(null, 'Then.', { title: 'The bins', at: 1 }, 4000); assert.deepEqual([at(), p.draft.get().was.title], [4000, 'The bins']);
  // An answer's go to the question's own draft, on the device, until he writes on; no time ahead of now.
  const edited = () => [p.desk.get().drafts.kite.edited, JSON.parse(p.kept.values().next().value).drafts[0].edited];
  p.draft.clear(); p.on(KITE); p.keepNote(p.boxNow(), 'Yes.', null, 5000);
  assert.deepEqual([p.words(KITE), at(), edited()], ['Yes.', null, [5000, 5000]]);
  const from = Date.now(); p.writeBox('Yes. It flew.'); assert.ok(edited().every(t => t >= from));
  p.keepNote(p.boxNow(), 'High.'); assert.ok(edited().every(t => t >= from));
  p.keepNote(p.boxNow(), 'Far.', null, from + 9e6); assert.ok(edited().every(t => t >= from && t <= Date.now()));
});

test('a note that comes while that answer is being sent is not taken then, and is once it went', async () => {
  const p = await page();
  p.on(KITE); p.writeBox('It was windy.');
  const mine = p.boxNow();
  let done;
  p.posts(() => new Promise(ok => { done = () => ok({ id: 'm_1' }); }));
  await tick(); await new Promise(ok => setTimeout(ok, 750)); // the hold after a change of the card
  const going = p.sendBox();
  await tick();
  assert.equal(p.desk.get().busy, 'kite');
  assert.equal(p.keepNote(mine, 'The string broke.'), false);
  done(); await going;
  assert.equal(p.keepNote(mine, 'The string broke.'), true);
  assert.equal(p.words(KITE), 'The string broke.');
});

test('words that the device could not store are never called kept in the row', () => {
  const row = (d, saved, off = false) => storyRow({ state: { can: !off, off, said: null, held: false, busy: null, note: null, saved, drafts: { kite: { id: 'kite', shown: 'a', question: 'A kite?', text: 'It flew off.', done: 0, edited: 5, note: null, ...d } } }, now: 9 }).say;
  assert.equal(row({}, true), 'Your answer so far, 3 words, is kept on this device.');
  assert.equal(row({}, false), 'Your answer so far, 3 words, is on this page only: send it before you close or reload the page.');
  // Off on the server it can't be sent: it never asks for that.
  assert.equal(row({}, false, true), 'Your answer so far, 3 words, is on this page only: copy it before you close or reload the page.');
  assert.equal(row({}, true, true), 'Your answer so far, 3 words, is kept on this device.');
  assert.equal(row({ done: 1 }, true),'Part of your answer is with Jarvis. The rest is kept on this device.');
  assert.equal(row({ done: 1 }, false), 'Part of your answer is with Jarvis. The rest is on this page only: send it before you close or reload the page.');
});

test('the page keeps a note to its own: the recording goes with nothing else, and nothing drops one that failed', () => {
  const chat = src('orbit/Chat.jsx');
  // The rest of the rule is the page's (voice-desk.js; orbit-voice-desk.test.js).
  assert.match(chat, /const beginNote = \(\) => \{ desk\.start\(boxNow\(\), replyTo && quoteLine\(replyTo\)\); \};/);
  assert.equal(chat.match(/desk\.start\b/g).length, 1, 'no other way to begin one');
  assert.match(chat, /onClick=\{beginNote\}/);
  assert.match(chat, /const strayed = note\.phase !== 'idle' && \(!sameBox\(noteFor, ref\) \|\| noteApart\(note, box\)\);/);
  assert.match(chat, /const noteHeld = !strayed && /);
  assert.match(chat, /const noteSend = strayed \? null : noteForSend\(note, text\);/);
  assert.equal(chat.match(/if \(!strayed\) clearNote\(\);/g).length, 1, 'a send of an answer leaves it');
  // A message leaves also the one of its own that it could not take along; an answer waits for that one.
  assert.match(chat, /ref, written: since \}\);\n[^]*?if \(!strayed && !\(failedNote && noteSend === null\)\) clearNote\(\);\n\s*onClearReply\(\);/);
  assert.match(chat, /const failedNote = !strayed && noteAgain\(note\);/);
  assert.match(chat, /failed: failedNote, audio:/);
  assert.match(answerBlock({ files: 0, preparing: 0, replyTo: false, failed: true, audio: true }), /^Your recording is not in this answer\. Try it again or remove it/);
  // Never called kept where the device has not stored it.
  assert.match(chat, /\{noteKept && !answer && <p className="o-chat-sub" role="status">\{noteKeptLine\(storyNow\)\}<\/p>\}/);
  assert.deepEqual([noteKeptLine({ saved: true, off: true }), noteKeptLine({ saved: false })], [NOTE_KEPT, NOTE_HERE]);
  assert.match(noteKeptLine({ saved: false, off: true }), /which is on this page only: copy it before you close or reload the page\.$/, 'nor asked to be sent where it can\'t be');
  assert.doesNotMatch(NOTE_HERE, /kept/); assert.match(NOTE_HERE, /on this page only: send it before you close or reload the page\.$/);
  for (const w of [NOTE_GOES, NOTE_STAYS, NOTE_KEPT]) assert.match(w, /your answer to the question of the day/);
});

test('an answer not begun is put back when he comes to Chat again or the page comes into view; one that is begun stays', async () => {
  const p = await page();
  p.on(KITE);
  p.putBackUnbegun();
  assert.equal(p.ref(), null);
  p.on(KITE); p.writeBox('  \n');
  p.putBackUnbegun();
  assert.equal(p.ref(), null, 'blanks are nothing');
  p.on(KITE); p.writeBox('It');
  p.putBackUnbegun();
  assert.equal(p.ref()?.id, 'kite');
  // Words another page of this device wrote for it.
  const [[key, there]] = p.kept;
  p.writeBox('');
  assert.equal(p.kept.size, 0);
  p.kept.set(key, there);
  p.putBackUnbegun();
  assert.deepEqual([p.ref()?.id, p.words(KITE)], ['kite', 'It']);
  p.draft.setRef(ITEM);
  p.putBackUnbegun();
  assert.equal(p.ref(), ITEM, 'and what is no answer stays where it is');
  // A part of it has gone already: the rest is still to come.
  assert.deepEqual([isBegun(null), isBegun({ text: ' ', done: 0 }), isBegun({ text: '', done: 1 }), isBegun({ text: 'It', done: 0 })], [false, false, true, true]);
  const chat = src('orbit/Chat.jsx');
  assert.match(chat, /returned\.current = \(\) => \{ setOkFor\(null\); if \(!notePending\(note\) && !noteHeld\) putBackUnbegun\(\); \};/, 'nor with a voice note');
  assert.match(chat, /const back = \(\) => \{ if \(document\.visibilityState === 'visible'\) returned\.current\(\); \};/);
  assert.match(chat, /\n {4}back\(\);\n {4}document\.addEventListener\('visibilitychange', back\);/);
  assert.equal(chat.match(/putBackUnbegun\(/g).length, 1, 'never during a visit');
});

test('a whole answer that is an OK for Jarvis is asked about first, and nothing else is', () => {
  for (const s of ['C&P', 'c & p.', 'CNP', 'C and P', 'C&P 1a2b3c4', 'C&P both', 'Yes', 'Yes!', 'yes please', 'Yes, go ahead.', 'go', 'OK', 'Okay, do it', 'Yes, C&P', 'Approved', '**Yes**', ' yes\n']) assert.equal(isGoAhead(s), true, s);
  for (const s of ['', '  ', 'No', 'c', 'Go away', 'Gopher', 'Yes, twice', 'It was yes', 'Yes and then we laughed.', 'Capital', 'We did it', null]) assert.equal(isGoAhead(s), false, String(s));
  const t = Date.now();
  assert.deepEqual([isGoAhead(`${'yes '.repeat(29)}x`), isGoAhead('yes '.repeat(1e4))], [false, false], 'nor a long text of them');
  assert.ok(Date.now() - t < 200);
  const chat = src('orbit/Chat.jsx');
  assert.match(chat, /const okAsked = answer !== null && okFor !== null && okFor\.id === ref\.id && okFor\.text === text && canSend;/, 'gone with the next letter');
  assert.match(chat, /returned\.current = \(\) => \{ setOkFor\(null\); /, 'and when he comes back to the page');
  assert.match(chat, /\{okAsked && <OkAsk edited=\{saidAt\} voice=\{noteSend\} onStory=\{\(\) => sendAnswer\(true\)\} onJarvis=\{\(\) => sendAnswer\(false\)\} \/>\}/);
  assert.match(src('orbit/StoryRow.jsx'), /onClick=\{\(\) => \{ if \(!off && place\.free\(\)\) act\(\); \}\}>\{label\}/, 'and no second tap of a pair answers it');
  assert.equal(OK_JARVIS, 'Send to Jarvis instead');
});

test('an OK written long before it is sent to Jarvis says when, there and to him, and is marked late', () => {
  const MIN = 60e3, DAY = 24 * 60 * MIN;
  assert.deepEqual([okWritten(NOW, NOW), okWritten(NOW - 5 * MIN, NOW), okWritten(NOW + DAY, NOW)], [null, null, null]);
  assert.equal(okWritten(NOW - 6 * MIN, NOW), 'Written 10:59 AM. Jarvis is told so: it is no new OK.');
  assert.match(okWritten(NOW - DAY, NOW), /^Written Sun 11:05 AM\. /);
  assert.match(okWritten(NOW - 8 * DAY, NOW), /^Written 8 days ago\. /, 'a weekday alone would be the wrong week\'s');
  const old = { clientId: 'p_1_abcdef', text: 'C&P', at: NOW, written: NOW - 6 * MIN };
  assert.deepEqual([sendBody(old).composedAt, isOldSend(old, NOW), isOldSend({ ...old, written: null }, NOW), sendBody({ ...old, written: null }).composedAt], [NOW - 6 * MIN, true, false, NOW]);
  assert.match(unsentWords({ ...old, failed: true }, NOW).line, /^Written 10:59 AM, not sent/);
  assert.match(unsentLine({ ...old, picked: true }, NOW).line, /^Written 10:59 AM\./);
  // The server's half, over the page's own body: stored for the tap, and late for the lead.
  const body = sendBody(old, { confirmed: isOldSend(old, NOW) }), written = composedAtOf(body, NOW);
  assert.equal(staleSend({ composedAt: written, confirmed: body.confirmed }, NOW), false);
  assert.match(leadText({ from: 'jeff', kind: 'chat', text: 'C&P', at: NOW, meta: sendMeta(written, NOW) }), /^\[Written [^\]]* 6 min late\. Read it as of when it was written\.\]\n\nC&P$/);
  assert.match(src('orbit/Chat.jsx'), /chat\.send\(\{ text: text\.trim\(\), voice: noteSend, written: saidAt \}\); dropAnswer\(\);/, 'a spoken one stays a voice note');
  // A note that failed and brought no words is no newer time for a "Yes" of yesterday, nor one for words with none.
  assert.match(src('orbit/Chat.jsx'), /const saidAt = earlier\(noteSend\?\.written, answer\?\.edited\);/, 'and one whose note had failed is as old as his voice');
  assert.deepEqual([earlier(NOW, NOW - DAY), earlier(NOW - DAY, NOW), earlier(undefined, NOW), earlier(NOW, 0)], [NOW - DAY, NOW - DAY, NOW, 0]);
  const use = src('orbit/useChat.js');
  assert.match(use, /voice\?\.transcribed \? \{ id: voice\.id \} : null, ref, written\n/);
  assert.match(use, /deliver\(pending, \{ confirmed: isOldSend\(pending\) \}\);/);
  const row = src('orbit/StoryRow.jsx');
  assert.match(row, /const written = edited > 0 \? okWritten\(edited, now\) : null;/);
  assert.match(row, /\{edited > 0 && button\(OK_JARVIS, onJarvis\)\}/, 'words with no time would read as new');
  assert.match(src('orbit/storyBox.js'), /edited: editedAt\(d\?\.edited, Date\.now\(\)\) \}/);
  assert.match(row, /\{OK_ASK\}\{edited > 0 \? okVoice\(voice\) : ''\}<\/p>/);
});

test('a time that can\'t be right is none: before 2020, or more than a minute ahead of now', () => {
  const Y2020 = Date.UTC(2020, 0, 1);
  for (const t of [NOW, NOW - 400 * 86400e3, NOW + 60e3, Y2020]) assert.equal(editedAt(t, NOW), t);
  for (const t of [NOW + 60e3 + 1, NOW + 86400e3, Y2020 - 1, 0, -1, NaN, Infinity, NOW + 0.5, null, undefined, String(NOW)]) assert.equal(editedAt(t, NOW), 0, String(t));
});

test('"as a voice note" is said only of a note that was written out; else the recording alone goes along', () => {
  const blob = {}, id = 'a'.repeat(32);
  assert.equal(okVoice(noteForSend({ phase: 'ready', id, blob, text: 'Yes' }, 'Yes')), ' To Jarvis it goes with your recording, as a voice note.');
  assert.equal(okVoice(noteForSend({ phase: 'failed', id, blob }, 'Yes')), ' To Jarvis it goes with your recording.');
  assert.equal(okVoice(noteForSend({ phase: 'idle' }, 'Yes')), '');
});

test('sent to Jarvis instead, the words are no answer any more and the question is back in its row', async () => {
  const p = await page();
  p.on(KITE); p.writeBox('Yes');
  p.dropAnswer();
  assert.deepEqual([p.ref(), p.words(KITE), p.kept.size, p.sent.length], [null, '', 0, 0]);
});

// ---- where it stands ----

test('one constant says where the question stands: in the Chat, and Needs you draws no card', () => {
  assert.equal(STORY_IN_CHAT, true);
  assert.match(src('orbit/Waiting.jsx'), /\{!STORY_IN_CHAT && !covered && whole && <StoryQuestion /);
  const drawn = readdirSync(new URL('../src/orbit/', import.meta.url)).filter(f => f.endsWith('.jsx') && /<StoryQuestion\b/.test(src(`orbit/${f}`)));
  assert.deepEqual(drawn, ['Waiting.jsx']);
  const row = src('orbit/StoryRow.jsx');
  assert.match(row, /const view = !STORY_IN_CHAT \? null :/);
  assert.match(row, /if \(!STORY_IN_CHAT \|\| view === null\) return null;/);
});

test('the settings: a way to turn it off and on while there are questions, and none without', async () => {
  const d = device(), p = d.open();
  assert.equal(storySetting(p.desk.get()), null);
  await p.desk.load();
  assert.deepEqual([storySetting(p.desk.get()).label, storySetting(p.desk.get()).act], ['Turn it off', { on: false }]);
  d.story = said({ mode: 'none', question: null }); await p.desk.load();
  assert.equal(storySetting(p.desk.get()), null);
});

test('the class names are this row\'s own', () => {
  const css = src('orbit/story-row.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const names = new Set([...css.matchAll(/\.(o-q[a-z-]+)/g)].map(m => m[1]));
  assert.ok(names.size > 8 && [...names].every(n => /^o-(?:qrow|qstrip)(?:-|$)/.test(n)));
  for (const line of css.split('\n')) if (line.includes('{')) assert.match(line, /^\.o-q(?:row|strip)/, line);
  const files = dir => readdirSync(new URL(`../src/${dir}`, import.meta.url), { withFileTypes: true }).flatMap(f => (f.isDirectory() ? files(`${dir}${f.name}/`) : /\.(?:jsx?|css)$/.test(f.name) ? [`${dir}${f.name}`] : []));
  assert.deepEqual(files('').filter(f => /o-q(?:row|strip)/.test(src(f))).sort(), ['lib/orbit/used.js', 'orbit/StoryRow.jsx', 'orbit/story-row.css']);
});
