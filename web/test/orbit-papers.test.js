// The Feed tab's Files (src/lib/orbit/papers.js, Papers.jsx; board 7584596d). Every file, name
// and word is invented. The screens themselves are checked in a headless browser (NEXT §143).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NO_PAPERS, applyPapers, applyPapersFailure, papersView, cleanOpened, paperProblem, closedWords, hiddenWords, cellsOf, paperParts, bodyParts, TABLE_COLS, TABLE_CELLS, PAPER_CELLS, PAPER_NAME_CHARS } from '../src/lib/orbit/papers.js';
import { parseMarkdown, MD_MAX_INPUT } from '../src/lib/orbit/markdown.js';
import { parseRoute, routeHash } from '../src/lib/orbit/page.js';

const NOW = Date.parse('2026-05-04T12:00:00Z');
const id = n => n.toString(16).padStart(16, '0');
const paper = (n, extra = {}) => ({ id: id(n), folder: 'Plans', name: `f${n}.md`, title: `Paper ${n}`, state: 'ok', at: NOW - n * 60e3, size: 10, ...extra });
const folder = (name, extra = {}) => ({ name, status: 'ok', unreadable: 0, more: 0, ...extra });
const body = (papers, folders = [folder('Plans'), folder('Reports')]) => ({ status: 'ok', folders, papers });
const types = text => paperParts(text).map(p => p.type);

test('the address: the list, one paper by its id, and nothing else hangs off the Feed', () => {
  assert.deepEqual(parseRoute('#feed/files'), { tab: 'feed', item: null, files: true });
  assert.deepEqual(parseRoute(`#feed/files/${id(7)}`), { tab: 'feed', item: id(7), files: true });
  for (const bad of ['', 'x', '../secret', '%2e%2e', `${id(7)}0`, id(10).toUpperCase(), `${id(7)}/x`]) assert.deepEqual(parseRoute(`#feed/files/${bad}`), { tab: 'feed', item: null, files: true }, bad);
  assert.deepEqual(parseRoute('#feed'), { tab: 'feed', item: null });
  assert.equal(parseRoute('#feed/filesx').tab, 'overview');
  assert.equal(routeHash({ tab: 'feed' }), '#feed', 'a swipe to the tab lands on the posts');
});

test('newest first, a plain title and an age; a shut file says why; a bad entry is left out', () => {
  const s = applyPapers(NO_PAPERS, body([paper(90, { title: 'The `north` **beds**, [mapped](https://example.com/)' }), paper(5, { folder: 'Reports', state: 'withheld' }), paper(20, { state: 'long' }), { ...paper(1), id: '../x' }, { ...paper(2), state: 'open' }, { ...paper(3), title: 7 }, null]));
  const v = papersView(s, { now: NOW });
  assert.deepEqual(v.rows.map(r => [r.title, r.folder, r.age]), [['Paper 5', 'Reports', '5 min ago'], ['Paper 20', 'Plans', '20 min ago'], ['The north beds, mapped', 'Plans', '1 h ago']]);
  assert.match(v.rows[0].note, /shaped like a key/);
  assert.match(v.rows[1].note, /Too long/);
  assert.equal(v.rows[2].note, null);
  assert.deepEqual(v.filters, [{ key: null, name: 'All', count: 3 }, { key: 'Plans', name: 'Plans', count: 2 }, { key: 'Reports', name: 'Reports', count: 1 }]);
  assert.deepEqual(papersView(s, { folder: 'Reports', now: NOW }).rows.map(r => r.title), ['Paper 5']);
  assert.equal(papersView(s, { folder: 'Gone', now: NOW }).rows.length, 3, 'a folder no longer in config shows all');
});

test('what is not listed is said, for the folder in view', () => {
  const s = applyPapers(NO_PAPERS, body([], [folder('Plans', { status: 'missing' }), folder('Reports', { status: 'refused' }), folder('Notes', { unreadable: 1, more: 12 })]));
  assert.deepEqual(papersView(s, { now: NOW }).notes, ['The Plans folder is not there.', 'The Reports folder failed its safety check, so it is not shown. The service log says why.', "1 file in Notes couldn't be read here.", '12 older files in Notes are not listed.']);
  assert.equal(papersView(s, { folder: 'Notes', now: NOW }).notes.length, 2);
});

test('refusals empty the list; any other failure keeps it and says so', () => {
  const s = applyPapers(NO_PAPERS, body([paper(1)]));
  for (const [status, phase] of [[401, 'unpaired'], [403, 'forbidden'], [404, 'off']]) assert.deepEqual([applyPapersFailure(s, { status }).phase, applyPapersFailure(s, { status }).papers.length], [phase, 0]);
  assert.deepEqual([applyPapersFailure(s, { status: 502 }).phase, applyPapersFailure(s, { status: 502 }).papers.length], ['error', 1]);
  assert.equal(applyPapersFailure(s, new Error('/private words')).problem, 'the server could not be reached');
  assert.equal(applyPapers(s, { status: 'off' }).phase, 'off');
  for (const odd of [null, {}, { status: 'ok' }, { status: 'ok', papers: [] }]) assert.equal(applyPapers(s, odd).phase, 'error');
});

