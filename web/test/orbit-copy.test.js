// Copy and Paste the result on the lead's code blocks (src/lib/orbit/copy.js; CodeBlock.jsx and
// the composer in Chat.jsx; board 5f602302). Every command, name and result is invented, and no
// clipboard is touched: each test brings its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMarkdown } from '../src/lib/orbit/markdown.js';
import { MAX_TEXT } from '../src/lib/orbit/chat.js';
import { cleanReply, replyView } from '../src/lib/orbit/reply.js';
import { codeView, dropLastBreaks, handPaste, hyphenRuns, pasteInto, readClip, takeOut, takesCopy, writeClip, EMPTY, HIDDEN_WHY, PART_WHY, REFUSED, SAME, TWICE } from '../src/lib/orbit/copy.js';

const chr = (...cs) => String.fromCodePoint(...cs);
const T = chr(9);
// The code blocks of a message, wherever they stand.
const blocks = (nodes) => nodes.flatMap(b => (b.type === 'code' ? [b] : b.items ? b.items.flatMap(blocks) : []));
const codes = md => blocks(parseMarkdown(md).children);
const view = (md, opts) => codeView(codes(md)[0], opts);
const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');

test('the buttons are on the lead\'s own stored chat messages, and on nothing else', () => {
  const m = { from: 'jarvis', kind: 'chat', seq: 4, meta: null };
  assert.equal(takesCopy(m), true);
  assert.equal(takesCopy({ ...m, meta: { other: 1 } }), true);
  for (const [why, not] of Object.entries({
    'his own words': { from: 'jeff' }, 'a system line': { from: 'system' }, 'an event': { kind: 'event' }, 'a permission': { kind: 'permission' }, 'a notice': { kind: 'notice' },
    'not stored': { seq: null }, 'a routine': { meta: { routine: 'brief' } }, 'a routine of a kind the page does not know': { meta: { routine: 'weather' } }
  })) assert.equal(takesCopy({ ...m, ...not }), false, why);
  assert.equal(takesCopy(null), false);
});

test('what is copied is what was sent: quotes, spaces, tabs and line breaks', () => {
  const command = `garden --note "it's  two   spaces" 'and $HOME' \\\n${T}--path=~/a\\ b \`date\` | cat <<-'END'\n${T}${T}tabs ${T} stay\n    four\nEND`;
  for (const md of [`Run this:\n\n\`\`\`sh\n${command}\n\`\`\`\nThen tell me.`, `~~~\n${command}\n~~~`]) {
    const v = view(md);
    assert.equal(v.text, command);
    assert.equal(v.lines.join('\n'), command, 'and what is drawn is that');
    assert.equal(v.can, true);
  }
  // In a list, the item's own indent goes and the rest stays, tabs too.
  assert.equal(view(`1. First:\n   \`\`\`\n   garden up\n   ${T}--deep\n     two in\n   \`\`\``).text, `garden up\n${T}--deep\n  two in`);
  assert.equal(view(`1. First:\n   \`\`\`\n   garden up\n\n   ${T}--deep\n   end\n   \`\`\``).text, `garden up\n\n${T}--deep\nend`, 'past an empty line too');
  assert.equal(view(`- First:\n${T}\`\`\`\n${T}garden up\n${T}\`\`\``).text, 'garden up');
  assert.equal(codes('```\na --one\n```\nand\n```\nb --two\n```').map(b => codeView(b).text).join('|'), 'a --one|b --two');
});

test('no line break at the end, which would run it as it is pasted', () => {
  assert.equal(view('```\ngarden up\n\n\n```').text, 'garden up');
  assert.equal(view(`\`\`\`\ngarden up\n  \n${T}\n\`\`\``).text, 'garden up');
  assert.equal(dropLastBreaks('a  \n'), 'a  ', 'spaces after the last word are his');
  assert.equal(dropLastBreaks('\n\na\nb'), '\n\na\nb');
  assert.equal(dropLastBreaks('\n \n'), '');
  const slow = `${' \n'.repeat(200000)}x`;
  const t = performance.now();
  assert.equal(dropLastBreaks(slow), slow);
  assert.equal(dropLastBreaks('\n '.repeat(200000)), '');
  assert.ok(performance.now() - t < 2000);
});

