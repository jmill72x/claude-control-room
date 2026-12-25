// Used on this device (src/lib/orbit/proven.js, orbit/proven.js; docs/readme/used-on-this-device.md): what the
// page says of a thing whose end only it can see, what a Try it once row says of it, and that the
// line about a new thing in Chat passes over what is used here. Rows and days are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { KIND_COOKIE, PAGE_THINGS, cleanUsed, createTeller, dayWord, kindCookie, lastOn, withSaid } from '../src/lib/orbit/proven.js';
import { saidLine, tryView, usedOn } from '../src/lib/orbit/try-once.js';
import * as N from '../src/lib/orbit/new-here.js';
import { outText, saysOut } from '../src/lib/orbit/stepping-out.js';
import { createSpeaker } from '../src/lib/orbit/speech.js';
import * as server from '../../server/lib/proven.mjs';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const NOW = new Date(2026, 4, 10, 15).getTime(); // 10 May 2026, local
const row = (id, more = {}) => ({ id, name: `Thing ${id}`, say: `Look at ${id}.`, on: ['iphone', 'ipad'], to: 'board', since: '2026-05-08', ...more });
const none = { a1: { hidden: false }, b1: { hidden: false } };
const used = things => ({ today: '2026-05-10', things });

test('the page\'s names are the server\'s, and each is said in one place of the page at least', () => {
  assert.deepEqual([...PAGE_THINGS], [...server.PAGE_THINGS]);
  assert.equal(KIND_COOKIE, server.KIND_COOKIE);
  assert.equal(server.kindOf({ headers: { cookie: kindCookie('ipad') } }), 'ipad');
  assert.match(kindCookie('ipad'), /; Path=\/; Secure; SameSite=Strict$/);
  const files = readdirSync(new URL('../src/orbit/', import.meta.url)).filter(f => /\.jsx?$/.test(f) && f !== 'proven.js');
  const said = files.flatMap(f => [...src(`orbit/${f}`).matchAll(/\bproven\(([^)]*)\)/g)].map(m => m[1]));
  assert.deepEqual([...new Set(said)].sort(), PAGE_THINGS.map(n => `'${n}'`).sort(), 'fixed words, never one made from the page');
  // Nothing about an approval card says one.
  for (const f of ['Chat.jsx', 'HomeCard.jsx', 'CardLines.jsx', 'MachineAsk.jsx', 'Waiting.jsx', 'RefusedCards.jsx']) assert.doesNotMatch(src(`orbit/${f}`), /proven/, f);
});

// ---- the page's word ----

function teller(over = {}) {
  const m = { sent: [], fail: null, day: '2026-05-10', quiet: false };
  m.t = createTeller({ on: 'iphone', day: () => m.day, quiet: () => m.quiet, send: async names => { m.sent.push(names); if (m.gate) await m.gate; if (m.fail) throw m.fail; }, ...over });
  return m;
}
const tick = () => new Promise(ok => setTimeout(ok, 1));

test('a name goes once a day, only one from the table, and not while the device check runs', async () => {
  const m = teller();
  for (const n of ['find', 'find', 'bell', 'deploy', 'constructor', undefined]) assert.equal(m.t.say(n), undefined);
  await tick();
  assert.deepEqual(m.sent, [['find']]);
  assert.deepEqual(m.t.today(), ['find']);
  m.quiet = true; m.t.say('stand'); m.quiet = false;
  await tick();
  assert.deepEqual([m.sent.length, m.t.today()], [1, ['find']]);
  m.day = '2026-05-11';
  assert.deepEqual(m.t.today(), []);
  m.t.say('find'); await tick();
  assert.equal(m.sent.length, 2, 'and again the next day');
  const linux = teller({ on: null });
  linux.t.say('find'); await tick();
  assert.deepEqual([linux.sent, linux.t.today()], [[], []]);
});

test('one that did not go waits for the next, or for his coming back; what came meanwhile goes after', async () => {
  const m = teller();
  m.fail = new TypeError('offline');
  m.t.say('find'); await tick();
  assert.equal(m.sent.length, 1, 'no second try by itself');
  m.fail = Object.assign(new Error('busy'), { status: 429 });
  await m.t.flush();
  m.fail = null;
  let open; m.gate = new Promise(ok => { open = ok; });
  m.t.say('stand'); m.t.say('names'); m.t.flush();
  await tick();
  assert.deepEqual(m.sent.slice(2), [['find', 'stand']]);
  open(); await tick();
  assert.deepEqual(m.sent.slice(2), [['find', 'stand'], ['names']]);
  await m.t.flush();
  assert.equal(m.sent.length, 4, 'nothing is left');
  // Refused as unknown, by an older server's table: dropped.
  m.fail = Object.assign(new Error('no'), { status: 400 });
  m.t.say('out'); await tick();
  m.fail = null; await m.t.flush();
  assert.equal(m.sent.length, 5);
  for (const status of [401, 403, 404]) {
    const x = teller(); x.fail = Object.assign(new Error('no'), { status });
    x.t.say('find'); await tick(); x.fail = null; x.t.say('stand'); await x.t.flush(); await tick();
    assert.deepEqual([x.sent.length, x.t.today()], [1, []], `${status} ends it`);
  }
});

