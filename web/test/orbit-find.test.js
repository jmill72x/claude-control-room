// Find on the page (src/lib/orbit/find.js; board 565d5fb5): which answer is shown, and the
// words for every state. The items and words are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { cleanAnswer, findGroups, findLine, findProblem, canRetry, createFinder, NO_FIND, FIND_DEBOUNCE_MS, FIRST_SHOWN, WORDS_MAX } from '../src/lib/orbit/find.js';
import { parseRoute, routeHash } from '../src/lib/orbit/page.js';
import { reachFrom, watchJump, reachProblem, singleFlight, JUMP_WAIT_MS } from '../src/lib/orbit/chat-search.js';
import { archivedCopies, notInArchive } from '../src/lib/orbit/board.js';

const boardRow = (id, x = {}) => ({ id, archived: false, done: false, doing: false, at: 1, area: 'Garden', priority: 'P2', title: `Item ${id}`, titleMarks: [[0, 4]], snippet: 'a kettle here', marks: [[2, 8]], cutStart: false, cutEnd: true, ...x });
const fileRow = (x = {}) => ({ id: 'a'.repeat(16), folder: 'Plans', at: 2, title: 'A plan', titleMarks: [], snippet: 'kettle', marks: [[0, 6]], cutStart: true, cutEnd: false, ...x });
const chatRow = (x = {}) => ({ id: 'm_abc123', seq: 12, from: 'jeff', kind: 'chat', at: 3, snippet: 'kettle', marks: [[0, 6]], cutStart: false, cutEnd: false, ...x });
const group = (results = [], x = {}) => ({ status: 'ok', total: results.length, results, ...x });
const answer = (x = {}) => cleanAnswer({ board: group(), files: group(), chat: group(), ...x });

// A finder whose timers and answers the test holds.
function make() {
  const asks = [], shown = [], timers = new Map();
  let n = 0;
  const finder = createFinder({
    ask: (words, signal) => new Promise((ok, no) => asks.push({ words, signal, ok, no })),
    show: s => shown.push(s),
    setTimer: (fn, ms) => { timers.set(++n, { fn, ms }); return n; },
    clearTimer: id => timers.delete(id)
  });
  const fire = () => { const [id, t] = [...timers][0] ?? []; timers.delete(id); t?.fn(); return t?.ms; };
  const settle = () => new Promise(ok => setImmediate(ok));
  return { finder, asks, shown, timers, fire, settle };
}
const body = id => ({ board: group([boardRow(id)]), files: group(), chat: group() });

test('typing: one letter asks nothing, two wait a moment, and each letter starts the wait again', async () => {
  const m = make();
  m.finder.type('k');
  assert.deepEqual([m.finder.state.phase, m.timers.size], ['idle', 0]);
  m.finder.type('ke'); m.finder.type('ket');
  assert.deepEqual([m.finder.state.phase, m.timers.size, m.asks.length], ['busy', 1, 0]);
  assert.equal(m.fire(), FIND_DEBOUNCE_MS);
  assert.deepEqual(m.asks.map(a => a.words), ['ket']);
  m.finder.type('ket ');
  assert.deepEqual([m.timers.size, m.asks[0].signal.aborted, m.finder.state.words], [0, false, 'ket '], 'a space at the end is not another search');
  m.asks[0].ok(body('a')); await m.settle();
  assert.equal(m.finder.state.phase, 'ok');
  m.finder.type('x'.repeat(WORDS_MAX + 1));
  assert.deepEqual([m.finder.state.phase, m.finder.state.answer, m.timers.size], ['long', null, 0]);
});

test('a late answer or failure to older words is never shown, and the older search is hung up on', async () => {
  const m = make();
  m.finder.type('older'); m.fire();
  m.finder.type('newer');
  assert.equal(m.asks[0].signal.aborted, true);
  m.fire();
  m.asks[1].ok(body('new')); await m.settle();
  m.asks[0].ok(body('old')); await m.settle();
  assert.equal(m.finder.state.answer.board.results[0].id, 'new');
  m.finder.type('third'); m.fire(); m.finder.type('fourth'); m.fire();
  m.asks[2].no(new Error('late')); await m.settle();
  assert.deepEqual([m.finder.state.phase, m.finder.state.problem], ['busy', null]);
  assert.ok(m.shown.every(s => !JSON.stringify(s).includes('"old"')));
});

