// Find (lib/find.mjs, lib/find-routes.mjs; board 565d5fb5): one search over the board, the
// files and the chat, for the page's magnifier. Every item, file, message and word here is
// invented; nothing reads the real ones or touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, realpath, utimes, readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { foldFind, parseFind, match, pieceOf, createFind, FIND_SHOWN, PIECE_CHARS } from '../lib/find.mjs';
import { createFindRoutes, FIND_PATH } from '../lib/find-routes.mjs';
import { createPapers, FILE_MAX, PER_FOLDER } from '../lib/papers.mjs';
import { createTodoStore } from '../todos.mjs';
import { makeChatEnv } from './helpers/chat-env.mjs';

const KEYISH = `ghp_${'aB3d'.repeat(9)}`; // shaped like a key, made up here
const T0 = Date.parse('2026-05-04T12:00:00Z');
const LRM = String.fromCodePoint(0x200e), SHY = String.fromCodePoint(0xad), RLO = String.fromCodePoint(0x202e);
const HALF = String.fromCharCode(0xd83d); // half a character
const live = () => new AbortController().signal;
const sleep = ms => new Promise(ok => setTimeout(ok, ms));

const item = (id, title, text = '', x = {}) => ({ id, title, text: `${title}. ${text}`, lane: 'idea', tag: 'Garden', priority: 'P2', ...x });
const say = (seq, text, x = {}) => ({ id: `m_msg${String(seq).padStart(5, '0')}`, seq, from: 'jeff', kind: 'chat', at: T0 + seq * 1000, text, ...x });
const shelf = list => ({ size: list.length, newest: n => list.slice(-n) });
const noPapers = { list: async () => ({ status: 'off', folders: [], papers: [] }), texts: async function* () {} };

// A find over made-up sources; `log` holds what it said.
function make({ board = [], archive = [], papers = noPapers, chat = [], ...over } = {}) {
  const log = [];
  const pick = v => (typeof v === 'function' ? v : async () => v);
  const find = createFind({ board: pick(board), archive: pick(archive), papers, chat: typeof chat === 'function' ? chat : () => shelf(chat), log: l => log.push(l), ...over });
  const ask = async (words, signal = live()) => {
    const q = parseFind(words);
    assert.ok(q.ok, q.error);
    return find.search(q.terms, { signal });
  };
  return { find, ask, log };
}

// Files on disk, read through the real papers module.
async function files(t, { names = ['Reports'], ...over } = {}) {
  const top = await mkdtemp(join(tmpdir(), 'find-'));
  t.after(() => rm(top, { recursive: true, force: true }));
  const folders = names.map(name => ({ name, dir: join(top, name.toLowerCase()) }));
  for (const f of folders) await mkdir(f.dir, { mode: 0o755 });
  const papers = createPapers({ folders, check: async p => ({ real: await realpath(p), problem: null }), minReadMs: 0, now: () => T0, log: () => {}, ...over });
  const put = async (path, text, ago = 60) => { const p = join(top, path); await writeFile(p, text, { mode: 0o644 }); await utimes(p, T0 / 1000 - ago * 60, T0 / 1000 - ago * 60); };
  return { top, papers, put };
}
const titles = g => g.results.map(r => r.title);
const marked = r => r.marks.map(([a, b]) => r.snippet.slice(a, b));

// ---- the words ----

test('folding: case, accents, curly quotes, hidden characters and the final sigma go, and every place maps back', () => {
  assert.equal(foldFind('Cr\u00e8me BR\u00dbL\u00c9E').folded, 'creme brulee');
  assert.equal(foldFind('Cre\u0300me').folded, 'creme');
  assert.equal(foldFind(`don\u2019t \u201csay\u201d in${SHY}vis${LRM}ible`).folded, 'don\'t "say" invisible');
  assert.equal(foldFind('\u039f\u0394\u039f\u03a3').folded, foldFind('\u03bf\u03b4\u03cc\u03c2').folded);
  assert.equal(foldFind('\ufb01ne \u{1f600}').folded, 'fine \u{1f600}');
  // A match cut back out of the original, marks and all.
  for (const [text, word, whole] of [['a Cre\u0300me b', 'creme', 'Cre\u0300me'], [`x in${SHY}vis y`, 'invis', `in${SHY}vis`], ['\ufb01ne', 'fi', '\ufb01'], ['caf\u00e9', 'cafe', 'caf\u00e9'], ['plain', 'lai', 'lai']]) {
    const f = foldFind(text), j = f.folded.indexOf(word);
    assert.equal(text.slice(f.at(j), f.end(j + word.length)).normalize('NFC'), whole.normalize('NFC'), word);
  }
  assert.deepEqual([foldFind('').at(0), foldFind('').end(0)], [0, 0]);
});

