// A device is found by its id first, and by its name only when no active device has
// that id; a new pairing can't be named like an id (Ultron's 12-11 L3, board 0fa88ee3).
// Ultron's 12-11 lows on 94e2b80 (board ee05add0): a name with a hidden character, or one
// that is id-shaped only once NFKC folds it, is refused too, and chat-pair shows a hidden
// character in a name as its code. Every character below is built from its code point:
// typed into the source, nobody could see it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shortTmp } from './helpers/temp.mjs';
import { fileURLToPath } from 'node:url';
import { createDeviceStore, PAIR_COOKIE_NAME, ID_SHAPED, ID_SHAPED_WORDS, hiddenNameWords, idShaped, folded } from '../lib/chat-devices.mjs';
import { createAdminRouter } from '../lib/chat-routes.mjs';

const cp = (...c) => String.fromCodePoint(...c);
const BIN = fileURLToPath(new URL('../../bin/chat-pair', import.meta.url));

async function store(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dev-ids-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const path = join(dir, 'devices.json');
  const clock = { t: Date.UTC(2026, 11, 11, 12) };
  const events = [];
  const make = () => createDeviceStore({ path, now: () => clock.t, onEvent: e => events.push(e), readPause: async () => {} });
  const s = { path, clock, events, devices: make(), make };
  await s.devices.load();
  // Paired through the store's own three steps; answers the new device's id.
  s.pair = async name => {
    const st = await s.devices.start(name);
    assert.equal(st.ok, true, st.error);
    assert.equal((await s.devices.approve(st.code)).ok, true);
    const got = await s.devices.status(`${PAIR_COOKIE_NAME}=${st.pairToken}`);
    assert.equal(got.state, 'paired');
    clock.t += 1000;
    return got.device.id;
  };
  return s;
}

test('a pairing named like a device id is refused at its start, in either case and with spaces around; near misses pass', async t => {
  const s = await store(t);
  for (const name of ['0123456789abcdef', '0123456789ABCDEF', '  a1b2c3d4e5f60718  ', 'ffffffffffffffff']) {
    const r = await s.devices.start(name);
    assert.deepEqual([r.ok, r.status, r.error], [false, 400, ID_SHAPED_WORDS], name);
  }
  // Nothing is pending after a refusal: the next good name starts at once.
  for (const name of ['0123456789abcde', '0123456789abcdef0', '0123456789abcdeg', 'iPad abcdef0123456789', 'iPhone']) {
    assert.equal(ID_SHAPED.test(name.trim()), false, name);
  }
  const ok = await s.devices.start('0123456789abcdef0');
  assert.equal(ok.ok, true, ok.error);
  assert.equal(ok.name, '0123456789abcdef0');
});

test('find and the approver mark take the id first: a row on file named like another device\'s id never stands in for it', async t => {
  const s = await store(t);
  const a = await s.pair('Mac');
  const b = await s.pair('iPhone');
  const c = await s.pair('iPad');
  // A row from before the start's rule, named by hand like b's id.
  const rows = JSON.parse(await readFile(s.path, 'utf8'));
  rows.find(d => d.id === a).name = b;
  await writeFile(s.path, JSON.stringify(rows));
  s.devices = s.make();
  await s.devices.load();
  // b's id finds b, not a (whose name it is).
  assert.deepEqual(s.devices.find(b), { ok: true, device: { id: b, name: 'iPhone', approver: false } });
  const on = await s.devices.setApprover(b, true);
  assert.equal(on.ok, true, on.error);
  const marked = s.devices.list().filter(d => d.approver).map(d => d.id);
  assert.deepEqual(marked, [b]);
  // A name that is no id still finds its device; an id still finds its own.
  assert.deepEqual(s.devices.find('iPad').device?.id, c);
  assert.deepEqual(s.devices.find(a).device?.id, a);
  // Once b is revoked, its id is no active device's: the name then finds a, as a name.
  assert.equal((await s.devices.revoke(b)).ok, true);
  assert.equal(s.devices.find(b).device?.id, a);
  // Not a string, or nothing: no device.
  for (const which of [undefined, null, 7, '']) assert.equal(s.devices.find(which).ok, false);
});

test('two active devices with one name: the name is ambiguous, and each id still finds its own', async t => {
  const s = await store(t);
  const a = await s.pair('Phone');
  const b = await s.pair('Phone');
  assert.deepEqual([s.devices.find('Phone').ok, s.devices.find('Phone').status], [false, 409]);
  assert.equal(s.devices.find(a).device.id, a);
  assert.equal(s.devices.find(b).device.id, b);
});

