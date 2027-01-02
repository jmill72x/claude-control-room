// Names, not numbers (lib/orbit/id-names.js, name-sheet.js, orbit/idNames.js, orbit/IdName.jsx).
// Every id, title and text is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NAMES_ON, NAME_MAX, LOOKS_MAX, createNames, laneWord, numberPieces, numbersIn, numbersOf, questionNumbers, questionTexts, askTexts, shortTitle, spoken, withNumbers } from '../src/lib/orbit/id-names.js';
import { nameSheet, LOOKING, UNREAD, GONE } from '../src/lib/orbit/name-sheet.js';
import { plainCopy } from '../src/lib/orbit/plain-copy.js';
import { parseMarkdown, MD_MAX_INPUT } from '../src/lib/orbit/markdown.js';
import { growth, GROWTH_MAX } from './growth.js';

const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
const A = 'c0ffee01', B = 'c0ffee02', K = 'dead0001';
const ID = (start, n = 1) => `${start}-1111-4222-8333-${String(n).padStart(12, '0')}`;
const item = (id, lane = 'doing', title = 'Move the long bench', more = {}) => ({ id, lane, title, text: 'x', ...more });
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(ok => setImmediate(ok)); };
const cp = c => String.fromCodePoint(c);
const found = text => numbersIn(text).map(x => x.short);
const inTree = text => numbersOf(withNumbers(parseMarkdown(text)));

test('a number is eight small letters a to f and digits standing alone, and nothing longer', () => {
  assert.equal(NAMES_ON, true);
  for (const s of [A, `(${A})`, `${A}.`, `${A}: next`, `"${A}"`, `see ${A}...`, `${A}?`, `a ${A} b`, `[${A}]`, `x\n${A}\ny`, `${A}'s`]) assert.deepEqual(found(s), [A], s);
  for (const s of [`${A}1`, `1${A}`, `${A}${B}`, ID(A), `x-${A}`, `${A}-x`, A.toUpperCase(), `/${A}`, `${A}/x`, `${A}.html`, `#${A}`, `_${A}`, `${A}_`, 'c0ffee0', 'c0ffee0g', `https://x.example/a?b=(${A})`, `www.x.example/(${A})`, `é${A}`, '1790000000000-c0ffee01', '1790000000000']) assert.deepEqual(found(s), [], s);
  assert.deepEqual(numbersIn(`ab ${A} and (${B})`), [{ at: 3, short: A }, { at: 17, short: B }]);
});

test('a plain text in pieces is the same text, letter for letter', () => {
  for (const s of ['', 'no number', A, `${A} ${B}`, `x ${A}, y (${B}) z`]) assert.equal(numberPieces(s).map(p => p.short ?? p.text).join(''), s);
  assert.deepEqual(numberPieces(`x ${A}!`), [{ text: 'x ' }, { short: A }, { text: '!' }]);
  assert.deepEqual(numberPieces(null), [{ text: '' }]);
});

test('Markdown: in words, bold, lists and code that is the number alone; not in a link, an address, a code block or a longer run', () => {
  assert.deepEqual(inTree(`**${A}** and *${B}*\n\n- (${K})`), [A, B, K]);
  assert.deepEqual(inTree(`\`${A}\``), [A]);
  assert.deepEqual(inTree(`1\`x\`${A}`), [A], 'code beside it is no part of it');
  for (const s of [`\`git show ${A}\``, `[see ${A}](https://x.example/)`, `[**${A}**](https://x.example/)`, `[\`${A}\`](https://x.example/)`, `**[\`${A}\`](https://x.example/)**`, `https://x.example/${A}`, `\`\`\`\n${A}\n\`\`\``, `x/**${A}**`, `**${A}**-1111`]) assert.deepEqual(inTree(s), [], s);
  // The rest of the tree is what it was.
  const join = n => n.text ?? (n.children ?? n.items?.flat() ?? []).map(join).join('');
  const text = `# Head ${A}\n\nOne **two ${B}** three.\n\n1. a ${K}\n2. b`;
  assert.equal(withNumbers(parseMarkdown(text)).children.map(join).join('|'), parseMarkdown(text).children.map(join).join('|'));
  assert.deepEqual(numbersOf(withNumbers(parseMarkdown(`${A} ${A} ${B}`))), [A, B], 'each once');
});

