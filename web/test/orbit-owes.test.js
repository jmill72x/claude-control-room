// "Jarvis owes you" on the page (src/lib/orbit/owes.js, orbit/Owes.jsx). Every promise is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createOwesDesk, OLD_MS, owesMorning, owesView, readOwes, REST_MS, SHOWN } from '../src/lib/orbit/owes.js';

const MIN = 60e3, HOUR = 60 * MIN;
const T0 = new Date(2026, 4, 6, 15, 0).getTime(); // a Wednesday, 3 PM on this machine's clock
const at = (d, h, m = 0) => new Date(2026, 4, d, h, m).getTime();
const ID = n => n.toString(16).padStart(8, '0');
const e = (n, more = {}) => ({ id: ID(n), label: `thing ${n}`, saidAt: at(6, 14, 10), at: null, on: null, late: null, ...more });
const kept = (open, more = {}) => ({ open, dropped: [], readAt: T0, ...more });
const sub = (more, now = T0) => owesView(kept([e(1, more)], { readAt: now }), now).rows[0].sub;

test('nothing written down, nothing read or read too long ago: no list, and never a word that nothing is owed', async () => {
  assert.equal(owesView(kept([]), T0), null);
  assert.equal(owesView(kept([e(1, { at: T0 })], { readAt: null }), T0), null);
  assert.equal(owesView(kept([e(1, { at: T0 })]), T0 + OLD_MS), null);
  assert.equal(owesMorning(kept([e(1, { at: T0, late: { at: at(5, 20), why: 'time' } })]), T0 + OLD_MS), null);
  for (const f of ['../src/lib/orbit/owes.js', '../src/orbit/Owes.jsx']) assert.doesNotMatch((await readFile(new URL(f, import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, ''), /nothing/i);
});

test('each says what it waits on, by when, and when it was said', () => {
  assert.equal(sub({ at: at(6, 16) }), 'By 4:00 PM. Said 2:10 PM.');
  assert.equal(sub({ at: at(7, 9) }), 'By tomorrow, 9:00 AM. Said 2:10 PM.');
  assert.equal(sub({ at: at(8, 9) }), 'By Fri, May 8, 9:00 AM. Said 2:10 PM.');
  assert.equal(sub({ at: at(6, 14, 55) }), 'Due 2:55 PM. Said 2:10 PM.', 'its time went by a moment ago');
  assert.equal(sub({ on: 'run' }), 'When an agent’s run ends. Said 2:10 PM.');
  assert.equal(sub({ on: 'item' }), 'When an item on the board is done. Said 2:10 PM.');
  assert.equal(sub({ on: 'update', at: at(6, 18) }), 'When JarvisOS is updated, by 6:00 PM at the latest. Said 2:10 PM.');
  assert.equal(sub({ on: 'update', at: at(6, 18) }, at(7, 8)), 'Due yesterday, 6:00 PM. Said yesterday, 2:10 PM.');
});

test('a late one says so, and why', () => {
  const late = why => ({ late: { at: T0 - MIN, why } });
  assert.equal(sub({ at: at(6, 14, 30), ...late('time') }), 'Late: it was due 2:30 PM. Said 2:10 PM.');
  assert.equal(sub({ on: 'run', ...late('quiet') }), 'Late: the run it waits on went quiet. Said 2:10 PM.');
  assert.equal(sub({ on: 'run', at: at(9, 9), ...late('gone') }), 'Late: the run it waits on can’t be found. Said 2:10 PM.');
  assert.equal(sub({ on: 'item', ...late('gone') }), 'Late: the board item it waits on is gone. Said 2:10 PM.');
  assert.equal(sub({ on: 'run', ...late('trouble') }), 'Late: the run it waits on ended with trouble. Said 2:10 PM.');
  assert.equal(sub({ on: 'update', ...late('long') }), 'Late: it has waited 13 days, and goes from here after 14. Said 2:10 PM.');
  for (const why of ['a new reason', 'constructor']) assert.equal(sub({ on: 'item', ...late(why) }), 'Late. Said 2:10 PM.');
});

test('the late ones first, the longest late on top, then the soonest due, then those with a tie alone', () => {
  const view = owesView(kept([e(1, { on: 'run' }), e(2, { at: at(9, 9) }), e(3, { at: at(6, 16) }), e(4, { at: 1, late: { at: at(6, 12), why: 'time' } }), e(5, { at: 1, late: { at: at(5, 12), why: 'time' } }), e(6, { on: 'item', saidAt: at(1, 9) })]), T0);
  assert.deepEqual(view.rows.map(r => r.id), [5, 4, 3, 2, 6, 1].map(ID));
  assert.deepEqual(view.rows.map(r => r.late), [true, true, false, false, false, false]);
  assert.ok(SHOWN >= 3 && SHOWN <= 5);
});

test('one dropped is said, with no promise left too', () => {
  assert.deepEqual(owesView(kept([], { dropped: [{ id: ID(1), label: 'thing', at: T0 }] }), T0), { rows: [], dropped: [{ id: ID(1), label: 'thing' }] });
});

test('This morning counts what was late before 7 AM today and still is', () => {
  const list = [e(1, { at: 1, late: { at: at(5, 21), why: 'time' } }), e(2, { at: 1, late: { at: at(6, 6, 59), why: 'time' } }), e(3, { at: 1, late: { at: at(6, 7), why: 'time' } }), e(4, { at: at(7, 9) })];
  assert.equal(owesMorning(kept(list), T0), '2 things Jarvis owes you are late.');
  assert.equal(owesMorning(kept(list.slice(1)), T0), '1 thing Jarvis owes you is late.');
  assert.equal(owesMorning(kept(list.slice(2)), T0), null);
  const early = at(6, 6, 30);
  assert.equal(owesMorning(kept([e(1, { at: 1, late: { at: at(6, 1), why: 'time' } })], { readAt: early }), early), '1 thing Jarvis owes you is late.');
});

test('the answer is read part by part; what is not whole is not shown, and markup stays words', () => {
  const good = e(1, { label: '<img src=x onerror=1> **bold**', at: T0 });
  assert.deepEqual(readOwes({ owes: { open: [good, e(2, { label: '' }), e(3, { label: 'x'.repeat(81) }), e(4, { on: 'constructor' }), e(5, { late: 'x' }), { ...e(6), id: 'x' }, { ...e(7), saidAt: 'now' }, null], dropped: [{ id: ID(8), label: 'd', at: T0 }, { id: ID(9) }] } }), { open: [good], dropped: [{ id: ID(8), label: 'd', at: T0 }] });
  for (const body of [null, {}, { owes: [] }, { owes: { open: [] } }, { owes: { open: {}, dropped: [] } }]) assert.equal(readOwes(body), null);
  assert.equal(owesView(kept([good]), T0).rows[0].label, good.label);
});

test('the desk: a refusal empties it and rests, a stumble keeps it, an answer overtaken is dropped', async () => {
  let t = T0, next = async () => ({ owes: { open: [e(1, { at: T0 })], dropped: [] } }), asked = 0, busy = false;
  const desk = createOwesDesk({ read: () => { asked++; return next(); }, onState: () => {}, now: () => t, quiet: () => busy });
  await desk.load();
  assert.equal(desk.get().open.length, 1);
  next = async () => { throw Object.assign(new Error('x'), { status: 503 }); };
  await desk.load();
  next = async () => ({ odd: true });
  await desk.load();
  assert.deepEqual([desk.get().open.length, desk.get().readAt], [1, T0]);
  busy = true;
  await desk.load();
  busy = false;
  assert.equal(asked, 3);
  let give;
  next = () => new Promise(r => { give = r; });
  const slow = desk.load(), old = give;
  next = async () => ({ owes: { open: [], dropped: [] } });
  await desk.load();
  old({ owes: { open: [e(1, { at: T0 })], dropped: [] } });
  await slow;
  assert.deepEqual(desk.get().open, []);
  next = async () => { throw Object.assign(new Error('x'), { status: 401 }); };
  await desk.load();
  assert.equal(desk.get().readAt, null);
  const n = asked;
  t += REST_MS - 1;
  await desk.load();
  assert.equal(asked, n);
  t += 1;
  await desk.load();
  assert.equal(asked, n + 1);
});

test('its place: under what waits on him, in a net, its labels drawn as text, and in This morning only beside the brief', async () => {
  const read = f => readFile(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  const [jsx, overview, morning, hook] = await Promise.all(['Owes.jsx', 'Overview.jsx', 'Morning.jsx', 'useOwes.js'].map(read));
  assert.match(overview, /k === 'waiting' \? \[parts\[k\], desks, week, owes, without\]/);
  assert.match(morning, /\{takesThree\(view\) && <OwesMorning now=\{now\} \/>\}/);
  assert.match(jsx, /export const Owes = props => <Net kind="strip" fallback=\{null\}>/);
  assert.match(jsx, /export const OwesMorning = props => <Net kind="strip" fallback=\{null\}>/);
  assert.doesNotMatch(jsx, /dangerouslySetInnerHTML|href|Markdown|fetch\(/);
  assert.equal(jsx.match(/<button/g).length, 1);
  assert.equal(hook.match(/fetch\(/g).length, 1);
  assert.doesNotMatch(hook, /method:/);
});