test('the words: 2 to 100 characters, 8 at most, each once, and a refusal never quotes them', () => {
  assert.deepEqual(parseFind('  Two  WORDS two '), { ok: true, terms: ['two', 'words'] });
  assert.deepEqual(parseFind('ab'), { ok: true, terms: ['ab'] });
  assert.equal(parseFind('x'.repeat(100)).ok, true);
  for (const bad of [undefined, null, 7, '', ' ', 'a', `${LRM}${LRM}`, 'z'.repeat(101), 'q1 q2 q3 q4 q5 q6 q7 q8 q9']) {
    const got = parseFind(bad);
    assert.equal(got.ok, false, String(bad));
    assert.ok(!/zz|q9/.test(got.error));
  }
});

test('matching: every word, in any order, in the title or the text; whole words before the insides of others', () => {
  assert.equal(match('the ups', 'a battery', ['ups', 'fan']), null);
  assert.deepEqual(match('the ups', 'a battery', ['battery', 'ups']), { start: true, title: false });
  assert.deepEqual(match('ups battery', '', ['battery', 'ups']), { start: true, title: true });
  assert.deepEqual(match('user groups', '', ['ups']), { start: false, title: true });
  assert.deepEqual(match('user groups', 'the ups', ['ups']), { start: true, title: false }, 'inside a title word does not beat a whole one below it');
});

test('a piece: around the words, whole words at both ends, marks right, never long', () => {
  const text = `${'Soil and compost. '.repeat(30)}The kettle whistled at noon. ${'Rain and mulch. '.repeat(30)}`;
  const p = pieceOf(text, foldFind(text), ['kettle']);
  assert.deepEqual(marked(p), ['kettle']);
  assert.ok(p.cutStart && p.cutEnd && p.snippet.length <= PIECE_CHARS + 2);
  // Whole words wherever the cut falls.
  for (let n = 1; n < 13; n++) {
    const shifted = `${'Compost heaps '.repeat(20)}${'x'.repeat(n)} kettle ${'y'.repeat(n)} ${'sunflower beds '.repeat(20)}`;
    const { snippet } = pieceOf(shifted, foldFind(shifted), ['kettle']);
    assert.ok(shifted.includes(` ${snippet.trim()} `) && snippet.length > PIECE_CHARS / 2, `whole words: ${snippet}`);
  }
  // Unless the last one is a match.
  const tail = `kettle ${'soil '.repeat(20)}spout${'y'.repeat(90)} more`;
  assert.deepEqual(marked(pieceOf(tail, foldFind(tail), ['kettle', 'spout'])), ['kettle', 'spout']);
  // Where the words stand together wins over the first place that has one of them.
  const two = `Kettle first. ${'Soil. '.repeat(60)}The blue kettle here. ${'Soil. '.repeat(60)}`;
  assert.deepEqual(marked(pieceOf(two, foldFind(two), ['blue', 'kettle'])), ['blue', 'kettle']);
  // One long word stays, rather than nothing.
  const long = `${'x'.repeat(300)}kettle${'y'.repeat(300)}`;
  assert.deepEqual(marked(pieceOf(long, foldFind(long), ['kettle'])), ['kettle']);
  // Never half a character, at either end.
  for (const odd of ['', 'x']) {
    const faces = `${'\u{1f600}'.repeat(100)}${odd}kettle${odd}${'\u{1f600}'.repeat(200)}`;
    const { snippet } = pieceOf(faces, foldFind(faces), ['kettle']);
    assert.ok(snippet.isWellFormed() && !snippet.includes('\ufffd'), odd);
  }
  // No match in it: its opening, unmarked.
  assert.deepEqual(pieceOf('Short text.', foldFind('Short text.'), ['kettle']), { snippet: 'Short text.', marks: [], cutStart: false, cutEnd: false });
});

