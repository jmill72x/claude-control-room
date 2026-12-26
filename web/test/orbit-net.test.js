// When a part of the page can't be drawn (docs/readme/when-a-part-cant-be-drawn.md): what falls back
// to what, and that no net is lost by accident. That React catches what these pins only name was seen
// in a real page (the kit check-net.mjs). Every text here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as net from '../src/lib/orbit/net.js';
import { createReporter } from '../src/lib/orbit/broke.js';
import { exactRows, permissionView, shownInput } from '../src/lib/orbit/chat.js';
import { stripWords } from '../src/lib/orbit/story-row.js';

const { ANSWER_LOST, answerLost, cardWritten, createFaults, faultLine, KINDS, LOST_ROW, messageWritten, OK_LOST, postWritten, TABS, written } = net;
const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const SECRET = 'a word nobody may read';

test('a fault is told in fixed words, and never with a text', () => {
  assert.equal(faultLine('message', new TypeError(SECRET)), "JarvisOS couldn't draw a message in Chat (TypeError).");
  const odd = new Error(SECRET); odd.name = SECRET;
  for (const e of [odd, SECRET, null, undefined, { name: SECRET }, { get name() { throw new Error(SECRET); } }]) assert.equal(faultLine('post', e), "JarvisOS couldn't draw a post in the Feed (Error).");
  assert.equal(faultLine(SECRET, new Error()), "JarvisOS couldn't draw a part of the page (Error).");
  assert.equal(faultLine('toString', new Error()), "JarvisOS couldn't draw a part of the page (Error).");
});

test('it is told once a kind and counted each time; what is worked out each second counts once', () => {
  const said = []; let n = 0;
  const f = createFaults({ say: l => said.push(l), count: () => { n++; } });
  f.noted('message', new Error(SECRET)); f.noted('message', new TypeError(SECRET)); f.noted('post', new Error(SECRET));
  assert.equal(n, 3); assert.equal(said.length, 2);
  for (let i = 0; i < 5; i++) assert.equal(f.tried('strip', () => { throw new RangeError(SECRET); }, 'other'), 'other');
  assert.equal(f.tried('strip', () => 7, null), 7);
  assert.equal(n, 4); assert.equal(said.length, 3);
  assert.ok(!said.join().includes(SECRET));
});

test('a message, a post and any text come back whole, whatever they hold', () => {
  const text = `**x** <b>\n${'long '.repeat(5000)}end`;
  assert.deepEqual(messageWritten({ from: 'jeff', kind: 'chat', text, attachments: [{ name: 'plan.pdf' }, null, {}] }), { who: 'You', notice: false, mine: true, text, files: ['plan.pdf'], marks: [], unsent: false });
  assert.deepEqual(messageWritten({ from: 'constructor', kind: 'chat', text: { a: 1 } }), { who: net.NOTICE, notice: true, mine: false, text: '{"a":1}', files: [], marks: [], unsent: false });
  assert.deepEqual(messageWritten(null), { who: net.NOTICE, notice: true, mine: false, text: '', files: [], marks: [], unsent: false });
  assert.deepEqual(postWritten({ agent: 'quill', title: 'A', text }), { who: 'quill', title: 'A', text, cut: null });
  assert.equal(postWritten({ text, truncated: true }).cut, net.POST_CUT);
  const loop = {}; loop.loop = loop;
  for (const v of [null, undefined, loop, 3, () => 1, Symbol('x')]) assert.equal(typeof written(v), 'string');
});

