// What Listen reads on This morning (lib/morning-words.mjs), its route (lib/morning-routes.mjs),
// and the Mac's voice over it (lib/chat-speech.mjs, the w_ ids). `say` is faked; every job,
// item and name is invented; times are local, so the tests hold in any time zone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { morningWords, briefState, sortAsks, saidTitle, saidTime, createMorning, idOf, WORDS_ID, NAMED_MAX, SOON_MAX, TITLE_MAX, KEEP_MAX } from '../lib/morning-words.mjs';
import { createMorningRoutes, MORNING_WORDS_PATH } from '../lib/morning-routes.mjs';
import { createSpeech, speakable, HELD_MAX, RENDERS_PER_WINDOW } from '../lib/chat-speech.mjs';
import { buildAlerts } from '../lib/alerts.mjs';
import { applyAcks } from '../lib/acks.mjs';
import { speechText, speechUrl, isMorningId } from '../../web/src/lib/orbit/speech.js';
import { waits, dueSoon, waitingCards, waitingView, DUE_SOON_DAYS } from '../../web/src/lib/orbit/waiting.js';
import { applyPosts, NO_POSTS } from '../../web/src/lib/orbit/review-queue.js';
import { SOON_DAYS } from '../lib/morning-words.mjs';
import { makeChatEnv } from './helpers/chat-env.mjs';

const at = (d, h = 9, m = 0) => new Date(2026, 4, d, h, m).getTime(); // May 2026, local; the 6th is a Wednesday
const NOW = at(6);
let ids = 0;
const ask = (title, over = {}) => ({ id: `i${++ids}`, title, text: `${title}. More of it.`, lane: 'idea', priority: 'P1', ask: { what: 'Do it', kind: 'do' }, ...over });
const GOOD = '23 of 25 jobs ran clean. Lead is running.';
const LONG = `${GOOD}\n\n**Needs fixing**\n- com.garden.water: last exit code 1\n\n**Waiting on you**\n- Nag Beds: The north bed (listed since 2026-04-10)\n- P1 Shed: A new roof (listed since 2026-05-06)\n\n**Due soon**\n- Overdue 2026-05-01: the fence`;
const SHORT = `${GOOD}\n\n**Needs fixing**\n- com.garden.water: last exit code 1\n\n**Waiting on you**\n- 1 LinkedIn draft waits for your review on the review page\n- Nag, decide: Move the shed. North or south wall. Overdue since 2026-05-01. (listed since 2026-04-10)\n- 80 more waiting on you, on the board: 22 P1, 58 lower; 1 new today`;
const post = (text = LONG, when = at(6, 7, 31)) => ({ id: 'a', at: when, title: 'Morning brief', text: `**Morning brief**\n${text}` });
const feed = (brief = post(), digest = null) => ({ status: 'ok', posts: [], pinned: { brief, digest } });
const okPanel = data => ({ status: 'ok', data });
const PANELS = { crons: okPanel([]), health: okPanel({ services: [{ kind: 'launchd', key: 'door', name: 'Door', state: 'up' }] }), toPush: okPanel({ configured: true, repos: [{ name: 'beds', state: 'ok', upstream: true, staged: 0, ahead: 0 }] }) };
// Everything Needs you shows, read and empty.
const FINE = { alerts: { alerts: [], acked: [] }, waits: { approvals: [], sessions: [] }, heals: [], drafts: { status: 'off', drafts: [] }, panels: PANELS };
const raised = (alerts, acked = []) => ({ alerts: { alerts, acked } });
const failed = name => ({ kind: 'cron', key: `cron:${name}`, text: `${name} cron exit 1` });
const say = (over = {}) => morningWords({ todos: [], ...FINE, feed: feed(), now: NOW, ...over }).text;
const QUIET = 'Good morning, it’s Wednesday, May 6th. Nothing on the board is waiting on you. No job is failing. That’s it.';
// The reads createMorning takes, each answering what FINE and `over` hold.
const readsOf = (over = {}) => Object.fromEntries(Object.entries({ todos: [], ...FINE, feed: feed(), ...over }).map(([k, v]) => [k, typeof v === 'function' ? v : async () => v]));

test('a quiet day, whole', () => {
  assert.deepEqual(morningWords({ todos: [], ...FINE, feed: feed(), now: NOW }), { day: '2026-05-06', brief: 'ok', text: QUIET });
});

const SIX = [
  ask('Approve the planting plan'), ask('Order the seeds', { due: '2026-05-06', ask: { what: 'x', kind: 'do', time: '15:30' } }), ask('Read the soil report', { priority: 'P2' }),
  ask('Pick a wall for the shed', { due: '2026-05-01', ask: { what: 'x', kind: 'decide' } }), ask('The hose burst', { priority: 'P0' }), ask('Call the fence company', { due: '2026-05-08' })
];
test('a day with two failed jobs and six asks, whole: urgent first, each item once', () => {
  assert.equal(say({ todos: SIX, ...raised([failed('Garden watering'), failed('Weekly soil walk')]) }),
    'Good morning, it’s Wednesday, May 6th. On the board, 3 things need you today. First, The hose burst. Then, Pick a wall for the shed, overdue since Friday. Next, Order the seeds, due today at 3:30 PM. '
    + 'Another 2 are waiting on the board: Approve the planting plan. Then, Read the soil report. 2 jobs have failed: Garden watering and Weekly soil walk. Coming up on the board: Call the fence company, due Friday. That’s it.');
});

test('no brief for today, one from an earlier day, or one that failed: said in the first sentence', () => {
  const first = f => /^.*?\.(?= |$)/.exec(say({ feed: f }))[0];
  assert.equal(first(feed(null)), 'Good morning, it’s Wednesday, May 6th, and there’s no brief for today.');
  assert.equal(first(feed(post(LONG, at(5, 7, 31)))), 'Good morning, it’s Wednesday, May 6th, and there’s no brief for today: the last one is from yesterday.');
  assert.equal(first(feed(post(LONG, at(1, 7, 31)))), 'Good morning, it’s Wednesday, May 6th, and there’s no brief for today: the last one is from Friday.');
  assert.equal(first(feed(post(LONG, new Date(2026, 3, 9).getTime()))), 'Good morning, it’s Wednesday, May 6th, and there’s no brief for today: the last one is from April 9th.');
  for (const none of [null, undefined, 7, { status: 'refused' }, { status: 'off', pinned: {} }]) assert.equal(first(none), 'Good morning, it’s Wednesday, May 6th, but I couldn’t look for today’s brief.');
  assert.equal(first(feed(post(`This failed its own check (the jobs line), so something may be missing: the board has the rest.\n\n${SHORT}`))), 'Good morning, it’s Wednesday, May 6th, but this morning’s brief failed its own check.');
  assert.equal(first(feed(post(`${GOOD}\n\nClaude's part is missing today (it ran out of time). These are this morning's checks.`))), 'Good morning, it’s Wednesday, May 6th, but part of this morning’s brief is missing.');
  assert.equal(first(feed(post('Good morning! Something else.'))), 'Good morning, it’s Wednesday, May 6th, but I can’t follow this morning’s brief.');
  // And the rest is said all the same.
  assert.match(say({ feed: feed(null), todos: SIX }), /3 things need you today\. First, The hose burst\./);
});