test('a line never breaks inside or right after its hyphens, and its pieces are the line', () => {
  const stays = l => hyphenRuns(l).filter(p => p.stay).map(p => p.text);
  assert.deepEqual(stays('garden -v --log a-b -- x -'), ['-v', '--l', '-b', '--', '-']);
  assert.ok(hyphenRuns('-'.repeat(200)).every(p => p.text.length <= 3), 'a rule of hyphens can still wrap');
  for (const l of ['garden -v --log a-b -- x -', '', '-', `--------${T}--x  y`, 'plain']) assert.equal(hyphenRuns(l).map(p => p.text).join(''), l);
});

test('a block of several lines says so before it is pasted, and in the button\'s name', () => {
  const one = view('```\ngarden up\n```');
  assert.equal(one.hint, null);
  assert.equal(one.name, 'garden up');
  const three = view('```\n\ngarden up\ngarden plant --row 2\n```');
  assert.match(three.hint, /^3 lines\. Pasted into a terminal, each may run on its own\.$/);
  assert.equal(three.name, 'garden up, 3 lines');
  const long = view(`\`\`\`\n${'garden '.repeat(20)}\n\`\`\``).name;
  assert.equal(long, `${'garden '.repeat(20).slice(0, 60)}…`);
  const nothing = view('```\n\n  \n```');
  assert.deepEqual([nothing.can, nothing.why, nothing.hint], [false, null, null], 'an empty block has no button and no words');
});

test('no button on a block with a character that can\'t be seen, and it is marked', () => {
  for (const c of [0x202e, 0x2066, 0x200b, 0x00ad, 0xfe0f, 0x2028, 0x0085, 0x1b, 0xe0041, 0x00a0, 0x3000, 0x2800, 0xe000]) {
    const mark = `⟦U+${c.toString(16).toUpperCase().padStart(4, '0')}⟧`;
    const v = view(`\`\`\`\ngarden${chr(c)} up\nmore\n\`\`\``);
    assert.equal(v.can, false, mark);
    assert.equal(v.why, HIDDEN_WHY, mark);
    assert.equal(v.hint, null, mark);
    assert.equal(v.pieces.map(p => p.text).join(''), `garden${mark} up\nmore`);
    assert.deepEqual(v.pieces.filter(p => p.hidden).map(p => p.text), [mark]);
  }
  // Seen as they are: accents, other scripts, an emoji with its joiner.
  const fine = `garden --say "caf${chr(0xe9)} ${chr(0x65e5)} ${chr(0x1f469, 0x200d, 0x1f33e)}"`;
  const v = view(`\`\`\`\n${fine}\n\`\`\``);
  assert.deepEqual([v.can, v.pieces, v.text], [true, null, fine]);
});

test('half a command, at the end of a reply cut short on a card, has no button', () => {
  const md = 'First:\n```\ngarden up\n```\nthen\n```\nrm -r ./old-shed/onl';
  const cut = codes(md).map(b => codeView(b, { cut: true }));
  assert.deepEqual(cut.map(v => [v.can, v.why]), [[true, null], [false, PART_WHY]]);
  assert.equal(codeView(codes('- a\n  ```\n  garden u')[0], { cut: true }).why, PART_WHY, 'in a list too');
  assert.equal(codeView(codes(md)[1]).can, true, 'whole in the Chat tab, where its fence was only left out');
});

test('the clipboard: written and read as given, and a refusal is an answer', async () => {
  const kept = [];
  assert.equal(await writeClip({ clipboard: { writeText: async t => { kept.push(t); } } }, 'garden up'), true);
  assert.deepEqual(kept, ['garden up']);
  assert.equal(await readClip({ clipboard: { readText: async () => ' up\n' } }), ' up\n');
  const no = async () => { throw new Error('NotAllowedError'); };
  for (const nav of [undefined, {}, { clipboard: {} }, { clipboard: { writeText: no, readText: no } }]) {
    assert.equal(await writeClip(nav, 'x'), false);
    assert.equal(await readClip(nav), null);
  }
  assert.equal(await readClip({ clipboard: { readText: async () => undefined } }), null);
  // Called in the tap itself: a browser gives the clipboard to nothing later.
  const order = [];
  readClip({ clipboard: { readText: () => { order.push('read'); return Promise.resolve(''); } } });
  writeClip({ clipboard: { writeText: () => { order.push('write'); return Promise.resolve(); } } }, '');
  assert.deepEqual(order, ['read', 'write']);
});

