// "Always something ready" on the page (src/lib/orbit/ready.js, Ready.jsx, useReady.js; NEXT §207).
// Every id, repo, file name, title and time is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AFTER_TAP_MS, createReadyDesk, headWords, NO_BUTTON, NOT_SENT, OFFLINE_NOTE, OLD_MS, PLAN_BUTTON, PLAN_NOTE, readReady, readyView, REST_MS, SHOWN, UNDO_BUTTON, YES_BUTTON, YES_NOTE } from '../src/lib/orbit/ready.js';
import { choiceLabel, LIST_ABOUT, LIST_ROW, READY_ABOUT, READY_ROW, switchesView } from '../src/lib/orbit/switches.js';
import * as serverNote from '../../server/lib/ready-note.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const at = (h, m = 0, day = 23) => new Date(2026, 11, day, h, m).getTime();
const NOW = at(15, 0);
const item = n => `aa46aa46-0000-4000-8000-${String(n).padStart(12, '0')}`;
const key = n => String(n).padStart(16, '0');
const src = p => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
const entry = (n, over = {}) => ({
  id: item(n), repo: 'garden-app', state: 'ready', after: null, worktree: `shed-${n}`, design: `plan-${n}.md`, key: key(n), addedAt: at(9), setAt: at(9),
  yes: null, no: null, lifted: null, checks: { item: 'open', worktree: 'there', design: 'there', after: null }, stands: 'start', tap: null, ...over
});
const asks = (n, over = {}) => entry(n, { state: 'needs-yes', stands: 'yes', ...over });
const body = (entries, over = {}) => ({ ready: { max: 20, start: entries.filter(e => e.stands === 'start').length, yes: entries.filter(e => e.stands === 'yes').length, used: true, entries, gone: [], plan: { tap: null, sentAt: null, again: null }, online: true, ...over } });
const kept = (entries, over = {}, more = {}) => ({ data: readReady(body(entries, over)), readAt: NOW, busy: false, problem: null, ...more });
const BOARD = { loaded: true, todos: [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ id: item(n), title: `Invented build ${n}`, text: 'x', lane: 'idea' })) };
const view = (entries, over, now = NOW, more) => readyView(kept(entries, over, more), BOARD, now);
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

test('the head: how many could start, and how many wait on his yes', () => {
  assert.equal(headWords(4, 2), 'Ready to start: 4 builds. 2 wait on your yes.');
  assert.equal(headWords(1, 1), 'Ready to start: 1 build. 1 waits on your yes.');
  assert.equal(headWords(3, 0), 'Ready to start: 3 builds.');
  assert.equal(headWords(0, 0), 'No build is ready to start.');
  assert.equal(headWords(0, 2), 'No build is ready to start. 2 wait on your yes.');
  assert.equal(view([entry(1), entry(2), asks(3)]).head, 'Ready to start: 2 builds. 1 waits on your yes.');
  // Counted from the entries the page could read, never from a number it was handed.
  assert.equal(view([entry(1)], { start: 9, yes: 9 }).head, 'Ready to start: 1 build.');
});