test('looking for numbers takes a time that grows with the text, not with its square', () => {
  for (const [name, unit] of [['numbers', `${A} `], ['joined', `${A},`], ['hex', 'abcdef01'], ['dots', `${A}....`], ['bold', `**${A}** `], ['colons', '::::::::'], ['dots after one', '........']]) {
    const of = n => `${name === 'dots after one' ? A : ''}${unit.repeat(Math.ceil(n / unit.length))}`.slice(0, n);
    const big = of(Math.min(MD_MAX_INPUT, 60000)), small = of(big.length / 10);
    const g = growth(numbersIn, big, small);
    assert.ok(g.ratio < GROWTH_MAX, `${name}: ${JSON.stringify(g)}`);
  }
  const of = n => `**${A}** and (${B}) `.repeat(Math.ceil(n / 26)).slice(0, n);
  const [big, small] = [of(40000), of(4000)].map(parseMarkdown);
  const g = growth(t => withNumbers(t.tree), { tree: big, length: 40000 }, { tree: small, length: 4000 });
  assert.ok(g.ratio < GROWTH_MAX, JSON.stringify(g));
});

test('the title: one plain line, cut at a whole letter, without what shows as nothing; the lane in plain words', () => {
  assert.equal(shortTitle('  Two \n lines\there '), 'Two lines here');
  assert.equal(shortTitle(`a${cp(0x202e)}b${cp(0x200b)}c${cp(0xad)}d`), 'abcd');
  assert.equal(shortTitle('**bold** <b>x</b>'), '**bold** <b>x</b>', 'markup is characters');
  assert.equal(shortTitle('x'.repeat(NAME_MAX)).length, NAME_MAX);
  const cut = shortTitle('x'.repeat(NAME_MAX + 1));
  assert.equal(cut.length, NAME_MAX); assert.ok(cut.endsWith('…'));
  const flag = cp(0x1f1eb) + cp(0x1f1f7);
  assert.equal(shortTitle(`${'x'.repeat(NAME_MAX - 3)}${flag}yy`), `${'x'.repeat(NAME_MAX - 3)}…`, 'never half a flag');
  assert.deepEqual([laneWord('doing'), laneWord('idea'), laneWord('done'), laneWord('done', true), laneWord('odd')], ['Doing', 'Idea', 'Done', 'Done, archived', 'On the board']);
  assert.equal(spoken({ title: 'Move the long bench', lane: 'Doing' }), 'Move the long bench, Doing');
});

function make(answers = {}) {
  const s = { t: 1e6, asked: [], told: 0, answers };
  s.names = createNames({ now: () => s.t, around: change => { s.told++; change(); }, ask: async short => { s.asked.push(short); const a = s.answers[short]; if (a instanceof Error) throw a; return a ?? { short, state: 'none' }; } });
  return s;
}
const kept = (short = K, more = {}) => ({ short, state: 'ok', type: 'item', id: ID(short), title: 'Clear the gutter', opening: 'x', lane: 'done', archived: true, ...more });
const refusal = status => Object.assign(new Error('refused'), { status });

test('an item on the board has its name from the page\'s own list, and nobody is asked', async () => {
  const s = make();
  s.names.watch(A, [A]);
  assert.equal(s.names.get(A), null, 'nothing before the board is read');
  await settle(); assert.deepEqual(s.asked, []);
  s.names.setBoard([item(ID(A)), item(ID(B, 1)), item(ID(B, 2)), item('1790000000000', 'idea', 'An old one')]);
  await settle();
  assert.deepEqual(s.names.get(A), { id: ID(A), title: 'Move the long bench', lane: 'Doing', archived: false });
  assert.equal(s.names.get(A), s.names.get(A), 'the same object while it says the same');
  assert.equal(s.names.get(B), null, 'two items with one start');
  assert.deepEqual(s.asked, []);
  assert.equal(s.told, 1);
  s.names.setBoard([item(ID(A)), item(ID(K))]);
  assert.equal(s.told, 1, 'a change to what no text names draws nothing');
  s.names.setBoard(null);
  assert.equal(s.names.get(A), null, 'a board not read');
});

test('an id of the old shape names nothing: its start is a time, which other ids share, in the archive too', async () => {
  const s = make({ 17900001: kept('17900001', { id: '1790000199999' }) });
  s.names.setBoard([item('1790000000000', 'idea', 'An old one'), item(ID('17900002')), item('1790000200000')]);
  const all = ['17900000', '17900001', '17900002'];
  for (const x of all) s.names.watch(x, all);
  await settle();
  assert.deepEqual(all.map(s.names.get), [null, null, null], 'on the board, as the server says it, and beside a whole id');
  assert.deepEqual(s.asked, ['17900001'], 'what the board holds is not asked about');
});