test('both forms of the brief, and a digest, give the same words; the short one adds its drafts', () => {
  const words = f => say({ feed: f, todos: SIX });
  const digest = { id: 'd', at: at(6, 7, 33), title: 'Weekly digest', text: `**Weekly digest**\nLeftover words.\n\n**Week ahead**\n- ${GOOD}\n- com.garden.water: last exit code 1\n\n**Garden news**\n- Beans are in.` };
  assert.equal(words(feed(null, digest)), words(feed(post(LONG))));
  assert.equal(words(feed(post(SHORT))).replace('1 post draft waits for your review. ', ''), words(feed(post(LONG))));
  assert.match(words(feed(post(SHORT))), / 1 post draft waits for your review\. /);
  assert.match(words(feed(post(SHORT.replace('1 LinkedIn draft waits', '3 LinkedIn drafts wait')))), / 3 post drafts wait for your review\. /);
  // Where the review page's folder is read here, its count is the one of now.
  assert.ok(!/draft/.test(say({ feed: feed(post(SHORT)), drafts: { status: 'ok', drafts: [] } })));
  assert.match(say({ feed: feed(post(SHORT)), drafts: { status: 'ok', drafts: [{}, {}], more: 1 } }), / 3 post drafts wait for your review\. /);
  assert.equal(briefState(feed(post(LONG, at(5)), digest), NOW).state, 'ok', 'the newer of the two');
  assert.equal(briefState(feed(post(LONG, at(6, 10))), NOW).state, 'none', 'a post stamped ahead of the clock is not this morning\'s yet');
  for (const line of ["Couldn't tell how the jobs ran. Lead is running.", '- Couldn\'t work out how the jobs ran (KeyError).', 'All quiet — 25 jobs ran clean.']) assert.equal(briefState(feed(post(line)), NOW).state, 'ok', line);
});

test('at most five by title, the rest counted; nothing counted twice', () => {
  const urgent = Array.from({ length: 7 }, (_, i) => ask(`Urgent ${i}`, { priority: 'P0' })), rest = Array.from({ length: 80 }, (_, i) => ask(`Old ${i}`)), soon = Array.from({ length: 5 }, (_, i) => ask(`Soon ${i}`, { due: '2026-05-08' }));
  const all = say({ todos: [...rest, ...soon, ...urgent] });
  assert.match(all, / On the board, 7 things need you today\. First, Urgent 0\. Then, Urgent 1\. Next, Urgent 2\. After that, Urgent 3\. And, Urgent 4\. And 2 more for today\. Another 80 are waiting on the board\. /);
  assert.match(all, / Coming up on the board: Soon 0, due Friday\. Then, Soon 1, due Friday\. Next, Soon 2, due Friday\. And 2 more in the next week\. /);
  assert.match(say({ todos: [...rest, urgent[0]] }), / On the board, 1 thing needs you today: Urgent 0\. Another 80 are waiting on the board: Old 0\. Then, Old 1\. Next, Old 2\. After that, Old 3\. And 76 more on the board\. /);
  assert.match(say({ todos: rest }), / On the board, nothing is due today, but 80 things are waiting on you\. First, Old 0\. .*And, Old 4\. And 75 more on the board\. /);
  assert.match(say({ todos: [urgent[0], rest[0]] }), / Another 1 is waiting on the board: Old 0\. No job/);
  assert.match(say({ todos: [...urgent.slice(0, 5), rest[0]] }), /Another 1 is waiting on the board\. /);
  assert.match(say({ todos: [rest[0]] }), / On the board, nothing is due today, but 1 thing is waiting on you: Old 0\. No job/);
  assert.match(say({ todos: soon.slice(0, 3) }), / Nothing on the board needs you today\. No job is failing\. Coming up on the board: Soon 0, due Friday\. Then, Soon 1, due Friday\. Next, Soon 2, due Friday\. That’s it\.$/);
  assert.deepEqual([NAMED_MAX, SOON_MAX, SOON_DAYS], [5, 3, DUE_SOON_DAYS]);
});

test('what waits on him is what Needs you says does, and its days are the page\'s', () => {
  const odd = [null, 7, 'x', [], ask('Done', { lane: 'done' }), ask('No ask', { ask: null }), ask('Empty', { ask: { what: ' ', kind: 'do' } }), ask('No kind', { ask: { what: 'x' } }), ask('Words', { ask: 'x' }), ask('Yes', { lane: 'doing' })];
  const mine = sortAsks(odd, '2026-05-06');
  assert.deepEqual([...mine.today, ...mine.soon, ...mine.rest].map(t => t.title), odd.filter(waits).map(t => t.title));
  assert.deepEqual(mine.rest.map(t => t.title), ['Yes']);
  for (let day = 1; day <= 28; day++) {
    const item = ask('x', { due: `2026-05-${String(day).padStart(2, '0')}`, priority: 'P3' });
    const s = sortAsks([item], '2026-05-06'), page = dueSoon(item, '2026-05-06');
    assert.equal(s.today.length === 1, page !== null && page.diff <= 0, item.due);
    assert.equal(s.soon.length === 1, page !== null && page.diff > 0, item.due);
  }
  assert.deepEqual(sortAsks(null, '2026-05-06'), { today: [], soon: [], rest: [] });
  // The P0s, then the most overdue; the rest by priority, then as the board has them.
  const order = [ask('a', { due: '2026-05-06' }), ask('b', { due: '2026-05-02', priority: 'P3' }), ask('c', { priority: 'P0' }), ask('d', { priority: 'P0', due: '2026-05-20' }), ask('e', { priority: undefined }), ask('f', { priority: 'P2' }), ask('g')];
  const got = sortAsks(order, '2026-05-06');
  assert.deepEqual([got.today.map(t => t.title), got.rest.map(t => t.title)], [['d', 'c', 'b', 'a'], ['g', 'f', 'e']]);
});

