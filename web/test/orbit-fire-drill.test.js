// Fire drill on the page (NEXT.md §191): what it says before one, while JarvisOS is dark and
// afterwards (src/lib/orbit/fire-drill.js), and how FireDrill.jsx and its store use it.
// Every id and time here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  DRILL_KEY, MAX_DARK_MS, LATE_AFTER_MS, LOCAL_KEEP_MS, POLL_MS, QUESTIONS, READY_ITEMS, NOT_READY, STEPS, HOLD_WORDS, OFF_WORDS,
  INTRO, NOT_APPROVER, NO_FACE_ID, READY_ALL, SETTLES, TAIL_OFFER, TAIL_WAIT, TAIL_FAILED,
  localOf, localText, planOf, drillPhase, drillSection, drillNow, drillAsk, drillBar
} from '../src/lib/orbit/fire-drill.js';
import { clockWords } from '../src/lib/orbit/day-times.js';
import { QUESTIONS as SERVER_QUESTIONS, READY_ITEMS as SERVER_READY, OFF_WHY, drillResult } from '../../server/lib/drill-text.mjs';
import { HOLDS, DRILL_WORDS, NOTICE_MS, TAIL_DELAY_MS, SETTLE_MS } from '../../server/lib/drill.mjs';
import { DARK_MS, MAX_DARK_MS as GATE_MAX_MS, DRILL_MARKER } from '../../server/lib/drill-gate.mjs';

const src = f => readFile(new URL(`../src/${f}`, import.meta.url), 'utf8');
const MIN = 60e3;
const T0 = new Date(2026, 11, 27, 14, 9).getTime(); // local: the tap
const ID = '0123456789abcdef';
const plan = { id: ID, darkAt: T0 + MIN, until: T0 + MIN + 8 * MIN, by: 'Kitchen iPhone' };
const local = { id: ID, darkAt: plan.darkAt, until: plan.until };
const idle = (x = {}) => ({ darkMs: 8 * MIN, noticeMs: MIN, maxMs: 10 * MIN, holds: [], notReady: [], runs: 2, plan: null, off: null, last: null, approver: true, passkey: true, ...x });
const last = (x = {}) => ({ id: ID, day: '12-27', darkAt: plan.darkAt, until: plan.until, backAt: plan.until + 4000, gate: 'time', notReady: [], answers: { alert: null, jarvis: null, prompt: null }, tail: null, open: true, told: false, short: false, result: drillResult({ darkAt: plan.darkAt, darkFor: 8 * MIN, answers: x.answers ?? {}, notReady: x.notReady ?? [], tail: x.tail?.a ?? null }), ...x });

test('before a drill: what is not ready comes first, then the three things to do, then the button', () => {
  const v = drillSection(idle({ notReady: ['backup', 'discord'] }));
  assert.deepEqual(v.notReady, [NOT_READY.backup, NOT_READY.discord]);
  assert.deepEqual(v.knowing, ['backup', 'discord'], 'what goes back with the tap');
  assert.equal(v.ready, null);
  assert.equal(v.go, 'Start a practice run', 'the button says what it would be');
  assert.equal(v.can, true, 'not ready does not stop him: it is his call');
  assert.equal(v.when, "It goes dark one minute after you start, for 8 minutes, and comes back by itself. Jarvis is told first. This page can't be reached meanwhile; the three steps stay on the screen.");
  assert.equal(v.runs, '2 agent runs are live now. They go on. A prompt of theirs waits in the terminal and the Claude app until JarvisOS is back.');
  const ready = drillSection(idle());
  assert.deepEqual([ready.notReady, ready.ready, ready.go, ready.knowing], [[], READY_ALL, 'Start the drill', []]);
  assert.equal(drillSection(idle({ runs: 1 })).runs, '1 agent run is live now. They go on. A prompt of theirs waits in the terminal and the Claude app until JarvisOS is back.');
  assert.equal(drillSection(idle({ runs: 0 })).runs, 'No agent run is live now.');
  for (const runs of [null, undefined, -1, 1.5, 'many']) assert.equal(drillSection(idle({ runs })).runs, null, String(runs));
  // A key this page does not know is not said and not sent.
  assert.deepEqual(drillSection(idle({ notReady: ['counted', 'toString', 7] })).knowing, ['counted']);
  assert.deepEqual([...STEPS], ['Wait for the backup alert on your phone. It takes about five minutes.', 'Open the Claude app and write to Jarvis.', 'Ask him there for one harmless thing that needs your OK, and allow it in the Claude app.']);
  assert.match(INTRO, /^JarvisOS goes dark for 8 minutes by itself, comes back, and asks what reached you\./);
});