test('the result goes under the draft in a code block, as it is', () => {
  const put = (draft, clip, command = 'garden up') => pasteInto({ draft, clip, command });
  const result = `row 1:  ok\n${T}**not bold** # not a heading\n- 3 left`;
  assert.equal(put('', `${result}\n\n`).text, `\`\`\`\n${result}\n\`\`\`\n`);
  assert.equal(put(' \n', result).text, `\`\`\`\n${result}\n\`\`\`\n`, 'a box of spaces is empty');
  for (const [draft, gap] of [['It failed', '\n\n'], ['It failed\n', '\n'], ['It failed\n\n', ''], ['  It failed  ', '\n\n']]) {
    const r = put(draft, result);
    assert.equal(r.text, `${draft}${gap}\`\`\`\n${result}\n\`\`\`\n`);
    assert.equal(codes(r.text)[0].text, result, 'and it is drawn as it was');
    assert.equal(takeOut(r.text, r.added), draft, 'Take it out leaves the draft');
    assert.equal(takeOut(`${r.text}more`, r.added), `${draft}more`);
    assert.equal(takeOut(r.text.replace('ok', 'no'), r.added), null, 'never what he changed since');
    // What he types next is outside the block.
    assert.deepEqual(parseMarkdown(`${r.text}and then`).children.at(-1), { type: 'p', children: [{ type: 'text', text: 'and then' }] });
  }
  assert.equal(put('', 'a\r\nb\rc').text, '```\na\nb\nc\n```\n');
  // No line of a result can end the block.
  const ticks = 'see:\n```\ninner\n```\n`````\nend';
  const r = put('', ticks);
  assert.equal(codes(r.text).length, 1);
  assert.equal(codes(r.text)[0].text, ticks);
  assert.match(put('', 'one').note, /^Pasted one line\. Read it before you send it/);
  assert.match(put('', result).note, /^Pasted 3 lines\./);
});

test('nothing goes in, and the words say why', () => {
  const put = (clip, over = {}) => pasteInto({ draft: 'It failed', clip, command: 'garden up', ...over });
  assert.deepEqual(put(null), { text: null, added: null, note: REFUSED });
  assert.deepEqual(put(''), { text: null, added: null, note: EMPTY });
  assert.deepEqual(put(' \n\t\n'), { text: null, added: null, note: EMPTY });
  assert.deepEqual(put(' garden up\n'), { text: null, added: null, note: SAME });
  // A second tap adds nothing, and what is there can still be taken out.
  const once = put('row 1: ok');
  const twice = put('row 1: ok', { draft: once.text });
  assert.deepEqual([twice.text, twice.note, takeOut(once.text, twice.added)], [null, TWICE, 'It failed\n\n']);
});

test('a result that does not fit is never cut: all of it, or none and words', () => {
  const room = MAX_TEXT - 'It failed\n\n```\n\n```\n'.length;
  const put = size => pasteInto({ draft: 'It failed', clip: 'x'.repeat(size), command: 'garden up' });
  assert.equal(put(room).text.length, MAX_TEXT);
  const over = put(room + 1);
  assert.equal(over.text, null);
  assert.equal(over.note, `The clipboard holds ${(room + 1).toLocaleString('en-US')} characters, and only ${room.toLocaleString('en-US')} fit in this message. Nothing was put in the box. Copy less of it: its last lines, for example.`);
  assert.match(pasteInto({ draft: 'x'.repeat(MAX_TEXT), clip: 'y', command: 'c' }).note, /nothing more fits in this message/);
  // By hand: the browser would cut it to the box and say nothing.
  assert.equal(handPaste({ text: 'abc', start: 1, end: 2, clip: 'x'.repeat(8), max: 10 }), null, 'what is selected makes room');
  assert.match(handPaste({ text: 'abc', start: 1, end: 1, clip: 'x'.repeat(8), max: 10 }), /holds 8 characters, and only 7 fit/);
  assert.equal(handPaste({ text: '', start: 0, end: 0, clip: 'a\r\n'.repeat(5), max: 10 }), null, 'a line break counts once');
});