test('the last answer stays while the next is coming, goes when the words do, and a failure keeps the words', async () => {
  const m = make();
  m.finder.type('kettle'); m.fire(); m.asks[0].ok(body('a')); await m.settle();
  m.finder.type('kettles');
  assert.deepEqual([m.finder.state.phase, m.finder.state.answer !== null], ['busy', true]);
  m.fire(); m.asks[1].no(new TypeError('Failed to fetch')); await m.settle();
  assert.deepEqual([m.finder.state.phase, m.finder.state.answer, m.finder.state.words, m.finder.state.problem.kind], ['problem', null, 'kettles', 'offline']);
  m.finder.again();
  assert.equal(m.fire(), 0);
  m.asks[2].ok({ nonsense: true }); await m.settle();
  assert.equal(m.finder.state.problem.kind, 'server');
  m.finder.type('kettles');
  assert.equal(m.timers.size, 1, 'the same words after a failure are searched');
  m.finder.type('');
  assert.deepEqual(m.finder.state, NO_FIND);
});

test('closing hangs up on a search still going, and leaves a finished one as it is', async () => {
  const m = make();
  m.finder.type('kettle'); m.fire(); m.finder.stop();
  assert.deepEqual([m.asks[0].signal.aborted, m.finder.state.phase, m.finder.state.words], [true, 'idle', 'kettle']);
  m.asks[0].ok(body('a')); await m.settle();
  assert.equal(m.finder.state.answer, null);
  m.finder.again(); m.fire(); m.asks[1].ok(body('b')); await m.settle(); m.finder.stop();
  assert.equal(m.finder.state.phase, 'ok');
});

test('an answer is checked: rows the page could not draw or open are left out', () => {
  for (const bad of [null, [], 'x', {}, { board: group(), files: group() }, { board: group(), files: group(), chat: [] }]) assert.equal(cleanAnswer(bad), null);
  const got = cleanAnswer({
    board: group([boardRow('a'), boardRow(null), boardRow(7), { id: 'x' }, null]),
    files: group([fileRow(), fileRow({ id: '../../etc' }), fileRow({ id: null })]),
    chat: { status: 'weird', results: [chatRow()] }
  });
  assert.deepEqual([got.board.results.map(r => r.id), got.files.results.length, got.chat.status, got.chat.results], [['a', null], 1, 'failed', []]);
  assert.deepEqual(answer({ chat: group([chatRow({ seq: '1' }), chatRow({ id: 'm_../x' })]) }).chat.results, []);
});

test('the groups: Board, Files, Chat, each row with its address, marks, day and tag', () => {
  const groups = findGroups(answer({
    board: group([boardRow('a/b', { doing: true }), boardRow('z', { done: true, archived: true, priority: null }), boardRow(null, { archived: true, done: true }), boardRow('t', { title: '', titleMarks: [], opening: 'Fix the gate. Then rest.' })]),
    files: group([fileRow()]), chat: group([chatRow()])
  }));
  assert.deepEqual(groups.map(g => g.name), ['Board', 'Files', 'Chat']);
  const [b, f, c] = groups.map(g => g.rows);
  assert.deepEqual(b.map(r => [r.hash, r.tag, r.done]), [['#board/a%2Fb', 'Doing', false], ['#board/archived/z', 'Done', true], [null, 'Done', true], ['#board/t', null, false]]);
  assert.deepEqual([b[0].meta, b[1].meta], [['Garden', 'P2'], ['Garden']]);
  assert.deepEqual(b[0].parts.map(p => [p.text, p.mark]), [['a ', false], ['kettle', true], [' here', false]]);
  assert.deepEqual([b[0].before, b[0].after, b[0].title[0]], [false, true, { text: 'Item', mark: true }]);
  assert.equal(b[3].title[0].text, 'Fix the gate');
  assert.deepEqual([f[0].hash, f[0].meta, f[0].before], [`#feed/files/${'a'.repeat(16)}`, ['Plans'], true]);
  assert.equal(c[0].hash, '#chat/12/m_abc123');
});