test("words from outside never stand under Jarvis's name, and a message that was not sent says so", () => {
  for (const kind of ['notice', 'event', 'permission', 'stop', 'verdict', undefined, 'other']) for (const from of ['jarvis', 'jeff', 'system', undefined]) {
    const w = messageWritten({ from, kind, text: 'The gate is open' });
    assert.deepEqual([w.who, w.notice, w.mine], [net.NOTICE, true, false], `${from} ${kind}`);
  }
  assert.deepEqual([messageWritten({ from: 'jarvis', kind: 'chat', text: 'x' })].map(w => [w.who, w.notice, w.mine]), [['Jarvis', false, false]]);
  assert.equal(messageWritten({ from: 'system', kind: 'chat', text: 'x' }).notice, true);
  assert.equal(messageWritten({ from: 'jeff', kind: 'chat', text: 'x', failed: 'offline' }).unsent, true);
  const n = src('orbit/Net.jsx');
  assert.match(n, /if \(notice\) return <li data-mid=\{id\} className="o-chat-notice">/);
  assert.match(n, /\{unsent && <b role="alert">\{NOT_SENT\}<\/b>\}/);
});

test('a card that fell: over only when it is, a tap already sent is said, and other words draw it anew', () => {
  const { cardReset, lostLine, lostTap, mayWait, CARD_LOST, CARD_LOST_OVER } = net;
  for (const p of [undefined, null, {}, { view: 'open' }, { view: 'terminal', state: 'late' }, { view: 'terminal', state: 'repeat' }, { view: 'expired', state: 'expired' }, { view: 'closed', state: 'unsure' }, { view: 'closed', state: 'refused', refusedAs: 'open' }]) {
    assert.equal(mayWait(p), true, JSON.stringify(p)); assert.equal(lostLine(p), CARD_LOST);
  }
  for (const p of [{ state: 'allowed' }, { state: 'denied' }, { state: 'elsewhere' }, { state: 'refused', refusedAs: 'sure' }, { state: 'refused' }]) assert.equal(lostLine({ view: 'closed', ...p }), CARD_LOST_OVER, p.state);
  assert.equal(lostTap({ view: 'open', state: 'open' }), null);
  assert.match(lostTap({ state: 'open', failed: { tap: 'allow', unsure: true, pending: true } }), /^No answer has come to your Allow yet\.$/);
  assert.match(lostTap({ state: 'allowed', failed: { tap: 'allow', unsure: true, pending: true } }), /yet\.$/);
  assert.match(lostTap({ state: 'denied', failed: { tap: 'allow', unsure: false } }), /^Your Allow was not taken\.$/);
  assert.equal(lostTap({ state: 'allowed', failed: { tap: 'allow', unsure: true } }), null);
  const p = permissionView(request({}), 2000, { approver: true, approvals: null });
  for (const more of [{ requestId: 'r2' }, { inputPreview: '{"command":"ls"}' }, { exact: 'rm shed' }, { why: 'It is full.' }, { view: 'expired' }, { canAllow: !p.canAllow }]) assert.notEqual(cardReset({ ...p, ...more }), cardReset(p), JSON.stringify(more));
  assert.equal(cardReset({ ...p, failed: { tap: 'allow' }, expiresAt: 1 }), cardReset(p), 'the clock and a tap draw nothing anew');
  assert.doesNotThrow(() => cardReset(null));
  const n = src('orbit/Net.jsx');
  assert.match(n, /\{p\?\.view !== 'open' && !p\?\.failed\?\.pending && <Late/);
  const s = src('orbit/SpareCards.jsx');
  assert.match(s, /<CardNetOf key=\{card\.key\} p=\{card\.p\}/);
  assert.match(s, /<CardNetOf key=\{p\.requestId\} p=\{p\}>/);
  assert.match(s, /askCard\(ask, \{ elapsed: askSeen \? now - askSeen\.at : 0, approver: context\.approver \}\) !== null/);
  assert.match(src('orbit/OrbitApp.jsx'), /\{nowMade === false && <span className="o-net-line">\{NOT_DRAWN\}<ToldOf kind="strip" \/><\/span>\}/);
});

test('the plain card says that spacing is not marked, and that there is no preview', () => {
  const p = permissionView(request({}), 2000, { approver: true, approvals: null });
  for (const [exact, n] of [['a\tb', 1], ['a  b', 1], [' a', 1], ['a ', 1], ['a\nb', 2], ['a\nb\n', 2]]) assert.match(cardWritten({ ...p, exact }).notes[0], new RegExp(`not marked here\\. It has ${n} lines?\\.$`), JSON.stringify(exact));
  assert.equal(net.spacingLine('rm -r shed'), null);
  assert.deepEqual(cardWritten(p).notes, []);
  assert.ok(cardWritten({ ...p, inputPreview: '' , fields: [] }).notes.includes(net.NO_PREVIEW));
});

const request = more => ({ requestId: 'r1', tool: 'Bash', description: 'Tidy the shed', inputPreview: '{"command":"rm -r shed"}', state: 'open', openedAt: 1000, expiresAt: 9e6, ...more });
test("an approval card's text holds all that a verdict is given for, or there is none", () => {
  const view = more => permissionView(request(more), 2000, { approver: true, approvals: null });
  for (const more of [{}, { exact: 'rm  -r shed' }, { exact: 'rm  -r shed', exactNote: 'Two copies differ.' }, { why: 'It is full.' }, { description: '' }, { inputPreview: `{"command":"${'x '.repeat(4000)}end"}` }]) {
    const p = view(more);
    const { rows } = cardWritten(p);
    assert.ok(rows.some(r => r.text === p.inputPreview));
    for (const part of JSON.parse(shownInput(p)).map(x => (x && typeof x === 'object' && !Array.isArray(x) ? x.note : x)).filter(Boolean)) assert.ok(rows.some(r => r.text === part), part);
  }
  // Why it asks is no part of a verdict, and is said all the same.
  assert.ok(cardWritten(view({ why: 'It is full.' })).rows.some(r => r.label === 'Why it asks' && r.text === 'It is full.'));
  // Something a verdict covers that is no text: nothing is shown in its place.
  for (const more of [{ exact: { a: 1 } }, { tool: 7 }, { inputPreview: ['ls'] }, { exactNote: {} }]) assert.throws(() => cardWritten({ ...view({}), ...more }));
  assert.throws(() => cardWritten({}));
  assert.throws(() => cardWritten(null));
});

test('the card: Allow only while what it asks is on the page, Deny always, and a wait after each change', () => {
  const chat = src('orbit/Chat.jsx');
  const n = src('orbit/Net.jsx');
  assert.match(chat, /return <Net kind="approvalcard" reset=\{cardReset\(p\)\} fallback=\{<CardLost p=\{p\} chat=\{chat\} \/>\}><AskedCard p=\{p\} chat=\{chat\} now=\{now\} hold=\{hold\} rest=\{rest\} \/><\/Net>;/);
  assert.match(chat, /const \[asShown, setAsShown\] = useState\(null\);/);
  assert.equal(chat.split('o-cbtn-allow').length, 2);
  assert.match(chat, /\{p\.canAllow && asShown !== null && \(/);
  assert.doesNotMatch(chat, /asShown[^\n]*\n\s*<button[^\n]*o-cbtn-deny/);
  assert.match(chat, /useHeld\(`\$\{asShown\} \$\{words\}`, SETTLE_MS\)/);
  // Told by the words themselves, before the first paint, and taken back when they go.
  assert.match(n, /useLayoutEffect\(\(\) => \{\s*if \(!onShown\) return undefined;\s*onShown\(as\);\s*return \(\) => onShown\(null\);\s*\}, \[onShown, as\]\);/);
  assert.equal([...`${chat}${n}`.matchAll(/useShown\(onShown, '(asks|written)'\)/g)].length, 2);
  assert.match(n, /const \{ rows, notes \} = cardWritten\(p\);\s*useShown\(onShown, 'written'\);/);
  // A card that failed whole has no button that answers.
  const lost = n.slice(n.indexOf('export function CardLost'), n.indexOf('// ---- a tab, a sheet ----'));
  assert.doesNotMatch(lost, /answerPermission|onShown=/);
  assert.match(lost, /lostLine\(p\)[\s\S]*lostTap|lostTap\(p\)[\s\S]*lostLine\(p\)/);
});

test('each kind of thing has its net, and each net a kind that has words', () => {
  const files = readdirSync(new URL('../src/orbit/', import.meta.url)).filter(f => /\.jsx?$/.test(f));
  const all = files.map(f => src(`orbit/${f}`)).join('\n');
  const used = new Set([...all.matchAll(/<Net [^>]*?kind="([a-z]+)"/g), ...all.matchAll(/tried\('([a-z]+)'/g)].map(m => m[1]));
  assert.ok(Object.isFrozen(KINDS), 'one fixed list, which others read');
  for (const kind of [...used, ...Object.keys(TABS)]) assert.ok(Object.hasOwn(KINDS, kind), kind);
  for (const kind of ['message', 'post', 'brief', 'card', 'name', 'choices', 'approval', 'approvaltext', 'approvalline', 'approvalcard', 'ask', 'sheet', 'strip', 'story', 'storybox', 'newthing']) assert.ok(used.has(kind), kind);
  for (const [f, line] of [['Markdown.jsx', /return <Net reset=\{props\.text\} fallback=\{<Written text=\{props\.text\}/], ['Feed.jsx', /const Post = props => <Net kind="post" reset=\{props\.post\.text\} fallback=\{<PostWritten post=\{props\.post\} \/>\}>/],
    ['Chat.jsx', /const Row = props => <Net kind="message" n=\{props\.m\.seq\} reset=\{props\.m\.text\} onFall=\{props\.onGrow\} fallback=\{<MessageWritten m=\{props\.m\} \/>\}>/], ['BriefBubble.jsx', /export const BriefBubble = props => <Net kind="brief" reset=\{props\.m\.text\} fallback=\{<Written text=\{props\.m\.text\}/],
    ['PlainWords.jsx', /<Net kind="card" reset=\{props\.detail\} onFall=\{onFall\} fallback=\{<Written text=\{props\.detail\}/], ['IdName.jsx', /export const IdName = props => <Net kind="name" reset=\{props\.short\} fallback=\{props\.short\}>/], ['PaperName.jsx', /export const PaperName = props => <Net kind="name" reset=\{props\.path\} fallback=\{props\.path\}>/]]) assert.match(src(`orbit/${f}`), line, f);
  const app = src('orbit/OrbitApp.jsx');
  assert.match(app, /const place = onStand \? 'stand' : desk\.at !== null \? 'desk' : route\.tab;/);
  assert.match(app, /<TabNet key=\{place\} kind=\{place\} reset=\{desk\.at\} cards=\{spare\} broken=\{isOverview && needs === null\}>\s*\{isChat && <ChatTab[\s\S]*\n\s*<\/TabNet>\s*<\/div>/);
  assert.match(src('orbit/main.jsx'), /createRoot\(document\.getElementById\('root'\), \{ onCaughtError \}\)/);
  // A board card's buttons wait after each fall of its words, as after any other move.
  assert.match(src('orbit/PlainWords.jsx'), /\{falls > 0 && <Settling key=\{falls\} \/>\}/);
  // What stands there instead has a net too, with one fixed line and no more.
  assert.match(src('orbit/Net.jsx'), /return last \? there : <Net last kind=\{this\.kind\(\)\} n=\{this\.number\(\)\} reset=\{reset\} fallback=\{<span className="o-net-line">\{NOT_DRAWN\}<\/span>\}>\{there\}<\/Net>;/);
  // The page's own count of errors is what the device check sends.
  assert.match(src('orbit/faults.js'), /createFaults\(\{ say: line => console\.error\(line\), count: countError, tell \}\)/);
  assert.match(src('orbit/checkPage.js'), /export const countError = \(\) => \{ errors \+= 1; \};/);
});

test('the question of the day and the line about a new thing: one that fails leaves the cards, the box and his words', () => {
  const row = src('orbit/StoryRow.jsx'), box = src('orbit/storyBox.js'), chat = src('orbit/Chat.jsx'), line = src('orbit/NewHere.jsx');
  // Each part has a net of its own, and none of them lies round a card or the box.
  assert.match(row, /export const StoryRow = props => <Net kind="story" reset=\{JSON\.stringify\(props\.view\)\} onFall=\{props\.onGrow\} fallback=\{<RowLost view=\{props\.view\} \/>\}><Asking \{\.\.\.props\} \/><\/Net>;/);
  assert.match(row, /export const AnswerStrip = props => <Net kind="storybox" [^\n]* fallback=\{<StripLost \{\.\.\.props\} \/>\}><Strip /);
  assert.match(row, /export const OkAsk = props => <Net kind="storybox" fallback=\{<p [^\n]*\{OK_LOST\}<\/p>\}><AskOk /);
  assert.match(row, /export const StorySetting = \(\) => <Net kind="story" /);
  assert.match(line, /export const NewHere = props => <Net kind="newthing" fallback=\{null\}><Line /);
  assert.match(line, /export const NewHereRow = \(\) => <Net kind="newthing" /);
  // What stands there instead of the row has no button; instead of the strip, the way out of it alone.
  const part = (a, b) => row.slice(row.indexOf(a), row.indexOf(b));
  assert.ok(part('function RowLost', 'function Asking').length > 0);
  assert.doesNotMatch(part('function RowLost', 'function Asking'), /<button|openAnswer|story\./);
  assert.match(part('function StripLost', 'function Strip('), /disabled=\{box\.sending \|\| busy\} onClick=\{\(\) => \{ putBack\(\); onBack\(\); \}\}/);
  assert.equal(part('function StripLost', 'function Strip(').split('<button').length, 2);
  assert.match(OK_LOST, /^Nothing was sent\./);
  assert.match(chat, /disabled=\{!canSend \|\| checking \|\| okAsked\} onClick=\{send\}/);
  // What Chat itself works out for them, each with an answer that asks for nothing.
  assert.match(row, /tried\('story', \(\) => storyRow\([^\n]*\), lostRow\(state\)\);/);
  assert.match(row, /waits: tried\('story', \(\) => rowWaits\([^\n]*\), true\),/);
  assert.match(row, /const look = \(\) => tried\('story', /);
  assert.match(chat, /tried\('story', \(\) => whoseTurn\([^\n]*\), 'reading'\);/);
  assert.match(box, /\.\.\.tried\('storybox', \(\) => answerBox\(state, ref\), null\) \?\? answerLost\(state, ref\),/);
  assert.match(box, /keepNote = \(q, text, was = null, written = null\) => tried\('storybox', \(\) => noteTo\(q, text, was, written\), false\);/);
  assert.match(box, /putBackUnbegun = \(\) => tried\('storybox', unbegunBack, undefined\);/);
  assert.equal(LOST_ROW.kind, 'line');
  assert.equal(LOST_ROW.act, null);
  // His words are in the box as they are kept, and can't go from it, to anybody.
  const ref = { type: 'story', id: 'q-1', title: 'What floats?' };
  const lost = answerLost({ drafts: { 'q-1': { text: 'A cork,\n mostly.' } }, busy: null }, ref);
  assert.equal(lost.text, 'A cork,\n mostly.');
  assert.equal(lost.canSend, false);
  assert.equal(lost.sending, false);
  assert.equal(lost.today, false);
  assert.equal(answerLost({ drafts: {}, said: { question: { id: 'q-1' } } }, ref).today, true);
  assert.equal(lost.note, ANSWER_LOST);
  assert.equal(answerLost({ drafts: { 'q-1': { text: 'A cork' } }, busy: 'q-1' }, ref).sending, true);
  for (const s of [null, {}, { drafts: null }, { drafts: { 'q-1': {} } }]) assert.deepEqual([answerLost(s, ref).text, answerLost(s, ref).canSend], ['', false]);
  assert.deepEqual(stripWords({ box: lost, blocked: null, voice: false, mic: false, unkept: false, notKept: '' }).say, ANSWER_LOST);
});

test('the plain card does not lean on the layout that may have failed, and counts as it does', () => {
  const p = { ...permissionView(request({}), 2000, { approver: true, approvals: null }), exact: 'rm  -r\tshed\nls\n' };
  const real = String.prototype.matchAll;
  try {
    String.prototype.matchAll = () => { throw new TypeError(SECRET); }; // eslint-disable-line no-extend-native
    assert.throws(() => exactRows(p.exact), 'the ordinary layout is what fails here');
    const { rows, notes } = cardWritten(p);
    assert.ok(rows.some(r => r.text === p.exact));
    assert.match(notes[0], /It has 2 lines\.$/);
  } finally { String.prototype.matchAll = real; } // eslint-disable-line no-extend-native
  for (const exact of [' ', '\n', '\n\n', 'a\n\n', '\na', 'a\n b\n', 'a  b\n\nc', '\t\n']) assert.match(net.spacingLine(exact), new RegExp(`It has ${exactRows(exact).length} lines?\\.$`), JSON.stringify(exact));
  // Whether it came back after a restart may fail as well: said as not known, and the request stays.
  const odd = Object.defineProperty({ ...p }, 'restored', { get() { throw new Error(SECRET); } });
  assert.ok(cardWritten(odd).notes.includes(net.RESTORED_UNKNOWN)); assert.ok(cardWritten(odd).rows.some(r => r.text === p.exact));
  assert.ok(!cardWritten(p).notes.includes(net.RESTORED_UNKNOWN));
});

test('a message that fell keeps what its own line says of it, each by itself', () => {
  const at = Date.UTC(2026, 2, 4, 15), marks = m => messageWritten({ text: 'x', at, ...m }).marks;
  assert.deepEqual(marks({ kind: 'event', from: 'system', state: 'undelivered' }), ['Not delivered to Jarvis']);
  assert.deepEqual(marks({ kind: 'event', from: 'system', state: 'off' }), ['Not sent to Jarvis: events were off']);
  assert.deepEqual(marks({ kind: 'stop', from: 'jeff', state: 'undelivered' }), [net.STOP_UNDELIVERED]);
  for (const kind of ['event', 'stop', 'chat']) assert.deepEqual(marks({ kind, from: 'jeff', state: 'delivered' }), [], kind);
  const late = marks({ kind: 'chat', from: 'jeff', meta: { composedAt: at - 9 * 3600e3, shortcut: { via: 'other' } } });
  assert.equal(late.length, 2); assert.match(late[0], /^written /); assert.equal(late[1], 'via Shortcut');
  // One that fails takes none of the others with it.
  const m = { kind: 'chat', from: 'jeff', text: 'x', at, meta: { get composedAt() { throw new Error(SECRET); }, shortcut: { via: 'other' } } };
  assert.deepEqual(messageWritten(m).marks, ['via Shortcut']);
  assert.match(src('orbit/Net.jsx'), /\{marks\.length > 0 && <p className="o-net-text">\{marks\.join\(' · '\)\}<\/p>\}\n\s*\{unsent/);
  // The choices under a message fall alone.
  assert.match(src('orbit/Chat.jsx'), /\{choices && <Net kind="choices" reset=\{`\$\{choices\.mode\} \$\{choices\.text\}`\} fallback=\{null\}><Choices view=\{choices\} onGrow=\{onGrow\} \/><\/Net>\}/);
});

test('words the device could not store: no line says that they are kept, and none sends him to a reload first', () => {
  const ref = { type: 'story', id: 'q-1' }, drafts = { 'q-1': { text: 'A cork,\n mostly.' }, 'q-2': { text: ' ' } };
  const box = answerLost({ drafts, saved: false }, ref);
  assert.equal(box.note, net.ANSWER_UNKEPT); assert.equal(box.canSend, false);
  assert.equal(answerLost({ drafts, saved: true }, ref).note, ANSWER_LOST);
  const row = net.lostRow({ drafts, saved: false });
  assert.deepEqual([row.kind, row.act, row.say, row.note], ['line', null, net.ROW_UNKEPT, 'A cork,\n mostly.']);
  for (const say of [net.ANSWER_UNKEPT, net.ROW_UNKEPT]) { assert.match(say, /[Cc]opy (?:it|them) from .* before you reload the page/); assert.doesNotMatch(say, /kept/); }
  assert.equal(net.lostRow({ drafts, saved: true }), LOST_ROW);
  for (const s of [null, undefined, {}]) assert.equal(net.lostRow(s), LOST_ROW);
  for (const s of [{ saved: false }, { saved: false, drafts: null }, { saved: false, drafts: { a: null } }]) assert.deepEqual([net.lostRow(s).say, net.lostRow(s).note], [net.ROW_LOST, null]);
  const file = src('orbit/StoryRow.jsx'), rowLost = file.slice(file.indexOf('function RowLost'), file.indexOf('function Asking'));
  assert.match(rowLost, /const \{ say, note \} = lostRow\(useStory\(\)\);/);
  assert.match(rowLost, /\{note !== null \? say : view\.kind === 'kept' \? /);
  assert.match(rowLost, /\{note !== null && <p className="o-net-text" dir="auto">\{note\}<\/p>\}/);
});

test("the strip that fell says why the answer can't go, or what became of a send", () => {
  const row = src('orbit/StoryRow.jsx'), lost = row.slice(row.indexOf('function StripLost'), row.indexOf('function Strip('));
  assert.match(lost, /const say = written\(box\.sending \? box\.label : blocked \?\? box\.note \?\? \(box\.unkept \? NOT_KEPT : null\)\);/, 'in the order of stripWords');
  assert.match(lost, /\{say !== '' && <span className=\{`o-qstrip-say[^\n]*>\{say\}<\/span>\}/);
  assert.match(lost, /\{STRIP_LOST\}/);
});

test("In plain words that fell is still Jarvis's, with its time and whether it is out of date", () => {
  const plain = src('orbit/PlainWords.jsx'), lost = plain.slice(plain.indexOf('const ExplainedLost'), plain.indexOf('// What is drawn here moves'));
  assert.match(plain, /<Net reset=\{view\.words\} fallback=\{<ExplainedLost view=\{view\} \/>\}><Explained /);
  assert.match(lost, /view\.words === null \? <p className="o-net-line">\{NOT_DRAWN\}<ToldOf kind="card" \/><\/p>/);
  for (const part of [/>In plain words<\/h4>\s*<Written text=\{view\.words\} \/>/, /\{written\(view\.when\)\}/, /\{view\.stale && <p [^\n]*\{written\(view\.stale\)\}/]) assert.match(lost, part);
});

test('a line at the top that fell is tried again with other alerts, or another chip, and not each minute', () => {
  const { alertsReset, chipReset } = net;
  const a = { key: 'job:tide', text: 'The tide job failed 5 min ago' }, b = { key: 'down:pump', text: 'The pump is down' };
  assert.notEqual(alertsReset([a]), alertsReset([a, b])); assert.notEqual(alertsReset([a]), alertsReset([b])); assert.notEqual(alertsReset([a]), alertsReset([]));
  assert.equal(alertsReset([a]), alertsReset([{ ...a, text: 'The tide job failed 6 min ago' }]));
  assert.notEqual(alertsReset([{ text: 'One' }]), alertsReset([{ text: 'Two' }]), 'one without a key by its words');
  const chip = { tone: 'ok', text: 'Jarvis · up 3 d', lead: { state: 'up' }, working: [{ name: 'Quill', since: '4 m' }], next: { text: 'next 4:45 PM' } };
  assert.equal(chipReset(chip), chipReset({ ...chip, text: 'Jarvis · up 4 d', working: [{ name: 'Quill', since: '5 m' }] }));
  for (const more of [{ tone: 'bad' }, { lead: { state: 'down' } }, { working: [] }, { next: null }]) assert.notEqual(chipReset(chip), chipReset({ ...chip, ...more }), JSON.stringify(more));
  assert.notEqual(chipReset(chip), chipReset(null));
  for (const odd of [undefined, null, 7, [null], [{ get key() { throw new Error(SECRET); } }], { working: 7 }]) { assert.equal(typeof (alertsReset(odd) ?? ''), 'string'); assert.equal(typeof (chipReset(odd) ?? ''), 'string'); }
  const app = src('orbit/OrbitApp.jsx');
  assert.match(app, /<Net kind="strip" reset=\{alertsReset\(alerts\)\} [^\n]*\n\s*<AlertStrip /);
  assert.match(app, /<Net kind="strip" reset=\{chipReset\(nowChip\)\} [^\n]*\n\s*\{nowMade === false/);
  assert.equal(app.split('{NOT_DRAWN}<ToldOf kind="strip" />').length - 1, 3, 'each of the three says when Jarvis has it');
  assert.match(app, /reset=\{alertsReset\(alerts\)\} fallback=\{<p className="o-wrap o-net-line o-net-top" role="alert">/);
  assert.match(src('orbit/net.css'), /\.o-net-top \{ color: var\(--c-ink\); \}/, 'it reads in the dark too');
});

test('each alert has a net of its own, and the form under them: one that fails hides none of the others', () => {
  const acks = src('orbit/Acks.jsx');
  assert.match(acks, /alerts\.map\(\(a, i\) => \(\n\s*<Net key=\{a\?\.key \?\? i\} kind="strip" reset=\{alertsReset\(\[a\]\)\} fallback=\{<span className="o-net-line">\{ALERT_LOST\}<ToldOf kind="strip" \/><\/span>\}>\n\s*<Alert a=\{a\} /);
  assert.match(acks, /<Net key=\{opened\.key\} kind="strip" [^\n]*\n\s*<AckForm /);
  // A form that can't be drawn has a way out, or its alert's own Acknowledge stays hidden.
  assert.match(acks, /<Net key=\{opened\.key\} [^\n]*\{NOT_DRAWN\}<ToldOf kind="strip" \/> <button type="button" className="o-ack-btn" onClick=\{\(\) => setOpen\(null\)\}>Cancel<\/button><\/span>\}>/);
  // Nothing of one alert is worked out where they all are drawn.
  const strip = acks.slice(acks.indexOf('export function AlertStrip'), acks.indexOf('function Alert({'));
  assert.doesNotMatch(strip, /stripText|canAck|isLeadDownAlert|\ba\.(?!lerts)/);
  assert.equal(net.ALERT_LOST, "One alert couldn't be drawn.");
});

test('a part that is drawn anew and falls again: a report for another fault, none for the same one', () => {
  const sent = [];
  const { tell } = createReporter({ build: `${new Date(2027, 0, 6, 7).getTime().toString(36)}-0a1b2c3d`, now: () => 0, send: async r => { sent.push(r); return { told: true }; } });
  const { noted } = net.createFaults({ say: () => {}, count: () => {}, tell });
  const reports = () => sent.map(r => [r.part, r.error, r.n ?? null]);
  noted('strip', new TypeError(SECRET)); noted('strip', new TypeError(SECRET));
  assert.deepEqual(reports(), [['strip', 'TypeError', null]], 'the same one, back after a good one');
  noted('strip', new RangeError(SECRET));
  noted('choices', new TypeError(SECRET), 7); noted('choices', new TypeError(SECRET), 7); noted('choices', new TypeError(SECRET), 9);
  assert.deepEqual(reports().slice(1), [['strip', 'RangeError', null], ['choices', 'TypeError', 7], ['choices', 'TypeError', 9]]);
  // The choices stand in their message's net, so its number goes with them.
  const chat = src('orbit/Chat.jsx');
  assert.ok(chat.indexOf('function Message({ m,') < chat.indexOf('<Net kind="choices"') && chat.indexOf('<Net kind="choices"') < chat.indexOf('\nfunction ', chat.indexOf('function Message({ m,') + 1));
});

test('its classes are its own', () => {
  const css = src('orbit/net.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, c] of css.matchAll(/\.([a-z][\w-]*)/g)) assert.match(c, /^o-net(-|$)/);
  for (const f of readdirSync(new URL('../src/orbit/', import.meta.url)).filter(f => f.endsWith('.css') && f !== 'net.css')) assert.doesNotMatch(src(`orbit/${f}`), /\.o-net\b/, f);
});
