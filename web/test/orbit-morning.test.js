// This morning (src/lib/orbit/morning.js, Morning.jsx; board 5afa1e99): the brief's and the
// digest's shapes, what is new, no brief today, the link and the fold. Every job, item and name
// is invented; times are local, so the tests hold in any time zone. The card itself is checked
// in a headless browser (NEXT §144).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  readBrief, morningView, todaysPost, feedDue, fullLink, paperName, readMark, writeMark, dateOf,
  MORNING_LINES, MORNING_POLL_MS, MORNING_KEY, LINE_MAX
} from '../src/lib/orbit/morning.js';
import { homeSections } from '../src/lib/orbit/home.js';

const at = (d, h, min = 0) => new Date(2026, 4, d, h, min).getTime(); // May 2026, local
const NOW = at(6, 9);
const DAY = '2026-05-06';
const BRIEF = `23 of 25 jobs ran clean. Lead is running.

**Needs fixing**
- com.garden.water: last exit code 1
- Weekly soil walk: overdue, last run on 2026-04-20

**Waiting on you**
- 3 LinkedIn drafts wait for your review on the review page
- macOS updates to install at the mini: Tools 9.3, macOS 9.3 (one restarts the mini, so log in there after)
- Homebrew upgrades waiting for your go (5): fern, moss, reed, and 2 more
- Pi updates to apply (13): bark, twig, and 11 more (9 security)
- The Pi needs a reboot to finish its updates.
- Nag Beds: The north bed (listed since 2026-04-10)
- P0 Beds: The hose burst (listed since 2026-05-06)
- P1 Shed: \`Lock\` for the **door** (listed since 2026-05-05)
- P1 Shed: A new roof (listed since 2026-05-06)
- P1 Path: Gravel (listed since 2026-05-06)

**Due soon**
- Overdue 2026-05-01: the fence
- 2026-05-08: seeds

Heads-up: 9.9.1 changed how agents ask.`;
const DIGEST = `Two readers are fetching the news; waiting on them.

The news is in. All 9 jobs are mine.

**Week ahead**
- 23 of 25 jobs ran clean. Lead is running.
- com.garden.water: last exit code 1
- Homebrew upgrades waiting for your go (8): fern, moss
- Nag Beds: The north bed (listed since 2026-04-10)
- P1 Shed: A new roof (listed since 2026-05-06)
- Something else entirely
- Due 2026-05-08: seeds

**Garden news**
- Beans are in. <https://example.com/beans>
- P1 News: Not the week's (listed since 2026-05-01)

**Worth stealing**
- A trellis

A last line.`;
const read = (text, kind = 'brief') => readBrief({ kind, text, day: DAY });
const post = (over = {}) => ({ id: 'a'.repeat(16), agent: 'lead', at: at(6, 7, 31), title: 'Morning brief', text: `**Morning brief**\n${BRIEF}`, ...over });
const feed = (brief, digest = null) => ({ status: 'ok', posts: [], pinned: { brief, digest } });
const view = (f, now = NOW, phase = 'ok') => morningView({ feed: f, phase }, now);

test('a brief: did everything run, then what broke, the updates in one line, then what is new today', () => {
  const b = read(BRIEF);
  assert.equal(b.lead, '23 of 25 jobs ran clean. Lead is running.');
  assert.equal(b.allRan, false);
  assert.deepEqual(b.rows.map(r => [r.kind, r.text]), [
    ['fix', 'com.garden.water: last exit code 1'], ['fix', 'Weekly soil walk: overdue, last run on 2026-04-20'],
    ['update', 'macOS, Homebrew (5), Pi (13), a Pi reboot. One restarts the mini.'],
    ['new', 'P0 Beds: The hose burst'], ['new', 'P1 Shed: A new roof']
  ]);
  // 15 lines and the heads-up, less the 8 the rows stand for: 1 of the rest is new.
  assert.deepEqual([b.more, b.moreNew], [7, 1]);
});

test('a digest: the first line under Week ahead, whatever was left above it', () => {
  const b = read(DIGEST, 'digest');
  assert.equal(b.lead, '23 of 25 jobs ran clean. Lead is running.');
  assert.deepEqual(b.rows.map(r => [r.kind, r.text]), [['fix', 'com.garden.water: last exit code 1'], ['update', 'Homebrew (8)'], ['new', 'P1 Shed: A new roof']]);
  assert.equal(b.more, 6, 'the other sections count as the rest, and a line that fits nothing is never a problem');
  assert.equal(read(DIGEST.replace('- 23 of 25 jobs ran clean. Lead is running.\n', ''), 'digest'), null, 'the words above it never stand in for it');
  assert.equal(read(DIGEST.replace('**Week ahead**', '**The week**'), 'digest'), null);
  assert.deepEqual(read('**Week ahead**\n- All quiet — 9 jobs ran clean. Lead is running.', 'digest'), { lead: 'All quiet — 9 jobs ran clean. Lead is running.', allRan: true, rows: [], more: 0, moreNew: 0 });
});

