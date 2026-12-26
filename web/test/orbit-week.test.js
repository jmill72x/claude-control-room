// "The week in a minute" on the page (src/lib/orbit/week.js, orbit/Week.jsx). Every number is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createWeekDesk, listenView, readWeek, REST_MS, weekHasAnswers, weekView } from '../src/lib/orbit/week.js';
import { outcomesView } from '../src/lib/orbit/outcomes.js';
import { isMorningId, isWeekId, speechUrl, stopOnLeave } from '../src/lib/orbit/speech.js';

const at = (d, h, m = 0) => new Date(2031, 5, d, h, m).getTime();
const ID = 'k_0123456789abcdef';
const LINES = ['JarvisOS restarted with something new 2 times.', 'The sessions ended 70% full on average.'];
const week = more => ({ id: ID, text: 'The week up to Sunday. Two updates. That’s it.', lines: LINES, from: at(1, 18), to: at(8, 18), until: at(10, 0), answers: true, ...more });
const state = (more, rest) => ({ week: week(more), speech: { voice: 'Test voice' }, ...rest });
const code = async f => (await readFile(new URL(f, import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');

test('the card, while it stands and not a moment longer', () => {
  assert.deepEqual(weekView(state(), at(8, 18)), { sub: 'Jun 1 to Jun 8, 6 PM to 6 PM', lines: LINES });
  assert.ok(weekView(state(), at(10, 0) - 1));
  assert.equal(weekView(state(), at(10, 0)), null, 'a page left open lets go by its own clock');
  assert.equal(weekView({ week: null, speech: null }, at(8, 18)), null);
});

test('what the server gave is read field by field; one that is not whole is no card', () => {
  assert.deepEqual(readWeek({ week: week(), speech: { voice: 'x' } }), { week: week(), speech: { voice: 'x' } });
  assert.deepEqual(readWeek({ week: null, speech: null }), { week: null, speech: null });
  for (const bad of [{ id: 'w_0123456789abcdef' }, { id: null }, { text: '' }, { text: 7 }, { lines: [] }, { lines: ['x', 7] }, { lines: 'x' }, { from: null }, { to: 'x' }, { until: undefined }]) assert.deepEqual(readWeek({ week: week(bad), speech: null }).week, null, JSON.stringify(bad));
  for (const bad of [null, 7, 'x', [], {}]) assert.equal(readWeek(bad), null);
  assert.equal(readWeek({ week: week({ answers: 'yes' }) }).week.answers, false);
});

test('Listen reads it by its id, and neither card\'s button is the other\'s Stop', async () => {
  assert.deepEqual([speechUrl(ID), isWeekId(ID), isMorningId(ID), isWeekId('w_0123456789abcdef'), isWeekId(null)], [`/api/chat/speech/${ID}`, true, false, false, false]);
  const of = (speaking, loading = null, canSpeak = true) => listenView({ canSpeak, speaking, loading });
  assert.deepEqual(of(null), { shown: true, on: false, busy: false });
  assert.deepEqual(of(null, null, false), { shown: false, on: false, busy: false });
  assert.deepEqual(of(ID, ID), { shown: true, on: true, busy: true });
  assert.deepEqual(of('w_0123456789abcdef'), { shown: true, on: false, busy: false });
  assert.deepEqual(of('k_ffffffffffffffff', null, false), { shown: true, on: true, busy: false },'the words changed as it read: Stop is still there');
});

test('the desk: a refusal takes the card away and is asked again later; a stumble keeps it; an overtaken answer is dropped', async () => {
  let now = 1e6, answer = async () => ({ week: week(), speech: null }), quiet = false, asked = 0;
  const d = createWeekDesk({ read: () => { asked++; return answer(); }, onState: () => {}, now: () => now, quiet: () => quiet });
  await d.load();
  assert.equal(d.get().week.id, ID);
  for (const err of [new TypeError('Load failed'), Object.assign(new Error('x'), { status: 502 })]) { answer = async () => { throw err; }; await d.load(); assert.equal(d.get().week.id, ID); }
  answer = async () => 'nonsense'; await d.load();
  assert.equal(d.get().week.id, ID);
  let late; answer = () => new Promise(ok => { late = ok; });
  const first = d.load();
  answer = async () => ({ week: null, speech: null });
  await d.load(); late({ week: week(), speech: null }); await first;
  assert.equal(d.get().week, null);
  answer = async () => ({ week: week(), speech: null }); await d.load();
  answer = async () => { throw Object.assign(new Error('x'), { status: 401 }); }; await d.load();
  assert.equal(d.get().week, null);
  const n = asked;
  await d.load(); assert.equal(asked, n);
  now += REST_MS; await d.load(); assert.equal(asked, n + 1);
  quiet = true; now += REST_MS; await d.load(); assert.equal(asked, n + 1);
});

test('a card that could not be drawn lets go of the week, and of a read on its way, so the folded line has its number again', async () => {
  let answer = async () => ({ week: week(), speech: null }), told = 0;
  const d = createWeekDesk({ read: () => answer(), onState: () => { told++; } });
  await d.load();
  assert.equal(weekHasAnswers(d.get(), at(8, 18)), true);
  let late; answer = () => new Promise(ok => { late = ok; });
  const reading = d.load();
  d.clear();
  assert.deepEqual([d.get(), told, weekHasAnswers(d.get(), at(8, 18))], [{ week: null, speech: null }, 2, false]);
  late({ week: week(), speech: null }); await reading;
  assert.deepEqual([d.get().week, told], [null, 2]);
  assert.match(await code('../src/orbit/useWeek.js'), /export const dropWeek = \(\) => desk\.clear\(\);/);
});

test('a card with Listen that goes from the page stops a voice of its own kind, and no other', async () => {
  const left = (mine, speaking) => { let stopped = 0; stopOnLeave({ current: () => speaking, stop: () => { stopped++; } }, mine); return stopped; };
  const MORNING = 'w_0123456789abcdef';
  assert.deepEqual([left(isWeekId, ID), left(isWeekId, MORNING), left(isWeekId, 'm_abcdef'), left(isWeekId, null)], [1, 0, 0, 0]);
  assert.deepEqual([left(isMorningId, MORNING), left(isMorningId, ID)], [1, 0]);
  assert.deepEqual([left(null, ID), left(null, 'm_abcdef')], [1, 1], 'the Chat tab stops whatever speaks, as before');
  assert.match(await code('../src/orbit/Week.jsx'), /useStopSpeechWhenAway\(\{ throughLock: true, mine: isWeekId \}\);/);
  assert.match(await code('../src/orbit/Morning.jsx'), /useStopSpeechWhenAway\(\{ throughLock: true, mine: isMorningId \}\);/);
  assert.match(await code('../src/orbit/useSpeaker.js'), /removeEventListener\('pagehide', onHide\);\n\s*stopOnLeave\(sp, mine\);\n\s*\};\n\s*\}, \[throughLock, mine\]\);/);
});

