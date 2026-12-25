// "Try it once" on the Overview (src/lib/orbit/try-once.js, TryOnce.jsx, useTried.js; NEXT §188):
// which rows show where, what is said of each, that it never nags, and what Something's off takes
// along. The rows used here are invented; the real list is held to its rules at the end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GROUP, SHOWN_DAYS, TRY_HOLD_MS, TRY_ROWS, askTry, cleanTried, saidLine, triedWords, tryDevice, tryName, tryView } from '../src/lib/orbit/try-once.js';
import { homeSections } from '../src/lib/orbit/home.js';
import { canRef, refBody, refHash, refLine, refNote, refOn } from '../src/lib/orbit/ask-about.js';
import { createDraft } from '../src/lib/orbit/chat-draft.js';
import { sendBody } from '../src/lib/orbit/chat.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const NOW = new Date(2026, 4, 10, 15).getTime(); // 10 May 2026, local
const row = (id, more = {}) => ({ id, name: `Thing ${id}`, say: `Look at ${id} on the {device}.`, on: ['iphone', 'ipad'], to: 'board', since: '2026-05-08', ...more });
const ROWS = ['a1', 'b1', 'c1', 'd1', 'e1'].map(id => row(id));
const none = rows => Object.fromEntries(rows.map(r => [r.id, { hidden: false }]));
const view = (more = {}) => tryView({ tried: { ...none(more.rows ?? ROWS), ...more.said }, on: 'iphone', app: true, now: NOW, rows: ROWS, ...more });
const ids = v => v?.rows.map(r => r.id) ?? null;

// ---- never a nag ----

test('three at a time, and the count only goes down: the next ones wait for a later visit', () => {
  assert.equal(GROUP, 3);
  assert.deepEqual([view().title, ids(view())], ['New: 3 things to try', ['a1', 'b1', 'c1']]);
  const said = { b1: { hidden: false, iphone: 'worked' } };
  // On this visit the answered row stays in its place, with nothing new under it.
  const here = view({ said, held: ['b1'] });
  assert.deepEqual([here.title, ids(here), here.rows.map(r => r.done), here.rows.map(r => r.undo)], ['New: 2 things to try', ['a1', 'b1', 'c1'], [false, true, false], [false, true, false]]);
  assert.deepEqual([view({ said }).title, ids(view({ said }))], ['New: 2 things to try', ['a1', 'c1']], 'gone on the next visit, and none fills its place');
  const all = { a1: { hidden: true }, b1: { hidden: false, iphone: 'worked' }, c1: { hidden: false, iphone: 'off' } };
  const over = view({ said: all, held: ['a1', 'b1', 'c1'] });
  assert.deepEqual([over.title, over.n, ids(over)], ['That was all to try for now', 0, ['a1', 'b1', 'c1']]);
  assert.deepEqual([view({ said: all }).title, ids(view({ said: all }))], ['New: 2 things to try', ['d1', 'e1']], 'the next group, on a later visit');
  assert.equal(view({ said: { ...all, d1: { hidden: true }, e1: { hidden: false, iphone: 'worked' } } }), null, 'and then nothing at all');
  assert.equal(view({ rows: ROWS.slice(0, 1) }).title, 'New: 1 thing to try');
  // This morning comes up while he answers the second group: its row in the first waits.
  const late = [row('ear', { to: 'morning' }), ...ROWS];
  const ear = { rows: late, said: { a1: { hidden: true }, b1: { hidden: true }, c1: { hidden: false, iphone: 'worked' } }, here: { morning: true } };
  assert.deepEqual([ids(view({ ...ear, held: ['c1'] })), ids(view(ear))], [['c1', 'd1', 'e1'], ['ear']]);
});

test('nothing shows without the server, on a device with none, or for a row the server does not know', () => {
  assert.equal(view({ tried: null }), null, 'not paired, an older server, or not read yet');
  assert.equal(view({ on: null }), null);
  assert.equal(view({ on: 'mac' }), null);
  assert.equal(view({ rows: [] }), null);
  assert.deepEqual(ids(view({ tried: none([ROWS[1]]) })), ['b1'], 'a page newer than the server');
});