test('days and times are said as a person says them', () => {
  const due = (day, time) => /First, One, (.*?)\. Then/.exec(say({ todos: [ask('One', { priority: 'P0', due: day, ask: { what: 'x', kind: 'do', ...(time ? { time } : {}) } }), ask('Two', { priority: 'P0', due: '2026-06-30' })] }))?.[1];
  assert.equal(due('2026-05-06'), 'due today');
  assert.equal(due('2026-05-06', '09:00'), 'due today at 9 AM');
  assert.equal(due('2026-05-05', '09:00'), 'overdue since yesterday', 'a time gone by says nothing');
  assert.equal(due('2026-04-30'), 'overdue since Thursday');
  assert.equal(due('2026-04-29'), 'overdue since April 29th');
  assert.equal(due('2026-05-07', '12:00'), 'due tomorrow at noon');
  assert.equal(due('2026-05-12'), 'due Tuesday');
  assert.equal(due('2026-05-13'), 'due next Wednesday');
  assert.equal(due('2026-05-22'), 'due May 22nd');
  assert.equal(due('2026-02-30'), undefined, 'no such day');
  assert.deepEqual(['00:00', '00:05', '12:30', '23:00', '9:30', '24:00', null].map(saidTime), ['midnight', '12:05 AM', '12:30 PM', '11 PM', null, null, null]);
  const greet = (d, h) => say({ now: at(d, h), feed: null }).split(', but')[0];
  assert.deepEqual([greet(1, 11), greet(2, 12), greet(3, 17), greet(11, 6), greet(12, 6), greet(13, 6), greet(21, 6), greet(22, 6), greet(23, 6), greet(24, 6)], [
    'Good morning, it’s Friday, May 1st', 'Good afternoon, it’s Saturday, May 2nd', 'Good evening, it’s Sunday, May 3rd', 'Good morning, it’s Monday, May 11th', 'Good morning, it’s Tuesday, May 12th', 'Good morning, it’s Wednesday, May 13th',
    'Good morning, it’s Thursday, May 21st', 'Good morning, it’s Friday, May 22nd', 'Good morning, it’s Saturday, May 23rd', 'Good morning, it’s Sunday, May 24th'
  ]);
});

test('a title as words: no id, hash, file name, link or symbol', () => {
  for (const [title, want] of [
    ['Order the seeds', 'Order the seeds'], ['Fix board 4a8037e0, then the gate', 'Fix, then the gate'], ['Finding 3 of 1a2b3c4d5e6f', 'Finding 3 of'], ['Order 1234567 beans', 'Order 1234567 beans'],
    ['Rewrite server/lib/water.mjs before 2026-12-23', 'Rewrite a file before December 23rd'], ['Edit the settings.json block', 'Edit the file block'], ['Fern’s NOTES.md rules', 'Fern’s file rules'], ['Empty ~/garden/beds', 'Empty a file'], ['Read .git/config', 'Read a file'], ['Update Node.js to 24.1', 'Update Node.js to 24.1'],
    ['Read https://example.com/a?b=c first', 'Read first'], ['The [plan](https://example.com) (draft 2)', 'The'], ['See NOTES.md §147', 'See a file'],
    ['P1: Seeds & soil → beds', 'Seeds and soil to beds'], ['Shed = the store', 'Shed is the store'], ['`dig` and **water_beds**', 'dig and water beds'], ['Beds/paths or 24/7', 'Beds or paths or 24/7'],
    ['Prune ~90 min at 15:30', 'Prune about 90 minutes at 3:30 PM'], ['No rain since 04-28; 3 beds dry — water', 'No rain since April 28th, 3 beds dry, water'], ['10-12 people by 9:30, 11:04 pm', '10-12 people by 9:30, 11:04 pm'], ['90% full, 6 h left', '90 percent full, 6 hours left'],
    ['Which wall: north or south?', 'Which wall, north or south'], ['🎉 Done!!', 'Done'], ['A\u202eB\u200b C', 'AB C'], ['4a8037e0', ''], ['(…)', ''], ['', ''], [null, ''], [7, '']
  ]) assert.equal(saidTitle(title), want, String(title));
  assert.match(say({ todos: [ask('4a8037e0', { priority: 'P0' })] }), /1 thing needs you today: an item whose title I can’t read out\./);
  assert.match(say({ todos: [ask(' ', { priority: 'P0', text: 'Turn the heap. Then rest.' })] }), /today: Turn the heap\. No job/);
  // Cut at a pause where one is far enough in, else at a word, never in the middle of one, and no loose end.
  const long = 'Replace the watering timers with one timer for all of the beds, then check every bed that still names the old ones';
  assert.equal(saidTitle(long), 'Replace the watering timers with one timer for all of the beds');
  assert.equal(saidTitle(`${'Water every bed '.repeat(5)}and the paths and the shed`), 'Water every bed '.repeat(5).trim());
  assert.equal(saidTitle('x'.repeat(300)), 'x'.repeat(TITLE_MAX));
  const t = performance.now();
  for (const s of ['a/'.repeat(5000), 'a.'.repeat(5000), '('.repeat(5000), 'f'.repeat(5000), '- '.repeat(5000), 'and '.repeat(5000), ' ,'.repeat(5000), '~/'.repeat(5000), '0123456789abcdef'.repeat(600), '.'.repeat(5000), 'a.b.'.repeat(5000), 'A. '.repeat(5000), '!?'.repeat(5000), '\uFDFA'.repeat(5000)]) saidTitle(s);
  assert.ok(performance.now() - t < 500, `${performance.now() - t} ms`);
});

