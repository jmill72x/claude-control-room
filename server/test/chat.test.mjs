// The chat (jarvis-os-chat-spec.md, C2): the store, the devices and pairing, the
// channel's Unix-socket API, the page's TCP routes, SSE replay, verdicts and
// status, run against real servers on a temp socket and a loopback port. Every
// name, id and message here is invented; nothing touches :8322 or data/.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, readFile, readdir, stat, utimes, rm, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createChatStore, newMessageId, sniffType, isMessageId, publicMessage,
  PERMISSION_TTL_MS, PREVIEW_TTL_MS, EDIT_WINDOW_MS, ATTACHMENT_TTL_MS
} from '../lib/chat-store.mjs';
import { createDeviceStore, readCookie, cookieHeader, newCode, cleanName, COOKIE_NAME, PAIR_COOKIE_NAME, DEVICES_MAX } from '../lib/chat-devices.mjs';
import { createSocketRouter, inboundEvent, HEARTBEAT_FRESH_MS, SESSION_HEADER } from '../lib/chat-socket.mjs';
import { createChatRoutes, createAdminRouter, readChatConfig, chatState, dispositionFor, SLOW_AFTER_MS } from '../lib/chat-routes.mjs';
import { secretShapes } from '../lib/secret-shape.mjs';
import { createApprovals, shownHash } from '../lib/approvals.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n%\xe2\xe3\n', 'latin1'), Buffer.alloc(64, 0x20)]);

// ---- the store ----