test('a row shows only where its thing is, and for a month at most', () => {
  const rows = [row('app', { app: true }), row('pad', { on: ['ipad'] }), row('ear', { to: 'morning' })];
  assert.deepEqual(ids(view({ rows, here: { morning: true } })), ['app', 'ear']);
  assert.deepEqual(ids(view({ rows, app: false, here: { morning: true } })), ['ear'], 'in a browser tab');
  assert.deepEqual(ids(view({ rows, here: {} })), ['app'], 'with no This morning');
  assert.deepEqual(ids(view({ rows, on: 'ipad', here: {} })), ['app', 'pad']);
  const on = day => ids(view({ rows: [row('old')], now: new Date(2026, 4, 8 + day, 9).getTime() }));
  assert.equal(SHOWN_DAYS, 31);
  assert.deepEqual([on(0), on(30), on(32)], [['old'], ['old'], null]);
});

test('it stands under all that waits on him, folded, with no timer and no storage', () => {
  assert.deepEqual(homeSections(undefined, true, true, true), ['waiting', 'headsup', 'morning', 'tryonce', 'usage', 'schedule', 'agents']);
  assert.deepEqual(homeSections(undefined, false, false, true), ['waiting', 'tryonce', 'usage', 'schedule', 'agents']);
  for (const v of [undefined, false, 1, 'yes']) assert.ok(!homeSections(undefined, false, false, v).includes('tryonce'));
  const hook = src('orbit/useTried.js');
  assert.match(hook, /const \[open, setOpen\] = useState\(false\)/);
  assert.doesNotMatch(hook, /setInterval|setTimeout|localStorage|sessionStorage|Notification|setAppBadge/);
  // One read for each time the Overview comes into view, and the answered rows go as it leaves.
  assert.match(hook, /\n {4}return \(\) => \{ setHeld\(\[\]\); setNote\(null\); setRead\(false\); \};\n {2}\}, \[shown, on, at\]\);/);
  const app = src('orbit/OrbitApp.jsx');
  assert.match(app, /const tries = useTried\(\{ active: isOverview \|\| isChat, at: route\.tab \}\);/);
  assert.match(src('orbit/Overview.jsx'), /homeSections\(payload\?\.loops, heads !== null, morning !== null, trying !== null\)/);
  assert.doesNotMatch(src('orbit/needsCount.js'), /tr(?:y|ied)/i, 'and it is in no count of what needs him');
});

// ---- each device for itself ----

test('what worked where is said, and what was not tried', () => {
  const said = r => saidLine(ROWS[0], { a1: { hidden: false, ...r } });
  assert.equal(said({}), null);
  assert.equal(said({ iphone: 'worked' }), 'Worked on the iPhone. Not tried on the iPad yet.');
  assert.equal(said({ ipad: 'worked' }), 'Worked on the iPad. Not tried on the iPhone yet.');
  assert.equal(said({ iphone: 'worked', ipad: 'worked' }), 'Worked on the iPhone and the iPad.');
  assert.equal(said({ iphone: 'off' }), 'Something was off on the iPhone; Jarvis has your words. Not tried on the iPad yet.');
  assert.equal(said({ iphone: 'worked', ipad: 'off' }), 'Worked on the iPhone. Something was off on the iPad; Jarvis has your words.');
  assert.equal(said({ hidden: true, iphone: 'worked' }), 'Hidden on all your devices.');
  assert.equal(saidLine(row('x', { on: ['iphone'] }), { x: { hidden: false, iphone: 'worked' } }), 'Worked on the iPhone.', 'none is named that it is not on');
  // Worked on the iPhone: the iPad still shows it, and says so.
  const other = view({ said: { a1: { hidden: false, iphone: 'worked' } }, on: 'ipad' });
  assert.deepEqual([other.rows[0].id, other.rows[0].done, other.rows[0].said], ['a1', false, 'Worked on the iPhone. Not tried on the iPad yet.']);
  assert.equal(other.rows[0].say, 'Look at a1 on the iPad.');
  // Hidden goes everywhere; a message that went can't be undone from here.
  assert.ok(!ids(view({ said: { a1: { hidden: true } }, on: 'ipad' })).includes('a1'));
  assert.equal(view({ said: { a1: { hidden: false, iphone: 'off' } }, held: ['a1'] }).rows[0].undo, false);
});

