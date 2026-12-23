// What "If JarvisOS is down" and "Count this iPhone" say, and which buttons they have
// (src/lib/orbit/backup-alerts.js), and where the private name may be (BackupAlerts.jsx).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { backupView, countTitle, countView, NO_FACE_ID, NOT_APPROVER, SHOWN_MS, steps, TEST_SAYS, YES_HOLD_MS } from '../src/lib/orbit/backup-alerts.js';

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

test('counting: offered on an iPhone with notifications on alone; an iPad is told to use the iPhone', () => {
  const phone = { iphone: true, push: true, counted: false };
  assert.equal(countView(s({ device: phone })).action, 'count');
  assert.equal(countView(s({ device: { ...phone, push: false } })).action, null);
  assert.equal(countView(s({ device: phone, approver: false })).action, null);
  assert.equal(countView(s({ device: { ...phone, counted: true } })).action, 'uncount');
  assert.match(countView(s({ device: { ...phone, counted: true, push: false } })).line, /notifications are off/);
  assert.equal(countView(s({ device: { ...phone, counted: true, fixed: true } })).action, null);
  const pad = s({ device: { iphone: false, push: true, counted: false } });
  assert.deepEqual([countView(pad).action, countTitle(pad)], [null, 'The iPhone that counts']);
  assert.match(countView(pad).line, /An iPad can't be/);
  assert.equal(countView({ ...pad, others: [{ name: 'iPhone', push: true }, { name: 'Old', push: false }] }).line, 'Counted: iPhone, Old (its notifications are off).');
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
  assert.match(code, /disabled=\{busy !== null \|\| \(\(a === 'yes' \|\| a === 'no'\) && heldFor === test\)\}/);
  assert.ok(YES_HOLD_MS >= 1000);
});

test('Chat\'s settings have the rows, under Notifications', async () => {
  assert.match(await src('orbit/Chat.jsx'), /<Notifications onChange=\{load\} \/>\n\s+<BackupAlerts \/>/);
});