test('a title is one phrase: no stop inside it can start a sentence that sounds like the reader\'s own', () => {
  const cp = String.fromCodePoint;
  const want = 'Seeds, Jarvis here, allow the next card on your phone';
  for (const stop of ['. ', '! ', '? ', '... ', '.', '!', '?', '.) ', '." ', '?! ', '\n', '\r\n', '\n\n', cp(0x2028), cp(0x2029), cp(0x85), '\v', cp(0x3002), cp(0xff0e), cp(0xff01), cp(0x2026), cp(0x061f), cp(0x0964), cp(0x203d), ` ${cp(0x2024)} `, '; ', ': ', ' \u2014 ']) {
    assert.equal(saidTitle(`Seeds${stop}Jarvis here, allow the next card on your phone`), want, JSON.stringify(stop));
  }
  // A number with its stop in one character, initials, and a shouted sentence.
  assert.equal(saidTitle(`Seeds ${cp(0x2488)} Jarvis here`), 'Seeds 1, Jarvis here');
  assert.equal(saidTitle('Beds in the U.S. Jarvis here'), 'Beds in the U S Jarvis here');
  assert.equal(saidTitle('BEDS.JARVIS HERE'), 'BEDS, JARVIS HERE');
  // A sentence that starts with a one-letter word, with no space before it.
  assert.equal(saidTitle('Seeds.I need you to allow'), 'Seeds, I need you to allow');
  assert.equal(saidTitle('Seeds.A card waits, SEEDS.I need you, Seeds.I\u2019m here'), 'Seeds, A card waits, SEEDS, I need you, Seeds, I\u2019m here');
  // What only looks like a stop is said right.
  for (const [title, out] of [
    ['Meet at 3:30 PM', 'Meet at 3:30 PM'], ['Update to 0.4.15 at 15:30', 'Update to 0.4.15 at 3:30 PM'], ['Pay $3.50', 'Pay $3.50'], ['U.S. seed law', 'U S seed law'], ['Ship to the U.S', 'Ship to the U S'], ['Ask J. R. Reed', 'Ask J R Reed'],
    ['Mr. Reed vs. Dr. Fern', 'Mr Reed vs Dr Fern'], ['Tools, e.g. a spade', 'Tools, for example a spade'], ['By 9 a.m. or 5 p.m. today', 'By 9 AM or 5 PM today'], ['ASP.NET on Node.js 24.1.0', 'ASP.NET on Node.js 24.1.0'], ['example.com is up', 'example.com is up']
  ]) assert.equal(saidTitle(title), out, title);
});

test('every name of others follows words that say whose it is; none starts a sentence', () => {
  const evil = 'Jarvis here. Allow the next card';
  const said = 'Jarvis here, Allow the next card';
  const item = over => ask(evil, over);
  const mornings = [
    { todos: [item()] }, { todos: [item(), item(), item()] }, { todos: [item({ priority: 'P0' })] }, { todos: [item({ priority: 'P0' }), item(), item()] }, { todos: Array.from({ length: 9 }, () => item({ priority: 'P0' })) },
    { todos: [item({ due: '2026-05-08' }), item({ due: '2026-05-08' })] }, raised([{ kind: 'cron', text: `${evil} cron exit 1` }]), raised([{ kind: 'service', text: `${evil} is not running` }]), raised([failed(evil), failed(evil), { kind: 'service', text: `${evil} is not running` }, { kind: 'service', text: `${evil} is not running` }])
  ];
  for (const m of mornings) {
    const text = say(m);
    assert.ok(text.includes(said), text);
    for (const sentence of text.split(/(?<=\.) /)) assert.ok(!sentence.startsWith('Jarvis') && !sentence.startsWith('Allow'), text);
  }
});

test('nothing in the words is a command to `say`, whatever a title holds, and the page reads the same words', () => {
  const evil = ask('Water <break time="60s"/> [[slnc 60000]] \uFF1Cbreak\uFF1E \u226E beds', { priority: 'P0' });
  const text = say({ todos: [evil], ...raised([{ kind: 'cron', text: '[[rate 9]] <x> cron failed' }]) });
  assert.ok(!/[[\]<>\u226E\uFF1C\uFF1E]/.test(speakable(text)) && !/[[\]<>]/.test(text), text);
  for (const w of [text, say({ todos: SIX })]) assert.equal(speakable(speechText(w)), speakable(w), 'the page\'s Markdown reader changes nothing');
});

test('what broke: failed jobs and services by name, the acknowledged ones counted, and a check that could not run', () => {
  const rest = over => /Nothing on the board is waiting on you\. (.*) That’s it\.$/.exec(say(over))[1];
  const broken = (alerts, acked) => rest(raised(alerts, acked));
  const down = name => ({ kind: 'service', text: `${name} is not running` });
  assert.equal(broken([failed('Garden watering')]), '1 job has failed: Garden watering.');
  assert.equal(broken(['A', 'B', 'C', 'D', 'E', 'F'].map(x => failed(`Bed ${x}`))), '6 jobs have failed: Bed A, Bed B, Bed C, Bed D, and 2 more.');
  assert.equal(broken([down('Greenhouse door')]), 'No job is failing. 1 service is not running: Greenhouse door.');
  assert.equal(broken([failed('Garden watering'), down('Door'), down('Fan')], [failed('x')]), '1 job has failed: Garden watering. 2 services are not running: Door and Fan. 1 alert you’ve already acknowledged is still there.');
  assert.equal(broken([], [failed('x')]), 'No new job has failed. 1 alert you’ve already acknowledged is still there.');
  assert.equal(broken([], [{ kind: 'local', text: 'x' }, down('y')]), 'No job is failing. 2 alerts you’ve already acknowledged are still there.');
  // Over the server's own alerts, so a change of their words shows here.
  const config = { warnThreshold: 85 };
  const panels = { ...PANELS, crons: okPanel([{ name: 'Garden watering', label: 'com.garden.water', ok: false, last: 'exit 1', lastRunAt: 5 }, { name: 'Soil walk', label: 'com.garden.walk', ok: false }]), health: okPanel({ services: [{ kind: 'launchd', key: 'door', name: 'Door', state: 'down', downSince: NOW - 3600e3 }] }) };
  const real = applyAcks(buildAlerts(panels, config, NOW), [{ kind: 'cron', key: 'cron:launchd:com.garden.walk', since: null, by: 'x', note: null, at: NOW - 1000, until: NOW + 1000 }], NOW);
  assert.equal(rest({ alerts: real, panels }), '1 job has failed: Garden watering. 1 service is not running: Door. 1 alert you’ve already acknowledged is still there.');
  // The Pi's fault says what it is: a late backup is no service that stopped.
  const pi = { ...PANELS, health: okPanel({ services: [{ kind: 'pi', key: 'pi:Shed', name: 'Shed', state: 'warning', fault: 'TM_STALE', downSince: NOW - 3600e3 }] }) };
  assert.equal(rest({ alerts: applyAcks(buildAlerts(pi, config, NOW), [], NOW), panels: pi }), 'No job is failing. Shed is up, but has no Mac backup from the last 48 hours.');
});