test('nothing is drawn again unless a name on the page says something else', async () => {
  const s = make({ [K]: kept(), dead0003: { short: 'dead0003', state: 'unread' } });
  s.names.setBoard([item(ID(A))]);
  s.names.watch(A, [A]);
  assert.equal(s.told, 0, 'it was drawn with its name');
  for (const x of ['dead0002', 'dead0003', 'dead0004']) s.names.watch(x, [x]);
  await settle();
  assert.deepEqual([s.asked.length, s.told], [3, 0], 'answers that name nothing');
  const stop = s.names.watch(K, [K]); await settle();
  assert.equal(s.told, 1, 'one that does');
  s.t += 61e3; s.names.watch(K, [K]); await settle();
  assert.deepEqual([s.asked.length, s.told], [5, 1], 'the same answer again');
  stop();
  s.names.setBoard([item(ID(A))]); assert.equal(s.told, 1);
  s.names.setBoard([item(ID(A), 'done')]); assert.equal(s.told, 2);
  s.names.clear(); assert.deepEqual([s.told, s.names.get(K)], [3, null]);
});

test('an archived one is asked for, once a minute at most; anything but one item leaves the number', async () => {
  const s = make({ [K]: kept(), dead0002: { short: 'dead0002', state: 'many' }, dead0003: { short: 'dead0003', state: 'unread' }, dead0004: kept(K), dead0005: kept('dead0005', { archived: false }), dead0006: kept('dead0006', { id: ID(K) }), dead0008: { ...kept('dead0008'), short: K } });
  s.names.setBoard([item(ID(A))]);
  const all = [K, 'dead0002', 'dead0003', 'dead0004', 'dead0005', 'dead0006', 'dead0007', 'dead0008'];
  for (const x of all) s.names.watch(x, all);
  await settle();
  assert.deepEqual(s.asked, all);
  assert.deepEqual(s.names.get(K), { id: ID(K), title: 'Clear the gutter', lane: 'Done, archived', archived: true });
  for (const x of all.slice(1)) assert.equal(s.names.get(x), null, x);
  s.t += 59e3; s.names.watch(K, [K]); await settle();
  assert.equal(s.asked.length, all.length);
  s.t += 2e3; s.names.watch(K, [K]); await settle();
  assert.equal(s.asked.length, all.length + 1);
  s.names.setBoard(null);
  assert.equal(s.names.get(K), null, 'a board not read: nobody can say it is the only one');
});

test('at most twenty lookups for one message, and those on the board are not counted', async () => {
  const s = make();
  s.names.setBoard([item(ID(A))]);
  const all = [A, ...Array.from({ length: 21 }, (_, i) => `feed${String(i).padStart(4, '0')}`)];
  for (const x of all) s.names.watch(x, all);
  await settle();
  assert.equal(LOOKS_MAX, 20);
  assert.deepEqual(s.asked, all.slice(1, 21));
});

test('refused as not a paired device, the page asks for nothing more for a minute', async () => {
  for (const status of [401, 403, 404]) {
    const s = make({ [K]: refusal(status), dead0002: kept('dead0002') });
    s.names.setBoard([]);
    s.names.watch(K, [K]); s.names.watch('dead0002', ['dead0002']); await settle();
    assert.deepEqual(s.asked, [K], String(status));
    s.t += 61e3; s.names.watch('dead0002', ['dead0002']); await settle();
    assert.equal(s.names.get('dead0002')?.title, 'Clear the gutter');
  }
  const s = make({ [K]: refusal(503), dead0002: kept('dead0002') });
  s.names.setBoard([]); s.names.watch(K, [K]); s.names.watch('dead0002', ['dead0002']); await settle();
  assert.deepEqual(s.asked, [K, 'dead0002'], 'a server that failed once is asked about the next');
});

test('an item that moves says so, and one that goes to the archive is never a bare number on the way', async () => {
  const s = make({ [A]: kept(A, { title: 'Move the long bench' }) });
  s.names.setBoard([item(ID(A))]);
  const seen = [];
  s.names.subscribe(() => seen.push(s.names.get(A) && spoken(s.names.get(A))));
  s.names.watch(A, [A]);
  s.names.setBoard([item(ID(A), 'done')]);
  s.names.setBoard([]);
  await settle();
  assert.deepEqual([...new Set(seen)], ['Move the long bench, Done', 'Move the long bench, Done, archived']);
  assert.deepEqual(s.asked, [A]);
  // Deleted, not archived: the archive says none, and the number is back.
  const d = make(); d.names.setBoard([item(ID(A))]); d.names.watch(A, [A]); d.names.setBoard([]); await settle();
  assert.equal(d.names.get(A), null);
  // The archive refuses: the number, not an old name for good.
  const f = make({ [A]: refusal(503) }); f.names.setBoard([item(ID(A))]); f.names.watch(A, [A]); f.names.setBoard([]); await settle();
  assert.deepEqual([f.names.get(A), f.told], [null, 1], 'and the page is told');
});

