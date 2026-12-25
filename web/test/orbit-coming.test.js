// "A tap is coming" on the page (src/lib/orbit/coming.js, Coming.jsx, useComing.js; NEXT §203), and
// the button that keeps On the desk awake. Every time and card is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { byWords, comingView, createComingDesk, HOUR_BUTTON, HOUR_NOTE, KIND_WORDS, NO_COMING, NOT_SENT, OLD_MS, readComing, REST_MS, STAYS_MS, UNDO_BUTTON, UNDO_NOTE } from '../src/lib/orbit/coming.js';
import { choiceLabel, COMING_ROW, switchesView } from '../src/lib/orbit/switches.js';
import { createWakeLock } from '../src/lib/orbit/wake-lock.js';
import { AWAKE_BUTTON } from '../src/lib/orbit/stand.js';

const MIN = 60e3, HOUR = 60 * MIN;
const at = (h, m = 0, day = 23) => new Date(2026, 11, day, h, m).getTime();
const ID = '0123456789abcdef';
const NOW = at(15, 0);
const src = p => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const line = (over = {}) => ({ id: ID, kind: 'land', at: at(15, 40), count: 3, ...over });
const kept = (l = {}, over = {}) => ({ ...NO_COMING, line: line(l), readAt: NOW, busy: false, problem: null, ...over });
const said = v => (v === null ? null : `${v.lead} ${v.words}`);
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

test('the line: about when, for what, and how many more by when', () => {
  assert.equal(said(comingView(kept(), NOW)), 'A tap is coming: about 3:40 PM, to land a build. 2 more before 5 PM.');
  assert.equal(said(comingView(kept({ count: 1 }), NOW)), 'A tap is coming: about 3:40 PM, to land a build.');
  assert.equal(said(comingView(kept({ kind: 'restart', count: 2 }), NOW)), 'A tap is coming: about 3:40 PM, to restart something on the Mac mini. 1 more before 5 PM.');
  assert.deepEqual(Object.values(KIND_WORDS), ['to land a build', 'to restart something on the Mac mini', 'to start an agent', 'to commit work', 'for another step']);
  for (const kind of Object.keys(KIND_WORDS)) for (const now of [NOW, at(15, 45)]) for (const hour of [null, { at: NOW, until: NOW + HOUR }]) assert.match(said(comingView(kept({ kind }, { hour, readAt: now }), now)), /about 3:40 PM/, 'never a time to the minute without it');
});

test('the hour by which the rest have come: the end of the hour after the first, rounded up', () => {
  assert.deepEqual([at(15, 40), at(15), at(15, 1), at(10, 30), at(11), at(22, 30), at(23), at(23, 40), at(7, 5)].map(byWords), ['5 PM', '4 PM', '5 PM', 'noon', 'noon', 'midnight', 'midnight', '1 AM', '9 AM']);
});

test('the next day is said', () => {
  const now = at(22, 30);
  assert.equal(said(comingView(kept({ at: at(7, 5, 24), count: 1 }, { readAt: now }), now)), 'A tap is coming: about 7:05 AM tomorrow, to land a build.');
});

test('just after midnight, one that was due before it is not tomorrow\'s', () => {
  const now = at(0, 10, 24), l = { at: at(23, 50), count: 1 };
  assert.equal(said(comingView(kept(l, { readAt: now }), now)), 'A tap is coming: it was due about 11:50 PM, to land a build.');
  assert.equal(said(comingView(kept(l, { readAt: now, hour: { at: at(23, 30), until: at(0, 30, 24) } }), now)), 'You asked for an hour, until 12:30 AM. A tap was coming about 11:50 PM, to land a build.');
});