test('a group shows its first few, then all of them, and says when there are more than it was given', () => {
  const a = answer({ chat: group(Array.from({ length: 30 }, (_, i) => chatRow({ seq: i })), { total: 1500 }) });
  const [, , few] = findGroups(a);
  assert.deepEqual([few.rows.length, few.more, few.note], [FIRST_SHOWN, `Show ${30 - FIRST_SHOWN} more from Chat`, null]);
  const [, , all] = findGroups(a, ['chat']);
  assert.deepEqual([all.rows.length, all.more, all.note], [30, null, 'These are the best 30 of 1,500. Add a word to narrow it.']);
});

test('every state has its line', () => {
  const line = (phase, a = null, words = 'kettle') => findLine({ phase, answer: a, words });
  assert.equal(line('idle', null, ''), 'Board, Files and Chat. Two letters are enough.');
  assert.equal(line('idle', null, 'k'), 'One more letter.');
  assert.equal(line('long'), 'At most 100 characters.');
  assert.equal(line('busy', answer()), 'Searching\u2026');
  assert.equal(line('ok', answer()), 'Nothing found. Try fewer words, or part of one.');
  assert.equal(line('ok', answer({ files: group([fileRow()]) })), '1 result: Files 1.');
  assert.equal(line('ok', answer({ board: group([boardRow('a')], { total: 1200 }), files: { status: 'failed' }, chat: group([chatRow()]) })), "1,201 results: Board 1,200, Chat 1. Files couldn't be searched.");
  assert.equal(line('ok', answer({ files: { status: 'failed' }, chat: { status: 'failed' } })), "Nothing found. Files and Chat couldn't be searched.");
});

test('one source failing, off, or cut short is said in its own group', () => {
  const groups = findGroups(answer({ board: group([boardRow('a')], { noArchive: true, partial: true }), files: { status: 'failed' }, chat: { status: 'off' } }));
  assert.deepEqual(groups.map(g => [g.key, g.failed, g.note]), [
    ['board', false, "It took too long, so not everything was searched. The board's archive couldn't be read."],
    ['files', true, "Files couldn't be searched just now."]
  ]);
  assert.equal(findGroups(answer({ files: group([], { older: true }) }))[1].note, "Nothing here. Only each folder's newest files are searched.");
  assert.deepEqual(findGroups(null), []);
});

test('each failure in plain words, and only one that may pass is tried again', () => {
  const kinds = [401, 403, 404, 400, 409, 500, 502].map(status => findProblem({ status }));
  assert.deepEqual(kinds.map(p => [p.kind, canRetry(p)]), [['unpaired', false], ['forbidden', false], ['old', false], ['refused', false], ['dropped', true], ['server', true], ['server', true]]);
  assert.deepEqual([findProblem(new TypeError('x')).kind, findProblem({ name: 'TimeoutError' }).kind, canRetry(null)], ['offline', 'slow', false]);
  assert.ok([...kinds, findProblem(null)].every(p => p.text.length > 10));
});

test("the addresses Find opens: the archive's copy, and the chat at a message; an id's own slash is no archive", () => {
  for (const id of ['z', 'a b/c%2F?#', 'archived/x', '7']) for (const archived of [false, true]) {
    assert.deepEqual(parseRoute(routeHash({ tab: 'board', item: id, archived })), { tab: 'board', item: id, ...(archived ? { archived } : {}) });
  }
  assert.deepEqual(parseRoute('#board/archived/'), { tab: 'board', item: null });
  assert.deepEqual(parseRoute('#board/archived'), { tab: 'board', item: 'archived' });
  assert.deepEqual(parseRoute('#chat/12/m_abc123'), { tab: 'chat', item: null, at: { seq: 12, id: 'm_abc123' } });
  for (const odd of ['#chat/12', '#chat/x/m_abc123', '#chat/12/m_<b>', '#chat/12/m_abc123/x']) assert.equal('at' in parseRoute(odd), false, odd);
});