test('no longer paired: what the server said of the archive goes', async () => {
  const s = make({ [K]: kept() });
  s.names.setBoard([item(ID(A))]); s.names.watch(K, [K]); await settle();
  assert.ok(s.names.get(K));
  s.names.clear();
  assert.equal(s.names.get(K), null); assert.ok(s.names.get(A));
  assert.match(src('useChat.js'), /names\.clear\(\);\n {4}plainDesk\.clear\(\);/);
});

test('the sheet: the item as the board has it, else the archive\'s copy, else plain words', () => {
  const view = { id: ID(A), title: 'Move the lon…', lane: 'Doing', archived: false };
  const here = item(ID(A), 'doing', 'Move the long bench', { priority: 'P1', text: 'Move the long bench\nBy the south wall. Then more.' });
  const s = nameSheet({ view, here, kept: null });
  assert.deepEqual([s.item, s.archived, s.title, s.line, s.can], [here, false, 'Move the long bench', 'Doing · P1', true]);
  assert.equal(s.number, A, 'what the text has');
  assert.match(s.words, /By the south wall/); assert.ok(!s.words.includes('Then more'));
  const old = nameSheet({ view, here: null, kept: { item: { ...here, lane: 'done', priority: undefined } } });
  assert.deepEqual([old.archived, old.line, old.can], [true, 'Done, archived', true]);
  const of = k => { const x = nameSheet({ view, here: null, kept: k }); return [x.item, x.line, x.words, x.note, x.can]; };
  assert.deepEqual(of(null), [null, 'Doing', null, LOOKING, true]);
  assert.deepEqual(of({ error: true }), [null, 'Doing', null, UNREAD, true]);
  assert.deepEqual(of({ item: null }), [null, 'Gone', null, GONE, false]);
});

test('on the page: names in Chat, the Feed and the cards; nothing to tap in a button; nothing written, and no title in an address', () => {
  assert.equal(src('BriefBubble.jsx').match(/ names=\{names\} \/>/g).length, 2);
  for (const f of ['Chat.jsx', 'Outcomes.jsx', 'PlainWords.jsx', 'Feed.jsx']) assert.equal(src(f).match(/<Markdown [^\n]* names(?:=[^\n]+)? \/>/g).length, 1, f);
  assert.ok(src('Board.jsx').includes('<Named text={asks(item) ? detail : opening(detail)} flat files={!asks(item)} /></span>'));
  assert.ok(src('OrbitApp.jsx').includes('<NameSheet board={board}'));
  for (const f of ['idNames.js', 'IdName.jsx']) assert.ok(!/dangerouslySetInnerHTML|innerHTML|method:|localStorage|sessionStorage|title=\{/.test(src(f)), f);
  assert.equal(src('idNames.js').match(/fetch\(/g).length, 1);
  assert.ok(src('idNames.js').includes("fetch(`/api/refs/short/${short}`, { cache: 'no-store' })"));
  assert.ok(src('IdName.jsx').includes('if (view === null) return short;'));
  assert.ok(src('Chat.jsx').includes('useEffect(() => keepEnd(stayAtEnd), [stayAtEnd]);'));
  assert.ok(src('useThreadEnd.js').includes("stayAtEnd = useCallback(() => { if (first.current || !following.current) return false; toEnd('auto'); return true; }"));
  // The number is the chip's only text; the title and the lane are drawn by the stylesheet.
  assert.equal(src('IdName.jsx').match(/<span className="o-idname-n" aria-hidden="true">\{short\}<\/span>/g).length, 1);
  assert.ok(!/\{view\.(title|lane)\}/.test(src('IdName.jsx').replaceAll('data-name={view.title} data-lane={tagOf(view)}', '')));
  assert.ok(src('IdName.jsx').includes("const onCopy = e => plainCopy(e, window);") && src('IdName.jsx').includes("document.addEventListener('copy', onCopy)"));
  // On an open card the buttons keep their place, and wait a moment.
  assert.ok(src('idNames.js').includes("'.o-card-owner, .o-card-owner ~ *'"));
  assert.ok(/notes !== null, named\]\), picked\);/.test(src('PlainWords.jsx')));
  const css = src('id-name.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, c] of css.matchAll(/\.(o-[a-z-]+)/g)) assert.ok(/^o-(idname|idsheet|cbtn|chat)/.test(c), c);
});