test('an opened paper is checked again; one not opened has no text, whatever came', () => {
  assert.equal(cleanOpened({ ...paper(1), text: 'Words.' }).text, 'Words.');
  for (const state of ['withheld', 'long']) { assert.equal(cleanOpened({ ...paper(1), state, text: 'MARKER' }).text, null); assert.match(closedWords(state), /Read it on the Mac/); }
  for (const odd of [null, 'x', {}, { ...paper(1), id: 'x' }]) assert.equal(cleanOpened(odd), null);
  assert.match(paperProblem({ status: 404 }), /gone/);
  assert.match(paperProblem({}), /could not be reached/);
});

test('hidden characters are said under an opened file\'s title, only when there are any', () => {
  const words = hidden => hiddenWords(cleanOpened({ ...paper(1), text: 'Words.', hidden }));
  assert.deepEqual([words(1), words(12)], ['has 1 hidden character', 'has 12 hidden characters']);
  for (const none of [0, undefined, null, -1, 1.5, '3', NaN]) assert.equal(words(none), null);
  assert.equal(hiddenWords(null), null);
});

test('tables: GitHub\'s shapes, escaped pipes, short and long rows, and nothing dropped', () => {
  assert.deepEqual(cellsOf('| a | b |'), ['a', 'b']);
  assert.deepEqual(cellsOf('a | b'), ['a', 'b']);
  assert.deepEqual(cellsOf('| a \\| b | |'), ['a | b', '']);
  assert.deepEqual(cellsOf('|a||b|'), ['a', '', 'b']);
  const [t, after] = paperParts('| Bed | Rows | Note |\n|:--|--:|:-:|\n| North | 12 | x |\n| South |\n| East | 1 | a | b |\nWords after.');
  assert.deepEqual([t.type, t.head, t.sides, t.wide], ['table', ['Bed', 'Rows', 'Note'], ['left', 'right', 'center'], false]);
  assert.deepEqual(t.rows, [['North', '12', 'x'], ['South', '', ''], ['East', '1', 'a | b']]);
  assert.deepEqual(after, { type: 'md', text: 'Words after.' });
  assert.deepEqual(types('Words before\na | b\n--|--\n1 | 2\n\nafter'), ['md', 'table', 'md']);
  assert.deepEqual(types('- item\n\n  | a | b |\n  |---|---|\n  | 1 | 2 |'), ['md', 'table'], 'one under a list item too');
});

test('a table past its limits is its own text, counted after padding, with nothing dropped or drawn twice', () => {
  const table = (cols, rows, row = '|') => `${'|a'.repeat(cols)}|\n${'|-'.repeat(cols)}|\n${Array(rows).fill(row).join('\n')}`;
  const big = table(1000, 1000);
  assert.ok(big.length < 7000);
  const t = performance.now();
  assert.deepEqual(paperParts(`Before.\n\n${big}\n\n## After\nWords.`), [{ type: 'md', text: 'Before.' }, { type: 'code', text: big }, { type: 'h', level: 2, text: 'After' }, { type: 'md', text: 'Words.' }]);
  assert.ok(performance.now() - t < 200);
  assert.deepEqual(types(table(TABLE_COLS, 3)), ['table']);
  assert.deepEqual(types(table(TABLE_COLS + 1, 3)), ['code'], 'one column too many');
  const most = TABLE_CELLS / 40 - 1; // the header is a row too
  assert.deepEqual(types(table(40, most)), ['table']);
  assert.deepEqual(types(table(40, most + 1)), ['code'], 'one row too many, though the text holds few cells');
  assert.deepEqual(types(table(2, 2600, '| x | y |')), ['code'], 'full rows count the same');
  assert.deepEqual(paperParts(`> ${big.replaceAll('\n', '\n> ')}`), [{ type: 'quote', parts: [{ type: 'code', text: big }] }], 'in a quote too');
});