test('what stands in the way is said in place of the button; a device that may not start one gets no button either', () => {
  for (const k of Object.keys(HOLD_WORDS)) {
    const v = drillSection(idle({ holds: [k] }));
    assert.deepEqual([v.hold, v.can], [HOLD_WORDS[k], false], k);
  }
  assert.equal(drillSection(idle({ holds: ['card', 'channel'] })).hold, HOLD_WORDS.card, 'the first one');
  assert.deepEqual([drillSection(idle({ holds: ['something new'] })).hold, drillSection(idle({ holds: 'card' })).hold], [null, null]);
  const guest = drillSection(idle({ approver: false }));
  assert.deepEqual([guest.no, guest.can], [NOT_APPROVER, false]);
  const noKey = drillSection(idle({ passkey: false }));
  assert.deepEqual([noKey.no, noKey.can], [NO_FACE_ID, false]);
  for (const odd of ['yes', 1, undefined]) assert.equal(drillSection(idle({ approver: odd })).can, false, String(odd));
  // Called off, and the last result.
  for (const why of Object.keys(OFF_WORDS)) assert.equal(drillSection(idle({ off: { id: ID, why, at: T0 } })).off, OFF_WORDS[why]);
  assert.equal(drillSection(idle({ off: { id: ID, why: 'toString', at: T0 } })).off, null);
  assert.deepEqual(drillSection(idle({ last: last({ open: false, told: true, answers: { alert: 'yes', jarvis: 'yes', prompt: 'yes' } }) })).last, { words: 'Last drill: Passed 3 of 3 on 12-27.', told: 'It is in the Feed, and Jarvis has it.' });
  assert.equal(drillSection(idle({ last: last({ open: false }) })).last.told, 'It is in the Feed. Jarvis gets it shortly.');
  assert.equal(drillSection(idle({ last: last() })).last, null, 'an open one is asked about, not shown as a result');
});

test('the page and the server hold the same lists and the same words', () => {
  assert.deepEqual(QUESTIONS.map(q => q.id), [...SERVER_QUESTIONS]);
  assert.deepEqual([...READY_ITEMS], [...SERVER_READY]);
  assert.deepEqual(Object.keys(NOT_READY), [...SERVER_READY]);
  assert.deepEqual(Object.keys(HOLD_WORDS), [...HOLDS]);
  for (const k of HOLDS) assert.equal(HOLD_WORDS[k], DRILL_WORDS[k], k);
  assert.deepEqual(Object.keys(OFF_WORDS), Object.keys(OFF_WHY));
  assert.equal(MAX_DARK_MS, GATE_MAX_MS);
  assert.ok(DARK_MS === 8 * MIN && NOTICE_MS === MIN, 'the times the words name');
  assert.ok(TAIL_DELAY_MS === 30e3 && TAIL_OFFER.includes('30 seconds') && TAIL_WAIT.includes('30 seconds'));
  assert.ok(SETTLE_MS === 2 * MIN && SETTLES.includes('two minutes'));
  assert.ok(!DRILL_KEY.includes('/') && DRILL_KEY !== DRILL_MARKER);
});

test('the plan kept on the device: an id and two times, believed for ten minutes of dark at most and not long after', () => {
  const text = localText(plan);
  assert.equal(text, JSON.stringify(local), 'the device\'s name is not kept');
  assert.deepEqual(localOf(text, T0), local);
  assert.deepEqual(planOf({ plan }), local);
  assert.deepEqual(localOf(text, plan.until + LOCAL_KEEP_MS - 1), local);
  assert.equal(localOf(text, plan.until + LOCAL_KEEP_MS), null, 'long over');
  assert.equal(localOf(text, plan.darkAt - 6 * MIN), null, 'not for a drill that far ahead: a clock that is off');
  const kept = x => JSON.stringify({ ...local, ...x });
  for (const bad of [null, undefined, '', '{', 'null', '[]', '"x"', 7, kept({ id: 'x' }), kept({ id: undefined }), kept({ darkAt: '1' }), kept({ until: null }), kept({ until: local.darkAt }), kept({ until: local.darkAt + MAX_DARK_MS + 1 }), kept({ until: local.darkAt + 24 * 60 * MIN }), `${text}${' '.repeat(300)}`]) {
    assert.equal(localOf(bad, T0), null, String(bad));
  }
  assert.deepEqual(localOf(kept({ until: local.darkAt + MAX_DARK_MS }), T0), { ...local, until: local.darkAt + MAX_DARK_MS });
  for (const p of [null, undefined, {}, { plan: null }, { plan: { ...plan, id: 'x' } }, { plan: { ...plan, until: plan.darkAt + MAX_DARK_MS + 1 } }, { plan: { ...plan, until: 'soon' } }]) assert.equal(planOf(p), null);
});

