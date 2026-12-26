// "Discord: what is left" on the page (src/lib/orbit/retire.js, Retire.jsx, useLandOn.js; NEXT §210):
// the one line, each row's words in each state, and what a button does. Everything is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanRetire, retireView, dayWords, STATE_WORDS, PLACES, FOOT, NO_STEPS, OFF_LINE, RETIRE_OLD_MS } from '../src/lib/orbit/retire.js';
import { ROWS } from '../../server/lib/retire.mjs';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const at = (d, h = 9) => new Date(2031, 5, d, h).getTime();
const NOW = at(18, 14); // Wed, June 18
const DONE = {
  backup: { at: at(12) }, iphone: { name: 'A phone' }, feeds: { at: at(17) }, drill: { at: at(15), alert: 'yes' }, channel: { version: '9.8.7' }, agents: { of: 3, quietest: { name: 'Quill', at: at(8), since: at(1) } },
  'step-1': { name: 'The kiln runs alone', of: 2, ready: 2, missing: 0 }
};
const row = (id, o = {}) => ({ id, state: 'done', ...DONE[id], ...o });
const answer = (over = {}, o = {}) => ({ state: 'left', at: NOW, switch: 'none', steps: true, rows: [...ROWS, 'step-1'].map(id => row(id, over[id])), ...o });
const view = (over, o) => retireView(cleanRetire(answer(over, o)), NOW);
const say = (id, o) => view({ [id]: o }).rows.find(r => r.key === id);

