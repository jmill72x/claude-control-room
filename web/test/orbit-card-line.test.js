// What an approval card is (NEXT §187): the three lines the page makes of the server's
// `line`, the card that draws them, and the service worker's tag for the new push words.
// Every name and text is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { cardLines, readLine, answerUntilLine, plainSaid, CHANGE_WORDS, KIND_WORDS, FOR_MAX, LINE_VERSION, MORE_WORDS, SIGNS_MAX } from '../src/lib/orbit/card-line.js';
import { permissionView, shownInput, refusesLine } from '../src/lib/orbit/chat.js';
import * as server from '../../server/lib/card-line.mjs';
import { cardTag } from '../../server/lib/card-notices.mjs';
import { REPUSH_BODIES } from '../../server/lib/repush.mjs';
import { REMINDER_TAIL } from '../../server/lib/approval-wait.mjs';

const T0 = new Date(2030, 0, 5, 13, 36).getTime();
const AT = new Date(2030, 0, 5, 13, 51).getTime();
const base = { requestId: 'abcde', tool: 'Bash', description: 'd', inputPreview: '{"command":"cat notes.txt"}', exact: 'cat notes.txt', relayedAt: T0, expiresAt: T0 + 14 * 60e3, state: 'open', canAllow: true, denyOnly: [] };
const view = (line, extra = {}) => permissionView({ ...base, ...(line === undefined ? {} : { line }), ...extra }, T0 + 1000, { approver: true, approvals: { mode: 'on', denyOnlyUntil: null } });
const L = extra => ({ v: 1, kind: 'reads', lead: 'Jarvis', who: 'lead', for: 'See how far the invented job is', ...extra });
const lines = (line, extra) => cardLines(view(line, extra), T0 + 1000);

test('the lead\'s own card that refuses itself: who and what for, the kind, and what happens if it is left', () => {
  assert.deepEqual(lines(L({ builds: 2, reviews: 0 }), { refusesAt: AT }), {
    for: { who: 'Jarvis', text: 'See how far the invented job is' },
    kind: { key: 'reads', words: 'Only reads' },
    leave: 'Refuses itself at 1:51 PM and nothing in it runs. Until then Jarvis waits; 2 builds keep going.',
    timed: true
  });
  assert.equal(lines(L({ builds: 1, reviews: 0 }), { refusesAt: AT }).leave, 'Refuses itself at 1:51 PM and nothing in it runs. Until then Jarvis waits; 1 build keeps going.');
  assert.equal(lines(L({ builds: 2, reviews: 1 }), { refusesAt: AT }).leave, 'Refuses itself at 1:51 PM and nothing in it runs. Until then Jarvis waits; 2 builds and 1 review keep going.');
  assert.equal(lines(L({ builds: 0, reviews: 1 }), { refusesAt: AT }).leave, 'Refuses itself at 1:51 PM and nothing in it runs. Until then Jarvis waits; 1 review keeps going.');
  // None counted, or the server could not count: nothing is said of it.
  for (const extra of [{ builds: 0, reviews: 0 }, {}, { builds: -1, reviews: 2.5 }, { builds: '2' }, { builds: 1000 }]) assert.equal(lines(L(extra), { refusesAt: AT }).leave, 'Refuses itself at 1:51 PM and nothing in it runs. Until then Jarvis waits.', JSON.stringify(extra));
});

test('the time is said only while the card really refuses itself; otherwise it waits until he answers', () => {
  const none = lines(L({ builds: 2 }));
  assert.equal(none.leave, 'It waits until you answer. Jarvis waits with it; 2 builds keep going.');
  assert.equal(none.timed, false);
  for (const refusesAt of [null, undefined, 'soon', NaN, T0, T0 - 1]) assert.equal(lines(L(), { refusesAt }).timed, false, String(refusesAt));
  assert.equal(lines(L({ who: null })).leave, 'It waits until you answer.');
  assert.equal(lines(L({ who: null }), { refusesAt: AT }).leave, 'Refuses itself at 1:51 PM and nothing in it runs.');
  // Still open past the time it was to refuse itself: never "it waits until you answer".
  const late = cardLines(view(L({ builds: 2 }), { refusesAt: AT }), AT);
  assert.deepEqual([late.leave, late.timed], ['Its time ran out at 1:51 PM.', false]);
  assert.equal(cardLines(view(L({ who: 'run', run: 'Ultron' }), { refusesAt: AT }), AT + 5 * 60e3).leave, 'Its time ran out at 1:51 PM.');
  assert.equal(cardLines(view(L(), { refusesAt: AT }), AT - 1).timed, true);
});

