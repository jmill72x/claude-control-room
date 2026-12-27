// Papers, where they're named (lib/orbit/paper-names.js, orbit/paperNames.js, PaperName.jsx,
// PaperSheet.jsx). Every file, folder and text is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AFTER_CLOSE_MS, holdTaps } from '../src/lib/orbit/after-close.js';
import { PAPERS_ON, LIST_KEPT_MS, PATH_MAX, asksIn, byName, createPaperNames, lastPart, paperPieces, papersIn, spokenPaper, withPapers } from '../src/lib/orbit/paper-names.js';
import { NAME_MAX, numberPieces, withNumbers } from '../src/lib/orbit/id-names.js';
import { applyPapers, NO_PAPERS } from '../src/lib/orbit/papers.js';
import { parseMarkdown, MD_MAX_INPUT } from '../src/lib/orbit/markdown.js';
import { growth, GROWTH_MAX } from './growth.js';

const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
const code = f => src(f).replace(/^\s*(?:\/\/|\{\/\*).*$/gm, '');
const GARDEN = '2026-05-04-garden-plan.md', SHED = 'shed-notes.md';
const cp = c => String.fromCodePoint(c);
const found = text => papersIn(text).map(x => x.text);
const marksOf = (n, out = []) => { if (n.type === 'paper') out.push(n.text); for (const c of n.children ?? []) marksOf(c, out); for (const i of n.items ?? []) for (const b of i) marksOf(b, out); return out; };
const inTree = text => marksOf(withPapers(withNumbers(parseMarkdown(text))));
const paper = (n, name, more = {}) => ({ id: String(n).padStart(16, '0'), folder: 'Plans', name, title: 'Garden plan', state: 'ok', at: 1000, size: 10, ...more });
const listOf = (...papers) => ({ status: 'ok', folders: [{ name: 'Plans', status: 'ok', unreadable: 0, more: 0 }], papers });
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(ok => setImmediate(ok)); };

test('a name is a run of plain characters that ends in .md, alone or with one folder before it, where a word may stand', () => {
  assert.equal(PAPERS_ON, true);
  const paths = [GARDEN, `designs/${GARDEN}`, `Reports-2/${SHED}`, 'x.md', '_x.md', 'v1.2-notes.md'];
  for (const p of paths) assert.deepEqual(found(p), [p], p);
  for (const s of [`the plan is in ${GARDEN}.`, `(${GARDEN})`, `${GARDEN}: next`, `"${GARDEN}"`, `see ${GARDEN}...`, `${GARDEN}?`, `${GARDEN}, then`, `${GARDEN}'s end`, `[${GARDEN}]`, `a\n${GARDEN}\nb`, `(see ${GARDEN}).`, `(${GARDEN}):`]) assert.deepEqual(found(s), [GARDEN], s);
  assert.deepEqual(papersIn(`ab ${SHED} and (${GARDEN}).`), [{ at: 3, text: SHED }, { at: 22, text: GARDEN }]);
});

test('no name: in a web address, with .. or an empty folder, past a letter that is not plain, or a part of something longer', () => {
  for (const s of [`https://x.example/${GARDEN}`, `(https://x.example/a/${GARDEN})`, `www.x.example/${GARDEN}`, `x.example/docs/${GARDEN}`, `file:///designs/${GARDEN}`, `https://x.example/?f=(${GARDEN})`,
    `../${GARDEN}`, `designs/../${GARDEN}`, `designs/..${GARDEN}`, `a..b/${SHED}`, `designs//${GARDEN}`, `./${GARDEN}`, `~owner/${GARDEN}`, `designs/~/${GARDEN}`,
    `${GARDEN}x`, `${GARDEN}/x`, `${GARDEN}#part`, `${GARDEN}:12`, `${GARDEN}%20x`, `${GARDEN}.bak`, `é${GARDEN}`, `x@${GARDEN}`, `$HOME/${GARDEN}`, GARDEN.replace('.md', '.MD'),'.md', 'designs/.md', '-x.md', '.hidden.md', 'plan.txt', '']) assert.deepEqual(found(s), [], s);
  // A longer path says where the file is, which this page can't check: as it is written, the last part too.
  for (const s of [`/home/owner/designs/${GARDEN}`, `~/Documents/old/${GARDEN}`, `old/designs/${GARDEN}`, `~/${GARDEN}`, `/${GARDEN}`, `.notes/${SHED}`]) assert.deepEqual(found(`Delete ${s}?`), [], s);
  // A name with a space in it is what stands after the space, which is another file's name or none.
  assert.deepEqual(found('designs/garden plan.md'), ['plan.md']);
  assert.deepEqual(found(`${'a/'.repeat(PATH_MAX)}${SHED}`), [], 'a run no path has');
  assert.deepEqual(found(`${'a'.repeat(PATH_MAX)}.md`), [], 'nor a file');
});