test('the one line: what is done, and the first thing that is not', () => {
  const v = view({ drill: { state: 'open', why: 'none' }, agents: { state: 'open', why: 'never', never: ['Moss'] }, 'step-1': { state: 'open' } });
  assert.equal(v.line, 'Switching Discord off: 4 of 7 done. Next: the fire drill, 15 minutes on your phone.');
  assert.deepEqual(v.rows.map(r => r.mark), ['Done', 'Done', 'Done', 'Not yet', 'Done', 'Not yet', 'Not yet']);
});
test('a row that can\'t be read is never counted, and never named as the next step', () => {
  const v = view({ backup: { state: 'unknown' }, 'step-1': { state: 'open' } });
  assert.equal(v.line, 'Switching Discord off: 5 of 7 done. Next: Jarvis\'s step, "The kiln runs alone".');
  assert.equal(view({ backup: { state: 'unknown' }, feeds: { state: 'unknown' } }).line, 'Switching Discord off: 5 of 7 done. Can\'t tell now: Backup alerts and Feeds and alerts in JarvisOS only.');
  assert.equal(view({ backup: { state: 'unknown' }, feeds: { state: 'unknown' }, drill: { state: 'unknown' } }).line, 'Switching Discord off: 4 of 7 done. Can\'t tell about 3 of them now.');
  // A state this page does not know, or none, is not a tick either.
  for (const state of ['ready', 'toString', undefined, true]) assert.match(view({ backup: { state } }).line, /6 of 7 done\. Can't tell now/, String(state));
});
test('all done says no more than that: when to switch is his, and nothing says that it is enough', () => {
  assert.equal(view().line, 'Switching Discord off: 7 of 7 done. When to switch is yours to say.');
  assert.equal(view({}, { switch: 'waits' }).line, 'Switching Discord off: 7 of 7 done. Next: Jarvis\'s next start.');
  // No all-clear for a list without its steps, or a switch that is odd, unread, unknown here or not counted.
  const all = 'Switching Discord off: 7 of 7 done.';
  assert.equal(view({}, { steps: false }).line, `${all} Jarvis's own steps are not in this list yet.`);
  assert.deepEqual(view({}, { steps: false }).notes, [FOOT], 'said once');
  for (const [s, end] of [
    ['odd', 'Something is in the place of Discord\'s own switch, and it does not count as one.'],
    ['unknown', 'Whether Discord\'s own switch is made can\'t be read right now.'], ['toString', 'Whether Discord\'s own switch is made can\'t be read right now.'], [undefined, 'Whether Discord\'s own switch is made can\'t be read right now.'],
    ['unsaid', 'Discord\'s switch is made and Jarvis has started since. Check that the bot shows offline.'],
    ['kept', 'Discord\'s switch is made, but Jarvis\'s last start kept Discord on.']
  ]) for (const steps of [true, false]) {
    const v = view({}, { switch: s, steps });
    assert.equal(v.line, `${all} ${end}`, String(s));
    assert.deepEqual(v.notes, steps ? [FOOT] : [NO_STEPS, FOOT]);
  }
  assert.equal(/yours to say/.test(view({}, { steps: false, switch: 'waits' }).line), false);
  assert.equal(view({}, { switch: 'again' }).line, 'Switching Discord off: 7 of 7 done. Discord\'s own switch was made again. Jarvis\'s last start had already left Discord out.');
  const words = [src('lib/orbit/retire.js'), src('orbit/Retire.jsx')].join('\n').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(/proven|condition|safe to|ready to switch|enough/i.test(words), false);
});

test('each row in words, and where it was read', () => {
  assert.deepEqual(view().rows.map(r => [r.name, r.line]), [
    ['Backup alerts', 'Set up, and your test arrived on Thu 06-12.'],
    ['Your iPhone counts for notifications', 'A phone is counted.'],
    ['Feeds and alerts in JarvisOS only', 'They left Discord yesterday.'],
    ['Fire drill', 'Passed on Sun 06-15. The backup alert arrived.'],
    ['Jarvis connected through JarvisOS', 'Connected, channel 9.8.7.'],
    ['Every agent\'s posts arrive in JarvisOS', 'All 3 have posted here. The quietest, Quill, last posted on Sun 06-08.'],
    ['The kiln runs alone', '2 of its 2 items on the board are done.']
  ]);
  for (const over of [{}, Object.fromEntries([...ROWS, 'step-1'].map(id => [id, { state: 'unknown' }])), Object.fromEntries([...ROWS, 'step-1'].map(id => [id, { state: 'open', why: 'new' }]))])
    for (const r of view(over).rows) assert.ok(r.from.length > 3 && r.line.endsWith('.') && !/undefined|null|NaN/.test(JSON.stringify([r.line, r.name, r.from, r.next ?? ''])), JSON.stringify(r));
  assert.ok(view(Object.fromEntries(ROWS.map(id => [id, { state: 'unknown' }]))).rows.slice(0, 6).every(r => r.mark === 'Can\'t tell' && r.button === null && r.next === null));
});
test('the drill\'s row is its record: the day, the result, and the backup alert only when the record says', () => {
  assert.equal(say('drill', { alert: null }).line, 'Passed on Sun 06-15.');
  assert.equal(say('drill', { state: 'open', why: 'failed', alert: 'no' }).line, 'Not passed on Sun 06-15. The backup alert did not arrive.');
  assert.equal(say('drill', { state: 'open', why: 'old', at: at(1) }).line, 'The last one passed on Sun 06-01, more than 14 days ago. The backup alert arrived.');
  assert.equal(say('drill', { state: 'open', why: 'practice', alert: 'yes' }).line, 'A practice run on Sun 06-15, which does not count as passed. The backup alert arrived.');
  assert.equal(say('drill', { state: 'open', why: 'unfinished', at: NOW, alert: null }).line, 'One ran today, and not all of its questions were answered.');
  assert.equal(say('drill', { state: 'open', why: 'none' }).line, 'None has run yet.');
  const wait = view({ drill: { state: 'open', why: 'answers', at: NOW } });
  assert.match(wait.line, /Next: your answers to the fire drill\.$/);
  assert.equal(wait.rows[3].line, 'One ran today. Its result is not final yet.');
});
test('the other rows, not done', () => {
  assert.equal(say('backup', { state: 'open', why: 'untested' }).line, 'Set up, but no test has arrived yet.');
  assert.equal(say('iphone', { state: 'open', why: 'push' }).line, 'A phone is counted, but its notifications are off.');
  assert.match(view({ iphone: { state: 'open', why: 'push' } }).line, /Next: notifications on, on your iPhone\.$/);
  assert.match(say('feeds', { state: 'open', why: 'odd' }).line, /still go to Discord/);
  assert.equal(say('channel', { state: 'open', why: 'away' }).line, 'Not connected now.');
  assert.equal(say('channel', { version: null }).line, 'Connected. He did not say which version of the channel.');
  assert.equal(say('agents', { quietest: { name: 'Moss', at: null, since: at(1) } }).line, 'All 3 have posted here. The quietest, Moss, was first seen on Sun 06-01 and has no post left to show.');
  for (const quietest of [null, undefined, {}, { name: 'Moss', at: null, since: null }]) assert.equal(say('agents', { quietest }).line, 'All 3 have posted here.');
  const never = names => ({ state: 'open', why: 'never', never: names, quietest: undefined });
  assert.equal(say('agents', never(['Moss'])).line, 'Moss has not posted in JarvisOS yet.');
  assert.equal(say('agents', never(['Moss', 'Quill'])).line, 'Moss and Quill have not posted in JarvisOS yet.');
  assert.match(view({ agents: never(['Moss']) }).line, /Next: a first post from Moss\.$/);
  assert.equal(say('agents', { state: 'open', why: 'silent' }).line, 'Nothing from any agent has arrived in the last 7 days.');
  assert.match(view({ agents: { state: 'open', why: 'silent' } }).line, /Next: a post in the Feed from any agent\.$/);
  assert.equal(say('agents', { state: 'unknown' }).line, 'The Feed, or who posted in it before, could not be read whole.');
  assert.equal(say('step-1', { state: 'open', ready: 1 }).line, '1 of its 2 items on the board is done.');
  assert.equal(say('step-1', { state: 'unknown', ready: 1, missing: 1 }).line, '1 of its 2 items on the board is done. 1 is not on it.');
  assert.equal(say('step-1', { of: 1, ready: 1 }).line, 'Its item on the board is done.');
  assert.equal(say('step-1', { state: 'unknown', name: null, of: undefined }).name, 'A step on Jarvis\'s list');
});

test('off: said once and with no rows; gone, taken out or not an answer: no card', () => {
  assert.deepEqual(retireView(cleanRetire({ state: 'off', at: NOW, rows: [] }), NOW), { off: true, line: OFF_LINE, rows: [], notes: [] });
  assert.equal(OFF_LINE, 'Discord is off. Jarvis started without it, and the feeds and alerts stay in JarvisOS.', 'only what was read');
  assert.equal(retireView(cleanRetire({ state: 'gone', at: NOW, rows: [] }), NOW), null);
  for (const v of [null, undefined, 'x', [], {}, { state: 'left', at: NOW }, { state: 'left', at: NOW, rows: [] }, { state: 'left', at: 'x', rows: [row('backup')] }, { state: 'left', at: NOW, rows: [row('backup'), null] }, { state: 'done', at: NOW }]) assert.equal(cleanRetire(v), null, JSON.stringify(v));
  assert.equal(retireView(null, NOW), null);
});
test('the notes: the switch only when there is something to say, no steps said, an old reading dated', () => {
  assert.deepEqual(view().notes, [FOOT]);
  const some = { drill: { state: 'open', why: 'none' } };
  assert.deepEqual(view(some, { steps: false }).notes, [NO_STEPS, FOOT]);
  for (const s of ['waits', 'feeds', 'odd', 'unknown', 'toString']) assert.equal(view(some, { switch: s }).notes.length, 2, s);
  assert.equal(view({}, { switch: 'waits' }).notes.length, 2);
  // Made, and he has started since: on the closed card too, whatever is open, and once.
  const v = view(some, { switch: 'unsaid' });
  assert.equal(v.line, 'Switching Discord off: 6 of 7 done. Next: the fire drill, 15 minutes on your phone. Discord\'s switch is made and Jarvis has started since. Check that the bot shows offline.');
  assert.deepEqual([v.notes, v.rows.length], [[FOOT], 7]);
  assert.match(view({ drill: { state: 'unknown' } }, { switch: 'kept' }).line, /Can't tell now: Fire drill\. Discord's switch is made, but Jarvis's last start kept Discord on\.$/);
  const old = answer({}, { at: NOW - RETIRE_OLD_MS - 1 });
  assert.match(retireView(cleanRetire(old), NOW).line, / As of 1:54 PM\.$/);
  assert.equal(/As of/.test(retireView(cleanRetire({ ...old, at: old.at + 1 }), NOW).line), false);
});
test('the day beside a time', () => {
  assert.deepEqual([NOW, at(17), at(9)].map(t => dayWords(t, NOW)), ['today', 'yesterday', 'Mon 06-09']);
});

test('two buttons, only where the real one stands, and only while its row is not done', () => {
  const v = view(Object.fromEntries([...ROWS, 'step-1'].map(id => [id, { state: 'open', why: 'none' }])));
  assert.deepEqual(v.rows.filter(r => r.button).map(r => [r.key, r.button.label, r.button.to]), [['backup', 'Set up backup alerts', PLACES.backup], ['drill', 'Start the drill', PLACES.drill]]);
  assert.equal(view().rows.some(r => r.button), false);
  assert.deepEqual(say('drill', { state: 'open', why: 'answers' }).button, { label: 'Answer the drill', to: PLACES.drill });
  assert.match(say('agents').from, /^the Feed, which the agents write themselves,/);
  assert.match(src('orbit/BackupAlerts.jsx'), new RegExp(`id="${PLACES.backup}"`));
  assert.match(src('orbit/BackupAlerts.jsx'), /make: 'Set up backup alerts'/);
  assert.match(src('orbit/FireDrill.jsx'), new RegExp(`id="${PLACES.drill}"`));
});
test('the card reads and opens Chat\'s settings, and does nothing else', () => {
  const card = src('orbit/Retire.jsx');
  assert.deepEqual([...card.matchAll(/fetch\('([^']+)', \{ ([^}]*)\}/g)].map(m => [m[1], /method|body/.test(m[2])]), [['/api/retire', false]]);
  assert.deepEqual([...card.matchAll(/onClick=\{([^}]*)\}/g)].map(m => m[1]), ['() => setOpen(!open)', '() => onSettings(r.button.to)']);
  assert.match(card, /\[401, 403, 404\]\.includes\(res\.status\)/);
  const over = src('orbit/Overview.jsx');
  assert.equal(over.split('<Retire ').length, 2);
  assert.match(over, /<Fragment key="usage">\s*<Retire now=\{now\} onSettings=\{onSettings\} \/>\s*<div className="o-row">\s*<Usage /, 'one line takes it out, and Usage keeps its place');
  const app = src('orbit/OrbitApp.jsx');
  assert.match(app, /const goSettings = part => \{ setChatSettings\(part\); go\(\{ tab: 'chat' \}\); \};/);
  assert.match(app, /onTry=\{goTry\} onSettings=\{goSettings\}/);
  assert.match(src('orbit/Chat.jsx'), /<SettingsSheet chat=\{chat\} now=\{now\} part=\{settings\} /);
  assert.match(src('orbit/Chat.jsx'), /onSettings=\{\(\) => setSettings\(true\)\}/, 'by the menu it opens at its top');
  assert.match(src('orbit/Chat.jsx'), /function SettingsSheet\(\{ chat, now, part = null, onClose \}\) \{\s*useLandOn\(part\);/);
  const land = src('orbit/useLandOn.js');
  assert.match(land, /grown\.observe\(sheet, \{ childList: true, subtree: true \}\);\s*land\(\);\s*late = true;\s*return \(\) => \{ end\(\); dark\(\); \};/);
  assert.match(land, /const touches = \['pointerdown', 'touchmove', 'wheel', 'keydown'\];/, 'his own scroll ends it, a swipe too while the taps are held');
  assert.match(land, /lit = part;\s*if \(late\) holdTaps\(\);/, 'a row that came late moves the sheet: no tap for a moment');
  assert.equal(Object.keys(STATE_WORDS).length, 3);
});