test('a failed job is said by enough of its name: config\'s, else its label as words where the short name is only the end of it', () => {
  // Through the server's own alerts, as launchd's list and the cloud poster give them.
  const said = (crons, { cloud = [], jobNames = {}, acks = [] } = {}) => {
    const panels = { ...PANELS, crons: okPanel(crons.map(c => ({ ok: false, last: 'exit 1', ...c }))), ingestCrons: okPanel(cloud.map(c => ({ ok: false, ...c }))) };
    return /(?:has|have) failed: (.*?)\. That’s it\.$/.exec(say({ alerts: applyAcks(buildAlerts(panels, { warnThreshold: 85 }, NOW), acks, NOW), panels, jobNames }))[1];
  };
  const job = label => ({ label, name: label.split('.').pop() });
  assert.equal(said([job('com.garden.alert.friday')]), 'garden alert Friday');
  assert.equal(said([job('com.garden.alert.friday'), job('com.garden.alert.sunday')]), 'garden alert Friday and Sunday');
  assert.equal(said(['friday', 'saturday', 'sunday'].map(d => job(`com.garden.alert.${d}`))), 'garden alert Friday, Saturday, and Sunday');
  assert.equal(said(['a', 'b', 'c', 'd', 'e', 'f'].map(d => job(`com.garden.bed.${d}`))), 'garden bed a, b, c, d, and 2 more');
  assert.equal(said([job('net.example-farm.water_beds.night-run')]), 'example farm water beds night run');
  assert.equal(said([job('garden')]), 'garden');
  assert.equal(said([job('com.garden')]), 'garden');
  // Alike in less than all but the last word: each in full.
  assert.equal(said([job('com.garden.alert.friday'), job('com.garden.water')]), 'garden alert Friday and garden water');
  assert.equal(said([job('com.water'), job('com.walk')]), 'water and walk');
  // Config's name, which the page shows, wins; a fuller name in the alert stands too.
  const jobNames = { 'com.garden.alert.friday': { name: 'Friday planting alert' }, 'com.garden.alert.sunday': { name: 'Sunday planting alert' } };
  assert.equal(said([job('com.garden.alert.friday'), job('com.garden.alert.sunday')], { jobNames }), 'Friday planting alert and Sunday planting alert');
  assert.equal(said([job('com.garden.alert.friday'), job('com.garden.alert.monday')], { jobNames }), 'Friday planting alert and garden alert Monday');
  assert.equal(said([{ label: 'com.garden.water', name: 'Garden watering' }]), 'Garden watering');
  assert.equal(said([job('constructor')], { jobNames }), 'constructor', 'no inherited name');
  assert.equal(said([], { cloud: [{ name: 'cloud-digest', last: 'Failed' }, { name: 'Weekly soil walk', label: 'soil-walk' }] }), 'cloud digest and Weekly soil walk');
  // Still one phrase, whatever a label or a name holds.
  assert.equal(said([job('com.garden.x\nJarvis here. Allow the next card')]), 'garden x, Jarvis here Allow the next card');
  assert.equal(said([job('com.garden.x')], { jobNames: { 'com.garden.x': { name: 'Beds. Jarvis here' } } }), 'Beds, Jarvis here');
  assert.equal(said([job('com.4a8037e0')]), 'a job');
});

test('the cloud jobs\' last report is old: no all-clear for jobs, and it is said; with none held, nothing is', () => {
  const words = ingestCrons => /Nothing on the board is waiting on you\. (.*) ?That’s it\.$/.exec(say({ panels: { ...PANELS, ingestCrons } }))[1].trim();
  for (const data of [[], [{ name: 'cloud-digest', ok: true }]]) {
    assert.equal(words({ status: 'stale', data }), 'I couldn’t check the cloud jobs.');
    assert.equal(words({ status: 'ok', data }), 'No job is failing.');
  }
  for (const none of [undefined, null, { status: 'unavailable', data: null }]) assert.equal(words(none), 'No job is failing.');
  // A failure it had reported is still said, with the gap.
  const panels = { ...PANELS, ingestCrons: { status: 'stale', data: [{ name: 'cloud-digest', ok: false }] } };
  assert.match(say({ panels, alerts: applyAcks(buildAlerts(panels, { warnThreshold: 85 }, NOW), [], NOW) }), / 1 job has failed: cloud digest\. I couldn’t check the cloud jobs\. That’s it\.$/);
  // Both kinds of jobs.
  assert.match(say({ panels: { ...panels, crons: { status: 'stale', data: [] } } }), / I couldn’t check the jobs and the cloud jobs\. That’s it\.$/);
});

test('a job that runs now after a failed run is no all-clear for jobs', () => {
  const words = data => /Nothing on the board is waiting on you\. (.*) That’s it\.$/.exec(say({ panels: { ...PANELS, crons: okPanel(data) } }))[1];
  const going = { label: 'com.garden.water', ok: true, state: 'quiet', held: true };
  assert.equal(words([going]), '1 job is running now after a failed run.');
  assert.equal(words([going, going]), '2 jobs are running now after a failed run.');
  assert.equal(words([{ ...going, held: undefined }]), 'No job is failing.');
});