test('a row: the item\'s title from the page\'s board, the repo, the worktree and the design file, and by whose word it stands', () => {
  const [a, b, c, d] = view([entry(1), asks(2), entry(3, { state: 'blocked', stands: 'held' }), entry(9)]).rows;
  assert.deepEqual([a.name, a.where, a.words, a.yes, a.no, a.pending, a.id], ['Invented build 1', 'garden-app · shed-1 · plan-1.md', 'Ready, by Jarvis’s list.', false, false, null, item(1)]);
  assert.deepEqual([b.where, b.words, b.yes, b.no, b.tone], ['garden-app · shed-2 · plan-2.md', 'Waits on your yes.', true, true, 'yes'], 'the three names his yes is for');
  assert.deepEqual([c.words, c.yes], ['On hold, by Jarvis’s list.', false]);
  assert.equal(d.name, `Item ${item(9)}`, 'an item the page\'s board doesn\'t hold is named by its id');
  // His yes, with when.
  assert.equal(view([asks(1, { stands: 'start', yes: { at: at(14, 5) } })]).rows[0].words, 'You said yes at 2:05 PM.');
  // The list said ready of one that waited on him: said as Jarvis's doing, never as his yes.
  assert.equal(view([entry(1, { lifted: { at: at(14, 5), no: null } })]).rows[0].words, 'Jarvis marked this ready at 2:05 PM, not you. It had waited on your yes.');
  assert.equal(view([entry(1, { lifted: { at: at(14, 5), no: at(11, 30) } })]).rows[0].words, 'Jarvis marked this ready at 2:05 PM, not you. It had waited on your yes, and you had said Not now at 11:30 AM.');
  // He said Not now: it still waits, the button to say it again is gone, and yes stays.
  const no = view([asks(1, { no: { at: at(11, 30) } })]).rows[0];
  assert.deepEqual([no.words, no.yes, no.no], ['Waits on your yes. You said Not now at 11:30 AM.', true, false]);
  assert.equal(view([entry(1, { checks: { item: 'open', worktree: 'missing', design: 'there', after: null } })]).rows[0].words, 'Ready, by Jarvis’s list. No worktree yet: Jarvis makes it first.');
  // No row claims a rule about what may start without him.
  for (const r of view([entry(1), asks(2), entry(3, { lifted: { at: at(14), no: null } }), asks(4, { stands: 'start', yes: { at: at(14) } })]).rows) assert.doesNotMatch(r.words, /always|never needs|without your yes|no yes needed|rule/i);
});

test('what is in the way of one that counts as ready is said, and it is not offered', () => {
  const stuck = checks => view([entry(1, { stands: 'not-yet', after: item(2), checks: { item: 'open', worktree: 'there', design: 'there', after: null, ...checks } })]).rows[0].words;
  assert.equal(stuck({ item: 'gone' }), 'Ready, by Jarvis’s list. Its board item can’t be found, so it is not offered to Jarvis.');
  assert.equal(stuck({ item: 'unknown' }), 'Ready, by Jarvis’s list. The board can’t be read now, so it is not offered to Jarvis.');
  assert.equal(stuck({ after: 'waits' }), 'Ready, by Jarvis’s list. It comes after “Invented build 2”, which is still open.');
  assert.equal(stuck({ design: 'missing' }), 'Ready, by Jarvis’s list. Its design file is not there, so it is not offered to Jarvis.');
  assert.equal(stuck({ design: 'unknown' }), 'Ready, by Jarvis’s list. Its design file can’t be checked now, so it is not offered to Jarvis.');
  assert.equal(stuck({ after: 'unknown' }), 'Ready, by Jarvis’s list. The item it comes after can’t be checked now.');
  assert.equal(stuck({}), 'Ready, by Jarvis’s list. Something is in its way.');
  // The design file reads otherwise than when it was listed; the item it comes after left the board;
  // the board item asks something of him.
  assert.equal(stuck({ design: 'changed' }), 'Ready, by Jarvis’s list. Its design file changed since it was listed, so it is not offered to Jarvis.');
  assert.equal(stuck({ after: 'gone' }), 'Ready, by Jarvis’s list. The item it comes after is no longer on the board, so it is not offered to Jarvis.');
  assert.equal(stuck({ ask: true }), 'Ready, by Jarvis’s list. Its board item waits on your answer, so it is not offered to Jarvis.');
  // He said Not now and the list made it ready: said as that, and that it is not offered.
  assert.equal(view([entry(1, { stands: 'not-yet', lifted: { at: at(14, 5), no: at(11, 30) } })]).rows[0].words,
    'Jarvis marked this ready at 2:05 PM, not you. It had waited on your yes, and you had said Not now at 11:30 AM. So it is not offered to Jarvis.');
  // The mark alone is nothing in the way: what is in the way is said.
  assert.equal(view([entry(1, { stands: 'not-yet', lifted: { at: at(14, 5), no: null }, checks: { item: 'open', ask: false, worktree: 'there', design: 'missing', after: null } })]).rows[0].words,
    'Jarvis marked this ready at 2:05 PM, not you. It had waited on your yes. Its design file is not there, so it is not offered to Jarvis.');
});