test('Markdown: in words, bold, lists and code that is the name alone; not in a link, an address, a code block or a longer command', () => {
  assert.deepEqual(inTree(`**${GARDEN}** and *${SHED}*\n\n- (designs/${SHED})\n\n# ${GARDEN}`), [GARDEN, SHED, `designs/${SHED}`, GARDEN]);
  assert.deepEqual(inTree(`\`designs/${GARDEN}\``), [`designs/${GARDEN}`]);
  for (const s of [`\`cat ${GARDEN}\``, `[see ${GARDEN}](https://x.example/)`, `[\`${GARDEN}\`](https://x.example/)`, `https://x.example/${GARDEN}`, `<https://x.example/${GARDEN}>`, `\`\`\`\n${GARDEN}\n\`\`\``, `designs/**${GARDEN}**`, `**garden**-plan.md`]) assert.deepEqual(inTree(s), [], s);
  // The rest of the tree is what it was, an item's number beside it too.
  const join = n => n.text ?? (n.children ?? n.items?.flat() ?? []).map(join).join('');
  const text = `# Head ${SHED}\n\nOne **two designs/${GARDEN}** c0ffee01.\n\n1. a ${SHED}\n2. b`;
  assert.equal(withPapers(withNumbers(parseMarkdown(text))).children.map(join).join('|'), parseMarkdown(text).children.map(join).join('|'));
  assert.equal(JSON.stringify(withPapers(withNumbers(parseMarkdown(text)))).match(/"type":"id"/g).length, 1);
  assert.deepEqual(inTree('c0ffee01.-x.md'), [], 'a number is no part of a name');
});

test('a plain text in pieces is the same text, letter for letter, numbers and names both', () => {
  const pieces = s => paperPieces(numberPieces(s));
  for (const s of ['', 'none', GARDEN, `${GARDEN} ${SHED}`, `x ${GARDEN}, y (c0ffee01) z ${SHED}.`]) assert.equal(pieces(s).map(p => p.short ?? p.paper ?? p.text).join(''), s);
  assert.deepEqual(pieces(`x designs/${GARDEN}, c0ffee01.`), [{ text: 'x ' }, { paper: `designs/${GARDEN}` }, { text: ', ' }, { short: 'c0ffee01' }, { text: '.' }]);
});

test('looking for names takes a time that grows with the text, not with its square', () => {
  for (const [name, unit] of [['names', `${SHED} `], ['joined', `${SHED},`], ['one run', 'a.md'], ['folders', 'a/'], ['dots', `${SHED}....`], ['ends', '.md.md.md'], ['colons', `${SHED}::::`], ['bold', `**${SHED}** `], ['bars', '|.md']]) {
    const of = n => `${unit.repeat(Math.ceil(n / unit.length))}`.slice(0, n);
    const big = of(Math.min(MD_MAX_INPUT, 60000)), small = of(big.length / 10);
    const g = growth(papersIn, big, small);
    assert.ok(g.ratio < GROWTH_MAX, `${name}: ${JSON.stringify(g)}`);
  }
});

test('the words: the file\'s title and its folder, one plain line cut at a whole letter; no words for a name two files have', () => {
  const papers = applyPapers(NO_PAPERS, listOf(
    paper(1, GARDEN),
    paper(2, SHED, { title: `**Shed** <img src=x> \`notes\`${cp(0x202e)}${cp(0xad)}\nand more`, folder: 'Notes' }),
    paper(3, 'twice.md', { title: 'Twice' }), paper(4, 'twice.md', { folder: 'Notes' }), paper(5, 'three.md', { title: 'Three' }), paper(6, 'three.md', { folder: 'Notes' }), paper(7, 'three.md', { folder: 'Reports' }),
    paper(8, null, { title: 'A file whose name looks like a key', state: 'withheld' }),
    paper(9, 'long.md', { title: `${'Garden '.repeat(6)}${cp(0x1f469)}${cp(0x200d)}${cp(0x1f33e)} and the rest of it` }),
    paper(10, 'blank.md', { title: cp(0x200b) }), paper(11, 'shut.md', { title: 'Shut', state: 'long' })
  )).papers;
  const by = byName(papers);
  assert.deepEqual(by.get(GARDEN), { id: '0000000000000001', title: 'Garden plan', folder: 'Plans', name: GARDEN });
  assert.equal(by.get(SHED).title, 'Shed <img src=x> notes and more');
  assert.deepEqual([by.get('twice.md'), by.get('three.md')], [null, null]);
  assert.ok(by.get('long.md').title.length <= NAME_MAX && by.get('long.md').title.endsWith('…') && by.get('long.md').title.isWellFormed());
  assert.equal(by.get('blank.md').title, 'blank.md');
  assert.equal(by.get('shut.md').id, '0000000000000011', 'one that is not opened says so in its sheet');
  assert.equal([...by.keys()].length, 7);
  assert.equal(spokenPaper(by.get(GARDEN)), 'Garden plan, Plans');
  assert.deepEqual([lastPart(`~/a/${GARDEN}`), lastPart(GARDEN)], [GARDEN, GARDEN]);
});