test('a paper of many small tables, or a long header over many rows, cannot do what one big table can\'t', () => {
  const one = `${'|a'.repeat(40)}|\n${'|-'.repeat(40)}|\n${Array(120).fill('|').join('\n')}`;
  const text = Array(400).fill(one).join('\n\n');
  const count = parts => parts.reduce((n, p) => n + (p.type === 'table' ? p.head.length * (p.rows.length + 1) : p.type === 'quote' ? count(p.parts) : 0), 0);
  assert.ok(text.length < 256 * 1024 && count(paperParts(text)) <= PAPER_CELLS);
  assert.ok(count(paperParts(text)) > PAPER_CELLS / 2);
  const quoted = Array(100).fill(`> ${one.replaceAll('\n', '\n> ')}`).join('\n\n');
  assert.ok(count(paperParts(quoted)) <= PAPER_CELLS, 'quotes share the one count');
  assert.deepEqual(types(`| ${'long '.repeat(20_000)} | b |\n|---|---|\n${Array(2000).fill('|').join('\n')}`), ['code'], 'a phone says the header again in every row');
  assert.deepEqual(types(`| ${'long '.repeat(20)} | b |\n|---|---|\n${Array(1000).fill('| 1 | 2 |').join('\n')}`), ['table'], 'a real long table is still one');
  // The headers' characters count over the whole paper, quotes included (Ultron's 12-21 M).
  const table = `| ${'long '.repeat(400)}| b |\n|---|---|\n${Array(30).fill('| 1 | 2 |').join('\n')}`;
  const names = parts => parts.reduce((n, p) => n + (p.type === 'table' ? p.rows.length * p.head.join('').length : p.type === 'quote' ? names(p.parts) : 0), 0);
  for (const many of [Array(80).fill(table).join('\n\n'), Array(80).fill(`> ${table.replaceAll('\n', '\n> ')}`).join('\n\n')]) {
    assert.ok(many.length < 256 * 1024);
    const drawn = names(paperParts(many));
    assert.ok(drawn <= PAPER_NAME_CHARS && drawn > PAPER_NAME_CHARS / 2, String(drawn));
  }
  assert.deepEqual(new Set(types(Array(80).fill(table).join('\n\n'))), new Set(['table', 'code']), 'the ones past it are their own text');
});

test('what only looks like a table stays words', () => {
  for (const text of ['| a | b |', '| a | b |\n| c | d |', '| a | b |\n|---|', '| a |\n|---|---|', 'a\n---|---', '| a | b |\n|---|-x-|', '```\n| a | b |\n|---|---|\n| 1 | 2 |\n```', '~~~\n| a |\n|---|\n~~~', '- step\n  ```sh\n  | a |\n  |---|\n  ```', '```\n~~~\n| a |\n|---|\n```', '```\n```sh\n| a |\n|---|\n```']) {
    assert.ok(!types(text).includes('table'), text);
    assert.equal(paperParts(text).map(p => p.text).join('\n'), text);
  }
  assert.deepEqual(types('```\n| a |\n```\n| a |\n|---|\n| 1 |'), ['md', 'table'], 'the code block closed');
  assert.ok(!types('````\n```\n| a |\n|---|\n````').includes('table'), 'a shorter fence does not close it');
});

test('a table is wide by its words, not its markers', () => {
  const wide = text => paperParts(text)[0].wide;
  assert.equal(wide('| Bed | Rows |\n|---|---|\n| [North](https://example.com/a/very/long/address/that/is/not/shown) | 12 |'), false);
  assert.equal(wide('| Bed | Rows |\n|---|---|\n| [North](https://a-rather-long-name.of-a-host.example.com/) | 12 |'), true, 'a link shows its host');
  assert.equal(wide('| Bed | Rows |\n|---|---|\n| North | A sentence that would not fit beside it. |'), true);
  assert.equal(wide('| A | B | C | D | E | F | G |\n|-|-|-|-|-|-|-|\n| 1 | 2 | 3 | 4 | 5 | 6 | 7 |'), true, 'many columns');
});

test('headings, rules, quotes and front matter; the title is not said twice', () => {
  const text = '---\ntitle: x\ntags: [a]\n---\n\n# The `plan` ##\n\n## Part one\nWords.\n\n***\n> Quoted\n> ## Inside\n\nEnd';
  assert.deepEqual(paperParts(text), [
    { type: 'code', text: 'title: x\ntags: [a]' }, { type: 'h', level: 1, text: 'The `plan`' }, { type: 'h', level: 2, text: 'Part one' }, { type: 'md', text: 'Words.' },
    { type: 'rule' }, { type: 'quote', parts: [{ type: 'md', text: 'Quoted' }, { type: 'h', level: 2, text: 'Inside' }] }, { type: 'md', text: 'End' }
  ]);
  assert.deepEqual(bodyParts({ text, title: 'The plan' }).map(p => p.type), ['code', 'h', 'md', 'rule', 'quote', 'md']);
  assert.equal(bodyParts({ text, title: 'Another' }).length, 7);
  assert.deepEqual(types('---\n\nWords and\n\n---'), ['rule', 'md', 'rule'], 'two rules are not front matter');
  assert.deepEqual(paperParts('#hash and # not'), [{ type: 'md', text: '#hash and # not' }]);
  assert.deepEqual(paperParts('# C#').map(p => p.text), ['C#']);
  assert.deepEqual([paperParts(''), paperParts(null), paperParts('\n \n')], [[], [], []]);
});