test('where a drill stands: a server answer decides, and the kept plan speaks only while there is none', () => {
  const at = (x, now) => drillPhase({ status: null, fresh: false, local: null, now, ...x });
  assert.equal(at({}, T0), 'none');
  assert.equal(at({ status: idle(), fresh: true }, T0), 'idle');
  assert.equal(at({ status: idle({ plan }), fresh: true }, T0), 'planned');
  assert.equal(at({ status: idle({ last: last() }), fresh: true }, T0), 'questions');
  assert.equal(at({ status: idle({ last: last({ open: false }) }), fresh: true }, T0), 'idle');
  // The server answered that nothing is planned: a kept plan says nothing against it.
  assert.equal(at({ status: idle(), fresh: true, local }, plan.darkAt + MIN), 'idle');
  // No answer, and a kept plan: planned until its dark time, dark until a little past its end, then late.
  const dark = { status: idle({ plan }), fresh: false, local };
  assert.equal(at(dark, plan.darkAt - 1), 'planned');
  assert.equal(at(dark, plan.darkAt), 'dark');
  assert.equal(at(dark, plan.until + LATE_AFTER_MS - 1), 'dark');
  assert.equal(at(dark, plan.until + LATE_AFTER_MS), 'late');
  // An old answer with no kept plan says nothing: the server may be away for any reason.
  assert.equal(at({ status: idle({ plan }), fresh: false }, plan.darkAt + MIN), 'none');
});

test('planned, dark, late: the words, with the count to the dark and the time it ends', () => {
  const until = clockWords(plan.until);
  const p = drillNow({ phase: 'planned', plan: local, now: T0 + 15e3 });
  assert.deepEqual(p, { title: `JarvisOS goes dark at ${clockWords(plan.darkAt)}, in 45 s.`, line: `It stays dark until ${until} and comes back by itself. Jarvis has been told. Until it goes dark you can call it off.`, steps: true, cancel: true, link: false });
  const now = drillNow({ phase: 'planned', plan: local, now: plan.darkAt + 2000 });
  assert.deepEqual([now.title, now.cancel], ['JarvisOS is going dark now.', false]);
  assert.equal(drillNow({ phase: 'planned', plan: local, now: plan.darkAt - 1 }).title, `JarvisOS goes dark at ${clockWords(plan.darkAt)}, in 1 s.`);
  assert.deepEqual(drillNow({ phase: 'dark', plan: local, now: plan.darkAt + MIN }), { title: `JarvisOS is dark until ${until}.`, line: 'It comes back by itself. Meanwhile:', steps: true, cancel: false, link: false, foot: 'When it is back, this page asks what reached you.' });
  assert.deepEqual(drillNow({ phase: 'late', plan: local, now: plan.until + 2 * MIN }), { title: `JarvisOS should be back since ${until}, and isn't answering.`, line: 'Still trying. If it stays away, treat it as a real outage.', steps: false, cancel: false, link: true });
  assert.equal(drillNow({ phase: 'dark', plan: null, now: T0 }), null);
  assert.equal(drillNow({ phase: 'idle', plan: local, now: T0 }), null);
  assert.match(until, /^2:18\sPM$/);
});