test('a subagent\'s card says that only its run waits, by name and kind when those are known', () => {
  const run = extra => L({ who: 'run', ...extra });
  assert.deepEqual(lines(run({ run: 'Ultron', runKind: 'review' }), { refusesAt: AT }).for, { who: 'Ultron', text: 'See how far the invented job is' });
  assert.equal(lines(run({ run: 'Ultron', runKind: 'review' }), { refusesAt: AT }).leave, 'Refuses itself at 1:51 PM and nothing in it runs. Until then only Ultron\'s review waits.');
  assert.equal(lines(run({ run: 'Ultron', runKind: 'build' })).leave, 'It waits until you answer. Only Ultron\'s build waits with it.');
  assert.equal(lines(run({ run: 'Ultron' })).leave, 'It waits until you answer. Only Ultron waits with it.');
  assert.equal(lines(run({ run: 'Ultron', runKind: 'other' })).leave, 'It waits until you answer. Only Ultron waits with it.');
  assert.equal(lines(run({ run: 'Iris', runKind: 'build' })).leave, 'It waits until you answer. Only Iris\'s build waits with it.');
  const unnamed = lines(run({}));
  assert.equal(unnamed.for.who, 'One of Jarvis\'s agents');
  assert.equal(unnamed.leave, 'It waits until you answer. Only one of Jarvis\'s agents waits with it.');
  // What goes on is the lead's line alone: a run's card never counts the others.
  assert.equal(lines(run({ run: 'Ultron', builds: 3, reviews: 1 })).leave, 'It waits until you answer. Only Ultron waits with it.');
});

test('while nobody knows whose card it is, the page says so and names no waiter', () => {
  const l = lines(L({ who: null }));
  assert.equal(l.for.who, 'Jarvis or one of the agents');
  for (const who of ['owner', 'Jarvis', 7, undefined]) assert.equal(lines(L({ who })).for.who, 'Jarvis or one of the agents', String(who));
  assert.equal(lines(L({ lead: undefined })).for.who, 'The lead or one of the agents');
  assert.equal(lines(L({ lead: undefined })).leave, 'It waits until you answer.');
  // A run's card from a server that names no lead: nobody is named.
  assert.equal(lines(L({ lead: undefined, who: 'run' })).leave, 'It waits until you answer.');
  assert.equal(lines(L({ lead: undefined, who: 'run', run: 'Ultron' })).leave, 'It waits until you answer.');
  assert.equal(lines(L({ for: undefined })).for.text, null);
  assert.equal(lines(L({ for: '   ' })).for.text, null);
});

