// This morning (src/lib/orbit/morning.js, Morning.jsx; board 5afa1e99): the brief's and the
// digest's shapes, what is new, no brief today, the link and the fold. Every job, item and name
// is invented; times are local, so the tests hold in any time zone. The card itself is checked
// in a headless browser (NEXT §144).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  readBrief, morningView, todaysPost, feedDue, fullLink, openWords, paperName, readMark, writeMark, dateOf,
  MORNING_LINES, MORNING_POLL_MS, MORNING_KEY, LINE_MAX, wordsToday, listenView, noBriefView, keepWhileReading, WORDS_POLL_MS, NO_BRIEF_FROM_HOUR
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
// The shapes since 2026-12-22: the routine's code prints every line, the board's item by item up
// to a limit, then one line that counts the rest.
const WAITING = `- 1 LinkedIn draft waits for your review on the review page
- macOS updates to install at the mini: Tools 9.3, macOS 9.3 (one restarts the mini, so log in there after)
- Homebrew upgrades waiting for your go (10): fern, moss, reed, and 7 more
- Pi updates to apply (5): bark, twig, and 3 more (1 security)
- Nag, decide: Move the shed. North or south wall (the pick: south). Overdue since 2026-05-01. (listed since 2026-04-10)
- Do: Water the beds before Thu 05-07. Due 2026-05-07 at 15:30. (listed since 2026-05-05)
- Decide: Order the seeds. Pick beans or peas. Due 2026-05-08. (listed since 2026-05-06)
- 80 more waiting on you, on the board: 22 P1, 58 lower; 1 new today`;
const AGENTS = "Agents' work: 2 P0 and 23 P1 open; 8 new and 27 done since 2026-05-05; 1 overdue, 2 due by 2026-05-13.";
const BRIEF2 = `23 of 25 jobs ran clean. Lead is running.

**Needs fixing**
- com.garden.water: last exit code 1
- com.garden.weed: last exit code 1

**Waiting on you**
${WAITING}

**Due soon**
- 2026-05-12: Approve the seed order.
- 2026-05-15: The bean draft, in the plan.
- 3 more dates, 1 overdue, on the board

${AGENTS}

Heads-up: Trellis 9.9.354 fixes two gates opening at once.`;
const DIGEST2 = `**Week ahead**
- 23 of 25 jobs ran clean. Lead is running.
- com.garden.water: last exit code 1
- com.garden.weed: last exit code 1
${WAITING}
- Due 2026-05-12: Approve the seed order.
- 3 more dates, 1 overdue, on the board

${AGENTS}

**Garden news**
- Beans 5.6 are out (May 5). <https://example.com/beans>

**For the writer:**
- Two gates open at once. Angle: check both. <https://example.com/gates>

**Worth stealing**
- The scout didn't post this morning.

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
  assert.deepEqual(read('**Week ahead**\n- All quiet — 9 jobs ran clean. Lead is running.', 'digest'), { lead: 'All quiet — 9 jobs ran clean. Lead is running.', allRan: true, rows: [], more: 0, moreNew: 0, board: { count: 0, fresh: 0 }, nothingNew: true });
});

test('the board\'s items past the limit: how many, and how many of them are new, on the board and not in the post', () => {
  const foot = text => view(feed(post({ text }))).foot;
  const b = read(BRIEF2);
  const rows = [
    ['fix', 'com.garden.water: last exit code 1'], ['fix', 'com.garden.weed: last exit code 1'],
    ['update', 'macOS, Homebrew (10), Pi (5). One restarts the mini.'],
    ['new', 'Decide: Order the seeds. Pick beans or peas. Due 2026-05-08.']
  ];
  assert.deepEqual(b.rows.map(r => [r.kind, r.text]), rows);
  // 2 fixes, 7 waiting, 3 dates, the agents' line and the heads-up, less the 6 the rows stand for.
  assert.deepEqual([b.more, b.moreNew, b.board, b.nothingNew], [8, 0, { count: 80, fresh: 1 }, false]);
  assert.equal(foot(BRIEF2), '8 more lines in the full brief. 80 more waiting on you on the board, 1 of them new today.');
  const d = read(DIGEST2, 'digest');
  assert.deepEqual(d.rows.map(r => [r.kind, r.text]), rows);
  // The same less one date and the heads-up, and three lines below the week.
  assert.deepEqual([d.more, d.moreNew, d.board, d.nothingNew], [9, 0, { count: 80, fresh: 1 }, false]);
  const rest = line => `All 9 jobs ran clean.\n**Waiting on you**\n- ${line}`;
  assert.equal(foot(rest('80 more waiting on you, on the board: 22 P1, 58 lower; 1 new today')), '80 more waiting on you on the board, 1 of them new today.', 'the only new one is not on the card, and never "nothing new"');
  assert.equal(foot(rest('80 more waiting on you, on the board: 80 lower')), 'Nothing new today. 80 more waiting on you on the board.');
  assert.equal(foot(rest('2 more waiting on you, on the board: 2 P0; 2 new today')), '2 more waiting on you on the board, new today.');
  assert.equal(foot(rest('80 more waiting on you, on the board: 80 lower, some of them new')), '80 more waiting on you on the board.', 'new in words it cannot read: it says neither');
  // With nothing listed above it, the line still isn't one of a digest's problems.
  assert.deepEqual(read('**Week ahead**\n- 8 of 9 jobs ran clean.\n- a job: broke\n- 2 more waiting on you, on the board: 2 lower\n- Something else\n- 3 more dates, on the board', 'digest').rows.map(r => r.text), ['a job: broke']);
  assert.deepEqual(read('**Week ahead**\n- 8 of 9 jobs ran clean.\n- a job: broke\n- 3 more dates, on the board\n- 1 more date, on the board', 'digest').rows.map(r => r.text), ['a job: broke']);
});

test('"nothing new" is said only when the post could know it', () => {
  const nothing = (text, kind) => read(text, kind).nothingNew;
  assert.equal(nothing('8 of 9 jobs ran clean.\n**Needs fixing**\n- a job: broke'), true);
  assert.equal(nothing('8 of 9 jobs ran clean.\n**Needs fixing**\n- The board couldn\'t be read: no answer'), false);
  assert.equal(nothing('**Week ahead**\n- All 9 jobs ran clean.\n- The board couldn\'t be read: no answer', 'digest'), false);
  const lost = read('All 9 jobs ran clean.\n**Waiting on you**\n- Couldn\'t work out what waits on you (KeyError).\n**Due soon**\n- 2026-05-08: seeds');
  assert.deepEqual([lost.nothingNew, lost.rows.map(r => [r.kind, r.text]), lost.more], [false, [['fix', "Couldn't work out what waits on you (KeyError)."]], 1]);
  assert.equal(nothing('This failed its own check (the jobs line), so something may be missing: the board has the rest.\n\nAll 9 jobs ran clean.'), false);
  assert.equal(nothing("All 9 jobs ran clean.\n\nClaude's part is missing today (it ran out of time)."), true, 'the words are missing, not the items');
});

test('what a failed run left out is passed on, first, and takes no other line\'s place', () => {
  const NEWS = "Claude's news and post ideas are missing today (it ran out of time).";
  const SAID = "Claude's short sentences on what to do are missing today (it printed nothing): the board's lines are as the board has them.";
  const ALL = "Claude's part is missing today (it stopped). These are this morning's checks as they stand: what's left out is the news.";
  const CHECK = 'This failed its own check (3 jobs ran clean), so something may be missing: the board has the rest.';
  for (const gap of [NEWS, SAID, ALL, CHECK]) for (const [text, kind] of [[`${gap}\n\n${DIGEST2}`, 'digest'], [`${gap}\n\n${BRIEF2}`, 'brief'], [BRIEF2.replace('running.\n', `running.\n\n${gap}\n`), 'brief']]) {
    const b = read(text, kind), clean = read(kind === 'digest' ? DIGEST2 : BRIEF2, kind);
    assert.deepEqual([b.lead, b.rows[0].kind, b.rows[0].text], [clean.lead, 'gap', gap], gap);
    assert.deepEqual([b.rows.slice(1).map(r => r.text), b.more], [clean.rows.map(r => r.text), clean.more], gap);
  }
  const many = `${NEWS}\n\n**Week ahead**\n- 3 of 9 jobs ran clean.\n${'- a job: broke\n'.repeat(7)}`;
  assert.deepEqual([read(many, 'digest').rows.length, read(many, 'digest').more], [MORNING_LINES + 1, 2]);
  const v = view(feed(null, post({ title: 'Weekly digest', text: `**Weekly digest**\n${CHECK}\n\n${NEWS}\n\n${DIGEST2}` })));
  assert.deepEqual(v.rows.slice(0, 3).map(r => [r.label, r.key]), [['Missing', 0], ['Missing', 1], ['Fix', 2]]);
  // Only above the first heading, where the routine says it.
  assert.ok(!read(`${DIGEST2}\n${NEWS}\n- ${NEWS}`, 'digest').rows.some(r => r.kind === 'gap'));
});

test('a digest\'s rows come from its week alone; the news below is counted, whatever it says', () => {
  const news = ['macOS updates to install at the mini: a lookalike', 'Homebrew upgrades waiting for your go (99): fern', 'Pi updates to apply (99): bark', 'The Pi needs a reboot now', 'P0 Beds: A lookalike (listed since 2026-05-06)', '70 more waiting on you, on the board: 70 P0; 70 new today', "Couldn't work out the news (KeyError)."];
  const quiet = '**Week ahead**\n- All 9 jobs ran clean.\n\n**Garden news**\n';
  assert.deepEqual(read(quiet + news.map(n => `- ${n}`).join('\n'), 'digest'), { lead: 'All 9 jobs ran clean.', allRan: true, rows: [], more: news.length, moreNew: 0, board: { count: 0, fresh: 0 }, nothingNew: true });
  assert.deepEqual(read(DIGEST2.replace('- Beans', `- ${news.join('\n- ')}\n- Beans`), 'digest').rows, read(DIGEST2, 'digest').rows);
});

test('every line under "Needs fixing" is a problem, whatever its words', () => {
  const lines = ['Homebrew upgrades waiting for your go (3): last exit code 1', 'macOS updates to install: its log is old', 'Pi updates to apply: overdue', 'The Pi needs a reboot', '3 LinkedIn drafts: broke', '2 more waiting on you: broke', 'a job (listed since 2026-05-06)'];
  const b = read(`3 of 9 jobs ran clean.\n**Needs fixing**\n${lines.map(l => `- ${l}`).join('\n')}\n**Waiting on you**\n- Pi updates to apply (2): bark`);
  assert.deepEqual(b.rows.map(r => [r.kind, r.text]), lines.slice(0, MORNING_LINES).map(l => ['fix', l]));
  assert.deepEqual([b.more, b.board.count], [3, 0]);
  assert.deepEqual(read('8 of 9 jobs ran clean.\n**Waiting on you**\n- Homebrew updates its site: read it').rows, [], 'and an update is one only in the routine\'s words');
});

test('hidden characters are gone from the card, and hide no line from it', () => {
  const c = String.fromCodePoint, zero = c(0x200b), turn = c(0x202e);
  const b = read(`${c(0xfeff)}8 of 9 jobs${zero} ran clean.\n${zero}**Needs fixing**\n${turn}- a${turn}b:${c(9)}broke${c(0x2028)}twice\n**Waiting on you**\n- P1 Beds: O${zero}ne (listed since ${DAY})${zero}`);
  assert.deepEqual([b.lead, b.rows.map(r => [r.kind, r.text])], ['8 of 9 jobs ran clean.', [['fix', 'ab: broke twice'], ['new', 'P1 Beds: One']]]);
});

test('only what the brief calls a problem is one', () => {
  const kinds = (text, kind) => read(text, kind).rows.map(r => r.kind);
  assert.deepEqual(kinds('All 9 jobs ran clean.\n**Waiting on you**\n- Something the page has not met'), []);
  assert.deepEqual(kinds('**Week ahead**\n- All 9 jobs ran clean.\n- Due 2026-05-08: seeds\n- Something', 'digest'), []);
  assert.deepEqual(kinds('**Week ahead**\n- All 9 jobs ran clean.\n- 3 LinkedIn drafts wait\n- Something', 'digest'), []);
  assert.deepEqual(kinds('**Week ahead**\n- All 9 jobs ran clean.\n- 3 LinkedIn drafts failed to post\n- The LinkedIn token was revoked', 'digest'), ['fix', 'fix'], 'a known opening alone is not a known line');
  assert.equal(read('- All 9 jobs ran clean.').more, 0, 'the first line is not one of the rest');
});

test('the wordings the routine has used for the first line, and the ones that are not it', () => {
  for (const [line, all] of [
    ['All 25 jobs ran clean. Lead is running.', true], ['All quiet — 25 jobs ran clean. Lead is running.', true], ['All 1 job ran clean.', true],
    ['All 25 jobs ran clean. 2 quiet, ran clean with an old log: Fern, Moss. Lead is running.', true],
    ['24 of 25 jobs ran clean. Lead is running.', false], ['All 25 jobs: 24 ran clean. Lead is running.', false], ['All 25 jobs checked: 24 ran clean. One did not.', false], ['All 21 jobs: 20 of 21 ran clean.', false],
    ['All quiet, 23 of 25 jobs ran clean.', false], ['All quiet — 23 of 25 jobs ran clean. Lead is running.', false], ['All quiet, 25 jobs ran clean.', true],
    ["Couldn't tell how the jobs ran. Lead is running.", false], ["Couldn't work out how the jobs ran (KeyError).", false]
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
  assert.deepEqual([v.id, v.name, v.sub, v.called, v.allRan], ['a'.repeat(16), 'brief-2026-05-06.md', 'Morning brief · 7:31 AM', 'brief', false]);
  assert.equal(v.lead, '23 of 25 jobs ran clean. Lead is running.');
  assert.deepEqual(v.rows.map(r => r.label), ['Fix', 'Fix', 'Updates', 'New', 'New']);
  assert.equal(v.foot, '7 more lines in the full brief, 1 of them new today.');
  assert.equal(view(feed(post()), at(6, 23, 59)).id, v.id);
  assert.equal(view(feed(post()), at(7, 0, 1)), null, 'gone at midnight');
  const digest = post({ id: 'b'.repeat(16), at: at(6, 7, 33), title: 'Weekly digest', text: `**Weekly digest**\n${DIGEST}` });
  const d = view(feed(post({ at: at(5, 7, 31) }), digest));
  assert.deepEqual([d.name, d.sub, d.called, d.foot], ['digest-2026-05-06.md', 'Weekly digest · 7:33 AM', 'digest', '6 more lines in the full digest.']);
  assert.equal(todaysPost(feed(post(), digest), NOW).kind, 'digest', 'the newer of two');
  for (const none of [null, {}, feed(null), feed(post({ at: at(5, 7, 31) })), feed(post({ text: 7 })), feed(post({ id: 7 })), feed(post({ at: 'x' }))]) assert.equal(view(none), null);
});

test('nothing new is said; one more line is one line; a quiet day has no words under it', () => {
  const foot = text => view(feed(post({ text }))).foot;
  assert.equal(foot('All 9 jobs ran clean.\n**Waiting on you**\n- P1 Beds: Old (listed since 2026-05-01)'), 'Nothing new today. 1 more line in the full brief.');
  assert.equal(foot('All quiet — 9 jobs ran clean.'), 'Nothing new today.');
  assert.equal(foot(`3 of 9 jobs ran clean.\n**Needs fixing**\n${'- a job: broke\n'.repeat(6)}**Waiting on you**\n- P1 Beds: One (listed since ${DAY})`), '2 more lines in the full brief, 1 of them new today.', 'never "nothing new" while a new one is only counted');
  assert.equal(foot(`All 9 jobs ran clean.\n- P1 Beds: One (listed since ${DAY})`), null);
});

test('a text it cannot follow shows the link alone, never a guess', () => {
  const v = view(feed(post({ text: 'Good morning! Here is **everything**:\n- P1 Beds: The hose (listed since 2026-05-06)' })));
  assert.deepEqual([v.lead, v.rows, v.foot, v.called], [null, [], null, 'brief']);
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
  // The button promises the full one only when it opens it.
  assert.equal(openWords({ called: 'digest' }, fullLink(name, [p()])), 'Open the full digest');
  assert.equal(openWords({ called: 'digest' }, fullLink(name, [])), 'Read it in the Feed');
  assert.match(readFileSync(new URL('../src/orbit/Morning.jsx', import.meta.url), 'utf8'), /href=\{href\}[^\n]*>\{openWords\(view, href\)\}<\/a>/);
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

// ---- Listen (NEXT §154) ----

const WORDS = { id: 'w_0123456789abcdef', day: DAY, brief: 'ok', text: 'Good morning, it’s Wednesday, May 6th. That’s it.', speech: { voice: 'Evan (Enhanced)' } };

test('Listen reads today\'s words of the server\'s, and nothing of another shape or day', () => {
  assert.equal(wordsToday(WORDS, NOW), WORDS);
  assert.equal(wordsToday(WORDS, at(6, 23, 59)), WORDS);
  assert.equal(wordsToday(WORDS, at(7, 0, 1)), null, 'a page left open overnight');
  for (const bad of [null, undefined, 'x', {}, { ...WORDS, id: 'm_abcdef12' }, { ...WORDS, id: null }, { ...WORDS, text: '' }, { ...WORDS, text: 7 }, { ...WORDS, day: undefined }]) assert.equal(wordsToday(bad, NOW), null);
});

test('the button: Listen where something can speak, Stop while this morning is read, whichever words it began with', () => {
  const v = over => listenView({ words: WORDS, canSpeak: true, speaking: null, loading: null, ...over });
  assert.deepEqual(v(), { shown: true, on: false, busy: false });
  assert.deepEqual(v({ words: null }), { shown: false, on: false, busy: false });
  assert.equal(v({ canSpeak: false }).shown, false);
  assert.deepEqual(v({ speaking: 'm_abcdef12', loading: 'm_abcdef12' }), { shown: true, on: false, busy: false }, 'a chat message is not this one');
  assert.deepEqual(v({ speaking: WORDS.id, loading: WORDS.id }), { shown: true, on: true, busy: true });
  assert.deepEqual(v({ speaking: WORDS.id }), { shown: true, on: true, busy: false });
  // The board moved while it was reading, or the words went: Stop is still there.
  assert.deepEqual(v({ speaking: 'w_fedcba9876543210' }), { shown: true, on: true, busy: false });
  assert.deepEqual(v({ words: null, canSpeak: false, speaking: WORDS.id }), { shown: true, on: true, busy: false });
});

test('a day with no brief: a line and the button, from 5 AM, only when both reads say there is none', () => {
  const none = { ...WORDS, brief: 'none' }, read = { feed: { status: 'ok', ...feed(null) }, phase: 'ok' };
  const v = noBriefView(read, none, NOW);
  assert.deepEqual([v.id, v.name, v.sub, v.lead, v.rows], [null, null, 'No brief today', null, []]);
  assert.equal(NO_BRIEF_FROM_HOUR, 5);
  assert.equal(noBriefView(read, none, at(6, 4, 59)), null);
  assert.ok(noBriefView(read, none, at(6, 5)));
  assert.ok(noBriefView({ ...read, feed: { status: 'ok', ...feed(post({ at: at(5, 7, 31) })) } }, none, NOW), 'yesterday\'s is not today\'s');
  assert.equal(noBriefView({ ...read, feed: { status: 'ok', ...feed(post()) } }, none, NOW), null, 'today\'s is there');
  for (const phase of ['loading', 'error', 'unpaired', 'forbidden']) assert.equal(noBriefView({ ...read, phase }, none, NOW), null, phase);
  for (const status of ['off', 'refused']) assert.equal(noBriefView({ ...read, feed: { ...read.feed, status } }, none, NOW), null, status);
  for (const words of [null, WORDS, { ...none, day: '2026-05-05' }, { ...none, brief: 'unknown' }]) assert.equal(noBriefView(read, words, NOW), null);
});

test('while it is being read the card stays, whatever becomes of its view: Stop alone, with nothing of a brief on it', () => {
  const view = { id: 'a', name: 'Morning brief' };
  assert.equal(keepWhileReading(view, WORDS.id), view);
  assert.equal(keepWhileReading(view, null), view);
  const kept = keepWhileReading(null, WORDS.id);
  assert.deepEqual([kept.id, kept.name, kept.sub, kept.lead, kept.rows, kept.foot], [null, null, 'Reading aloud', null, [], null]);
  assert.equal(keepWhileReading(null, 'w_fedcba9876543210'), kept, 'one object, whichever words it began with');
  for (const other of [null, undefined, 'm_abcdef12', 'sample']) assert.equal(keepWhileReading(null, other), null, String(other));
  // One place for the card, so React keeps it, and the audio with it, as the view changes.
  const app = readFileSync(new URL('../src/orbit/OrbitApp.jsx', import.meta.url), 'utf8');
  assert.match(app, /const speaking = useSpeaking\(\);\n {2}const morning = route\.tab === 'overview' \? keepWhileReading\(brief \?\? noBriefView\(\{ feed: feed\.feed, phase: feed\.phase \}, morningWords, now\), speaking\) : null;/);
  assert.deepEqual(readFileSync(new URL('../src/orbit/Overview.jsx', import.meta.url), 'utf8').match(/<Morning [^/]*/g), ['<Morning key="morning" view={morning} href={morningHref} words={morningWords} now={now} cardCount={payload?.cardCount} ']);
  // The card goes without its brief only where the button is not Stop.
  assert.match(readFileSync(new URL('../src/orbit/Morning.jsx', import.meta.url), 'utf8'), /if \(!view \|\| \(view\.id === null && !listen\.shown\)\) return null;/);
});

test('the words are fetched ahead of the tap, only in view, and the tap itself starts the speaker', () => {
  const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  const hook = src('useMorningWords.js'), card = src('Morning.jsx');
  assert.equal(WORDS_POLL_MS, 60e3);
  assert.match(hook, /if \(!active\) return undefined;/);
  assert.match(hook, /if \(document\.visibilityState !== 'visible'\) return;/);
  // No wait, and no request, between the tap and the audio: mobile Safari would refuse it.
  assert.match(card, /const tap = \(\) => \{ const sp = getSpeaker\(\); if \(!view\.on\) sp\.toggle\(words\.id, words\.text\); else \{ if \(!view\.busy\) proven\('listen'\); sp\.stop\(\); \} \};/);
  assert.ok(!/await|autoplay|setTimeout/i.test(card.replace(/^\/\/.*$/gm, '')));
  assert.match(card, /useStopSpeechWhenAway\(\{ throughLock: true, mine: isMorningId \}\)/);
  assert.match(src('Chat.jsx'), /useStopSpeechWhenAway\(\)/, 'Chat still stops when the page is hidden');
  assert.match(src('useSpeaker.js'), /if \(document\.visibilityState === 'visible'\) return;\n {6}if \(throughLock && sp\.engine\(\) === 'mini'\) sp\.leftAlone\(\); else sp\.stop\(\);/);
  assert.match(src('useSpeaker.js'), /hidden: \(\) => w\?\.document\?\.visibilityState === 'hidden' \}\)/);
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