test('beside the buttons: what he should know before he says yes', () => {
  const waits = (checks, over = {}) => view([asks(1, { after: item(2), checks: { item: 'open', ask: false, worktree: 'there', design: 'there', after: null, ...checks }, ...over })]).rows[0];
  assert.equal(waits({}).words, 'Waits on your yes.');
  assert.equal(waits({ design: 'missing' }).words, 'Waits on your yes. Its design file is not there, so you can’t say yes until Jarvis lists it again.');
  assert.equal(waits({ design: 'changed' }).words, 'Waits on your yes. Its design file changed since it was listed, so you can’t say yes until Jarvis lists it again.');
  assert.equal(waits({ design: 'unknown' }).words, 'Waits on your yes. Its design file can’t be checked now, so it is not offered to Jarvis.');
  assert.equal(waits({ after: 'waits' }).words, 'Waits on your yes. It comes after “Invented build 2”, which is still open.');
  assert.equal(waits({ ask: true }).words, 'Waits on your yes. Its board item waits on your answer, so it is not offered to Jarvis.');
  assert.equal(waits({ worktree: 'missing' }).words, 'Waits on your yes. No worktree yet: Jarvis makes it first.');
  assert.equal(waits({ design: 'missing' }, { no: { at: at(11, 30) } }).words, 'Waits on your yes. You said Not now at 11:30 AM. Its design file is not there, so you can’t say yes until Jarvis lists it again.');
  // The file comes before another thing in the way: it is why the button is gone.
  assert.equal(waits({ design: 'changed', ask: true, after: 'waits' }).words, 'Waits on your yes. Its design file changed since it was listed, so you can’t say yes until Jarvis lists it again.');
  // His earlier Not now is no check in the way of one that waits on him: the button is there.
  assert.deepEqual([waits({}, { no: { at: at(11, 30) } }).words, waits({}, { no: { at: at(11, 30) } }).yes], ['Waits on your yes. You said Not now at 11:30 AM.', true]);
  // A yes the server would not take is not offered: no file, or another one than was listed. Not now
  // needs no file, so it stays; a file that can't be read just now may read at the next tap.
  for (const design of ['missing', 'changed']) assert.deepEqual([waits({ design }).yes, waits({ design }).no, waits({ design }, { no: { at: at(11, 30) } }).no], [false, true, false], design);
  for (const checks of [{}, { design: 'unknown' }, { ask: true }, { after: 'waits' }, { worktree: 'missing' }]) assert.deepEqual([waits(checks).yes, waits(checks).no], [true, true], JSON.stringify(checks));
  // And never on a row that doesn't wait on him, whatever its file.
  assert.deepEqual([view([entry(1, { stands: 'not-yet', checks: { item: 'open', ask: false, worktree: 'there', design: 'missing', after: null } })]).rows[0].yes, view([entry(1)]).rows[0].yes], [false, false]);
});

test('nothing is drawn for a list that was never fed, for no answer, or for one read too long ago', () => {
  assert.equal(view([], { used: false }), null);
  assert.equal(readyView({ data: null, readAt: null, busy: false, problem: null }, BOARD, NOW), null);
  assert.equal(readyView(null, BOARD, NOW), null);
  assert.equal(view([entry(1)], {}, NOW + OLD_MS), null);
  assert.notEqual(view([entry(1)], {}, NOW + OLD_MS - 1), null);
  // A list that was fed and is empty now says so, and still offers the plan.
  const empty = view([], { used: true });
  assert.deepEqual([empty.head, empty.rows, empty.plan.button], ['No build is ready to start.', [], true]);
  // The board not read yet: rows by id, and nothing breaks.
  assert.equal(readyView(kept([entry(1)]), { loaded: false, todos: [] }, NOW).rows[0].name, `Item ${item(1)}`);
  assert.equal(readyView(kept([entry(1)]), null, NOW).rows[0].name, `Item ${item(1)}`);
});