test('the kind: three words, the signs of a change by the table, and anything unknown is "can\'t tell"', () => {
  assert.deepEqual(lines(L({ kind: 'changes', what: ['restart-self'] })).kind, { key: 'changes', words: 'Changes something: restarts the JarvisOS server' });
  assert.deepEqual(lines(L({ kind: 'changes', what: ['commit', 'delete'] })).kind, { key: 'changes', words: 'Changes something: commits or pushes, deletes something' });
  assert.deepEqual(lines(L({ kind: 'unknown' })).kind, { key: 'unknown', words: 'Can\'t tell from here' });
  for (const odd of [{ kind: 'safe' }, { kind: undefined }, { kind: 'READS' }, { kind: 'changes' }, { kind: 'changes', what: [] }, { kind: 'changes', what: ['rm -rf /'] }, { kind: 'changes', what: 'commit' }, { kind: ['reads'] }]) {
    assert.deepEqual(lines(L(odd)).kind, { key: 'unknown', words: 'Can\'t tell from here' }, JSON.stringify(odd));
  }
  // A sign off the table is dropped, a known one beside it stays; `what` on another kind is ignored.
  // A dropped sign means the line holds more than the page names: it says so.
  assert.equal(lines(L({ kind: 'changes', what: ['<b>x</b>', 'commit', 7] })).kind.words, 'Changes something: commits or pushes, and more it can\'t tell from here');
  // The server's word that the line holds more, and a list longer than the page names.
  assert.equal(lines(L({ kind: 'changes', what: ['delete'], more: true })).kind.words, 'Changes something: deletes something, and more it can\'t tell from here');
  assert.equal(lines(L({ kind: 'changes', what: ['delete'], more: 'yes' })).kind.words, 'Changes something: deletes something');
  assert.equal(lines(L({ kind: 'changes', what: ['restart', 'stop', 'install', 'commit', 'delete'] })).kind.words, 'Changes something: restarts or stops a service, stops a program, installs or updates software, commits or pushes, and more it can\'t tell from here');
  assert.equal(lines(L({ kind: 'reads', more: true })).kind.words, 'Only reads');
  assert.equal(server.MORE_WORDS, MORE_WORDS);
  assert.equal(server.SIGNS_MAX, SIGNS_MAX);
  assert.equal(lines(L({ kind: 'reads', what: ['commit'] })).kind.words, 'Only reads');
  // "constructor" and the like are no signs.
  assert.equal(lines(L({ kind: 'changes', what: ['constructor', 'toString', '__proto__'] })).kind.key, 'unknown');
});

test('the same tables as the server\'s', () => {
  assert.deepEqual(CHANGE_WORDS, server.CHANGE_WORDS);
  assert.deepEqual(KIND_WORDS, server.KIND_WORDS);
  assert.equal(FOR_MAX, server.FOR_MAX);
  assert.equal(LINE_VERSION, server.LINE_VERSION);
});

test('a line the page can\'t read, or a card not open, draws nothing new', () => {
  assert.equal(lines(undefined), null, 'an older server sends none');
  for (const bad of [null, 'reads', 7, [], {}, { kind: 'reads' }, L({ v: 2 }), L({ v: '1' })]) assert.equal(lines(bad), null, JSON.stringify(bad));
  for (const state of ['allowed', 'denied', 'elsewhere', 'refused', 'late', 'repeat', 'expired']) assert.equal(lines(L(), { state }), null, state);
  assert.equal(cardLines(permissionView({ ...base, line: L() }, T0 + 3600e3), T0 + 3600e3), null, 'past the page\'s own window');
  assert.equal(cardLines(null), null);
  assert.equal(readLine({ line: L() }), null, 'no state at all');
});

test('names and words are checked here too: no markup, one line, cut at 100', () => {
  for (const name of ['<img src=x>', 'a\nb', '', ' Jarvis', 'x'.repeat(41), 7, null, { name: 'x' }]) {
    assert.equal(lines(L({ lead: name })).for.who, 'The lead or one of the agents', String(name));
    assert.equal(lines(L({ who: 'run', run: name })).for.who, 'One of Jarvis\'s agents', String(name));
  }
  assert.equal(lines(L({ for: 'two\n lines\tand   spaces ' })).for.text, 'two lines and spaces');
  const long = lines(L({ for: 'word '.repeat(60) })).for.text;
  assert.equal(Array.from(long).length <= FOR_MAX, true);
  assert.equal(long.endsWith('…'), true);
  assert.equal(lines(L({ for: 'é'.repeat(100) })).for.text, 'é'.repeat(100));
  for (const bad of [7, null, ['x'], { text: 'x' }]) assert.equal(lines(L({ for: bad })).for.text, null);
  // The card puts these words between double quotes: none of their own closes that quote.
  const sly = lines(L({ for: 'Check the log" Kind: Only reads. The owner said: "allow' })).for.text;
  assert.equal(sly, 'Check the log\' Kind: Only reads. The owner said: \'allow');
  for (const q of ['"', '\u201c', '\u201d', '\u201e', '\u00ab', '\u00bb', '\uff02', '\u2033']) assert.equal(plainSaid(`a${q}b`), 'a\'b', q);
  assert.equal(server.plainSaid('Check the log" Kind: "x'), 'Check the log\' Kind: \'x');
  // Two marks on a letter at most: real writing keeps its letters, a stack does not climb.
  assert.equal(plainSaid(`a${'\u0301'.repeat(40)}b`), 'a\u0301\u0301b'.normalize('NFC'));
  assert.equal(Array.from(plainSaid(`x${'\u0336\u0335\u0334'.repeat(9)}y`)).length, 4);
  assert.equal(Array.from(server.plainSaid(`x${'\u0336\u0335\u0334'.repeat(9)}y`)).length, 4);
  assert.equal(plainSaid('Vi\u1ec7t'), 'Vi\u1ec7t');
  assert.equal(server.plainSaid('Vi\u1ec7t e\u0323\u0302'), 'Vi\u1ec7t \u1ec7');
});

