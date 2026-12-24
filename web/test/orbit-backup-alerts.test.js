// What "If JarvisOS is down" and "Count this iPhone" say, and which buttons they have
// (src/lib/orbit/backup-alerts.js), and where the private name may be (BackupAlerts.jsx).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { awayNote, backupView, countTitle, countView, ELSEWHERE, NAME_WARNING, NO_FACE_ID, NOT_APPROVER, SHOWN_MS, steps, TEST_SAYS, YES_HOLD_MS } from '../src/lib/orbit/backup-alerts.js';

const AT = Date.UTC(2026, 11, 23, 16, 0);
const s = over => ({ topic: 'here', why: null, version: 'a'.repeat(16), provenAt: null, test: null, approver: true, passkey: true, device: {}, others: [], ...over });
const src = p => readFile(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('"Set up" is said only once he confirmed that a test arrived', () => {
  for (const x of [s({ topic: 'none' }), s(), s({ test: { id: 'b', at: AT } }), s({ test: { id: 'b', at: AT }, provenAt: AT }), s({ topic: 'unknown', why: 'locked', provenAt: AT })]) {
    assert.notEqual(backupView(x).state, 'proven');
    assert.doesNotMatch(backupView(x).line, /^Set up/);
  }
  const v = backupView(s({ provenAt: AT }));
  assert.equal(v.state, 'proven');
  assert.match(v.line, /^Set up\. You confirmed that a test arrived: /);
  assert.match(backupView(s()).line, /isn't proven yet/);
});

test('the test is called what it says on his phone', async () => {
  assert.match(await readFile(new URL('../../server/lib/ntfy-note.mjs', import.meta.url), 'utf8'), new RegExp(`backupTest: '${TEST_SAYS}'`));
  assert.ok(backupView(s({ test: { id: 'b', at: AT } })).line.includes(`"${TEST_SAYS}"`));
});

test('a name that is there is never offered Set up again: show, replace or test it', () => {
  assert.deepEqual(backupView(s({ topic: 'none' })).actions, ['make']);
  assert.deepEqual(backupView(s()).actions, ['test', 'show', 'replace']);
  assert.deepEqual(backupView(s({ provenAt: AT })).actions, ['test', 'show', 'replace']);
  assert.deepEqual(backupView(s({ test: { id: 'b', at: AT } })).actions, ['yes', 'no', 'show', 'replace']);
});

test('a Keychain that can\'t be asked is said in the server\'s words, with nothing to change', () => {
  assert.deepEqual(backupView(s({ topic: 'unknown', why: 'It is locked.' })), { state: 'unknown', line: 'It is locked.', no: null, actions: ['again'] });
});

test('the name takes Face ID on an approver device: without either, no button for it, and why', () => {
  for (const topic of ['none', 'here']) {
    const plain = backupView(s({ topic, approver: false }));
    assert.deepEqual([plain.no, plain.actions], [NOT_APPROVER, []]);
    const noKey = backupView(s({ topic, passkey: false }));
    assert.equal(noKey.no, NO_FACE_ID);
    assert.equal(noKey.actions.some(a => ['make', 'show', 'replace'].includes(a)), false);
  }
});

const phone = { name: 'iPhone', iphone: true, push: true, counted: false, fixed: false };
const other = over => ({ id: 'o'.repeat(16), name: 'Old phone', push: true, fixed: false, at: AT, ...over });

test('counting: offered on an iPhone with notifications on and Face ID alone; an iPad is told to use the iPhone', () => {
  assert.equal(countView(s({ device: phone })).action, 'count');
  assert.equal(countView(s({ device: { ...phone, push: false } })).action, null);
  assert.equal(countView(s({ device: phone, approver: false })).action, null);
  assert.equal(countView(s({ device: phone, passkey: false })).action, null);
  assert.match(countView(s({ device: phone, passkey: false })).line, /takes Face ID, which isn't set up on it yet\. In the Chat menu, tap Restart Jarvis/);
  assert.match(countView(s({ device: { ...phone, counted: true, push: false } })).line, /notifications are off/);
  const pad = s({ device: { ...phone, name: 'iPad', iphone: false } });
  assert.deepEqual([countView(pad).action, countTitle(pad)], [null, 'The iPhone that counts']);
  assert.match(countView(pad).line, /An iPad can't be/);
});

test('a counted iPhone can stop counting itself whatever else it has lost; one config counts can\'t, and says why', () => {
  const on = { ...phone, counted: true };
  for (const over of [{}, { approver: false }, { passkey: false }, { device: { ...on, push: false } }, { device: { ...on, iphone: false } }]) assert.equal(countView(s({ device: on, ...over })).action, 'uncount');
  const fixed = countView(s({ device: { ...on, fixed: true } }));
  assert.deepEqual([fixed.action, /by a setting on the Mac mini\. Only a change there stops it/.test(fixed.line)], [null, true]);
});

test('every page lists each device that counts, and which one a setting on the Mac mini counts', () => {
  const others = [other(), other({ id: 'x', name: 'Desk phone', fixed: true, push: false })];
  const list = 'Old phone, Desk phone (by a setting on the Mac mini; its notifications are off).';
  const pages = [phone, { ...phone, push: false }, { ...phone, name: 'iPad', iphone: false }];
  for (const device of pages) for (const over of [{}, { approver: false }, { passkey: false }, { topic: 'unknown', why: 'x' }]) assert.equal(countView(s({ device, others, ...over })).also, `Counted now: ${list}`);
  for (const device of [{ ...phone, counted: true }, { ...phone, counted: true, fixed: true }]) assert.equal(countView(s({ device, others })).also, `Also counted: ${list}`);
  assert.equal(countView(s({ device: phone })).also, null);
  assert.doesNotMatch(countView(s({ device: { ...phone, name: 'iPad', iphone: false }, others })).line, /No iPhone is counted/);
});

test('two of one name are told apart by the day they were paired', () => {
  assert.match(countView(s({ device: phone, others: [other({ name: 'iPhone' })] })).also, /^Counted now: iPhone \(paired \w{3}, Dec 2[34]\)\.$/);
  const v = countView(s({ device: { ...phone, name: 'Mine' }, others: [other(), other({ id: 'x', at: AT - 40 * 86400e3 })] }));
  assert.match(v.also, /^Counted now: Old phone \(paired \w{3}, Dec 2[34]\), Old phone \(paired \w{3}, Nov 1[34]\)\.$/);
});

test('before he counts this iPhone the page says which one that ends, and sends just those', () => {
  assert.deepEqual((({ before, instead }) => [before, instead])(countView(s({ device: phone }))), [null, []]);
  const one = countView(s({ device: phone, others: [other(), other({ id: 'x', name: 'Desk phone', fixed: true })] }));
  assert.deepEqual([one.before, one.instead], ['Only one iPhone counts at a time: count this one, and Old phone no longer counts.', ['o'.repeat(16)]]);
  const two = countView(s({ device: phone, others: [other(), other({ id: 'x', name: 'B' })] }));
  assert.match(two.before, /Old phone and B no longer count\.$/);
  // Where it can't be counted, or counts already, a tap ends nobody's.
  for (const x of [{ device: { ...phone, counted: true } }, { device: { ...phone, iphone: false } }, { device: phone, passkey: false }]) assert.equal(countView(s({ ...x, others: [other()] })).before, null);
});

test('a test is answered where Face ID is set up; elsewhere the row says so and has no Yes', () => {
  const v = backupView(s({ test: { id: 'b', at: AT }, passkey: false }));
  assert.deepEqual([v.no, v.actions], [ELSEWHERE, []]);
  assert.deepEqual(backupView(s({ test: { id: 'b', at: AT }, approver: false })).no, NOT_APPROVER);
});

test('Yes and No are held from the first paint of a test, a little longer than the server refuses them', async () => {
  const code = await src('orbit/BackupAlerts.jsx');
  assert.match(code, /const held = ready !== test;/);
  assert.equal(code.match(/setReady\(/g).length, 1);
  assert.match(code, /setTimeout\(\(\) => setReady\(test\), YES_HOLD_MS\)/);
  const min = Number(/ANSWER_MIN_MS = (\d+);/.exec(await readFile(new URL('../../server/lib/backup-topic.mjs', import.meta.url), 'utf8'))[1]);
  assert.ok(min >= 2500 && YES_HOLD_MS > min && YES_HOLD_MS < min + 1000);
});

test('the copy on the clipboard: said in the warning, blanked by Hide it and by Yes, in the tap itself', async () => {
  assert.match(NAME_WARNING, /clipboard until you tap "Hide it" or "Yes, it arrived"/);
  const code = await src('orbit/BackupAlerts.jsx');
  assert.match(code, /if \(what === 'yes'\) wipe\(\);\n\s+try \{/, 'before anything is waited for');
  assert.match(code, /onHide=\{\(\) => \{ wipe\(\); setShown\(null\); \}\}/);
  assert.match(code, /document\.visibilityState === 'hidden' && copied\.current\) flushSync\(/);
  assert.match(awayNote(true), /Remove the old name/);
  assert.doesNotMatch(awayNote(false), /old name/);
});

test('the steps after a replaced name say to take the old one out', () => {
  assert.equal(steps(false).length, 3);
  assert.equal(steps(true).some(x => /old name/.test(x)), true);
});

test('the private name stays in the component: no storage, no address, no message, no log; it leaves by itself', async () => {
  const code = `${await src('orbit/BackupAlerts.jsx')}\n${await src('orbit/backupApi.js')}`;
  assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB|console\.|location|document\.title|history\./);
  assert.match(code, /setShown\(\{ name, replaced: what === 'replace', until: Date\.now\(\) \+ SHOWN_MS \}\)/);
  assert.match(code, /setTimeout\(\(\) => setShown\(null\), Math\.max\(0, shown\.until - Date\.now\(\)\)\)/);
  assert.ok(SHOWN_MS <= 5 * 60e3);
  // Every address is one of the server's fixed ones.
  assert.deepEqual([...code.matchAll(/fetch\(([^,]+),/g)].map(m => m[1]), ['`${BASE}/${what}`', 'BASE']);
  assert.match(code, /disabled=\{busy !== null \|\| \(\(a === 'yes' \|\| a === 'no'\) && held\)\}/);
});

test('Chat\'s settings have the rows, under Notifications', async () => {
  assert.match(await src('orbit/Chat.jsx'), /<Notifications onChange=\{load\} \/>\n\s+<BackupAlerts \/>/);
});