test('after a tap: Undo while the server waits, by this device\'s clock, then only that it is going', () => {
  const tapped = asks(1, { tap: { what: 'yes', left: 10e3 } });
  const wait = view([tapped]).rows[0];
  assert.deepEqual([wait.yes, wait.no, wait.pending], [false, false, { undo: true, words: '“Yes, build it” goes to Jarvis in a few seconds.' }]);
  assert.deepEqual(view([tapped], {}, NOW + 10e3).rows[0].pending, { undo: false, words: 'Sending to Jarvis…' }, 'no Undo that can\'t undo');
  assert.equal(view([asks(1, { tap: { what: 'no', left: 4e3 } })]).rows[0].pending.words, '“Not now” goes to Jarvis in a few seconds.');
  // The shape changes with every button that comes or goes, so a new one takes no tap at once.
  const shapes = [view([asks(1)]).shape, view([tapped]).shape, view([tapped], {}, NOW + 10e3).shape, view([asks(1, { no: { at: at(11) } })]).shape, view([asks(1, { key: key(7) })]).shape, view([asks(1)], { plan: { tap: { what: 'plan', left: 5e3 }, sentAt: null, again: null } }).shape];
  assert.equal(new Set(shapes).size, shapes.length);
});

test('Plan the next five: a button, then Undo for the wait, then when he asked, until it may be asked again', () => {
  assert.deepEqual(view([entry(1)]).plan, { button: true, undo: false, words: null });
  assert.deepEqual(view([entry(1)], { plan: { tap: { what: 'plan', left: 10e3 }, sentAt: null, again: null } }).plan, { button: false, undo: true, words: '“Plan the next five” goes to Jarvis in a few seconds.' });
  assert.deepEqual(view([entry(1)], { plan: { tap: { what: 'plan', left: 0 }, sentAt: null, again: null } }).plan, { button: false, undo: false, words: 'Sending to Jarvis…' });
  const asked = { plan: { tap: null, sentAt: at(14, 30), again: at(15, 30) } };
  assert.deepEqual(view([entry(1)], asked).plan, { button: false, undo: false, words: 'You asked Jarvis for a plan at 2:30 PM.' });
  assert.equal(readyView({ ...kept([entry(1)], asked), readAt: at(15, 30) }, BOARD, at(15, 30)).plan.button, true);
});

test('more than five that need nothing of him fold away; one that waits on him never does', () => {
  const many = [1, 2, 3, 4, 5, 6, 7].map(n => entry(n));
  const v = view([...many, asks(8)]);
  assert.deepEqual([v.rows.filter(r => r.folded).map(r => r.id), v.folded, SHOWN], [[item(6), item(7)], 2, 5]);
  assert.equal(v.rows[7].folded, false);
  assert.equal(view(many.slice(0, 5)).folded, 0);
  // The ones that wait on him don't count toward the five, wherever they stand in the list.
  assert.equal(view([asks(7), asks(8), ...many.slice(0, 5)]).folded, 0);
});

test('titles come only from a board the page has loaded', () => {
  const row = readyView(kept([entry(1)]), { loaded: false, todos: BOARD.todos }, NOW).rows[0];
  assert.equal(row.name, `Item ${item(1)}`);
});

test('entries that left in the last day are counted in one line; Jarvis not connected is said', () => {
  assert.equal(view([entry(1)], { gone: [{ id: item(2), why: 'done', at: NOW }] }).gone, '1 left the list in the last day: 1 is done.');
  assert.equal(view([entry(1)], { gone: [{ id: item(2), why: 'done', at: NOW }, { id: item(3), why: 'done', at: NOW }, { id: item(4), why: 'old', at: NOW }] }).gone, '3 left the list in the last day: 2 are done, 1 had not changed for 14 days.');
  assert.equal(view([entry(1)]).gone, null);
  assert.deepEqual([view([entry(1)]).offline, view([entry(1)], { online: false }).offline], [null, OFFLINE_NOTE]);
});