test('which device this is, and what the server said, checked', () => {
  const ua = s => tryDevice({ userAgent: s, maxTouchPoints: 0 });
  assert.equal(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X)'), 'iphone');
  assert.equal(tryDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', maxTouchPoints: 5 }), 'ipad');
  assert.equal(ua('Mozilla/5.0 (Macintosh; Intel Mac OS X)'), 'mac');
  assert.equal(ua('Mozilla/5.0 (X11; Linux x86_64)'), null);
  assert.deepEqual(cleanTried({ rows: { a1: { iphone: 'worked', ipad: 'yes', mac: 'off', hidden: 'x', evil: 'worked' }, b1: 'x' } }), { a1: { hidden: false, iphone: 'worked', mac: 'off' } });
  for (const bad of [null, undefined, {}, { rows: null }, { rows: [] }, { rows: 'x' }, 'x']) assert.equal(cleanTried(bad), null);
});

// ---- Something's off ----

test("Something's off takes the thing and the device along, as Ask Jarvis does, and sends nothing itself", () => {
  const about = askTry('find', 'ipad');
  assert.deepEqual(about, { type: 'try', id: 'find', on: 'ipad', saw: null, title: 'Find', asks: null });
  assert.equal(askTry('check', 'ipad').title, 'Check this iPad');
  const { saw: _, ...kept } = about;
  const draft = createDraft();
  draft.setRef({ ...kept, shown: null });
  assert.deepEqual(refBody(draft.get().ref), { type: 'try', id: 'find', on: 'ipad' });
  assert.deepEqual(sendBody({ clientId: 'x', text: 'It is slow', at: NOW, ref: draft.get().ref }).ref, { type: 'try', id: 'find', on: 'ipad' });
  assert.equal(refBody({ type: 'post', id: 'ab12'.repeat(4), on: 'ipad' }).on, undefined, 'only with a thing to try');
  assert.match(refNote(draft.get().ref), /^Say what is off.*approves nothing\.$/);
  // The bubble: its name from the page's list, on both sides of the send, and no address.
  for (const m of [{ from: 'jeff', ref: draft.get().ref }, { from: 'jeff', seq: 4, meta: { ref: { type: 'try', id: 'find', on: 'ipad' } } }]) {
    assert.deepEqual(refLine(refOn(m), null), { label: 'About something new to try', title: 'Find', say: null, hash: null });
  }
  const gone = refOn({ from: 'jeff', seq: 4, meta: { ref: { type: 'try', id: 'long-gone', on: 'ipad' } } });
  assert.deepEqual([refLine(gone, null).title, refLine(gone, null).say, refHash(gone)], [null, "It isn't on the list any more", null]);
  assert.equal(canRef('try', 'Yes, publish it'), false);
  const row = src('orbit/TryOnce.jsx');
  assert.match(row, /onClick=\{\(\) => askAbout\(askTry\(row\.id, desk\.on\)\)\}/);
  assert.doesNotMatch(row, /fetch|sendMessage|<textarea|<input/);
});

test('a tap waits its turn: none is taken just after the rows moved, or while another is on its way', () => {
  assert.ok(TRY_HOLD_MS >= 500);
  const jsx = src('orbit/TryOnce.jsx');
  assert.match(jsx, /const held = useHeld\(`\$\{view\.shape\} \$\{view\.rows\.map\(r => r\.said \?\? ''\)\.join\('\|'\)\}`\);/, 'nor after a row gained or changed its line');
  assert.match(jsx, /const off = held \|\| desk\.busy !== null;/);
  // Every button of a row, the one that opens Chat too; the fold itself takes a tap at any time.
  const buttons = jsx.match(/<button [^\n]*/g);
  assert.equal(buttons.length, 6);
  for (const b of buttons.filter(b => !b.includes('o-try-line'))) assert.match(b, /disabled=\{off\}/);
  const shape = more => view(more).shape;
  assert.notEqual(shape({}), shape({ said: { a1: { hidden: true } }, held: ['a1'] }));
  assert.notEqual(shape({}), shape({ said: { a1: { hidden: true } } }));
  assert.match(src('orbit/useTried.js'), /if \(flying\.current\) return false;/);
});

test('a tap that failed says so, and never claims more than it knows', () => {
  const at = (status, message) => Object.assign(new Error(message), { status });
  assert.equal(triedWords(new TypeError('Load failed'), false), "You're offline. Try again once you're back.");
  for (const err of [new TypeError('Load failed'), Object.assign(new Error('x'), { name: 'TimeoutError' }), at(502, 'HTTP 502')]) assert.equal(triedWords(err, true), "JarvisOS can't be reached, so that may not be saved. Try again.");
  assert.equal(triedWords(at(507, 'The Mac could not save that, so nothing changed. Try again.')), 'The Mac could not save that, so nothing changed. Try again.');
  assert.match(triedWords(at(401, 'x')), /not paired any more/);
});

// ---- the real list ----

test('the list: at most sixteen rows, each a sentence of its own with a place that exists', () => {
  assert.ok(TRY_ROWS.length <= 16);
  assert.equal(new Set(TRY_ROWS.map(r => r.id)).size, TRY_ROWS.length);
  const show = /const goTry = to => \{\n([\s\S]*?)\n {2}\};/.exec(src('orbit/OrbitApp.jsx'))[1];
  const places = [...show.matchAll(/if \(to === '(\w+)'\)/g)].map(m => m[1]);
  assert.deepEqual(places, ['find', 'settings', 'board', 'stand', 'now']);
  assert.match(show, /\n {4}setTryAt\(to\);\n {4}go\(\{ tab: 'overview' \}\);$/);
  const at = /\{ (needs: \['#o-wait', 'center'\], morning: \['\.o-morning, \.o-morning-read', 'center'\], out: \['#o-out', 'center'\], now: \['#o-agents', 'start'\], desks: \['\.o-desks', 'center'\]) \}\[tryAt\]/.exec(src('orbit/OrbitApp.jsx'));
  assert.ok(at, 'the places on the Overview');
  const others = ['needs', 'morning', 'out', 'now', 'desks'];
  for (const [f, at] of [['Waiting.jsx', 'id="o-wait"'], ['Morning.jsx', 'o-panel o-morning"'], ['Morning.jsx', '"o-morning-read"'], ['SteppingOut.jsx', 'id="o-out"'], ['Agents.jsx', 'id="o-agents"'], ['Desks.jsx', 'className="o-desks"']]) assert.ok(src(`orbit/${f}`).includes(at), at);
  for (const r of TRY_ROWS) {
    assert.ok(canRef('try', r.id), r.id);
    assert.ok(r.on.length > 0 && r.on.every(k => ['iphone', 'ipad', 'mac'].includes(k)), r.id);
    assert.ok(r.to === null || [...places, ...others].includes(r.to), r.id);
    assert.match(r.since, /^\d{4}-\d\d-\d\d$/);
    assert.ok(r.name.length <= 40 && r.say.length <= 130, r.id);
    assert.match(r.say, /^[A-Z][^.!?]*\.$/, `${r.id}: one sentence`);
    // Nothing that is not for a public repo: no id, address, amount or path.
    assert.doesNotMatch(`${r.name} ${r.say}`, /[0-9a-f]{8}|https?:|\$|\/|@|\d{2,}/, r.id);
    assert.ok(!/\biPhone\b|\biPad\b/.test(r.say), `${r.id}: {device}, not a device's name`);
  }
  assert.equal(tryName('nope', 'iphone'), null);
  assert.ok(Object.isFrozen(TRY_ROWS) && Object.isFrozen(TRY_ROWS[0]) && Object.isFrozen(TRY_ROWS[0].on));
});