// ---- what the server says ----

test('what the server says is checked, with what this page said since', () => {
  const body = { rows: {}, used: { today: '2026-05-10', things: { a1: { iphone: { first: '2026-05-01', last: '2026-05-09' }, watch: { last: '2026-05-09' } }, b1: { ipad: { last: 'soon' } }, c1: 'x', d1: null } } };
  const u = cleanUsed(body);
  assert.deepEqual(u, used({ a1: { iphone: '2026-05-09' } }));
  for (const bad of [null, {}, { used: null }, { used: { today: 'x', things: {} } }, { used: { today: '2026-05-10' } }, { used: { today: '2026-05-10', things: [] } }]) assert.equal(cleanUsed(bad), null);
  assert.deepEqual(withSaid(u, 'ipad', ['a1', 'find']), used({ a1: { iphone: '2026-05-09', ipad: '2026-05-10' }, find: { ipad: '2026-05-10' } }));
  assert.deepEqual([withSaid(null, 'ipad', ['find']), withSaid(u, null, ['find'])], [null, u]);
  assert.deepEqual([lastOn(u, 'a1', 'iphone'), lastOn(u, 'a1', 'ipad'), lastOn(u, 'constructor', 'name'), lastOn(null, 'a1', 'iphone')], ['2026-05-09', null, null, null]);
  assert.deepEqual([usedOn(u, 'a1', 'iphone'), usedOn(u, 'a1', 'ipad'), usedOn(null, 'a1', 'iphone')], [true, false, false]);
  assert.deepEqual(['2026-05-10', '2026-05-11', '2026-05-09', '2026-05-08'].map(d => dayWord(d, '2026-05-10')), ['today', 'today', 'yesterday', 'May 8']);
  assert.deepEqual([dayWord('2026-02-28', '2026-03-01'), dayWord('2026-03-08', '2026-03-09'), dayWord('2025-12-31', '2026-01-01'), dayWord('2025-12-30', '2026-01-01')], ['yesterday', 'yesterday', 'yesterday', 'Dec 30']);
});

test('a row says where it was used, never that it worked, and beside what he said himself', () => {
  const line = (said, things, r = row('a1')) => saidLine(r, { a1: { hidden: false, ...said } }, used({ a1: things }));
  assert.equal(line({}, { iphone: '2026-05-10' }), 'Used on the iPhone today. Not yet on the iPad.');
  assert.equal(line({}, { ipad: '2026-05-09' }), 'Used on the iPad yesterday. Not yet on the iPhone.');
  assert.equal(line({}, { iphone: '2026-05-10', ipad: '2026-04-30' }), 'Used on the iPhone today and the iPad Apr 30.');
  assert.equal(line({}, { mac: '2026-05-10' }), null, 'not a device the row is for');
  assert.equal(line({}, {}), null);
  assert.equal(line({ iphone: 'worked' }, { iphone: '2026-05-10' }), 'Worked on the iPhone. Not tried on the iPad yet.', 'his own word stands');
  assert.equal(line({ iphone: 'worked' }, { ipad: '2026-05-10' }), 'Worked on the iPhone. Used on the iPad today.');
  assert.equal(line({ iphone: 'off' }, { iphone: '2026-05-10', ipad: '2026-05-10' }), 'Something was off on the iPhone; Jarvis has your words. Used on the iPad today.');
  assert.equal(line({ hidden: true }, { iphone: '2026-05-10' }), 'Hidden on all your devices.');
  assert.equal(line({}, { iphone: '2026-05-10' }, row('a1', { on: ['iphone'] })), 'Used on the iPhone today.');
  // Used is no answer: the row stays, with its buttons, and the count with it. An older server says nothing.
  const view = more => tryView({ tried: none, on: 'iphone', app: true, now: NOW, rows: [row('a1'), row('b1')], ...more });
  const v = view({ used: used({ a1: { iphone: '2026-05-10' } }) });
  assert.deepEqual([v.title, v.shape, v.rows.map(r => r.done), v.rows.map(r => r.said)], ['New: 2 things to try', 'a1 b1', [false, false], ['Used on the iPhone today. Not yet on the iPad.', null]]);
  assert.deepEqual(view({}).rows.map(r => r.said), [null, null]);
});