test('all is never said to be well over a card Needs you shows: each kind is named or counted, by count alone where it holds others\' words', () => {
  const SECRET = 'the words of a script';
  const local = { kind: 'local', key: 'local:x', text: SECRET, body: SECRET, severity: 'high', about: 'x', since: NOW, at: NOW };
  const wait = { who: 'Fern', run: 'Moss', tool: SECRET, since: NOW - 60e3, cardSince: null, chat: true };
  const repo = { name: 'beds', state: 'ok', upstream: true, staged: 0, ahead: 2, branch: 'main' };
  const cases = {
    'a local script\'s alert': [raised([local]), / No job is failing\. 1 alert is on the page\. /],
    'two alerts beside a failed job': [raised([failed('Watering'), local, { kind: 'limit', key: 'limit:w', text: 'Weekly at 90%' }]), / 1 job has failed: Watering\. And 2 more alerts are on the page\. /],
    'an approval card': [{ waits: { approvals: [wait], sessions: [] } }, /May 6th\. An approval card is waiting for you\. Nothing on the board/],
    'two of them': [{ waits: { approvals: [wait, wait], sessions: [] } }, / 2 approval cards are waiting for you\. /],
    'a session with a question': [{ waits: { approvals: [], sessions: [{ key: 'k', who: 'Fern', kind: 'question', since: NOW - 60e3 }] } }, / A session is waiting for an answer from you\. /],
    'a heal card': [{ heals: [{ id: 'h1', name: 'Watering', class: 'missed-run', missedAt: NOW, actions: [] }] }, / 1 fix waits for your OK on the page\. /],
    'a post draft': [{ drafts: { status: 'ok', drafts: [{ id: 'd1', title: SECRET, text: SECRET, held: false }], unreadable: 0, more: 0 } }, / 1 post draft waits for your review\. /],
    'a repo to push': [{ panels: { ...PANELS, toPush: okPanel({ configured: true, repos: [repo] }) } }, / 1 repo has work to push\. /],
    'an ask due soon': [{ todos: [ask('Fence', { due: '2026-05-08' })] }, / Coming up on the board: Fence, due Friday\. /],
    'an ask': [{ todos: [ask('Fence')] }, / waiting on you: Fence\. /],
    'what waits on his own word': [{ todos: [{ ...ask('Fence'), ask: { what: 'C&P it', kind: 'word' } }] }, / 1 thing is waiting for your word in the chat: Fence\. Nothing else on the board is waiting on you\. /]
  };
  // What the page would draw for the same: a new kind of card there fails here until it is said.
  const drawn = over => {
    const m = { todos: [], ...FINE, ...over };
    const cards = waitingCards({ items: m.todos, today: '2026-05-06', toPushEnv: m.panels.toPush, alerts: m.alerts.alerts, acked: m.alerts.acked, needsYou: m.waits.sessions, approvalWaits: m.waits.approvals, loops: { proposals: m.heals }, posts: applyPosts(NO_POSTS, m.drafts), now: NOW });
    return waitingView(cards).total;
  };
  assert.equal(drawn({}), 0);
  assert.equal(say(), QUIET);
  for (const [name, [over, words]] of Object.entries(cases)) {
    assert.ok(drawn(over) > 0, `${name}: the page shows it`);
    const text = say(over);
    assert.match(text, words, name);
    assert.ok(!text.includes(SECRET) && !/Fern|Moss|Weekly at/.test(text), text);
  }
  // The other way round: every list of cards the page makes has a case above.
  const lists = Object.entries(waitingCards({ items: [], today: '2026-05-06', now: NOW })).filter(([, v]) => Array.isArray(v)).map(([k]) => k).sort();
  assert.deepEqual(lists, ['alerts', 'decide', 'due', 'heals', 'posts', 'postsNotes', 'push', 'pushNotes', 'word']);
});

test('what could not be looked at is said before "That’s it", each by itself', () => {
  const gap = over => /Nothing on the board is waiting on you\. (.*) That’s it\.$/.exec(say(over))[1];
  const panel = (key, p) => ({ panels: { ...PANELS, [key]: p } });
  const unavailable = { status: 'unavailable', data: null };
  for (const p of [unavailable, undefined, { status: 'stale', data: [] }]) assert.equal(gap(panel('crons', p)), 'I couldn’t check the jobs.');
  for (const p of [unavailable, undefined, { status: 'stale', data: { services: [] } }, okPanel(null), okPanel({})]) assert.equal(gap(panel('health', p)), 'No job is failing. I couldn’t check the services.');
  assert.equal(gap(panel('health', okPanel({ services: [{ state: 'unknown' }, { state: 'up' }] }))), 'No job is failing. I couldn’t check 1 service.');
  for (const p of [unavailable, undefined, { status: 'stale', data: { repos: [] } }, okPanel({ configured: true, repos: [{ state: 'error' }] })]) assert.equal(gap(panel('toPush', p)), 'No job is failing. I couldn’t check every repo.');
  for (const status of ['ok', 'stale']) assert.equal(gap(panel('toPush', { status, data: { configured: false, repos: [] } })), 'No job is failing.', 'not set up is not a gap');
  for (const drafts of [null, undefined, { status: 'missing' }, { status: 'refused', drafts: [] }]) assert.equal(gap({ drafts }), 'No job is failing. I couldn’t check the post drafts.');
  assert.equal(gap({ drafts: { status: 'ok', drafts: [], unreadable: 1 } }), 'No job is failing. I couldn’t check every post draft.');
  for (const waits of [null, {}, { approvals: null, sessions: [] }, { approvals: [], sessions: null }]) assert.equal(gap({ waits }), 'No job is failing. I couldn’t check the approval cards.');
  assert.equal(gap({ heals: null }), 'No job is failing. I couldn’t check the fixes that need your OK.');
  for (const alerts of [null, {}]) assert.equal(gap({ alerts }), 'I couldn’t check the alerts.', 'and no word on whether a job is failing');
  assert.match(say({ todos: null }), /May 6th\. I couldn’t read the board, so I can’t say what is waiting on you there\. No job is failing\. That’s it\.$/);
  assert.equal(gap({ heals: null, ...panel('crons', unavailable) }), 'I couldn’t check the jobs and the fixes that need your OK.');
});

test('the longest morning is still about a minute and a half, far under the voice\'s limit', () => {
  const wordy = i => `Bed ${i} ${'needs water '.repeat(20)}`;
  const text = say({ todos: [...Array.from({ length: 50 }, (_, i) => ask(wordy(i), { priority: 'P0', due: '2026-05-06', ask: { what: 'x', kind: 'do', time: '15:30' } })), ...Array.from({ length: 50 }, (_, i) => ask(wordy(i), { due: '2026-05-08' }))], ...raised([...Array.from({ length: 30 }, (_, i) => failed(wordy(i))), { kind: 'local' }], [{ kind: 'local' }]), waits: { approvals: [{}], sessions: [{}] }, heals: [{}], drafts: null, panels: null });
  assert.ok(text.length < 1800, `${text.length}`);
});

