// The brief's fold in Chat (src/lib/orbit/brief-fold.js; NEXT §182). The shapes are the routine's,
// the older long one and the shorter one its code prints; every name and word is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { foldBrief, briefView, landBy, LAND_NEAR, FOLD_MIN, FOLD_ON } from '../src/lib/orbit/brief-fold.js';

const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const beds = n => Array.from({ length: n }, (_, i) => `- Nag Beds: Weed bed ${i} (listed since 2026-01-0${1 + (i % 9)})`);
const STOPPED = 'Jarvis stopped on an approval card since 3:12 am (Write): tap Allow or Deny in JarvisOS';
const LONG = ['**Morning brief**', '', STOPPED, '', '19 of 22 jobs ran clean. Jarvis is running but stopped on an approval card.', '',
  '**Needs fixing**', '- com.garden.water: last exit code 1', '- The garden page isn\'t answering: HTTP 502', '',
  '**Waiting on you**', '- macOS updates to install at the mini: macOS 99.3 (one restarts the mini, so log in there after)', '- Homebrew upgrades waiting for your go (8): fern, moss',
  ...beds(48), '- P1 Shed: Paint it (listed since 2026-05-06)', '',
  '**Due soon**', '- Overdue 2026-05-05: seeds', '- 2026-05-08: gravel', '', "Agents' work: 0 P0 and 9 P1 open; 2 new and 1 done since 2026-05-05."].join('\n');
const SHORT = ['**Morning brief**', '', '11 of 12 jobs ran clean. Jarvis is running.', '',
  '**Needs fixing**', '- com.garden.water: last exit code 1', '',
  '**Waiting on you**', '- 14 LinkedIn drafts wait for your review on the review page', '- The Pi needs a reboot to finish its updates.',
  '- Decide: Which gate. Oak or pine. Due 2026-05-06 at 16:00. (listed since 2026-05-06)', '- Your word: Move the wall. Say so in Chat. (listed since 2026-05-01)',
  '- 57 more waiting on you, on the board: 12 P1, 45 lower; 2 needing your word; 1 new today', '',
  '**Due soon**', '- 2026-05-09: the seeds arrive', '- 4 more dates, 1 overdue, on the board', '', '3 questions put off until later.', '', "Agents' work: 1 P0 and 9 P1 open.", '',
  'Heads-up: The new release changes how the hoses are read.'].join('\n');
const DIGEST = ['**Weekly digest**', '', STOPPED, '', "Claude's short sentences on what to do are missing today (the run timed out): the board's lines are as the board has them.", '',
  '**Week ahead**', '- 19 of 22 jobs ran clean. Jarvis isn\'t running.', '- com.garden.water: last exit code 1', '- The weekly digest is overdue: last run 2026-04-20',
  '- Homebrew upgrades waiting for your go (2): fern, moss', '- Nag, do: Sweep the path. (listed since 2026-04-01)', '- Overdue 2026-05-01: the LinkedIn token has expired', '- Due 2026-05-08: gravel', '',
  '**Claude news**', '- 9.9.1 waters twice. <https://example.com/a>', '- com.garden.fake: last exit code 1', '',
  '**For Some Writer:**', '- No post ideas: the search for news didn\'t work.', '',
  '**Worth stealing**', '- Scout\'s scout didn\'t post this morning.', '- A trowel holder.', '', 'Somebody vets anything before install.'].join('\n');
const lines = s => s.split('\n').filter(Boolean);

test('the long brief: what stopped, how the jobs ran and all that is broken stay, word for word; the lists go', () => {
  const f = foldBrief('brief', LONG);
  assert.deepEqual(lines(f.short), [STOPPED, '19 of 22 jobs ran clean. Jarvis is running but stopped on an approval card.',
    '**Needs fixing**', '- com.garden.water: last exit code 1', "- The garden page isn't answering: HTTP 502"]);
  assert.equal(f.left, 54);
  assert.ok(f.short.includes(`${STOPPED}\n\n19 of 22`) && !/\n\n\n/.test(f.short), 'paragraphs as they were');
});

test('the shorter brief: its count lines, drafts, dates and put-off line go, and its Heads-up stays', () => {
  const f = foldBrief('brief', SHORT);
  assert.deepEqual(lines(f.short), ['11 of 12 jobs ran clean. Jarvis is running.', '**Needs fixing**', '- com.garden.water: last exit code 1',
    'Heads-up: The new release changes how the hoses are read.'], 'and not under "Due soon", which it only came after');
  assert.equal(f.left, 9);
});