test('afterwards: three questions, each open until he taps; a skipped one is said to count as not answered', () => {
  const none = drillAsk(last());
  assert.equal(none.title, 'JarvisOS is back. What reached you?');
  assert.equal(none.line, `It was dark from ${clockWords(plan.darkAt)} to ${clockWords(plan.until + 4000)}.`);
  assert.deepEqual(none.rows, QUESTIONS.map(q => ({ id: q.id, ask: q.ask, a: null })));
  assert.deepEqual([none.all, none.tail, none.practice], [false, null, null]);
  assert.equal(none.settles, 'Answer what you saw. A question you leave out counts as not answered, never as worked.');
  assert.equal(none.soFar, 'No result for 12-27: the drill ran, and none of the 3 questions was answered.');
  const two = drillAsk(last({ answers: { alert: 'yes', jarvis: 'no', prompt: null } }));
  assert.deepEqual(two.rows.map(r => r.a), ['yes', 'no', null]);
  assert.equal(two.soFar, "Not passed on 12-27: 1 of 3 worked. Did not work: Jarvis's answer in the Claude app. Not answered: the prompt in the Claude app.");
  const all = drillAsk(last({ answers: { alert: 'yes', jarvis: 'yes', prompt: 'yes' } }));
  assert.deepEqual([all.all, all.settles, all.soFar], [true, SETTLES, 'Passed 3 of 3 on 12-27.']);
  assert.deepEqual(all.tail, { state: 'offer', words: TAIL_OFFER });
  assert.deepEqual(drillAsk(last({ answers: { alert: 'yes', jarvis: 'yes', prompt: 'yes' }, tail: { askedAt: T0, sent: null, a: null } })).tail, { state: 'asked', words: TAIL_WAIT, a: null });
  assert.deepEqual(drillAsk(last({ answers: { alert: 'yes', jarvis: 'yes', prompt: 'yes' }, tail: { askedAt: T0, sent: 'failed', a: null } })).tail, { state: 'asked', words: TAIL_FAILED, a: null });
  assert.equal(drillAsk(last({ answers: { alert: 'yes', jarvis: 'yes', prompt: 'yes' }, tail: { askedAt: T0, sent: 'sent', a: 'no' } })).tail.a, 'no');
  assert.equal(drillAsk(last({ notReady: ['discord'] })).practice, "A practice run: something was not ready, so it can't count as passed.");
  assert.equal(drillAsk(last({ short: true, notReady: ['discord'] })).practice, "It was cut short, so it can't count, whatever you answer.");
  // An answer that is no yes or no is no answer; a closed drill asks nothing.
  assert.deepEqual(drillAsk(last({ answers: { alert: 'YES', jarvis: true, prompt: 1 } })).rows.map(r => r.a), [null, null, null]);
  for (const l of [null, undefined, last({ open: false }), {}]) assert.equal(drillAsk(l), null);
  assert.deepEqual(QUESTIONS.map(q => q.ask), ['Did the backup alert reach your phone?', 'Did Jarvis answer you in the Claude app?', 'Could you allow a prompt in the Claude app?']);
});

test('the band on every tab: while one is planned, dark or late, and until the three are answered; else nothing', () => {
  const bar = (x, now = T0) => drillBar({ status: null, fresh: false, local: null, now, ...x });
  assert.equal(bar({}), null);
  assert.equal(bar({ status: idle(), fresh: true }), null);
  const planned = bar({ status: idle({ plan }), fresh: true }, T0 + 15e3);
  assert.deepEqual([planned.phase, planned.id, planned.may, planned.now.cancel, planned.ask], ['planned', ID, true, true, null]);
  // Dark: the server gives no answer, and the kept plan says what to do.
  const dark = bar({ status: idle({ plan }), fresh: false, local }, plan.darkAt + MIN);
  assert.deepEqual([dark.phase, dark.now.steps, dark.now.title], ['dark', true, `JarvisOS is dark until ${clockWords(plan.until)}.`]);
  // The page loaded afresh while dark: no status at all, only the kept plan.
  const cold = bar({ local }, plan.darkAt + MIN);
  assert.deepEqual([cold.phase, cold.may, cold.now.steps], ['dark', false, true]);
  assert.equal(bar({ local }, plan.until + 5 * MIN).phase, 'late');
  // Back.
  const asks = bar({ status: idle({ last: last({ answers: { alert: 'yes' } }) }), fresh: true });
  assert.deepEqual([asks.phase, asks.id, asks.ask.rows.map(r => r.a)], ['questions', ID, ['yes', null, null]]);
  assert.equal(bar({ status: idle({ last: last({ answers: { alert: 'yes', jarvis: 'no', prompt: 'yes' } }) }), fresh: true }), null, 'all three answered: the section keeps the rest');
  assert.equal(bar({ status: idle({ approver: false, last: last() }), fresh: true }).may, false);
  // A device with no Face ID set up here sees the questions and answers none, but may still call one off.
  assert.equal(bar({ status: idle({ passkey: false, last: last() }), fresh: true }).may, false);
  assert.equal(bar({ status: idle({ passkey: false, plan }), fresh: true }, T0 + 15e3).may, true);
  assert.ok(POLL_MS <= 5000, 'the return is seen within seconds');
});