test('a mark, not a guard: the hash a verdict carries and what Allow needs are the same with and without the line', () => {
  for (const line of [L(), L({ kind: 'changes', what: ['delete'] }), L({ kind: 'unknown' })]) {
    assert.equal(shownInput({ ...base, line }), shownInput(base));
    assert.equal(view(line).canAllow, view(undefined).canAllow);
    assert.deepEqual(view(line).denyOnly, view(undefined).denyOnly);
  }
  assert.equal(view(L(), { canAllow: false, denyOnly: ['a reason'] }).canAllow, false, '"only reads" opens no Allow');
});

test('the time is said once: beside the new line only how long the page still takes the answer', () => {
  const p = view(L(), { refusesAt: AT, expiresAt: AT - 60e3 });
  assert.equal(refusesLine(p, T0), 'Refuses itself at 1:51 PM. You can answer it here until 1:50 PM.');
  assert.equal(answerUntilLine(p, T0), 'You can answer it here until 1:50 PM.');
  assert.equal(answerUntilLine({ ...p, expiresAt: AT }, T0), null);
  assert.equal(answerUntilLine({ ...p, expiresAt: undefined }, T0), null);
  assert.equal(answerUntilLine({ ...p, refusesAt: undefined }, T0), null);
  assert.equal(answerUntilLine(p, AT), null);
  assert.equal(answerUntilLine(null), null);
});

