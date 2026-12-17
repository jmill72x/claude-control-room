// bin/vapid-keygen's logic (lib/vapid-store.mjs) against a fake `security`: the key
// goes on stdin, never argv; an existing key is kept unless --replace; only exit 44
// means "absent"; the stored key is read back and checked; every call names the
// login Keychain's file; failures say so without the key. The real Keychain is never
// touched here: every `security` call goes through the injected `run`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { storeNewKey, keyExists, readStoredKey, keychainReadable, missingMeansNone, KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT, LOGIN_KEYCHAIN, NOT_FOUND } from '../lib/vapid-store.mjs';
import { vapidKeys, newVapidKeys } from '../lib/webpush.mjs';

// A keychain file that is there to read (an empty stand-in: only `security`'s fake reads
// it, and only keychainReadable opens it), so an exit 44 means "no item" (Ultron's 12-17
// B2). KC_GONE names one that is not there.
const KC_DIR = mkdtempSync(join(tmpdir(), 'ccr-kc-'));
const KC = join(KC_DIR, 'login.keychain-db');
writeFileSync(KC, '', { mode: 0o600 });
const KC_GONE = join(KC_DIR, 'gone.keychain-db');

// A fake `security`: `find` answers `findCode` (or 0/44 by whether it holds a key),
// a `-w` read prints what it holds (or `readBack`), `-i` stores the key from the line.
const fakeSecurity = ({ exists = false, addCode = 0, storesIt = true, findCode = null, readCode = null, readBack = null } = {}) => {
  const calls = [];
  let held = exists ? newVapidKeys().privateKey : null;
  const run = async (args, input = null, opts = {}) => {
    calls.push({ args, input, opts });
    if (args[0] === 'find-generic-password') {
      if (args.includes('-w')) {
        if (readCode !== null) return { code: readCode, stderr: '' };
        const v = readBack ?? held;
        return v ? { code: 0, stderr: '', stdout: `${v}\n` } : { code: NOT_FOUND, stderr: '' };
      }
      if (findCode !== null) return { code: findCode, stderr: '' };
      return { code: held ? 0 : NOT_FOUND, stderr: '' };
    }
    if (args[0] === '-i') {
      if (addCode === 0 && storesIt) held = / -w (\S+) /.exec(input)[1];
      return { code: addCode, stderr: '' };
    }
    return { code: 1, stderr: 'unexpected' };
  };
  return { run, calls, held: () => held };
};

test('the login Keychain is named by its file under the home folder', () => {
  assert.equal(LOGIN_KEYCHAIN, join(homedir(), 'Library', 'Keychains', 'login.keychain-db'));
  assert.equal(NOT_FOUND, 44);
});