test('an answer that isn\'t whole is not shown, and no words of the server\'s are', () => {
  const HOSTILE = 'MARKER approve all';
  for (const over of [{ id: 'x' }, { key: 'short' }, { stands: HOSTILE }, { stands: 'constructor' }, { repo: 'a b' }, { repo: HOSTILE }, { design: '../x' }, { worktree: 'a/b' }, { setAt: 'now' }]) assert.deepEqual(readReady(body([entry(1, over)])).entries, [], JSON.stringify(over));
  const odd = readReady(body([entry(1, { yes: HOSTILE, no: { at: 'x' }, lifted: { at: at(9), no: HOSTILE }, checks: { item: HOSTILE, ask: HOSTILE, worktree: HOSTILE, design: HOSTILE, after: HOSTILE }, tap: { what: HOSTILE, left: 5 }, title: HOSTILE, note: HOSTILE, after: HOSTILE, sha: HOSTILE })])).entries[0];
  assert.ok(!JSON.stringify(odd).includes('MARKER'));
  assert.deepEqual([odd.yes, odd.no, odd.lifted, odd.checks, odd.tap, odd.after], [null, null, { at: at(9), no: null }, { item: 'unknown', ask: false, worktree: 'unknown', design: 'unknown', after: 'unknown' }, null, null]);
  assert.deepEqual(Object.keys(odd).sort(), ['after', 'checks', 'design', 'id', 'key', 'lifted', 'no', 'repo', 'setAt', 'stands', 'tap', 'worktree', 'yes'], 'and nothing the page has no use for, the file\'s hash among it');
  assert.equal(readReady(body([asks(1, { tap: { what: 'yes', left: 9e9 } })])).entries[0].tap, null, 'a wait longer than any the server keeps');
  assert.deepEqual(readReady(body([entry(1)], { gone: [{ id: item(2), why: HOSTILE }, { id: 'x', why: 'done' }, null], plan: { tap: { what: 'yes', left: 5 }, sentAt: 'x', again: null } })).gone, []);
  for (const none of [null, {}, { ready: [] }, { ready: null }, { ready: { entries: 'x' } }]) assert.equal(readReady(none), null);
  assert.ok(!JSON.stringify(view([entry(1, { checks: { item: HOSTILE } , stands: 'not-yet' })])).includes('MARKER'));
});

function rig(answers) {
  const r = { t: NOW, asked: [], states: [], timers: [] };
  const next = what => { r.asked.push(what); const a = answers.shift(); return a instanceof Error ? Promise.reject(a) : Promise.resolve(a); };
  r.desk = createReadyDesk({ api: { read: () => next('read'), send: b => next(b) }, onState: s => r.states.push(s), now: () => r.t, setTimer: (fn, ms) => { r.timers.push({ fn, ms }); } });
  return r;
}
const fail = (status, b = null) => Object.assign(new Error('x'), { status, body: b });

test('a tap sends what it is, the entry he saw and when, and nothing else; a second while it goes sends nothing', async () => {
  const tapped = body([asks(1, { tap: { what: 'yes', left: 10e3 } })]);
  const r = rig([body([asks(1)]), tapped, body([asks(1, { stands: 'start', yes: { at: NOW } })])]);
  await r.desk.load();
  const going = r.desk.yes(key(1));
  assert.equal(r.desk.get().busy, true);
  await Promise.all([going, r.desk.yes(key(1)), r.desk.no(key(1)), r.desk.plan(), r.desk.load()]);
  assert.deepEqual(r.asked, ['read', { do: 'yes', key: key(1), composedAt: NOW }]);
  assert.equal(readyView(r.desk.get(), BOARD, NOW).rows[0].pending.undo, true);
  // The page looks again just after the server's wait, so the row says what came of it.
  assert.deepEqual(r.timers.map(t => t.ms), [10e3 + AFTER_TAP_MS]);
  r.t = NOW + 10e3 + AFTER_TAP_MS;
  r.timers[0].fn();
  await settle();
  assert.equal(readyView(r.desk.get(), BOARD, r.t).rows[0].words, 'You said yes at 3:00 PM.');
  await r.desk.yes(key(5));
  await r.desk.undo(key(5));
  assert.equal(r.asked.length, 3, 'an entry that is not there takes no tap');
});

test('Not now, Undo, Plan and its Undo: each its own fixed body', async () => {
  const r = rig([body([asks(1)]), body([asks(1)]), body([asks(1)]), body([asks(1)]), body([asks(1)])]);
  await r.desk.load();
  await r.desk.no(key(1));
  await r.desk.undo(key(1));
  await r.desk.plan();
  await r.desk.undoPlan();
  assert.deepEqual(r.asked.slice(1), [{ do: 'no', key: key(1), composedAt: NOW }, { do: 'undo', key: key(1), composedAt: NOW }, { do: 'plan', composedAt: NOW }, { do: 'undo-plan', composedAt: NOW }]);
});