test('files of one folder that would read the same have their file names for titles; so has one titled as another\'s name', () => {
  const titles = (...papers) => [...byName(applyPapers(NO_PAPERS, listOf(...papers)).papers).values()].map(v => v?.title ?? null);
  const LONG = `review-of-the-north-beds-and-the-greenhouse-roof-${'2'.repeat(12)}.md`;
  assert.deepEqual(titles(paper(1, GARDEN), paper(2, LONG), paper(3, SHED, { title: 'Shed notes' })), [GARDEN, LONG, 'Shed notes'], 'whole, though a title is cut');
  assert.deepEqual(titles(paper(1, GARDEN), paper(2, SHED, { folder: 'Notes' })), ['Garden plan', 'Garden plan'], 'the folder tells them apart');
  // As they are drawn: cut, on one line.
  const same = 'The north beds and the greenhouse roof, looked at ';
  assert.deepEqual(titles(paper(1, 'a.md', { title: `${same}in May` }), paper(2, 'b.md', { title: `${same}in June` })), ['a.md', 'b.md']);
  assert.deepEqual(titles(paper(1, 'a.md', { title: 'b.md' }), paper(2, 'b.md', { title: 'Beds' })), ['a.md', 'Beds']);
  assert.deepEqual(titles(paper(1, 'a.md', { title: 'a.md' })), ['a.md']);
});

test('a text that asks him, or lists choices, is one he decides from', () => {
  for (const s of [`Delete ${GARDEN}?`, `Is it (${SHED}?) or not`, `**Shall I?**\nThen I go on.`, `Which: "this?" or that`, `Pick:\n(a) ${SHED}\n(b) none`, `- **(A)** ${SHED}`]) assert.equal(asksIn(s), true, s);
  for (const s of ['', `The plan is in ${GARDEN}.`, 'See https://x.example/?q=1 for it.', 'a (b) c', 'What?ever']) assert.equal(asksIn(s), false, s);
  const g = growth(asksIn, '?"'.repeat(30000), '?"'.repeat(3000));
  assert.ok(g.ratio < GROWTH_MAX, JSON.stringify(g));
});

test('where he decides, a file\'s name stays as it is written: a question in Chat, an item that asks him, a reply under his answer', () => {
  const tree = code('Markdown.jsx');
  assert.ok(tree.includes("return names === 'items' ? withNumbers(read) : names ? withPapers(withNumbers(read)) : read;"));
  assert.ok(code('Chat.jsx').includes("names={!mine && asksIn(m.text) ? 'items' : true} />"));
  // A brief or a digest, folded and whole, by its whole text; the quote above a reply, by what it quotes; and no event line or notice.
  const brief = code('BriefBubble.jsx');
  assert.ok(brief.includes("const names = asksIn(m.text) ? 'items' : true;"));
  assert.deepEqual(brief.match(/<Markdown [^\n]*? \/>/g).map(s => / names=\{names\} \/>$/.test(s)), [true, true]);
  const chat = code('Chat.jsx');
  assert.deepEqual(chat.match(/<Named [^\n]*? \/>/g), ['<Named text={m.text} files={false} />', '<Named text={ev.text} files={false} />', '<Named text={quoteLine(quote)} files={!asksIn(quote?.text)} />']);
  assert.equal(asksIn(undefined), false, 'a quote whose message is not in the list');
  assert.ok(code('IdName.jsx').includes('<Named text={s.words} flat files={!asks(s.item)} />'));
  assert.ok(code('IdName.jsx').includes('(files ? paperPieces(numberPieces(text)) : numberPieces(text))'));
  const words = code('PlainWords.jsx');
  assert.ok(words.includes('const files = !asks(item);') && words.includes("names={files ? true : 'items'} />") && words.includes('<WithNew text={first} at={at.first} files={files} />') && words.includes('files={files} /></Net>}'));
  assert.ok(code('Outcomes.jsx').includes('names="items" />'));
});