test('past its time it says so, and it goes 30 minutes after, or when nothing was read for five', () => {
  const v = t => comingView(kept({}, { readAt: t }), t);
  assert.equal(said(v(at(15, 41))), 'A tap is coming: it was due about 3:40 PM, to land a build. 2 more before 5 PM.');
  assert.ok(v(at(15, 40) + STAYS_MS - 1));
  assert.equal(v(at(15, 40) + STAYS_MS), null);
  assert.ok(comingView(kept(), NOW + OLD_MS - 1));
  assert.equal(comingView(kept(), NOW + OLD_MS), null);
  assert.equal(comingView({ ...kept(), readAt: null }, NOW), null);
  assert.equal(comingView({ ...kept(), line: null }, NOW), null);
});

test('Not for an hour is offered under an hour before, and afterwards the line says he asked', () => {
  assert.equal(comingView(kept({ at: NOW + HOUR }), NOW).button, false);
  assert.equal(comingView(kept({ at: NOW + HOUR - 1 }), NOW).button, true);
  assert.equal(comingView(kept({}, { readAt: at(15, 50) }), at(15, 50)).button, true, 'one that is late too');
  const hour = { at: NOW, until: NOW + HOUR };
  const v = comingView(kept({}, { hour }), NOW);
  assert.deepEqual([said(v), v.button, v.note], ['You asked for an hour, until 4:00 PM. A tap was coming about 3:40 PM, to land a build.', false, null]);
  assert.match(comingView(kept({}, { hour, online: false }), NOW).note, /isn’t connected/);
  // One after his hour is a line like any other, and so is one when the hour is over.
  assert.equal(comingView(kept({ at: NOW + HOUR }, { hour }), NOW).asked, false);
  assert.equal(comingView(kept({}, { hour: { at: NOW - HOUR, until: NOW } }), NOW).asked, false);
  assert.equal(comingView(kept({}, { hour: { at: at(14, 50), until: at(15, 50) }, readAt: at(15, 50) }), at(15, 50)).asked, false, 'over, with the line still there');
  assert.equal(HOUR_BUTTON, 'Not for an hour');
  assert.match(HOUR_NOTE, /It answers no card\.$/);
});

test('an answer that isn\'t whole is not shown', () => {
  const body = (l, more = {}) => ({ coming: { line: l, hour: null, online: true, ...more } });
  assert.deepEqual(readComing(body(line())), { line: line(), hour: null, online: true });
  for (const over of [{ id: 'x' }, { kind: 'MARKER' }, { kind: 'constructor' }, { at: 'soon' }, { count: 0 }, { count: 10 }]) assert.equal(readComing(body(line(over))).line, null, JSON.stringify(over));
  assert.equal(readComing(body(line(), { hour: { at: 1 } })).hour, null);
  for (const none of [null, {}, { coming: [] }, { coming: null }]) assert.equal(readComing(none), null);
});

function rig(answers) {
  const r = { t: NOW, asked: [], states: [], quiet: false };
  const next = what => { r.asked.push(what); const a = answers.shift(); return a instanceof Error ? Promise.reject(a) : Promise.resolve(a); };
  r.desk = createComingDesk({ api: { read: () => next('read'), hour: b => next(b) }, onState: s => r.states.push(s), now: () => r.t, quiet: () => r.quiet });
  return r;
}
const fail = (status, body = null) => Object.assign(new Error('x'), { status, body });
const answer = (l, hour = null) => ({ coming: { line: l, hour, online: true } });

test('a tap sends the line he saw and when; a second one while it goes sends nothing', async () => {
  const r = rig([answer(line()), answer(line(), { at: NOW, until: NOW + HOUR })]);
  await r.desk.load();
  const going = r.desk.hour(ID);
  assert.equal(r.desk.get().busy, true);
  const others = [r.desk.hour(ID), r.desk.load()];
  await Promise.all([going, ...others]);
  assert.deepEqual(r.asked, ['read', { id: ID, composedAt: NOW }]);
  assert.equal(comingView(r.desk.get(), NOW).asked, true);
  await r.desk.hour('fedcba9876543210');
  assert.equal(r.asked.length, 2, 'a line that is not there takes no tap');
});