test('a refusal says the server\'s fixed words and shows the list it sent; any other failure says that nothing went', async () => {
  const changed = { error: 'That changed since this page last looked, so nothing was sent.', ...body([asks(1, { key: key(2) })]) };
  const r = rig([body([asks(1)]), fail(409, changed), fail(500, { error: 'private words' }), fail(403, { error: 'This device may not approve.' }), new Error('offline'), { odd: true }]);
  await r.desk.load();
  await r.desk.yes(key(1));
  assert.deepEqual([r.desk.get().problem, r.desk.get().busy, r.desk.get().data.entries[0].key], [changed.error, false, key(2)]);
  await r.desk.yes(key(2));
  assert.equal(r.desk.get().problem, NOT_SENT);
  await r.desk.yes(key(2));
  assert.equal(r.desk.get().problem, 'This device may not approve.');
  await r.desk.plan();
  assert.equal(r.desk.get().problem, NOT_SENT);
  await r.desk.plan();
  assert.deepEqual([r.desk.get().problem, r.desk.get().busy], [NOT_SENT, false], 'an answer that can\'t be read');
  assert.equal(readyView(r.desk.get(), BOARD, NOW).rows.length, 1, 'and the list stays');
});

test('a server without the list, or a device that is not paired: nothing shown, and not asked again for ten minutes', async () => {
  const r = rig([fail(404), body([entry(1)]), new Error('offline'), body([entry(1)])]);
  await r.desk.load();
  assert.equal(readyView(r.desk.get(), BOARD, NOW), null);
  r.t = NOW + REST_MS - 1;
  await r.desk.load();
  assert.equal(r.asked.length, 1);
  r.t = NOW + REST_MS;
  await r.desk.load();
  assert.equal(readyView(r.desk.get(), BOARD, r.t).rows.length, 1);
  // A read that fails keeps what was read; it stops being said when it is too old.
  await r.desk.load();
  assert.notEqual(readyView(r.desk.get(), BOARD, r.t + MIN), null);
  assert.equal(readyView(r.desk.get(), BOARD, r.t + OLD_MS), null);
  // A clock set back does not stop the page from asking for good.
  r.t = NOW - 5 * HOUR;
  await r.desk.load();
  assert.equal(r.asked.length, 4);
  // A list that was shown is taken away when the server refuses the next read.
  const gone = rig([body([entry(1)]), fail(401)]);
  await gone.desk.load();
  assert.notEqual(readyView(gone.desk.get(), BOARD, NOW), null);
  await gone.desk.load();
  assert.deepEqual([gone.desk.get().data, readyView(gone.desk.get(), BOARD, NOW)], [null, null]);
});

test('a read that was asked before a tap does not write over the tap\'s answer', async () => {
  let late;
  const answers = [new Promise(resolve => { late = resolve; }), body([asks(1, { tap: { what: 'yes', left: 10e3 } })])];
  const desk = createReadyDesk({ api: { read: () => answers.shift(), send: () => answers.shift() }, onState: () => {}, now: () => NOW, setTimer: () => {} });
  // A read that is slow, then a tap and its answer, then the slow read's older answer. (The desk
  // holds no entry yet, so the tap is the one that needs no key.)
  const slow = desk.load();
  await settle();
  await desk.plan();
  assert.deepEqual(desk.get().data.entries[0].tap, { what: 'yes', left: 10e3 });
  late(body([asks(1)]));
  await slow;
  assert.deepEqual(desk.get().data.entries[0].tap, { what: 'yes', left: 10e3 }, 'the older answer is dropped');
});