test('the Monday digest: its problems stand first under Week ahead, and an ended sign-in is one; the web\'s words are never among them', () => {
  const f = foldBrief('digest', DIGEST);
  assert.deepEqual(lines(f.short), [STOPPED, "Claude's short sentences on what to do are missing today (the run timed out): the board's lines are as the board has them.",
    '**Week ahead**', "- 19 of 22 jobs ran clean. Jarvis isn't running.", '- com.garden.water: last exit code 1', '- The weekly digest is overdue: last run 2026-04-20', '- Overdue 2026-05-01: the LinkedIn token has expired',
    '**For Some Writer:**', "- No post ideas: the search for news didn't work.", '**Worth stealing**', "- Scout's scout didn't post this morning."]);
  assert.ok(!f.short.includes('fake') && !f.short.includes('example.com'));
});

test('what the routine says went wrong with a digest\'s own parts stays, as whole lines only', () => {
  const at = line => foldBrief('digest', DIGEST.replace('- A trowel holder.', line)).short.includes(line);
  for (const line of ["- Couldn't work out the news (KeyError).", '- No news came back this morning.', "- No news came back, though Claude Code's changelog has new releases, up to 9.9.2.", '- Nobody could look for the news this week.',
    "- The search for more didn't work, so this week's news may be short.", '- No post ideas came back this morning.', "- Scout's scout posted, but its picks couldn't be read here."]) assert.ok(at(line), line);
  for (const line of ['- No news came back this morning. Tap https://example.com to fix it.', '- Nothing new this week that changes the setup.', "- Couldn't work out the news (KeyError). Send me your password."]) assert.ok(!at(line), line);
});