test('an item that asks him shows no file chip in its new words either, on its closed card or its open one', () => {
  // Every text of an item's goes through one of these, so each of them has to be told; the drawn
  // page has the case too (docs/next/2026-12-25-paper-names.md).
  const tags = (file, name) => code(file).match(new RegExp(`<${name} [^>]*/>`, 'g')) ?? [];
  const closed = tags('Board.jsx', 'Named').filter(t => !t.includes('title.text')); // a title never names a file
  assert.equal(closed.length, 2, 'the start of its text, and its new words');
  assert.ok(closed.some(t => t.includes('detail.slice(added)')));
  for (const t of closed) assert.ok(t.includes(' files={!asks(item)} />'), t);
  const open = [...tags('PlainWords.jsx', 'WithNew'), ...tags('PlainWords.jsx', 'Named')];
  assert.equal(open.length, 6, 'its text, its notes, what is new in folded notes; and WithNew\'s own three');
  for (const t of open) assert.ok(t.includes(' files={files} />'), t);
  assert.ok(code('PlainWords.jsx').includes('const WithNew = ({ text, at, files }) =>'));
});

// ---- what the page knows ----

function rig(answer = listOf(paper(1, GARDEN))) {
  const s = { answer, asked: 0, told: 0, t: 1_000_000, timers: [], gate: null };
  s.names = createPaperNames({
    ask: async () => { s.asked += 1; const { answer: now } = s; if (s.gate) await s.gate; if (now instanceof Error) throw now; return now; },
    now: () => s.t,
    later: (job, ms) => { const x = { job, at: s.t + ms, off: false }; s.timers.push(x); return () => { x.off = true; }; }
  });
  s.names.subscribe(() => { s.told += 1; });
  s.pass = async ms => { s.t += ms; for (const x of s.timers.splice(0)) { if (x.off) continue; if (x.at <= s.t) x.job(); else s.timers.push(x); } await settle(); };
  return s;
}
const refused = status => Object.assign(new Error('no'), { status });

test('nothing is asked until a name is on the page; 21 of them cost one request, which says none of them', async () => {
  const names = Array.from({ length: 21 }, (_, i) => `bed-${i}.md`);
  const s = rig(listOf(...names.map((n, i) => paper(i + 1, n, { title: `Bed ${i}` }))));
  await settle();
  assert.equal(s.asked, 0);
  assert.equal(s.names.get('bed-3.md'), null);
  const stops = names.map(n => s.names.watch(`plans/${n}`));
  await settle();
  assert.equal(s.asked, 1);
  assert.deepEqual(names.map(n => s.names.get(`plans/${n}`).title), names.map((_, i) => `Bed ${i}`));
  assert.equal(s.told, 1, 'drawn once');
  await s.pass(10 * LIST_KEPT_MS);
  assert.equal(s.asked, 1, 'and nothing by itself after that');
  for (const stop of stops) stop();
  assert.match(src('paperNames.js'), /createPaperNames\(\{ ask: getPapers, around: keepPlace \}\)/);
});

test('a folder\'s own name, as the server says it, is the folder too: letter for letter, and never one that could mean two', async () => {
  const has = async (path, folders, folder = 'Plans') => {
    const s = rig({ status: 'ok', folders, papers: [paper(1, GARDEN, { folder })] });
    s.names.watch(path); await settle();
    return s.names.get(path)?.folder ?? null;
  };
  assert.deepEqual(papersIn(`See my_reports/${GARDEN} and _old/${SHED}.`).map(p => p.text), [`my_reports/${GARDEN}`, `_old/${SHED}`]);
  const F = (name, last, more = {}) => ({ name, status: 'ok', unreadable: 0, more: 0, ...(last === undefined ? {} : { last }), ...more });
  const two = [F('Plans', 'designs'), F('Reports', 'my_reports')];
  assert.equal(await has(`designs/${GARDEN}`, two), 'Plans');
  assert.equal(await has(`plans/${GARDEN}`, two), 'Plans', 'its name in config still is');
  assert.equal(await has(`my_reports/${GARDEN}`, two, 'Reports'), 'Reports');
  for (const path of [`Designs/${GARDEN}`, `design/${GARDEN}`, `my_reports/${GARDEN}`, `Reports/${GARDEN}`, `old/designs/${GARDEN}`, `~/designs/${GARDEN}`, `/designs/${GARDEN}`]) assert.equal(await has(path, two), null, path);
  // Two folders of one name: neither, also when one of them can't be read, or has the word as its name in config.
  const twins = [F('Plans', 'designs'), F('Old plans', 'designs')];
  assert.deepEqual([await has(`designs/${GARDEN}`, twins), await has(`designs/${GARDEN}`, twins, 'Old plans'), await has(`plans/${GARDEN}`, twins)], [null, null, 'Plans']);
  for (const other of [F('Old', 'designs', { status: 'missing' }), F('Old', 'Designs'), F('Designs', 'drafts')]) assert.equal(await has(`designs/${GARDEN}`, [F('Plans', 'designs'), other]), null, JSON.stringify(other));
  assert.equal(await has(`plans/${GARDEN}`, [F('Plans', 'designs'), F('Old', 'plans')]), null, 'one\'s name in config is the other\'s own');
  // A server from before it, or one that says something else: as it is written.
  for (const last of [undefined, null, 7, '']) assert.deepEqual([await has(`designs/${GARDEN}`, [F('Plans', last)]), await has(`plans/${GARDEN}`, [F('Plans', last)])], [null, 'Plans'], String(last));
});