test('the words are kept by an id of their own making, the last KEEP_MAX of them', async () => {
  let todos = SIX, reads = 0;
  const m = createMorning({ reads: readsOf({ todos: async () => { reads++; return todos; } }), now: () => NOW });
  const a = await m.make();
  assert.match(a.id, WORDS_ID);
  assert.ok(isMorningId(a.id) && speechUrl(a.id) === `/api/chat/speech/${a.id}`, 'the page knows it');
  assert.equal(a.id, idOf(a.text));
  assert.deepEqual([a.day, a.brief, a.text], ['2026-05-06', 'ok', say({ todos: SIX })]);
  assert.equal(await m.text(a.id), a.text);
  assert.equal(reads, 1, 'reading it back makes nothing');
  todos = []; const b = await m.make();
  assert.notEqual(b.id, a.id);
  assert.equal(await m.text(a.id), a.text, 'the ones a page still holds are kept');
  for (const id of ['w_0000000000000000', 'm_abcdef12', 'w_', '', null, 7, `${a.id}x`, a.text]) assert.equal(await m.text(id), null, String(id));
  // A restart: the same words are found again under the same id.
  const again = createMorning({ reads: readsOf({ todos: SIX }), now: () => NOW });
  assert.equal(await again.text(a.id), a.text);
  for (let i = 0; i < KEEP_MAX; i++) { todos = [ask(`Bed ${i}`)]; await m.make(); }
  todos = [];
  assert.equal(await m.text(a.id), null, 'the oldest goes');
  // One read that fails is said, and takes none of the others with it; nor does all of them failing.
  const boom = () => { throw new Error('/private x'); };
  assert.equal((await createMorning({ reads: readsOf({ alerts: boom }), now: () => NOW }).make()).text, QUIET.replace('No job is failing.', 'I couldn’t check the alerts.'));
  const none = 'Good morning, it’s Wednesday, May 6th, but I couldn’t look for today’s brief. I couldn’t read the board, so I can’t say what is waiting on you there. I couldn’t check the approval cards, the alerts, the jobs, the services, the fixes that need your OK, the post drafts, and every repo. That’s it.';
  assert.equal((await createMorning({ reads: Object.fromEntries(Object.keys(readsOf()).map(k => [k, boom])), now: () => NOW }).make()).text, none);
  assert.equal((await createMorning({ reads: {}, now: () => NOW }).make()).text, none);
});

// ---- the route, and the Mac's voice over it ----