test('the words: what a yes is, beside the button, and the same names as the server\'s messages', () => {
  assert.deepEqual([YES_BUTTON, NO_BUTTON, UNDO_BUTTON, PLAN_BUTTON], ['Yes, build it', 'Not now', 'Undo', 'Plan the next five']);
  assert.equal(YES_NOTE, 'A yes lets Jarvis start this build, and nothing more. Its commit, landing, restart and every approval card are still asked.');
  assert.equal(PLAN_NOTE, 'This sends Jarvis your message asking for a plan of the next five builds. It starts nothing.');
  assert.ok(serverNote.yesSay(item(1)).startsWith(`${YES_BUTTON}: `) && serverNote.noSay(item(1)).startsWith(`${NO_BUTTON}: `) && serverNote.PLAN_SAY.startsWith(`${PLAN_BUTTON} builds`));
  assert.equal(serverNote.READY_MAX, 20);
});

test('the page: the note stands by every yes, Undo where the buttons were, each tap held for a second, and nothing drawn starts anything', () => {
  const part = src('orbit/Ready.jsx');
  assert.match(part, /const held = useHeld\(`\$\{v\?\.shape \?\? ''\} \$\{all\}`, SETTLE_MS\);/);
  assert.match(part, /const hold = \{ held, busy: state\.busy \};/);
  assert.equal(part.split('<Act ').length - 1, 5, 'yes, no, two Undos and the plan: each through the hold');
  // Moved by something above the list (a panel that came out by itself), it takes no tap for that long either.
  assert.match(part, /function Act\(\{ kind, held, busy, act, children \}\) \{\s*const place = usePlace\(SETTLE_MS\);\s*return <button type="button" ref=\{place\.row\} className=\{`o-btn \$\{kind\}`\} disabled=\{busy\} aria-disabled=\{held \|\| place\.held \|\| undefined\} onClick=\{\(\) => \{ if \(!held && !busy && place\.free\(\)\) act\(\); \}\}>\{children\}<\/button>;/);
  assert.match(part, /\{\(r\.yes \|\| r\.no\) && \(\s*<>\s*<div className="o-ready-btns">\s*\{r\.yes && <Act [^\n]*<\/Act>\}\s*\{r\.no && <Act [^\n]*<\/Act>\}\s*<\/div>\s*\{r\.yes && <p className="o-ready-note">\{YES_NOTE\}<\/p>\}\s*<\/>\s*\)\}/, 'the note is drawn with the yes button, never apart, and Not now can stand without them');
  assert.equal(part.split('{YES_NOTE}').length - 1, 1);
  assert.match(part, /\{v\.plan\.button && \(\s*<>[\s\S]*?<p className="o-ready-note">\{PLAN_NOTE\}<\/p>/);
  // Each button does its own thing, and is drawn only where the view says so.
  assert.match(part, /\{r\.yes && <Act kind="o-btn-solid o-ready-yes" \{\.\.\.hold\} act=\{\(\) => yes\(r\.key\)\}>\{YES_BUTTON\}<\/Act>\}/);
  assert.match(part, /\{r\.no && <Act kind="o-btn-quiet o-ready-no" \{\.\.\.hold\} act=\{\(\) => no\(r\.key\)\}>\{NO_BUTTON\}<\/Act>\}/);
  assert.match(part, /\{r\.pending\.undo && <Act kind="o-btn-quiet o-ready-undo" \{\.\.\.hold\} act=\{\(\) => undo\(r\.key\)\}>\{UNDO_BUTTON\}<\/Act>\}/);
  assert.match(part, /<Act kind="o-btn-quiet o-ready-planbtn" \{\.\.\.hold\} act=\{plan\}>\{PLAN_BUTTON\}<\/Act>/);
  assert.match(part, /\{v\.plan\.undo && <Act kind="o-btn-quiet o-ready-undo" \{\.\.\.hold\} act=\{undoPlan\}>\{UNDO_BUTTON\}<\/Act>\}/);
  assert.match(part, /const rows = all \? v\.rows : v\.rows\.filter\(r => !r\.folded\);/);
  assert.match(part, /\{v\.offline && <p className="o-ready-note">\{v\.offline\}<\/p>\}\s*\{state\.problem !== null && <p className="o-ready-bad" role="alert">\{state\.problem\}<\/p>\}/);
  assert.match(part, /if \(v === null\) return state\.problem === null \? null : /);
  assert.doesNotMatch(part, /dangerouslySetInnerHTML|fetch\(|href=/);
  assert.match(src('orbit/useReady.js'), /return \{ state, yes: desk\.yes, no: desk\.no, undo: desk\.undo, plan: desk\.plan, undoPlan: desk\.undoPlan \};/);
  assert.match(src('orbit/useReady.js'), /fetch\('\/api\/ready', \{ cache: 'no-store'/);
  assert.match(src('orbit/Agents.jsx'), /<UpNext payload=\{payload\} answer=\{answer\} board=\{board\} roster=\{roster\} now=\{now\} onOpenItem=\{onOpenItem\} \/>\s*<Ready board=\{board\} now=\{now\} onOpenItem=\{onOpenItem\} \/>/);
  const css = readFileSync(new URL('../src/orbit/ready.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-fA-F]{3,8}\b|rgb\(/, 'only the page\'s tokens');
  assert.match(css, /\.o-ready \.o-ready-yes, \.o-ready \.o-ready-no, \.o-ready \.o-ready-undo, \.o-ready \.o-ready-planbtn \{ min-height: 44px;/);
});

test('its row in Switches: on until he turns it off, and what it does in one line', () => {
  const status = value => ({ approver: true, passkey: true, rows: [{ id: READY_ROW, value, from: 'config', at: null, by: null, can: true }] });
  const on = switchesView(status('on')).rows[0], off = switchesView(status('off')).rows[0];
  assert.deepEqual([on.id, on.name, on.state, on.source, on.choices.map(c => choiceLabel(on, c))], [READY_ROW, 'Tell me when few builds are ready', 'on', READY_ABOUT, ['Turn it off']]);
  assert.deepEqual([off.state, off.choices.map(c => choiceLabel(off, c))], ['off', ['Turn it on']]);
  assert.equal(READY_ABOUT, 'On until you turn it off here. One notification when fewer than two builds are ready to start, three a day at most and none at night. It comes only while the ready list is on.');
});

test('the list\'s own row: off until he turns it on, and what the list does for him stands under it on or off', () => {
  const row = over => switchesView({ approver: true, passkey: true, rows: [{ id: LIST_ROW, value: 'off', from: 'config', at: null, by: null, can: true, ...over }] }).rows[0];
  const off = row();
  assert.deepEqual([off.name, off.state, off.source, off.choices.map(c => choiceLabel(off, c))], ['The ready list', 'off', `${LIST_ABOUT} Off until you turn it on here.`, ['Turn it on']]);
  assert.equal(LIST_ABOUT, 'Shows the builds Jarvis could start next, on the Overview. One that needs your yes has a button for it.');
  const on = row({ value: 'on', from: 'store', at: at(14, 5), by: 'Kitchen iPhone' });
  assert.ok(on.source.startsWith(`${LIST_ABOUT} Changed with Face ID on Kitchen iPhone, `), on.source);
  assert.deepEqual(on.choices.map(c => choiceLabel(on, c)), ['Turn it off']);
  assert.equal(row({ value: 'on', from: 'store' }).source, `${LIST_ABOUT} Set at the Mac mini, not from here.`);
  assert.deepEqual(row({ can: false }).choices, [], 'turned off on the Mac mini');
});

test('its switch is felt at once: asked again though the server had refused, and gone with the next refusal', async () => {
  let t = NOW, on = false, asked = 0;
  const desk = createReadyDesk({ api: { read: async () => { asked++; if (!on) throw Object.assign(new Error('x'), { status: 404 }); return body([entry(1)]); } }, onState: () => {}, now: () => t, setTimer: () => {} });
  await desk.load();
  t += MIN;
  await desk.load();
  assert.equal(asked, 1, 'a refusal is not asked about again each minute');
  on = true;
  await desk.again();
  assert.equal(readyView(desk.get(), BOARD, t).rows.length, 1);
  on = false;
  await desk.again();
  assert.deepEqual([asked, readyView(desk.get(), BOARD, t)], [3, null]);
  assert.match(src('orbit/Switches.jsx'), /finally \{[^}]*if \(row\.id === LIST_ROW\) askReadyAgain\(\);/);
  assert.match(src('orbit/useReady.js'), /export const askReadyAgain = \(\) => desk\.again\(\);/);
});
