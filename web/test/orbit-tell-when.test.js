// "Tell me when it's done" on the page (NEXT §199): what a bell shows, what a tap does, and where
// it is drawn. The rules of the end itself are the server's (server/test/tell-when.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOLD_MS, NO_BELLS, UPDATE_REF, WORDS, bellKey, bellView, cleanBells, createBellDesk, refOk } from '../src/lib/orbit/tell-when.js';
import * as server from '../../server/lib/tell-when.mjs';

const read = p => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const RUN = '0123456789abcdef', ITEM = '00000000-0000-4000-8000-000000000001';
const said = (...bells) => ({ tellWhen: { max: 20, to: 1, bells } });
const run = { kind: 'run', ref: RUN, ended: false };
const tick = () => new Promise(r => setImmediate(r));
const refused = (status, body) => Object.assign(new Error('no'), { status, body });

function rig({ list = async () => said(), send = async () => said() } = {}) {
  const sent = [], timers = [], states = [];
  let reads = 0;
  const desk = createBellDesk({
    api: { list: () => { reads += 1; return list(); }, send: b => { sent.push(b); return send(b); } },
    onState: s => states.push(s), setTimer: (fn, ms) => timers.push({ fn, ms })
  });
  return { desk, sent, timers, states, reads: () => reads };
}

test('the page and the server take the same three kinds and refs', () => {
  assert.equal(UPDATE_REF, server.UPDATE_REF);
  assert.deepEqual(server.KINDS.map(k => refOk(k, { run: RUN, item: ITEM, update: UPDATE_REF }[k])), [true, true, true]);
  for (const [k, r] of [['run', ITEM], ['run', 'ABCDEF0123456789'], ['item', '../x'], ['item', 7], ['update', RUN], ['lead', RUN], ['run', undefined]]) assert.equal(refOk(k, r), false, `${k} ${r}`);
  assert.equal(HOLD_MS, 700);
});

test('what the server says is checked, and anything else is no list', () => {
  assert.deepEqual(cleanBells(said(run, { kind: 'item', ref: '../x' }, null, { kind: 'x', ref: RUN }).tellWhen), [bellKey('run', RUN)]);
  for (const bad of [null, [], {}, { bells: {} }, 'x']) assert.equal(cleanBells(bad), null);
});

test('a bell: an empty place until the server has spoken, nothing where there can be none, and no new one on a thing that is over', () => {
  assert.equal(bellView(NO_BELLS, 'run', RUN), 'wait');
  const can = { ...NO_BELLS, can: true };
  assert.equal(bellView(can, 'run', RUN), 'ask');
  assert.equal(bellView({ ...can, on: [bellKey('run', RUN)] }, 'run', RUN), 'set');
  assert.equal(bellView({ ...can, on: [bellKey('item', ITEM)] }, 'item', ITEM, false), 'set', 'told at 7:00: Undo still there');
  assert.equal(bellView(can, 'item', ITEM, false), null);
  assert.equal(bellView(NO_BELLS, 'item', ITEM, false), null);
  assert.equal(bellView({ ...can, can: false }, 'run', RUN), null);
  assert.equal(bellView(can, 'run', 'x'), null);
});

test('a tap sends the three keys, holds every bell for a moment, then reads again', async () => {
  const r = rig({ send: async () => said(run), list: async () => said(run) });
  await r.desk.load();
  assert.deepEqual([r.desk.state().can, r.desk.state().on], [true, [bellKey('run', RUN)]]);
  const going = r.desk.tap('run', RUN, true);
  assert.equal(r.desk.state().held, true);
  await r.desk.tap('item', ITEM, true);
  await r.desk.tap('run', RUN, false);
  await going;
  assert.deepEqual(r.sent, [{ kind: 'run', ref: RUN, on: true }], 'a second tap of the same finger sends nothing');
  assert.equal(r.desk.state().held, true, 'Undo stands where the tap was');
  assert.deepEqual(r.timers.map(t => t.ms), [HOLD_MS]);
  r.timers[0].fn();
  await tick();
  assert.deepEqual([r.desk.state().held, r.reads()], [false, 2]);
});

test('a read that began before a tap never puts the old list back', async () => {
  let answer;
  const r = rig({ list: () => new Promise(res => { answer = res; }), send: async () => said(run) });
  const reading = r.desk.load();
  await r.desk.tap('run', RUN, true);
  answer(said());
  await reading;
  assert.deepEqual(r.desk.state().on, [bellKey('run', RUN)]);
});

test('a refusal says why under its own bell only, and takes the list that came with it', async () => {
  let err = refused(409, { error: 'It has ended already.', ...said(run) });
  const r = rig({ send: async () => { throw err; } });
  await r.desk.tap('item', ITEM, true);
  assert.deepEqual(r.desk.state().notes, { [bellKey('item', ITEM)]: 'It has ended already.' });
  assert.deepEqual(r.desk.state().on, [bellKey('run', RUN)]);
  r.timers[0].fn();
  err = new TypeError('Load failed');
  await r.desk.tap('item', ITEM, true);
  assert.equal(r.desk.state().notes[bellKey('item', ITEM)], 'JarvisOS did not answer. Look again in a moment.');
});

test('not paired, not his, or an older server: no bells; a read that only failed changes nothing', async () => {
  for (const status of [401, 403, 404]) {
    const r = rig({ list: async () => { throw refused(status, null); } });
    await r.desk.load();
    assert.equal(r.desk.state().can, false, String(status));
  }
  let fail = false;
  const r = rig({ list: async () => { if (fail) throw new TypeError('Load failed'); return said(run); } });
  await r.desk.load();
  fail = true;
  await r.desk.load();
  assert.deepEqual([r.desk.state().can, r.desk.state().on.length], [true, 1]);
});

test('drawn in three places, one height in every state, and nowhere near an approval card', () => {
  assert.match(read('orbit/Live.jsx'), /\{r\.bell && <Bell kind="run" refId=\{r\.id\} about=\{`\$\{r\.name\}'s run`\} \/>\}/);
  assert.match(read('orbit/Board.jsx'), /<Bell kind="item" refId=\{item\.id\} about="this item" offer=\{!done\} label \/>/);
  const wait = read('orbit/Waiting.jsx');
  assert.match(wait, /\{heal\.actions\.some\(a => a\.action === RESTART_ACTION\.action\) && <Bell kind="update" about="the update" \/>\}/);
  assert.equal(wait.match(/<Bell /g).length, 1);
  for (const f of ['HomeCard.jsx', 'ApprovalLine.jsx', 'CardLines.jsx']) assert.doesNotMatch(read(`orbit/${f}`), /Bell/, f);
  const css = read('orbit/tell-when.css');
  assert.match(css, /\.o-bell-row \{[^}]*min-height: 44px/);
  assert.match(css, /\.o-bell-btn \{[^}]*min-height: 44px; min-width: 44px/);
  const jsx = read('orbit/Bell.jsx');
  assert.match(jsx, /aria-label=\{`\$\{on \? WORDS\.undo : WORDS\.ask\}: \$\{about\}`\}/);
  assert.match(jsx, /disabled=\{held\}/);
  assert.deepEqual({ ...WORDS }, { ask: "Tell me when it's done", set: "You'll be told.", undo: 'Undo' });
});

test('it reaches its own route only', () => {
  const all = ['orbit/useTellWhen.js', 'orbit/Bell.jsx', 'lib/orbit/tell-when.js'].map(read).join('\n').replace(/^\s*\/\/.*$/gm, '');
  assert.deepEqual([...new Set(all.match(/\/api\/[a-z-]+/g))], ['/api/tell-when']);
});