test("a piece leaves Markdown's marks out, and the matches move with the text", () => {
  const text = '## Heading\n| When | What |\n|---|---|\n| 02:10 | the **kettle** `boiled` |';
  const p = pieceOf(text, foldFind(text), ['kettle', 'boiled']);
  assert.ok(!/[*|`#]|---/.test(p.snippet), p.snippet);
  assert.deepEqual(marked(p), ['kettle', 'boiled']);
  // One he searched for stays.
  assert.deepEqual(marked(pieceOf('use ** here', foldFind('use ** here'), ['**'])), ['**']);
});

// ---- the board ----

test('the board: open before done, the archive too and marked done, by title, priority and date', async () => {
  const { ask } = make({
    board: [
      item('w', 'The weed killer', 'where groups met'), item('b', 'Backups', 'Nothing.'),
      item('p3', 'UPS three', '', { priority: 'P3', createdAt: '2026-04-01T00:00:00Z' }), item('p3b', 'UPS newer', '', { priority: 'P3', createdAt: '2026-04-02T00:00:00Z' }), item('p1', 'UPS one', '', { priority: 'P1', lane: 'doing' }),
      item('body', 'Power', 'Look at the UPS.', { priority: 'P0' }), item('d', 'UPS done', '', { lane: 'done', doneAt: '2026-05-01T00:00:00Z' })
    ],
    archive: [item('old', 'UPS older', '', { lane: 'done', doneAt: '2026-03-01T00:00:00Z', archivedAt: '2026-04-01T00:00:00Z' })]
  });
  const { board } = await ask('ups');
  assert.deepEqual(board.results.map(r => r.id), ['p1', 'p3b', 'p3', 'd', 'old', 'body', 'b', 'w']);
  assert.equal(board.total, 8);
  const by = Object.fromEntries(board.results.map(r => [r.id, r]));
  assert.deepEqual([by.p1.doing, by.p1.done, by.p1.priority, by.p1.area], [true, false, 'P1', 'Garden']);
  assert.deepEqual([by.d.done, by.d.archived, by.d.priority, by.d.at], [true, false, null, Date.parse('2026-05-01T00:00:00Z')]);
  assert.deepEqual([by.old.done, by.old.archived], [true, true]);
  assert.deepEqual(by.p1.titleMarks, [[0, 3]]);
});

test('the board: the ask and the area are searched, a title is not repeated in its piece, and an id finds its item', async () => {
  const { ask } = make({ board: [item('4f3c2b1a-long', 'Paint the gate', 'Green, two coats.', { ask: { what: 'Pick a colour', why: 'The shop shuts' } }), item('4f3x', 'Other')] });
  assert.equal((await ask('shop colour')).board.total, 1);
  assert.equal((await ask('garden gate')).board.total, 1);
  assert.equal((await ask('gate')).board.results[0].snippet, 'Green, two coats. \u00b7 Pick a colour \u00b7 The shop shuts');
  assert.deepEqual((await ask('4f3c2b')).board.results.map(r => r.id), ['4f3c2b1a-long']);
  assert.equal((await ask('4f3c2')).board.total, 0, 'five characters of an id are not enough');
  assert.equal((await ask('3c2b1a')).board.total, 0, 'nor its middle');
});

test('the board: odd ids and hand-edited rows. 7 and "7" are two items; one with no usable id shows with none', async () => {
  const { ask, log } = make({
    board: [item(7, 'Kettle number'), item('a b/c%2F?#', 'Kettle odd'), item('both', 'Kettle moved')],
    archive: [item('7', 'Kettle text', '', { lane: 'done' }), item('both', 'Kettle moved'), item(undefined, 'Kettle none'), item(HALF, `Kettle half ${HALF}`), item({ x: 1 }, 'Kettle object'), null, 'kettle', ['kettle'], { id: 'bare' }, { id: 'nums', title: 5, text: 9, tag: {}, ask: 'kettle' }]
  });
  const { board } = await ask('kettle');
  assert.equal(board.status, 'ok');
  assert.deepEqual(board.results.map(r => [r.id, r.archived]).sort((a, b) => String(a).localeCompare(String(b))), [[null, true], [null, true], [null, true], ['7', false], ['7', true], ['a b/c%2F?#', false], ['both', false]].sort((a, b) => String(a).localeCompare(String(b))));
  assert.ok(JSON.stringify(board).isWellFormed() && !/\\ud83d"/.test(JSON.stringify(board)));
  assert.deepEqual(log, []);
});

test('the board: an item with no title of its own answers its opening words', async () => {
  const { ask } = make({ board: [{ id: 'n', text: 'Fix the kettle before June. Then rest.', lane: 'idea' }] });
  const [r] = (await ask('rest')).board.results;
  assert.deepEqual([r.title, r.opening, r.area, r.priority], ['', 'Fix the kettle before June. Then rest.', '', null]);
});

test('hostile text comes back as the text it is, in JSON, with nothing made of it', async () => {
  const bad = `<img src=x onerror=alert(1)> [go](javascript:alert(1)) ${RLO}kettle`;
  const { ask } = make({ board: [item('h', bad, bad)], chat: [say(1, bad)] });
  const got = await ask('kettle');
  assert.ok(got.board.results[0].title.startsWith('<img src=x onerror=alert(1)> [go](javascript:alert(1))'));
  assert.deepEqual(Object.keys(got.chat.results[0]).sort(), ['at', 'cutEnd', 'cutStart', 'from', 'id', 'kind', 'marks', 'seq', 'snippet']);
  assert.deepEqual(marked(got.chat.results[0]), ['kettle']);
});

// ---- the files ----

test('files: a paper Files would open is found by title or text, with its id and folder and no path', async t => {
  const m = await files(t, { names: ['Plans', 'Reports'] });
  await m.put('plans/2026-05-01-a.md', '# Kettle plan\n\nWords.', 90);
  await m.put('reports/b.md', `# Report\n\n${'Soil. '.repeat(100)}The kettle broke.`, 10);
  const { files: got } = await make({ papers: m.papers }).ask('KETTLE');
  assert.deepEqual(got.results.map(r => [r.title, r.folder]), [['Kettle plan', 'Plans'], ['Report', 'Reports']]);
  const listed = (await m.papers.list()).papers;
  assert.deepEqual(got.results.map(r => r.id).sort(), listed.map(p => p.id).sort());
  assert.deepEqual([got.status, got.total, got.older], ['ok', 2, false]);
  assert.ok(!JSON.stringify(got).includes(m.top) && !/\.md/.test(JSON.stringify(got)));
});

test('files: one Files withholds, or finds too long, is not a result, a name, a piece or a count', async t => {
  const m = await files(t);
  await m.put('reports/ok.md', '# Fine\n\nkettle');
  await m.put('reports/kettle-keys.md', `# Kettle keys\n\nkettle ${KEYISH}`);
  await m.put('reports/kettle-long.md', `# Kettle long\n\nkettle ${'x'.repeat(FILE_MAX)}`);
  const seen = [];
  for await (const p of m.papers.texts()) seen.push(p.title);
  assert.deepEqual(seen, ['Fine'], 'the search is never handed one');
  const got = await make({ papers: m.papers }).ask('kettle');
  assert.deepEqual([got.files.total, titles(got.files), Object.keys(got.files).sort()], [1, ['Fine'], ['older', 'results', 'status', 'total']]);
  assert.ok(!/keys|long|ghp_/i.test(JSON.stringify(got)));
  assert.equal((await make({ papers: m.papers }).ask('ghp_')).files.total, 0);
});

test('files: one that turned secret-shaped, too long or away after the list was made is not handed over', async t => {
  const m = await files(t, { minReadMs: 60e3 });
  for (const n of ['a', 'b', 'c', 'd']) await m.put(`reports/${n}.md`, `# Kettle ${n}\n\nkettle`);
  assert.equal((await m.papers.list()).papers.length, 4);
  await m.put('reports/a.md', `# Kettle a\n\n${KEYISH}`);
  await m.put('reports/b.md', `# Kettle b\n\n${'x'.repeat(FILE_MAX)}`);
  await rm(join(m.top, 'reports/c.md'));
  const got = (await make({ papers: m.papers }).ask('kettle')).files;
  assert.deepEqual([got.status, got.total, titles(got)], ['ok', 1, ['Kettle d']]);
});

test("files: past a folder's newest it says so, and with no folders set they are off", async t => {
  const m = await files(t);
  for (let i = 0; i < PER_FOLDER + 1; i++) await m.put(`reports/n${i}.md`, `# Kettle ${i}`, i);
  const got = (await make({ papers: m.papers }).ask('kettle')).files;
  assert.deepEqual([got.total, got.results.length, got.older], [PER_FOLDER, FIND_SHOWN, true]);
  assert.deepEqual((await make({ papers: createPapers({ folders: [] }) }).ask('kettle')).files, { status: 'off', total: 0, results: [] });
});

// ---- the chat ----

test('the chat: chat and event lines, newest first, with what the page needs to go there', async () => {
  const { ask } = make({ chat: [say(1, 'the kettle'), say(2, 'kettle back', { from: 'jarvis' }), say(3, 'kettle card', { kind: 'permission' }), say(4, 'Kettle event', { kind: 'event', from: 'event' }), say(5, null)] });
  const { chat } = await ask('kettle');
  assert.deepEqual(chat.results.map(r => [r.seq, r.id, r.from, r.kind]), [[4, 'm_msg00004', 'event', 'event'], [2, 'm_msg00002', 'jarvis', 'chat'], [1, 'm_msg00001', 'jeff', 'chat']]);
  assert.equal((await make({ chat: () => null }).ask('kettle')).chat.status, 'off');
  const older = make({ chat: () => ({ size: 9, newest: () => [say(9, 'kettle')] }) });
  assert.equal((await older.ask('kettle')).chat.older, true);
});

// ---- one source failing, and the limits ----

test('a source that fails costs only itself, and neither the answer nor the log says why in words', async t => {
  t.mock.method(console, 'error', () => {});
  const boom = () => { throw Object.assign(new Error('/private/kettle'), { code: 'EIO' }); };
  const good = { board: [item('b', 'Kettle')], chat: [say(1, 'kettle')] };
  for (const [name, bad] of [['board', { board: async () => boom() }], ['files', { papers: { list: async () => boom(), texts: boom } }], ['files', { papers: { list: async () => ({ status: 'ok', folders: [] }), texts: async function* () { boom(); } } }], ['chat', { chat: boom }]]) {
    const { ask, log } = make({ ...good, ...bad });
    const got = await ask('kettle');
    assert.deepEqual(got[name], { status: 'failed', total: 0, results: [] }, name);
    for (const other of ['board', 'chat'].filter(k => k !== name)) assert.equal(got[other].total, 1, `${name} down, ${other} up`);
    assert.deepEqual(log, [`find: the ${name} source failed (EIO)`]);
    assert.ok(!/private/.test(JSON.stringify(got)));
  }
});

test("an archive that can't be read costs its own items, and is said", async () => {
  const { ask, log } = make({ board: [item('b', 'Kettle')], archive: async () => { throw new Error('/private'); } });
  const { board } = await ask('kettle');
  assert.deepEqual([board.status, board.total, board.noArchive], ['ok', 1, true]);
  assert.deepEqual(log, ["find: the board's archive could not be read (error)"]);
  assert.equal('noArchive' in (await make({ board: [item('b', 'Kettle')] }).ask('kettle')).board, false);
});

test('limits: the best FIND_SHOWN are answered and all are counted', async () => {
  const { chat, board } = await make({ board: Array.from({ length: 200 }, (_, i) => item(`i${i}`, `Kettle ${i}`)), chat: Array.from({ length: 200 }, (_, i) => say(i + 1, 'kettle')) }).ask('kettle');
  assert.deepEqual([chat.total, chat.results.length, chat.results[0].seq, board.total, board.results.length], [200, FIND_SHOWN, 200, 200, FIND_SHOWN]);
});

test('limits: the files stop at their bytes, with what was found', async t => {
  const m = await files(t);
  for (let i = 0; i < 5; i++) await m.put(`reports/n${i}.md`, `# Kettle ${i}\n\n${'x'.repeat(980)}`, i);
  const got = (await make({ papers: m.papers, bytes: 2500 }).ask('kettle')).files;
  assert.deepEqual([got.status, got.total, got.partial, titles(got)[0]], ['ok', 2, true, 'Kettle 0']);
});

test('limits: a source out of time answers what it has, and one that hangs is failed; the others answer', async () => {
  let t = 0;
  const slow = make({ board: [item('b', 'Kettle')], chat: Array.from({ length: 50 }, (_, i) => say(i + 1, 'kettle')), ms: 100, now: () => (t += 3) });
  const got = await slow.ask('kettle');
  assert.ok(got.chat.partial === true && got.chat.total > 0 && got.chat.total < 50, String(got.chat.total));
  const hung = make({ board: () => new Promise(() => {}), chat: [say(1, 'kettle')], ms: 20 });
  const after = await hung.ask('kettle');
  assert.deepEqual([after.board.status, after.chat.total, hung.log], ['failed', 1, ['find: the board source failed (SLOW)']]);
});

test('a search lets others in while it works, and stops soon after it is dropped', async () => {
  let read = 0;
  const stop = new AbortController();
  const chat = () => ({ size: 1e4, newest: () => Array.from({ length: 1e4 }, (_, i) => ({ ...say(i, null), get text() { if (++read === 100) setImmediate(() => stop.abort()); return 'soil '.repeat(400); } })) });
  let t = 0;
  const { find } = make({ chat, ms: 1e9, now: () => (t += 1) });
  assert.equal(await find.search(['kettle'], { signal: stop.signal }), null);
  assert.ok(read >= 100 && read < 200, `read ${read} times`);
});

// A clock that only the work moves: `t` goes on by `step` at each look at it. `held` is the
// most looks between two turns of the server's own loop, `turns` how many of those there were
// (work done in one go looks at no clock, so it shows there), and `all` every look.
function heldBy(step) {
  let t = 0, looks = 0, held = 0, turns = 0, all = 0, on = true;
  const spin = () => { held = Math.max(held, looks); looks = 0; turns++; if (on) setImmediate(spin); };
  setImmediate(spin);
  return { now: () => { looks++; all++; return (t += step); }, end: () => { on = false; return { held, turns, all }; } };
}

test('one long text in another script does not hold the server: the search stops inside it, and ends there when dropped', async () => {
  const long = '\u03ba\u03ae\u03c0\u03bf\u03c2 '.repeat(20_000);
  const papers = { list: async () => ({ status: 'ok', folders: [] }), texts: async function* () { yield { id: 'p', folder: 'f', name: 'g.md', title: 'Greek', at: T0, size: 9, text: long }; } };
  const cases = { text: { board: [{ ...item('g', 'Greek'), text: long }] }, title: { board: [{ ...item('g', long), text: '' }] }, file: { papers }, chat: { chat: [say(1, long)] } };
  for (const [name, sources] of Object.entries(cases)) {
    const clock = heldBy(5);
    const got = await make({ ...sources, ms: 1e9, now: clock.now }).ask('\u03ba\u03b7\u03c0\u03bf\u03c3');
    assert.equal(got.board.total + got.files.total + got.chat.total, 1, name);
    const { held, turns, all } = clock.end();
    // 100,000 letters are 50 stops, and every third or so lets the others in, not every one.
    assert.ok(held <= 12 && turns >= 10 && turns < all / 2, `${name}: ${JSON.stringify({ held, turns, all })}`);
  }
  const stop = new AbortController();
  let looks = 0;
  const { find } = make({ chat: [say(1, long)], ms: 1e9, now: () => { if (++looks === 12) stop.abort(); return looks * 5; } });
  assert.equal(await find.search(['zz'], { signal: stop.signal }), null);
  assert.ok(looks < 40, `${looks} looks at the clock after it was dropped`);
});

test('the server is let in between two pieces drawn, and three sources share one stop', async () => {
  const text = 'kettle '.repeat(200);
  const clock = heldBy(5);
  const got = await make({ board: Array.from({ length: 60 }, (_, i) => item(`i${i}`, `Kettle ${i}`, text)), chat: Array.from({ length: 60 }, (_, i) => say(i + 1, text)), ms: 1e9, now: clock.now }).ask('kettle');
  assert.deepEqual([got.board.results.length, got.chat.results.length], [FIND_SHOWN, FIND_SHOWN]);
  assert.ok(clock.end().held <= 12);
  // The draws themselves: each stops first, so one dropped after the last match draws no more.
  const stop = new AbortController();
  let drawn = 0;
  const chat = () => shelf(Array.from({ length: 30 }, (_, i) => ({ ...say(i + 1, 'kettle'), get from() { if (++drawn === 3) stop.abort(); return 'jeff'; } })));
  assert.equal(await make({ chat, ms: 1e9 }).find.search(['kettle'], { signal: stop.signal }), null);
  assert.equal(drawn, 3);
});

test('a source out of time still draws what it found', async () => {
  let t = 0;
  const { chat } = await make({ chat: Array.from({ length: 50 }, (_, i) => say(i + 1, 'kettle')), ms: 200, now: () => (t += 3) }).ask('kettle');
  assert.ok(chat.partial === true && chat.results.length === Math.min(chat.total, FIND_SHOWN) && chat.total > 0);
});

test('a title of any length is searched whole and shown as a line; a word is looked for at a start only so many times', async () => {
  const { ask } = make({ board: [item('t', `${'Soil and rain '.repeat(200)}kettle`)] });
  const [r] = (await ask('kettle')).board.results;
  assert.ok(r.title.length === 301 && r.title.endsWith('\u2026'), String(r.title.length));
  // Stands for one letter over and over, where every place has the word and none starts it.
  let looks = 0;
  const body = { includes: () => true, indexOf: (_, from = 0) => (++looks > 50_000 ? -1 : from + 1) };
  assert.equal(match('', body, ['aa']).start, false);
  assert.ok(looks < 10_100, `${looks} looks`);
});

// ---- the route ----

async function env(t, { find = { search: async terms => ({ terms }) }, devices = true, login = null } = {}) {
  const e = await makeChatEnv();
  const log = [];
  const routes = createFindRoutes({ find, devices: devices ? e.devices : null, login, log: (...a) => log.push(a.join(' ')) });
  e.extra.push(async (req, res) => (routes.owns(new URL(req.url, 'http://x').pathname) ? (await routes.handler(req, res), true) : false));
  t.after(() => e.close());
  return { ...e, log, ask: (words, headers = {}, path = FIND_PATH) => e.call({ path, headers: { ...(words === undefined ? {} : { 'x-find': encodeURIComponent(words) }), ...headers } }) };
}

test('the route: a paired device gets the answer, uncached, as JSON; the words come in a header in any script', async t => {
  const e = await env(t);
  const { cookie } = await e.pair('Test phone');
  const r = await e.ask('Caf\u00e9 \u65e5\u672c', { cookie });
  assert.deepEqual([r.status, r.json, r.headers['cache-control'], r.headers['x-content-type-options']], [200, { terms: ['cafe', '\u65e5\u672c'] }, 'no-store', 'nosniff']);
  assert.match(r.headers['content-type'], /^application\/json/);
});

test('the route: anyone else is refused before anything is searched; GET only', async t => {
  let searches = 0;
  const find = { search: async () => { searches++; return {}; } };
  const e = await env(t, { find, login: 'owner@example.com' });
  const { cookie } = await e.pair('Test phone');
  const owner = { 'x-forwarded-for': '100.64.0.9', 'tailscale-user-login': 'owner@example.com' };
  for (const [headers, status] of [[owner, 401], [{ ...owner, cookie: '__Host-jos=forged' }, 401], [{ ...owner, 'tailscale-user-login': 'someone@example.com', cookie }, 403], [{ cookie }, 403]]) {
    const r = await e.ask('kettle', headers);
    assert.deepEqual([r.status, r.headers['cache-control'], Object.keys(r.json)], [status, 'no-store', ['error']]);
  }
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await e.call({ method, path: FIND_PATH, headers: { ...owner, cookie, 'x-find': 'kettle' }, body: {} })).status, 405, method);
  assert.equal(searches, 0);
  assert.equal((await e.ask('kettle', { ...owner, cookie })).status, 200);
  const off = await env(t, { devices: false });
  assert.equal((await off.ask('kettle')).status, 401, 'with the chat off there are no devices');
  const { owns } = createFindRoutes({ find });
  assert.deepEqual(['/api/find', '/api/find/', '/api/finds', '/api/findings'].map(owns), [true, false, false, false]);
});