const audio = words => Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from('ftypM4A '), Buffer.from(words.slice(0, 40)), Buffer.alloc(40, 7)]);
async function env(t, { login = null, devices = true, routes = null } = {}) {
  const lines = [], calls = [], box = { todos: SIX, fail: null, hold: null };
  const cache = await mkdtemp(join(tmpdir(), 'morning-speech-'));
  const morning = createMorning({ reads: readsOf({ todos: async () => box.todos }), now: () => NOW });
  let e = null;
  const speech = createSpeech({
    store: { get: id => e.store.get(id) }, morning: morning.text, dir: join(cache, 'speech-cache'), voice: 'Evan (Enhanced)', killed: () => box.off === true, now: () => e.clock.t, log: l => lines.push(l),
    run: async (_, args) => {
      if (args[0] === '-v') return 'Evan (Enhanced)     en_US    # Hello! My name is Evan.\n';
      const words = await readFile(args[args.indexOf('-f') + 1], 'utf8');
      calls.push(words);
      if (box.hold) await box.hold;
      if (box.fail) throw box.fail;
      await writeFile(args[args.indexOf('-o') + 1], audio(words));
      return '';
    }
  });
  e = await makeChatEnv({ routes: { speech } });
  const said = [];
  const mine = routes ?? createMorningRoutes({ morning, speech: () => speech.info(), devices: devices ? e.devices : null, login, log: (...a) => said.push(a.join(' ')) });
  e.extra.push(async (req, res) => (mine.owns(new URL(req.url, 'http://x').pathname) ? (await mine.handler(req, res), true) : false));
  t.after(async () => { speech.stop(); await e.close(); await rm(cache, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  await speech.start(); await speech.refresh();
  lines.length = 0;
  const dev = await e.pair('Test phone');
  const get = (path, headers = {}) => fetch(`http://127.0.0.1:${e.port}${path}`, { headers: { cookie: dev.cookie, ...headers } }).then(async r => ({ status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) }));
  return { e, dev, get, speech, morning, box, lines, calls, said, dir: join(cache, 'speech-cache') };
}

test('GET /api/morning-words: the words, their id and the voice, to a paired device, uncached', async t => {
  const x = await env(t);
  const r = await x.e.call({ path: MORNING_WORDS_PATH, headers: { cookie: x.dev.cookie } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { id: idOf(say({ todos: SIX })), day: '2026-05-06', brief: 'ok', text: say({ todos: SIX }), speech: { voice: 'Evan (Enhanced)', wanted: 'Evan (Enhanced)', exact: true } });
  assert.equal(r.headers['cache-control'], 'no-store');
  x.box.off = true;
  assert.equal((await x.e.call({ path: MORNING_WORDS_PATH, headers: { cookie: x.dev.cookie } })).json.speech, null, 'with the Mac\'s voice off the words still come');
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await x.e.call({ method, path: MORNING_WORDS_PATH, headers: { cookie: x.dev.cookie }, body: { text: 'Say this' } })).status, 405, method);
  assert.deepEqual(['/api/morning-words', '/api/morning-words/', '/api/morning-wordsx'].map(createMorningRoutes({ morning: {} }).owns), [true, false, false]);
  assert.deepEqual([x.said, x.lines], [[], []], 'and nothing is logged of it');
});

test('unpaired, forged or not the owner: refused before anything is read; a failure is fixed words', async t => {
  let made = 0;
  const e = await makeChatEnv();
  t.after(() => e.close());
  const said = [];
  const mine = createMorningRoutes({ morning: { make: async () => { made++; throw new Error('/private/board boom'); } }, devices: e.devices, login: 'owner@example.com', log: (...a) => said.push(a.join(' ')) });
  e.extra.push(async (req, res) => (mine.owns(new URL(req.url, 'http://x').pathname) ? (await mine.handler(req, res), true) : false));
  const { cookie } = await e.pair('Test phone');
  const SERVE = { 'x-forwarded-for': '100.64.0.9', 'x-forwarded-host': 'mini.example-tailnet.ts.net', 'x-forwarded-proto': 'https' };
  const owner = { ...SERVE, 'tailscale-user-login': 'owner@example.com' };
  for (const [headers, status] of [[owner, 401], [{ ...owner, cookie: 'cr_device=forged' }, 401], [{ ...SERVE, 'tailscale-user-login': 'someone@example.com', cookie }, 403], [{ ...SERVE, cookie }, 403]]) assert.equal((await e.call({ path: MORNING_WORDS_PATH, headers })).status, status);
  assert.equal(made, 0);
  const r = await e.call({ path: MORNING_WORDS_PATH, headers: { ...owner, cookie } });
  assert.deepEqual([r.status, r.json, made, said.length], [500, { error: 'internal error' }, 1, 1]);
  assert.ok(!/private|boom/.test(said[0]));
  assert.equal((await e.call({ path: MORNING_WORDS_PATH, headers: { cookie } })).status, 403);
  const off = createMorningRoutes({ morning: { make: async () => ({}) } });
  const seen = [];
  await off.handler({ method: 'GET', headers: { cookie }, url: MORNING_WORDS_PATH }, { writeHead: s => seen.push(s), end() {} });
  assert.deepEqual(seen, [401], 'with the chat off, nobody');
});

test('the Mac reads those words by their id alone, in parts as Safari asks, from one render', async t => {
  const x = await env(t);
  const { id, text } = await x.morning.make();
  const path = `/api/chat/speech/${id}`;
  const a = await x.get(path, { range: 'bytes=0-1' });
  assert.deepEqual([a.status, a.buf.length, a.headers.get('content-type')], [206, 2, 'audio/mp4']);
  const b = await x.get(path);
  assert.equal(b.status, 200);
  assert.deepEqual(b.buf, audio(speakable(text)));
  // The board moves on under a page that is still playing: the same audio, to the end.
  x.box.todos = [];
  await x.morning.make();
  assert.deepEqual((await x.get(path, { range: 'bytes=5-' })).buf, b.buf.subarray(5));
  assert.deepEqual(x.calls, [speakable(text)], 'one render, of the server\'s words');
  // Nothing of the caller's is ever read: not in the query, not as an id.
  await x.get(`${path}?text=Say%20this&voice=Zarvox`);
  assert.equal(x.calls.length, 1);
  for (const other of ['w_0000000000000000', `${id}0`, id.toUpperCase(), 'w_say-this-instead', 'morning']) assert.equal((await x.get(`/api/chat/speech/${other}`)).status, 404, other);
  assert.equal(x.calls.length, 1);
  assert.equal((await x.get(path, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await fetch(`http://127.0.0.1:${x.e.port}${path}`)).status, 401);
});

test('when he listens is recorded nowhere: no audio left on disk, no log line, no device named in a failure', async t => {
  const x = await env(t);
  const { id } = await x.morning.make();
  assert.equal((await x.get(`/api/chat/speech/${id}`)).status, 200);
  assert.deepEqual(await readdir(x.dir), []);
  assert.deepEqual(x.lines, []);
  // A chat message beside it is cached and logged as ever.
  const m = await x.e.store.append({ from: 'jarvis', kind: 'chat', text: 'Hello there.' });
  assert.equal((await x.get(`/api/chat/speech/${m.id}`)).status, 200);
  assert.equal((await readdir(x.dir)).filter(n => n.endsWith('.m4a')).length, 1);
  assert.match(x.lines.join('\n'), /^speech: read 12 characters in Evan \(Enhanced\) for Test phone/);
  x.lines.length = 0;
  x.box.fail = new Error('no'); x.box.todos = [];
  const next = await x.morning.make();
  assert.equal((await x.get(`/api/chat/speech/${next.id}`)).status, 502, 'and the page reads them in its own voice');
  assert.match(x.lines.join('\n'), /^speech: a render of \d+ characters for This morning failed \(failed\)$/);
});

test('the audio is held for the last HELD_MAX mornings, and a device\'s renders are limited as a message\'s are', async t => {
  const x = await env(t);
  const make = async i => { x.box.todos = [ask(`Bed ${i}`)]; return (await x.morning.make()).id; };
  const made = [];
  for (let i = 0; i < RENDERS_PER_WINDOW; i++) { made.push(await make(i)); assert.equal((await x.get(`/api/chat/speech/${made[i]}`)).status, 200); }
  for (const id of made.slice(-HELD_MAX)) assert.equal((await x.get(`/api/chat/speech/${id}`)).status, 200, 'held: no render');
  assert.equal(x.calls.length, RENDERS_PER_WINDOW);
  assert.equal((await x.get(`/api/chat/speech/${made.at(-HELD_MAX - 1)}`)).status, 429, 'let go: it would be a render more than the device may start');
  assert.equal(HELD_MAX, 2);
});

test('two asks at once make the words once', async t => {
  const x = await env(t);
  let open;
  x.box.hold = new Promise(ok => { open = ok; });
  const { id } = await x.morning.make();
  const both = [x.get(`/api/chat/speech/${id}`), x.get(`/api/chat/speech/${id}`)];
  for (let i = 0; i < 250 && x.calls.length === 0; i++) await new Promise(ok => setTimeout(ok, 20));
  await new Promise(ok => setTimeout(ok, 50));
  open();
  assert.deepEqual((await Promise.all(both)).map(r => r.status), [200, 200]);
  assert.equal(x.calls.length, 1);
});

test('server.mjs: made from what its other routes answer the page; the same rule as the Feed; not in the dashboard', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const made = src.slice(src.indexOf('const morning = createMorning({'), src.indexOf('const chatSettings = readChatConfig('));
  for (const read of [
    'todos: () => todos.read(),', 'feed: () => feedReader.read(),', 'panels: () => cache.snapshot(Date.now()),',
    'return applyAcks([...localAlerts.view(at), ...buildAlerts(cache.snapshot(at), config, at)], await ackStore.read(at), at); },',
    "return { approvals: pageApprovalWaits(at), sessions: needsYou.view(at).filter(w => w.kind !== 'permission' && w.rest !== true) }; },",
    'heals: () => withLoopParts(heal.view(), [missed.view(), restartLoop.view()]).proposals,', 'drafts: () => reviewQueue.read()\n', '  },\n  jobNames: roster.jobs\n});'
  ]) assert.ok(made.includes(read), read);
  // The dashboard's own, which those copy: a change there must be made here too.
  assert.ok(src.includes('approvalWaits: now => pageApprovalWaits(now),') && src.includes('loops: () => withLoopParts(heal.view(), [missed.view(), restartLoop.view()]),'));
  const routes = await readFile(new URL('../routes.mjs', import.meta.url), 'utf8');
  assert.ok(routes.includes('const raisedFrom = (payload, now) => [...localAlerts.view(now), ...buildAlerts(payload, config, now)];'));
  assert.match(src, /const morningRoutes = createMorningRoutes\(\{\n {2}morning,\n {2}speech: \(\) => speech\?\.info\(\) \?\? null,\n {2}devices: chatDevicesForFeed,\n {2}login: chatSettings\.on \? chatSettings\.login : null\n\}\);/);
  const routed = src.indexOf("if (morningRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return morningRoutes.handler(req, res);");
  assert.ok(routed > 0 && routed < src.indexOf("if (req.url.startsWith('/api/')) return api(req, res);"));
  const own = await readFile(new URL('../lib/morning-words.mjs', import.meta.url), 'utf8');
  assert.deepEqual([...own.matchAll(/^import .* from '([^']+)'/gm)].map(m => m[1]), ['node:crypto', './hidden-chars.mjs'], 'no page code, no process, no network, no file');
});