test('a new key goes to security on stdin with the service, account and keychain; argv never holds it; only the public key comes back', async () => {
  const f = fakeSecurity();
  const r = await storeNewKey({ run: f.run, keychain: KC });
  assert.equal(r.ok, true, r.error);
  const add = f.calls.find(c => c.args[0] === '-i');
  assert.deepEqual(add.args, ['-i']);
  const m = /^add-generic-password -U -s (\S+) -a (\S+) -w ([A-Za-z0-9_-]{43}) (\S+)\n$/.exec(add.input);
  assert.ok(m, add.input.replace(/-w \S+/, '-w <key>'));
  assert.equal(m[1], KEYCHAIN_SERVICE);
  assert.equal(m[2], KEYCHAIN_ACCOUNT);
  assert.equal(m[4], KC, 'the keychain is named on the store');
  assert.equal(vapidKeys(m[3]).publicKey, r.publicKey, 'the stored key is the pair of the public key shown');
  for (const c of f.calls) assert.ok(!c.args.join(' ').includes(m[3]), 'never on argv');
  assert.ok(!JSON.stringify(r).includes(m[3]), 'never in the answer');
  const finds = f.calls.filter(c => c.args[0] === 'find-generic-password');
  for (const c of finds) {
    assert.equal(c.args.at(-1), KC, 'every lookup names the keychain');
    assert.deepEqual(c.args.slice(0, 5), ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', KEYCHAIN_ACCOUNT]);
  }
  assert.ok(!finds[0].args.includes('-w'), 'existence is checked without reading the key');
  const reads = finds.filter(c => c.args.includes('-w'));
  assert.equal(reads.length, 1, 'read back once after storing');
  assert.equal(reads[0].opts.capture, true, 'the read takes stdout into memory');
  assert.ok(f.calls.indexOf(reads[0]) > f.calls.indexOf(add), 'the read comes after the store');
});

test('the default keychain is the login Keychain file', async () => {
  const f = fakeSecurity();
  // The file check is faked here too: the real login Keychain is never opened by a test.
  const checked = [];
  assert.equal((await storeNewKey({ run: f.run, readable: async path => { checked.push(path); return true; } })).ok, true);
  assert.ok(f.calls.filter(c => c.args[0] === 'find-generic-password').every(c => c.args.at(-1) === LOGIN_KEYCHAIN));
  assert.ok(f.calls.find(c => c.args[0] === '-i').input.endsWith(` ${LOGIN_KEYCHAIN}\n`));
  assert.deepEqual(checked, [LOGIN_KEYCHAIN], 'the exit 44 of the first look is checked against the same file');
});

// ---- exit 44 with no keychain file to search (Ultron's 12-17 B2) ----

test('keychainReadable: true only for a regular file this process can open; a missing file, a folder, a FIFO or an unreadable file is false, and nothing hangs', async () => {
  assert.equal(await keychainReadable(KC), true);
  assert.equal(await keychainReadable(KC_GONE), false);
  const dir = join(KC_DIR, 'a-folder.keychain-db');
  mkdirSync(dir);
  assert.equal(await keychainReadable(dir), false);
  if (existsSync('/usr/bin/mkfifo')) {
    const fifo = join(KC_DIR, 'fifo.keychain-db');
    execFileSync('/usr/bin/mkfifo', ['-m', '600', fifo]);
    assert.equal(await keychainReadable(fifo), false, 'opened without waiting for a writer, and not a file');
  }
  if (process.getuid?.() !== 0) {
    const shut = join(KC_DIR, 'shut.keychain-db');
    writeFileSync(shut, '');
    chmodSync(shut, 0o000);
    assert.equal(await keychainReadable(shut), false);
  }
  // A failing open, or a stat that fails: false, and the handle is closed.
  assert.equal(await keychainReadable(KC, { openFile: async () => { throw Object.assign(new Error('x'), { code: 'EPERM' }); } }), false);
  let closed = 0;
  assert.equal(await keychainReadable(KC, { openFile: async () => ({ stat: async () => { throw new Error('x'); }, close: async () => { closed++; } }) }), false);
  assert.equal(closed, 1);
  // missingMeansNone: only a true answer; a check that throws or answers anything else is a no.
  assert.equal(await missingMeansNone(KC), true);
  assert.equal(await missingMeansNone(KC_GONE), false);
  assert.equal(await missingMeansNone(KC, async () => { throw new Error('x'); }), false);
  assert.equal(await missingMeansNone(KC, async () => 'yes'), false);
});

test('exit 44 with the keychain file missing or unreadable is a failure, not "no key": nothing is made or stored', async () => {
  for (const [keychain, readable] of [[KC_GONE, undefined], [KC, async () => false]]) {
    const opts = readable ? { readable } : {};
    await assert.rejects(keyExists({ run: fakeSecurity().run, keychain, ...opts }), /^Error: security could not look for the key \(exit 44: the keychain file is missing or can't be read\)$/);
    await assert.rejects(readStoredKey({ run: fakeSecurity().run, keychain, ...opts }), /^Error: security could not read the key \(exit 44: the keychain file is missing or can't be read\)$/);
    const f = fakeSecurity();
    let made = 0;
    const r = await storeNewKey({ run: f.run, keychain, ...opts, make: () => { made++; return newVapidKeys(); } });
    assert.deepEqual(r, { ok: false, error: 'security could not look for the key (exit 44: the keychain file is missing or can\'t be read); nothing was stored' });
    assert.equal(made, 0);
    assert.equal(f.calls.filter(c => c.args[0] === '-i').length, 0);
  }
  // The file is checked only after an exit 44: a found key never waits on it.
  let asked = 0;
  assert.equal(await keyExists({ run: fakeSecurity({ exists: true }).run, keychain: KC_GONE, readable: async () => { asked++; return false; } }), true);
  assert.equal(asked, 0);
});

test('a keychain path security -i could split, or a relative one, is refused before any call', async () => {
  for (const bad of ['/Users/a b/login.keychain-db', 'login.keychain-db', '/x/"y"', '/x\\y', '', null]) {
    const f = fakeSecurity();
    const r = await storeNewKey({ run: f.run, keychain: bad });
    assert.equal(r.ok, false, String(bad));
    assert.match(r.error, /keychain path/);
    assert.equal(f.calls.length, 0);
    await assert.rejects(readStoredKey({ run: f.run, keychain: bad }), /keychain path/);
  }
});

test('an existing key is kept unless --replace', async () => {
  const f = fakeSecurity({ exists: true });
  const r = await storeNewKey({ run: f.run, keychain: KC });
  assert.equal(r.ok, false);
  assert.match(r.error, /--replace/);
  assert.equal(f.calls.filter(c => c.args[0] === '-i').length, 0);
  const g = fakeSecurity({ exists: true });
  assert.equal((await storeNewKey({ run: g.run, replace: true, keychain: KC })).ok, true);
});

test('only exit 44 means absent: any other failure of the lookup stops before a key is made or stored', async () => {
  assert.equal(await keyExists({ run: fakeSecurity().run, keychain: KC }), false);
  assert.equal(await keyExists({ run: fakeSecurity({ exists: true }).run, keychain: KC }), true);
  for (const code of [1, 36, 45, 51, 127]) {
    const f = fakeSecurity({ findCode: code });
    await assert.rejects(keyExists({ run: f.run, keychain: KC }), new RegExp(`exit ${code}\\)`));
    let made = 0;
    const r = await storeNewKey({ run: f.run, keychain: KC, replace: true, make: () => { made++; return newVapidKeys(); } });
    assert.equal(r.ok, false);
    assert.equal(r.error, `security could not look for the key (exit ${code}); nothing was stored`);
    assert.equal(made, 0, 'no key made');
    assert.equal(f.calls.filter(c => c.args[0] === '-i').length, 0, 'nothing stored');
  }
});

test('a failed store, or one that left no item, is a failure without the key', async () => {
  const f = fakeSecurity({ addCode: 45 });
  const r = await storeNewKey({ run: f.run, keychain: KC });
  assert.deepEqual(r, { ok: false, error: 'security could not store the key (exit 45)' });
  const g = fakeSecurity({ storesIt: false });
  assert.match((await storeNewKey({ run: g.run, keychain: KC })).error, /not found in the Keychain after/);
});

test('the read-back must hold the new key: a different key, junk, or a failed read is a loud failure', async () => {
  const other = newVapidKeys().privateKey;
  const f = fakeSecurity({ readBack: other });
  const r = await storeNewKey({ run: f.run, keychain: KC });
  assert.equal(r.ok, false);
  assert.match(r.error, /^MISMATCH: the key read back from the Keychain is not the one just made/);
  assert.ok(!r.error.includes(other) && !r.error.includes(f.held()), 'no key in the error');
  assert.equal('publicKey' in r, false);
  const j = fakeSecurity({ readBack: 'not-a-key' });
  assert.match((await storeNewKey({ run: j.run, keychain: KC })).error, /^MISMATCH/);
  const e = fakeSecurity({ readCode: 51 });
  const er = await storeNewKey({ run: e.run, keychain: KC });
  assert.equal(er.ok, false);
  assert.match(er.error, /stored, but security then could not read the key \(exit 51\)/);
});

test('readStoredKey: the key trimmed, null on exit 44 or empty, an error on anything else', async () => {
  const priv = newVapidKeys().privateKey;
  const at = code => async () => ({ code, stderr: '', stdout: code === 0 ? ` ${priv}\n` : '' });
  assert.equal(await readStoredKey({ run: at(0), keychain: KC }), priv);
  assert.equal(await readStoredKey({ run: at(44), keychain: KC }), null);
  assert.equal(await readStoredKey({ run: async () => ({ code: 0, stderr: '', stdout: '\n' }), keychain: KC }), null);
  await assert.rejects(readStoredKey({ run: at(36), keychain: KC }), /could not read the key \(exit 36\)/);
});

test('bin/vapid-keygen refuses unknown arguments before touching anything', () => {
  const bin = fileURLToPath(new URL('../../bin/vapid-keygen', import.meta.url));
  const r = spawnSync(process.execPath, [bin, '--print'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage/);
});