test('Undo sends the line he saw and that it is an undo, once, and the line is as before', async () => {
  const hour = { at: NOW, until: NOW + HOUR };
  const r = rig([answer(line(), hour), answer(line())]);
  await r.desk.load();
  await Promise.all([r.desk.undo(ID), r.desk.undo(ID), r.desk.hour(ID)]);
  assert.deepEqual(r.asked, ['read', { id: ID, undo: true, composedAt: NOW }]);
  const v = comingView(r.desk.get(), NOW);
  assert.deepEqual([v.asked, v.button], [false, true]);
  assert.deepEqual([UNDO_BUTTON, UNDO_NOTE], ['Undo', 'Undo tells Jarvis that he needn’t wait. It answers no card.']);
});

test('a tap that is refused or does not go says so, and the line is as it is now', async () => {
  const r = rig([answer(line()), fail(409, { error: 'That changed.', ...answer(null) }), answer(null)]);
  await r.desk.load();
  await r.desk.hour(ID);
  assert.deepEqual([r.desk.get().line, r.desk.get().problem, r.desk.get().busy], [null, 'That changed.', false]);
  await r.desk.load();
  assert.equal(r.desk.get().problem, null, 'gone at the next look');
  const s = rig([answer(line()), new TypeError('failed'), answer(line()), answer(line({ id: 'fedcba9876543210' }))]);
  await s.desk.load();
  await s.desk.hour(ID);
  assert.deepEqual([s.desk.get().problem, s.desk.get().busy, comingView(s.desk.get(), NOW).button], [NOT_SENT, false, true]);
  await s.desk.load();
  assert.equal(s.desk.get().problem, NOT_SENT, 'it stands beside its own line');
  await s.desk.load();
  assert.equal(s.desk.get().problem, null, 'and not beside another');
});

test('a refused read rests ten minutes and shows nothing; a failed one keeps what was read; none goes during the check', async () => {
  const r = rig([answer(line()), new TypeError('x'), fail(401), answer(line())]);
  await r.desk.load();
  await r.desk.load();
  assert.ok(r.desk.get().line);
  await r.desk.load();
  assert.equal(r.desk.get().line, null);
  await r.desk.load();
  assert.equal(r.asked.length, 3);
  r.t += REST_MS;
  r.quiet = true;
  await r.desk.load();
  assert.equal(r.asked.length, 3);
  r.quiet = false;
  await r.desk.load();
  assert.ok(r.desk.get().line);
});

test('a slow read that a tap overtook does not undo it', async () => {
  let go;
  const r = rig([answer(line()), new Promise(ok => { go = ok; }), answer(line(), { at: NOW, until: NOW + HOUR })]);
  await r.desk.load();
  const slow = r.desk.load();
  await r.desk.hour(ID);
  go(answer(line()));
  await slow;
  assert.ok(r.desk.get().hour);
});

test('its row in Switches', () => {
  const rows = over => [{ id: 'coming', value: 'on', from: 'config', at: null, by: null, odd: false, can: true, ...over }];
  const row = over => switchesView({ store: 'none', approver: true, passkey: true, notReady: [], rows: rows(over) }).rows[0];
  const on = row(), off = row({ value: 'off', from: 'store' });
  assert.deepEqual([on.id, on.name, on.state, on.source, on.choices.map(c => choiceLabel(on, c))], [COMING_ROW, 'Tell me a card is coming', 'on', 'On until you turn it off here.', ['Turn it off']]);
  assert.deepEqual(off.choices.map(c => choiceLabel(off, c)), ['Turn it on']);
  assert.match(src('orbit/Switches.jsx'), /if \(row\.id === FRONT_ROW \|\| row\.id === COMING_ROW\) hand\.again\(\);/);
});