test('the route: words in the address, missing, too long or not decodable are refused, unread and never repeated', async t => {
  let searches = 0;
  const e = await env(t, { find: { search: async () => { searches++; return {}; } } });
  const { cookie } = await e.pair('Test phone');
  for (const path of ['/api/find?q=kettle', '/api/find?']) assert.equal((await e.ask('kettle', { cookie }, path)).status, 400, path);
  for (const headers of [{}, { 'x-find': 'k' }, { 'x-find': '%E0%A4%A' }, { 'x-find': 'kettle'.repeat(20) }, { 'x-find': `ok${'%20'.repeat(500)}` }]) {
    const r = await e.call({ path: FIND_PATH, headers: { cookie, ...headers } });
    assert.equal(r.status, 400, JSON.stringify(headers).slice(0, 40));
    assert.ok(!/kettle|%E0/.test(r.text));
  }
  assert.deepEqual([searches, e.log], [0, []]);
});

test('the route: a newer search from a device drops its older one; another device keeps its own', async t => {
  const going = [];
  const find = { search: (terms, { signal }) => new Promise(ok => { const s = { word: terms[0], signal, ok }; going.push(s); signal.addEventListener('abort', () => ok(null)); }) };
  const e = await env(t, { find });
  const a = await e.pair('Phone'), b = await e.pair('Tablet');
  const until = async n => { for (let i = 0; i < 200 && going.length < n; i++) await sleep(5); };
  const first = e.ask('older', { cookie: a.cookie }); await until(1);
  const other = e.ask('tablet', { cookie: b.cookie }); await until(2);
  const second = e.ask('newer', { cookie: a.cookie }); await until(3);
  const r = await first;
  assert.deepEqual([r.status, r.json.error], [409, 'a newer search took its place']);
  assert.deepEqual(going.map(s => s.signal.aborted), [true, false, false]);
  going[1].ok({ n: 'tablet' }); going[2].ok({ n: 'newer' });
  assert.deepEqual([(await other).json, (await second).json], [{ n: 'tablet' }, { n: 'newer' }]);
});