test('ids, sniffing and the public shape', () => {
  const id = newMessageId(1794380000000);
  assert.ok(isMessageId(id), id);
  assert.notEqual(newMessageId(1794380000000), id);
  assert.equal(sniffType(PNG), 'image/png');
  assert.equal(sniffType(JPEG), 'image/jpeg');
  assert.equal(sniffType(Buffer.from('RIFF....WEBPVP8 ')), 'image/webp');
  assert.equal(sniffType(Buffer.from('%PDF-1.4 hello world')), 'application/pdf');
  assert.equal(sniffType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(sniffType(Buffer.from('hi')), null);
  const m = { seq: 1, id, at: 1, from: 'jeff', kind: 'chat', text: 'hi', clientId: 'c1', attachments: [{ id: 'a'.repeat(32), name: 'x.png', type: 'image/png', bytes: 3, sha256: 'h' }] };
  const p = publicMessage(m);
  assert.ok(!('clientId' in p));
  assert.ok(!('sha256' in p.attachments[0]));
  assert.equal(p.replyTo, null);
});

test('messages get seqs and persist whole; a reload continues the seq and keeps the epoch; a new dir gets a new one', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-'));
  try {
    const clock = { t: 1794380000000 };
    const store = createChatStore({ dir, now: () => clock.t });
    const first = await store.load();
    assert.deepEqual(first, { messages: 0, seq: 0, epoch: store.epoch, deliveredSeq: 0, permissionsOnFile: 0 });
    assert.match(store.epoch, /^[a-f0-9]{16}$/);
    const a = await store.append({ from: 'jeff', kind: 'chat', text: 'hello', device: 'phone', clientId: 'c1' });
    clock.t += 1000;
    const b = await store.append({ from: 'jarvis', kind: 'chat', text: 'hi', replyTo: a.id, clientId: 'r1' });
    assert.equal(a.seq, 1);
    assert.equal(b.seq, 2);
    assert.equal(b.replyTo, a.id);
    assert.equal(await store.append({ from: 'jeff', kind: 'chat', text: 'again', clientId: 'c1' }), a, 'a repeated clientId is the same message');
    const files = (await readdir(dir)).filter(n => n.startsWith('messages-'));
    assert.equal(files.length, 1);
    assert.equal((await stat(join(dir, files[0]))).mode & 0o777, 0o600);
    assert.equal((await stat(join(dir, 'cursor.json'))).mode & 0o777, 0o600);
    // The folders are 0700 after a load even when something left them looser.
    await chmod(dir, 0o755);
    await chmod(join(dir, 'files'), 0o755);

    const again = createChatStore({ dir, now: () => clock.t });
    const loaded = await again.load();
    assert.equal((await stat(dir)).mode & 0o777, 0o700, 'the chat folder is tightened on load');
    assert.equal((await stat(join(dir, 'files'))).mode & 0o777, 0o700, 'and the files folder');
    assert.equal(loaded.messages, 2);
    assert.equal(loaded.seq, 2);
    assert.equal(again.epoch, store.epoch, 'the epoch lives with the store');
    const c = await again.append({ from: 'jeff', kind: 'chat', text: 'more', clientId: 'c2' });
    assert.equal(c.seq, 3, 'never reused');
    assert.equal(again.byClientId('c1').id, a.id, 'clientIds are known after a reload');

    const other = createChatStore({ dir: join(dir, 'fresh'), now: () => clock.t });
    await other.load();
    assert.notEqual(other.epoch, store.epoch);
    await assert.rejects(store.append({ from: 'nobody', text: 'x' }), /from/);
    await assert.rejects(store.append({ from: 'jeff', text: 'x'.repeat(32001) }), /32000/);
    await assert.rejects(store.append({ from: 'jeff', text: 'x', clientId: 'bad id!' }), /clientId/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("an edit changes only the lead's own chat message within 24 hours, and survives a reload", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-'));
  try {
    const clock = { t: 1794380000000 };
    const store = createChatStore({ dir, now: () => clock.t });
    await store.load();
    const j = await store.append({ from: 'jeff', text: 'q', clientId: 'c1' });
    const r = await store.append({ from: 'jarvis', text: 'a', clientId: 'r1' });
    assert.equal((await store.edit(j.id, 'x')).status, 403);
    assert.equal((await store.edit('m_nothere1', 'x')).status, 404);
    assert.equal((await store.edit(r.id, 'y'.repeat(32001))).status, 400);
    clock.t += 1000;
    const ok = await store.edit(r.id, 'a, corrected');
    assert.equal(ok.ok, true);
    assert.equal(ok.message.editedAt, clock.t);
    clock.t += EDIT_WINDOW_MS;
    assert.equal((await store.edit(r.id, 'too late')).status, 403);
    const again = createChatStore({ dir, now: () => clock.t });
    await again.load();
    assert.equal(again.get(r.id).text, 'a, corrected');
    assert.equal(again.get(r.id).editedAt, ok.message.editedAt);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('listing after a seq or before an id, the unanswered rule, and the delivery cursor', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-'));
  try {
    const clock = { t: 1794380000000 };
    const store = createChatStore({ dir, now: () => clock.t });
    await store.load();
    const ids = [];
    for (let i = 1; i <= 5; i++) { ids.push((await store.append({ from: 'jeff', text: `q${i}`, clientId: `c${i}`, state: 'queued' })).id); clock.t += 1000; }
    assert.deepEqual(store.list({ after: 3 }).map(m => m.seq), [4, 5]);
    assert.deepEqual(store.list({ after: 0, limit: 2 }).map(m => m.seq), [1, 2]);
    assert.deepEqual(store.list({ before: ids[3], limit: 2 }).map(m => m.seq), [2, 3]);
    assert.deepEqual(store.list({ before: 'm_unknown1', limit: 2 }).map(m => m.seq), [4, 5], 'an unknown id reads as the end');
    assert.equal(store.list({ after: 0, limit: 500 }).length, 5, 'capped at 100 per page');
    // Unanswered: everything of the owner's after the lead's last message.
    assert.deepEqual(store.unanswered().map(m => m.text), ['q1', 'q2', 'q3', 'q4', 'q5']);
    await store.append({ from: 'jarvis', text: 'a', clientId: 'r1' });
    assert.deepEqual(store.unanswered(), []);
    await store.append({ from: 'jeff', text: 'q6', clientId: 'c6' });
    assert.deepEqual(store.unanswered().map(m => m.text), ['q6']);
    await store.openPermission({ requestId: 'abcde', tool: 'Read', description: 'An invented card', inputPreview: '{}' });
    assert.deepEqual(store.unanswered().map(m => m.text), ['q6'], 'an approval card is no answer');
    for (let i = 7; i <= 20; i++) await store.append({ from: 'jeff', text: `q${i}`, clientId: `c${i}` });
    assert.equal(store.unanswered().length, 15, 'all of them: the catch-up\'s cut to the channel\'s room is lib/chat-catchup.mjs');
    await store.append({ from: 'jeff', text: 'x'.repeat(9000), clientId: 'big' });
    assert.deepEqual(store.unanswered().map(m => m.clientId).slice(-2), ['c20', 'big'], 'a big one too, newest last');
    clock.t += DAY + 1;
    assert.deepEqual(store.unanswered(), [], 'nothing within 24 hours');
    // The cursor: forward only, never past the last seq, and queued messages up to it become delivered.
    assert.equal(store.deliveredSeq, 0);
    assert.equal(await store.ack(3), 3);
    assert.equal(await store.ack(2), 3, 'never back');
    assert.equal(await store.ack(999), 3, 'never past what exists');
    assert.deepEqual(store.list({ after: 0, limit: 5 }).map(m => m.state), ['delivered', 'delivered', 'delivered', 'queued', 'queued']);
    const again = createChatStore({ dir, now: () => clock.t });
    await again.load();
    assert.equal(again.deliveredSeq, 3);
    assert.equal(again.get(ids[0]).state, 'delivered', 'the state change is on file');
    assert.equal(again.lastJarvisAt() > 0, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('permissions: opened as a message, first answer wins, expiry at 10 minutes, the preview stripped after 24 hours', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-'));
  try {
    const clock = { t: 1794380000000 };
    const store = createChatStore({ dir, now: () => clock.t });
    await store.load();
    const events = [];
    store.subscribe(e => events.push(e.type));
    const p = await store.openPermission({ requestId: 'ABCDE', tool: 'Bash', description: 'run the tests', inputPreview: 'npm test' });
    assert.equal(p.state, 'open');
    assert.ok(isMessageId(p.messageId));
    assert.equal(store.get(p.messageId).kind, 'permission');
    assert.deepEqual(store.get(p.messageId).meta, { requestId: 'ABCDE', tool: 'Bash', relayed: shownHash('Bash', 'run the tests', 'npm test') }, 'the seal: a hash of the card as relayed, never the preview (board ee0bd552)');
    await assert.rejects(store.openPermission({ requestId: 'bad id!' }), /requestId/);
    assert.equal(store.openPermissions().length, 1);
    assert.equal((await store.answerPermission('ABCDE', 'maybe', 'phone')).status, 400);
    assert.equal((await store.answerPermission('NOPE', 'allow', 'phone')).status, 404);
    const first = await store.answerPermission('ABCDE', 'allow', 'phone');
    assert.equal(first.ok, true);
    assert.equal(first.request.state, 'allowed');
    assert.equal(first.request.answeredBy, 'phone');
    const second = await store.answerPermission('ABCDE', 'deny', 'ipad');
    assert.equal(second.status, 409, 'first answer wins');
    const verdict = store.list({ after: 0 }).find(m => m.kind === 'verdict');
    assert.deepEqual([verdict.from, verdict.text, verdict.replyTo, verdict.device], ['jeff', 'allow', p.messageId, 'phone']);
    assert.deepEqual(verdict.meta, { requestId: 'ABCDE', behavior: 'allow', answeredAt: clock.t, tool: 'Bash', shown: verdict.meta.shown, denyOnly: false });
    assert.match(verdict.meta.shown, /^[a-f0-9]{64}$/);
    assert.deepEqual(events, ['message', 'permission', 'message', 'permission-closed']);
    // Expiry.
    const q = await store.openPermission({ requestId: 'FGHIJ', tool: 'Edit', description: 'edit a file', inputPreview: 'secret-ish' });
    clock.t += PERMISSION_TTL_MS;
    assert.deepEqual(store.openPermissions(), []);
    assert.equal(store.permission('FGHIJ').state, 'expired');
    assert.equal((await store.answerPermission('FGHIJ', 'allow', 'phone')).status, 409);
    assert.equal(store.permission('FGHIJ').inputPreview, 'secret-ish');
    clock.t += PREVIEW_TTL_MS;
    assert.equal(store.permission('FGHIJ').inputPreview, null, 'the preview is gone after a day');
    void q;
    const longPreview = await store.openPermission({ requestId: 'KLMNO', tool: 'Bash', description: 'd', inputPreview: 'x'.repeat(5000) });
    assert.equal(longPreview.inputPreview, 'x'.repeat(5000), 'kept whole up to 16,000 code points (Ultron H1)');
    assert.equal(longPreview.cut, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('attachments: only sniffed images, pdf or declared text, under 10 MB, as 0600 files named by a random id, pruned after 90 days', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-'));
  try {
    const clock = { t: 1794380000000 };
    const store = createChatStore({ dir, now: () => clock.t });
    await store.load();
    const a = await store.putAttachment({ name: '../evil/../photo.png', type: 'image/png', data: PNG });
    assert.match(a.id, /^[a-f0-9]{32}$/);
    assert.equal(a.name, '.._evil_.._photo.png', 'the name is cleaned, and never used as a path');
    assert.equal(a.type, 'image/png');
    assert.equal(a.bytes, PNG.length);
    assert.match(a.sha256, /^[a-f0-9]{64}$/);
    assert.equal((await stat(join(dir, 'files', a.id))).mode & 0o777, 0o600);
    assert.equal(store.attachment(a.id), null, 'not on a message yet');
    const m = await store.append({ from: 'jeff', text: '', clientId: 'c1', attachments: [a] });
    assert.equal(store.attachment(a.id).path, join(dir, 'files', a.id));
    assert.equal(store.attachmentPath(a.id), join(dir, 'files', a.id));
    assert.equal(store.attachmentPath('../x'), null);
    const t = await store.putAttachment({ name: 'notes.md', type: 'text/markdown', data: Buffer.from('# hello') });
    assert.equal(t.type, 'text/markdown');
    for (const [why, args] of [
      ['declared png, not png', { name: 'x.png', type: 'image/png', data: Buffer.from('hello world, not a png') }],
      ['svg', { name: 'x.svg', type: 'image/svg+xml', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') }],
      ['html as text', { name: 'x.html', type: 'text/html', data: Buffer.from('<script>1</script>') }],
      ['text with NUL', { name: 'x.txt', type: 'text/plain', data: Buffer.from('a\u0000b') }],
      ['empty', { name: 'x.png', type: 'image/png', data: Buffer.alloc(0) }]
    ]) {
      await assert.rejects(store.putAttachment(args), undefined, why);
    }
    await assert.rejects(store.putAttachment({ name: 'big.png', type: 'image/png', data: Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]) }), err => err.status === 413);
    // Pruning by age.
    const old = new Date(clock.t - ATTACHMENT_TTL_MS - DAY);
    await utimes(join(dir, 'files', a.id), old, old);
    assert.equal(await store.pruneAttachments(), 1);
    assert.deepEqual(await readdir(join(dir, 'files')), [t.id]);
    assert.equal(store.get(m.id).attachments[0].id, a.id, 'the message keeps its record');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a corrupt line, a duplicate id and a foreign file in the chat folder are skipped on load', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-'));
  try {
    const store = createChatStore({ dir, now: () => 1794380000000 });
    await store.load();
    const a = await store.append({ from: 'jeff', text: 'one', clientId: 'c1' });
    const file = (await readdir(dir)).find(n => n.startsWith('messages-'));
    await writeFile(join(dir, file), `{not json\n${JSON.stringify({ op: 'message', ...a })}\n{"op":"edit","id":"m_nothere1","text":"x"}\n`, { flag: 'a' });
    await writeFile(join(dir, 'messages-notes.txt'), 'ignored');
    const again = createChatStore({ dir, now: () => 1794380000000 });
    assert.equal((await again.load()).messages, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('secret shapes are named, never quoted', () => {
  assert.deepEqual(secretShapes('plain words about the weather'), []);
  assert.deepEqual(secretShapes('here: sk-ant-api03-' + 'A'.repeat(40)), ['an Anthropic key']);
  assert.deepEqual(secretShapes('ghp_' + 'x'.repeat(36)), ['a GitHub token']);
  // Assembled at run time, so the file itself never holds the shape a scanner looks for.
  assert.deepEqual(secretShapes(['-----BEGIN', 'RSA', 'PRIVATE', 'KEY-----'].join(' ')), ['a private key block']);
  assert.deepEqual(secretShapes('tskey-auth-' + 'k'.repeat(20)), ['a Tailscale key']);
  assert.deepEqual(secretShapes(null), []);
});

// ---- devices and pairing ----

test('a device name is cut at 40 UTF-16 units between whole characters, never inside an emoji, a flag or an accent', async () => {
  const x = n => 'x'.repeat(n);
  const SMILE = '\u{1F600}', FAMILY = '\u{1F468}‍\u{1F469}‍\u{1F467}', FLAG = '\u{1F1FA}\u{1F1F8}', E_ACUTE = 'é';
  const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  assert.equal(cleanName(x(39) + SMILE), x(39), 'the emoji that does not fit goes whole (a plain cut left half of it)');
  assert.equal(cleanName(x(38) + SMILE), x(38) + SMILE, 'one that fits exactly is kept');
  assert.equal(cleanName(x(38) + FAMILY), x(38), 'a joined emoji goes whole');
  assert.equal(cleanName(x(38) + FLAG), x(38), 'a flag is never cut to its first letter');
  assert.equal(cleanName(x(39) + E_ACUTE), x(39), 'a letter goes with its accent');
  assert.equal(cleanName(x(39) + ' ' + SMILE), x(39), 'a space left at the end by the cut is trimmed');
  assert.equal(cleanName(x(50)), x(40), 'the limit is unchanged');
  assert.equal(cleanName('Pad ' + SMILE), 'Pad ' + SMILE);
  // A first character longer than the limit on its own is cut between code points.
  const long = '\u{1F468}' + '‍\u{1F468}'.repeat(15);
  assert.ok(long.length > 40);
  const cut = cleanName(long);
  assert.ok(cut.length > 0 && cut.length <= 40 && long.startsWith(cut) && !LONE.test(cut), cut);
  assert.equal(cleanName('a' + '́'.repeat(60)), 'a' + '́'.repeat(39));
  // Any mix: a prefix of whole characters, at most 40 units, no half pair.
  const parts = ['a', ' ', SMILE, FAMILY, FLAG, E_ACUTE, 'é', '中'];
  const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const graphemes = s => [...seg.segment(s)].map(g => g.segment);
  let seed = 7;
  for (let i = 0; i < 300; i++) {
    let s = 'p';
    while (s.length < 60) { seed = (seed * 1103515245 + 12345) % 2147483648; s += parts[seed % parts.length]; }
    const out = cleanName(s);
    const want = graphemes(s.replace(/\s+/g, ' '));
    const got = graphemes(out);
    assert.ok(out.length <= 40 && out.length >= 32 && !LONE.test(out), JSON.stringify(out));
    assert.deepEqual(got, want.slice(0, got.length), JSON.stringify(out));
  }
  // The hidden-character cleaning is as before. (The direction characters are built from
  // their code points, so none sits in this file unseen.)
  assert.equal(cleanName(`phone${String.fromCodePoint(0x202e)}\u0007`), 'phone');
  assert.equal(cleanName(`a${String.fromCodePoint(0x2066)}b\u0085c`), 'a b c');
  assert.equal(cleanName('  My\tphone\n '), 'My phone');
  assert.equal(cleanName(7), '');
  // And pairing keeps the cut name.
  const dir = await mkdtemp(join(tmpdir(), 'chat-'));
  try {
    const devices = createDeviceStore({ path: join(dir, 'devices.json'), now: () => 1794380000000, onEvent: () => {} });
    await devices.load();
    const r = await devices.start(x(39) + SMILE);
    assert.equal(r.ok, true);
    assert.equal(r.name, x(39));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('pairing: a code and a pairing cookie, three wrong tries, approval, the cookie collected once; at most 4 devices; revoke', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-'));
  try {
    const clock = { t: 1794380000000 };
    const events = [];
    const devices = createDeviceStore({ path: join(dir, 'devices.json'), now: () => clock.t, onEvent: e => events.push(e.kind) });
    assert.equal(await devices.load(), 0);
    assert.equal((await devices.start('')).status, 400);
    const s = await devices.start("  Jeff's \u202ephone  ");
    assert.equal(s.ok, true);
    assert.match(s.code, /^[A-HJ-KM-NP-Z]{6}$/);
    assert.equal(s.expiresAt, clock.t + 10 * MIN);
    assert.equal((await devices.start('another')).status, 409, 'one pending at a time');
    const pairCookie = `${PAIR_COOKIE_NAME}=${s.pairToken}`;
    assert.deepEqual(await devices.status(pairCookie), { ok: true, state: 'pending', expiresAt: s.expiresAt });
    assert.deepEqual(await devices.status('nothing=here'), { ok: true, state: 'none' });
    assert.equal((await devices.approve('WRONG1', { by: 'test' })).status, 400);
    assert.equal((await devices.approve('WRONG2', { by: 'test' })).status, 400);
    assert.equal((await devices.approve('WRONG3', { by: 'test' })).status, 429);
    assert.deepEqual(events, ['pairing-failed']);
    assert.equal((await devices.approve(s.code, { by: 'test' })).status, 404, 'the pairing is gone');
    const s2 = await devices.start('phone');
    assert.equal((await devices.approve(s2.code.toLowerCase(), { by: 'test', login: 'owner@example' })).ok, true, 'case does not matter');
    assert.equal((await devices.approve(s2.code, { by: 'test' })).status, 409);
    const got = await devices.status(`${PAIR_COOKIE_NAME}=${s2.pairToken}`);
    assert.equal(got.state, 'paired');
    assert.equal(got.device.name, 'phone');
    assert.match(got.token, /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(await devices.status(`${PAIR_COOKIE_NAME}=${s2.pairToken}`), { ok: true, state: 'none' }, 'collected once');
    assert.deepEqual(events, ['pairing-failed', 'paired']);
    const onDisk = JSON.parse(await readFile(join(dir, 'devices.json'), 'utf8'));
    assert.equal(onDisk.length, 1);
    assert.ok(!JSON.stringify(onDisk).includes(got.token), 'only the hash is on file');
    assert.equal(onDisk[0].login, 'owner@example');
    assert.equal((await stat(join(dir, 'devices.json'))).mode & 0o777, 0o600);
    const d = devices.authenticate(`other=1; ${COOKIE_NAME}=${got.token}`);
    assert.equal(d.name, 'phone');
    assert.equal(devices.authenticate(`${COOKIE_NAME}=${got.token.slice(1)}x`), null);
    assert.equal(devices.authenticate(''), null);
    assert.ok(!('tokenSha256' in devices.list()[0]));
    // An expired pairing.
    const s3 = await devices.start('ipad');
    clock.t += 10 * MIN;
    assert.deepEqual(await devices.status(`${PAIR_COOKIE_NAME}=${s3.pairToken}`), { ok: true, state: 'expired' });
    assert.equal((await devices.approve(s3.code, { by: 'test' })).status, 404);
    // The cap.
    for (const name of ['two', 'three', 'four']) {
      const st = await devices.start(name);
      await devices.approve(st.code, { by: 'test' });
      await devices.status(`${PAIR_COOKIE_NAME}=${st.pairToken}`);
    }
    assert.equal(devices.list().filter(x => !x.revokedAt).length, DEVICES_MAX);
    assert.equal((await devices.start('five')).status, 409);
    assert.equal((await devices.revoke(d.id, 'phone')).ok, true);
    assert.equal(devices.authenticate(`${COOKIE_NAME}=${got.token}`), null, 'revoked');
    assert.equal((await devices.revoke(d.id, 'phone')).status, 404);
    assert.equal((await devices.start('five')).ok, true, 'room again');
    assert.equal(readCookie('a=1; __Host-jos=abc; b=2', '__Host-jos'), 'abc');
    assert.match(cookieHeader('__Host-jos', 'abc', 10), /^__Host-jos=abc; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=10$/);
    assert.match(newCode(), /^[A-HJ-KM-NP-Z]{6}$/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---- the servers ----

const call = ({ socketPath, port, method = 'GET', path, headers = {}, body }) => new Promise((resolve, reject) => {
  const raw = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  const req = request({
    ...(socketPath ? { socketPath } : { host: '127.0.0.1', port }), method, path,
    headers: { ...(raw && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}), ...(raw ? { 'Content-Length': raw.length } : {}), ...headers }
  }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => {
      const text = Buffer.concat(chunks);
      let json = null;
      try { json = JSON.parse(text.toString('utf8')); } catch { json = null; }
      resolve({ status: res.statusCode, headers: res.headers, text: text.toString('utf8'), buf: text, json });
    });
  });
  req.on('error', reject);
  if (raw) req.write(raw);
  req.end();
});

// A streaming GET: collect what arrives for `ms`, then hang up.
// A stream read for `ms`. With `until` (a test of the text so far), it ends `grace` ms
// after that holds, and `ms` is only a deadline: a fixed window raced the test's own
// requests, which took longer than 300 ms with three suites running at once (board
// 5ae1e2c6). The grace keeps a check that nothing more follows.
const stream = ({ socketPath, port, path, headers = {}, ms = 300, until = null, grace = 200 }) => new Promise((resolve, reject) => {
  const req = request({ ...(socketPath ? { socketPath } : { host: '127.0.0.1', port }), method: 'GET', path, headers }, res => {
    let text = '';
    let timer = null;
    let met = false;
    res.setEncoding('utf8');
    const done = () => { clearTimeout(timer); req.destroy(); resolve({ status: res.statusCode, headers: res.headers, text }); };
    res.on('data', c => {
      text += c;
      if (until && !met && until(text)) { met = true; clearTimeout(timer); timer = setTimeout(done, grace); }
    });
    res.on('end', done);
    timer = setTimeout(done, ms);
  });
  req.on('error', reject);
  req.end();
});
// Only whole lines and whole events: a half-arrived one is not parsed.
const wholeLines = text => text.slice(0, text.lastIndexOf('\n') + 1);
const wholeEvents = text => { const end = text.lastIndexOf('\n\n'); return end < 0 ? '' : text.slice(0, end + 2); };
const ndjson = text => text.split('\n').filter(Boolean).map(l => JSON.parse(l));
const sse = text => text.split('\n\n').filter(b => b.trim()).map(block => {
  const ev = { comment: null };
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) ev.comment = line.slice(1).trim();
    else if (line.startsWith('event: ')) ev.event = line.slice(7);
    else if (line.startsWith('id: ')) ev.id = Number(line.slice(4));
    else if (line.startsWith('data: ')) ev.data = JSON.parse(line.slice(6));
    else if (line.startsWith('retry: ')) ev.retry = Number(line.slice(7));
  }
  return ev;
});

const env = {};
const PAGE_HOST = 'jos.example.test';
// What the page sends with a verdict: its own https origin and Host.
const pageHeaders = { host: PAGE_HOST, origin: `https://${PAGE_HOST}`, 'sec-fetch-site': 'same-origin' };
before(async () => {
  env.dir = await mkdtemp(join(tmpdir(), 'chat-srv-'));
  env.clock = { t: 1794380000000 };
  env.events = [];
  const now = () => env.clock.t;
  const onEvent = e => env.events.push(e);
  env.store = createChatStore({ dir: join(env.dir, 'chat'), now });
  await env.store.load();
  env.devices = createDeviceStore({ path: join(env.dir, 'devices.json'), now, onEvent });
  await env.devices.load();
  // Approvals on, so the verdict routes are reachable here (test/approvals.test.mjs
  // holds the rules); the page's name is the one allowed host.
  env.approvals = createApprovals({ mode: 'on', now, onEvent, home: '/home/owner', realpath: () => null });
  env.socket = createSocketRouter({ store: env.store, now, onEvent, log: () => {}, pingMs: 60, approvals: env.approvals });
  env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { allowedHosts: [PAGE_HOST] }, now, onEvent, log: () => {}, pingMs: 60, approvals: env.approvals });
  env.admin = createAdminRouter({ devices: env.devices, onEvent });
  env.sockPath = join(env.dir, 'channel.sock');
  env.adminPath = join(env.dir, 'admin.sock');
  env.unix = createServer((req, res) => env.socket.handler(req, res));
  await new Promise(r => env.unix.listen(env.sockPath, r));
  env.adminSrv = createServer((req, res) => env.admin(req, res));
  await new Promise(r => env.adminSrv.listen(env.adminPath, r));
  env.tcp = createServer((req, res) => env.routes.handler(req, res));
  await new Promise(r => env.tcp.listen(0, '127.0.0.1', r));
  env.port = env.tcp.address().port;
});
after(async () => {
  for (const s of [env.unix, env.adminSrv, env.tcp]) await new Promise(r => s.close(r));
  await rm(env.dir, { recursive: true, force: true });
});

// The current channel's calls carry its session token; a `stranger` has none.
const unix = opts => call({ socketPath: env.sockPath, ...opts, headers: { ...(env.token ? { [SESSION_HEADER]: env.token } : {}), ...(opts.headers ?? {}) } });
const stranger = opts => call({ socketPath: env.sockPath, ...opts });
const unixStream = opts => stream({ socketPath: env.sockPath, ...opts, headers: { [SESSION_HEADER]: env.token, ...(opts.headers ?? {}) } });
// The holder saying hello again (a reconnect): it keeps its place and gets a new token.
const hello = async body => { const h = await unix({ method: 'POST', path: '/v1/hello', body }); if (h.status === 200) env.token = h.json.token; return h; };
const tcp = (opts) => call({ port: env.port, ...opts });

test('the chat runs only with chat.login set and the Host check enforcing; each miss is a problem to log', () => {
  assert.deepEqual(readChatConfig({}, 'log'), { on: false, login: null, problems: [] });
  assert.deepEqual(readChatConfig({ chat: null }, 'enforce'), { on: false, login: null, problems: [] });
  assert.deepEqual(readChatConfig({ chat: { login: ' Owner@Example.com ' } }, 'enforce'), { on: true, login: 'owner@example.com', problems: [] });
  const noLogin = readChatConfig({ chat: {} }, 'enforce');
  assert.equal(noLogin.on, false);
  assert.match(noLogin.problems[0], /chat\.login/);
  const logMode = readChatConfig({ chat: { login: 'owner@example.com' } }, 'log');
  assert.equal(logMode.on, false);
  assert.deepEqual(logMode.problems, ['chat needs hostCheck "enforce"; the chat stays off']);
  assert.equal(readChatConfig({ chat: { login: 'owner@example.com' } }, undefined).on, false, 'no mode at all is not enforce');
  assert.equal(readChatConfig({ chat: { login: '' } }, 'log').problems.length, 2);
  assert.equal(readChatConfig({ chat: { login: 'has space@example' } }, 'enforce').on, false);
  assert.equal(readChatConfig({ chat: { login: 7 } }, 'enforce').on, false);
  assert.equal(readChatConfig({ chat: [] }, 'enforce').on, false);
  assert.match(readChatConfig({ chat: 'yes' }, 'enforce').problems[0], /object/);
});

test('socket: hello gives the cursor, the epoch and a session token; every other route but status needs it; a second process is refused while the heartbeat is fresh and takes over, reported, once it is stale', async () => {
  const noHello = await stranger({ method: 'POST', path: '/v1/heartbeat' });
  assert.equal(noHello.status, 409);
  assert.equal((await stranger({ path: '/v1/status' })).status, 200, 'status needs no token');
  const h = await stranger({ method: 'POST', path: '/v1/hello', body: { pid: 100, version: '0.1', startedAt: env.clock.t } });
  assert.equal(h.status, 200, h.text);
  assert.match(h.json.token, /^[A-Za-z0-9_-]{43}$/, 'a 32-byte random token');
  assert.deepEqual({ ...h.json, token: undefined }, { cursor: 0, epoch: env.store.epoch, seq: 0, token: undefined });
  env.token = h.json.token;
  // A second process: refused on hello, and on everything else, since it has no token.
  const other = await stranger({ method: 'POST', path: '/v1/hello', body: { pid: 200, version: '0.1' } });
  assert.equal(other.status, 409);
  assert.deepEqual(other.json, { error: 'another channel is connected and its heartbeat is fresh' });
  assert.deepEqual(env.events.at(-1), { kind: 'client-refused', pid: 200, current: 100 });
  const routes = [
    ['GET', '/v1/inbound?after=0'], ['POST', '/v1/ack', { seq: 0, epoch: env.store.epoch }], ['POST', '/v1/heartbeat'],
    ['POST', '/v1/reply', { clientId: 'x', text: 'hi' }], ['POST', '/v1/edit', { id: 'm_abcdef1', text: 'x' }],
    ['POST', '/v1/permission-request', { requestId: 'A' }], ['GET', '/v1/unanswered'], ['GET', '/v1/history'], ['GET', `/v1/attachment/${'0'.repeat(32)}`]
  ];
  for (const [method, path, body] of routes) {
    const r = await stranger({ method, path, body });
    assert.equal(r.status, 409, path);
    assert.deepEqual(r.json, { error: 'not the current channel: say hello again' });
    const guess = await stranger({ method, path, body, headers: { [SESSION_HEADER]: 'A'.repeat(43) } });
    assert.equal(guess.status, 409, `${path} with a wrong token`);
    const empty = await stranger({ method, path, body, headers: { [SESSION_HEADER]: '' } });
    assert.equal(empty.status, 409, `${path} with an empty token`);
  }
  assert.equal((await stranger({ method: 'POST', path: '/v1/hello', body: { pid: 100 } })).status, 409, 'the same pid without the token is a stranger too');
  assert.equal(env.store.size, 0, 'nothing landed');
  assert.equal(env.store.openPermissions().length, 0);
  // The holder may say hello again (a reconnect) and gets a new token; the old one dies.
  const old = env.token;
  assert.equal((await hello({ pid: 100 })).status, 200);
  assert.notEqual(env.token, old);
  assert.equal((await stranger({ method: 'POST', path: '/v1/heartbeat', headers: { [SESSION_HEADER]: old } })).status, 409, 'the old token is dead');
  assert.ok(!env.events.some(e => e.kind === 'client-replaced'), 'a reconnect by the holder is no takeover');
  const hb = await unix({ method: 'POST', path: '/v1/heartbeat' });
  assert.deepEqual(hb.json, { ok: true, openPermissions: 0 });
  assert.equal(env.socket.status().channelConnected, true);
  assert.ok(!('pid' in env.socket.status()), 'the pid stays in this process');
  env.clock.t += HEARTBEAT_FRESH_MS;
  assert.equal(env.socket.status().channelConnected, false, 'stale at 45 s');
  const taken = await stranger({ method: 'POST', path: '/v1/hello', body: { pid: 200 } });
  assert.equal(taken.status, 200, 'a stale heartbeat lets another process in');
  assert.deepEqual(env.events.at(-1), { kind: 'client-replaced', pid: 200, previous: 100, staleFor: HEARTBEAT_FRESH_MS }, 'and that is reported');
  assert.equal((await unix({ method: 'POST', path: '/v1/heartbeat' })).status, 409, "100's token died with its place");
  env.token = taken.json.token;
  assert.equal((await stranger({ method: 'POST', path: '/v1/hello', body: { pid: 100 } })).status, 409, 'and now 100 is the stranger');
  env.clock.t += HEARTBEAT_FRESH_MS;
  const back = await stranger({ method: 'POST', path: '/v1/hello', body: { pid: 100 } });
  assert.equal(back.status, 200);
  env.token = back.json.token;
  assert.equal((await unix({ path: '/v1/nothing' })).status, 404);
  assert.equal((await stranger({ method: 'POST', path: '/v1/hello', body: '"text"' })).status, 400);
});

test('pairing over TCP and the admin socket: the first device by chat-pair, the second approved by the first; cookies are __Host-, HttpOnly, Secure, Strict', async () => {
  for (const path of ['/api/chat/messages', '/api/chat/status', '/api/chat/stream', '/api/devices']) {
    const r = await tcp({ path });
    assert.equal(r.status, 401, path);
    assert.deepEqual(r.json, { error: 'this device is not paired' });
  }
  const cross = await tcp({ method: 'POST', path: '/api/pair/start', body: { name: 'phone' }, headers: { origin: 'https://evil.example' } });
  assert.equal(cross.status, 403);
  const start = await tcp({ method: 'POST', path: '/api/pair/start', body: { name: 'phone\u202e\u0007' }, headers: { origin: `http://127.0.0.1:${env.port}` } });
  assert.equal(start.status, 200, start.text);
  assert.match(start.json.code, /^[A-Z]{6}$/);
  assert.equal(start.headers['cache-control'], 'no-store');
  assert.deepEqual(env.events.at(-1), { kind: 'pairing-started', name: 'phone' }, 'the cleaned name, never the raw one');
  const setPair = start.headers['set-cookie'][0];
  assert.match(setPair, /^__Host-jos-pair=[A-Za-z0-9_-]+; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=600$/);
  const pairCookie = setPair.split(';')[0];
  const pending = await tcp({ path: '/api/pair/status', headers: { cookie: pairCookie } });
  assert.deepEqual(pending.json, { state: 'pending', expiresAt: start.json.expiresAt });
  assert.equal(pending.headers['cache-control'], 'no-store');
  assert.equal((await tcp({ path: '/api/pair/status' })).json.state, 'none');
  // The first device: nobody is paired to approve from, so chat-pair on the machine does.
  const wrong = await call({ socketPath: env.adminPath, method: 'POST', path: '/admin/approve', body: { code: 'NOTITX' } });
  assert.equal(wrong.status, 400);
  const ok = await call({ socketPath: env.adminPath, method: 'POST', path: '/admin/approve', body: { code: start.json.code } });
  assert.deepEqual(ok.json, { ok: true, name: 'phone' });
  const paired = await tcp({ path: '/api/pair/status', headers: { cookie: pairCookie } });
  assert.equal(paired.json.state, 'paired');
  assert.equal(paired.headers['cache-control'], 'no-store');
  assert.equal(paired.json.device.name, 'phone');
  const cookies = paired.headers['set-cookie'];
  assert.equal(cookies.length, 2);
  assert.match(cookies[0], /^__Host-jos=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=34560000$/);
  assert.match(cookies[1], /^__Host-jos-pair=; .*Max-Age=0$/);
  env.phone = cookies[0].split(';')[0];
  const mine = await tcp({ path: '/api/chat/status', headers: { cookie: env.phone } });
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.json.device, { ...paired.json.device, approver: false }, 'the status names the asking device, not yet an approver');
  // A paired device asking /api/pair/status hears so: no device cookie set again,
  // only the pairing cookie cleared.
  const already = await tcp({ path: '/api/pair/status', headers: { cookie: env.phone } });
  assert.deepEqual(already.json, { state: 'paired', device: paired.json.device, already: true });
  assert.deepEqual(already.headers['set-cookie'], ['__Host-jos-pair=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0']);
  assert.equal(already.headers['cache-control'], 'no-store');
  assert.ok(env.events.some(e => e.kind === 'paired' && e.device.name === 'phone'));
  // The second device, approved from the first.
  const s2 = await tcp({ method: 'POST', path: '/api/pair/start', body: { name: 'ipad' } });
  const pair2 = s2.headers['set-cookie'][0].split(';')[0];
  const noCookie = await tcp({ method: 'POST', path: '/api/pair/approve', body: { code: s2.json.code } });
  assert.equal(noCookie.status, 401);
  const approve = await tcp({ method: 'POST', path: '/api/pair/approve', body: { code: s2.json.code }, headers: { cookie: env.phone } });
  assert.deepEqual(approve.json, { ok: true, name: 'ipad' });
  const p2 = await tcp({ path: '/api/pair/status', headers: { cookie: pair2 } });
  env.ipad = p2.headers['set-cookie'][0].split(';')[0];
  const list = await tcp({ path: '/api/devices', headers: { cookie: env.phone } });
  assert.deepEqual(list.json.devices.map(d => d.name), ['phone', 'ipad']);
  assert.ok(!list.text.includes('tokenSha256'));
  const admin = await call({ socketPath: env.adminPath, path: '/admin/devices' });
  assert.equal(admin.json.devices.length, 2);
  assert.equal(admin.json.pending, false);
});

test('a message from the page is queued, reaches the channel\'s inbound stream, and becomes delivered on ack; the channel\'s reply dedups on clientId', async () => {
  const guards = [
    ['cross-origin', { headers: { cookie: env.phone, origin: 'https://evil.example' }, body: { clientId: 'x', text: 'hi' } }, 403],
    ['text/plain', { headers: { cookie: env.phone, 'content-type': 'text/plain' }, body: { clientId: 'x', text: 'hi' } }, 415],
    ['no cookie', { body: { clientId: 'x', text: 'hi' } }, 401],
    ['no clientId', { headers: { cookie: env.phone }, body: { text: 'hi' } }, 400],
    ['too long', { headers: { cookie: env.phone }, body: { clientId: 'x', text: 'x'.repeat(8001) } }, 400],
    ['empty', { headers: { cookie: env.phone }, body: { clientId: 'x', text: '   ' } }, 400],
    ['bad replyTo', { headers: { cookie: env.phone }, body: { clientId: 'x', text: 'hi', replyTo: 'nope' } }, 400]
  ];
  for (const [why, opts, status] of guards) {
    const r = await tcp({ method: 'POST', path: '/api/chat/messages', ...opts });
    assert.equal(r.status, status, why);
    assert.ok(!r.text.includes('hi there'), why);
  }
  assert.equal(env.store.size, 0, 'nothing landed');
  const sent = await tcp({ method: 'POST', path: '/api/chat/messages', headers: { cookie: env.phone }, body: { clientId: 'page-1', text: 'hi there' } });
  assert.equal(sent.status, 200, sent.text);
  assert.ok(isMessageId(sent.json.id));
  assert.equal(sent.json.seq, 1);
  const dup = await tcp({ method: 'POST', path: '/api/chat/messages', headers: { cookie: env.phone }, body: { clientId: 'page-1', text: 'hi there again' } });
  assert.deepEqual(dup.json, { id: sent.json.id, seq: 1, duplicate: true });
  const listed = await tcp({ path: '/api/chat/messages', headers: { cookie: env.phone } });
  assert.equal(listed.json.messages.length, 1);
  assert.deepEqual([listed.json.messages[0].from, listed.json.messages[0].device, listed.json.messages[0].state], ['jeff', 'phone', 'queued']);
  assert.equal(listed.json.epoch, env.store.epoch);
  assert.equal(listed.headers['cache-control'], 'no-store');

  // The channel reads it: replay from the cursor, then live.
  assert.equal((await hello({ pid: 100 })).status, 200);
  const live = unixStream({ path: '/v1/inbound?after=0', ms: 250 });
  await new Promise(r => setTimeout(r, 40));
  await tcp({ method: 'POST', path: '/api/chat/messages', headers: { cookie: env.ipad }, body: { clientId: 'page-2', text: 'second' } });
  const got = await live;
  assert.equal(got.headers['content-type'], 'application/x-ndjson');
  const lines = ndjson(got.text);
  assert.deepEqual(lines.filter(l => l.type === 'message').map(l => [l.seq, l.text, l.device]), [[1, 'hi there', 'phone'], [2, 'second', 'ipad']]);
  assert.ok(lines.some(l => l.type === 'ping'), 'pings keep the stream warm');
  assert.ok(!lines.some(l => 'clientId' in l));
  // The catch-up lists only what was handed over (at or under the cursor): before the
  // ack, the next stream replays both from the cursor instead.
  assert.deepEqual(await unix({ path: '/v1/unanswered' }).then(r => r.json), { messages: [], omitted: 0 });

  // Ack: the owner's messages up to the seq become delivered.
  const stale = await unix({ method: 'POST', path: '/v1/ack', body: { seq: 2, epoch: 'not-this-one' } });
  assert.equal(stale.status, 409, 'an ack from a stream of another epoch moves nothing');
  assert.equal(env.store.deliveredSeq, 0);
  assert.deepEqual((await unix({ method: 'POST', path: '/v1/ack', body: { seq: 2, epoch: env.store.epoch } })).json, { deliveredSeq: 2, epoch: env.store.epoch });
  const noEpoch = await unix({ method: 'POST', path: '/v1/ack', body: { seq: 1 } });
  assert.equal(noEpoch.status, 400, 'the epoch is required');
  assert.match(noEpoch.json.error, /epoch/);
  assert.equal(env.store.deliveredSeq, 2);
  const un = await unix({ path: '/v1/unanswered' });
  assert.deepEqual(un.json.messages.map(m => m.text), ['hi there', 'second']);
  assert.equal(un.json.omitted, 0);
  assert.deepEqual(Object.keys(un.json.messages[0]).sort(), ['at', 'attachments', 'device', 'deviceTappedAt', 'editedAt', 'from', 'id', 'kind', 'meta', 'replyTo', 'seq', 'serverArrivedAt', 'serverNotes', 'state', 'text']);
  assert.deepEqual((await unix({ method: 'POST', path: '/v1/ack', body: { seq: 1, epoch: env.store.epoch } })).json, { deliveredSeq: 2, epoch: env.store.epoch }, 'never back');
  assert.equal((await unix({ method: 'POST', path: '/v1/ack', body: { seq: 'x' } })).status, 400);
  const after = await tcp({ path: '/api/chat/messages', headers: { cookie: env.phone } });
  assert.deepEqual(after.json.messages.map(m => m.state), ['delivered', 'delivered']);

  // The reply, with a file, deduped on clientId; a secret-shaped one refused without echo.
  const bad = await unix({ method: 'POST', path: '/v1/reply', body: { clientId: 'r-0', text: 'the key is sk-ant-api03-' + 'Q'.repeat(40) } });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /Anthropic key/);
  assert.ok(!bad.text.includes('QQQQ'), 'the text is never echoed');
  assert.equal((await unix({ method: 'POST', path: '/v1/reply', body: { clientId: 'r-0', text: 'x', files: [{ name: 'a.png', type: 'image/png', data: Buffer.from('not a png at all').toString('base64') }] } })).status, 415);
  assert.equal((await unix({ method: 'POST', path: '/v1/reply', body: { clientId: 'r-0', text: 'x', files: [1, 2, 3, 4, 5] } })).status, 400);
  const reply = await unix({ method: 'POST', path: '/v1/reply', body: { clientId: 'r-1', text: 'hello back', replyTo: sent.json.id, files: [{ name: 'shot.png', type: 'image/png', data: PNG.toString('base64') }] } });
  assert.equal(reply.status, 200, reply.text);
  assert.ok(isMessageId(reply.json.id));
  assert.equal(reply.json.seq, 3);
  const again = await unix({ method: 'POST', path: '/v1/reply', body: { clientId: 'r-1', text: 'hello back (resent)' } });
  assert.deepEqual(again.json, { id: reply.json.id, seq: 3, duplicate: true });
  assert.deepEqual((await unix({ path: '/v1/unanswered' })).json.messages, []);
  const hist = await unix({ path: '/v1/history?limit=2' });
  assert.deepEqual(hist.json.messages.map(m => m.seq), [2, 3]);
  const before = await unix({ path: `/v1/history?before=${reply.json.id}&limit=5` });
  assert.deepEqual(before.json.messages.map(m => m.seq), [1, 2]);
  assert.equal((await unix({ path: '/v1/history?before=nope' })).status, 400);
  const att = hist.json.messages[1].attachments[0];
  assert.equal(att.name, 'shot.png');
  const file = await unix({ path: `/v1/attachment/${att.id}` });
  assert.equal(file.status, 200);
  assert.equal(file.headers['content-type'], 'image/png');
  assert.ok(file.buf.equals(PNG));
  assert.equal((await unix({ path: `/v1/attachment/${'0'.repeat(32)}` })).status, 404);
  // Edit: the lead's own, not the owner's.
  const edit = await unix({ method: 'POST', path: '/v1/edit', body: { id: reply.json.id, text: 'hello back, edited' } });
  assert.deepEqual(edit.json, { id: reply.json.id, seq: 3 });
  assert.equal((await unix({ method: 'POST', path: '/v1/edit', body: { id: sent.json.id, text: 'nope' } })).status, 403);
  assert.equal((await unix({ method: 'POST', path: '/v1/edit', body: { id: reply.json.id, text: 'ghp_' + 'x'.repeat(40) } })).status, 400);
  env.replyId = reply.json.id;
  env.attachmentId = att.id;
});

test('an upload from the page: raw image bytes, sniffed, bound to the device that sent it, served inline with nosniff and a sandboxed policy', async () => {
  assert.equal((await tcp({ method: 'POST', path: '/api/chat/attachments', headers: { cookie: env.phone, 'content-type': 'image/svg+xml' }, body: Buffer.from('<svg/>') })).status, 415);
  assert.equal((await tcp({ method: 'POST', path: '/api/chat/attachments', headers: { cookie: env.phone, 'content-type': 'image/png' }, body: Buffer.from('not a png') })).status, 415);
  assert.equal((await tcp({ method: 'POST', path: '/api/chat/attachments', headers: { cookie: env.phone, 'content-type': 'image/png', origin: 'https://evil.example' }, body: PNG })).status, 403);
  assert.equal((await tcp({ method: 'POST', path: '/api/chat/attachments', headers: { 'content-type': 'image/png' }, body: PNG })).status, 401);
  const up = await tcp({ method: 'POST', path: '/api/chat/attachments?name=photo.jpg', headers: { cookie: env.phone, 'content-type': 'image/jpeg' }, body: JPEG });
  assert.equal(up.status, 200, up.text);
  assert.equal(up.json.type, 'image/jpeg');
  assert.equal(up.json.name, 'photo.jpg');
  assert.equal((await tcp({ path: `/api/chat/attachments/${up.json.id}`, headers: { cookie: env.ipad } })).status, 404, 'a pending upload is its uploader\'s alone');
  assert.equal((await tcp({ path: `/api/chat/attachments/${up.json.id}`, headers: { cookie: env.phone } })).status, 200, 'the uploader can see it');
  const wrongDevice = await tcp({ method: 'POST', path: '/api/chat/messages', headers: { cookie: env.ipad }, body: { clientId: 'page-3', text: '', attachmentIds: [up.json.id] } });
  assert.equal(wrongDevice.status, 400);
  const withFile = await tcp({ method: 'POST', path: '/api/chat/messages', headers: { cookie: env.phone }, body: { clientId: 'page-3', text: '', attachmentIds: [up.json.id] } });
  assert.equal(withFile.status, 200, withFile.text);
  const got = await tcp({ path: `/api/chat/attachments/${up.json.id}`, headers: { cookie: env.ipad } });
  assert.equal(got.status, 200);
  assert.equal(got.headers['content-type'], 'image/jpeg');
  assert.equal(got.headers['x-content-type-options'], 'nosniff');
  assert.equal(got.headers['content-disposition'], 'inline');
  assert.equal(got.headers['cache-control'], 'private, no-store');
  assert.match(got.headers['content-security-policy'], /sandbox/);
  assert.ok(got.buf.equals(JPEG));
  assert.equal((await tcp({ path: `/api/chat/attachments/${up.json.id}` })).status, 401);
  assert.equal((await tcp({ path: `/api/chat/attachments/${env.attachmentId}`, headers: { cookie: env.phone } })).status, 200, 'the lead\'s file too');
  const big = await tcp({ method: 'POST', path: '/api/chat/attachments', headers: { cookie: env.phone, 'content-type': 'image/png' }, body: Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]) }).catch(err => ({ status: 'closed', err }));
  assert.ok(big.status === 413 || big.status === 'closed', String(big.status));
});

test('dispositionFor: inline for a photo, a download with a safe ASCII name and the whole name for a PDF', () => {
  assert.equal(dispositionFor({ type: 'image/jpeg', name: 'x.jpg' }), 'inline');
  assert.equal(dispositionFor(null), 'inline');
  assert.equal(dispositionFor({ type: 'application/pdf', name: "a\r\nb;c\\d'e*.pdf" }), `attachment; filename="a__b_c_d_e_.pdf"; filename*=UTF-8''a%0D%0Ab%3Bc%5Cd%27e%2A.pdf`);
  assert.equal(dispositionFor({ type: 'application/pdf', name: '' }), `attachment; filename="file.pdf"; filename*=UTF-8''`);
  // A text file downloads too (the lead's, or text shared through a Shortcut).
  assert.equal(dispositionFor({ type: 'text/plain', name: 'shared-text.txt' }), `attachment; filename="shared-text.txt"; filename*=UTF-8''shared-text.txt`);
  assert.equal(dispositionFor({ type: 'text/markdown', name: '' }), `attachment; filename="file.txt"; filename*=UTF-8''`);
  for (const type of ['image/png', 'image/webp', 'image/heic']) assert.equal(dispositionFor({ type, name: 'x' }), 'inline');
});

test('SSE: a status event first, replay after Last-Event-ID with ids, live messages, edits and pings', async () => {
  const live = stream({ port: env.port, path: '/api/chat/stream', headers: { cookie: env.phone, 'last-event-id': '2' }, ms: 250 });
  await new Promise(r => setTimeout(r, 40));
  await unix({ method: 'POST', path: '/v1/reply', body: { clientId: 'r-2', text: 'live one' } });
  await unix({ method: 'POST', path: '/v1/edit', body: { id: env.replyId, text: 'hello back, edited twice' } });
  const got = await live;
  assert.equal(got.headers['content-type'], 'text/event-stream');
  assert.equal(got.headers['cache-control'], 'no-store');
  const events = sse(got.text);
  assert.equal(events[0].retry, 3000);
  assert.equal(events[1].event, 'status');
  assert.equal(events[1].data.state, 'online');
  const replayed = events.filter(e => e.event === 'message');
  assert.deepEqual(replayed.map(e => [e.id, e.data.seq]), [[3, 3], [4, 4], [5, 5]], 'seq 3 and 4 replayed after id 2, then the live one');
  assert.equal(replayed[2].data.text, 'live one');
  const edit = events.find(e => e.event === 'edit');
  assert.equal(edit.data.text, 'hello back, edited twice');
  assert.ok(events.some(e => e.comment === 'ping'));
  assert.ok(!got.text.includes('clientId'));
  const viaQuery = await stream({ port: env.port, path: '/api/chat/stream?after=4', headers: { cookie: env.ipad }, ms: 80 });
  assert.deepEqual(sse(viaQuery.text).filter(e => e.event === 'message').map(e => e.id), [5]);
});

test('a permission request from the channel reaches the page as an event; the verdict from a device is single use, logged with the device, and goes down the socket', async () => {
  // Each stream ends once the verdict is on it (and a grace after), within 10 s.
  const live = stream({ port: env.port, path: '/api/chat/stream', headers: { cookie: env.phone }, ms: 10e3, until: t => sse(wholeEvents(t)).some(e => e.event === 'permission-closed') && sse(wholeEvents(t)).some(e => e.event === 'message' && e.data?.kind === 'verdict') });
  const inbound = unixStream({ path: `/v1/inbound?after=${env.store.seq}`, ms: 10e3, until: t => ndjson(wholeLines(t)).some(l => l.type === 'verdict') });
  await new Promise(r => setTimeout(r, 40));
  const preview = '{"file_path":"/home/owner/Projects/app/README.md"}';
  const opened = await unix({ method: 'POST', path: '/v1/permission-request', body: { requestId: 'ABCDE', tool: 'Read', description: 'list the files', inputPreview: preview, relayedAt: env.clock.t } });
  assert.equal(opened.status, 200, opened.text);
  assert.equal(opened.json.state, 'open');
  // The channel says it delivers Allow (with its hello, or as here with a heartbeat).
  assert.equal((await unix({ method: 'POST', path: '/v1/heartbeat', body: { relay: 'allow' } })).json.openPermissions, 1);
  const status = await tcp({ path: '/api/chat/status', headers: { cookie: env.phone } });
  assert.equal(status.json.state, 'waiting on you');
  assert.equal(status.json.openPermission.requestId, 'ABCDE');
  assert.equal(status.json.openPermission.inputPreview, preview);
  assert.deepEqual(status.json.openPermission.fields, [['file_path', '/home/owner/Projects/app/README.md']]);
  assert.equal(status.json.openPermission.canAllow, true);
  assert.deepEqual(status.json.approvals, { mode: 'on', relay: 'allow', denyOnlyUntil: null });
  const shown = shownHash('Read', 'list the files', preview);
  const tap = (cookie, body, headers = pageHeaders) => tcp({ method: 'POST', path: '/api/chat/permission/ABCDE', headers: { ...headers, cookie }, body });
  assert.equal((await tap(env.ipad, { behavior: 'maybe', shown })).status, 400);
  assert.equal((await tcp({ method: 'POST', path: '/api/chat/permission/ABCDE', headers: pageHeaders, body: { behavior: 'allow', shown } })).status, 401);
  // Not an approver yet: Allow is refused, and nothing changes.
  const notYet = await tap(env.ipad, { behavior: 'allow', shown });
  assert.equal(notYet.status, 403);
  assert.match(notYet.json.error, /may not allow/);
  assert.equal(env.store.permission('ABCDE').state, 'open');
  const mark = await call({ socketPath: env.adminPath, method: 'POST', path: '/admin/approver', body: { device: 'ipad', on: true } });
  assert.equal(mark.status, 200, mark.text);
  const verdict = await tap(env.ipad, { behavior: 'allow', shown });
  assert.deepEqual(verdict.json, { ok: true, state: 'allowed', answeredAt: env.clock.t });
  const second = await tap(env.phone, { behavior: 'deny', shown });
  assert.equal(second.status, 409);
  assert.equal((await tcp({ method: 'POST', path: '/api/chat/permission/ZZZZZ', headers: { ...pageHeaders, cookie: env.phone }, body: { behavior: 'deny', shown } })).status, 404);
  const ev = env.events.find(e => e.kind === 'verdict');
  assert.deepEqual(ev, { kind: 'verdict', requestId: 'ABCDE', behavior: 'allowed', device: 'ipad', tool: 'Read' });
  const page = sse((await live).text);
  // Twice: as it opened, Deny only (the channel had not said it delivers Allow), and again
  // at once when the heartbeat said allow (board 135a8fd5), now with Allow.
  assert.deepEqual(page.filter(e => e.event === 'permission').map(e => [e.data.requestId, e.data.canAllow]), [['ABCDE', false], ['ABCDE', true]]);
  assert.deepEqual(page.filter(e => e.event === 'permission-closed').map(e => e.data.state), ['allowed']);
  assert.deepEqual(page.filter(e => e.event === 'message').map(e => e.data.kind), ['permission', 'verdict']);
  const sock = ndjson((await inbound).text);
  assert.deepEqual(sock.filter(l => l.type === 'verdict').map(l => [l.requestId, l.behavior, l.device, l.answeredAt]), [['ABCDE', 'allow', 'ipad', env.clock.t]]);
  assert.ok(!sock.some(l => l.type === 'message'), 'the permission message itself is not inbound: the channel asked it');
  assert.equal((await tcp({ path: '/api/chat/status', headers: { cookie: env.phone } })).json.state, 'online');
  // Leave the shared devices as they were.
  await call({ socketPath: env.adminPath, method: 'POST', path: '/admin/approver', body: { device: 'ipad', on: false } });
});

test('status: online, waiting on you, slow after 10 minutes unanswered, offline when the heartbeat is stale', async () => {
  const socketStatus = { channelConnected: true, lastHeartbeatAt: 10, helloAt: 5 };
  const fake = { openPermissions: () => [], lastJarvisAt: () => 100, lastJeffAt: () => 50, publicPermission: p => p };
  assert.equal(chatState({ socket: socketStatus, store: fake, now: 1000 }).state, 'online');
  assert.equal(chatState({ socket: socketStatus, store: { ...fake, lastJeffAt: () => 200 }, now: 200 + SLOW_AFTER_MS }).state, 'slow');
  assert.equal(chatState({ socket: socketStatus, store: { ...fake, lastJeffAt: () => 200 }, now: 200 + SLOW_AFTER_MS - 1 }).state, 'online');
  assert.equal(chatState({ socket: socketStatus, store: { ...fake, openPermissions: () => [{ openedAt: 7 }] }, now: 1000 }).state, 'waiting on you');
  const off = chatState({ socket: { channelConnected: false, lastHeartbeatAt: 10, helloAt: 5 }, store: fake, now: 1000 });
  assert.equal(off.state, 'offline');
  assert.equal(off.since, 10);
  // A turn of the lead's (lib/lead-turn.mjs): its flag, times and count by name, and nothing else of it.
  const bare = chatState({ socket: socketStatus, store: fake, now: 1000 });
  assert.equal('turn' in bare, false);
  const busy = chatState({ socket: socketStatus, store: fake, now: 1000, turn: { running: true, since: 3, lastStepAt: 4, steps: 5, tool: 'Bash', command: 'ls' } });
  assert.deepEqual(busy, { turn: { running: true, since: 3, lastStepAt: 4, steps: 5 }, ...bare });
  // Over the wire.
  env.clock.t += HEARTBEAT_FRESH_MS;
  const r = await tcp({ path: '/api/chat/status', headers: { cookie: env.phone } });
  assert.equal(r.json.state, 'offline');
  assert.equal(r.json.channelConnected, false);
  const taken = await stranger({ method: 'POST', path: '/v1/hello', body: { pid: 300 } });
  assert.equal(taken.status, 200);
  env.token = taken.json.token;
  // The new channel named no relay mode, after one that said allow: that change is reported too.
  assert.deepEqual(env.events.slice(-2).map(e => e.kind), ['client-replaced', 'approvals-relay']);
  assert.deepEqual(env.events.at(-1), { kind: 'approvals-relay', relay: 'unknown', previous: 'allow' });
  assert.equal((await tcp({ path: '/api/chat/status', headers: { cookie: env.phone } })).json.state, 'online');
  const s = await stranger({ path: '/v1/status' });
  assert.ok(!('pid' in s.json), 'the pid is not on the wire');
  // Not a substring check: the random epoch is in this answer and can hold "300" (a flake seen 2026-11-11).
  assert.ok(!/(^|[^0-9a-z])300([^0-9a-z]|$)/i.test(s.text), 'the pid is nowhere in the answer');
  assert.equal(s.json.channelConnected, true);
  assert.equal(s.json.epoch, env.store.epoch);
  const page = await tcp({ path: '/api/chat/status', headers: { cookie: env.phone } });
  assert.ok(!('pid' in page.json) && !page.text.includes('"pid"'));
});

test('a PDF from the page: sniffed by %PDF-, never text, never dressed as a photo; served as a download; four files a message across photos and PDFs; the channel fetches it as a pdf', async () => {
  const up = (type, body, name) => tcp({ method: 'POST', path: `/api/chat/attachments${name ? `?name=${encodeURIComponent(name)}` : ''}`, headers: { cookie: env.phone, 'content-type': type }, body });
  const words = await up('application/pdf', Buffer.from('not a pdf at all, just words'));
  assert.equal(words.status, 415, 'the bytes decide');
  assert.deepEqual(words.json, { error: 'the file is not an image or a pdf' }, 'the page is never told of txt or md');
  assert.equal((await up('application/pdf', PNG)).status, 415, 'a photo sent as a pdf');
  assert.equal((await up('image/png', PDF)).status, 415, 'a pdf sent as a photo');
  assert.equal((await up('text/plain', Buffer.from('plain text is not taken from the page'))).status, 415);
  const files = await readdir(join(env.dir, 'chat', 'files')).catch(() => []);
  const before = files.length;
  assert.equal((await up('application/pdf', Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)])).catch(() => ({ status: 413 }))).status, 413, 'over 10 MB');
  const pdf = await up('application/pdf', PDF, 'Q3 plan, "final" é.pdf');
  assert.equal(pdf.status, 200, pdf.text);
  assert.equal(pdf.json.type, 'application/pdf');
  assert.equal(pdf.json.bytes, PDF.length);
  assert.equal((await readdir(join(env.dir, 'chat', 'files'))).length, before + 1, 'the refused uploads left no file behind');
  assert.equal((await tcp({ path: `/api/chat/attachments/${pdf.json.id}`, headers: { cookie: env.ipad } })).status, 404, 'still its uploader\'s alone');
  // Four files at most on a message, photos and PDFs together.
  const ids = [pdf.json.id];
  for (let i = 0; i < 4; i++) ids.push((await up(i % 2 ? 'application/pdf' : 'image/jpeg', i % 2 ? PDF : JPEG)).json.id);
  const five = await tcp({ method: 'POST', path: '/api/chat/messages', headers: { cookie: env.phone }, body: { clientId: 'page-pdf-5', text: 'five', attachmentIds: ids } });
  assert.equal(five.status, 400, 'a fifth file is refused');
  const inbound = unixStream({ path: `/v1/inbound?after=${env.store.seq}`, ms: 300 });
  await new Promise(r => setTimeout(r, 40));
  const sent = await tcp({ method: 'POST', path: '/api/chat/messages', headers: { cookie: env.phone }, body: { clientId: 'page-pdf-4', text: 'the plan', attachmentIds: ids.slice(0, 4) } });
  assert.equal(sent.status, 200, sent.text);
  const got = await tcp({ path: `/api/chat/attachments/${pdf.json.id}`, headers: { cookie: env.ipad } });
  assert.equal(got.status, 200);
  assert.equal(got.headers['content-type'], 'application/pdf');
  assert.equal(got.headers['content-disposition'], `attachment; filename="Q3 plan_ _final_ _.pdf"; filename*=UTF-8''Q3%20plan%2C%20%22final%22%20%C3%A9.pdf`);
  assert.equal(got.headers['x-content-type-options'], 'nosniff');
  assert.equal(got.headers['cache-control'], 'private, no-store');
  assert.match(got.headers['content-security-policy'], /sandbox/);
  assert.ok(got.buf.equals(PDF));
  // A photo on the same message still shows inline.
  assert.equal((await tcp({ path: `/api/chat/attachments/${ids[1]}`, headers: { cookie: env.ipad } })).headers['content-disposition'], 'inline');
  // The channel's side: the inbound line lists the pdf, and its fetch gets the bytes.
  const line = ndjson((await inbound).text).find(l => l.type === 'message' && l.text === 'the plan');
  assert.ok(line, 'the message reached the channel');
  const atts = line.attachments;
  assert.deepEqual(atts.map(a => a.type), ['application/pdf', 'image/jpeg', 'application/pdf', 'image/jpeg']);
  const fetched = await unix({ path: `/v1/attachment/${pdf.json.id}` });
  assert.equal(fetched.status, 200);
  assert.equal(fetched.headers['content-type'], 'application/pdf');
  assert.equal(fetched.headers['content-disposition'], 'attachment');
  assert.ok(fetched.buf.equals(PDF));
  assert.equal(fetched.buf.subarray(0, 5).toString('latin1'), '%PDF-', 'what the channel\'s sniffKind looks for');
});

test('a superseded inbound stream gets one last line and closes; a revoke shuts the device out and ends its streams at once, or on the next ping; the login header is a second factor on every route, pairing included', async () => {
  const first = unixStream({ path: '/v1/inbound?after=0', ms: 400 });
  await new Promise(r => setTimeout(r, 40));
  const second = unixStream({ path: '/v1/inbound?after=999', ms: 100 });
  const got = await first;
  const lines = ndjson(got.text);
  assert.deepEqual(lines.at(-1), { type: 'superseded' }, 'the holder\'s own second stream supersedes its first; nobody replaced it');
  await second;
  // Revoke the iPad from the phone, while the iPad holds a stream open: the stream
  // ends with a `revoked` event right away, long before its 2 s timeout.
  const list = await tcp({ path: '/api/devices', headers: { cookie: env.phone } });
  const ipad = list.json.devices.find(d => d.name === 'ipad');
  // On a router whose pings are a minute apart, so only the revoke itself can end
  // the stream in time (the ping's own re-check is proven below).
  const slow = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: {}, now: () => env.clock.t, onEvent: e => env.events.push(e), log: () => {}, pingMs: 60e3 });
  const slowSrv = createServer((req, res) => slow.handler(req, res));
  await new Promise(r => slowSrv.listen(0, '127.0.0.1', r));
  const slowPort = slowSrv.address().port;
  try {
    const t0 = Date.now();
    const ipadStream = stream({ port: slowPort, path: '/api/chat/stream', headers: { cookie: env.ipad }, ms: 2000 });
    await new Promise(r => setTimeout(r, 40));
    assert.equal(slow.streaming().size, 1);
    assert.equal((await call({ port: slowPort, method: 'DELETE', path: `/api/devices/${ipad.id}`, headers: { cookie: env.phone, origin: 'https://evil.example' } })).status, 403);
    const del = await call({ port: slowPort, method: 'DELETE', path: `/api/devices/${ipad.id}`, headers: { cookie: env.phone } });
    assert.equal(del.status, 200);
    assert.equal(del.headers['set-cookie'], undefined, 'revoking another device leaves the caller\'s own cookie alone');
    const ended = await ipadStream;
    assert.ok(Date.now() - t0 < 1500, 'the stream ended on the revoke, not on the timeout');
    assert.deepEqual(sse(ended.text).at(-1), { comment: null, event: 'revoked', data: { reason: 'revoked' } });
    assert.equal(slow.streaming().size, 0, 'no stream is left for the revoked device');
  } finally {
    await new Promise(r => slowSrv.close(r));
  }
  assert.equal((await tcp({ path: '/api/chat/status', headers: { cookie: env.ipad } })).status, 401);
  assert.ok(env.events.some(e => e.kind === 'revoked' && e.device.name === 'ipad'));
  // The login header.
  const strict = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { chat: { login: 'owner@example.com' } }, now: () => env.clock.t, log: () => {} });
  const srv = createServer((req, res) => strict.handler(req, res));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    assert.equal((await call({ port, path: '/api/chat/status', headers: { cookie: env.phone } })).status, 403);
    assert.equal((await call({ port, path: '/api/chat/status', headers: { cookie: env.phone, 'tailscale-user-login': 'Owner@Example.com' } })).status, 200);
    assert.equal((await call({ port, path: '/api/chat/status', headers: { cookie: env.phone, 'tailscale-user-login': 'someone@example.com' } })).status, 403);
    assert.equal((await call({ port, path: '/api/chat/status', headers: { 'tailscale-user-login': 'owner@example.com' } })).status, 401, 'the header alone is nothing');
    // Pairing too: without the header nobody can even ask for a code or collect a cookie.
    assert.equal((await call({ port, method: 'POST', path: '/api/pair/start', body: { name: 'intruder' } })).status, 403);
    assert.equal((await call({ port, method: 'POST', path: '/api/pair/start', body: { name: 'intruder' }, headers: { 'tailscale-user-login': 'someone@example.com' } })).status, 403);
    assert.equal(env.devices.pendingCode(), null, 'no pairing was started');
    assert.equal((await call({ port, path: '/api/pair/status' })).status, 403);
    assert.deepEqual((await call({ port, path: '/api/pair/status', headers: { 'tailscale-user-login': 'owner@example.com' } })).json, { state: 'none', expiresAt: null });
  } finally {
    await new Promise(r => srv.close(r));
  }
  assert.ok(env.routes.owns('/api/chat/messages') && env.routes.owns('/api/pair/start') && env.routes.owns('/api/devices/abc') && !env.routes.owns('/api/dashboard'));
  assert.equal(inboundEvent({ from: 'jarvis', kind: 'chat', text: 'x' }), null);
  // A revoke that bypasses the route (the store itself) still ends the device's
  // stream: each ping re-checks the device.
  const phone = env.devices.list().find(d => d.name === 'phone');
  const t1 = Date.now();
  const phoneStream = stream({ port: env.port, path: '/api/chat/stream', headers: { cookie: env.phone }, ms: 2000 });
  await new Promise(r => setTimeout(r, 40));
  assert.equal((await env.devices.revoke(phone.id, 'test')).ok, true);
  const gone = await phoneStream;
  assert.ok(Date.now() - t1 < 1500, 'ended within a ping (60 ms here), not at the timeout');
  assert.deepEqual(sse(gone.text).at(-1), { comment: null, event: 'revoked', data: { reason: 'revoked' } });
  assert.equal(env.routes.streaming().size, 0);
});

test('a stale approved pairing never outlives a revoke: a paired device cannot start one, pair/status clears its pairing cookie, a revoke drops an approved one, and revoking itself clears the device cookie', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-stale-'));
  const devices = createDeviceStore({ path: join(dir, 'devices.json'), now: () => env.clock.t });
  await devices.load();
  const routes = createChatRoutes({ store: env.store, devices, socket: env.socket, config: {}, now: () => env.clock.t, log: () => {}, pingMs: 60e3 });
  const srv = createServer((req, res) => routes.handler(req, res));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const http = opts => call({ port, ...opts });
  try {
    // A phone paired the usual way.
    const s1 = await devices.start('phone');
    await devices.approve(s1.code, { by: 'test' });
    const got = await devices.status(`${PAIR_COOKIE_NAME}=${s1.pairToken}`);
    const phone = `${COOKIE_NAME}=${got.token}`;
    // It cannot ask for a pairing of its own while paired.
    const again = await http({ method: 'POST', path: '/api/pair/start', body: { name: 'phone again' }, headers: { cookie: phone } });
    assert.equal(again.status, 409);
    assert.deepEqual(again.json, { error: 'this device is already paired' });
    assert.equal(devices.pendingCode(), null, 'no pairing was started');
    // A pairing it got before that rule (or past it) and that was approved: its
    // pairing cookie is cleared the next time it asks, and the approval waits.
    const s2 = await devices.start('phone again');
    await devices.approve(s2.code, { by: 'test' });
    const stale = `${PAIR_COOKIE_NAME}=${s2.pairToken}`;
    const already = await http({ path: '/api/pair/status', headers: { cookie: `${phone}; ${stale}` } });
    assert.equal(already.json.already, true);
    assert.deepEqual(already.headers['set-cookie'], ['__Host-jos-pair=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0']);
    // The phone revokes itself: its own cookie is cleared, and the approved
    // pairing goes with the revoke.
    const del = await http({ method: 'DELETE', path: `/api/devices/${got.device.id}`, headers: { cookie: phone } });
    assert.equal(del.status, 200);
    assert.deepEqual(del.headers['set-cookie'], ['__Host-jos=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0']);
    // A browser that kept the stale pairing cookie (one that missed the clearing) gets nothing.
    const after = await http({ path: '/api/pair/status', headers: { cookie: `${phone}; ${stale}` } });
    assert.deepEqual(after.json, { state: 'none', expiresAt: null });
    assert.equal(after.headers['set-cookie'], undefined);
    assert.equal(devices.list().filter(d => !d.revokedAt).length, 0, 'no device was minted from the stale pairing');
    // A pairing still waiting for its code is untouched by a revoke.
    const s3 = await devices.start('ipad');
    const s4 = await devices.start('ipad2');
    assert.equal(s4.status, 409);
    await devices.approve(s3.code, { by: 'test' });
    const ipad = await devices.status(`${PAIR_COOKIE_NAME}=${s3.pairToken}`);
    const s5 = await devices.start('mac');
    assert.equal((await devices.revoke(ipad.device.id, 'test')).ok, true);
    assert.equal(devices.pendingCode(), s5.code, 'an unapproved pairing survives a revoke');
  } finally {
    await new Promise(r => srv.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});