test('a pairing whose name holds a hidden character is refused at its start, and the words name it; nothing is left pending', async t => {
  const s = await store(t);
  const ID = '0123456789abcdef';
  const cases = [
    [`${ID}${cp(0x200b)}`, 0x200b], // zero-width space after an id: the bypass Ultron found
    [`0123${cp(0x2060)}456789abcdef`, 0x2060], // word joiner inside one
    [`iPad${cp(0x200d)}`, 0x200d], // zero-width joiner
    [`iPad ${cp(0xad)}x`, 0xad], // soft hyphen
    [`${ID}${cp(0x2800)}`, 0x2800], // braille blank (the cards' wider set)
    [`iPad ${cp(0x3164)}`, 0x3164], // Hangul filler
    [`iPad ${cp(0xe000)}`, 0xe000], // private use
    [`iPad ${cp(0xe0041)}`, 0xe0041], // a tag character
    [`iPad ${cp(0x2764, 0xfe0f)}`, 0xfe0f] // known cost: an emoji's variation selector
  ];
  for (const [name, c] of cases) {
    const r = await s.devices.start(name);
    assert.deepEqual([r.ok, r.status, r.error], [false, 400, hiddenNameWords(c)], c.toString(16));
  }
  assert.equal(hiddenNameWords(0x200b), 'name must not hold a character that shows as nothing or as something else (⟦U+200B⟧); type the name again without it');
  // Controls, direction marks and what JavaScript counts as a space (the byte-order mark
  // among them) are still made spaces (cleanName), as before, not refused; a plain emoji
  // and accents pass.
  for (const [name, clean] of [[`Home${cp(9)}iPad`, 'Home iPad'], [`iPad${cp(0x202e)}x`, 'iPad x'], [`iPad${cp(0xfeff)}x`, 'iPad x'], [`${'0123456789abcdef'}${cp(0xfeff)}x`, '0123456789abcdef x'], [`iPad ${cp(0x1f600)}`, `iPad ${cp(0x1f600)}`], [`Ren${cp(0xe9)}e's iPad`, `Ren${cp(0xe9)}e's iPad`]]) {
    const r = await s.devices.start(name);
    assert.equal(r.ok, true, `${JSON.stringify(name)}: ${r.error}`);
    assert.equal(r.name, clean);
    s.clock.t += 11 * 60e3; // past the pending code's 10 minutes, so the next start is not refused as pending
  }
});

test('a pairing whose name is id-shaped once NFKC folds it (full-width digits and letters) is refused too', async t => {
  const s = await store(t);
  // U+FF10-FF19 are the full-width digits, U+FF41-FF46 the full-width a-f, U+FF21-FF26 A-F.
  const wide = [...'0123456789abcdef'].map(ch => cp(/\d/.test(ch) ? 0xff10 + Number(ch) : 0xff41 + ch.charCodeAt(0) - 97)).join('');
  const mixed = `0123456789abcde${cp(0xff26)}`;
  for (const name of [wide, mixed, ` ${wide} `]) {
    assert.equal(ID_SHAPED.test(name.trim()), false, 'not id-shaped as typed');
    assert.equal(idShaped(name.trim()), true);
    const r = await s.devices.start(name);
    assert.deepEqual([r.ok, r.status, r.error], [false, 400, ID_SHAPED_WORDS]);
  }
  // A full-width name that folds to something else passes.
  const ok = await s.devices.start(`${cp(0xff29)}${cp(0xff30)}${cp(0xff41)}${cp(0xff44)}`);
  assert.equal(ok.ok, true, ok.error);
});

test('lookalikes NFKC keeps apart, and an id with a combining mark, are refused: no name of exactly 16 letters, digits or symbols', async t => {
  // Ultron's 12-11 low on be51bdc (board 334dbd97): each of these got past as an id-shaped name.
  const s = await store(t);
  const ID = '0123456789abcdef';
  const cases = [
    `0123456789${cp(0x430)}bcdef`, // Cyrillic a in place of the Latin one
    `${ID}${cp(0x345)}`, // a combining mark after an id
    `${ID}${cp(0x338)}`,
    `0123456789a${cp(0x338)}bcdef`, // one inside it
    `${cp(0x3b1, 0x3b2, 0x3b3, 0x3b4)}0123456789ab`, // Greek letters: any script counts
    `0123456789${cp(0xff41)}bcde${cp(0x301)}f`, // full-width and a mark together
    'abcdefghijklmnop' // the known cost: one 16-letter word, no space
  ];
  for (const name of cases) {
    assert.equal(idShaped(name), true, JSON.stringify(name));
    const r = await s.devices.start(name);
    assert.deepEqual([r.ok, r.status, r.error], [false, 400, ID_SHAPED_WORDS], JSON.stringify(name));
  }
  assert.equal(ID_SHAPED_WORDS, 'name must not look like a device id (16 letters, digits or symbols with no space); add a word to it');
  assert.equal(folded(`a${cp(0x338)}${cp(0xff41)}  b`), 'aa b');
  // What the page offers and names people give: a space, an apostrophe, fewer or more
  // letters, or a hyphen, and each one passes.
  const fine = ['iPhone', 'iPad', 'Mac', 'This device', `Sam${cp(0x2019)}s iPad`, "Sam's iPad", 'abcdefghijklmno', 'abcdefghijklmnopq', 'abcdefgh-ijklmnop', '0123456789 abcdef', `0123456789${cp(0x430)}bcde`, `Ren${cp(0xe9)}e${cp(0x2019)}s MacBook Pro`];
  for (const name of fine) {
    assert.equal(idShaped(name), false, JSON.stringify(name));
    const r = await s.devices.start(name);
    assert.equal(r.ok, true, `${JSON.stringify(name)}: ${r.error}`);
    s.clock.t += 11 * 60e3; // past the pending code's 10 minutes
  }
});