// ---- the last places: the questions, the titles and the files ----

const TITLE = ' flat files={false} />';
test('a card\'s title has the names too, with nothing to tap; one that is no item\'s stays as it is', () => {
  const has = (f, ...tags) => { for (const tag of tags) assert.ok(src(f).includes(tag + TITLE), `${f} ${tag}`); };
  has('Waiting.jsx', '<span className="o-wcard-title">{card.itemId !== null ? <Named text={card.title}');
  assert.equal(src('Board.jsx').split(`<span className="o-card-title">{title.text ? <Named text={title.text}${TITLE} : '(no text)'}</span>`).length, 3, 'on the board and in the archive');
  has('QuestionRun.jsx', '{view.sent.line}</b>: <Named text={view.sent.title}', 'aria-describedby="o-run-at"><Named text={view.title}');
  has('Picks.jsx', '<b id={named} dir="auto"><Named text={row.title}');
  has('TodayThree.jsx', '<span className="o-three-title"><Named text={r.title}');
  has('Outcomes.jsx', '<b dir="auto"><Named text={r.title}');
  has('PutOff.jsx', '<b dir="auto"><Named text={a.title}');
  has('Desk.jsx', 'dir="auto"><Named text={r.title ?? r.text}');
  has('AnswerBox.jsx', '<b>({c.letter})</b>{c.label && <span dir="auto"><Named text={c.label}'); // what he taps says what he reads
  has('IdName.jsx', 'className="o-idsheet-title" dir="auto"><Named text={s.title}');
  // What a screen reader's button says, and what is sent, is the title as it was written.
  assert.ok(src('PutOff.jsx').includes('aria-label={`Bring back: ${a.title}`}'));
});

test('a question\'s words: names in every list, to tap on an open card alone', () => {
  for (const f of ['QuestionRun.jsx', 'Picks.jsx']) for (const tag of src(f).match(/<Linked [^>]*\/>/g)) assert.ok(tag.endsWith(' flat />'), tag);
  for (const tag of src('Waiting.jsx').match(/<Linked [^>]*\/>/g)) assert.ok(!tag.includes('flat'), tag);
  for (const tag of src('AskHere.jsx').match(/<Linked [^>]*\/>/g)) assert.ok(tag.endsWith(' flat={flat} />'), tag);
  // In the sheet of a name, where a tap on another would take the sheet away under his answer.
  assert.ok(/<AskHere [^>]* flat \/>/.test(src('IdName.jsx')));
  assert.ok(!/<AskHere [^>]* flat/.test(src('Board.jsx')));
});