test('the route: a page that hangs up ends its search', async t => {
  let signal = null;
  const e = await env(t, { find: { search: (_, o) => { signal = o.signal; return new Promise(ok => o.signal.addEventListener('abort', () => ok(null))); } } });
  const { cookie } = await e.pair('Phone');
  const req = request({ host: '127.0.0.1', port: e.port, path: FIND_PATH, headers: { cookie, 'x-find': 'kettle' } });
  req.on('error', () => {});
  req.end();
  for (let i = 0; i < 200 && signal === null; i++) await sleep(5);
  assert.equal(signal.aborted, false);
  req.destroy();
  for (let i = 0; i < 200 && !signal.aborted; i++) await sleep(5);
  assert.equal(signal.aborted, true);
  assert.deepEqual(e.log, []);
});

test('the route: a search that throws is a 500 with fixed words, in the answer and the log', async t => {
  const e = await env(t, { find: { search: async () => { throw new Error('/private kettle'); } } });
  const { cookie } = await e.pair('Phone');
  const r = await e.ask('kettle', { cookie });
  assert.deepEqual([r.status, r.json], [500, { error: 'internal error' }]);
  assert.deepEqual(e.log, ['find: a search failed Error']);
});

// ---- the archive by id, and the wiring ----

test('the archive by id: every copy of that id as text, and none of another', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'find-board-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const old = n => ({ lane: 'done', doneAt: `2026-01-0${n}T00:00:00Z` });
  const todos = createTodoStore(join(dir, 'todos.json'));
  await todos.write([item('keep', 'Keep'), item('a/b', 'Slash', '', old(1)), item(7, 'Seven', '', old(2)), item('70', 'Seventy', '', old(3))]);
  await todos.archiveDone({ days: 14, now: Date.now() + 10 * 60e3 });
  assert.equal((await todos.archived()).total, 3);
  for (const [id, want] of [['a/b', ['Slash']], ['7', ['Seven']], ['keep', []], ['', []]]) {
    const page = await todos.archived({ id });
    assert.deepEqual([page.total, page.items.map(i => i.title)], [want.length, want], id);
  }
  assert.match(await readFile(new URL('../routes.mjs', import.meta.url), 'utf8'), /todos\.archived\(\{ offset, limit, id: query\.get\('id'\) \}\)/);
});

test("server.mjs: over the board, its archive, Files' own papers and the chat, behind the Feed's guard, before the open routes, and never in the dashboard", async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /const findRoutes = createFindRoutes\(\{\n {2}find: createFind\(\{\n {4}board: \(\) => todos\.read\(\),\n {4}archive: async \(\) => \(await todos\.archived\(\)\)\.items,\n {4}papers,\n {4}chat: \(\) => chatStoreForFind\n {2}\}\),\n {2}devices: chatDevicesForFeed,\n {2}login: chatSettings\.on \? chatSettings\.login : null\n\}\);/);
  assert.match(src, /\n {2}chatDevicesForFeed = chatDevices;\n {2}chatStoreForFind = chatStore;\n/);
  const routed = src.indexOf("if (findRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return findRoutes.handler(req, res);");
  assert.ok(routed > 0 && routed < src.indexOf("if (req.url.startsWith('/api/')) return api(req, res);"));
  assert.ok(!/find-routes|lib\/find\.mjs|\/api\/find\b/.test(await readFile(new URL('../routes.mjs', import.meta.url), 'utf8')));
});