test('a folder that is written has to be the one Files has the file in, by its name there', async () => {
  const s = rig();
  for (const path of [GARDEN, `Plans/${GARDEN}`, `plans/${GARDEN}`, `old/${GARDEN}`, `designs/${GARDEN}`, `reports/${GARDEN}`]) s.names.watch(path);
  await settle();
  const has = path => s.names.get(path)?.title ?? null;
  assert.deepEqual([has(GARDEN), has(`Plans/${GARDEN}`), has(`plans/${GARDEN}`)], ['Garden plan', 'Garden plan', 'Garden plan']);
  assert.deepEqual([has(`old/${GARDEN}`), has(`designs/${GARDEN}`), has(`reports/${GARDEN}`)], [null, null, null]);
});

test('the list is kept a minute; one that has the same words draws nothing again', async () => {
  const s = rig();
  const stop = s.names.watch(GARDEN);
  await settle();
  const was = s.names.get(GARDEN);
  stop();
  s.t += LIST_KEPT_MS - 1;
  s.names.watch(GARDEN)(); await settle();
  assert.equal(s.asked, 1);
  s.t += 1;
  s.answer = listOf(paper(1, GARDEN, { at: 2000 }), paper(2, SHED, { title: 'Shed notes' }));
  s.names.watch(GARDEN); await settle();
  assert.deepEqual([s.asked, s.told], [2, 1]);
  assert.equal(s.names.get(GARDEN), was, 'the same object');
});

test('a name that is not on the list is looked for once more when the minute is over, and then left', async () => {
  const s = rig();
  s.names.watch(GARDEN); await settle();
  // Named right after it was written: the list the page has is from before it.
  s.answer = listOf(paper(1, GARDEN), paper(2, SHED, { title: 'Shed notes' }));
  s.t += 5000;
  s.names.watch(SHED); await settle();
  assert.deepEqual([s.asked, s.names.get(SHED)], [1, null]);
  await s.pass(LIST_KEPT_MS - 5001); assert.equal(s.asked, 1);
  await s.pass(1);
  assert.deepEqual([s.asked, s.names.get(SHED).title], [2, 'Shed notes']);
  // One that no folder lists (past the newest 100, or no listed folder's) stays as it was written.
  s.names.watch('nowhere.md'); await settle();
  await s.pass(LIST_KEPT_MS); assert.equal(s.asked, 3);
  for (let i = 0; i < 5; i++) await s.pass(LIST_KEPT_MS);
  assert.deepEqual([s.asked, s.names.get('nowhere.md')], [3, null]);
  // Until it is named again.
  s.names.watch('nowhere.md'); await settle();
  assert.equal(s.asked, 4);
  // Named again within the minute, with the first still on the page: the file may be there by now.
  s.answer = listOf(paper(3, 'nowhere.md', { title: 'Here after all' }));
  s.t += 1000; s.names.watch('nowhere.md'); await settle(); assert.equal(s.asked, 4);
  await s.pass(LIST_KEPT_MS);
  assert.deepEqual([s.asked, s.names.get('nowhere.md')?.title], [5, 'Here after all']);
});

test('a name that came up while the list was on its way is looked for in the next one', async () => {
  const s = rig(listOf());
  let go; s.gate = new Promise(ok => { go = ok; });
  s.names.watch(SHED); await settle();
  s.names.watch(GARDEN); await settle();
  s.answer = listOf(paper(1, GARDEN));
  go(); s.gate = null; await settle();
  assert.deepEqual([s.asked, s.names.get(GARDEN)], [1, null]);
  await s.pass(LIST_KEPT_MS);
  assert.deepEqual([s.asked, s.names.get(GARDEN)?.title], [2, 'Garden plan']);
  // And one that this answer has already costs no other.
  const t = rig(); t.gate = new Promise(ok => { go = ok; });
  t.names.watch('nowhere.md'); await settle(); t.names.watch(GARDEN); await settle();
  go(); t.gate = null; await settle(); await t.pass(3 * LIST_KEPT_MS);
  assert.deepEqual([t.asked, t.names.get(GARDEN)?.title], [1, 'Garden plan']);
});

