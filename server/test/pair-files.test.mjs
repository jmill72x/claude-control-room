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
import { mkdtemp, mkdir, readFile, writeFile, rm, chmod, stat, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { call } from './helpers/chat-env.mjs';
import { authenticator, direct, HOST, PAGE } from './helpers/passkey.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createDeviceStore, isDeviceRow, COOKIE_NAME, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { createStepUp, deviceEvent, isPasskeyRow, passkeyStartLine } from '../lib/stepup.mjs';
import { createMachineAsks, ASK_AFTER_NOTE_MS } from '../lib/machine-asks.mjs';
import { createAgentStop } from '../lib/agent-stop.mjs';
import { createChatRoutes, createAdminRouter } from '../lib/chat-routes.mjs';
import { createShortcutAdminRouter } from '../lib/shortcut-routes.mjs';
import { createShortcutKeys } from '../lib/shortcut-keys.mjs';
import { chatEventLine } from '../lib/chat-events.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';
import {
  readRows, readSeen, judgePairFiles, problemWords, closedWords, pageWords, pairStartLine, pairNtfyTitle, createPairGuard, codeOf,
  DEVICES_FILE, PASSKEYS_FILE, PAIR_FILES, SEEN_FILE, NOT_JUDGED, NOT_WRITTEN, PAGE_RETRY_MS, README_SECTION
} from '../lib/pair-files.mjs';

const LOGIN = 'owner@example.test';
const OWNER = { ...PAGE, 'tailscale-user-login': LOGIN };
const CHECK = fileURLToPath(new URL('../pair-files-check.mjs', import.meta.url));
const T0 = 1794380000000;
const UNTIL = `Until that is put right and the server restarted, this Mac approves no pairing code, sets no approver mark and confirms no Face ID passkey (README: "${README_SECTION}")`;
const mode = async p => (await stat(p)).mode & 0o777;
const there = async p => { try { await stat(p); return true; } catch { return false; } };

// ---- 1. reading one file ----

test('readRows: a list of rows is read; no file is absent; anything else that is there is broken, and why', async () => {
  const dir = await mkdtemp(join('/tmp', 'pf-'));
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
    try { assert.deepEqual(await readRows(p, isRow), { state: 'broken', why: 'unreadable', code: 'EACCES', rows: [] }); } finally { await chmod(p, 0o600); }
    await rm(p);
    await mkdir(p);
    assert.deepEqual(await readRows(p, isRow), { state: 'broken', why: 'unreadable', code: 'EISDIR', rows: [] });
    // Only "no such file" is absent, whatever else a read throws.
    const failing = code => readRows(p, isRow, { read: async () => { throw Object.assign(new Error(`/secret/path ${code}`), { code }); } });
    assert.deepEqual(await failing('ENOENT'), { state: 'absent', rows: [] });
    for (const [code, said] of [['EIO', 'EIO'], ['ENOTDIR', 'ENOTDIR'], ['ELOOP', 'ELOOP'], [undefined, 'error'], ['not a code', 'error'], [7, 'error']]) {
      assert.deepEqual(await failing(code), { state: 'broken', why: 'unreadable', code: said, rows: [] }, String(code));
    }
    assert.deepEqual([codeOf({ code: 'EACCES' }), codeOf({ code: 'eacces' }), codeOf(null), codeOf({ code: `E${'X'.repeat(40)}` })], ['EACCES', 'error', 'error', 'error']);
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

test('readSeen: the note names only the two files; none is no knowledge; one that is there and is no such map is broken', async () => {
  const dir = await mkdtemp(join('/tmp', 'pf-'));
  try {
    const p = join(dir, SEEN_FILE);
    assert.deepEqual(await readSeen(p), { state: 'absent', seen: {} });
    await writeFile(p, JSON.stringify({ 'devices.json': '2026-12-01T00:00:00.000Z', 'passkeys.json': '', 'other.json': 'x', extra: 1 }));
    assert.deepEqual(await readSeen(p), { state: 'read', seen: { 'devices.json': '2026-12-01T00:00:00.000Z' } });
    await writeFile(p, JSON.stringify({ 'devices.json': 1, 'passkeys.json': 'then' }));
    assert.deepEqual(await readSeen(p), { state: 'read', seen: { 'passkeys.json': 'then' } }, 'only a time written as text counts');
    await writeFile(p, '{}');
    assert.deepEqual(await readSeen(p), { state: 'read', seen: {} });
    for (const text of ['', '{', '[]', 'null', '"x"', '7']) {
      await writeFile(p, text);
      assert.deepEqual(await readSeen(p), { state: 'broken', code: 'error', seen: {} }, text);
    }
    await writeFile(p, '{}');
    await chmod(p, 0o000);
    try { assert.deepEqual(await readSeen(p), { state: 'broken', code: 'EACCES', seen: {} }); } finally { await chmod(p, 0o600); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// ---- 2. what a start concludes ----

const READ = { state: 'read' }, ABSENT = { state: 'absent' };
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
  assert.deepEqual(judged(READ, READ, BAD_NOTE), open, 'both read: the note is not needed');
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
  assert.equal(closedWords([lost]), `pairing is closed on this server: devices.json is gone, though it was there at an earlier start. ${UNTIL}`);
  assert.equal(closedWords([lost, locked]), `pairing is closed on this server: devices.json is gone, though it was there at an earlier start; passkeys.json could not be read (EACCES). ${UNTIL}`);
  assert.equal(README_SECTION, 'When a pairing file is lost or unreadable');
  // The page: one file each. With devices.json at fault no paired device is known.
  assert.equal(pageWords(lost), 'JarvisOS pairing is closed: devices.json is gone, though it was there at an earlier start. Until that is put right at the Mac and the server restarted, this Mac approves no pairing code, sets no approver mark and confirms no Face ID passkey, and no paired device is known: every page asks to pair, and none can. Nothing was changed on file. README: "When a pairing file is lost or unreadable".');
  assert.equal(pageWords(locked), 'JarvisOS pairing is closed: passkeys.json could not be read (EACCES). Until that is put right at the Mac and the server restarted, this Mac approves no pairing code, sets no approver mark and confirms no Face ID passkey. Nothing was changed on file. README: "When a pairing file is lost or unreadable".');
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
  const dir = await mkdtemp(join('/tmp', 'pg-'));
  const w = { dir, note: join(dir, SEEN_FILE), t: T0, logs: [], errors: [], pages: [], timers: [], pageAnswer: () => ({ sent: true }) };
  w.guard = (opts = {}) => createPairGuard({
    notePath: w.note, now: () => w.t, log: l => w.logs.push(l), logError: l => w.errors.push(l),
    page: async (words, title) => { w.pages.push([title, words]); return w.pageAnswer(); },
    setTimer: (fn, ms) => { w.timers.push({ fn, ms }); }, ...opts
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
    // Both read: nothing rests on the note, so it is written anew.
    assert.equal((await w.guard().judge(both(READ, READ))).closed, false);
    assert.deepEqual(Object.keys(await w.onFile()), PAIR_FILES);
    assert.deepEqual(w.errors, []);

    // The note can't be written: one line for the spell, with the code and no path, and
    // each later write of the file tries again.
    await rm(w.note);
    let fail = true, tries = 0;
    const real = w.guard({ write: async (path, seen) => { tries++; if (fail) throw Object.assign(new Error(`EACCES: ${path}`), { code: 'EACCES' }); await writeFile(path, JSON.stringify(seen)); } });
    assert.equal((await real.judge(both(READ, ABSENT))).closed, false, 'the judgement does not rest on the write');
    assert.deepEqual(w.errors, ['pairing: the note that devices.json is there could not be kept (EACCES); a start that finds it gone while that lasts would take this for a new install']);
    await real.seen(DEVICES_FILE);
    await real.seen(DEVICES_FILE);
    assert.equal(tries, 3);
    assert.equal(w.errors.length, 1, 'said once');
    fail = false;
    await real.seen(DEVICES_FILE);
    assert.deepEqual(Object.keys(await w.onFile()), [DEVICES_FILE]);
    await real.seen(DEVICES_FILE);
    assert.equal(tries, 4, 'kept: no more writes');
    // A new spell is said again, by the same guard and by a new one, and of two files in one line.
    fail = true;
    await real.seen(PASSKEYS_FILE);
    await real.seen(PASSKEYS_FILE);
    assert.deepEqual(w.errors.slice(1), ['pairing: the note that passkeys.json is there could not be kept (EACCES); a start that finds it gone while that lasts would take this for a new install']);
    assert.deepEqual(Object.keys(await w.onFile()), [DEVICES_FILE], 'what was noted stays');
    await rm(w.note);
    const two = w.guard({ write: async () => { throw new Error('no code'); } });
    await two.judge(both(READ, READ));
    assert.equal(w.errors.at(-1), 'pairing: the note that devices.json and passkeys.json are there could not be kept (error); a start that finds one gone while that lasts would take this for a new install');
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
  const dir = await mkdtemp(join('/tmp', 'pd-'));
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
    await chmod(path, 0o000);
    try {
      const locked = make();
      await locked.load();
      assert.deepEqual(locked.fileState(), { state: 'broken', why: 'unreadable', code: 'EACCES' });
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
  const dir = await mkdtemp(join('/tmp', 'pk-'));
  try {
    const path = join(dir, 'passkeys.json');
    const origin = `https://${HOST}`;
    const PHONE = { id: '1111aaaa2222bbbb', name: 'iPhone' };
    let shut = null, saved = 0;
    const make = () => createStepUp({ path, now: () => T0, closed: () => shut, onSaved: () => { saved++; } });
    const setUp = (store, dev, auth) => { const o = store.registerOptions(dev, origin); assert.equal(o.ok, true, o.error); return store.register(dev, auth.create({ challenge: o.options.challenge }), origin); };
    const one = make();
    assert.deepEqual(one.fileState(), { state: 'absent' });
    await one.load();
    assert.deepEqual(one.fileState(), { state: 'absent' });
    const auth = authenticator();
    const made = setUp(one, PHONE, auth);
    assert.equal((await one.confirm(made.code, { name: 'iPhone', isApprover: () => true })).ok, true);
    assert.equal(saved, 1);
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
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// ---- 5. a whole start, as server.mjs wires it ----

// One install: a data folder with the two files, and a state folder with the note,
// as far apart as the real ones are. `boot` is one start of the server over them.
async function install() {
  const root = await mkdtemp(join('/tmp', 'pi-'));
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
  const guard = createPairGuard({ notePath: w.note, now, log: l => b.logs.push(l), logError: l => b.errors.push(l), page: async (words, title) => { b.pages.push([title, words]); return { sent: true }; }, setTimer: () => {} });
  const stepUp = createStepUp({ path: w.keys, now, onEvent, closed: guard.closed, onSaved: () => guard.seen(PASSKEYS_FILE) });
  const devices = createDeviceStore({ path: w.devices, now, closed: guard.closed, onSaved: () => guard.seen(DEVICES_FILE), onEvent: e => { onEvent(e); deviceEvent(stepUp, e)?.catch(() => {}); } });
  await devices.load();
  b.loaded = await stepUp.load({ isApprover: id => devices.list().some(d => d.id === id && !d.revokedAt && d.approver === true), devicesRead: devices.wasRead() });
  b.verdict = await guard.judge({ [DEVICES_FILE]: devices.fileState(), [PASSKEYS_FILE]: stepUp.fileState() });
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
  b.flush = () => stepUp.forget('nobody');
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
    ['/admin/shortcut/code', { name: 'Phone' }]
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
    assert.deepEqual(Object.keys(JSON.parse(await readFile(w.note, 'utf8'))), PAIR_FILES, 'each file noted as it was first written');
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

test('the README\'s break-glass still works under the guard: rows marked revoked and passkey rows removed by hand leave both files readable, and the Mac has its first-device reach back', async () => {
  const w = await install();
  try {
    const phone = await firstInstall(await boot(w));
    const rows = JSON.parse(await readFile(w.devices, 'utf8')).map(d => ({ ...d, revokedAt: T0, approver: false, push: null }));
    await writeFile(w.devices, JSON.stringify(rows), { mode: 0o600 });
    await writeFile(w.keys, '[]', { mode: 0o600 });
    const b = await boot(w);
    assert.equal(b.verdict.closed, false);
    assert.equal(b.startLine, 'pairing: 0 devices paired, so the admin socket approves the first pairing code; no approver has Face ID, so the approver mark is set from the admin socket and a Shortcut code is refused there');
    assert.equal((await b.page('/api/chat/status', phone.cookie, undefined, 'GET')).status, 401);
    const next = await firstInstall(b);
    assert.deepEqual(b.asks.holders(), [{ id: next.id, name: 'iPhone' }]);
    assert.deepEqual(b.pages, []);
  } finally { await w.close(); }
});

// ---- 6. the wiring, and the check before a restart ----

test('server.mjs: one guard for both stores, its note beside the sockets, judged after both files are read and before anything is asked or served', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.match(src, /import \{ createPairGuard, pairStartLine, DEVICES_FILE, PASSKEYS_FILE, SEEN_FILE \} from '\.\/lib\/pair-files\.mjs';/);
  assert.match(src, /const pairGuard = createPairGuard\(\{\n\s*notePath: join\(stateDir, SEEN_FILE\),\n\s*page: async \(message, ntfyTitle\) => sendAlert\(\{ topic: await getTopic\(\), title: 'JarvisOS', message, ntfyTitle, priority: 'high' \}\)\n\s*\}\);/);
  assert.match(src, /const stepUp = createStepUp\(\{ path: join\(chatDir, PASSKEYS_FILE\), onEvent: event => chatEvents\(event\), closed: pairGuard\.closed, onSaved: \(\) => pairGuard\.seen\(PASSKEYS_FILE\) \}\);/);
  assert.match(src, /const chatDevices = createDeviceStore\(\{\n\s*path: join\(chatDir, DEVICES_FILE\),\n\s*closed: pairGuard\.closed,\n\s*onSaved: \(\) => pairGuard\.seen\(DEVICES_FILE\),/);
  assert.match(src, /await pairGuard\.judge\(\{ \[DEVICES_FILE\]: chatDevices\.fileState\(\), \[PASSKEYS_FILE\]: stepUp\.fileState\(\) \}\);/);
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
  assert.equal(routes.split('closedCheck();').length, 4, 'the code, the mark and the passkey');
});

test('pair-files-check.mjs says what the next start would conclude, with the stores\' own checks, and writes nothing', async () => {
  const w = await install();
  try {
    const run = (...extra) => spawnSync(process.execPath, [CHECK, '--data', w.data, '--state', w.state, ...extra], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: w.root } });
    const listing = async () => [(await readdir(w.data)).sort(), (await readdir(w.state)).sort()];
    // A new install.
    let r = run();
    assert.deepEqual([r.status, r.stderr], [0, '']);
    assert.equal(r.stdout, 'devices.json: not there\npasskeys.json: not there\npair-files-seen.json: not there (nothing is noted as having been there)\nthe next start: pairing open\n');
    assert.deepEqual(await listing(), [[], []], 'it wrote nothing');
    const phone = await firstInstall(await boot(w));
    await w.boots.at(-1).guard.seen(PASSKEYS_FILE);
    const before = await listing();
    r = run();
    assert.deepEqual([r.status, r.stdout], [0, 'devices.json: read\npasskeys.json: read\npair-files-seen.json: notes devices.json and passkeys.json\nthe next start: pairing open\n']);
    assert.ok(!r.stdout.includes(phone.id) && !r.stdout.includes('iPhone'), 'never a device');
    // Closed, each way, in the words the start would use.
    await writeFile(w.devices, '[]', { mode: 0o600 });
    await rm(w.keys);
    r = run();
    assert.deepEqual([r.status, r.stderr], [1, '']);
    assert.equal(r.stdout, 'devices.json: there, and not the list this server writes\npasskeys.json: not there\npair-files-seen.json: notes devices.json and passkeys.json\nthe next start: pairing CLOSED: devices.json is not the list this server writes; passkeys.json is gone, though it was there at an earlier start (README: "When a pairing file is lost or unreadable")\n');
    await chmod(w.devices, 0o000);
    try { assert.match(run().stdout, /^devices\.json: there, and could not be read \(EACCES\)\n/); } finally { await chmod(w.devices, 0o600); }
    await writeFile(w.note, '[', { mode: 0o600 });
    r = run();
    assert.equal(r.status, 1);
    assert.match(r.stdout, /\npair-files-seen\.json: there, and could not be read \(error\)\nthe next start: pairing CLOSED: devices\.json is not the list this server writes; passkeys\.json is not there, and the note of which files were there before \(pair-files-seen\.json\) could not be read \(error\) /);
    await writeFile(w.note, '{}', { mode: 0o600 });
    assert.match(run().stdout, /\npair-files-seen\.json: notes neither file\n/);
    assert.deepEqual((await listing())[1], before[1], 'the state folder holds what it held');
    assert.deepEqual((await listing())[0], before[0].filter(f => f !== PASSKEYS_FILE), 'and the data folder what the test left in it');
    // Usage.
    for (const bad of [['--data'], ['--other', 'x'], ['x']]) {
      const u = spawnSync(process.execPath, [CHECK, ...bad], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: w.root } });
      assert.deepEqual([u.status, u.stdout, u.stderr], [2, '', 'usage: node server/pair-files-check.mjs [--data <folder>] [--state <folder>]\n'], bad.join(' '));
    }
    // Its defaults are the server's own two folders, by this file's place and HOME.
    const src = await readFile(CHECK, 'utf8');
    assert.match(src, /'--data': join\(dirname\(fileURLToPath\(import\.meta\.url\)\), 'data', 'chat'\), '--state': join\(homedir\(\), '\.local', 'state', 'jarvis-os'\)/);
    assert.ok(!/writeFile|rename|unlink|mkdir/.test(src.split('\n').filter(l => !l.startsWith('//')).join('\n')), 'it has no way to write');
  } finally { await w.close(); }
});
