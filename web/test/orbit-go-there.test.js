// "Take me there" (lib/orbit/go-there.js, GoThere.jsx, useLandOn.js). Every message is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GO_ON, THROUGH_ON, PLACES, PLACES_MAX, goLabel, placeOf, placesIn, placesStand, rowDomId, withPlaces } from '../src/lib/orbit/go-there.js';
import { START_VIEW, SWITCH_VIEW } from '../src/lib/orbit/switches.js';
import { choicesOf } from '../src/lib/orbit/choice-rule.js';
import { withNumbers } from '../src/lib/orbit/id-names.js';
import { withPapers } from '../src/lib/orbit/paper-names.js';
import { parseMarkdown, MD_MAX_INPUT } from '../src/lib/orbit/markdown.js';
import { growth, GROWTH_MAX } from './growth.js';

const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
const src = f => read(f).replace(/^\s*(?:\/\/|\{\/\*).*$/gm, '');
const readme = readFileSync(new URL('../../docs/readme/take-me-there.md', import.meta.url), 'utf8');
const found = text => placesIn(text).map(x => x.text);
const gos = (n, out = []) => { if (n.type === 'go') out.push(n.text); for (const c of n.children ?? []) gos(c, out); for (const i of n.items ?? []) for (const b of i) gos(b, out); return out; };
const tree = text => withPapers(withNumbers(withPlaces(parseMarkdown(text))));
const inTree = text => gos(tree(text));
const lead = (text, more = {}) => ({ id: 'm_abc123', seq: 4, from: 'jarvis', kind: 'chat', text, ...more });

// The parts of the settings; the other places are runs over his open questions (orbit-go-through.test.js).
const PARTS = PLACES.filter(p => p.run === undefined);

test('the list: every row of Switches, five parts of the settings and four runs, twenty-three words, each with the page\'s own name', () => {
  assert.equal(GO_ON, true);
  assert.equal(THROUGH_ON, true);
  assert.deepEqual(PLACES.map(p => p.word), ['night', 'repush', 'story', 'keep', 'discord', 'coming', 'front', 'release', 'waited', 'builds', 'ready', 'choices', 'day', 'start', 'drill', 'backup', 'count', 'check', 'calendar', 'questions', 'mini', 'web', 'pi'],
    'a new row of Switches has a word by itself: add it here and to the table in docs/readme/take-me-there.md, which the lead writes from');
  for (const r of [...SWITCH_VIEW, START_VIEW]) assert.deepEqual(placeOf(`open:${r.id}`), { word: r.id, name: r.name, part: `o-switch-${r.id}`, near: 'o-switches-title' });
  for (const p of PLACES) {
    assert.match(p.word, /^[a-z]+$/);
    assert.deepEqual(inTree(`It is ready.\n\nopen:${p.word}`), [`open:${p.word}`]);
    if (!PARTS.includes(p)) continue;
    assert.equal(goLabel(p, 'iPhone'), `Open: ${p.word === 'check' ? 'Check this iPhone' : p.name}`);
    // Two parts have another heading on another device, and the button says that one.
    assert.equal(goLabel(p, 'iPad'), `Open: ${{ check: 'Check this iPad', count: 'The iPhone that counts' }[p.word] ?? p.name}`);
    assert.ok(readme.includes(`| \`open:${p.word}\` | ${p.word === 'check' ? 'Check this iPhone' : p.name} |`), `the table in the README has ${p.word}`);
  }
  assert.equal(new Set(PLACES.map(p => p.word)).size, 23);
  assert.equal(readme.match(/^\| `open:/gm).length, 23, 'and no word the page does not know');
  assert.ok(Object.isFrozen(PLACES) && PLACES.every(Object.isFrozen));
});

test('a word that is not on the list stays as it was written, one of a newer list on an older page too', () => {
  for (const s of ['open:later', 'open:', 'open:Drill', 'OPEN:drill', 'open: drill', 'open:drills', 'open:constructor', 'open:toString', 'drill', 'open:o-drill-title']) {
    assert.deepEqual(found(s), [], s);
    assert.deepEqual(tree(`Try ${s} now.`), parseMarkdown(`Try ${s} now.`), s);
  }
});

test('a word stands by itself: at a sentence\'s end or between marks, never in something longer', () => {
  for (const s of ['open:day', 'Tap open:day.', '(open:day)', 'open:day, then', 'Here: open:day', '"open:day"', '\u201copen:day\u201d', 'now\nopen:day\n', 'open:day...', 'open:day: next', 'Ready? open:day', 'then\u2014open:day']) assert.deepEqual(found(s), ['open:day'], s);
  for (const s of ['reopen:day', 'x/open:day', 'open:day/x', 'open:day.md', 'open:day:12', 'open:day-2', 'open:day=on', '--open:day', 'a.open:day', 'open:day_x', 'https://x.example/(open:day)', 'app://open:day', '\u00e9open:day', 'open:day\u00e9', 'open:day@x', '$open:day']) assert.deepEqual(found(s), [], s);
  assert.deepEqual(placesIn('ab open:day, (open:drill).'), [{ at: 3, text: 'open:day' }, { at: 14, text: 'open:drill' }]);
  const g = growth(placesIn, 'open:day,'.repeat(4000), 'open:day,'.repeat(400));
  assert.ok(g.ratio < GROWTH_MAX, JSON.stringify(g));
});

test('Markdown: in words, bold, a list and code that is the word alone; not in a code block, a command or a link, code in a link\'s label included', () => {
  for (const s of ['**open:day**', '*open:day*', '# open:day', '- open:day', '1. a\n\n   open:day', '`open:day`']) assert.deepEqual(inTree(s), ['open:day'], s);
  for (const s of ['```\nopen:day\n```', '`run open:day`', '[open:day](https://x.example/)', '[`open:day`](https://x.example/)', '[**open:day**](https://x.example/)', 'https://x.example/?a=open:day', '<https://x.example/open:day>', 'open:**day**']) assert.deepEqual(inTree(s), [], s);
  // The rest is what it was, a number and a file's name beside it too.
  const join = n => n.text ?? (n.children ?? n.items?.flat() ?? []).map(join).join('');
  const text = '# Head\n\nOne **two open:day** c0ffee01, notes.md.\n\n1. `open:drill`\n2. b';
  assert.equal(tree(text).children.map(join).join('|'), parseMarkdown(text).children.map(join).join('|'));
  for (const type of ['id', 'paper']) assert.equal(JSON.stringify(tree(text)).split(`"type":"${type}"`).length, 2, type);
  assert.deepEqual(inTree(`${'x '.repeat(MD_MAX_INPUT)}open:day`), ['open:day'], 'nor is a long one left out');
});

test('two in a message at the most, in the order they stand; the third is as it was written, code too', () => {
  assert.equal(PLACES_MAX, 2);
  assert.deepEqual(inTree('open:day open:drill open:backup'), ['open:day', 'open:drill']);
  assert.deepEqual(inTree('- open:day\n- **open:drill**\n\nopen:backup'), ['open:day', 'open:drill']);
  // Words in a link or in a longer command take no place of the two.
  assert.deepEqual(inTree('[open:day](https://x.example/) `run open:day` open:later open:drill open:backup'), ['open:drill', 'open:backup']);
  assert.deepEqual(withPlaces(parseMarkdown('`open:day` open:drill `open:backup`')).children[0].children.filter(n => n.text !== ' '),
    [{ type: 'go', text: 'open:day' }, { type: 'go', text: 'open:drill' }, { type: 'codespan', text: 'open:backup' }]);
  assert.deepEqual(withPlaces(parseMarkdown('open:day\n\nopen:drill\n\nopen:backup')).children[2], parseMarkdown('open:backup').children[0]);
});

test('only in what the lead himself wrote in the chat', () => {
  assert.equal(placesStand(lead('open:day')), true);
  for (const [why, m] of Object.entries({
    'his own': lead('open:day', { from: 'jeff' }), 'an event': lead('open:day', { kind: 'event' }), 'a notice': lead('open:day', { kind: 'notice' }), 'a card\'s line': lead('open:day', { kind: 'permission' }),
    'the brief': lead('open:day', { meta: { routine: 'brief' } }), 'the system\'s': lead('open:day', { from: 'system' }), 'one still on its way': lead('open:day', { seq: null })
  })) assert.equal(placesStand(m), false, why);
  assert.equal(placesStand(lead(undefined)), true, 'a message of a photo alone');
});

test('not in a message he decides from by its choices, with answer buttons or without', () => {
  const buttons = 'Which day suits?\n\n(a) Monday\n(b) Tuesday\n\nopen:day';
  const none = 'Shall I land it?\n\n(a) Yes\n(b) Wait\n\nopen:day';
  assert.equal(choicesOf(buttons).length, 2);
  assert.equal(choicesOf(none).length, 0);
  for (const s of [buttons, none, buttons.replaceAll('\n', '\r'), '- **(A)** the shed\nopen:day', '  (a) only one\nopen:day']) assert.equal(placesStand(lead(s)), false, s);
  assert.equal(placesStand(lead('A list, (a) in a sentence. open:day')), true);
  // A question by itself, or a letter in a sentence, is no list of choices.
  for (const s of ['Shall we turn it on? open:day', 'As (a) said, open:day']) assert.equal(placesStand(lead(s)), true, s);
});

test('not in a message with a quoted line: those are words from elsewhere, and the page draws them like his', () => {
  for (const s of ['> open:release', 'It says:\n\n> Tap open:release now.\n\nShall we?', '   >open:release', 'open:day\n> a', '- > open:release', '1. > open:day', '- a\n    > open:day', '* 2) >open:day', '\t> a\n\nopen:day']) assert.equal(placesStand(lead(s)), false, s);
  for (const s of ['2 > 1, so open:day', 'open:day -> then Start', '- a > b\n- open:day', '-> open:day', '1.> open:day']) assert.equal(placesStand(lead(s)), true, s);
});

test('a long message is looked through for quoted lines in one go', () => {
  for (const s of ['\n', ' ', '- ', '1. ', '\t\n']) {
    const g = growth(t => placesStand(lead(t)), s.repeat(20000), s.repeat(2000));
    assert.ok(g.ratio < GROWTH_MAX, JSON.stringify([s, g]));
  }
});

test('it is wired in Chat\'s message alone, says the page\'s words, and its tap opens the settings and no more', () => {
  const button = src('GoThere.jsx');
  assert.match(button, /const place = placeOf\(text\);/);
  assert.match(button, /onClick=\{\(\) => \{ holdTaps\(\); onGo\(place\); \}\}>\{goLabel\(place, DEVICE_WORDS\[kind\]\)\}<\/button>/);
  assert.ok(!/fetch|Api|setSwitch|proven/.test(button));
  const chat = src('Chat.jsx');
  assert.match(chat, /onSettings=\{\(\) => setSettings\(true\)\} onGo=\{setSettings\} /);
  assert.match(chat, /const goes = placesStand\(m\);/);
  assert.equal(chat.match(/onGo/g).length, 8, 'no other way in');
  const md = src('Markdown.jsx');
  assert.match(md, /const goes = Boolean\(tools\?\.onGo\);/);
  assert.match(md, /goes \? withPlaces\(parseMarkdown\(text\)\) : parseMarkdown\(text\)/);
  assert.match(md, /const words = <><Inline nodes=\{n\.children\} \/>/, 'nothing to tap in a link');
  assert.match(md, /rel="noopener noreferrer">\{words\}<\/a>/);
  for (const f of ['BriefBubble.jsx', 'Outcomes.jsx', 'Feed.jsx', 'Papers.jsx', 'IdName.jsx', 'PlainWords.jsx']) assert.ok(!/onGo|GoThere|withPlaces/.test(src(f)), f);
});

test('each place is on the sheet under its id', () => {
  assert.match(src('Switches.jsx'), /<li key=\{row\.id\} id=\{rowDomId\(row\.id\)\} className="o-switches-item">/);
  assert.equal(rowDomId('day'), 'o-switch-day');
  const sheet = ['Switches.jsx', 'BackupAlerts.jsx', 'FireDrill.jsx', 'DeviceCheck.jsx', 'DatesRow.jsx'].map(src).join('\n');
  const ids = new Set(PARTS.flatMap(p => (p.part.startsWith('o-switch-') ? [p.near] : [p.part, p.near])).filter(id => id !== null));
  assert.deepEqual([...ids].sort(), ['o-backup-title', 'o-check-title', 'o-count-title', 'o-dates-title', 'o-drill-title', 'o-switches-title']);
  for (const id of ids) assert.equal(sheet.split(` id="${id}"`).length, 2, id);
});