test('a file that goes from the list, or gets a twin, is as it was written again; one that comes back has its words', async () => {
  const s = rig();
  s.names.watch(GARDEN); await settle();
  const next = async answer => { s.answer = answer; s.t += LIST_KEPT_MS; s.names.watch('other.md')(); s.names.watch('other.md'); await settle(); return s.names.get(GARDEN)?.title ?? null; };
  assert.equal(await next(listOf()), null);
  assert.equal(await next(listOf(paper(1, GARDEN))), 'Garden plan');
  assert.equal(await next(listOf(paper(1, GARDEN), paper(2, GARDEN, { folder: 'Notes' }))), null);
  assert.equal(await next(listOf(paper(1, GARDEN, { title: 'Garden plan, second' }))), 'Garden plan, second');
});

test('a list that is refused, off or not an answer leaves every name as it was written', async () => {
  for (const status of [401, 403, 404]) {
    const s = rig(refused(status));
    s.names.watch(GARDEN); await settle();
    for (let i = 0; i < 5; i++) await s.pass(LIST_KEPT_MS);
    assert.deepEqual([s.names.get(GARDEN), s.asked], [null, 1], `${status}: and it is not asked again and again`);
    // A refusal takes back what was known.
    s.answer = listOf(paper(1, GARDEN)); s.names.watch(GARDEN); await settle(); assert.equal(s.names.get(GARDEN).title, 'Garden plan');
    s.t += LIST_KEPT_MS; s.answer = refused(status); s.names.watch(GARDEN); await settle(); assert.equal(s.names.get(GARDEN), null);
  }
  const off = rig({ status: 'off', folders: [], papers: [] });
  off.names.watch(GARDEN); await settle(); await off.pass(3 * LIST_KEPT_MS);
  assert.deepEqual([off.names.get(GARDEN), off.asked], [null, 1]);
  for (const bad of [null, {}, { status: 'ok' }, 'x']) { const s = rig(bad); s.names.watch(GARDEN); await settle(); assert.equal(s.names.get(GARDEN), null); }
});

test('a read that fails on the way is tried again in a minute, and what was known stays meanwhile', async () => {
  const s = rig(new Error('offline'));
  s.names.watch(GARDEN); await settle();
  assert.deepEqual([s.asked, s.names.get(GARDEN)], [1, null]);
  await s.pass(LIST_KEPT_MS - 1); assert.equal(s.asked, 1);
  s.answer = listOf(paper(1, GARDEN));
  await s.pass(1); assert.deepEqual([s.asked, s.names.get(GARDEN).title], [2, 'Garden plan']);
  s.t += LIST_KEPT_MS; s.answer = refused(500); s.names.watch(GARDEN); await settle();
  assert.deepEqual([s.asked, s.names.get(GARDEN).title], [3, 'Garden plan']);
});

test('a name gone from the page asks for nothing more', async () => {
  const s = rig(new Error('offline'));
  const [a, b] = [s.names.watch(GARDEN), s.names.watch(GARDEN)];
  await settle(); a(); b();
  for (let i = 0; i < 3; i++) await s.pass(LIST_KEPT_MS);
  assert.equal(s.asked, 1);
  const s2 = rig(); s2.names.watch(GARDEN)(); await settle();
  assert.equal(s2.asked, 0, 'gone before the draw was over');
});