test('only what the brief calls a problem is one', () => {
  const kinds = (text, kind) => read(text, kind).rows.map(r => r.kind);
  assert.deepEqual(kinds('All 9 jobs ran clean.\n**Waiting on you**\n- Something the page has not met'), []);
  assert.deepEqual(kinds('**Week ahead**\n- All 9 jobs ran clean.\n- Due 2026-05-08: seeds\n- Something', 'digest'), []);
  assert.deepEqual(kinds('**Week ahead**\n- All 9 jobs ran clean.\n- 3 LinkedIn drafts wait\n- Something', 'digest'), []);
  assert.equal(read('- All 9 jobs ran clean.').more, 0, 'the first line is not one of the rest');
});

test('the wordings the routine has used for the first line, and the ones that are not it', () => {
  for (const [line, all] of [
    ['All 25 jobs ran clean. Lead is running.', true], ['All quiet — 25 jobs ran clean. Lead is running.', true], ['All 1 job ran clean.', true],
    ['All 25 jobs ran clean. 2 quiet, ran clean with an old log: Fern, Moss. Lead is running.', true],
    ['24 of 25 jobs ran clean. Lead is running.', false], ['All 25 jobs: 24 ran clean. Lead is running.', false], ['All 25 jobs checked: 24 ran clean. One did not.', false], ['All 21 jobs: 20 of 21 ran clean.', false]
  ]) assert.deepEqual([read(line)?.lead, read(line)?.allRan], [line, all], line);
  assert.equal(read('Lead stopped on an approval card since 11:04 pm (Bash): tap Allow or Deny\n\nAll 25 jobs ran clean. Lead is running.').lead, 'All 25 jobs ran clean. Lead is running.');
  for (const text of ['', 'Good morning.', 'Jobs ran clean.', '**Waiting on you**\n- P1 Beds: 3 jobs ran clean (listed since 2026-05-06)', 'The 25 jobs are fine. All ran clean.']) assert.equal(read(text), null, text);
});

test('new means first listed in this one: yesterday\'s were in yesterday\'s brief', () => {
  const text = ['All 9 jobs ran clean.', '**Waiting on you**', ...['04', '05', '06', '07'].map(d => `- P1 Beds: Item ${d} (listed since 2026-05-${d})`)].join('\n');
  assert.deepEqual(read(text).rows.map(r => r.text), ['P1 Beds: Item 06']);
  const many = ['All 9 jobs ran clean.', '**Waiting on you**', ...Array.from({ length: 12 }, (_, i) => `- P1 Beds: Item ${i} (listed since ${DAY})`)].join('\r\n');
  assert.deepEqual([read(many).rows.length, read(many).more, read(many).moreNew], [MORNING_LINES, 7, 7]);
});

test('a line is words alone, and a long one is cut', () => {
  const line = `P1 Beds: <img src=x onerror=alert(1)> [here](javascript:x) ${'word '.repeat(80)}`;
  const [row] = read(`All 9 jobs ran clean.\n**Waiting on you**\n- ${line} (listed since ${DAY})`).rows;
  assert.ok(row.text.startsWith('P1 Beds: <img src=x onerror=alert(1)> [here](javascript:x) word') && row.text.endsWith('…'));
  assert.ok([...row.text].length <= LINE_MAX);
  const t = performance.now();
  for (const s of [' '.repeat(20_000), '*'.repeat(20_000), '- '.repeat(10_000), '1 job '.repeat(4000), 'All quiet '.repeat(2000), `- macOS update${'('.repeat(20_000)}`, `- x${' ('.repeat(10_000)}`, `- ${'(listed since '.repeat(1500)}`]) read(`All 9 jobs ran clean.\n${s}\n${s}`);
  assert.ok(performance.now() - t < 500);
});

test('the card: today\'s newest of the two, with its time; none before today\'s is posted', () => {
  const v = view(feed(post()));
  assert.deepEqual([v.id, v.name, v.sub, v.open, v.allRan], ['a'.repeat(16), 'brief-2026-05-06.md', 'Morning brief · 7:31 AM', 'Open the full brief', false]);
  assert.equal(v.lead, '23 of 25 jobs ran clean. Lead is running.');
  assert.deepEqual(v.rows.map(r => r.label), ['Fix', 'Fix', 'Updates', 'New', 'New']);
  assert.equal(v.foot, '7 more lines in the full brief, 1 of them new since the last brief.');
  assert.equal(view(feed(post()), at(6, 23, 59)).id, v.id);
  assert.equal(view(feed(post()), at(7, 0, 1)), null, 'gone at midnight');
  const digest = post({ id: 'b'.repeat(16), at: at(6, 7, 33), title: 'Weekly digest', text: `**Weekly digest**\n${DIGEST}` });
  const d = view(feed(post({ at: at(5, 7, 31) }), digest));
  assert.deepEqual([d.name, d.sub, d.open, d.foot], ['digest-2026-05-06.md', 'Weekly digest · 7:33 AM', 'Open the full digest', '6 more lines in the full digest.']);
  assert.equal(todaysPost(feed(post(), digest), NOW).kind, 'digest', 'the newer of two');
  for (const none of [null, {}, feed(null), feed(post({ at: at(5, 7, 31) })), feed(post({ text: 7 })), feed(post({ id: 7 })), feed(post({ at: 'x' }))]) assert.equal(view(none), null);
});

