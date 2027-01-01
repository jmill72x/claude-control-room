// The two pairing files fail closed (lib/pair-files.mjs; board 087549a9, Ultron's third
// 12-08 medium on pairing): devices.json or passkeys.json that is there and can't be read
// as this server writes it, or that is gone, is not "nobody is paired" or "nobody has
// Face ID". The run is closed instead: the admin socket approves no code, changes no
// approver mark and confirms no passkey, nothing is written over what was found, and
// the file is paged. A new install (no file, and nothing that says one was ever there)
// works as it did. Every server here is the test's own, in a temp folder of its own;
// every name and host is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { shortTmp } from './helpers/temp.mjs';
import { mkdtemp, mkdir, readFile, writeFile, rm, chmod, stat, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { call } from './helpers/chat-env.mjs';
import { authenticator, direct, HOST, PAGE } from './helpers/passkey.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createDeviceStore, isDeviceRow, isPairedApprover, COOKIE_NAME, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { createStepUp, deviceEvent, isPasskeyRow, passkeyStartLine } from '../lib/stepup.mjs';
import { createMachineAsks, ASK_AFTER_NOTE_MS } from '../lib/machine-asks.mjs';
import { createAgentStop } from '../lib/agent-stop.mjs';
import { createChatRoutes, createAdminRouter } from '../lib/chat-routes.mjs';
import { createShortcutAdminRouter } from '../lib/shortcut-routes.mjs';
import { createShortcutKeys } from '../lib/shortcut-keys.mjs';
import { chatEventLine } from '../lib/chat-events.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';
import {
  readRows, readSeen, judgePairFiles, problemWords, closedWords, pageWords, noteWords, pairStartLine, pairNtfyTitle, createPairGuard, codeOf,
  DEVICES_FILE, PASSKEYS_FILE, PAIR_FILES, SEEN_FILE, HELD_MARK, NOT_JUDGED, NOT_WRITTEN, PAGE_RETRY_MS, READ_RETRY_WAITS_MS, README_SECTION
} from '../lib/pair-files.mjs';

const LOGIN = 'owner@example.test';
const OWNER = { ...PAGE, 'tailscale-user-login': LOGIN };
const CHECK = fileURLToPath(new URL('../pair-files-check.mjs', import.meta.url));
const T0 = 1794380000000;
const UNTIL = `Until that is put right and the JarvisOS server restarted, this Mac approves no pairing code, sets no approver mark and confirms no Face ID passkey (README: "${README_SECTION}")`;
const mode = async p => (await stat(p)).mode & 0o777;
const there = async p => { try { await stat(p); return true; } catch { return false; } };
// The wait between tries of a file that can't be read, for every store and guard here
// but the tests of the wait itself: none.
const quick = async () => {};

// ---- 1. reading one file ----

test('readRows: a list of rows is read; no file is absent; anything else that is there is broken, and why', async () => {
  const dir = await mkdtemp(join(shortTmp(), 'pf-'));
  try {
    const p = join(dir, 'list.json');
    const isRow = v => v !== null && typeof v === 'object' && typeof v.id === 'string';
    assert.deepEqual(await readRows(p, isRow), { state: 'absent', rows: [] });
    await writeFile(p, '[{"id":"a"},{"id":"b","more":1}]');
    assert.deepEqual(await readRows(p, isRow), { state: 'read', rows: [{ id: 'a' }, { id: 'b', more: 1 }] });
    // An empty list is a list, unless the caller's file is never empty.
    await writeFile(p, '[]');
    assert.deepEqual(await readRows(p, isRow), { state: 'read', rows: [] });
    assert.deepEqual(await readRows(p, isRow, { empty: true }), { state: 'read', rows: [] });
    for (const never of [false, undefined, null, 0, 'no']) assert.deepEqual(await readRows(p, isRow, { empty: never }), never === undefined ? { state: 'read', rows: [] } : { state: 'broken', why: 'malformed', code: null, rows: [] }, String(never));
    // Not JSON, no list, or a list with one entry that is no row: malformed, and no row is kept.
    for (const text of ['', '{ not json', 'null', '7', '"[]"', '{"devices":[]}', '[{"id":"a"},7]', '[{"id":"a"},{"id":7}]', '[null]', '[[]]']) {
      await writeFile(p, text);
      assert.deepEqual(await readRows(p, isRow), { state: 'broken', why: 'malformed', code: null, rows: [] }, text);
    }
    // There, and not readable: the error's code, never its path.
    await writeFile(p, '[{"id":"a"}]');
    await chmod(p, 0o000);
    try { assert.deepEqual(await readRows(p, isRow, { pause: quick }), { state: 'broken', why: 'unreadable', code: 'EACCES', rows: [] }); } finally { await chmod(p, 0o600); }
    await rm(p);
    await mkdir(p);
    assert.deepEqual(await readRows(p, isRow, { pause: quick }), { state: 'broken', why: 'unreadable', code: 'EISDIR', rows: [] });
    // Only "no such file" is absent, whatever else a read throws.
    const failing = code => readRows(p, isRow, { pause: quick, read: async () => { throw Object.assign(new Error(`/secret/path ${code}`), { code }); } });
    assert.deepEqual(await failing('ENOENT'), { state: 'absent', rows: [] });
    for (const [code, said] of [['EIO', 'EIO'], ['ENOTDIR', 'ENOTDIR'], ['ELOOP', 'ELOOP'], [undefined, 'error'], ['not a code', 'error'], [7, 'error']]) {
      assert.deepEqual(await failing(code), { state: 'broken', why: 'unreadable', code: said, rows: [] }, String(code));
    }
    assert.deepEqual([codeOf({ code: 'EACCES' }), codeOf({ code: 'eacces' }), codeOf(null), codeOf({ code: `E${'X'.repeat(40)}` })], ['EACCES', 'error', 'error', 'error']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// Ultron's 12-10 low (board 66782e2b): one failed read decided the whole run.
test('a file that can\'t be read is tried three times over a second before it is called broken; one that is not there, or is not the list, is not tried again', async () => {
  const dir = await mkdtemp(join(shortTmp(), 'pf-'));
  try {
    const p = join(dir, 'devices.json');
    const isRow = v => v !== null && typeof v === 'object' && typeof v.id === 'string';
    const err = code => Object.assign(new Error(`/secret/path ${code}`), { code });
    // `answers` is what each read does, in turn: an error's code to throw, or the text.
    const world = answers => {
      const w = { reads: 0, waits: [], said: [] };
      w.opts = {
        read: async (path, enc) => { assert.deepEqual([path, enc], [p, 'utf8']); const a = answers[w.reads++]; if (a === undefined) throw new Error('one read too many'); if (a.startsWith('E')) throw err(a); return a; },
        pause: async ms => { w.waits.push(ms); },
        log: line => w.said.push(line)
      };
      return w;
    };
    const GOOD = '[{"id":"a"}]';
    assert.deepEqual(READ_RETRY_WAITS_MS, [300, 700]);
    assert.ok(Object.isFrozen(READ_RETRY_WAITS_MS));
    // Read at once: one read, no wait, nothing said.
    let w = world([GOOD]);
    assert.deepEqual(await readRows(p, isRow, w.opts), { state: 'read', rows: [{ id: 'a' }] });
    assert.deepEqual([w.reads, w.waits, w.said], [1, [], []]);
    // It stays unreadable: three reads, a wait before the second and the third, and the last error's code.
    w = world(['EIO', 'EIO', 'EACCES']);
    assert.deepEqual(await readRows(p, isRow, w.opts), { state: 'broken', why: 'unreadable', code: 'EACCES', rows: [] });
    assert.deepEqual([w.reads, w.waits, w.said], [3, [300, 700], []]);
    // It comes good on the second or the third read: read, and said once, with the first error's code and no path.
    w = world(['EIO', GOOD]);
    assert.deepEqual(await readRows(p, isRow, w.opts), { state: 'read', rows: [{ id: 'a' }] });
    assert.deepEqual([w.reads, w.waits, w.said], [2, [300], ['pairing: devices.json could not be read at first (EIO); it was read on try 2']]);
    w = world(['EBUSY', 'EIO', GOOD]);
    assert.deepEqual(await readRows(p, isRow, w.opts), { state: 'read', rows: [{ id: 'a' }] });
    assert.deepEqual([w.reads, w.waits, w.said], [3, [300, 700], ['pairing: devices.json could not be read at first (EBUSY); it was read on try 3']]);
    // Not there is an answer, at the first read or a later one: no more tries.
    w = world(['ENOENT', GOOD]);
    assert.deepEqual(await readRows(p, isRow, w.opts), { state: 'absent', rows: [] });
    assert.deepEqual([w.reads, w.waits, w.said], [1, [], []]);
    w = world(['EIO', 'ENOENT', GOOD]);
    assert.deepEqual(await readRows(p, isRow, w.opts), { state: 'absent', rows: [] });
    assert.deepEqual([w.reads, w.waits, w.said], [2, [300], []]);
    // Read, and not the list this server writes: that is what is on file, and no later read changes it.
    for (const text of ['{ not json', '[]', '{"devices":[]}']) {
      w = world([text, GOOD]);
      assert.deepEqual(await readRows(p, isRow, { ...w.opts, empty: false }), { state: 'broken', why: 'malformed', code: null, rows: [] }, text);
      assert.deepEqual([w.reads, w.waits], [1, []], text);
    }
    w = world(['EIO', '{ not json', GOOD]);
    assert.deepEqual(await readRows(p, isRow, w.opts), { state: 'broken', why: 'malformed', code: null, rows: [] });
    assert.deepEqual([w.reads, w.said], [2, ['pairing: devices.json could not be read at first (EIO); it was read on try 2']]);
    // The caller's own waits: none is one read.
    w = world(['EIO', GOOD]);
    assert.deepEqual(await readRows(p, isRow, { ...w.opts, waits: [] }), { state: 'broken', why: 'unreadable', code: 'EIO', rows: [] });
    assert.equal(w.reads, 1);
    // The note is read the same way.
    w = world(['EIO', 'EIO', '{"devices.json":"then"}']);
    assert.deepEqual(await readSeen(p, w.opts.read, w.opts), { state: 'read', seen: { 'devices.json': 'then' } });
    assert.deepEqual([w.reads, w.waits, w.said], [3, [300, 700], ['pairing: devices.json could not be read at first (EIO); it was read on try 3']]);
    w = world(['EIO', 'EIO', 'EPERM', '{}']);
    assert.deepEqual(await readSeen(p, w.opts.read, w.opts), { state: 'broken', code: 'EPERM', seen: {} });
    assert.equal(w.reads, 3);
    w = world(['EIO', 'ENOENT']);
    assert.deepEqual(await readSeen(p, w.opts.read, w.opts), { state: 'absent', seen: {} });

    // With nothing handed in, the waits are real: a folder where the file should be is
    // read three times, and that takes the second it is meant to.
    await mkdir(p);
    const t0 = process.hrtime.bigint();
    assert.deepEqual(await readRows(p, isRow), { state: 'broken', why: 'unreadable', code: 'EISDIR', rows: [] });
    const took = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(took >= 950 && took < 5000, `three tries over a second, took ${Math.round(took)} ms`);
    // And a file that is put right between two tries is read (the real read, the real wait).
    const late = join(dir, 'late.json');
    await mkdir(late);
    const said = [];
    const reading = readRows(late, isRow, { log: line => said.push(line) });
    setTimeout(async () => { await rm(late, { recursive: true }); await writeFile(late, GOOD); }, 100);
    assert.deepEqual(await reading, { state: 'read', rows: [{ id: 'a' }] });
    // (On try 2, or on try 3 when the machine is busy and the file came late.)
    assert.equal(said.length, 1);
    assert.ok(/^pairing: late\.json could not be read at first \(EISDIR\); it was read on try [23]$/.test(said[0]), said[0]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a row is what each store writes: a device has an id and a token hash, a passkey its device, credential, key and site', () => {
  assert.equal(isDeviceRow({ id: 'a', tokenSha256: 'b' }), true);
  assert.equal(isDeviceRow({ id: 'a', tokenSha256: 'b', revokedAt: 1, approver: false, push: null }), true);
  for (const bad of [null, [], 'a', 7, {}, { id: 'a' }, { tokenSha256: 'b' }, { id: 1, tokenSha256: 'b' }, { id: 'a', tokenSha256: null }]) assert.equal(isDeviceRow(bad), false, JSON.stringify(bad));
  const key = { deviceId: 'a', credId: 'b', spki: 'c', rpId: 'd' };
  assert.equal(isPasskeyRow(key), true);
  for (const field of Object.keys(key)) {
    assert.equal(isPasskeyRow({ ...key, [field]: undefined }), false, field);
    assert.equal(isPasskeyRow({ ...key, [field]: 7 }), false, field);
  }
  for (const bad of [null, [], 'a', {}]) assert.equal(isPasskeyRow(bad), false, JSON.stringify(bad));
});

test('readSeen: the note names only the two files and the mark that a passkey counts; none is no knowledge; one that is there and is no such map is broken', async () => {
  const dir = await mkdtemp(join(shortTmp(), 'pf-'));
  try {
    const p = join(dir, SEEN_FILE);
    assert.deepEqual(await readSeen(p), { state: 'absent', seen: {} });
    await writeFile(p, JSON.stringify({ 'devices.json': '2026-12-01T00:00:00.000Z', 'passkeys.json': '', 'other.json': 'x', extra: 1 }));
    assert.deepEqual(await readSeen(p), { state: 'read', seen: { 'devices.json': '2026-12-01T00:00:00.000Z' } });
    await writeFile(p, JSON.stringify({ 'devices.json': 1, 'passkeys.json': 'then' }));
    assert.deepEqual(await readSeen(p), { state: 'read', seen: { 'passkeys.json': 'then' } }, 'only a time written as text counts');
    await writeFile(p, '{}');
    assert.deepEqual(await readSeen(p), { state: 'read', seen: {} });
    // The mark that a passkey counts: a time written as text, like the names. To take it
    // off by hand, anything else will do (`false`), or the line removed.
    assert.equal(HELD_MARK, 'passkey-held');
    await writeFile(p, JSON.stringify({ 'passkeys.json': 'then', 'passkey-held': 'later' }));
    assert.deepEqual(await readSeen(p), { state: 'read', seen: { 'passkeys.json': 'then', 'passkey-held': 'later' } });
    for (const off of [false, true, null, 0, 1, '', {}, []]) {
      await writeFile(p, JSON.stringify({ 'passkeys.json': 'then', 'passkey-held': off }));
      assert.deepEqual(await readSeen(p), { state: 'read', seen: { 'passkeys.json': 'then' } }, JSON.stringify(off));
    }
    for (const text of ['', '{', '[]', 'null', '"x"', '7']) {
      await writeFile(p, text);
      assert.deepEqual(await readSeen(p), { state: 'broken', code: 'error', seen: {} }, text);
    }
    await writeFile(p, '{}');
    await chmod(p, 0o000);
    try { assert.deepEqual(await readSeen(p, undefined, { pause: quick }), { state: 'broken', code: 'EACCES', seen: {} }); } finally { await chmod(p, 0o600); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// ---- 2. what a start concludes ----

const READ = { state: 'read' }, ABSENT = { state: 'absent' };
// passkeys.json read, with how many of its passkeys count for a paired approver.
const KEYS = { state: 'read', count: 1 }, NO_KEYS = { state: 'read', count: 0 };
const BROKEN = { state: 'broken', why: 'malformed', code: null }, LOCKED = { state: 'broken', why: 'unreadable', code: 'EACCES' };
const NONE = { state: 'absent', seen: {} };
const noted = (...files) => ({ state: 'read', seen: Object.fromEntries(files.map(f => [f, 'then'])) });
const BAD_NOTE = { state: 'broken', code: 'EACCES', seen: {} };
const judged = (devices, passkeys, note) => judgePairFiles({ [DEVICES_FILE]: devices, [PASSKEYS_FILE]: passkeys }, note);

test('judgePairFiles: open only when each file was read, or was never there; a file that is broken or gone closes pairing and is named', () => {
  const open = { closed: false, problems: [] };
  // Read, or a new install: nothing says a file was ever there.
  assert.deepEqual(judged(READ, READ, noted(DEVICES_FILE, PASSKEYS_FILE)), open);
  assert.deepEqual(judged(READ, READ, NONE), open);
  assert.deepEqual(judged(READ, KEYS, BAD_NOTE), open, 'both read, and a passkey counts: the note is not needed');
  assert.deepEqual(judged(ABSENT, ABSENT, NONE), open, 'the new install');
  assert.deepEqual(judged(ABSENT, ABSENT, noted()), open);
  assert.deepEqual(judged(READ, ABSENT, NONE), open, 'paired, and no passkey was ever made');
  assert.deepEqual(judged(READ, ABSENT, noted(DEVICES_FILE)), open);
  // Gone: the note says the file was there.
  assert.deepEqual(judged(ABSENT, READ, noted(DEVICES_FILE, PASSKEYS_FILE)), { closed: true, problems: [{ file: DEVICES_FILE, why: 'missing', how: 'noted', code: null }] });
  assert.deepEqual(judged(READ, ABSENT, noted(DEVICES_FILE, PASSKEYS_FILE)), { closed: true, problems: [{ file: PASSKEYS_FILE, why: 'missing', how: 'noted', code: null }] });
  assert.deepEqual(judged(ABSENT, ABSENT, noted(DEVICES_FILE, PASSKEYS_FILE)), { closed: true, problems: [{ file: DEVICES_FILE, why: 'missing', how: 'noted', code: null }, { file: PASSKEYS_FILE, why: 'missing', how: 'noted', code: null }] });
  assert.deepEqual(judged(ABSENT, ABSENT, noted(DEVICES_FILE)), { closed: true, problems: [{ file: DEVICES_FILE, why: 'missing', how: 'noted', code: null }] }, 'only the file that was noted');
  assert.deepEqual(judged(ABSENT, ABSENT, noted(PASSKEYS_FILE)), { closed: true, problems: [{ file: PASSKEYS_FILE, why: 'missing', how: 'noted', code: null }] });
  // Gone: passkeys.json is there, read or not, and a passkey is only made for a paired device.
  for (const keys of [READ, BROKEN, LOCKED]) {
    const r = judged(ABSENT, keys, NONE);
    assert.equal(r.closed, true);
    assert.deepEqual(r.problems[0], { file: DEVICES_FILE, why: 'missing', how: 'other-file', code: null }, JSON.stringify(keys));
  }
  assert.deepEqual(judged(ABSENT, READ, noted(PASSKEYS_FILE)).problems, [{ file: DEVICES_FILE, why: 'missing', how: 'other-file', code: null }]);
  // The other way round proves nothing: devices.json there says nothing of a passkey ever made.
  assert.deepEqual(judged(READ, ABSENT, noted(DEVICES_FILE)), open);
  // A note that is there and can't be read proves nothing was never there.
  assert.deepEqual(judged(ABSENT, ABSENT, BAD_NOTE), { closed: true, problems: [{ file: DEVICES_FILE, why: 'missing', how: 'note-unreadable', code: 'EACCES' }, { file: PASSKEYS_FILE, why: 'missing', how: 'note-unreadable', code: 'EACCES' }] });
  assert.deepEqual(judged(READ, ABSENT, BAD_NOTE), { closed: true, problems: [{ file: PASSKEYS_FILE, why: 'missing', how: 'note-unreadable', code: 'EACCES' }] });
  assert.deepEqual(judged(READ, ABSENT, { state: 'broken', code: 'error', seen: {} }).problems, [{ file: PASSKEYS_FILE, why: 'missing', how: 'note-unreadable', code: 'error' }]);
  // And a note nobody handed over, or of a state this does not know, is no note read either.
  for (const odd of [null, undefined, 'read', {}, { state: 'unknown', seen: { [PASSKEYS_FILE]: 'x' } }]) assert.equal(judged(READ, ABSENT, odd).problems[0].how, 'note-unreadable', JSON.stringify(odd));
  // Broken: there, and not what this server writes, whatever the note says.
  for (const note of [NONE, noted(DEVICES_FILE, PASSKEYS_FILE), BAD_NOTE]) {
    assert.deepEqual(judged(BROKEN, READ, note), { closed: true, problems: [{ file: DEVICES_FILE, why: 'malformed', code: null }] });
    assert.deepEqual(judged(READ, LOCKED, note), { closed: true, problems: [{ file: PASSKEYS_FILE, why: 'unreadable', code: 'EACCES' }] });
    assert.deepEqual(judged(LOCKED, BROKEN, note).problems.map(p => [p.file, p.why, p.code]), [[DEVICES_FILE, 'unreadable', 'EACCES'], [PASSKEYS_FILE, 'malformed', null]]);
  }
  // A state this does not know, or no answer at all, is closed: never "nothing wrong".
  for (const odd of [undefined, null, 'read', {}, { state: 'fine' }, { state: 'Read' }]) {
    assert.deepEqual(judged(odd, READ, NONE), { closed: true, problems: [{ file: DEVICES_FILE, why: 'unreadable', code: null }] }, JSON.stringify(odd));
    assert.deepEqual(judged(READ, odd, NONE), { closed: true, problems: [{ file: PASSKEYS_FILE, why: 'unreadable', code: null }] }, JSON.stringify(odd));
  }
  for (const none of [undefined, null, 'x']) assert.deepEqual(judgePairFiles(none, NONE).problems.map(p => p.file), PAIR_FILES);
  assert.deepEqual(PAIR_FILES, ['devices.json', 'passkeys.json']);
  assert.equal(SEEN_FILE, 'pair-files-seen.json');
});

// Ultron's 12-10 low (board 66782e2b): `[]` in passkeys.json and a restart gave the
// socket "no approver has Face ID" with every device still paired.
test('judgePairFiles: once the note says a passkey counts, a start at which none counts is closed, whatever is in passkeys.json; without the mark, none counting is an install with no Face ID yet', () => {
  const open = { closed: false, problems: [] };
  const held = (...files) => ({ state: 'read', seen: Object.fromEntries([...files, HELD_MARK].map(f => [f, 'then'])) });
  const EMPTIED = { closed: true, problems: [{ file: PASSKEYS_FILE, why: 'none-count', how: 'noted', code: null }] };
  // The mark and a passkey that counts: open.
  assert.deepEqual(judged(READ, KEYS, held(DEVICES_FILE, PASSKEYS_FILE)), open);
  assert.deepEqual(judged(READ, { state: 'read', count: 3 }, held(DEVICES_FILE, PASSKEYS_FILE)), open);
  // The mark and none that counts: closed, and it is passkeys.json that is named.
  assert.deepEqual(judged(READ, NO_KEYS, held(DEVICES_FILE, PASSKEYS_FILE)), EMPTIED);
  assert.deepEqual(judged(READ, NO_KEYS, held()), EMPTIED, 'the mark alone says it');
  // No count handed over, or one that is no whole number above 0, is none: never "some".
  for (const count of [undefined, null, -1, 0.5, 1.5, NaN, Infinity, '1', true, [1]]) assert.deepEqual(judged(READ, { state: 'read', count }, held(PASSKEYS_FILE)), EMPTIED, String(count));
  // No mark: an install with no Face ID yet, or one whose last passkey this server took away. Open, as it was.
  for (const note of [NONE, noted(), noted(DEVICES_FILE), noted(DEVICES_FILE, PASSKEYS_FILE)]) {
    assert.deepEqual(judged(READ, NO_KEYS, note), open, JSON.stringify(note));
    assert.deepEqual(judged(READ, READ, note), open, JSON.stringify(note));
  }
  // A note that can't be read proves nothing never counted: closed, and the note's code is said.
  assert.deepEqual(judged(READ, NO_KEYS, BAD_NOTE), { closed: true, problems: [{ file: PASSKEYS_FILE, why: 'none-count', how: 'note-unreadable', code: 'EACCES' }] });
  assert.deepEqual(judged(READ, READ, { state: 'broken', code: 'error', seen: {} }).problems, [{ file: PASSKEYS_FILE, why: 'none-count', how: 'note-unreadable', code: 'error' }]);
  for (const odd of [null, undefined, 'read', {}, { state: 'unknown', seen: { [HELD_MARK]: 'x' } }]) assert.deepEqual(judged(READ, NO_KEYS, odd).problems.map(p => [p.why, p.how]), [['none-count', 'note-unreadable']], JSON.stringify(odd));
  // The mark says the file was there, too: gone is gone though its name was never noted.
  assert.deepEqual(judged(READ, ABSENT, held(DEVICES_FILE)), { closed: true, problems: [{ file: PASSKEYS_FILE, why: 'missing', how: 'noted', code: null }] });
  assert.deepEqual(judged(READ, { state: 'absent', count: 0 }, held()), { closed: true, problems: [{ file: PASSKEYS_FILE, why: 'missing', how: 'noted', code: null }] });
  assert.deepEqual(judged(ABSENT, ABSENT, held()).problems, [{ file: PASSKEYS_FILE, why: 'missing', how: 'noted', code: null }], 'and it says nothing of devices.json');
  // With devices.json not read no passkey can count, and that file is the one at fault: said once.
  for (const devices of [BROKEN, LOCKED]) assert.deepEqual(judged(devices, NO_KEYS, held(DEVICES_FILE, PASSKEYS_FILE)).problems.map(p => p.file), [DEVICES_FILE], JSON.stringify(devices));
  assert.deepEqual(judged(ABSENT, NO_KEYS, held(DEVICES_FILE, PASSKEYS_FILE)).problems, [{ file: DEVICES_FILE, why: 'missing', how: 'noted', code: null }]);
  assert.deepEqual(judged(BROKEN, NO_KEYS, BAD_NOTE).problems.map(p => p.file), [DEVICES_FILE]);
  // A passkeys.json that is broken is said as that, with or without the mark.
  assert.deepEqual(judged(READ, { ...BROKEN, count: 0 }, held(PASSKEYS_FILE)).problems, [{ file: PASSKEYS_FILE, why: 'malformed', code: null }]);
});

test('the words: each problem names its file and why, never a path; the refusal, the page and the start line say what is stopped', () => {
  const lost = { file: DEVICES_FILE, why: 'missing', how: 'noted', code: null };
  const locked = { file: PASSKEYS_FILE, why: 'unreadable', code: 'EACCES' };
  assert.equal(problemWords(lost), 'devices.json is gone, though it was there at an earlier start');
  assert.equal(problemWords({ file: PASSKEYS_FILE, why: 'missing', how: 'noted', code: null }), 'passkeys.json is gone, though it was there at an earlier start');
  assert.equal(problemWords({ file: DEVICES_FILE, why: 'missing', how: 'other-file', code: null }), 'devices.json is gone, though passkeys.json is there');
  assert.equal(problemWords({ file: PASSKEYS_FILE, why: 'missing', how: 'note-unreadable', code: 'EACCES' }), 'passkeys.json is not there, and the note of which files were there before (pair-files-seen.json) could not be read (EACCES)');
  assert.equal(problemWords(locked), 'passkeys.json could not be read (EACCES)');
  assert.equal(problemWords({ file: DEVICES_FILE, why: 'unreadable', code: null }), 'devices.json could not be read');
  assert.equal(problemWords({ file: DEVICES_FILE, why: 'malformed', code: null }), 'devices.json is not the list this server writes');
  const emptied = { file: PASSKEYS_FILE, why: 'none-count', how: 'noted', code: null };
  assert.equal(problemWords(emptied), 'passkeys.json holds no passkey that counts, though the note says one counted before: either the files were changed outside this server (passkeys.json emptied or its rows swapped, the holder unmarked or revoked in devices.json by hand, an older copy put back), or this server took the last one away and a write of that failed or was cut short');
  assert.equal(problemWords({ file: PASSKEYS_FILE, why: 'none-count', how: 'note-unreadable', code: 'EACCES' }), 'passkeys.json holds no passkey that counts, and the note of whether one counted before (pair-files-seen.json) could not be read (EACCES)');
  assert.equal(pageWords(emptied), 'JarvisOS pairing is closed: passkeys.json holds no passkey that counts, though the note says one counted before: either the files were changed outside this server (passkeys.json emptied or its rows swapped, the holder unmarked or revoked in devices.json by hand, an older copy put back), or this server took the last one away and a write of that failed or was cut short. Until that is put right at the Mac and the JarvisOS server restarted, this Mac approves no pairing code, sets no approver mark and confirms no Face ID passkey. Nothing was changed on file. README: "When a pairing file is lost or unreadable".');
  assert.equal(closedWords([lost]), `pairing is closed on this server: devices.json is gone, though it was there at an earlier start. ${UNTIL}`);
  assert.equal(closedWords([lost, locked]), `pairing is closed on this server: devices.json is gone, though it was there at an earlier start; passkeys.json could not be read (EACCES). ${UNTIL}`);
  assert.equal(README_SECTION, 'When a pairing file is lost or unreadable');
  // The page: one file each. With devices.json at fault no paired device is known.
  assert.equal(pageWords(lost), 'JarvisOS pairing is closed: devices.json is gone, though it was there at an earlier start. Until that is put right at the Mac and the JarvisOS server restarted, this Mac approves no pairing code, sets no approver mark and confirms no Face ID passkey, and no paired device is known: every page asks to pair, and none can. Nothing was changed on file. README: "When a pairing file is lost or unreadable".');
  assert.equal(pageWords(locked), 'JarvisOS pairing is closed: passkeys.json could not be read (EACCES). Until that is put right at the Mac and the JarvisOS server restarted, this Mac approves no pairing code, sets no approver mark and confirms no Face ID passkey. Nothing was changed on file. README: "When a pairing file is lost or unreadable".');
  assert.deepEqual([pairNtfyTitle(DEVICES_FILE), pairNtfyTitle(PASSKEYS_FILE)], [NTFY.pairDevices, NTFY.pairPasskeys]);
  assert.deepEqual([NTFY.pairDevices, NTFY.pairPasskeys], ['Paired-device list lost or unreadable', 'Face ID passkeys lost or unreadable']);
  // The start's line: as it always read while nothing is wrong, and CLOSED in capitals when something is.
  assert.equal(pairStartLine({ paired: 0, holders: 0, problems: [] }), 'pairing: 0 devices paired, so the admin socket approves the first pairing code; no approver has Face ID, so the approver mark is set from the admin socket and a Shortcut code is refused there');
  assert.equal(pairStartLine({ paired: 1, holders: 0, problems: [] }), 'pairing: 1 device paired, so the admin socket approves no pairing code (a paired device\'s page does); no approver has Face ID, so the approver mark is set from the admin socket and a Shortcut code is refused there');
  assert.equal(pairStartLine({ paired: 3, holders: 2, problems: [] }), 'pairing: 3 devices paired, so the admin socket approves no pairing code (a paired device\'s page does); the approver mark and a Shortcut code asked there wait for Face ID on an approver device (2 can confirm)');
  assert.equal(pairStartLine({ paired: 0, holders: 0, problems: [lost, locked] }), `pairing: CLOSED: devices.json is gone, though it was there at an earlier start; passkeys.json could not be read (EACCES). ${UNTIL}`);
  // A guard that never judged hands over no list: closed too, never the open words.
  for (const none of [null, undefined, 'none', {}]) assert.equal(pairStartLine({ paired: 0, holders: 0, problems: none }), 'pairing: CLOSED: this server has not read its pairing files yet', String(none));
  assert.equal(NOT_JUDGED, 'pairing is closed: this server has not read its pairing files yet');
  // The socket's refused try, in the log and the alert.
  assert.equal(chatEventLine({ kind: 'machine-refused', what: 'closed' }), 'this Mac (chat-pair on its admin socket) asked for something and was refused: pairing is closed, because devices.json or passkeys.json was lost or could not be read at the start, so this Mac approves no pairing code, sets no approver mark, confirms no passkey and asks for no Shortcut code until that is put right');
  // The passkeys' own start line does not say "0 on file" of a file it could not read.
  const found = { count: 0, ignored: 0, kept: false, failed: null };
  assert.equal(passkeyStartLine(found, { state: 'broken', why: 'malformed', code: null }), 'stop: no Face ID passkey counts: passkeys.json is there and could not be read as this server writes it (the pairing line says more)');
  for (const file of [{ state: 'read' }, { state: 'absent' }, null, undefined]) assert.equal(passkeyStartLine(found, file), 'stop: 0 Face ID passkeys on file for stops', JSON.stringify(file));
});

// ---- 3. the guard ----

async function guardWorld() {
  const dir = await mkdtemp(join(shortTmp(), 'pg-'));
  const w = { dir, note: join(dir, SEEN_FILE), t: T0, logs: [], errors: [], pages: [], timers: [], pageAnswer: () => ({ sent: true }) };
  w.guard = (opts = {}) => createPairGuard({
    notePath: w.note, now: () => w.t, log: l => w.logs.push(l), logError: l => w.errors.push(l),
    page: async (words, title) => { w.pages.push([title, words]); return w.pageAnswer(); },
    setTimer: (fn, ms) => { w.timers.push({ fn, ms }); }, pause: quick, ...opts
  });
  w.onFile = async () => JSON.parse(await readFile(w.note, 'utf8'));
  w.close = () => rm(dir, { recursive: true, force: true });
  return w;
}
const both = (devices, passkeys) => ({ [DEVICES_FILE]: devices, [PASSKEYS_FILE]: passkeys });

test('the guard is closed until it has judged, notes each file the first time it is read or written, and never says less than it said', async () => {
  const w = await guardWorld();
  try {
    const g = w.guard();
    assert.equal(g.closed(), NOT_JUDGED);
    assert.equal(g.problems(), null);
    // A write before the judgement notes nothing: the note is not read yet.
    await g.seen(DEVICES_FILE);
    assert.equal(await there(w.note), false);
    // The new install: open, and still nothing to note.
    assert.deepEqual(await g.judge(both(ABSENT, ABSENT)), { closed: false, problems: [], words: null });
    assert.equal(g.closed(), null);
    assert.deepEqual(g.problems(), []);
    assert.equal(await there(w.note), false);
    // The first device is paired: its file is written, and noted with the time.
    await g.seen(DEVICES_FILE);
    assert.deepEqual(await w.onFile(), { 'devices.json': new Date(T0).toISOString() });
    assert.equal(await mode(w.note), 0o600);
    // A later write notes nothing more; a name that is neither file is ignored.
    w.t += 60e3;
    await g.seen(DEVICES_FILE);
    await g.seen('todos.json');
    assert.deepEqual(await w.onFile(), { 'devices.json': new Date(T0).toISOString() });
    await g.seen(PASSKEYS_FILE);
    assert.deepEqual(await w.onFile(), { 'devices.json': new Date(T0).toISOString(), 'passkeys.json': new Date(T0 + 60e3).toISOString() });
    assert.deepEqual((await readdir(w.dir)).sort(), [SEEN_FILE], 'written through a temp file that is gone');

    // The next start reads both: nothing to add, and the note is not rewritten.
    const before = await readFile(w.note, 'utf8');
    let writes = 0;
    const g2 = w.guard({ write: async () => { writes++; } });
    assert.equal((await g2.judge(both(READ, READ))).closed, false);
    assert.equal(writes, 0);
    assert.equal(await readFile(w.note, 'utf8'), before);
    // A start that reads a file the note lacks adds it (an install from before the note).
    await writeFile(w.note, JSON.stringify({ 'devices.json': 'then' }));
    w.t = T0 + 5e3;
    assert.equal((await w.guard().judge(both(READ, READ))).closed, false);
    assert.deepEqual(await w.onFile(), { 'devices.json': 'then', 'passkeys.json': new Date(T0 + 5e3).toISOString() });
    await rm(w.note);
    assert.equal((await w.guard().judge(both(READ, ABSENT))).closed, false);
    assert.deepEqual(await w.onFile(), { 'devices.json': new Date(T0 + 5e3).toISOString() }, 'only what was read');
    // A closed start still notes the file it did read.
    await rm(w.note);
    const g3 = w.guard();
    assert.equal((await g3.judge(both(BROKEN, READ))).closed, true);
    assert.deepEqual(await w.onFile(), { 'passkeys.json': new Date(T0 + 5e3).toISOString() });
    assert.deepEqual(w.errors, []);
  } finally { await w.close(); }
});

test('a note that can\'t be read is written anew only by a start that read both files; one that can\'t be written is said once a spell and tried again', async () => {
  const w = await guardWorld();
  try {
    // Not readable as a note, and passkeys.json not there: closed, and the note is left as it is.
    await writeFile(w.note, '{ broken');
    const g = w.guard();
    const v = await g.judge(both(READ, ABSENT));
    assert.deepEqual(v.problems, [{ file: PASSKEYS_FILE, why: 'missing', how: 'note-unreadable', code: 'error' }]);
    assert.equal(await readFile(w.note, 'utf8'), '{ broken', 'a note of devices.json alone would make the next start read passkeys.json as never there');
    // A write of the file that was read notes nothing either, while the note can't be read.
    await g.seen(DEVICES_FILE);
    await g.seen(PASSKEYS_FILE);
    assert.equal(await readFile(w.note, 'utf8'), '{ broken');
    // Both read, and no passkey counts: whether one ever did is the note's to say, and it
    // can't. Closed, and the note is left as it is.
    for (const keys of [NO_KEYS, READ]) {
      const none = await w.guard().judge(both(READ, keys));
      assert.deepEqual(none.problems, [{ file: PASSKEYS_FILE, why: 'none-count', how: 'note-unreadable', code: 'error' }]);
      assert.equal(await readFile(w.note, 'utf8'), '{ broken');
    }
    // Both read and a passkey counts: nothing rests on the note, so it is written anew, mark and all.
    assert.equal((await w.guard().judge(both(READ, KEYS))).closed, false);
    assert.deepEqual(Object.keys(await w.onFile()), [...PAIR_FILES, HELD_MARK]);
    assert.deepEqual(w.errors, []);

    // The note can't be written: three tries over about a second with the guard's own
    // wait, then one line for the spell (the code, no path), one page under its own ntfy
    // title (Ultron's second round of 12-10 lows: it was only logged), and a later try
    // every 5 minutes; each later write of the file tries again too.
    await rm(w.note);
    w.pages.length = 0;
    let fail = true, tries = 0;
    const waits = [];
    const real = w.guard({ write: async (path, seen) => { tries++; if (fail) throw Object.assign(new Error(`EACCES: ${path}`), { code: 'EACCES' }); await writeFile(path, JSON.stringify(seen)); }, pause: async ms => { waits.push(ms); } });
    assert.equal((await real.judge(both(READ, ABSENT))).closed, false, 'the judgement does not rest on the write');
    await new Promise(r => setImmediate(r));
    assert.deepEqual([tries, waits], [3, [...READ_RETRY_WAITS_MS]]);
    assert.deepEqual(w.errors, ['pairing: the note that devices.json is there could not be kept (EACCES); a start that finds it gone while that lasts would take this for a new install']);
    assert.deepEqual(w.pages, [[NTFY.pairNote, noteWords({ files: [DEVICES_FILE], mark: null, code: 'EACCES', minutes: 5 })]]);
    assert.equal(w.pages[0][1], 'JarvisOS: the pairing note (pair-files-seen.json, in the state folder) could not be written (EACCES) after three tries; it is tried again every 5 minutes. Until it is, a start that finds devices.json gone would take this for a new install. README: "When a pairing file is lost or unreadable".');
    assert.deepEqual(w.timers.map(t => t.ms), [PAGE_RETRY_MS]);
    await real.seen(DEVICES_FILE);
    await real.seen(DEVICES_FILE);
    assert.equal(tries, 9);
    assert.deepEqual([w.errors.length, w.pages.length, w.timers.length], [1, 1, 1], 'said, paged and set once a spell');
    // The later try: still failing, it sets the next one, and pages no more.
    w.timers.shift().fn();
    await real.seen(DEVICES_FILE);
    assert.deepEqual([tries, w.pages.length, w.timers.length], [15, 1, 1]);
    fail = false;
    w.timers.shift().fn();
    await real.seen(DEVICES_FILE);
    assert.deepEqual(Object.keys(await w.onFile()), [DEVICES_FILE]);
    assert.equal(tries, 16, 'kept by the later try, and the write after it owes nothing');
    assert.deepEqual(w.logs, ['pairing: the note (pair-files-seen.json) was written on a later try']);
    await real.seen(DEVICES_FILE);
    assert.deepEqual([tries, w.timers.length], [16, 0], 'kept: no more writes, no later try');
    // A new spell is said and paged again, by the same guard and by a new one, and of two files in one line.
    fail = true;
    await real.seen(PASSKEYS_FILE);
    await real.seen(PASSKEYS_FILE);
    await new Promise(r => setImmediate(r));
    assert.deepEqual(w.errors.slice(1), ['pairing: the note that passkeys.json is there could not be kept (EACCES); a start that finds it gone while that lasts would take this for a new install']);
    assert.deepEqual(w.pages.slice(1).map(p => p[0]), [NTFY.pairNote]);
    assert.deepEqual(Object.keys(await w.onFile()), [DEVICES_FILE], 'what was noted stays');
    await rm(w.note);
    w.pageAnswer = () => ({ sent: false });
    const two = w.guard({ write: async () => { throw new Error('no code'); } });
    await two.judge(both(READ, READ));
    await new Promise(r => setImmediate(r));
    assert.equal(w.errors.at(-2), 'pairing: the note that devices.json and passkeys.json are there could not be kept (error); a start that finds one gone while that lasts would take this for a new install');
    assert.equal(w.errors.at(-1), 'pairing: the alert about the note was not sent', 'a page that did not go is said');
    assert.match(w.pages.at(-1)[1], /could not be written \(error\) after three tries; .* a start that finds devices\.json or passkeys\.json gone /);
  } finally { await w.close(); }
});

// Ultron's 12-10 low (board 66782e2b): the note says whether a passkey counts.
test('the guard keeps the mark that a passkey counts: set by a start or a write that counts one, taken off only by this server\'s own write of none, and never moved by a closed run', async () => {
  const w = await guardWorld();
  const iso = t => new Date(t).toISOString();
  try {
    // Paired, no Face ID yet: nothing says a passkey counts.
    const g = w.guard();
    assert.equal(await g.held(), false, 'no note');
    assert.equal((await g.judge(both(READ, { state: 'absent', count: 0 }))).closed, false);
    assert.deepEqual(await w.onFile(), { 'devices.json': iso(T0) });
    // The first passkey is written: its file is noted and marked, in one write.
    w.t = T0 + 1e3;
    await g.seen(PASSKEYS_FILE, 1);
    assert.deepEqual(await w.onFile(), { 'devices.json': iso(T0), 'passkeys.json': iso(T0 + 1e3), 'passkey-held': iso(T0 + 1e3) });
    assert.equal(await mode(w.note), 0o600);
    // Later writes that count one or more, a write that says no count, one that says
    // something that is no whole number, and the other file's writes change nothing.
    const marked = await readFile(w.note, 'utf8');
    w.t = T0 + 2e3;
    for (const [file, count] of [[PASSKEYS_FILE, 1], [PASSKEYS_FILE, 2], [PASSKEYS_FILE, undefined], [PASSKEYS_FILE, null], [PASSKEYS_FILE, '0'], [PASSKEYS_FILE, 0.5], [PASSKEYS_FILE, false], [DEVICES_FILE, 0], ['todos.json', 0]]) {
      await g.seen(file, count);
      assert.equal(await readFile(w.note, 'utf8'), marked, `${file} ${String(count)}`);
    }
    // This server writes a list in which none counts (the last holder's off or revoke): the mark comes off, the names stay.
    await g.seen(PASSKEYS_FILE, 0);
    assert.deepEqual(await w.onFile(), { 'devices.json': iso(T0), 'passkeys.json': iso(T0 + 1e3) });
    const unmarked = await readFile(w.note, 'utf8');
    await g.seen(PASSKEYS_FILE, 0);
    assert.equal(await readFile(w.note, 'utf8'), unmarked);
    // And a passkey set up again marks it again, with that time.
    w.t = T0 + 5e3;
    await g.seen(PASSKEYS_FILE, 1);
    assert.deepEqual(await w.onFile(), { 'devices.json': iso(T0), 'passkeys.json': iso(T0 + 1e3), 'passkey-held': iso(T0 + 5e3) });
    assert.deepEqual([w.errors, w.pages], [[], []]);

    // The next start, a passkey counting: open, and nothing to write.
    const kept = await readFile(w.note, 'utf8');
    let writes = 0;
    const g2 = w.guard({ write: async () => { writes++; } });
    assert.equal(await g2.held(), true);
    assert.deepEqual(await g2.judge(both(READ, KEYS)), { closed: false, problems: [], words: null });
    assert.equal(writes, 0);
    // A start at which none counts: closed over passkeys.json, paged under its title, and the note is not touched.
    const g3 = w.guard();
    const v = await g3.judge(both(READ, NO_KEYS));
    await new Promise(r => setImmediate(r));
    assert.deepEqual(v.problems, [{ file: PASSKEYS_FILE, why: 'none-count', how: 'noted', code: null }]);
    assert.equal(v.words, `pairing is closed on this server: passkeys.json holds no passkey that counts, though the note says one counted before: either the files were changed outside this server (passkeys.json emptied or its rows swapped, the holder unmarked or revoked in devices.json by hand, an older copy put back), or this server took the last one away and a write of that failed or was cut short. ${UNTIL}`);
    assert.equal(g3.closed(), v.words);
    assert.deepEqual(w.pages, [[NTFY.pairPasskeys, pageWords(v.problems[0])]]);
    assert.equal(await readFile(w.note, 'utf8'), kept);
    // A closed run knows nothing of who holds what: whatever it writes, the mark stays.
    // (Else a revoke done at once in a closed run would open the next start.)
    for (const count of [0, 1, 0]) await g3.seen(PASSKEYS_FILE, count);
    assert.equal(await readFile(w.note, 'utf8'), kept, 'the mark is not taken off by a closed run');
    // The same for a run closed over the other file.
    const g4 = w.guard();
    assert.equal((await g4.judge(both(BROKEN, NO_KEYS))).closed, true);
    await g4.seen(PASSKEYS_FILE, 0);
    assert.equal(await readFile(w.note, 'utf8'), kept);
    // Nothing is noted before the judgement, the mark included (the start's own prune writes then).
    const g5 = w.guard();
    await g5.seen(PASSKEYS_FILE, 0);
    assert.equal(await readFile(w.note, 'utf8'), kept);

    // The store asks before the judgement, and the judgement goes by that same read: a
    // note changed in between is not read again, and the note is read once a start.
    let reads = 0;
    const counting = () => w.guard({ read: async (...a) => { reads++; return readFile(...a); } });
    const g6 = counting();
    assert.equal(await g6.held(), true);
    assert.equal(await g6.held(), true);
    await writeFile(w.note, unmarked, { mode: 0o600 });
    assert.equal((await g6.judge(both(READ, NO_KEYS))).closed, true, 'judged by what the store was told');
    assert.equal(reads, 1);
    // That read is used once: a later judgement of the same guard reads the note anew.
    assert.equal((await g6.judge(both(READ, NO_KEYS))).closed, false);
    assert.equal(reads, 2);
    // A guard asked nothing before reads the note itself, and each later judgement reads it anew.
    const g7 = counting();
    assert.equal((await g7.judge(both(READ, NO_KEYS))).closed, false, 'the mark was taken off by hand: an install with no Face ID yet');
    assert.equal(reads, 3);
    await writeFile(w.note, kept, { mode: 0o600 });
    assert.equal((await g7.judge(both(READ, NO_KEYS))).closed, true);
    assert.equal(reads, 4);

    // An install from before the mark: a start that counts a passkey marks it, and one that counts none does not.
    await writeFile(w.note, JSON.stringify({ 'devices.json': 'then', 'passkeys.json': 'then' }), { mode: 0o600 });
    w.t = T0 + 9e3;
    w.pages.length = 0;
    const old = w.guard();
    assert.equal(await old.held(), false);
    assert.equal((await old.judge(both(READ, NO_KEYS))).closed, false);
    assert.deepEqual(await w.onFile(), { 'devices.json': 'then', 'passkeys.json': 'then' });
    assert.equal((await w.guard().judge(both(READ, { state: 'read', count: 2 }))).closed, false);
    assert.deepEqual(await w.onFile(), { 'devices.json': 'then', 'passkeys.json': 'then', 'passkey-held': iso(T0 + 9e3) });
    // A closed start marks nothing, though it notes the file it read.
    await rm(w.note);
    assert.equal((await w.guard().judge(both(BROKEN, KEYS))).closed, true);
    assert.deepEqual(await w.onFile(), { 'passkeys.json': iso(T0 + 9e3) });
    // A note that can't be read says nothing never counted: the store is told "yes".
    await writeFile(w.note, '{ broken', { mode: 0o600 });
    assert.equal(await w.guard().held(), true);
    assert.deepEqual([w.errors, w.pages.length], [[], 1]);
    // A note that can't be read at first is tried again as the two files are, with the
    // guard's own wait, and the guard's error log says so.
    await writeFile(w.note, kept, { mode: 0o600 });
    const waits = [];
    let busy = 2;
    const flaky = w.guard({ read: async (...a) => { if (busy-- > 0) throw Object.assign(new Error('busy'), { code: 'EIO' }); return readFile(...a); }, pause: async ms => { waits.push(ms); } });
    assert.equal((await flaky.judge(both(READ, NO_KEYS))).closed, true, 'read on the third try: the mark is there');
    assert.deepEqual([waits, w.errors, w.logs], [[...READ_RETRY_WAITS_MS], ['pairing: pair-files-seen.json could not be read at first (EIO); it was read on try 3'], []]);
    w.errors.length = 0;

    // The mark can't be written: tried three times, said once a spell in words for what a
    // start would get wrong, paged once, and tried again later and at the next write.
    await writeFile(w.note, JSON.stringify({ 'devices.json': 'then', 'passkeys.json': 'then' }), { mode: 0o600 });
    w.pages.length = 0;
    w.timers.length = 0;
    let fail = true, tries = 0;
    const real = w.guard({ write: async (path, seen) => { tries++; if (fail) throw Object.assign(new Error(`EACCES: ${path}`), { code: 'EACCES' }); await writeFile(path, JSON.stringify(seen)); } });
    assert.equal((await real.judge(both(READ, KEYS))).closed, false, 'the judgement does not rest on the write');
    await new Promise(r => setImmediate(r));
    assert.deepEqual(w.errors, ['pairing: the note that a passkey counts could not be kept (EACCES); a start that finds passkeys.json emptied while that lasts would take it for an install with no Face ID yet']);
    assert.deepEqual(w.pages, [[NTFY.pairNote, noteWords({ files: [], mark: true, code: 'EACCES', minutes: 5 })]]);
    assert.match(w.pages[0][1], /Until it is, a start that finds passkeys\.json emptied would take it for an install with no Face ID yet\./);
    await real.seen(PASSKEYS_FILE, 1);
    assert.deepEqual([tries, w.errors.length, w.pages.length, w.timers.length], [6, 1, 1, 1]);
    fail = false;
    await real.seen(PASSKEYS_FILE, 1);
    assert.deepEqual(Object.keys(await w.onFile()), [...PAIR_FILES, HELD_MARK]);
    await real.seen(PASSKEYS_FILE, 1);
    assert.equal(tries, 7, 'kept: no more writes');
    // The timer set while it failed finds nothing owed and writes nothing.
    w.timers.shift().fn();
    await real.seen(PASSKEYS_FILE, 1);
    assert.deepEqual([tries, w.timers.length], [7, 0]);
    // The mark can't be taken off: the next start would close, and the line and the page
    // say so and what to do; it is tried again until it comes off (Ultron's 12-10 low).
    fail = true;
    await real.seen(PASSKEYS_FILE, 0);
    await real.seen(PASSKEYS_FILE, 0);
    await new Promise(r => setImmediate(r));
    assert.deepEqual(w.errors.slice(1), ['pairing: the note still says a passkey counts, and could not be changed (EACCES), though this server took the last one away; if that lasts, the next start closes pairing over passkeys.json until the note is removed (README: "When a pairing file is lost or unreadable")']);
    assert.equal(tries, 13);
    assert.deepEqual(w.pages.slice(1), [[NTFY.pairNote, noteWords({ files: [], mark: false, code: 'EACCES', minutes: 5 })]]);
    assert.equal(w.pages[1][1], 'JarvisOS: the pairing note (pair-files-seen.json, in the state folder) could not be written (EACCES) after three tries; it is tried again every 5 minutes. It still says a passkey counts, though this server took the last one away: if it is not written before the next start, that start closes pairing over passkeys.json until the note is removed. README: "When a pairing file is lost or unreadable".');
    assert.deepEqual(Object.keys(await w.onFile()), [...PAIR_FILES, HELD_MARK], 'what was noted stays');
    // With no write of the file after it, the later try takes the mark off.
    fail = false;
    w.timers.shift().fn();
    await real.seen(DEVICES_FILE);
    assert.deepEqual(Object.keys(await w.onFile()), PAIR_FILES);
    assert.deepEqual([tries, w.timers.length], [14, 0]);
    // A passkey set up again before the later try: the try owes nothing and writes nothing.
    fail = true;
    await real.seen(PASSKEYS_FILE, 1);
    fail = false;
    await real.seen(PASSKEYS_FILE, 0);
    assert.deepEqual(Object.keys(await w.onFile()), PAIR_FILES, 'the mark that failed to go on is not owed once none counts');
    const settled = tries;
    w.timers.shift().fn();
    await real.seen(DEVICES_FILE);
    assert.equal(tries, settled);
    // A write that tells no whole count leaves the last count standing: what was owed stays owed.
    fail = true;
    await real.seen(PASSKEYS_FILE, 1);
    await real.seen(PASSKEYS_FILE, undefined);
    fail = false;
    w.timers.shift().fn();
    await real.seen(DEVICES_FILE);
    assert.ok(HELD_MARK in await w.onFile(), 'still owed after a write with no count, and written by the later try');
  } finally { await w.close(); }
});

// Ultron's 12-11 low on main fbf0bc2 (board 06223c6d, item 1): the note's page covered only
// the first change owed in a spell, and a spell that ended with nothing owed (no write)
// never ended, so the next failure was neither said nor paged.
test('a spell of the note not being written is said and paged again when the change it owes changes, and ends when nothing is owed', async () => {
  const w = await guardWorld();
  try {
    await writeFile(w.note, JSON.stringify({ 'devices.json': 'then', 'passkeys.json': 'then' }), { mode: 0o600 });
    let fail = true, tries = 0;
    const real = w.guard({ write: async (path, seen) => { tries++; if (fail) throw Object.assign(new Error(`EACCES: ${path}`), { code: 'EACCES' }); await writeFile(path, JSON.stringify(seen)); } });
    // The mark can't go on: said, paged.
    assert.equal((await real.judge(both(READ, KEYS))).closed, false);
    await new Promise(r => setImmediate(r));
    assert.deepEqual([w.errors.length, w.pages.length], [1, 1]);
    assert.deepEqual(w.pages[0], [NTFY.pairNote, noteWords({ files: [], mark: true, code: 'EACCES', minutes: 5 })]);
    // The last passkey goes before any try came good: nothing is owed, no write, and the spell is over.
    const before = tries;
    await real.seen(PASSKEYS_FILE, 0);
    assert.equal(tries, before, 'nothing owed: nothing written');
    assert.deepEqual(w.logs, ['pairing: the note (pair-files-seen.json) owes no change any more: what it could not take no longer applies']);
    // A passkey again, and the write fails again: a new spell, said and paged again.
    await real.seen(PASSKEYS_FILE, 1);
    await new Promise(r => setImmediate(r));
    assert.deepEqual([w.errors.length, w.pages.length], [2, 2], 'the next failure is a new spell');
    assert.equal(w.errors[1], w.errors[0]);
    // The same change owed again: nothing more said or paged.
    await real.seen(PASSKEYS_FILE, 1);
    await new Promise(r => setImmediate(r));
    assert.deepEqual([w.errors.length, w.pages.length], [2, 2]);
    // The timer's try finds the same owed: still quiet. (Its later try is set once.)
    w.timers.shift().fn();
    await real.seen(PASSKEYS_FILE, 1);
    await new Promise(r => setImmediate(r));
    assert.deepEqual([w.errors.length, w.pages.length], [2, 2]);
    assert.equal(w.logs.length, 1, 'no "owes nothing" while something is owed');
  } finally { await w.close(); }

  // Another kind of change in one spell: a file first, then the file and the mark. The
  // second is said and paged with words for both.
  const v = await guardWorld();
  try {
    await writeFile(v.note, JSON.stringify({ 'devices.json': 'then' }), { mode: 0o600 });
    const g = v.guard({ write: async () => { throw Object.assign(new Error('locked'), { code: 'EPERM' }); } });
    // passkeys.json read with no count told: the file is owed, the mark is not.
    assert.equal((await g.judge(both(READ, READ))).closed, false);
    await new Promise(r => setImmediate(r));
    assert.deepEqual(v.pages.map(p => p[1]), [noteWords({ files: [PASSKEYS_FILE], mark: null, code: 'EPERM', minutes: 5 })]);
    assert.deepEqual(v.errors, ['pairing: the note that passkeys.json is there could not be kept (EPERM); a start that finds it gone while that lasts would take this for a new install']);
    await g.seen(PASSKEYS_FILE, 1);
    await new Promise(r => setImmediate(r));
    assert.equal(v.pages.length, 2, 'paged again: the change owed is another');
    assert.equal(v.pages[1][1], 'JarvisOS: the pairing note (pair-files-seen.json, in the state folder) could not be written (EPERM) after three tries; it is tried again every 5 minutes. Until it is, a start that finds passkeys.json gone would take this for a new install; nor does it say that a passkey counts, so a start that finds passkeys.json emptied would take it for an install with no Face ID yet. README: "When a pairing file is lost or unreadable".');
    assert.equal(v.errors[1], 'pairing: the note that passkeys.json is there could not be kept (EPERM); a start that finds it gone while that lasts would take this for a new install; nor does it say that a passkey counts, so a start that finds passkeys.json emptied would take it for an install with no Face ID yet');
    await g.seen(PASSKEYS_FILE, 1);
    await g.seen(DEVICES_FILE);
    await new Promise(r => setImmediate(r));
    assert.deepEqual([v.errors.length, v.pages.length], [2, 2], 'the same change owed: once');
    assert.ok(noteWords({ files: [DEVICES_FILE], mark: false }).includes('; and it still says a passkey counts, though this server took the last one away, so the next start would close pairing over passkeys.json until the note is removed.'));
  } finally { await v.close(); }

  // Another file owed, the mark the same: paged again too.
  const f = await guardWorld();
  try {
    await writeFile(f.note, '{}', { mode: 0o600 });
    const g = f.guard({ write: async () => { throw Object.assign(new Error('locked'), { code: 'EPERM' }); } });
    assert.equal((await g.judge(both(READ, ABSENT))).closed, false);
    await g.seen(DEVICES_FILE);
    await new Promise(r => setImmediate(r));
    assert.equal(f.pages.length, 1);
    await g.seen(PASSKEYS_FILE);
    await new Promise(r => setImmediate(r));
    assert.deepEqual(f.pages.map(p => p[1]), [noteWords({ files: [DEVICES_FILE], code: 'EPERM', minutes: 5 }), noteWords({ files: [DEVICES_FILE, PASSKEYS_FILE], code: 'EPERM', minutes: 5 })]);
    assert.equal(f.errors.length, 2);
  } finally { await f.close(); }
});

// Ultron's second round of 12-10 lows (board 66782e2b), L1: `seen` decided before the
// queue, from a note a write still in the queue was about to change.
test('two passkey writes told while one note write is under way leave the mark as the last write counted, either way', async () => {
  const w = await guardWorld();
  try {
    for (const [start, first, then, marked] of [[KEYS, 0, 1, true], [NO_KEYS, 1, 0, false]]) {
      await rm(w.note, { force: true });
      let release = null, writes = 0;
      const g = w.guard({ write: async (path, seen) => { writes++; if (release === null) await new Promise(r => { release = r; }); await writeFile(path, JSON.stringify(seen)); } });
      release = () => {};
      assert.equal((await g.judge(both(READ, start))).closed, false);
      assert.equal(HELD_MARK in await w.onFile(), start === KEYS);
      release = null;
      const a = g.seen(PASSKEYS_FILE, first);
      await new Promise(r => setImmediate(r));
      assert.equal(typeof release, 'function', 'the first note write is under way');
      const b = g.seen(PASSKEYS_FILE, then);
      release();
      await Promise.all([a, b]);
      assert.equal(HELD_MARK in await w.onFile(), marked, `${first} then ${then}: the mark follows the last write`);
      // And the next start reads what is on file the same way: open.
      assert.equal((await w.guard().judge(both(READ, then > 0 ? KEYS : NO_KEYS))).closed, false);
      assert.ok(writes >= 2);
    }
    // Writes told while the note's queue is busy are settled from the last count told,
    // not one by one: the mark is not taken off and put back on in between, which a stop
    // at that moment would leave off with a passkey counting.
    await rm(w.note, { force: true });
    const shots = [];
    let hold = () => {};
    const g = w.guard({ write: async (path, seen) => { shots.push(HELD_MARK in seen); await hold(); await writeFile(path, JSON.stringify(seen)); } });
    await g.judge(both(READ, NO_KEYS));
    shots.length = 0;
    let open = null;
    hold = () => new Promise(r => { open = r; });
    const first = g.seen(PASSKEYS_FILE, 1);
    await new Promise(r => setImmediate(r));
    const rest = [g.seen(PASSKEYS_FILE, 0), g.seen(PASSKEYS_FILE, 1)];
    hold = () => {};
    open();
    await Promise.all([first, ...rest]);
    assert.deepEqual(shots, [true], 'one write, the mark set, and never taken off in between');
    assert.deepEqual([w.errors, w.pages], [[], []]);
  } finally { await w.close(); }
});

test('each broken or gone file is paged at once with its own ntfy title, and a page that did not go is tried again until one does', async () => {
  const w = await guardWorld();
  try {
    // Nothing wrong: no page.
    await w.guard().judge(both(ABSENT, ABSENT));
    await w.guard().judge(both(READ, READ));
    assert.deepEqual(w.pages, []);
    // Both files at fault: two pages, each naming its file.
    await writeFile(w.note, JSON.stringify({ 'devices.json': 'then', 'passkeys.json': 'then' }));
    const v = await w.guard().judge(both(ABSENT, LOCKED));
    await new Promise(r => setImmediate(r));
    assert.equal(v.words, `pairing is closed on this server: devices.json is gone, though it was there at an earlier start; passkeys.json could not be read (EACCES). ${UNTIL}`);
    assert.deepEqual(w.pages, [
      [NTFY.pairDevices, pageWords({ file: DEVICES_FILE, why: 'missing', how: 'noted', code: null })],
      [NTFY.pairPasskeys, pageWords({ file: PASSKEYS_FILE, why: 'unreadable', code: 'EACCES' })]
    ]);
    assert.deepEqual(w.timers, [], 'both went: nothing is tried again');
    assert.deepEqual([w.logs, w.errors], [[], []]);

    // A page that does not go: said once, tried again every five minutes, said when it goes.
    w.pages.length = 0;
    for (const answer of [() => ({ sent: false }), () => null, () => 'yes', () => { throw new Error('ntfy down'); }]) {
      w.pageAnswer = answer;
      w.timers.length = 0; w.errors.length = 0; w.logs.length = 0; w.pages.length = 0;
      await w.guard().judge(both(BROKEN, READ));
      await new Promise(r => setImmediate(r));
      assert.equal(w.pages.length, 1);
      assert.deepEqual(w.errors, ['pairing: the alert about devices.json was not sent; it is tried again every 5 minutes until it goes']);
      assert.deepEqual(w.timers.map(t => t.ms), [PAGE_RETRY_MS]);
      assert.equal(PAGE_RETRY_MS, 5 * 60e3);
      // Still down at the next try: nothing more is said, and one more try is set.
      w.timers.shift().fn();
      await new Promise(r => setImmediate(r));
      assert.equal(w.pages.length, 2);
      assert.equal(w.errors.length, 1);
      assert.equal(w.timers.length, 1);
      // It goes: said, and nothing more is set.
      w.pageAnswer = () => true;
      w.timers.shift().fn();
      await new Promise(r => setImmediate(r));
      assert.equal(w.pages.length, 3);
      assert.deepEqual(w.logs, ['pairing: the alert about devices.json went on a later try']);
      assert.deepEqual(w.timers, []);
      assert.ok(w.pages.every(([title, words]) => title === NTFY.pairDevices && words === pageWords({ file: DEVICES_FILE, why: 'malformed', code: null })));
    }
    // A guard with no pager judges all the same.
    const quiet = createPairGuard({ notePath: w.note, setTimer: () => { throw new Error('no timer is set'); } });
    assert.equal((await quiet.judge(both(BROKEN, READ))).closed, true);
  } finally { await w.close(); }
});

// ---- 4. the stores ----

test('the device store: what it found at its path; a closed one starts and approves no pairing and changes no mark, and counts no try', async () => {
  const dir = await mkdtemp(join(shortTmp(), 'pd-'));
  try {
    const path = join(dir, 'devices.json');
    let shut = null, saved = 0;
    const make = () => createDeviceStore({ path, now: () => T0, closed: () => shut, onSaved: () => { saved++; } });
    const one = make();
    assert.deepEqual(one.fileState(), { state: 'absent' }, 'before any load');
    assert.equal(await one.load(), 0);
    assert.deepEqual([one.fileState(), one.wasRead(), one.closed()], [{ state: 'absent' }, false, null]);
    // Open, and no file: the first pairing, as ever. The file is written, and said.
    const s = await one.start('iPhone');
    assert.equal((await one.approve(s.code, { machine: true })).ok, true);
    const got = await one.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`);
    assert.equal(got.state, 'paired');
    assert.equal(saved, 1);
    assert.deepEqual([one.fileState(), one.wasRead()], [{ state: 'read' }, true]);
    assert.equal((await one.setApprover(got.device.id, true)).ok, true);
    assert.equal(saved, 2);
    const whole = await readFile(path, 'utf8');

    // The same file read by a closed run (the other file is at fault): every device is
    // known and is served, but nothing is granted, and a refusal is no wrong try.
    const two = make();
    assert.equal(await two.load(), 1);
    assert.deepEqual(two.fileState(), { state: 'read' });
    shut = 'pairing is closed on this server: passkeys.json could not be read (EACCES). And so on';
    assert.equal(two.closed(), shut);
    const NO = { ok: false, status: 503, closed: true, error: shut };
    assert.deepEqual(await two.start('iPad'), NO);
    assert.equal(two.pendingCode(), null, 'no pairing was started');
    for (const on of [true, false]) assert.deepEqual(await two.setApprover(got.device.id, on), NO, `approver ${on}`);
    assert.deepEqual(await two.setApprover(got.device.id, 'yes'), NO, 'said before anything else');
    assert.equal(two.list()[0].approver, true);
    // A pairing started while open, the run closed since (a guard is closed for a whole run; this is the store's own line).
    shut = null;
    const p = await two.start('iPad');
    shut = NO.error;
    for (const how of [{ machine: true }, { by: 'iPhone' }, {}]) assert.deepEqual(await two.approve(p.code, how), NO, JSON.stringify(how));
    for (let i = 0; i < 5; i++) assert.deepEqual(await two.approve('WRONGG', { by: 'iPhone' }), NO);
    assert.equal(two.pendingCode(), p.code, 'five refusals and the code still waits: none was a wrong try');
    // What takes power away, or only serves a device that is paired, goes on, and is written.
    assert.ok(two.authenticate(`${COOKIE_NAME}=${got.token}`));
    assert.equal((await two.setPush(got.device.id, { endpoint: 'https://push.example.test/x', keys: { p256dh: 'k', auth: 'a' } })).ok, true);
    assert.equal((await two.revoke(got.device.id, 'the test')).ok, true);
    assert.equal(JSON.parse(await readFile(path, 'utf8'))[0].revokedAt, T0);
    assert.equal(await mode(path), 0o600);

    // A file that is there and is not a device list: nothing in memory, and it says why.
    shut = null;
    for (const [text, why] of [['{ not json', 'malformed'], ['{"devices":[]}', 'malformed'], ['[]', 'malformed'], ['[{"id":"aaaa"}]', 'malformed'], [`[${JSON.stringify(JSON.parse(whole)[0])},null]`, 'malformed']]) {
      await writeFile(path, text, { mode: 0o600 });
      const bad = make();
      assert.equal(await bad.load(), 0, text);
      assert.deepEqual([bad.fileState(), bad.wasRead(), bad.list()], [{ state: 'broken', why, code: null }, false, []], text);
      // Even with nothing saying "closed" (a store wired with no guard), it writes
      // nothing over the file: a pairing can be approved, and can't be collected.
      const q = await bad.start('new phone');
      assert.equal((await bad.approve(q.code, { machine: true })).ok, true);
      await assert.rejects(bad.status(`${PAIR_COOKIE_NAME}=${q.pairToken}`), { code: NOT_WRITTEN, message: 'the device list is closed: its file is not written' });
      assert.equal(await readFile(path, 'utf8'), text, 'as it was found');
      assert.deepEqual([bad.fileState().state, bad.list()], ['broken', []], 'and the device that could not be written is not kept in memory either');
    }
    // There, and not readable: tried again as readRows does, with the store's own wait.
    await chmod(path, 0o000);
    try {
      const waits = [];
      const locked = createDeviceStore({ path, now: () => T0, readPause: async ms => { waits.push(ms); } });
      await locked.load();
      assert.deepEqual(locked.fileState(), { state: 'broken', why: 'unreadable', code: 'EACCES' });
      assert.deepEqual(waits, READ_RETRY_WAITS_MS);
    } finally { await chmod(path, 0o600); }
    assert.equal(NOT_WRITTEN, 'EPAIRCLOSED');

    // No file, in a run that is closed (the file is gone): nothing is written in its place.
    await rm(path);
    const gone = make();
    await gone.load();
    const q = await gone.start('new phone');
    await gone.approve(q.code, { machine: true });
    shut = 'closed';
    await assert.rejects(gone.status(`${PAIR_COOKIE_NAME}=${q.pairToken}`), { code: NOT_WRITTEN });
    assert.equal(await there(path), false);
    assert.deepEqual(gone.fileState(), { state: 'absent' });
    // A guard that throws nothing but answers oddly is still words to the caller.
    shut = { toString: () => 'odd' };
    assert.deepEqual(await gone.start('x'), { ok: false, status: 503, closed: true, error: 'odd' });
    // A file's own listener that throws does not undo a write.
    shut = null;
    const loud = createDeviceStore({ path, now: () => T0, onSaved: () => { throw new Error('the guard broke'); } });
    await loud.load();
    const l = await loud.start('phone');
    await loud.approve(l.code, { machine: true });
    assert.equal((await loud.status(`${PAIR_COOKIE_NAME}=${l.pairToken}`)).state, 'paired');
    assert.equal(JSON.parse(await readFile(path, 'utf8')).length, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the passkey store: what it found at its path; a closed one starts no set-up, confirms nothing by code or by an ask, and says so to a challenge', async () => {
  const dir = await mkdtemp(join(shortTmp(), 'pk-'));
  try {
    const path = join(dir, 'passkeys.json');
    const origin = `https://${HOST}`;
    const PHONE = { id: '1111aaaa2222bbbb', name: 'iPhone' };
    let shut = null, saved = 0;
    const counts = [];
    const make = () => createStepUp({ path, now: () => T0, closed: () => shut, onSaved: (...said) => { saved++; counts.push(said); } });
    const setUp = (store, dev, auth) => { const o = store.registerOptions(dev, origin); assert.equal(o.ok, true, o.error); return store.register(dev, auth.create({ challenge: o.options.challenge }), origin); };
    const one = make();
    assert.deepEqual(one.fileState(), { state: 'absent' });
    await one.load();
    assert.deepEqual(one.fileState(), { state: 'absent' });
    const auth = authenticator();
    const made = setUp(one, PHONE, auth);
    assert.equal((await one.confirm(made.code, { name: 'iPhone', isApprover: () => true })).ok, true);
    assert.equal(saved, 1);
    assert.deepEqual(counts, [[1]], 'each write says how many passkeys count in it');
    assert.deepEqual(one.fileState(), { state: 'read' });
    const whole = await readFile(path, 'utf8');

    // Closed (the other file is at fault, say): a passkey that was read still answers,
    // but nothing new is set up or confirmed.
    const two = make();
    await two.load();
    shut = 'pairing is closed on this server: devices.json is gone. And so on';
    const NO = { ok: false, status: 503, closed: true, error: shut };
    assert.deepEqual(two.registerOptions(PHONE, origin), NO);
    assert.deepEqual(two.register(PHONE, {}, origin), NO);
    assert.deepEqual(await two.confirm('ABCDEF', { name: 'iPhone', isApprover: () => true }), NO);
    assert.deepEqual(await two.confirm('ABCDEF', { name: 'iPhone', isApprover: () => false }), NO, 'before the holder check and with no try counted');
    assert.deepEqual(await two.confirmMade('0123456789abcdef', { by: 'Face ID on iPhone', isApprover: () => true }), NO);
    assert.equal(two.challenge(PHONE.id, 'stop:1', origin).ok, true, 'a passkey that was read answers a challenge');
    // A set-up made while open, the run closed since: neither way confirms it.
    shut = null;
    const PAD = { id: '3333cccc4444dddd', name: 'iPad' };
    const later = setUp(two, PAD, authenticator());
    shut = NO.error;
    assert.deepEqual(await two.confirm(later.code, { name: 'iPad', isApprover: () => false }), NO);
    assert.deepEqual(await two.confirmMade(later.reg, { by: 'Face ID on iPhone', isApprover: () => true }), NO);
    assert.equal(two.has(PAD.id), false);
    assert.equal(await readFile(path, 'utf8'), whole);

    // A file that is there and is no passkey list: no passkey counts, and a challenge
    // says pairing is closed, not "set up Face ID first" (which nothing would confirm).
    for (const [text, why] of [['{ not json', 'malformed'], ['{}', 'malformed'], ['null', 'malformed'], [`[${JSON.stringify(JSON.parse(whole)[0])},{"deviceId":"x"}]`, 'malformed']]) {
      await writeFile(path, text, { mode: 0o600 });
      const bad = make();
      shut = null;
      assert.deepEqual(await bad.load({ isApprover: () => true, devicesRead: true }), { count: 0, ignored: 0, kept: false, failed: null }, text);
      assert.deepEqual(bad.fileState(), { state: 'broken', why, code: null }, text);
      assert.equal(bad.has(PHONE.id), false);
      assert.deepEqual(bad.challenge(PHONE.id, 'stop:1', origin), { ok: false, status: 403, error: 'set up Face ID on this device first' }, 'the store alone, with no guard');
      shut = NO.error;
      assert.deepEqual(bad.challenge(PHONE.id, 'stop:1', origin), NO);
      // With nothing saying "closed", a confirm reaches the write, and the write refuses:
      // the file is as it was found and the passkey does not count.
      shut = null;
      const again = setUp(bad, PHONE, authenticator());
      await assert.rejects(bad.confirm(again.code, { name: 'iPhone', isApprover: () => true }), { code: NOT_WRITTEN, message: 'the passkey list is closed: its file is not written' });
      assert.equal(bad.has(PHONE.id), false);
      assert.equal(await readFile(path, 'utf8'), text);
    }
    // An empty list is one this store writes (the last passkey went): read.
    await writeFile(path, '[]', { mode: 0o600 });
    const none = make();
    await none.load();
    assert.deepEqual(none.fileState(), { state: 'read' });
    // No file in a closed run: nothing is written in its place.
    await rm(path);
    const gone = make();
    await gone.load();
    const g = setUp(gone, PHONE, authenticator());
    // Open for the set-up's two steps and the confirm's own look; closed by the time it writes.
    let looks = 0;
    const flip = createStepUp({ path, now: () => T0, closed: () => (++looks > 3 ? 'closed' : null) });
    await flip.load();
    const f = setUp(flip, PHONE, authenticator());
    await assert.rejects(flip.confirm(f.code, { name: 'iPhone', isApprover: () => true }), { code: NOT_WRITTEN });
    assert.equal(await there(path), false);
    // Open, it is written, as a new install's first passkey is.
    assert.equal((await gone.confirm(g.code, { name: 'iPhone', isApprover: () => true })).ok, true);
    assert.deepEqual(gone.fileState(), { state: 'read' });
    // The listener's own trouble does not undo a write.
    await rm(path);
    const loud = createStepUp({ path, now: () => T0, onSaved: () => { throw new Error('the guard broke'); } });
    await loud.load();
    const l = setUp(loud, PHONE, authenticator());
    assert.equal((await loud.confirm(l.code, { name: 'iPhone', isApprover: () => true })).ok, true);
    assert.equal(loud.has(PHONE.id), true);
    // There, and not readable: tried again as readRows does, with the store's own wait.
    await rm(path);
    await mkdir(path);
    const waits = [];
    const folder = createStepUp({ path, now: () => T0, readPause: async ms => { waits.push(ms); } });
    await folder.load();
    assert.deepEqual([folder.fileState(), waits], [{ state: 'broken', why: 'unreadable', code: 'EISDIR' }, [...READ_RETRY_WAITS_MS]]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// Ultron's 12-10 low (board 66782e2b). The start took out every row whose device is no
// paired approver, so a holder's row in devices.json unmarked by hand, or passkeys.json
// swapped for a row that counts for nothing, emptied the list as `[]` does.
test('the passkey store leaves on file the rows it would take out when none would be left and the note says one counted before; and it tells each write\'s count', async () => {
  const dir = await mkdtemp(join(shortTmp(), 'pk-'));
  try {
    const path = join(dir, 'passkeys.json');
    const origin = `https://${HOST}`;
    const PHONE = { id: '1111aaaa2222bbbb', name: 'iPhone' }, PAD = { id: '3333cccc4444dddd', name: 'iPad' };
    const counts = [];
    const make = () => createStepUp({ path, now: () => T0, onSaved: n => { counts.push(n); } });
    const setUp = (store, dev, auth) => { const o = store.registerOptions(dev, origin); assert.equal(o.ok, true, o.error); return store.register(dev, auth.create({ challenge: o.options.challenge }), origin); };
    // Two devices' passkeys on file.
    const first = make();
    await first.load();
    const a = setUp(first, PHONE, authenticator());
    assert.equal((await first.confirm(a.code, { name: 'iPhone', isApprover: () => true })).ok, true);
    const b = setUp(first, PAD, authenticator());
    assert.equal((await first.confirmMade(b.reg, { by: 'Face ID on iPhone', isApprover: () => true })).ok, true);
    assert.deepEqual(counts, [1, 2]);
    const two = await readFile(path, 'utf8');
    assert.equal(JSON.parse(two).length, 2);
    let asked = 0;
    const held = answer => async () => { asked++; return answer; };

    // Neither device is a paired approver now, and the note says a passkey counted: the
    // rows stay on file, as found, and none counts.
    counts.length = 0;
    const kept = make();
    assert.deepEqual(await kept.load({ isApprover: () => false, devicesRead: true, held: held(true) }), { count: 0, ignored: 2, kept: 'last', failed: null });
    assert.equal(asked, 1);
    assert.equal(await readFile(path, 'utf8'), two);
    assert.deepEqual([kept.fileState(), kept.has(PHONE.id), kept.has(PAD.id), counts], [{ state: 'read' }, false, false, []]);
    // Anything but a plain "no" keeps them: an answer this does not know is not "never counted".
    for (const odd of [undefined, null, 'no', 0, 1, {}]) {
      assert.equal((await make().load({ isApprover: () => false, devicesRead: true, held: held(odd) })).kept, 'last', String(odd));
      assert.equal(await readFile(path, 'utf8'), two);
    }
    // A later write of that store (a set-up confirmed in a run that is open after all)
    // writes them back beside what counts, and says only what counts.
    const c = setUp(kept, PHONE, authenticator());
    assert.equal((await kept.confirm(c.code, { name: 'iPhone', isApprover: () => true })).ok, true);
    assert.deepEqual(counts, [1]);
    assert.equal(JSON.parse(await readFile(path, 'utf8')).length, 3);
    await writeFile(path, two, { mode: 0o600 });

    // One still counts: the other's row is taken out as ever, and the note is not asked.
    asked = 0; counts.length = 0;
    const some = make();
    assert.deepEqual(await some.load({ isApprover: id => id === PAD.id, devicesRead: true, held: held(true) }), { count: 1, ignored: 1, kept: false, failed: null });
    assert.deepEqual([asked, counts, JSON.parse(await readFile(path, 'utf8')).map(r => r.deviceId)], [0, [1], [PAD.id]]);
    const one = await readFile(path, 'utf8');
    // The device list was not read: the rows stay for that reason, and the note is not asked.
    assert.deepEqual(await make().load({ isApprover: () => false, devicesRead: false, held: held(true) }), { count: 0, ignored: 1, kept: true, failed: null });
    assert.deepEqual([asked, await readFile(path, 'utf8')], [0, one]);
    // None would be left, and the note says none ever counted (or its last one was taken
    // away by this server): taken out, as ever. So is it with nobody to ask.
    counts.length = 0;
    assert.deepEqual(await make().load({ isApprover: () => false, devicesRead: true, held: held(false) }), { count: 0, ignored: 1, kept: false, failed: null });
    assert.deepEqual([asked, counts, await readFile(path, 'utf8')], [1, [0], '[]']);
    await writeFile(path, one, { mode: 0o600 });
    for (const none of [undefined, null, 'held', true]) {
      assert.deepEqual(await make().load({ isApprover: () => false, devicesRead: true, held: none }), { count: 0, ignored: 1, kept: false, failed: null }, String(none));
      assert.equal(await readFile(path, 'utf8'), '[]');
      await writeFile(path, one, { mode: 0o600 });
    }
    // Nothing on file to take out: nothing to ask.
    await writeFile(path, '[]', { mode: 0o600 });
    asked = 0;
    assert.deepEqual(await make().load({ isApprover: () => false, devicesRead: true, held: held(true) }), { count: 0, ignored: 0, kept: false, failed: null });
    assert.equal(asked, 0);

    // The start's line says why they stay, in counts only.
    assert.equal(passkeyStartLine({ count: 0, ignored: 1, kept: 'last', failed: null }, { state: 'read' }), 'stop: 0 Face ID passkeys on file for stops; 1 row more on file for a device that is no longer a paired approver counts for nothing and stays there, because a passkey counted before and none would be left (the pairing line says more)');
    assert.equal(passkeyStartLine({ count: 0, ignored: 2, kept: 'last', failed: null }, { state: 'read' }), 'stop: 0 Face ID passkeys on file for stops; 2 rows more on file for a device that is no longer a paired approver count for nothing and stay there, because a passkey counted before and none would be left (the pairing line says more)');
    assert.equal(passkeyStartLine({ count: 0, ignored: 1, kept: true, failed: null }, { state: 'read' }), 'stop: 0 Face ID passkeys on file for stops; 1 row more on file counts for nothing and stays there, because the device list could not be read');
    // Who is a paired approver, for the start and for the check before a restart alike.
    const rows = [{ id: 'a', tokenSha256: 'x', approver: true }, { id: 'b', tokenSha256: 'x', approver: true, revokedAt: 5 }, { id: 'c', tokenSha256: 'x' }, { id: 'd', tokenSha256: 'x', approver: 'yes' }, { id: 'e', tokenSha256: 'x', approver: true, revokedAt: null }, null];
    assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f', undefined].map(id => isPairedApprover(rows, id)), [true, false, false, false, true, false, false]);
    for (const none of [null, undefined, 'a', {}]) assert.equal(isPairedApprover(none, 'a'), false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// ---- 5. a whole start, as server.mjs wires it ----

// One install: a data folder with the two files, and a state folder with the note,
// as far apart as the real ones are. `boot` is one start of the server over them.
async function install() {
  const root = await mkdtemp(join(shortTmp(), 'pi-'));
  const w = { root, data: join(root, 'data'), state: join(root, 'state'), clock: { t: T0 }, boots: [] };
  await mkdir(w.data, { mode: 0o700 });
  await mkdir(w.state, { mode: 0o700 });
  w.devices = join(w.data, DEVICES_FILE);
  w.keys = join(w.data, PASSKEYS_FILE);
  w.note = join(w.state, SEEN_FILE);
  w.close = async () => { for (const b of w.boots) await b.stop(); await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); };
  return w;
}
async function boot(w) {
  const now = () => w.clock.t;
  const b = { events: [], pages: [], logs: [], errors: [] };
  const onEvent = e => { b.events.push(e); };
  const guard = createPairGuard({ notePath: w.note, now, log: l => b.logs.push(l), logError: l => b.errors.push(l), page: async (words, title) => { b.pages.push([title, words]); return { sent: true }; }, setTimer: () => {}, pause: quick });
  const stepUp = createStepUp({ path: w.keys, now, onEvent, closed: guard.closed, onSaved: count => guard.seen(PASSKEYS_FILE, count), readPause: quick });
  const devices = createDeviceStore({ path: w.devices, now, closed: guard.closed, onSaved: () => guard.seen(DEVICES_FILE), readPause: quick, onEvent: e => { onEvent(e); b.forgetting = deviceEvent(stepUp, e)?.catch(() => {}) ?? b.forgetting; } });
  await devices.load();
  b.loaded = await stepUp.load({ isApprover: id => isPairedApprover(devices.list(), id), devicesRead: devices.wasRead(), held: guard.held });
  b.passkeyLine = passkeyStartLine(b.loaded, stepUp.fileState());
  b.verdict = await guard.judge({ [DEVICES_FILE]: devices.fileState(), [PASSKEYS_FILE]: { ...stepUp.fileState(), count: b.loaded.count } });
  await new Promise(r => setImmediate(r));
  // The asks as a server holds them that started ten minutes ago: the start's own wait is over.
  w.clock.t -= ASK_AFTER_NOTE_MS;
  const asks = createMachineAsks({ stepUp, devices, now, onEvent, log: l => b.logs.push(l), setTimer: () => {} });
  w.clock.t += ASK_AFTER_NOTE_MS;
  b.startLine = pairStartLine({ paired: devices.list().filter(d => !d.revokedAt).length, holders: asks.holders().length, problems: guard.problems() });
  const store = createChatStore({ dir: join(w.root, `chat-${w.boots.length}`), now });
  await store.load();
  const socket = { status: () => ({ channelConnected: true, lastHeartbeatAt: now(), helloAt: now(), version: null, streaming: false }), stopsOk: () => true };
  const agentStop = createAgentStop({ stepUp, asks, socket, store, now, onEvent, log: l => b.logs.push(l), liveRuns: () => [] });
  const routes = createChatRoutes({ store, devices, socket, config: { chat: { login: LOGIN }, allowedHosts: [HOST] }, now, onEvent, log: l => b.logs.push(l), pingMs: 60e3, agentStop, machineAsks: asks });
  const keys = createShortcutKeys({ path: join(w.data, 'shortcut-keys.json'), now, onEvent, log: () => {} });
  await keys.load();
  const chatAdmin = createAdminRouter({ devices, onEvent, stepUp, asks });
  const keyAdmin = createShortcutAdminRouter({ keys, killed: () => false, asks, onEvent });
  const admin = (req, res) => (keyAdmin.owns(new URL(req.url, 'http://unix').pathname) ? keyAdmin.handler(req, res) : chatAdmin(req, res));
  const server = createServer((req, res) => routes.handler(req, res));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  Object.assign(b, { guard, stepUp, devices, asks });
  b.machine = (path, body, method = 'POST') => direct(admin, { method, path, body });
  b.page = (path, cookie, body = {}, method = 'POST') => call({ port, method, path, headers: { ...OWNER, ...(cookie ? { cookie } : {}) }, body: method === 'GET' || method === 'DELETE' ? undefined : body });
  // A device paired the way the first one is: its code approved on the admin socket.
  b.pairAtMac = async name => {
    const s = await devices.start(name);
    if (!s.ok) return s;
    const a = await b.machine('/admin/approve', { code: s.code });
    if (a.status !== 200) return { ok: false, status: a.status, error: a.json.error };
    const r = await devices.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`);
    return { ok: true, id: r.device.id, name, cookie: `${COOKIE_NAME}=${r.token}` };
  };
  // Its Face ID set-up on the page, and the first passkey's code confirmed on the socket.
  b.setUp = async (dev, auth) => {
    const o = await b.page('/api/stepup/register/options', dev.cookie);
    if (o.status !== 200) return o;
    return b.page('/api/stepup/register', dev.cookie, auth.create({ challenge: o.json.publicKey.challenge }));
  };
  b.refused = () => b.events.filter(e => e.kind === 'machine-refused').map(e => e.what);
  // Every write the stores queued and did not wait for, the note's included: a test
  // "restarts" in the same moment, and a real restart is another process.
  b.flush = async () => { await b.forgetting; await stepUp.forget('nobody'); await guard.seen(DEVICES_FILE); await guard.seen(PASSKEYS_FILE); };
  b.note = async () => JSON.parse(await readFile(w.note, 'utf8'));
  b.stop = async () => { server.closeAllConnections?.(); await new Promise(r => server.close(r)); };
  w.boots.push(b);
  return b;
}
// The new install's three steps at the Mac: the first device, its mark, its passkey.
async function firstInstall(b) {
  const phone = await b.pairAtMac('iPhone');
  assert.equal(phone.ok, true, phone.error);
  const mark = await b.machine('/admin/approver', { device: phone.id, on: true });
  assert.deepEqual([mark.status, mark.json.changed], [200, true]);
  phone.auth = authenticator();
  const made = await b.setUp(phone, phone.auth);
  assert.equal(made.status, 200, made.text);
  const done = await b.machine('/admin/passkey', { code: made.json.code, name: 'iPhone' });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  // The note of each file's first write is not awaited by the stores: wait for it here,
  // since the tests "restart" in the same moment (a real restart is another process).
  await b.guard.seen(DEVICES_FILE);
  await b.guard.seen(PASSKEYS_FILE);
  return phone;
}
// Everything the admin socket grants in the two states with nobody to ask, tried on a
// closed start: each answers 503 with the closed words and is reported.
async function allRefused(b, words, phone = null) {
  const before = b.refused().length;
  const tries = [
    ['/admin/approve', { code: 'ABCDEF' }],
    ['/admin/approver', { device: phone?.id ?? 'iPhone', on: true }],
    ['/admin/approver', { device: phone?.id ?? 'iPhone', on: false }],
    ['/admin/passkey', { code: 'ABCDEF', name: 'iPhone' }],
    ['/admin/shortcut/code', { name: 'Phone' }],
    // Taking revoked rows out writes devices.json: refused while closed too (board f590c8c1).
    ['/admin/devices/forget', { ids: ['0123456789abcdef'] }]
  ];
  for (const [path, body] of tries) {
    const r = await b.machine(path, body);
    assert.deepEqual([r.status, r.json], [503, { error: words }], `${path} ${JSON.stringify(body)}`);
  }
  assert.deepEqual(b.refused().slice(before), tries.map(() => 'closed'));
  // A page can't start a pairing either: its screen shows these words.
  const start = await b.page('/api/pair/start', null, { name: 'new phone' });
  assert.deepEqual([start.status, start.json.error], [503, words]);
  assert.equal(b.devices.pendingCode(), null);
}

// Board f590c8c1: revoked rows taken out of devices.json. A revoked row grants nothing, so
// the next start must read the same: who is paired, who has Face ID, the note, the line.
test('taking revoked rows out changes nothing a start concludes: pairing stays shut to the Mac, Face ID stays where it was, and the list is never left empty', async () => {
  const w = await install();
  try {
    const b = await boot(w);
    const phone = await firstInstall(b);
    // Two devices paired from the phone's page and revoked there (neither holds Face ID).
    const others = [];
    for (const name of ['iPad', 'old phone']) {
      const s = await b.devices.start(name);
      assert.equal((await b.page('/api/pair/approve', phone.cookie, { code: s.code })).status, 200);
      const d = await b.devices.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`);
      w.clock.t += 60e3;
      assert.equal((await b.page(`/api/devices/${d.device.id}`, phone.cookie, undefined, 'DELETE')).status, 200);
      others.push(d.device.id);
    }
    await b.flush();
    const before = await boot(w);
    const note = await readFile(w.note, 'utf8');
    // At the Mac: both revoked rows go, the phone's active row is refused and stays.
    const live = await before.machine('/admin/devices/forget', { ids: [phone.id, ...others] });
    assert.deepEqual([live.status, live.json.error], [409, `${phone.id} is not revoked: only revoked rows are removed (revoke it first, from a paired device's page)`]);
    const r = await before.machine('/admin/devices/forget', { ids: others });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json.forgotten.map(d => d.name), ['iPad', 'old phone']);
    assert.deepEqual([r.json.kept, r.json.missing], [null, []]);
    assert.deepEqual(before.events.filter(e => e.kind === 'devices-forgotten').map(e => [e.count, e.names, e.by]), [[2, ['iPad', 'old phone'], 'chat-pair on this machine']]);
    assert.deepEqual(before.events.filter(e => e.kind === 'device-forgotten').map(e => e.device.id), others);
    await before.flush();
    assert.deepEqual(JSON.parse(await readFile(w.devices, 'utf8')).map(d => d.id), [phone.id]);
    assert.equal(await readFile(w.note, 'utf8'), note, 'the note is as it was: nothing it says changed');
    const after = await boot(w);
    assert.deepEqual([after.verdict, after.loaded, after.startLine, after.pages], [before.verdict, before.loaded, before.startLine, []]);
    assert.deepEqual(after.asks.holders(), [{ id: phone.id, name: 'iPhone' }]);
    // The Mac still approves no code, and a mark from it is still an ask.
    const s = await after.devices.start('new phone');
    assert.equal((await after.machine('/admin/approve', { code: s.code })).status, 409);
    assert.equal((await after.machine('/admin/approver', { device: phone.id, on: false })).status, 202, 'the last holder\'s off is still an ask');
    // The same ids again: already gone, nothing written, nothing told.
    const again = await after.machine('/admin/devices/forget', { ids: others });
    assert.deepEqual([again.status, again.json.forgotten, again.json.missing], [200, [], others]);
    assert.equal(after.events.filter(e => /forgotten/.test(e.kind)).length, 0);
  } finally { await w.close(); }

  // Every row revoked (the server can get there by itself): the one revoked last stays, so
  // the file is no empty list, and the start reads as it did: open, no device paired.
  const v = await install();
  try {
    const b = await boot(v);
    const ids = [];
    for (const name of ['iPhone', 'iPad']) {
      const dev = await b.pairAtMac(name);
      assert.equal(dev.ok, true, dev.error);
      v.clock.t += 60e3;
      assert.equal((await b.page(`/api/devices/${dev.id}`, dev.cookie, undefined, 'DELETE')).status, 200);
      ids.push(dev.id);
    }
    // No passkey here, so not `flush` (it tells the guard of passkeys.json, which was never
    // written): the device store's queue, then its note.
    const settle = async x => { await x.devices.revoke('nobody'); await x.guard.seen(DEVICES_FILE); };
    await settle(b);
    const before = await boot(v);
    const r = await before.machine('/admin/devices/forget', { ids });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual([r.json.forgotten.map(d => d.id), r.json.kept], [[ids[0]], { id: ids[1], name: 'iPad' }]);
    assert.deepEqual(before.events.find(e => e.kind === 'devices-forgotten').kept, 'iPad');
    const only = await before.machine('/admin/devices/forget', { ids: [ids[1]] });
    assert.deepEqual([only.status, only.json.forgotten, only.json.kept], [200, [], { id: ids[1], name: 'iPad' }], 'the last row stays');
    await settle(before);
    assert.equal(JSON.parse(await readFile(v.devices, 'utf8')).length, 1);
    const after = await boot(v);
    assert.deepEqual([after.verdict.closed, after.startLine], [false, before.startLine]);
    assert.match(after.startLine, /^pairing: 0 devices paired, so the admin socket approves the first pairing code;/);
  } finally { await v.close(); }
});

test('a new install works as it did: nothing on file and nothing noted is open, and what it writes is noted outside the data folder', async () => {
  const w = await install();
  try {
    const one = await boot(w);
    assert.deepEqual(one.verdict, { closed: false, problems: [], words: null });
    assert.equal(one.startLine, 'pairing: 0 devices paired, so the admin socket approves the first pairing code; no approver has Face ID, so the approver mark is set from the admin socket and a Shortcut code is refused there');
    assert.deepEqual(one.pages, []);
    assert.equal(await there(w.note), false, 'nothing to note yet');
    const phone = await firstInstall(one);
    assert.equal(one.stepUp.has(phone.id), true);
    await one.guard.seen(PASSKEYS_FILE);
    assert.deepEqual(Object.keys(JSON.parse(await readFile(w.note, 'utf8'))), [...PAIR_FILES, HELD_MARK], 'each file noted as it was first written, and that a passkey counts');
    assert.equal(await mode(w.note), 0o600);
    assert.deepEqual(one.refused(), []);
    assert.deepEqual(one.errors, []);
    // A server restarted before anything was paired is a new install still.
    const fresh = await install();
    try {
      await boot(fresh);
      const again = await boot(fresh);
      assert.equal(again.verdict.closed, false);
      assert.equal((await again.pairAtMac('iPhone')).ok, true);
    } finally { await fresh.close(); }
    // The next start reads both files: open, and the socket's reach is what it was.
    const two = await boot(w);
    assert.equal(two.verdict.closed, false);
    assert.equal(two.startLine, 'pairing: 1 device paired, so the admin socket approves no pairing code (a paired device\'s page does); the approver mark and a Shortcut code asked there wait for Face ID on an approver device (1 can confirm)');
    assert.deepEqual(two.loaded, { count: 1, ignored: 0, kept: false, failed: null });
    assert.deepEqual(two.pages, []);
  } finally { await w.close(); }
});

test('the hole as found: devices.json deleted and a restart no longer reopens the first-device approval; the passkeys stay on file, and the file is paged', async () => {
  const w = await install();
  try {
    const phone = await firstInstall(await boot(w));
    const keys = await readFile(w.keys, 'utf8');
    await rm(w.devices);
    const b = await boot(w);
    const words = `pairing is closed on this server: devices.json is gone, though it was there at an earlier start. ${UNTIL}`;
    assert.deepEqual(b.verdict, { closed: true, problems: [{ file: DEVICES_FILE, why: 'missing', how: 'noted', code: null }], words });
    assert.equal(b.startLine, `pairing: CLOSED: devices.json is gone, though it was there at an earlier start. ${UNTIL}`);
    assert.deepEqual(b.pages, [[NTFY.pairDevices, pageWords(b.verdict.problems[0])]]);
    // Nobody is paired as far as this start knows, and that is no knowledge: the passkey row stays.
    assert.deepEqual(b.loaded, { count: 0, ignored: 1, kept: true, failed: null });
    assert.equal(await readFile(w.keys, 'utf8'), keys);
    // The attack's own steps: a pairing started on loopback, its code approved on the socket.
    const s = await b.page('/api/pair/start', null, { name: 'not the owner' });
    assert.deepEqual([s.status, s.json.error], [503, words]);
    await allRefused(b, words, phone);
    // The old cookie opens nothing (no device is known), and nothing was written.
    assert.equal((await b.page('/api/chat/status', phone.cookie, undefined, 'GET')).status, 401);
    await b.flush();
    assert.equal(await there(w.devices), false, 'no devices.json was made in its place');
    assert.equal(await readFile(w.keys, 'utf8'), keys);

    // Put back (a backup, server stopped), and the next start is as before the loss.
    const w2 = await install();
    try {
      const other = await firstInstall(await boot(w2));
      const good = await readFile(w2.devices, 'utf8');
      await rm(w2.devices);
      assert.equal((await boot(w2)).verdict.closed, true);
      await writeFile(w2.devices, good, { mode: 0o600 });
      const back = await boot(w2);
      assert.equal(back.verdict.closed, false);
      assert.deepEqual(back.loaded, { count: 1, ignored: 0, kept: false, failed: null });
      assert.deepEqual(back.asks.holders(), [{ id: other.id, name: 'iPhone' }]);
      assert.equal((await back.page('/api/chat/status', other.cookie, undefined, 'GET')).status, 200);
    } finally { await w2.close(); }
  } finally { await w.close(); }
});

test('devices.json that is there and can\'t be read as written (no JSON, no list, an empty list, a foreign entry, no permission, a folder) closes pairing and is left as it was found', async () => {
  const w = await install();
  try {
    const phone = await firstInstall(await boot(w));
    const good = await readFile(w.devices, 'utf8');
    const keys = await readFile(w.keys, 'utf8');
    const row = JSON.stringify(JSON.parse(good)[0]);
    for (const [text, said] of [
      ['{ not json', 'devices.json is not the list this server writes'],
      ['', 'devices.json is not the list this server writes'],
      ['{"devices":[]}', 'devices.json is not the list this server writes'],
      // An empty list reads as "nobody is paired" and is nothing this server writes.
      ['[]', 'devices.json is not the list this server writes'],
      [`[${row},{"id":"0000ffff0000ffff"}]`, 'devices.json is not the list this server writes']
    ]) {
      await writeFile(w.devices, text, { mode: 0o600 });
      const b = await boot(w);
      const words = `pairing is closed on this server: ${said}. ${UNTIL}`;
      assert.equal(b.verdict.words, words, text);
      assert.deepEqual(b.pages.map(p => p[0]), [NTFY.pairDevices], text);
      assert.deepEqual(b.loaded, { count: 0, ignored: 1, kept: true, failed: null }, text);
      await allRefused(b, words, phone);
      await b.flush();
      assert.equal(await readFile(w.devices, 'utf8'), text, 'not written over');
      assert.equal(await readFile(w.keys, 'utf8'), keys, 'and no passkey row is pruned on a list that was not read');
    }
    await writeFile(w.devices, good, { mode: 0o600 });
    await chmod(w.devices, 0o000);
    try {
      const b = await boot(w);
      assert.equal(b.verdict.words, `pairing is closed on this server: devices.json could not be read (EACCES). ${UNTIL}`);
      await allRefused(b, b.verdict.words, phone);
    } finally { await chmod(w.devices, 0o600); }
    await rm(w.devices);
    await mkdir(w.devices);
    const dir = await boot(w);
    assert.equal(dir.verdict.words, `pairing is closed on this server: devices.json could not be read (EISDIR). ${UNTIL}`);
    await allRefused(dir, dir.verdict.words, phone);
  } finally { await w.close(); }
});

test('passkeys.json deleted or unreadable: the devices are served, but the Mac sets no approver mark and confirms no passkey, a set-up is refused before the device makes one, and no mark comes off', async () => {
  const w = await install();
  try {
    const first = await boot(w);
    const phone = await firstInstall(first);
    const pad = await first.devices.start('iPad');
    await first.devices.approve(pad.code, { by: 'iPhone' });
    const padDev = (await first.devices.status(`${PAIR_COOKIE_NAME}=${pad.pairToken}`));
    const padCookie = `${COOKIE_NAME}=${padDev.token}`;
    const good = await readFile(w.keys, 'utf8');
    const cases = [
      [async () => { await rm(w.keys); }, 'passkeys.json is gone, though it was there at an earlier start'],
      [async () => { await writeFile(w.keys, '{ not json', { mode: 0o600 }); }, 'passkeys.json is not the list this server writes'],
      [async () => { await writeFile(w.keys, '{"passkeys":[]}', { mode: 0o600 }); }, 'passkeys.json is not the list this server writes'],
      [async () => { await writeFile(w.keys, `[${JSON.stringify(JSON.parse(good)[0])},{"deviceId":"x"}]`, { mode: 0o600 }); }, 'passkeys.json is not the list this server writes']
    ];
    for (const [breakIt, said] of cases) {
      await breakIt();
      const found = await there(w.keys) ? await readFile(w.keys, 'utf8') : null;
      const b = await boot(w);
      const words = `pairing is closed on this server: ${said}. ${UNTIL}`;
      assert.equal(b.verdict.words, words);
      assert.deepEqual(b.pages, [[NTFY.pairPasskeys, pageWords(b.verdict.problems[0])]]);
      assert.equal(b.startLine, `pairing: CLOSED: ${said}. ${UNTIL}`);
      // Nobody holds a passkey as far as this start knows: the state in which the socket
      // used to set marks and confirm the first passkey by itself.
      assert.deepEqual([b.asks.holders(), b.asks.needed()], [[], false]);
      await allRefused(b, words, phone);
      assert.equal(b.devices.list().find(d => d.id === phone.id).approver, true, 'the off was not done either');
      assert.equal(b.devices.list().find(d => d.id === padDev.device.id).approver, false, 'and nobody was made an approver');
      // The devices are paired and served.
      assert.equal((await b.page('/api/chat/status', phone.cookie, undefined, 'GET')).status, 200);
      assert.equal((await b.page('/api/chat/status', padCookie, undefined, 'GET')).status, 200);
      // A Face ID set-up is refused before the device makes a passkey nothing could confirm.
      const o = await b.page('/api/stepup/register/options', phone.cookie);
      assert.deepEqual([o.status, o.json.error], [503, words]);
      const made = await b.page('/api/stepup/register', phone.cookie, phone.auth.create({ challenge: 'x' }));
      assert.deepEqual([made.status, made.json.error], [503, words]);
      assert.deepEqual(b.stepUp.challenge(phone.id, 'stop:1', `https://${HOST}`), { ok: false, status: 503, closed: true, error: words });
      await b.flush();
      assert.equal(await there(w.keys) ? await readFile(w.keys, 'utf8') : null, found, 'as it was found');
      await writeFile(w.keys, good, { mode: 0o600 });
    }
    // Put back: the passkey counts again.
    const back = await boot(w);
    assert.equal(back.verdict.closed, false);
    assert.deepEqual(back.asks.holders(), [{ id: phone.id, name: 'iPhone' }]);
    // A paired page's revoke takes power away and still works while closed: a lost device can be shut out.
    await rm(w.keys);
    const closed = await boot(w);
    assert.equal(closed.verdict.closed, true);
    const gone = await closed.page(`/api/devices/${padDev.device.id}`, phone.cookie, undefined, 'DELETE');
    assert.equal(gone.status, 200, gone.text);
    assert.equal((await closed.page('/api/chat/status', padCookie, undefined, 'GET')).status, 401);
  } finally { await w.close(); }
});

test('how "gone" is told from "never there": the note outside the data folder, or passkeys.json left behind; with all of them removed it is a new install again', async () => {
  const w = await install();
  try {
    await firstInstall(await boot(w));
    // The whole data folder wiped (untracked: a clean takes it), the note stays: gone, both.
    await rm(w.devices);
    await rm(w.keys);
    const wiped = await boot(w);
    assert.deepEqual(wiped.verdict.problems, [{ file: DEVICES_FILE, why: 'missing', how: 'noted', code: null }, { file: PASSKEYS_FILE, why: 'missing', how: 'noted', code: null }]);
    assert.deepEqual(wiped.pages.map(p => p[0]), [NTFY.pairDevices, NTFY.pairPasskeys]);
    await allRefused(wiped, wiped.verdict.words);
    assert.deepEqual((await readdir(w.data)).filter(f => f !== 'shortcut-keys.json'), [], 'nothing was written in their place');

    // The note lost with devices.json, passkeys.json left: a passkey is only made for a paired device.
    const w2 = await install();
    try {
      await firstInstall(await boot(w2));
      const keys = await readFile(w2.keys, 'utf8');
      await rm(w2.devices);
      await rm(w2.note);
      const b = await boot(w2);
      assert.deepEqual(b.verdict.problems, [{ file: DEVICES_FILE, why: 'missing', how: 'other-file', code: null }]);
      assert.equal(b.verdict.words, `pairing is closed on this server: devices.json is gone, though passkeys.json is there. ${UNTIL}`);
      await allRefused(b, b.verdict.words);
      assert.equal(await readFile(w2.keys, 'utf8'), keys);
      // That start noted the file it read, so a second restart says the same.
      assert.deepEqual(Object.keys(JSON.parse(await readFile(w2.note, 'utf8'))), [PASSKEYS_FILE]);
      assert.equal((await boot(w2)).verdict.closed, true);
    } finally { await w2.close(); }

    // A note that is there and can't be read, and a file that is not there: closed, on
    // every restart, until the note is put right by hand.
    const w3 = await install();
    try {
      const b0 = await boot(w3);
      const phone = await b0.pairAtMac('iPhone');
      assert.equal(phone.ok, true);
      await b0.guard.seen(DEVICES_FILE);
      await writeFile(w3.note, 'not a note', { mode: 0o600 });
      for (let i = 0; i < 2; i++) {
        const b = await boot(w3);
        assert.equal(b.verdict.words, `pairing is closed on this server: passkeys.json is not there, and the note of which files were there before (pair-files-seen.json) could not be read (error). ${UNTIL}`);
        assert.equal(await readFile(w3.note, 'utf8'), 'not a note');
        assert.equal((await b.machine('/admin/approver', { device: phone.id, on: true })).status, 503);
      }
    } finally { await w3.close(); }

    // What this can't tell (the README says so): the two files and the note all removed
    // is a new install. That is also the owner's way to begin again, at the Mac.
    await rm(w.note);
    const anew = await boot(w);
    assert.equal(anew.verdict.closed, false);
    assert.equal((await anew.pairAtMac('new phone')).ok, true);
  } finally { await w.close(); }
});

// Ultron's 12-10 low (board 66782e2b): `[]` in passkeys.json and a restart, with every
// device still paired, gave the socket the approver mark and the first passkey.
test('passkeys.json emptied, or left with nothing that counts, by something else than this server closes pairing and is left as found; the server\'s own taking away of the last passkey does not', async () => {
  const w = await install();
  try {
    const first = await boot(w);
    const phone = await firstInstall(first);
    await first.flush();
    assert.deepEqual(Object.keys(await first.note()), [...PAIR_FILES, HELD_MARK]);
    const note = await readFile(w.note, 'utf8');
    const good = await readFile(w.keys, 'utf8');
    const paired = await readFile(w.devices, 'utf8');
    const said = 'passkeys.json holds no passkey that counts, though the note says one counted before: either the files were changed outside this server (passkeys.json emptied or its rows swapped, the holder unmarked or revoked in devices.json by hand, an older copy put back), or this server took the last one away and a write of that failed or was cut short';
    const words = `pairing is closed on this server: ${said}. ${UNTIL}`;
    const row = JSON.parse(paired)[0];
    const cases = [
      // The hole as found: an empty list is one this server writes, and reads.
      ['an empty list', '[]', paired, { count: 0, ignored: 0, kept: false, failed: null }, 'stop: 0 Face ID passkeys on file for stops'],
      // Rows that are rows, for no device that is paired.
      ['a row for no paired device', '[{"deviceId":"0000ffff0000ffff","credId":"x","spki":"x","rpId":"x"}]', paired, { count: 0, ignored: 1, kept: 'last', failed: null }, null],
      // The passkeys as they were, and the holder's row in devices.json unmarked, or marked revoked, by hand.
      ['the holder unmarked', good, JSON.stringify([{ ...row, approver: false }]), { count: 0, ignored: 1, kept: 'last', failed: null }, null],
      ['the holder marked revoked', good, JSON.stringify([{ ...row, revokedAt: T0 }]), { count: 0, ignored: 1, kept: 'last', failed: null }, null]
    ];
    for (const [name, keys, devices, loaded, line] of cases) {
      await writeFile(w.keys, keys, { mode: 0o600 });
      await writeFile(w.devices, devices, { mode: 0o600 });
      const b = await boot(w);
      assert.deepEqual(b.verdict, { closed: true, problems: [{ file: PASSKEYS_FILE, why: 'none-count', how: 'noted', code: null }], words }, name);
      assert.equal(b.startLine, `pairing: CLOSED: ${said}. ${UNTIL}`, name);
      assert.deepEqual(b.pages, [[NTFY.pairPasskeys, pageWords(b.verdict.problems[0])]], name);
      assert.deepEqual(b.loaded, loaded, name);
      assert.equal(b.passkeyLine, line ?? 'stop: 0 Face ID passkeys on file for stops; 1 row more on file for a device that is no longer a paired approver counts for nothing and stays there, because a passkey counted before and none would be left (the pairing line says more)', name);
      // Nobody holds a passkey as far as this start knows: the state in which the socket
      // used to set marks and confirm the first passkey by itself.
      assert.deepEqual([b.asks.holders(), b.asks.needed()], [[], false], name);
      await allRefused(b, words, phone);
      // A device that is still an approver can't start a Face ID set-up nothing would confirm.
      if (devices === paired) {
        const o = await b.page('/api/stepup/register/options', phone.cookie);
        assert.deepEqual([o.status, o.json.error], [503, words], name);
      }
      await b.flush();
      assert.equal(await readFile(w.keys, 'utf8'), keys, `${name}: as it was found, no row taken out`);
      assert.equal(await readFile(w.devices, 'utf8'), devices, name);
      assert.equal(await readFile(w.note, 'utf8'), note, `${name}: and the note still says a passkey counted`);
    }
    // Put back, both from the same moment: open, and the passkey counts as before. Nothing was lost.
    await writeFile(w.keys, good, { mode: 0o600 });
    await writeFile(w.devices, paired, { mode: 0o600 });
    const back = await boot(w);
    assert.equal(back.verdict.closed, false);
    assert.deepEqual([back.loaded, back.asks.holders(), back.pages], [{ count: 1, ignored: 0, kept: false, failed: null }, [{ id: phone.id, name: 'iPhone' }], []]);

    // This server takes the last passkey away itself (the holder's mark off; the route
    // waits for Face ID on that holder, the store is what writes): the list is written
    // empty, the note is told, and the next start is the paired install with no Face ID.
    assert.equal((await back.devices.setApprover(phone.id, false)).ok, true);
    await back.flush();
    assert.equal(await readFile(w.keys, 'utf8'), '[]');
    assert.deepEqual(Object.keys(await back.note()), PAIR_FILES, 'the mark came off');
    const none = await boot(w);
    assert.equal(none.verdict.closed, false);
    assert.equal(none.startLine, 'pairing: 1 device paired, so the admin socket approves no pairing code (a paired device\'s page does); no approver has Face ID, so the approver mark is set from the admin socket and a Shortcut code is refused there');
    assert.deepEqual(none.pages, []);
    // Face ID set up again from the Mac, as on a new install: marked again.
    assert.deepEqual((await none.machine('/admin/approver', { device: phone.id, on: true })).status, 200);
    const made = await none.setUp(phone, phone.auth = authenticator());
    assert.equal((await none.machine('/admin/passkey', { code: made.json.code, name: 'iPhone' })).status, 200);
    await none.flush();
    assert.deepEqual(Object.keys(await none.note()), [...PAIR_FILES, HELD_MARK]);
    // The same for the last holder's revoke.
    assert.equal((await none.devices.revoke(phone.id, 'the test')).ok, true);
    await none.flush();
    assert.deepEqual([await readFile(w.keys, 'utf8'), Object.keys(await none.note())], ['[]', PAIR_FILES]);
    const revoked = await boot(w);
    assert.equal(revoked.verdict.closed, false);
    assert.equal(revoked.startLine, 'pairing: 0 devices paired, so the admin socket approves the first pairing code; no approver has Face ID, so the approver mark is set from the admin socket and a Shortcut code is refused there');

    // An install whose note is from before the mark (the first start with this code):
    // a passkey that counts is marked then; none counting is open, as it was.
    const w2 = await install();
    try {
      const one = await boot(w2);
      const dev = await firstInstall(one);
      await one.flush();
      const names = JSON.stringify(Object.fromEntries(PAIR_FILES.map(f => [f, 'then'])));
      await writeFile(w2.note, names, { mode: 0o600 });
      const up = await boot(w2);
      assert.equal(up.verdict.closed, false);
      assert.deepEqual(Object.keys(await up.note()), [...PAIR_FILES, HELD_MARK]);
      const keys2 = await readFile(w2.keys, 'utf8');
      await writeFile(w2.note, names, { mode: 0o600 });
      await writeFile(w2.keys, '[]', { mode: 0o600 });
      const never = await boot(w2);
      assert.equal(never.verdict.closed, false, 'nothing says a passkey ever counted');
      assert.deepEqual(Object.keys(await never.note()), PAIR_FILES);
      // What this can't tell (the README says so): passkeys.json and the note both removed
      // is a paired install with no Face ID yet. Whoever can write both folders can do that.
      await writeFile(w2.keys, keys2, { mode: 0o600 });
      assert.equal((await boot(w2)).verdict.closed, false);
      await rm(w2.keys);
      assert.equal((await boot(w2)).verdict.closed, true, 'gone, and noted: closed');
      await rm(w2.note);
      const anew = await boot(w2);
      assert.equal(anew.verdict.closed, false);
      assert.deepEqual([anew.asks.holders(), (await anew.page('/api/chat/status', dev.cookie, undefined, 'GET')).status], [[], 200]);
      // A note that can't be read, and no passkey counting: closed, and nothing is taken out.
      const w3 = await install();
      try {
        const p = await firstInstall(await boot(w3));
        await w3.boots.at(-1).flush();
        const rows3 = JSON.parse(await readFile(w3.devices, 'utf8'));
        const keys3 = await readFile(w3.keys, 'utf8');
        await writeFile(w3.devices, JSON.stringify([{ ...rows3[0], approver: false }]), { mode: 0o600 });
        await writeFile(w3.note, 'not a note', { mode: 0o600 });
        const b = await boot(w3);
        assert.equal(b.verdict.words, `pairing is closed on this server: passkeys.json holds no passkey that counts, and the note of whether one counted before (pair-files-seen.json) could not be read (error). ${UNTIL}`);
        assert.deepEqual(b.loaded, { count: 0, ignored: 1, kept: 'last', failed: null });
        await b.flush();
        assert.deepEqual([await readFile(w3.keys, 'utf8'), await readFile(w3.note, 'utf8')], [keys3, 'not a note']);
        assert.equal((await b.machine('/admin/approver', { device: p.id, on: true })).status, 503);
      } finally { await w3.close(); }
    } finally { await w2.close(); }
  } finally { await w.close(); }
});

test('the README\'s break-glass still works under the guard: rows marked revoked, passkey rows removed and the note removed by hand leave both files readable, and the Mac has its first-device reach back', async () => {
  const w = await install();
  try {
    const before = await boot(w);
    const phone = await firstInstall(before);
    await before.flush();
    const rows = JSON.parse(await readFile(w.devices, 'utf8')).map(d => ({ ...d, revokedAt: T0, approver: false, push: null }));
    await writeFile(w.devices, JSON.stringify(rows), { mode: 0o600 });
    await writeFile(w.keys, '[]', { mode: 0o600 });
    // A slip: the note left in place still says a passkey counts, so the start closes
    // and says so (and so does the check before the start).
    const slip = await boot(w);
    assert.equal(slip.verdict.words, `pairing is closed on this server: passkeys.json holds no passkey that counts, though the note says one counted before: either the files were changed outside this server (passkeys.json emptied or its rows swapped, the holder unmarked or revoked in devices.json by hand, an older copy put back), or this server took the last one away and a write of that failed or was cut short. ${UNTIL}`);
    assert.equal((await slip.pairAtMac('new phone')).status, 503);
    await slip.flush();
    // The note removed too, as the README says: the start writes it anew from what it reads.
    await rm(w.note);
    const b = await boot(w);
    assert.equal(b.verdict.closed, false);
    assert.deepEqual(Object.keys(await b.note()), PAIR_FILES);
    assert.equal(b.startLine, 'pairing: 0 devices paired, so the admin socket approves the first pairing code; no approver has Face ID, so the approver mark is set from the admin socket and a Shortcut code is refused there');
    assert.equal((await b.page('/api/chat/status', phone.cookie, undefined, 'GET')).status, 401);
    const next = await firstInstall(b);
    assert.deepEqual(b.asks.holders(), [{ id: next.id, name: 'iPhone' }]);
    assert.deepEqual(b.pages, []);
    await b.flush();
    assert.deepEqual(Object.keys(await b.note()), [...PAIR_FILES, HELD_MARK]);
    // The rows left in passkeys.json, as the README allows ("the start takes out any you
    // leave"): with the note removed nothing says they must stay, and they are taken out.
    const w2 = await install();
    try {
      const one = await boot(w2);
      await firstInstall(one);
      await one.flush();
      const marked = JSON.parse(await readFile(w2.devices, 'utf8')).map(d => ({ ...d, revokedAt: T0, approver: false, push: null }));
      await writeFile(w2.devices, JSON.stringify(marked), { mode: 0o600 });
      await rm(w2.note);
      const left = await boot(w2);
      assert.equal(left.verdict.closed, false);
      assert.deepEqual(left.loaded, { count: 0, ignored: 1, kept: false, failed: null });
      assert.equal(await readFile(w2.keys, 'utf8'), '[]');
    } finally { await w2.close(); }
  } finally { await w.close(); }
});

// ---- 6. the wiring, and the check before a restart ----

test('server.mjs: one guard for both stores, its note beside the sockets, judged after both files are read and before anything is asked or served', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.match(src, /import \{ createPairGuard, pairStartLine, DEVICES_FILE, PASSKEYS_FILE, SEEN_FILE \} from '\.\/lib\/pair-files\.mjs';/);
  assert.match(src, /const pairGuard = createPairGuard\(\{\n\s*notePath: join\(stateDir, SEEN_FILE\),\n\s*page: async \(message, ntfyTitle\) => sendAlert\(\{ topic: await getTopic\(\), title: 'JarvisOS', message, ntfyTitle, priority: 'high' \}\)\n\s*\}\);/);
  // Each write of the passkeys tells the guard how many count: its note's mark follows.
  assert.ok(src.includes('const stepUp = createStepUp({ path: join(chatDir, PASSKEYS_FILE), onEvent: event => chatEvents(event), closed: pairGuard.closed, onSaved: count => { pairGuard.seen(PASSKEYS_FILE, count); pairCopies.changed(); }, onRefused: (id, why) => { tapsRefused.refused({ id, approver: isPairedApprover(chatDevices.list(), id) }, why); } });'), 'the passkey store has the guard, and says its counts');
  assert.match(src, /const chatDevices = createDeviceStore\(\{\n\s*path: join\(chatDir, DEVICES_FILE\),\n\s*closed: pairGuard\.closed,\n\s*onSaved: \(\) => \{ pairGuard\.seen\(DEVICES_FILE\); pairCopies\.changed\(\); \},/);
  // The passkeys are read against the devices, with the guard's note to ask before the
  // last row is taken out; and the judgement is told how many count.
  assert.ok(src.includes('const passkeys = await stepUp.load({ isApprover: id => isPairedApprover(chatDevices.list(), id), devicesRead: chatDevices.wasRead(), held: pairGuard.held });'), 'the load asks the guard');
  assert.ok(src.includes('await pairGuard.judge({ [DEVICES_FILE]: chatDevices.fileState(), [PASSKEYS_FILE]: { ...stepUp.fileState(), count: passkeys.count } });'), 'the judgement has the count');
  assert.ok(src.includes("import { createDeviceStore, isPairedApprover } from './lib/chat-devices.mjs';"));
  assert.equal(src.split('createPairGuard(').length, 2, 'one guard');
  assert.equal(src.split('pairGuard.judge(').length, 2, 'judged once');
  assert.equal(src.split('createDeviceStore(').length, 2, 'one device store, and it has the guard');
  assert.equal(src.split('createStepUp(').length, 2, 'one passkey store, and it has the guard');
  const at = what => { const i = src.indexOf(what); assert.ok(i > 0, what); return i; };
  // server.mjs can't be run in a test, so what a new line names must be declared above it.
  assert.ok(at('const stateDir = ') < at('const pairGuard = ') && at('const chatDir = ') < at('const pairGuard = '));
  assert.ok(at('const pairGuard = ') < at('const stepUp = ') && at('const pairGuard = ') < at('const chatDevices = '));
  assert.ok(at('await chatDevices.load();') < at('await pairGuard.judge(') && at('await stepUp.load({') < at('await pairGuard.judge('));
  for (const later of ['const machineAsks = ', 'chat = createChatRoutes(', 'const adminRouter = createAdminRouter(', 'createShortcutAdminRouter(', 'console.log(pairStartLine(']) assert.ok(at('await pairGuard.judge(') < at(later), later);
  // The data folder is untracked and the note is not in it.
  assert.match(src, /const stateDir = join\(homedir\(\), '\.local', 'state', 'jarvis-os'\);/);
  assert.match(src, /const chatDir = join\(HERE, 'data', 'chat'\);/);
  // Each store refuses by itself, and the admin router says so first.
  const routes = await readFile(new URL('../lib/chat-routes.mjs', import.meta.url), 'utf8');
  assert.equal(routes.split('closedCheck();').length, 5, 'the code, the mark, the passkey and forget-revoked');
});

test('pair-files-check.mjs says what the next start would conclude, with the stores\' own checks and the folders it read, and writes nothing', async () => {
  const w = await install();
  try {
    const env = { PATH: process.env.PATH, HOME: w.root };
    const run = (...extra) => spawnSync(process.execPath, [CHECK, '--data', w.data, '--state', w.state, ...extra], { encoding: 'utf8', env });
    const listing = async () => [(await readdir(w.data)).sort(), (await readdir(w.state)).sort()];
    // It says which folders it read, first, whatever it finds in them.
    const head = `data folder: ${w.data}\nstate folder: ${w.state}\n`;
    const SOCKET = 'no device would be known, and the admin socket would approve the first pairing code';
    // Ultron's 12-10 low (board 66782e2b): a folder with neither file read "pairing open",
    // exit 0, which is also what the wrong folder looks like. Now it is said in capitals,
    // with the folder, and is no pass.
    let r = run();
    assert.deepEqual([r.status, r.stderr], [3, '']);
    assert.equal(r.stdout, `${head}devices.json: not there\npasskeys.json: not there\npair-files-seen.json: not there (nothing is noted as having been there)\nNEW INSTALL: devices.json and passkeys.json are not in ${w.data}, and nothing says they ever were. At the next start ${SOCKET}.\nIf a new install is what you expect, run this again with --new-install. If devices are paired, this is the wrong folder: run it in the checkout the service runs from, or pass --data.\n`);
    assert.ok(!r.stdout.includes('pairing open'), 'never the words a go-live waits for');
    // Announced, it passes, and still says what it is.
    for (const args of [['--new-install'], ['--new-install', '--new-install']]) {
      r = run(...args);
      assert.deepEqual([r.status, r.stderr], [0, ''], args.join(' '));
      assert.equal(r.stdout, `${head}devices.json: not there\npasskeys.json: not there\npair-files-seen.json: not there (nothing is noted as having been there)\nthe next start: pairing open, as a NEW INSTALL (--new-install): ${SOCKET}\n`);
    }
    // The flag may come first, between or last; the folders are still the ones named.
    r = spawnSync(process.execPath, [CHECK, '--new-install', '--state', w.state, '--data', w.data], { encoding: 'utf8', env });
    assert.deepEqual([r.status, r.stdout.startsWith(head)], [0, true]);
    // A note that names no file is a new install too; relative folders are said whole.
    await writeFile(w.note, '{}', { mode: 0o600 });
    r = spawnSync(process.execPath, [CHECK, '--data', 'data', '--state', 'state'], { encoding: 'utf8', env, cwd: w.root });
    assert.equal(r.status, 3);
    assert.match(r.stdout, /^data folder: \/[^\n]*\/data\nstate folder: \/[^\n]*\/state\n/);
    assert.match(r.stdout, /\npair-files-seen\.json: notes neither file\nNEW INSTALL: /);
    await rm(w.note);
    assert.deepEqual(await listing(), [[], []], 'it wrote nothing');

    // Paired, with Face ID: open, in the words a go-live waits for, flag or no flag.
    const first = await boot(w);
    const phone = await firstInstall(first);
    await first.flush();
    const before = await listing();
    const OPEN = `${head}devices.json: read\npasskeys.json: read\npair-files-seen.json: notes devices.json and passkeys.json, and that a passkey counts\nthe next start: pairing open\n`;
    r = run();
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, OPEN, '']);
    assert.ok(!r.stdout.includes(phone.id) && !r.stdout.includes('iPhone'), 'never a device');
    assert.deepEqual([run('--new-install').status, run('--new-install').stdout], [0, OPEN], 'the flag allows a new install, it does not ask for one');
    const good = await readFile(w.keys, 'utf8');
    const paired = await readFile(w.devices, 'utf8');
    const marked = await readFile(w.note, 'utf8');
    // A note that can't be read, both files read and a passkey counting: open (the start
    // writes the note anew), and not said as a missing mark.
    await writeFile(w.note, '[', { mode: 0o600 });
    r = run();
    assert.deepEqual([r.status, r.stdout], [0, `${head}devices.json: read\npasskeys.json: read\npair-files-seen.json: there, and could not be read (error)\nthe next start: pairing open\n`]);
    await writeFile(w.note, marked, { mode: 0o600 });

    // His other low: passkeys.json emptied, or left with no row that counts, would close the
    // start, and the check says so with the start's own count (a paired approver's rows).
    const EMPTIED = 'the next start: pairing CLOSED: passkeys.json holds no passkey that counts, though the note says one counted before: either the files were changed outside this server (passkeys.json emptied or its rows swapped, the holder unmarked or revoked in devices.json by hand, an older copy put back), or this server took the last one away and a write of that failed or was cut short (README: "When a pairing file is lost or unreadable")\n';
    const NONE = `${head}devices.json: read\npasskeys.json: read, and no passkey in it counts for a paired approver\npair-files-seen.json: notes devices.json and passkeys.json, and that a passkey counts\n`;
    await writeFile(w.keys, '[]', { mode: 0o600 });
    r = run();
    assert.deepEqual([r.status, r.stdout], [1, `${NONE}${EMPTIED}`]);
    assert.equal(run('--new-install').status, 1, 'closed is closed');
    await writeFile(w.keys, good, { mode: 0o600 });
    for (const change of [{ approver: false }, { revokedAt: T0 }]) {
      await writeFile(w.devices, JSON.stringify([{ ...JSON.parse(paired)[0], ...change }]), { mode: 0o600 });
      r = run();
      assert.deepEqual([r.status, r.stdout], [1, `${NONE}${EMPTIED}`], JSON.stringify(change));
    }
    // The same files with no mark in the note: a paired install with no Face ID yet. Open, and said.
    // The one device's row is revoked here, so no device is paired either: as on a new
    // install the socket would approve the first code, and that is said too (Ultron's
    // second round of 12-10 lows: the check was silent there).
    // "No active row" (Ultron's 12-11 low: "every row is revoked" is said of an empty list too).
    const NO_DEVICE = 'NO DEVICE PAIRED: devices.json holds no active row, so at the next start the admin socket would approve the first pairing code, from whoever asks first.\n';
    const NO_FACE_ID = '; no Face ID passkey counts, so the admin socket sets the approver mark and confirms the first passkey\n';
    await writeFile(w.note, JSON.stringify({ 'devices.json': 'then', 'passkeys.json': 'then' }), { mode: 0o600 });
    r = run();
    assert.deepEqual([r.status, r.stdout], [0, `${head}devices.json: read\npasskeys.json: read, and no passkey in it counts for a paired approver\npair-files-seen.json: notes devices.json and passkeys.json\n${NO_DEVICE}the next start: pairing open, with no device paired${NO_FACE_ID}`]);
    assert.equal(run('--new-install').stdout, r.stdout, 'said with the flag too: it is no new install');
    // A device that is paired and only unmarked: no such line.
    await writeFile(w.devices, JSON.stringify([{ ...JSON.parse(paired)[0], approver: false }]), { mode: 0o600 });
    r = run();
    assert.deepEqual([r.status, r.stdout], [0, `${head}devices.json: read\npasskeys.json: read, and no passkey in it counts for a paired approver\npair-files-seen.json: notes devices.json and passkeys.json\nthe next start: pairing open${NO_FACE_ID}`]);
    // A passkey counts and the note lacks the mark (the server could not write it, or an
    // install from before the mark): said, open.
    await writeFile(w.devices, paired, { mode: 0o600 });
    r = run();
    assert.deepEqual([r.status, r.stdout], [0, `${head}devices.json: read\npasskeys.json: read\npair-files-seen.json: notes devices.json and passkeys.json\npair-files-seen.json: does not say that a passkey counts, though one does; the next start that counts one writes it\nthe next start: pairing open\n`]);
    // And with the mark alone in the note.
    await writeFile(w.devices, JSON.stringify([{ ...JSON.parse(paired)[0], revokedAt: T0 }]), { mode: 0o600 });
    await writeFile(w.note, JSON.stringify({ 'passkey-held': 'then' }), { mode: 0o600 });
    assert.match(run().stdout, /\npair-files-seen\.json: notes neither file, and that a passkey counts\nthe next start: pairing CLOSED: passkeys\.json holds no passkey that counts, /);
    assert.ok(!run().stdout.includes('NO DEVICE PAIRED'), 'closed says only why');
    await writeFile(w.devices, paired, { mode: 0o600 });
    await writeFile(w.note, marked, { mode: 0o600 });
    assert.equal(run().stdout, OPEN);

    // Closed, each way, in the words the start would use.
    await writeFile(w.devices, '[]', { mode: 0o600 });
    await rm(w.keys);
    r = run();
    assert.deepEqual([r.status, r.stderr], [1, '']);
    assert.equal(r.stdout, `${head}devices.json: there, and not the list this server writes\npasskeys.json: not there\npair-files-seen.json: notes devices.json and passkeys.json, and that a passkey counts\nthe next start: pairing CLOSED: devices.json is not the list this server writes; passkeys.json is gone, though it was there at an earlier start (README: "When a pairing file is lost or unreadable")\n`);
    // A file it can't read is tried again as the start tries it (his third low): about a second.
    await chmod(w.devices, 0o000);
    try {
      const t0 = Date.now();
      r = run();
      assert.ok(r.stdout.startsWith(`${head}devices.json: there, and could not be read (EACCES)\n`), 'the folders, then the file');
      assert.ok(Date.now() - t0 >= 950, 'three tries over a second');
    } finally { await chmod(w.devices, 0o600); }
    await writeFile(w.note, '[', { mode: 0o600 });
    r = run();
    assert.equal(r.status, 1);
    assert.match(r.stdout, /\npair-files-seen\.json: there, and could not be read \(error\)\nthe next start: pairing CLOSED: devices\.json is not the list this server writes; passkeys\.json is not there, and the note of which files were there before \(pair-files-seen\.json\) could not be read \(error\) /);
    await writeFile(w.note, '{}', { mode: 0o600 });
    assert.match(run().stdout, /\npair-files-seen\.json: notes neither file\n/);
    // devices.json gone and noted is closed, never a new install, flag or no flag.
    await rm(w.devices);
    await writeFile(w.note, JSON.stringify({ 'devices.json': 'then' }), { mode: 0o600 });
    for (const args of [[], ['--new-install']]) {
      r = run(...args);
      assert.equal(r.status, 1, args.join(' '));
      assert.match(r.stdout, /\nthe next start: pairing CLOSED: devices\.json is gone, though it was there at an earlier start \(README/);
      assert.ok(!r.stdout.includes('NEW INSTALL'));
    }
    assert.deepEqual((await listing())[1], before[1], 'the state folder holds what it held');
    assert.deepEqual((await listing())[0], before[0].filter(f => !PAIR_FILES.includes(f)), 'and the data folder what the test left in it');
    // Usage.
    const USAGE = 'usage: node server/pair-files-check.mjs [--data <folder>] [--state <folder>] [--new-install]\n';
    for (const bad of [['--data'], ['--other', 'x'], ['x'], ['--data', '--new-install'], ['--state', ''], ['--new-install', 'x'], ['--new-install=yes']]) {
      const u = spawnSync(process.execPath, [CHECK, ...bad], { encoding: 'utf8', env });
      assert.deepEqual([u.status, u.stdout, u.stderr], [2, '', USAGE], bad.join(' '));
    }
    // Its defaults are the server's own two folders, by this file's place and HOME.
    const src = await readFile(CHECK, 'utf8');
    assert.match(src, /'--data': join\(dirname\(fileURLToPath\(import\.meta\.url\)\), 'data', 'chat'\), '--state': join\(homedir\(\), '\.local', 'state', 'jarvis-os'\)/);
    assert.ok(!/writeFile|rename|unlink|mkdir|appendFile|createWriteStream|\brm\b|copyFile/.test(src.split('\n').filter(l => !l.startsWith('//')).join('\n')), 'it has no way to write');
    // It counts as the start counts: the same check of who is a paired approver.
    assert.ok(src.includes('passkeys.rows.filter(c => isPairedApprover(devices.rows, c.deviceId)).length'));
  } finally { await w.close(); }
});