test('a jump loads back from the nearest message after the target, so a gap in the thread is filled', () => {
  const list = [{ id: 'a', seq: 10 }, { id: 'mine' }, { id: 'b', seq: 11 }, { id: 'd', seq: 300 }, { id: 'c', seq: 200 }];
  assert.equal(reachFrom(list, { seq: 5 }), 'a');
  assert.equal(reachFrom(list, { seq: 100 }), 'c');
  assert.equal(reachFrom(list, { seq: 300 }), null);
  assert.equal(reachFrom([], { seq: 1 }), null);
});

test('a jump that has to wait is given up when he does something himself, or after ten seconds, once', () => {
  const make = () => {
    const target = new EventTarget(), told = [], timers = [];
    const watch = watchJump({ target, ended: why => told.push(why), setTimer: (fn, ms) => timers.push({ fn, ms }), clearTimer: n => { timers[n - 1].fn = () => {}; } });
    return { target, told, timers, watch };
  };
  for (const type of ['pointerdown', 'wheel', 'touchmove', 'keydown']) {
    const m = make();
    assert.equal(m.watch.over, false);
    m.target.dispatchEvent(new Event(type));
    m.target.dispatchEvent(new Event(type)); m.timers[0].fn(); m.watch.stop();
    assert.deepEqual([m.told, m.watch.over], [['his'], true], type);
  }
  const late = make();
  assert.equal(late.timers[0].ms, JUMP_WAIT_MS);
  late.target.dispatchEvent(new Event('scroll'));
  assert.deepEqual(late.told, [], "the page's own scrolling is not his");
  late.timers[0].fn(); late.target.dispatchEvent(new Event('keydown'));
  assert.deepEqual([late.told, late.watch.over], [['late'], true]);
  const landed = make();
  landed.watch.stop(); landed.target.dispatchEvent(new Event('pointerdown')); landed.timers[0].fn();
  assert.deepEqual([landed.told, landed.watch.over], [[], false]);
  assert.match(reachProblem('late'), /took too long/);
});