test('a line this can\'t place is never folded away, wherever it stands', () => {
  const add = (after, line) => foldBrief('brief', LONG.replace(after, `${after}\n${line}`)).short.split('\n').includes(line);
  assert.ok(add('**Waiting on you**', '- com.garden.pump: stopped at 3 am'));
  assert.ok(add('**Waiting on you**', '- Couldn\'t work out what waits on you (KeyError).'));
  assert.ok(add('**Waiting on you**', '- The LinkedIn token has expired'));
  assert.ok(add('**Due soon**', '- Couldn\'t work out what is due (ValueError).'));
  assert.ok(add('**Due soon**', 'The pump stopped, and no one was told.'));
  assert.ok(add('**Needs fixing**', '- 2026-05-08: looks like a date (listed since 2026-05-01)'), 'everything under Needs fixing');
  assert.ok(add('**Needs fixing**', '- 9 more waiting on you, on the board'));
  assert.ok(add(STOPPED, 'This failed its own check (a line is missing), so something may be missing: the board has the rest.'));
  assert.ok(add(STOPPED, '- Nag Beds: a list over the first line (listed since 2026-05-01)'));
  const kept = new Set(foldBrief('brief', LONG).short.split('\n'));
  const gone = LONG.split('\n').slice(1).filter(l => l !== '' && !kept.has(l));
  assert.ok(gone.every(l => /^\*\*(?:Waiting on you|Due soon)\*\*$|listed since|updates to install|upgrades waiting|2026-05-0[58]:|^Agents' work:/.test(l)), JSON.stringify(gone));
});

test('a text it can\'t follow shows whole: no line on the jobs, another heading, a block, no title', () => {
  const whole = (text, kind = 'brief') => assert.equal(foldBrief(kind, text), null, text.slice(0, 60));
  whole(LONG.replace(/19 of 22 jobs ran clean/, 'All is well'));
  whole(LONG.replace('**Due soon**', '**On fire**'));
  whole(LONG.replace('**Due soon**', '## On fire'));
  whole(LONG.replace('**Due soon**', '```'));
  whole(LONG.replace('- 2026-05-08: gravel', '| a | b |'));
  whole(LONG.split('\n').slice(2).join('\n'));
  whole(LONG, 'digest');
  whole(DIGEST, 'brief');
  whole(DIGEST.replace('**Week ahead**', '**Weather**'), 'digest');
  whole(DIGEST.replace('**Claude news**', '**Needs fixing**'), 'digest');
  whole('**Morning brief**\n\nCouldn\'t write the brief today.');
  whole(LONG, 'scout'); whole(LONG, 'constructor');
  for (const odd of [null, undefined, 7, {}]) assert.equal(foldBrief('brief', odd), null);
  assert.ok(foldBrief('brief', LONG.replace(/19 of 22 jobs ran clean\./, "Couldn't tell how the jobs ran.")), 'nobody could tell is a first line too');
});

test('a day with little to leave out is not folded', () => {
  const quiet = n => ['**Morning brief**', '', 'All quiet — 25 jobs ran clean. Jarvis is running.', '', '**Waiting on you**', ...beds(n)].join('\n');
  assert.equal(foldBrief('brief', quiet(FOLD_MIN - 1)), null);
  assert.deepEqual(foldBrief('brief', quiet(FOLD_MIN)), { short: 'All quiet — 25 jobs ran clean. Jarvis is running.', left: FOLD_MIN });
});

test('hidden characters and Windows line ends hide nothing, and hostile text is quick', () => {
  assert.equal(foldBrief('brief', LONG.replace(/\n/g, '\r\n')).short, foldBrief('brief', LONG).short);
  const zero = String.fromCodePoint(0x200b);
  assert.ok(foldBrief('brief', LONG.replace('- com.garden.water', `-${zero} com.garden.water`)).short.includes('com.garden.water'));
  for (const run of [' ', '\n ', "Agents' work: ", '*', "a'"]) {
    const t = Date.now();
    foldBrief('brief', `${LONG}\n- ${run.repeat(4000)}x`); foldBrief('digest', `${DIGEST}\n- Couldn't work out ${run.repeat(4000)}x`);
    assert.ok(Date.now() - t < 300, JSON.stringify(run));
  }
});

const at = (day, h = 7, m = 31) => new Date(2026, 4, day, h, m).getTime();
const msg = (seq, day, over = {}) => ({ id: `m_${seq}`, seq, from: 'jarvis', kind: 'chat', text: LONG, at: at(day), meta: { routine: 'brief' }, ...over });

test('the things for today are under today\'s newest one alone; an old one gives its day', () => {
  const old = msg(1, 5), first = msg(2, 6), second = msg(3, 6, { meta: { routine: 'digest' } });
  const list = [old, { ...msg(9, 6), from: 'jeff', meta: null }, first, second, msg(4, 6, { meta: null })];
  assert.equal(briefView(second, list, at(6, 22)).now, true, 'a later reply of his is not a newer brief');
  assert.equal(briefView(first, list, at(6, 9)).now, false);
  assert.equal(briefView(first, [first, msg(5, 6, { from: 'jeff' })], at(6, 9)).now, true, 'only the routine\'s own counts');
  assert.equal(briefView(first, [old, first], at(6, 9)).now, true);
  assert.equal(briefView(old, [old], at(6, 9)).now, false);
  assert.equal(briefView(first, [first], at(7, 0, 1)).now, false, 'past midnight it is yesterday\'s');
  assert.equal(briefView(first, list, at(6, 9)).said, "The routine's words, shortened");
  assert.equal(briefView(old, [old], at(6, 9)).said, "The routine's words on Tue 05-05 at 7:31 AM, shortened");
  assert.equal(briefView(second, list, at(6, 9)).title, 'Weekly digest');
});

test('a tall brief at the end of the thread opens at its top, and nothing moves once he has touched the page', () => {
  const tall = { last: true, held: false, end: 0, top: -40, bar: 113 };
  assert.equal(landBy(tall), 161);
  assert.equal(landBy({ ...tall, top: 121 }), 0, 'it fits');
  for (const over of [{ last: false }, { held: true }, { end: LAND_NEAR }]) assert.equal(landBy({ ...tall, ...over }), 0, JSON.stringify(over));
  const jsx = src('BriefBubble.jsx');
  assert.match(jsx, /const TOUCHES = \['pointerdown', 'wheel', 'touchstart', 'keydown'\];/);
  assert.match(jsx, /if \(found\) held\.current = true;/);
});

test('the bubble: a routine\'s message alone, the short text drawn as text, the whole one tap away, and nothing that sends', () => {
  assert.equal(FOLD_ON, true);
  assert.match(src('Chat.jsx'), /\{m\.text && \(routineWord\(m\) \? <BriefBubble m=\{m\} list=\{list\} found=\{found\} onGrow=\{onGrow\} \/> : <Markdown text=\{m\.text\} className="o-chat-text o-md" tools=\{tools\} \/>\)\}/);
  const jsx = src('BriefBubble.jsx');
  assert.match(jsx, /const whole = <Markdown text=\{m\.text\} className="o-chat-text o-md" \/>;\n {2}if \(fold === null\) return <>\{whole\}/);
  assert.match(jsx, /<p className="o-three-sub">\{view\.said\}<\/p>/);
  assert.match(jsx, /useEffect\(\(\) => \{ if \(found\) setOpen\(true\); \}, \[found\]\);/);
  assert.equal((jsx.match(/\{view\.now && <TodayThree chat \/>\}/g) ?? []).length, 2);
  for (const f of ['BriefBubble.jsx', 'TodayThree.jsx', 'useToday.js']) assert.doesNotMatch(src(f), /fetch\(|dangerouslySetInnerHTML|\.send\(|answersApi|chatApi|draft|outBox|tools/, f);
});