test('a name that comes in late makes the answer\'s buttons wait, and never takes "read it again" away', () => {
  assert.match(src('idNames.js'), /export function useNamesHold\(text, hold, on\) \{\n {2}const said = useNamesSaid\(text\);\n {2}const was = useRef\(said\);\n {2}useLayoutEffect\(\(\) => \{\n {4}if \(was\.current === said\) return;\n {4}was\.current = said;\n {4}if \(on\) hold\(\);/);
  // hold() settles a reworded question, so a card that has one is left out.
  assert.ok(src('Waiting.jsx').includes("useNamesHold(card.itemId === null ? '' : [...texts, ...near].join('\\n'), () => holdItem(card.answer.item), open && answered?.mode === 'ask' && answered.reworded === null);"));
  assert.match(src('QuestionRun.jsx'), /const named = useNamesHold\(shownTexts\.join\('\\n'\), \(\) => hold\(id\), id !== null\);/);
  assert.match(src('QuestionRun.jsx'), /useSettled\(`\$\{pick\.letter\} \$\{pick\.lead\} \$\{pick\.text\} \$\{named\}`\)/);
  assert.match(src('AskHere.jsx'), /useHeld\(`\$\{askShape\(here\)\} \$\{named\}`, SETTLE_MS,/);
  assert.match(src('Picks.jsx'), /useHeld\(`\$\{moves\} \$\{view\.shape\} \$\{named\}`\)/);
});

// Nothing can be tapped on an answer's button to see which of two it is.
test('two items that would read the same in one question both keep their numbers; one that is alone in it has its name', () => {
  const s = make();
  const long = 'Sand and oil every plank of the long garden bench, part';
  s.names.setBoard([item(ID(A), 'idea', `${long} one`), item(ID(B), 'done', `${long.toUpperCase()}  two`), item(ID(K), 'idea', 'Clear the gutter')]);
  assert.equal(s.names.get(A).title.length, NAME_MAX);
  const all = [A, B, K];
  assert.deepEqual(all.map(x => s.names.get(x, all)?.title ?? x), [A, B, 'Clear the gutter'], 'as shown: after the cut, and capitals or not');
  assert.deepEqual([s.names.get(A, [A, K]).title, s.names.get(A, [A, A]).title, s.names.get(A).title], Array(3).fill(s.names.get(A).title), 'without the other, twice the same one, and where a tap tells');
  // What shows as nothing, and the same letter written another way, tell nobody anything. (Letters of another
  // alphabet that only look alike do pass as different.)
  const same = (one, two) => { s.names.setBoard([item(ID(A), 'idea', one), item(ID(B), 'idea', two)]); return s.names.get(A, [A, B]) === null && s.names.get(B, [A, B]) === null; };
  assert.ok(same('Oil the bench', `Oil${cp(0x200b)} the   bench `));
  assert.ok(same('Oil the caf\u00e9 bench', 'oil the cafe\u0301 bench'));
  assert.ok(!same('Oil the bench, one', 'Oil the bench, two'));
});

test('an archived item without a title is named by its first words, compared or not', async () => {
  const s = make({ [K]: kept(K, { title: '', opening: 'Rake the yard' }) });
  s.names.setBoard([item(ID(A), 'idea', 'Oil the bench')]);
  s.names.watch(K, [A, K]); await settle();
  assert.deepEqual([s.names.get(K).title, s.names.get(K, [A, K]).title], ['Rake the yard', 'Rake the yard']);
});

test('names one after the other: the first goes back to its number when its twin comes in, in one draw', async () => {
  const s = make({ [K]: kept(K, { title: 'Oil the bench' }) });
  s.names.setBoard([item(ID(A), 'idea', 'Oil the bench')]);
  const all = [A, K];
  for (const x of all) s.names.watch(x, all);
  assert.deepEqual([s.names.get(A, all).title, s.names.get(K, all)], ['Oil the bench', null]);
  const was = s.told; await settle();
  assert.deepEqual([s.names.get(A, all), s.names.get(K, all), s.told - was], [null, null, 1]);
  assert.equal(s.names.get(K).title, 'Oil the bench', 'what the buttons wait for (useNamesSaid) did change');
  s.names.setBoard([item(ID(A), 'idea', 'Paint the bench')]);
  assert.deepEqual(all.map(x => s.names.get(x, all).title), ['Paint the bench', 'Oil the bench']);
});

test('a question\'s numbers are those of its words, why it matters, its choices and the pick, also where a cut made one', () => {
  const card = { what: `After ${A}: (a)${B} or (b) ${K}?`, why: 'dead0002 waits.', answer: { choices: [{ letter: 'a', label: B }, { letter: 'b', label: `${K}?` }] } };
  assert.deepEqual(questionNumbers(questionTexts(card)), [A, K, 'dead0002', B]);
  assert.deepEqual(questionNumbers(questionTexts({ what: null, why: undefined })), []);
  assert.deepEqual(questionNumbers(questionTexts({ what: 'x' }, [A, undefined, `${A} ${B}`])), [A, B]);
});

test('every place that asks draws its names as one question, and a text with nothing to tap looks at its own', () => {
  const jsx = src('IdName.jsx');
  assert.ok(jsx.includes('const view = useName(short, all, one.includes(short) ? one : among);'));
  assert.ok(jsx.includes('among={flat ? own : null}'));
  assert.ok(src('idNames.js').includes('() => names.get(short, among), () => null);'));
  // The other one may stand on no page yet, or change its title there: it is watched, and not asked about.
  assert.ok(src('idNames.js').includes('const stops = (among ?? []).filter(other => other !== short).map(other => names.watch(other));'));
  assert.ok(src('AskHere.jsx').includes('<Question texts={texts}>') && src('AskHere.jsx').includes('const texts = here.card ? askTexts(null, here.card) : [];'));
  // What the buttons wait for is all that can turn a name back into its number: the question's own, and what stands around it.
  assert.ok(src('AskHere.jsx').includes("useNamesSaid([...texts, ...near].join('\\n'))"));
  assert.ok(src('PlainWords.jsx').includes('open ? notes : fresh, ...near].filter(Boolean)'));
  for (const f of ['AskHere.jsx', 'PlainWords.jsx', 'Waiting.jsx']) assert.ok(src(f).includes('const near = useNear();'), f);
});

test('a title and its question are compared with each other, and so are the rows of a list he picks from', () => {
  const s = make();
  s.names.setBoard([item(ID(A), 'idea', 'Oil the bench'), item(ID(B), 'done', 'Oil the bench'), item(ID(K), 'idea', 'Clear the gutter')]);
  const card = { what: `Which first: (a) ${B} or (b) ${K}?`, answer: { choices: [{ letter: 'a', label: B }, { letter: 'b', label: `${K}?` }] } };
  const all = questionNumbers(askTexts(`After ${A}`, card));
  assert.deepEqual(all, [A, B, K]);
  assert.deepEqual(all.map(x => s.names.get(x, all)?.title ?? x), [A, B, 'Clear the gutter']);
  assert.equal(s.names.get(B, questionNumbers(askTexts(null, card))).title, 'Oil the bench', 'without the title it read like the item in it');
  assert.deepEqual(askTexts(null, null), []);
  assert.deepEqual(askTexts('T', { what: 'q', why: 'w' }, ['cut', undefined]), ['T', 'q', 'w', 'cut']);
  const rows = [`Land ${A}?`, `Land ${B}?`];
  assert.deepEqual(rows.map(t => s.names.get(numbersIn(t)[0].short, questionNumbers(rows))), [null, null]);
});

test('on the page: one comparison for all that is before him where he answers or picks', () => {
  // One inside another looks at both (a card in its list, the question in the sheet of a name).
  assert.ok(src('IdName.jsx').includes('const key = JSON.stringify([...near, ...texts]);'));
  const open = (f, ...tags) => { for (const t of tags) assert.ok(src(f).includes(t), `${f} ${t}`); };
  // A card of Needs you, its title in it; and the list of them.
  open('Waiting.jsx', 'const texts = card.itemId === null ? [] : askTexts(card.title, card);', '<Question texts={[...view.elsewhere, ...view.shown].filter(c => c.itemId !== null).map(c => c.title)}>');
  assert.match(src('Waiting.jsx'), /return \(\n {4}<Question texts=\{texts\}><div className=\{`o-wcard o-wcard-/);
  // The run: the whole screen, with the title of the last answer.
  open('QuestionRun.jsx', 'askTexts(view.title, card, [view.sent?.title, ...(pick ? [pick.lead, pick.text, ...pick.rest.map(c => c.text)] : [])])');
  assert.match(src('QuestionRun.jsx'), /onClose=\{onClose\}><Question texts=\{shownTexts\}>\n {6}<div className="o-run-top">/);
  // The picks: every row, title and words.
  open('Picks.jsx', 'const texts = view.rows.flatMap(row => askTexts(row.title, row, [row.lead, row.pick?.text]));', "useNamesSaid(texts.join('\\n'))", '<Question texts={texts}><ul className="o-picks-rows">');
  assert.equal(src('Picks.jsx').split('<Question').length, 2);
  open('PutOff.jsx', '<Question texts={away.map(a => a.title)}><ul className="o-away-list">');
  open('TodayThree.jsx', "<Question texts={rows.map(r => r?.title)}><ol className=\"o-three-rows\">");
  // The Board's open card and the sheet of a name: their title and words with the question in them.
  open('Board.jsx', 'const asked = open && BOARD_ASKS && answers?.state.can === true ? askCard(item) : null;', '<Question texts={asked ? askTexts(title.text, asked, [detail]) : []}><article');
  open('IdName.jsx', 'const asked = SHEET_ASKS && answers?.state.can === true ? askCard(here) : null;', '<Question texts={asked ? askTexts(s.title, asked, [s.words]) : []}>');
});

test('a late name moves nothing he would tap in a name\'s own sheet either: it is one of the boxes that hold their place', () => {
  const js = src('idNames.js');
  assert.ok(js.includes("['.o-idsheet-in', ['.o-here > .o-here-q ~ *', '.o-here, .o-here *', '.o-idsheet-foot', '.o-idsheet-words']]"));
  assert.ok(src('IdName.jsx').includes('<div className="o-idsheet-in">'));
  assert.match(src('id-name.css'), /\.o-idsheet-in \{[^}]*overflow-y: auto/, 'it is what scrolls');
});

test('a file: names in its words, headings and tables; one list of numbers for the whole file; its list asks for none', () => {
  const papers = src('Papers.jsx');
  assert.ok(papers.includes('<Markdown text={text} className="o-md o-paper-md" names="items" all={all} flat={flat} />'));
  assert.ok(papers.includes("const all = useMemo(() => [...new Set(numbersIn(paper.text).map(n => n.short))], [paper]);"));
  assert.ok(papers.includes('<Inline nodes={withNumbers({ children: [{ type: \'p\', children: read(text) }] }).children[0].children} all={all} flat={flat} />') && papers.includes('const { all, flat, read = parseInline } = useContext(Names);'));
  assert.ok(papers.includes('<Named text={r.title} flat files={false} all={NONE} />') && papers.includes('const NONE = [];'));
  assert.ok(papers.includes("<Named text={p?.title ?? 'File'} flat files={false} />"));
  // Over the page there is one sheet at a time, so nothing to tap in a file's own sheet.
  assert.ok(/<PaperText [^>]* flat \/>/.test(src('PaperSheet.jsx')) && !/<PaperText [^>]* flat/.test(papers));
  const md = src('Markdown.jsx');
  assert.ok(md.includes('const all = given ?? own;'));
  assert.ok(md.includes("case 'id': return <IdName key={i} short={n.text} all={all} flat={flat} />;"));
});

test('the numbers of a table cell and a heading are found as in any other line', () => {
  const cell = text => withNumbers({ children: [{ type: 'p', children: parseMarkdown(text).children[0].children }] }).children[0].children;
  assert.deepEqual(numbersOf({ children: cell(`**${A}** and ${B}`) }), [A, B]);
  assert.deepEqual(numbersOf({ children: cell(`tree ${A}${B}`) }), []);
});

test('his place while names come in: the answer\'s buttons first, then the card, and a box that scrolls by itself', () => {
  const js = src('idNames.js');
  assert.match(js, /const MARKS = \['\.o-wcard-open \.o-answer', /);
  assert.ok(js.includes("'.o-card-body > .o-here > .o-here-q ~ *', '.o-card-body > .o-here, .o-card-body > .o-here *'"), 'the box under a question before the question');
  assert.ok(js.includes("'.o-wcard:not(dialog *)'"), 'never one of the run, which has its own');
  assert.match(js, /\['dialog \.o-run-body', \[/);
  assert.match(js, /\['\.o-papersheet-text', \[/);
  // The first one in sight, or the next that is still there after the change.
  assert.ok(js.includes('all.find(({ mark, group }) => mark.isConnected && (groupOf === null || '));
  // What rounding leaves of one name is made good at the next, and never adds up.
  assert.ok(js.includes('all.map(mark => ({ mark, top: placeOf({ el, mark }), group: groupOf?.(mark) }))') && js.includes('places.set(el, { mark, meant: top, left: mark.getBoundingClientRect().top });'));
});

// ---- a copy with a chip in it ----

function copy({ from = null, text = `Bench ${A}`, chip = true, collapsed = false, event = {} } = {}) {
  const got = { set: [], kept: false };
  const picked = { isCollapsed: collapsed, containsNode: () => chip, toString: () => text };
  plainCopy({ defaultPrevented: false, target: from, clipboardData: { setData: (...a) => got.set.push(a) }, preventDefault: () => { got.kept = true; }, ...event },
    { getSelection: () => picked, document: { querySelectorAll: () => [{}] } });
  return got;
}
const NOT_OURS = { set: [], kept: false };
// As the browser has it: an element, or one inside of it, answers closest() for its own tag.
const inside = tag => ({ closest: sel => (sel.split(',').some(s => s.trim() === tag) ? {} : null) });

test('a copy with a chip in it is plain text alone; one without, or of no selection, is the browser\'s', () => {
  const plain = { set: [['text/plain', `Bench ${A}`]], kept: true };
  for (const from of [null, inside('p'), { nodeType: 3 }]) assert.deepEqual(copy({ from }), plain);
  for (const how of [{ chip: false }, { collapsed: true }, { event: { defaultPrevented: true } }, { event: { clipboardData: null } }]) assert.deepEqual(copy(how), NOT_OURS);
});

test('a copy from the message box, or any box he types in, is never replaced by the page\'s words', () => {
  for (const tag of ['input', 'textarea']) assert.deepEqual(copy({ from: inside(tag) }), NOT_OURS, tag);
});

test('a selection with no text in it leaves the clipboard as it was', () => {
  assert.deepEqual(copy({ text: '' }), NOT_OURS);
});

test('one that was drawn without the numbers of its message is itself, and is never asked about', async () => {
  for (const all of [undefined, null, 'dead0009', {}, [], ['dead0008']]) {
    const s = make(); s.names.setBoard([]);
    let stop;
    assert.doesNotThrow(() => { stop = s.names.watch('dead0009', all); }, String(all));
    await settle();
    s.names.setBoard([{ id: `${A}-1111-4222-8333-000000000001`, lane: 'idea', title: 'Another board' }]);
    await settle();
    assert.ok(!s.asked.includes('dead0009'), String(all));
    assert.doesNotThrow(stop);
  }
});