test("an archive that can't be read is said, also above the board's own item of that id", () => {
  assert.match(notInArchive({ error: 'x', onBoard: true }), /archive couldn't be read, so this is the item on the board with the same id/);
  assert.match(notInArchive({ error: 'why', onBoard: false }), /not on the board, and the archive could not be read: why/);
  assert.match(notInArchive({ onBoard: false }), /nor in its archive/);
  assert.equal(notInArchive({ onBoard: true }), null);
});

test('an older server, which answers a single id with its newest archived items, shows none of them', async () => {
  const mine = { id: 'a1' };
  assert.deepEqual(archivedCopies([mine, { id: 'a1', text: 'twice' }], 'a1').length, 2);
  assert.deepEqual(archivedCopies([{ id: 'b2' }, mine], 'a1'), [mine]);
  assert.deepEqual(archivedCopies([], 'a1'), []);
  assert.throws(() => archivedCopies([{ id: 'b2' }, { id: 'a10' }, null], 'a1'), /can't look up a single item yet/);
  assert.match(await readFile(new URL('../src/orbit/useBoard.js', import.meta.url), 'utf8'), /items: id === null \? body\.items : archivedCopies\(body\.items, String\(id\)\)/);
});

test("the page's own part: the note above the card, the jump given up before it moves anything, and the address let go", async () => {
  const src = f => readFile(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  assert.match(await src('Board.jsx'), /notInArchive\(\{ error, onBoard: onBoard !== null \}\)[\s\S]{0,80}\{note && <p className="o-note"[^\n]*\n {6}\{onBoard\}/);
  const chat = await src('Chat.jsx');
  assert.match(chat, /if \(watch\?\.off\) return;[\s\S]{0,320}setTarget\(r\.id\)/);
  assert.match(chat, /return \(\) => \{ watch\.stop\(\); setJump\(j => \(j\?\.busy \? null : j\)\); \};/, 'an address that changes by itself takes the loading note with it');
  // A jump given up lets the next one in while its own page is still on the way, and does not free the gate under it.
  const gate = singleFlight();
  let gone = false, one, two;
  const first = gate.run(() => new Promise(ok => { one = ok; }), 'busy', () => gone);
  assert.deepEqual([gate.busy(), await gate.run(async () => 'ran', 'busy')], [true, 'busy']);
  gone = true;
  assert.equal(gate.busy(), false);
  const second = gate.run(() => new Promise(ok => { two = ok; }), 'busy');
  one('late'); await first;
  assert.deepEqual([gate.busy(), await gate.run(async () => 'ran', 'busy')], [true, 'busy']);
  two('found');
  assert.deepEqual([await second, gate.busy()], ['found', false]);
  assert.match(chat, /const ready = at !== null && messages\.length > 0 && at\.seq <= lastSeq\(messages\);/);
  assert.match(chat, /if \(!ready \|\| watch\.over \|\| followed\.current === at\) return;/);
  assert.match(chat, /<div className="o-chat-bottom"[^>]*>\s*(\{\/\*.*\*\/\}\s*)?\{jump && \(/, 'the note is in view, and over the cards');
  assert.match(await src('useChat.js'), /if \(!aliveRef\.current \|\| givenUp\(\)\) return 'error';/);
  // In the hook that has setRoute, and handed out from there.
  const app = await src('OrbitApp.jsx');
  const hook = app.slice(app.indexOf('function useRoute()'), app.indexOf('return [route, go, atMessage, atReminder, atPost];'));
  assert.ok(app.includes('return [route, go, atMessage, atReminder, atPost];') && hook.length < 4000, 'the hook, and not the file from there on');
  assert.match(hook, /const atReminder = useCallback\(/);
  assert.match(hook, /const atMessage = useCallback\([\s\S]*setRoute\(was => \(was\.at \|\| was\.newest \? parseRoute\('#chat'\) : was\)\)/);
  assert.match(app, /const \[route, go, atMessage, atReminder, atPost\] = useRoute\(\);/);
});

test("Find's classes are its own: no other component or stylesheet has one, and find.css touches no other", async () => {
  const dir = new URL('../src/', import.meta.url);
  const files = (await readdir(dir, { recursive: true })).filter(f => /\.(jsx?|css)$/.test(f) && !/orbit\/(Find\.jsx|find\.css)$/.test(f));
  assert.ok(files.length > 40 && files.includes('orbit/Finding.jsx') && files.includes('orbit/orbit.css'));
  for (const f of files) assert.ok(!/\bo-seek/.test(await readFile(new URL(f, dir), 'utf8')), f);
  const css = (await readFile(new URL('orbit/find.css', dir), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(s => !s.startsWith('@') && s !== 'from');
  assert.ok(rules.length > 25);
  // Each rule ends on something of Find's: its own class, or a tag inside one.
  for (const s of rules.flatMap(r => r.split(','))) assert.match(s.trim(), /\.o-seek[\w-]*(::?[\w-]+|\[open\])?( (ul|p|mark))?$/, s);
  const page = await readFile(new URL('orbit/Find.jsx', dir), 'utf8');
  assert.ok(!/o-find/.test(page));
});

test('the way out of the sheet is the word Close: the only cross is the one the browser draws in the box', async () => {
  const page = await readFile(new URL('../src/orbit/Find.jsx', import.meta.url), 'utf8');
  assert.match(page, /<button type="button" className="o-cbtn o-seek-close" onClick=\{find\.close\}>Close<\/button>/);
  assert.ok(!/[\u00d7\u2715\u2716]/.test(page));
});

test('what is found is drawn as text, and the words go in no address, log or storage', async () => {
  const src = f => readFile(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  const [page, state, api] = await Promise.all(['Find.jsx', 'useFind.js', 'findApi.js'].map(src));
  for (const code of [page, state, api]) assert.ok(!/dangerouslySetInnerHTML|innerHTML|Markdown|console\.|localStorage|sessionStorage/.test(code.replace(/^\s*\/\/.*$/gm, '')));
  assert.match(api, /fetch\('\/api\/find', \{ cache: 'no-store', headers: \{ 'X-Find': encodeURIComponent\(/);
  assert.match(state, /pushState\(\{ \[MARK\]: true \}, ''\)/);
});