test('lines an editor wrapped flow together; short lines, list items, asked-for breaks and code do not', () => {
  const long = 'This line is long enough that an editor must have wrapped it here';
  const one = text => paperParts(text)[0].text;
  assert.equal(one(`${long}\nand went on.`), `${long} and went on.`);
  assert.equal(one(`- ${long}\n  and went on.\n- Next`), `- ${long} and went on.\n- Next`);
  assert.equal(one(`${long}\n- an item`), `${long}\n- an item`);
  assert.equal(one('Owner: the north garden\nDate: 2026-05-04, a Monday'), 'Owner: the north garden\nDate: 2026-05-04, a Monday');
  assert.equal(one(`${long}  \nafter a break`), `${long}  \nafter a break`);
  assert.equal(one(`\`\`\`\n${long}\nnot joined\n\`\`\``), `\`\`\`\n${long}\nnot joined\n\`\`\``);
});

test('hostile text: no part is anything but words, and no shape of it is slow', () => {
  const flat = nodes => nodes.flatMap(n => [n, ...(n.children ? flat(n.children) : []), ...(n.items ? n.items.flatMap(flat) : [])]);
  const text = '# <img src=x onerror=alert(1)>\n\n<script>x</script>\n\n| [a](javascript:x) | <b>b</b> |\n|---|---|\n| ![p](https://evil.example/p.png) | [go](data:text/html,x) |';
  for (const p of paperParts(text)) {
    for (const s of [p.text, ...(p.head ?? []), ...(p.rows ?? []).flat()].filter(Boolean)) {
      for (const n of flat(parseMarkdown(s).children)) assert.ok(['p', 'text', 'link'].includes(n.type) && (n.type !== 'link' || /^https?:/.test(n.href)), JSON.stringify(n));
    }
  }
  const N = 250_000;
  for (const s of [' '.repeat(N), `# a${' '.repeat(N)}b`, `# ${'#'.repeat(N)}x`, `# ${' #'.repeat(N / 2)}`, '|'.repeat(N), '| a |\n'.repeat(N / 6), `| a |\n|${'-|'.repeat(N / 2)}`, '|-\n'.repeat(N / 3), '>'.repeat(N), '> '.repeat(N / 2), '>\n'.repeat(N / 2), '- '.repeat(N / 2), '* * '.repeat(N / 4) + 'x', '`'.repeat(N), '```\n'.repeat(N / 4), `---\n${'a:\n'.repeat(N / 3)}`, 'a\n\n'.repeat(N / 3), `${'word '.repeat(20)}\n`.repeat(N / 100), `a${' '.repeat(N)}\nb`]) {
    const t = performance.now();
    paperParts(s);
    assert.ok(performance.now() - t < 1500, `${JSON.stringify(s.slice(0, 12))} took ${Math.round(performance.now() - t)} ms`);
  }
});

test('a long paper goes to the chat\'s parser in pieces it takes, with nothing lost', () => {
  const para = `${'Soil and rain. '.repeat(20)}\n\n- a point\n\n- another\n\n`;
  const text = para.repeat(800);
  const parts = paperParts(text);
  assert.ok(text.length > 3 * MD_MAX_INPUT && parts.length > 3);
  assert.ok(parts.every(p => p.text.length <= MD_MAX_INPUT && !p.text.startsWith('- ')), 'never cut inside a list');
  assert.equal(parts.map(p => p.text).join('').replace(/\s/g, ''), text.replace(/\s/g, ''));
});

test('the Files\' styles use the chat\'s light and dark tokens, never a colour of their own', () => {
  const css = readFileSync(new URL('../src/orbit/orbit.css', import.meta.url), 'utf8');
  const from = css.indexOf("/* ---- the Feed tab's Files (Papers.jsx)");
  const part = css.slice(from, css.indexOf('/* Read aloud, search', from));
  assert.ok(from > 0 && part.includes('.o-tbl-name'));
  assert.deepEqual(part.replace(/\/\*[\s\S]*?\*\//g, '').match(/#[0-9a-f]{3,8}\b|rgba?\(|var\(--(?!c-|mono|gutter|o-navbar-h)[a-z-]+\)/gi), null);
});

test('the page draws a paper with its own elements only, and asks for nothing it names', () => {
  const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const jsx = src('Papers.jsx') + src('Markdown.jsx');
  assert.ok(!/innerHTML|<img|<iframe|<script|srcDoc/i.test(jsx));
  const api = src('papersApi.js');
  assert.ok(api.includes("get('/api/papers');") && api.includes('get(`/api/papers/${encodeURIComponent(id)}`);'));
  assert.equal(api.match(/fetch\(/g).length, 1);
});