test('symbol lookalikes count too: an id with the music flat for b or the partial sign for d is refused', async t => {
  // Ultron's 12-11 low on 91a71c3 (board 70cb9658): U+266D (a symbol, So) reads as b and
  // U+2202 (Sm) as d, and neither is a letter, so the 16-letters-or-digits test let them by.
  const s = await store(t);
  const cases = [
    `0123456789a${cp(0x266d)}cdef`,
    `0123456789abc${cp(0x2202)}ef`,
    `0123456789a${cp(0x266d)}c${cp(0x2202)}ef`,
    `${cp(0x2202)}${cp(0x266d)}0123456789abcd`,
    `0123456789abcde${cp(0x20ac)}`, // a currency sign (Sc)
    `0123456789abcde${cp(0x2c2)}` // a modifier symbol (Sk)
  ];
  for (const name of cases) {
    assert.equal(ID_SHAPED.test(name), false, 'not id-shaped as typed');
    assert.equal(idShaped(name), true, JSON.stringify(name));
    const r = await s.devices.start(name);
    assert.deepEqual([r.ok, r.status, r.error], [false, 400, ID_SHAPED_WORDS], JSON.stringify(name));
  }
  // With a space, one fewer or one more, or a hyphen (punctuation, not a symbol), it passes.
  const fine = [`0123456789a${cp(0x266d)}c def`, `0123456789a${cp(0x266d)}cde`, `0123456789a${cp(0x266d)}cdef0`, `01234567-89a${cp(0x266d)}cdef`, `iPad ${cp(0x266d)}`];
  for (const name of fine) {
    assert.equal(idShaped(name), false, JSON.stringify(name));
    const r = await s.devices.start(name);
    assert.equal(r.ok, true, `${JSON.stringify(name)}: ${r.error}`);
    s.clock.t += 11 * 60e3; // past the pending code's 10 minutes
  }
});

test('chat-pair --devices shows a hidden character in a name on file as its code; the id column is the plain id', async t => {
  // A short folder of the test's own: a socket's path must fit in 104 bytes.
  const dir = await mkdtemp(join(shortTmp(), 'dni-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const path = join(dir, 'devices.json');
  const T = Date.UTC(2026, 11, 11, 12);
  const make = () => createDeviceStore({ path, now: () => T, readPause: async () => {} });
  let devices = make();
  await devices.load();
  const ids = [];
  for (const name of ['iPad', 'iPhone']) {
    const st = await devices.start(name);
    assert.equal((await devices.approve(st.code)).ok, true);
    ids.push((await devices.status(`${PAIR_COOKIE_NAME}=${st.pairToken}`)).device.id);
  }
  const [a, b] = ids;
  // Rows from before the start's check, edited by hand: a's name is b's id with a
  // zero-width space after it; b's holds a tab, a word joiner and a no-break space.
  const rows = JSON.parse(await readFile(path, 'utf8'));
  rows.find(d => d.id === a).name = `${b}${cp(0x200b)}`;
  rows.find(d => d.id === b).name = `i${cp(9)}Ph${cp(0x2060)}one${cp(0xa0)}`;
  await writeFile(path, JSON.stringify(rows));
  devices = make();
  await devices.load();
  const sock = join(dir, 'a.sock');
  const router = createAdminRouter({ devices });
  const srv = createServer((req, res) => router(req, res));
  await new Promise(r => srv.listen(sock, r));
  t.after(() => new Promise(r => { srv.closeAllConnections(); srv.close(r); }));
  const r = await new Promise(resolve => {
    const child = spawn(process.execPath, [BIN, '--devices'], { env: { PATH: process.env.PATH, HOME: dir, JARVIS_OS_ADMIN_SOCKET: sock }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', c => { out += c; });
    child.stderr.on('data', c => { err += c; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 10e3);
    child.on('exit', code => { clearTimeout(timer); resolve({ code, out, err }); });
  });
  assert.equal(r.code, 0, r.err);
  const iso = new Date(T).toISOString();
  assert.deepEqual(r.out.split('\n'), [
    `${a}  ${b}⟦U+200B⟧  paired ${iso}  seen ${iso}`,
    `${b}  i⟦U+0009⟧Ph⟦U+2060⟧one⟦U+00A0⟧  paired ${iso}  seen ${iso}`,
    ''
  ]);
  // The help says which column to copy.
  const src = await readFile(BIN, 'utf8');
  assert.match(src, /Each line starts\n\/\/ +with the device's id: to name a device\n\/\/ +to `approver`, copy that first column,\n\/\/ +never the name/);
});