test('nothing new is said; one more line is one line; a quiet day has no words under it', () => {
  const foot = text => view(feed(post({ text }))).foot;
  assert.equal(foot('All 9 jobs ran clean.\n**Waiting on you**\n- P1 Beds: Old (listed since 2026-05-01)'), 'Nothing new since the last brief. 1 more line in the full brief.');
  assert.equal(foot('All quiet — 9 jobs ran clean.'), 'Nothing new since the last brief.');
  assert.equal(foot(`3 of 9 jobs ran clean.\n**Needs fixing**\n${'- a job: broke\n'.repeat(6)}**Waiting on you**\n- P1 Beds: One (listed since ${DAY})`), '2 more lines in the full brief, 1 of them new since the last brief.', 'never "nothing new" while a new one is only counted');
  assert.equal(foot(`All 9 jobs ran clean.\n- P1 Beds: One (listed since ${DAY})`), null);
});

test('a text it cannot follow shows the link alone, never a guess', () => {
  const v = view(feed(post({ text: 'Good morning! Here is **everything**:\n- P1 Beds: The hose (listed since 2026-05-06)' })));
  assert.deepEqual([v.lead, v.rows, v.foot, v.open], [null, [], null, 'Open the full brief']);
});

test('a device that may not read the feed shows no card, nor the last one it read', () => {
  for (const phase of ['unpaired', 'forbidden']) assert.equal(view(feed(post()), NOW, phase), null);
  assert.ok(view(feed(post()), NOW, 'error'), 'a failed read keeps today\'s');
});

test('the link: the file of that name when it can be opened, else the Feed, where the post is pinned', () => {
  const p = (over = {}) => ({ id: '1'.repeat(16), name: 'brief-2026-05-06.md', state: 'ok', ...over });
  const name = paperName('brief', at(6, 7, 31));
  assert.equal(fullLink(name, [p({ id: '2'.repeat(16), name: 'brief-2026-05-05.md' }), p()]), `#feed/files/${'1'.repeat(16)}`);
  for (const papers of [undefined, [], [p({ state: 'withheld' })], [p({ name: null })], [p(), p({ id: '2'.repeat(16) })]]) assert.equal(fullLink(name, papers), '#feed');
  assert.equal(fullLink(null, [p({ name: null })]), '#feed');
});

test('read marks one post on this device; the next one opens by itself; broken storage leaves it open', () => {
  const kept = new Map();
  const storage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) };
  assert.equal(readMark(storage), null);
  writeMark(storage, 'a1');
  assert.deepEqual([...kept], [[MORNING_KEY, 'a1']]);
  assert.equal(readMark(storage), 'a1');
  writeMark(storage, null);
  assert.equal(kept.size, 0);
  const broken = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  for (const s of [broken, null, undefined]) { writeMark(s, 'a1'); writeMark(s, null); assert.equal(readMark(s), null); }
});

test('the feed is read once for it, then at most every 15 minutes', () => {
  assert.equal(feedDue(null, NOW), true);
  assert.equal(feedDue(NOW - MORNING_POLL_MS + 1, NOW), false);
  assert.equal(feedDue(NOW - MORNING_POLL_MS, NOW), true);
  assert.equal(feedDue(NOW + 60e3, NOW), true, 'a clock set back');
  assert.equal(MORNING_POLL_MS, 15 * 60e3);
  assert.equal(dateOf(at(6, 0)), DAY);
});

test('its place: under Needs you and Heads up, only on a day with a brief', () => {
  assert.deepEqual(homeSections(undefined, false, true), ['waiting', 'morning', 'usage', 'schedule', 'agents']);
  assert.deepEqual(homeSections(undefined, true, true), ['waiting', 'headsup', 'morning', 'usage', 'schedule', 'agents']);
  assert.ok(!homeSections(undefined, true).includes('morning'));
});

test('the card is drawn from words with the page\'s own tokens, and asks the server for nothing itself', () => {
  const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  assert.ok(!/innerHTML|<img|<iframe|fetch\(|Markdown/.test(src('Morning.jsx').replace(/^\/\/.*$/gm, '')));
  const css = src('orbit.css');
  const from = css.indexOf('/* ---- This morning (Morning.jsx');
  const part = css.slice(from, css.indexOf('/* ---- the merged home', from));
  assert.ok(from > 0 && part.includes('.o-morning-open'));
  assert.deepEqual(part.match(/#[0-9a-f]{3,8}\b|rgba?\(/gi), null);
});