test('FireDrill.jsx and its store: one way to start, with Face ID for that start; the plan is kept before the dark', async () => {
  const code = await src('orbit/FireDrill.jsx');
  const store = await src('orbit/useFireDrill.js');
  const api = await src('orbit/fireDrillApi.js');
  // The start: the challenge for what the page showed, Face ID, then the start with it.
  assert.match(api, /const ask = \{ knowing \};\n\s*const \{ publicKey \} = await post\('challenge', ask\);\n\s*const cred = await navigator\.credentials\.get\(\{ publicKey: requestOptions\(publicKey\) \}\);\n\s*return post\('start', \{ \.\.\.ask, \.\.\.assertion\(cred\) \}\);/);
  assert.deepEqual(api.match(/post\('[a-z]+'/g), ["post('challenge'", "post('start'", "post('cancel'", "post('answer'", "post('tail'"]);
  assert.deepEqual(code.match(/\bstartNow\(/g), ['startNow('], 'one button starts one');
  assert.match(code, /onClick=\{\(\) => startNow\(view\.knowing\)\}/, 'with what the page showed as not ready');
  assert.doesNotMatch(code, /\bfetch\(|localStorage|sessionStorage|<input|<textarea/, 'the component asks nothing itself and takes no free text');
  // What is not ready is drawn before the steps and the button.
  assert.match(code, /<DrillQuestions ask=\{ask\} may=\{mayAnswer\(s\.status\)\} skin="sheet"/, 'who answers: a device with a passkey');
  const order = ['{view.notReady.length > 0 ?', '<p className="o-drill-line">{STEPS_HEAD}</p>', '{view.can &&'].map(s => code.indexOf(s));
  assert.ok(order.every(i => i > 0) && order[0] < order[1] && order[1] < order[2], order.join());
  // The three steps are on the screen before the tap, and while it is planned, dark, on both places.
  assert.match(code, /\{view\.steps && <Steps \/>\}/);
  assert.match(code, /<p className="o-drill-line">\{STEPS_HEAD\}<\/p>\n\s*<Steps \/>/);
  // The store keeps the plan only as the server gave it, under the one key, and drops it on any answer without one.
  assert.match(store, /function took\(status\) \{\n\s*const local = planOf\(status\);\n\s*keep\(local\);\n\s*set\(\{ status, fresh: true, asked: true, local \}\);\n\}/);
  assert.deepEqual(store.match(/localStorage\.\w+\(.*?\);/g), ['localStorage.getItem(DRILL_KEY), Date.now());', 'localStorage.setItem(DRILL_KEY, localText(local));', 'localStorage.removeItem(DRILL_KEY);']);
  // No answer leaves the last status and the kept plan as they were.
  assert.match(store, /loading \?\?= drillStatus\(\)\.then\(took, missed\)\.finally/);
  // In Chat's settings after the checks it points to, and on every tab under the alert strip.
  assert.match(await src('orbit/Chat.jsx'), /<DeviceCheckRow \/>\n\s+<FireDrill now=\{now\} \/>/);
  const app = await src('orbit/OrbitApp.jsx');
  assert.match(app, /<RecoverCard now=\{now\} \/>\n\s+<FireDrillBar now=\{now\} \/>/);
  assert.match(app, /\n {2}useFireDrillWatch\(\);/);
});

test('fire-drill.css: its own names only, and the two places each in their own tokens', async () => {
  const css = (await src('orbit/fire-drill.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...css.matchAll(/(^|\})\s*([^{}]+)\{/g)].flatMap(m => m[2].split(',').map(s => s.trim()));
  for (const s of selectors) assert.match(s, /^\.o-drill(-[a-z]+)*\b/, s);
  const orbit = (await src('orbit/orbit.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(orbit, /\.o-drill\b/, 'no rule of the page\'s own sheet reaches into it');
  // The band is the page's quiet band, whose paper tokens the dark page points at its own colours.
  assert.match(await src('orbit/FireDrill.jsx'), /<section className="o-discord-off o-drill-bar"/);
  assert.match(orbit, /\.o-main, \.o-recover, \.o-discord-off \{\s*color-scheme: dark;/);
  // No colour written out: every one is a token of the place it is in.
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  for (const rule of css.match(/\.o-drill-bar [^{]*\{[^}]*\}/g)) assert.doesNotMatch(rule, /--c-/, rule);
});
