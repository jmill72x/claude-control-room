// Two things that never share a name (NEXT §206): the card that puts a new version of JarvisOS
// live says "Update", and "Restart Jarvis" is only the button that starts Jarvis afresh. The
// page's half; the server's is server/test/update-words.test.mjs. Every commit is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { healCards, loopsView, tapDone, RESTART_ACTION, UPDATE_TITLE } from '../src/lib/orbit/loops.js';
import { STOPPED, LET_IN_META, nightLine, letInDone } from '../src/lib/orbit/let-in.js';
import { RESTART_JARVIS, RESTART_JARVIS_SAYS } from '../src/lib/orbit/recover.js';
import { HOLD_WORDS } from '../src/lib/orbit/release.js';
import { HOLD_WORDS as DRILL_HOLDS } from '../src/lib/orbit/fire-drill.js';
import { INTRO, NO_FACE_ID } from '../src/lib/orbit/switches.js';
import { NO_FACE_ID as DRILL_NO_FACE_ID } from '../src/lib/orbit/fire-drill.js';
import { NO_FACE_ID as BACKUP_NO_FACE_ID } from '../src/lib/orbit/backup-alerts.js';

const NOW = new Date(2026, 11, 24, 22, 30).getTime(), MIN = 60e3, SEVEN = new Date(2026, 11, 25, 7, 0).getTime();
const ID = '0123456789abcdef';
const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
const card = (x = {}) => healCards({ proposals: [{ id: 'b'.repeat(32), name: 'JarvisOS', class: 'restart-due', tier: 'T2', merges: 1, files: 1, from: 'a1a1a1a', to: 'b2b2b2b', updates: ['An invented fix'], putInAt: NOW - MIN, actions: ['restart-control-room'], state: 'waiting', announcedAt: null, pushWait: 'night', canAct: true, canDecline: true, ...x }] }, NOW)[0];
// Every word of a card he can read: ids, keys and what the tap sends are not among them.
const said = c => [c.chip, c.title, c.what, c.why, c.meta, c.heal.blocked, c.heal.going, c.heal.letIn?.label, c.heal.letIn?.note, ...c.heal.actions.map(a => a.label)].filter(w => typeof w === 'string');

test('the update card in every state: Update JarvisOS, Update now, and no "restart" anywhere on it', () => {
  assert.deepEqual([UPDATE_TITLE, RESTART_ACTION.label], ['Update JarvisOS', 'Update now']);
  const states = [
    {}, { page: true }, { letIn: SEVEN }, { canAct: false, blocked: null }, { state: 'restarting', canAct: false }, { state: 'restarting', canAct: false, sending: true },
    { timed: true, pushWait: 'timed' }, { timed: true, timedWaits: 'a fire drill is under way or announced' }, { updates: [], putInAt: null, from: null },
    ...['cap', 'blocked', 'night', 'timed', 'toString'].map(pushWait => ({ pushWait }))
  ];
  for (const s of states) {
    const words = said(card(s));
    assert.ok(words.length >= 6, JSON.stringify(s));
    for (const w of words) assert.doesNotMatch(w, /restart/i, JSON.stringify(s));
  }
  assert.match(card().what, /The page drops for a few seconds, and Jarvis carries on working\./);
  assert.deepEqual([card().title, card({ state: 'restarting', canAct: false }).title], ['Update JarvisOS', 'Updating JarvisOS']);
  // The tap still asks the server for what it always did.
  assert.equal(RESTART_ACTION.action, 'restart-control-room');
});

test('after the tap, and the updates let in for a night', () => {
  const words = [tapDone(RESTART_ACTION.action, { to: 'b2b2b2b' }, NOW), LET_IN_META, letInDone(SEVEN), ...Object.values(STOPPED), HOLD_WORDS.restart, DRILL_HOLDS.restart, DRILL_HOLDS.update, INTRO];
  const night = x => nightLine({ id: ID, on: true, at: NOW - MIN, until: SEVEN, ended: null, went: [], updates: [], merges: null, ...x }, NOW);
  for (const x of [{}, { went: [{ at: NOW, to: 'b2b2b2b' }] }, ...Object.keys(STOPPED).map(why => ({ on: false, ended: { at: NOW, why }, went: [{ at: NOW, to: 'b2b2b2b' }] }))]) words.push(night(x).title, night(x).sub);
  const open = loopsView({ status: 'on', open: [{ name: 'JarvisOS', class: 'restart-due', classLabel: 'update ready', tier: 'T2', step: 'acting', restarting: true, detectedAt: NOW }, { name: 'JarvisOS', class: 'restart-due', classLabel: 'update ready', tier: 'T2', step: 'verifying', restarted: true, detectedAt: NOW, checkBy: NOW + MIN }], recent: [], proposals: [] }, NOW).open;
  words.push(...open.map(o => o.when));
  assert.equal(open.length, 2);
  for (const w of words) { assert.equal(typeof w, 'string'); assert.doesNotMatch(w.replaceAll('Restart Jarvis ', ''), /restart/i, w); }
});

test('Restart Jarvis is only Jarvis: one short line under it in the Chat menu and on its sheet, and it never says update', () => {
  assert.deepEqual([RESTART_JARVIS, RESTART_JARVIS_SAYS], ['Restart Jarvis', "Stops what he's doing and starts him fresh."]);
  const jsx = src('Recover.jsx');
  assert.match(jsx, /<span>\{RESTART_JARVIS\}…<\/span> <span className="o-chat-menusays">\{RESTART_JARVIS_SAYS\}<\/span>/, 'the menu');
  const sheet = jsx.slice(jsx.indexOf('id="o-recover-sheet-title"'));
  assert.match(sheet, /<p className="o-stop-detail">\{RESTART_JARVIS_SAYS\}<\/p>/, 'the sheet');
  assert.equal(jsx.split('{RESTART_JARVIS_SAYS}').length, 3, 'those two places only');
  assert.doesNotMatch(jsx.replace(/^\s*\/\/.*$/gm, ''), /\bUpdate (?:JarvisOS|now)\b/);
  assert.doesNotMatch(src('Waiting.jsx').replace(/^\s*(?:\/\/|\{\/\*).*$/gm, ''), /Restart (?:off|it)\b/);
});

test('where Face ID is not set up, the way there says that the sheet sets it up first and nothing restarts', () => {
  const WAY = / In the Chat menu, tap Restart Jarvis: it opens a sheet that sets Face ID up first\. Nothing restarts\.$/;
  const lib = f => readFileSync(new URL(`../src/lib/orbit/${f}`, import.meta.url), 'utf8');
  for (const words of [NO_FACE_ID, DRILL_NO_FACE_ID, BACKUP_NO_FACE_ID]) assert.match(words, WAY);
  assert.equal(lib('backup-alerts.js').split('it opens a sheet that sets Face ID up first. Nothing restarts.').length, 3, 'its own words, and the count\'s');
  for (const f of ['switches.js', 'fire-drill.js', 'backup-alerts.js']) assert.doesNotMatch(lib(f), /without restarting anything/);
  // And it is so: with no passkey the sheet offers the set-up, and no restart.
  const sheet = src('Recover.jsx');
  assert.match(sheet, /\{phase === 'setup' && \(\s*<button type="button" className="o-stop-go o-stop-setup" onClick=\{setUp\}/);
  assert.match(sheet, /\{\(phase === 'confirm' \|\| phase === 'working'\) && \(\s*<button [^\n]*onClick=\{go\}/);
});