test('the page: drawn over what comes next and On the desk, where its button never leaves the screen; it settles first and touches no card', () => {
  const part = src('orbit/Coming.jsx');
  assert.match(part, /const held = useHeld\([^\n]*, SETTLE_MS\);/);
  assert.match(part, /onClick=\{\(\) => \{ if \(!held\) hour\(v\.id\); \}\}/);
  assert.match(part, /\{v\.asked && \(\s*<>\s*<button type="button" className="o-btn o-btn-quiet o-coming-hour" disabled=\{state\.busy\} aria-disabled=\{held \|\| undefined\} onClick=\{\(\) => \{ if \(!held\) undo\(v\.id\); \}\}>/);
  assert.match(src('orbit/useComing.js'), /return \{ state, hour: desk\.hour, undo: desk\.undo \};/);
  assert.match(src('orbit/UpNext.jsx'), /items\.length === 0\) return coming;/, 'with nothing else to say too');
  assert.match(src('orbit/Stand.jsx'), /<div className="o-stand-rest">\s*<Coming payload=\{payload\} now=\{now\} className="o-stand-ask" \/>/);
  for (const f of ['orbit/Coming.jsx', 'orbit/useComing.js', 'lib/orbit/coming.js']) assert.doesNotMatch(src(f), /verdict|\/api\/chat|allow|deny|dangerouslySetInnerHTML/i, f);
});

// ---- Keep this screen on ----

test('Keep this screen on asks inside the tap itself, and says whether it is on', async () => {
  let asked = 0, yes = false;
  const said = [];
  const ctl = createWakeLock({
    request: async () => { asked += 1; if (!yes) throw new Error('NotAllowedError'); return { addEventListener() {}, release: async () => {}, released: false }; },
    shown: () => true, onState: s => said.push(s), setTimer: () => 1, clearTimer: () => {}
  });
  ctl.start(); await settle();
  assert.deepEqual([asked, ctl.get()], [1, 'none']);
  const no = ctl.tapped();
  assert.equal(asked, 2, 'before the tap is over');
  assert.equal(await no, false);
  yes = true;
  const on = ctl.tapped();
  assert.equal(asked, 3);
  assert.deepEqual([await on, ctl.get()], [true, 'on']);
  assert.equal(await ctl.tapped(), true);
  assert.equal(asked, 3, 'one lock is enough');
});

test('a tap while an ask is still out asks again at once, and the older one\'s lock is let go', async () => {
  const outs = [], locks = [];
  const ctl = createWakeLock({
    request: () => new Promise(ok => outs.push(() => { const l = { let: 0, addEventListener() {}, release: async () => { l.let += 1; } }; locks.push(l); ok(l); })),
    shown: () => true, setTimer: () => 1, clearTimer: () => {}
  });
  ctl.start(); await settle();
  const tapped = ctl.tapped();
  assert.equal(outs.length, 2);
  outs[1](); assert.equal(await tapped, true);
  outs[0](); await settle();
  assert.deepEqual([locks.map(l => l.let), ctl.get()], [[0, 1], 'on']);
});

test('the button is in the line\'s place only when the browser could keep the screen on, and its tap stays on the screen', () => {
  const stand = src('orbit/Stand.jsx');
  assert.equal(AWAKE_BUTTON, 'Keep this screen on');
  assert.match(stand, /const stayOn = e => \{\s*e\.stopPropagation\(\);\s*askAwake\(\)/, 'nothing is waited for before the ask');
  assert.match(stand, /\{awake === 'none' && canAsk && <button type="button" className="o-stand-back o-stand-awake" onClick=\{stayOn\}>\{AWAKE_BUTTON\}<\/button>\}/);
  assert.match(stand, /awake === 'none' && canAsk \? \(refusedOn \? AWAKE_REFUSED : null\) : awakeWords/);
  assert.match(src('orbit/useWakeLock.js'), /const ask = useCallback\(\(\) => ctlRef\.current\?\.tapped\(\) \?\? Promise\.resolve\(false\), \[\]\);/);
});