test('Chat\'s one line a day passes over what is used on this device, and only on this one', () => {
  const ROWS = [row('a1'), row('b1', { since: '2026-05-05' })];
  const pick = more => N.pickNew({ kept: N.NOTHING, tried: none, on: 'iphone', app: true, now: NOW, rows: ROWS, ...more })?.id ?? null;
  assert.equal(pick({}), 'a1');
  assert.equal(pick({ used: null }), 'a1');
  assert.equal(pick({ used: used({ a1: { ipad: '2026-05-10' } }) }), 'a1');
  assert.equal(pick({ used: used({ a1: { iphone: '2026-01-01' } }) }), 'b1', 'however long ago');
  assert.equal(pick({ used: used({ a1: { iphone: '2026-05-10' }, b1: { iphone: '2026-05-10' } }) }), null);
  // Used after this day's line named it: it says no more of it, and no other thing that day.
  const kept = N.noteShown(N.NOTHING, 'a1', NOW);
  assert.equal(pick({ kept, used: used({ a1: { iphone: '2026-05-10' } }) }), null);
});

// ---- the ends ----

test('a voice that read to its end is told from one that was stopped, paused or broke off', () => {
  let a = null;
  const make = () => {
    const sp = createSpeaker({ makeAudio: () => { a = { play: () => Promise.resolve(), pause() {}, load() {}, removeAttribute() {} }; return a; }, setTimer: () => 1, clearTimer: () => {} });
    sp.setRemote({ voice: 'Evan (Enhanced)', wanted: 'Evan (Enhanced)', exact: true });
    sp.toggle('m_aaaaaa1', 'Hello.');
    return sp;
  };
  for (const [how, want] of [['onended', 'm_aaaaaa1'], ['onpause', null], ['onerror', null]]) {
    const sp = make(); a.onplaying(); assert.equal(sp.ended(), null); a[how]({});
    assert.deepEqual([sp.current(), sp.ended()], [null, want], how);
  }
  const sp = make(); a.onplaying(); const late = a.onended; sp.stop(); late({});
  assert.equal(sp.ended(), null);
  // The device's own voice, over two pieces.
  const spoken = [];
  const synth = { speak: u => spoken.push(u), cancel() {}, getVoices: () => [{ name: 'Oak', voiceURI: 'oak', lang: 'en-US', localService: true, default: true }] };
  const own = createSpeaker({ synth, Utterance: class { constructor(text) { this.text = text; } }, langs: ['en-US'], chunkMax: 20 });
  own.toggle('m_bbbbbb2', 'One sentence here. And another one here.');
  assert.ok(spoken.length > 1);
  spoken[0].onend?.(); assert.equal(own.ended(), null);
  spoken.at(-1).onend(); assert.equal(own.ended(), 'm_bbbbbb2');
});

test('the message that says he is out is known by its own sentence, changed or not', () => {
  const text = outText(NOW);
  assert.deepEqual([text, `${text} Call me if it burns.`, 'I\'m out until 5.', '', null].map(saysOut), [true, true, false, false, false]);
});

test('the page: said only after the thing was done, and nothing else about it is sent or kept', () => {
  const orbit = src('orbit/proven.js');
  assert.match(orbit, /body: JSON\.stringify\(\{ things \}\)/);
  assert.match(orbit, /quiet: \(\) => !\['idle', 'done'\]\.includes\(run\.get\(\)\.phase\)/);
  assert.doesNotMatch(orbit + src('lib/orbit/proven.js'), /localStorage|sessionStorage|setInterval|innerText|textContent|location\.hash|console\./);
  assert.equal((orbit.match(/document\.cookie = /g) ?? []).length, 1);
  assert.match(src('orbit/main.jsx'), /\nwatchProven\(\);/);
  // Taken as the message is stored, not at the tap that sends it.
  assert.match(src('orbit/useChat.js'), /const r = await sendWithFiles\([\s\S]{0,400}?\}\);\n\s*if \(saysOut\(pending\.text\)\) proven\('out'\);/);
  assert.match(src('orbit/Find.jsx'), /e\.preventDefault\(\);\n\s*proven\('find'\);\n\s*onOpen\(r\.hash, id\);/);
  assert.match(src('orbit/Stand.jsx'), /if \(held \|\| e\.target\.closest\('\.o-stand-ask'\)\) return;\n\s*proven\('stand'\);/);
  assert.match(src('orbit/IdName.jsx'), /const open = \(\) => \{ proven\('names'\); openName\(view\); \};\n\s*const tap = \(\) => \{ if \(window\.getSelection\(\)\?\.isCollapsed !== false\) open\(\); \};/);
  assert.match(src('orbit/Morning.jsx'), /useEffect\(\(\) => \{ if \(id !== null && ended === id\) proven\('listen'\); \}, \[ended, id\]\);/);
  // Taken with a read alone: no row changes its height because he tapped another.
  const hook = src('orbit/useTried.js');
  assert.equal(hook.match(/setUsed\(/g).length, 1);
  assert.match(hook, /setTried\(cleanTried\(body\)\); setUsed\(withSaid\(cleanUsed\(body\), on, saidHere\(\)\)\); setRead\(true\);/);
  assert.match(src('orbit/NewHere.jsx'), /pickNew\(\{ kept: read\(\), tried: desk\.tried, used: desk\.used, on: desk\.on,/);
});