// ---- where it is wired: the components have no tests of their own ----

test('only the lead\'s messages in Chat and his reply on a card are given the buttons', () => {
  const md = src('Markdown.jsx');
  assert.match(md, /case 'code': return tools \? <CodeBlock key=\{i\} block=\{b\} tools=\{tools\} \/> : <pre key=\{i\} className="o-md-pre">/);
  assert.match(md, /function Drawn\(\{ text, className, tools = null, names = false, all: given = null, flat = false \}\)/);
  for (const f of ['Feed.jsx', 'Papers.jsx', 'Finding.jsx', 'Morning.jsx', 'ChatSearch.jsx', 'Find.jsx']) assert.ok(!/\btools=|CodeBlock/.test(src(f)), f);
  const chat = src('Chat.jsx');
  assert.equal(chat.split('<Markdown').length, 2, 'one place in Chat draws a message');
  assert.match(chat, /<Markdown text=\{m\.text\} className="o-chat-text o-md" tools=\{tools\} names=\{[^\n{}]*\} \/>/);
  assert.match(chat, /const copies = takesCopy\(m\);\s+const goes = placesStand\(m\);\s+const tools = useMemo\(\(\) => \(copies \? \{ onResult: command => onResult\(m\.id, command\), onGo: goes \? onGo : null \} : null\)/);
  const reply = src('Outcomes.jsx');
  assert.match(reply, /tools=\{reply\.cut \? CUT : WHOLE\}/);
  const shown = cut => replyView(cleanReply({ id: 'm_abc123', seq: 3, at: 1, text: 'x', cut }), 2).cut;
  assert.deepEqual([shown(true), shown(false)], [true, false], 'the card knows a reply that is only its start');
  assert.match(reply, /const WHOLE = \{ cut: false \}, CUT = \{ cut: true \};/);
  assert.ok(!/onResult/.test(reply), 'Paste the result is in Chat only');
});

test('the text drawn is the text sent: the line marks are the stylesheet\'s, in sending order', () => {
  const css = src('code-block.css').replace(/\/\*[\s\S]*?\*\//g, '');
  // Two classes: orbit.css comes after it, and its .o-md-pre does not wrap.
  assert.match(css, /\.o-code \.o-code-pre \{[^}]*white-space: pre-wrap; overflow-wrap: anywhere;/);
  assert.match(css, /\.o-code-pre code \{ direction: ltr; unicode-bidi: bidi-override; \}/);
  assert.match(css, /\.o-code-line::after \{ content:/);
  assert.match(css, /\.o-code-btn \{[^}]*min-height: 44px;/);
  assert.match(css, /\.o-code-copy \{ min-width: 7\.2em; \}/);
  const jsx = src('CodeBlock.jsx');
  assert.ok(!/↵/.test(jsx));
  assert.match(jsx, /writeClip\(window\.navigator, text\)/);
});

test('Paste the result sends nothing, and moves nothing a request waits on', () => {
  const chat = src('Chat.jsx');
  const paste = chat.slice(chat.indexOf('const pasteResult = async'), chat.indexOf('const noteSend ='));
  assert.ok(paste.length > 200 && !/\bsend\(|chat\./.test(paste));
  assert.match(paste, /if \(reads\.current !== mine \|\| !areaRef\.current\) return;/);
  assert.match(chat, /if \(!e\.repeat && performance\.now\(\) - movedAt\.current > 1000\) send\(\);/);
  // Over the cards, and nothing under the row with Send.
  assert.match(chat, /\{cardsUp && <div ref=\{setSlot\} className="o-chat-above" \/>\}\s+\{cardsUp && \(\s+<div className="o-chat-cards"/);
  assert.match(chat, /\{above \? createPortal\(head, above\) : head\}/);
  assert.match(chat, /<span>Send<\/span>\s+<\/button>\s+<\/div>\s+<\/div>\s+\);/);
  assert.match(chat, /if \(!el \|\| still\.current\) return;/);
});