test('the week\'s answers are counted once: with the card there, the folded line under Needs you has no number', async () => {
  assert.equal(weekHasAnswers(state(), at(8, 18)), true);
  assert.equal(weekHasAnswers(state({ answers: false }), at(8, 18)), false);
  assert.equal(weekHasAnswers(state(), at(10, 0)), false);
  assert.equal(weekHasAnswers({ week: null, speech: null }, at(8, 18)), false);
  const view = (count, dropped) => { const v = outcomesView({ can: true, outcomes: { days: 7, count, dropped, list: [] } }, [], [], at(8, 18)); return [v.line, v.bare]; };
  assert.deepEqual(view(6, 0), ['Your answers · 6 this week', 'Your answers this week']);
  // The card counts no question he dropped, so that figure stays here.
  assert.deepEqual(view(6, 2), ['Your answers · 4 this week · 2 dropped', 'Your answers this week · 2 dropped']);
  assert.deepEqual(view(2, 2), ['Questions you dropped · 2 this week', 'Questions you dropped · 2 this week']);
  const jsx = await code('../src/orbit/Outcomes.jsx');
  assert.match(jsx, /const counted = weekHasAnswers\(useWeek\(\), now\);/);
  assert.match(jsx, /\{counted \? view\.bare : view\.line\}<Turn \/>/);
  assert.match(await code('../src/orbit/Waiting.jsx'), /<Outcomes view=[^\n]*\n\s*now=\{now\}/);
});

test('it stands under Needs you, never over a card he taps; a card that can\'t be drawn costs itself alone', async () => {
  const jsx = await code('../src/orbit/Week.jsx'), over = await code('../src/orbit/Overview.jsx');
  assert.match(over, /k === 'waiting' \? \[parts\[k\], desks, week, owes, without\]/);
  assert.match(over, /const week = <Week key="week" now=\{now\} \/>;/);
  assert.match(jsx, /export const Week = props => <Net kind="strip" fallback=\{null\} onFall=\{dropWeek\}><Held \{\.\.\.props\} \/><\/Net>;/);
  assert.doesNotMatch(jsx, /dangerouslySetInnerHTML|innerHTML|<img|fetch\(|href/);
  assert.equal(jsx.match(/<button/g).length, 1, 'one button, and it is Listen');
  // Nothing on it praises, and no line of its own is written on the page.
  assert.doesNotMatch(`${jsx}${await code('../src/lib/orbit/week.js')}`, /great|nice|well done|busy week|congrat/i);
});