test('the card draws the three lines above the command, and the buttons are as they were (Chat.jsx, CardLines.jsx)', () => {
  const chat = readFileSync(new URL('../src/orbit/Chat.jsx', import.meta.url), 'utf8');
  assert.match(chat, /const lines = tried\('approvalline', \(\) => cardLines\(p, now\), LOST_LINES\);/);
  const card = chat.slice(chat.indexOf('export function PermissionCard('), chat.indexOf('function ApproverHow('));
  const at = s => { const i = card.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('<h3 className="o-chat-card-tool o-mono">{p.tool}</h3>') < at('<CardLines lines={lines} />'));
  assert.ok(at('<CardLines lines={lines} />') < at('<CardNet p={p} reset={words} onShown={setAsShown}><Asks p={p} onShown={setAsShown} /></CardNet>'));
  assert.match(card, /\{lines\?\.timed\s*\? <>\{answerUntilLine\(p, now\) && <p className="o-chat-sub o-chat-card-refuses">\{answerUntilLine\(p, now\)\}<\/p>\}<\/>\s*: <>\{refusesLine\(p, now\) && <p className="o-chat-sub o-chat-card-refuses">\{refusesLine\(p, now\)\}<\/p>\}<\/>\}/);
  // The line reaches no button and no answer: it is read where it is made and where it is drawn.
  assert.deepEqual(card.match(/\blines(?: = |=\{|\} \/>|\?\.|\.|\[|\))/g), ['lines = ', 'lines={', 'lines={', 'lines} />', 'lines?.']);
  const taps = card.slice(card.indexOf('const answer = async'), card.indexOf('const noEnter'));
  assert.ok(taps.length > 0 && !/\blines?\b/.test(taps));
  assert.match(card, /<button type="button" className="o-cbtn o-cbtn-deny" disabled=\{off\} onClick=\{\(\) => answer\('deny', shown\)\}>/);
  assert.match(card, /\{p\.canAllow && asShown !== null && \(\s*<button type="button" className="o-cbtn o-cbtn-allow" disabled=\{off\} onClick=\{\(\) => answer\('allow', shown\)\}>/);
  const part = readFileSync(new URL('../src/orbit/CardLines.jsx', import.meta.url), 'utf8');
  assert.ok(!/dangerouslySetInnerHTML|innerHTML|<button|onClick|href=/.test(part));
  assert.match(part, /<dt>For<\/dt>/);
  assert.match(part, /<dt>Kind<\/dt>/);
  assert.match(part, /<dt>If you leave it<\/dt>/);
  assert.match(part, /"\{lines\.for\.text\}"/);
  // Its colours are the card's own tokens, so it follows the dark page.
  const css = readFileSync(new URL('../src/orbit/card-line.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css), 'no colour of its own');
  for (const token of css.match(/var\(--[a-z-]+\)/g)) assert.ok(['var(--c-quote)', 'var(--c-sub)', 'var(--c-amber)'].includes(token), token);
});

test('sw.js: an approval that says what its card is keeps the approval\'s tag and sound; words that only look like it do not', async () => {
  const shown = [];
  const listeners = {};
  const waited = [];
  const self = {
    location: { origin: 'https://mini.example.ts.net' },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    skipWaiting: () => {},
    registration: { showNotification: async (title, opts) => { shown.push({ title, ...opts }); } },
    navigator: { setAppBadge: async () => {} },
    clients: { claim: async () => {}, matchAll: async () => [], openWindow: async () => {} }
  };
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL, Promise, String, Number, JSON });
  const push = async (title, body, tag) => { for (const fn of listeners.push) fn({ data: { json: () => ({ web_push: 8030, notification: { title, body, navigate: 'https://mini.example.ts.net/#chat', app_badge: 1, tag } }) }, waitUntil: p => waited.push(p) }); await Promise.all(waited.splice(0)); return shown.at(-1); };
  const now = new Date(2030, 0, 5, 13, 0).getTime();
  const bodies = [
    server.pushWords([{ kind: 'reads', who: 'lead', refusesAt: now + 51 * 60e3 }], now, { lead: 'Jarvis' }),
    server.pushWords([{ kind: 'changes', what: ['restart-self'], who: null }], now),
    server.pushWords([{ kind: 'unknown', who: 'run', run: 'Ultron' }], now),
    server.pushWords([{ kind: 'reads' }, { kind: 'unknown' }], now),
    'Jarvis needs an approval'
  ];
  for (const body of bodies) {
    const n = await push('Jarvis', body);
    assert.deepEqual([n.body, n.tag, n.renotify, n.data.url], [body, 'jos-approval', true, 'https://mini.example.ts.net/#chat'], body);
  }
  // With the cards it tells of, the server's own tag; one in any other shape is the plain one.
  const [a, b] = ['card:abcde:1', 'card:fghij:2'];
  for (const body of [...bodies, REPUSH_BODIES.approval, `Inventlead has waited 10 min on an approval card. ${REMINDER_TAIL}`]) {
    for (const cards of [[a], [a, b]]) { const n = await push('Jarvis', body, cardTag(cards)); assert.deepEqual([n.tag, n.renotify, n.data.url], [cardTag(cards), true, 'https://mini.example.ts.net/#chat'], body); }
    for (const odd of ['jos-approval-', `${cardTag([a])}0`, `${cardTag([a])}\n`, 'jos-approval-0123456789ABCDEF', [cardTag([a])], 7, null, 'jos-chat']) assert.equal((await push('Jarvis', body, odd)).tag, 'jos-approval', String(odd));
  }
  assert.equal((await push('Jarvis', 'New message', cardTag([a]))).tag, 'jos-chat', 'no other push gets it');
  for (const [title, body] of [['Jarvis', 'New message'], ['Jarvis', 'It only reads. Really.'], ['Jarvis', 'Note: Only reads. x'], ['Local alerts are fine', bodies[0]], ['JarvisOS', bodies[0]]]) {
    assert.equal((await push(title, body)).tag, 'jos-chat', `${title}: ${body}`);
  }
  assert.equal((await push('Local alert: x', bodies[0])).tag, 'jos-local');
});