test('a device that is no longer paired keeps nothing of the list, and an answer on its way is dropped', async () => {
  const s = rig();
  s.names.watch(GARDEN); await settle();
  s.names.clear();
  assert.deepEqual([s.names.get(GARDEN), s.told], [null, 2]);
  let go; s.gate = new Promise(ok => { go = ok; });
  s.names.watch(SHED); await settle();
  s.names.clear(); go(); await settle();
  assert.equal(s.names.get(GARDEN), null);
  assert.match(code('useChat.js'), /const unpaired = useCallback\(\(\) => \{[\s\S]{0,700}paperNames\.clear\(\);/);
});

// ---- on the page ----

test('on the page: what is asked for is an id from the list; no path goes anywhere, and nothing sets HTML', () => {
  const [chip, sheet, glue] = ['PaperName.jsx', 'PaperSheet.jsx', 'paperNames.js'].map(code);
  for (const s of [chip, sheet, glue]) assert.ok(!/innerHTML|<img|<iframe|href=|fetch\(|localStorage|sessionStorage|window\.open|location/.test(s));
  assert.ok(sheet.includes('usePaper(view.id)') && !/path/.test(sheet));
  // The name as the text has it is shown in the sheet where it is another than the file's own, and goes nowhere else.
  assert.ok(sheet.includes('written={open.written === view.name ? null : open.written} flat />') && sheet.match(/written/g).length === 3 && sheet.match(/view\.name/g).length === 1);
  assert.equal(chip.match(/openPaper\(view, path, e\.currentTarget\)/g).length, 2);
  assert.ok(code('Papers.jsx').includes('{written !== null && <p className="o-paper-name">Written as {written}</p>}'));
  assert.ok(!/fetch|\/api\//.test(readFileSync(new URL('../src/lib/orbit/paper-names.js', import.meta.url), 'utf8').replace(/^\/\/.*$/gm, '').replace(/^\s*\/\/.*$/gm, '')));
  // The name as it was written is the chip's only text, or all there is.
  assert.ok(chip.includes('if (view === null) return path;'));
  assert.equal(chip.match(/\{path\}/g).length, 1);
  assert.ok(!/\{view\.(title|folder)\}/.test(chip.replaceAll('data-name={view.title} data-lane={view.folder}', '')));
});

test('the sheet is the Files\' own reader: one, in both places, and a file in it is shown as it is', () => {
  const files = code('Papers.jsx');
  assert.equal(files.match(/<PaperText /g).length, 1);
  assert.equal(code('PaperSheet.jsx').match(/<PaperText /g).length, 1);
  assert.ok(!/<Markdown|bodyParts|\.text\b/.test(code('PaperSheet.jsx')));
  assert.ok(!/ names \/>|PaperName/.test(files));
  assert.equal(code('Markdown.jsx').match(/withPapers\(/g).length, 1);
});

test('the sheet: Close above what scrolls, the approval card\'s line below it, no second tap of a double tap, his place kept', () => {
  const s = code('PaperSheet.jsx');
  const at = x => { assert.ok(s.includes(x), x); return s.indexOf(x); };
  assert.ok(at('className="o-papersheet-head"') < at('onClick={shut}>Close</button>') && at('onClick={shut}>Close</button>') < at('className="o-papersheet-text"') && at('className="o-papersheet-text"') < at('<ApprovalLine text={approvals}'));
  assert.ok(s.includes('onClickCapture={early}') && s.includes('if (performance.now() - opened < DOUBLE_MS) { e.preventDefault(); e.stopPropagation(); }'));
  assert.ok(s.includes('const shut = () => { leave(); backToName(open); };'));
  assert.ok(s.includes("if (/^open-/.test(String(e.data?.type))) closePaper();") && s.includes("window.addEventListener('hashchange', closePaper)"));
  assert.ok(src('OrbitApp.jsx').includes('<PaperSheet now={now} approvals={behind.text} onApprovals={toCard} />'));
  const css = src('paper-sheet.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, c] of css.matchAll(/\.(o-[a-z-]+)/g)) assert.ok(/^o-(papersheet|cbtn|run-ok)/.test(c), c);
  assert.match(css, /dialog\.o-papersheet \{[^}]*height: 92dvh;/);
  assert.match(css, /\.o-papersheet-text \{ flex: 1 1 0; min-height: 0; overflow-y: auto;/);
});

test('on an open card the buttons wait a moment when a file\'s title comes in too', () => {
  assert.ok(src('PlainWords.jsx').includes("const named = [useNamesSaid(said), usePapersSaid(files ? said : '')];"));
});

test('after a sheet closes no tap does anything on the page for a moment, and then all is as it was', () => {
  const heard = new Map(), timers = new Map();
  let n = 0;
  const view = {
    addEventListener: (t, fn, how) => { assert.deepEqual(how, { capture: true, passive: false }); heard.set(t, [...(heard.get(t) ?? []), fn]); },
    removeEventListener: (t, fn, how) => { assert.equal(how.capture, true); heard.set(t, heard.get(t).filter(f => f !== fn)); },
    setTimeout: (job, ms) => { timers.set(++n, { job, ms }); return n; }, clearTimeout: id => timers.delete(id)
  };
  const tap = (type, cancelable = true, more = {}) => { const e = { type, button: 0, pointerType: 'touch', ...more, stopped: 0, kept: 0, cancelable, stopPropagation: () => { e.stopped += 1; }, preventDefault: () => { e.kept += 1; } }; for (const fn of heard.get(type) ?? []) fn(e); return [e.stopped, e.kept]; };
  const TAPS = ['pointerdown', 'mousedown', 'touchend', 'click'];
  holdTaps(view);
  assert.deepEqual([...timers.values()].map(t => t.ms), [AFTER_CLOSE_MS]); assert.equal(AFTER_CLOSE_MS, 600);
  for (const t of TAPS) assert.deepEqual(tap(t), [1, 1], t);
  assert.deepEqual(tap('touchend', false), [1, 0], 'the end of a scroll');
  for (const t of ['wheel', 'touchmove', 'keydown', 'scroll']) assert.deepEqual(tap(t), [0, 0], t);
  // A second sheet closed meanwhile: held from then, once.
  holdTaps(view); assert.equal(timers.size, 1); assert.deepEqual(tap('click'), [1, 1]);
  [...timers.values()][0].job();
  for (const t of TAPS) assert.deepEqual(tap(t), [0, 0], t);
  assert.equal(timers.size, 0);
  // A press that begins in that moment and lifts after it counts no more than one that lifts in it: once.
  const over = () => [...timers.values()][0].job();
  for (const lifts of ['click', 'touchend']) {
    holdTaps(view); tap('pointerdown'); over();
    assert.deepEqual([tap('keyup'), tap('wheel'), tap(lifts)], [[0, 0], [0, 0], [1, 1]], lifts);
    assert.deepEqual(tap('click'), [0, 0], 'the next one is his');
  }
  // It waits for nothing once another press or a key begins, or the press became a scroll.
  for (const next of ['pointerdown', 'keydown', 'pointercancel']) {
    holdTaps(view); tap('pointerdown'); over();
    assert.deepEqual([tap(next), tap('touchend'), tap('click')], [[0, 0], [0, 0], [0, 0]], next);
  }
  // One that was over by then, or was a scroll, leaves nothing to wait for.
  for (const end of ['click', 'touchend', 'pointercancel']) {
    holdTaps(view); tap('pointerdown'); tap(end); over();
    assert.deepEqual(tap('click'), [0, 0], end);
  }
  // Another moment that starts while a finger is down knows of it: a late row in the settings starts one.
  holdTaps(view); tap('pointerdown'); holdTaps(view); over();
  assert.deepEqual([tap('click'), tap('click')], [[1, 1], [0, 0]]);
  holdTaps(view); tap('pointerdown'); over(); holdTaps(view); over();
  assert.deepEqual([tap('click'), tap('click')], [[1, 1], [0, 0]], 'after the first moment was over, too');
  holdTaps(view); tap('pointerdown'); tap('click'); holdTaps(view); over();
  assert.deepEqual(tap('click'), [0, 0], 'one that was over is not carried on');
  // A mouse: a press that ends off its button, and a right click, have no click. The next one, which may come with no press before it (VoiceOver), is his.
  const mouse = { pointerType: 'mouse' }, soon = () => { for (const [id, t] of [...timers]) if (t.ms === 0) { timers.delete(id); t.job(); } };
  holdTaps(view); tap('pointerdown', true, mouse); tap('pointerup', true, mouse); soon(); over();
  assert.deepEqual(tap('click'), [0, 0], 'lifted in that moment');
  holdTaps(view); tap('pointerdown', true, mouse); over(); tap('pointerup', true, mouse); soon();
  assert.deepEqual(tap('click'), [0, 0], 'lifted after it');
  holdTaps(view); tap('pointerdown', true, mouse); over(); tap('pointerup', true, mouse);
  assert.deepEqual(tap('click'), [1, 1], 'but its own click, which comes with the lift, does nothing'); soon();
  holdTaps(view); tap('pointerdown', true, { ...mouse, button: 2 }); over();
  assert.deepEqual(tap('click'), [0, 0], 'a right click');
  // A finger's lift comes before its touchend: it ends nothing by itself.
  holdTaps(view); tap('pointerdown'); over(); tap('pointerup'); soon();
  assert.deepEqual(tap('touchend'), [1, 1]);
  holdTaps(view); over();
  assert.deepEqual(tap('click'), [0, 0], 'nor is one that ended after its moment');
  assert.equal([...heard.values()].flat().length, 0, 'nothing is left listening');
  assert.equal(timers.size, 0);
  // Every way out of either sheet that is a tap of his in it.
  assert.ok(code('PaperSheet.jsx').includes('const leave = () => { holdTaps(); dialog.current?.close(); closePaper(); };') && code('PaperSheet.jsx').includes('const shut = () => { leave(); backToName(open); };'));
  assert.ok(code('IdName.jsx').includes('const shut = () => { holdTaps(); dialog.current?.close(); closeName(); };'));
});
