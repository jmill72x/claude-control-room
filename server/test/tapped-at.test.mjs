// When he tapped Send, when it arrived, and which lines of the server's stand in front of his words, as
// fields of their own beside the text (board 1b2a0e06; lib/chat-late.mjs tapTimes, lib/chat-socket.mjs
// wayOf): what they hold, that they decide nothing, and that a channel which doesn't know them works as
// before. The channel's own code is run where it is on this machine: the released one, and no other unless
// CCR_CHANNEL_SRC names its server.mjs by its full path, since a half-built channel is not this repo's to pass.
// Every word and id here is invented; nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { importAway } from './helpers/channel-away.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';
import { composedAtOf, leadTimes, sendMeta, STALE_SEND_MS, tapTimes } from '../lib/chat-late.mjs';
import { leadCopy, NOTE_KINDS } from '../lib/lead-text.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createSocketRouter, historyMessage, leadMessage, toInbound } from '../lib/chat-socket.mjs';

const T = Date.UTC(2026, 11, 31, 15, 0);
const MIN = 60e3;
const FIELDS = ['deviceTappedAt', 'serverArrivedAt', 'serverNotes'];
const without = line => Object.fromEntries(Object.entries(line).filter(([k]) => !FIELDS.includes(k)));
const three = line => FIELDS.map(k => line[k]);
const say = (text, meta, more = {}) => ({ seq: 3, id: 'm_fern', at: T, from: 'jeff', kind: 'chat', text, device: 'a tablet', meta, ...more });

test('the two times, each by its own clock: what the device said, or null, and when the server stored it', () => {
  assert.deepEqual(tapTimes(say('a', { tappedAt: T - 900 })), { deviceTappedAt: T - 900, serverArrivedAt: T });
  assert.deepEqual(tapTimes(say('a', { tappedAt: T - 9 * MIN, composedAt: T - 9 * MIN })), { deviceTappedAt: T - 9 * MIN, serverArrivedAt: T });
  // Stored before tappedAt was kept: a late one has its composedAt.
  assert.deepEqual(tapTimes(say('a', { composedAt: T - 9 * MIN })), { deviceTappedAt: T - 9 * MIN, serverArrivedAt: T });
  // Nothing said, or nothing that can be one: null, never the arrival under the device's name.
  for (const meta of [null, undefined, {}, { shortcut: { key: 'k', via: 'share' } }, { tappedAt: T + 1 }, { tappedAt: 5 }, { tappedAt: String(T) }, { tappedAt: T - 0.5 }]) {
    assert.deepEqual(tapTimes(say('a', meta)), { deviceTappedAt: null, serverArrivedAt: T }, JSON.stringify(meta));
  }
  assert.deepEqual(tapTimes({ from: 'jeff', kind: 'chat', meta: { tappedAt: T } }), { deviceTappedAt: null, serverArrivedAt: null });
  // A device whose clock is ahead: no later than the arrival, so its time says nothing.
  const ahead = composedAtOf({ composedAt: T + 40 * MIN }, T);
  assert.deepEqual(tapTimes(say('a', sendMeta(ahead, T))), { deviceTappedAt: T, serverArrivedAt: T });
});

test('on the stream and in the catch-up, not in the history, and only on his own messages', () => {
  const m = say('Water the fern.', { tappedAt: T - 800, voice: { seconds: 4, edited: false } });
  assert.deepEqual(three(toInbound(m, { sentAt: T })), [T - 800, T, ['voice']]);
  assert.deepEqual(three(toInbound(say('C&P', { tappedAt: T - 800 }))), [T - 800, T, []], 'none in front, and said so');
  // Handed over later: the line's own time moves, the arrival doesn't.
  const later = toInbound(m, { sentAt: T + 9 * MIN });
  assert.deepEqual([later.at, later.composedAt, ...three(later)], [T + 9 * MIN, T - 800, T - 800, T, ['late', 'voice']]);
  assert.deepEqual(three(leadMessage(m, T + MIN)), [T - 800, T, ['catch-up', 'voice']]);
  assert.deepEqual(leadMessage(say('C&P', null), T + 9 * MIN).serverNotes, ['catch-up', 'late']);
  for (const other of [historyMessage(m), leadMessage({ ...m, from: 'jarvis' }, T), leadMessage({ ...m, from: 'jarvis', meta: { routine: 'brief' } }, T),
    toInbound({ seq: 4, id: 'm_v', at: T, from: 'jeff', kind: 'verdict', meta: { requestId: 'abcde', behavior: 'allow', answeredAt: T } })]) {
    for (const f of FIELDS) assert.equal(f in other, false, `${other.type ?? other.from}: ${f}`);
  }
  assert.ok(NOTE_KINDS.every(k => /^[a-z]+(?:-[a-z]+)*$/.test(k)), 'plain words, for a tag');
});

test('whatever time a device gives, the three fields stand beside what the line says without them: its times, its late mark and its words', () => {
  const came = { wrote: ['m_a'], more: 1, allowed: 1 };
  for (const tapped of [undefined, T + MIN, T, T - 1, T - 20e3, T - STALE_SEND_MS, T - STALE_SEND_MS - 1, T - 40 * MIN, 5]) {
    const m = say('C&P', tapped === undefined ? null : { tappedAt: tapped });
    for (const sentAt of [T - MIN, T, T + 1, T + 45e3, T + STALE_SEND_MS, T + STALE_SEND_MS + 1, T + 90 * MIN]) for (const since of [null, came]) {
      const line = toInbound(m, { sentAt, came: since }), { at, composedAt } = leadTimes(m, sentAt);
      const { text } = leadCopy(m, sentAt, null, since);
      assert.deepEqual(without(line), { type: 'message', seq: 3, id: 'm_fern', at, ...(composedAt === null ? {} : { composedAt }), text, replyTo: null, device: 'a tablet', attachments: [] });
      // Late by the line's own rule and by no other: the fields never say on time where that says late.
      assert.equal(line.serverNotes.includes('late'), composedAt !== null);
      assert.equal(line.serverNotes.length === 0, line.text === 'C&P');
      assert.equal(line.serverArrivedAt, T);
    }
  }
});

// ---- a channel that doesn't know the fields ----

const RELEASED = join(homedir(), 'Projects/.worktrees/jarvis-release/jarvis-local/plugins/jarvis-channel/server.mjs');
// One named on purpose that isn't there fails the import below, and so the file: it is never skipped in silence.
const CHANNELS = [...(existsSync(RELEASED) ? [RELEASED] : []), ...(process.env.CCR_CHANNEL_SRC ? [process.env.CCR_CHANNEL_SRC] : [])];
const NONE = CHANNELS.length > 0 ? false : 'no jarvis channel on this machine';
const channels = await Promise.all(CHANNELS.map(async file => ({ file, code: await importAway(pathToFileURL(file).href) })));

test('the channel makes the same tag and the same words of a line with the fields as of one without', { skip: NONE }, () => {
  for (const { file, code } of channels) {
    let marked = 0;
    for (const m of [say('C&P', { tappedAt: T - 800 }), say('C&P', null), say('Water it.', { tappedAt: T, voice: { seconds: 4 } }), say('', { tappedAt: T }, { attachments: [{ id: 'f1', name: 'fern.png', type: 'image/png', bytes: 9 }] })]) {
      for (const sentAt of [T, T + 9 * MIN]) {
        const line = JSON.parse(JSON.stringify(toInbound(m, { sentAt })));
        const got = code.messageNotification(line).params;
        // A channel that knows them may say more, in attributes of its own; none of what it said changes.
        const { content, meta } = code.messageNotification(without(line)).params;
        assert.equal(got.content, content, file);
        assert.deepEqual({ ...got.meta, ...meta }, got.meta, file);
        // The attributes from which jarvis/cp_answer.py tells that a message is late.
        for (const k of ['late', 'written', 'ts']) assert.equal(got.meta[k], meta[k], `${code.VERSION}: ${k}`);
        if (got.meta.late === '1') marked += 1;
      }
    }
    assert.equal(marked, 4, `${code.VERSION}: the late half and no other`);
  }
});

const until = async (fn, what, ms = 10e3) => {
  const from = Date.now();
  for (;;) {
    const got = fn();
    if (got) return got;
    if (Date.now() - from > ms) throw new Error(`timed out waiting for ${what()}`);
    await new Promise(r => setTimeout(r, 20));
  }
};

// The channel as Claude Code runs it, on this server's own socket code: a home, a socket and a store that
// are this test's alone.
async function withChannel(file, run) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'tapped-')));
  await mkdir(join(home, '.local/state/jarvis/outbox'), { recursive: true, mode: 0o700 });
  const store = createChatStore({ dir: join(home, 'chat') });
  await store.load();
  // Handed to a session before this one and never answered: the catch-up's.
  const before = await store.append({ from: 'jeff', text: 'Is the gate shut?', device: 'a tablet', state: 'queued', meta: { tappedAt: Date.now() } });
  await store.ack(before.seq);
  const router = createSocketRouter({ store, log: () => {}, verifyRestart: async () => ({ ok: true }) });
  const server = createServer((req, res) => router.handler(req, res));
  const socket = join(home, 'c.sock');
  await new Promise(r => server.listen(socket, r));
  await chmod(socket, 0o600);
  const child = spawn(process.execPath, [file], {
    env: { PATH: process.env.PATH, HOME: home, JARVIS_CHANNEL_TEST: '1', JARVIS_CHANNEL_LAUNCH: 'jarvis-start', JARVIS_OS_SOCKET: socket, JARVIS_CHANNEL_READY_DELAY_MS: '50', JARVIS_CHANNEL_HEARTBEAT_MS: '200' },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  const gone = new Promise(r => child.on('exit', r)), out = [];
  let err = '';
  child.stderr.on('data', c => { err += c; });
  createInterface({ input: child.stdout }).on('line', l => out.push(JSON.parse(l)));
  const write = o => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...o })}\n`);
  const tags = () => out.filter(o => o.method === 'notifications/claude/channel').map(o => o.params);
  try {
    write({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'a test', version: '0' } } });
    await until(() => out.find(o => o.id === 1), () => `initialize: ${err}`);
    write({ method: 'notifications/initialized' });
    await run({ store, before, tags, tagOf: id => until(() => tags().find(t => t.meta.message_id === id), () => `the tag of ${id}: ${err}`) });
  } finally {
    child.kill();
    await gone;
    await new Promise(r => { server.close(r); server.closeAllConnections(); });
    await rm(home, { recursive: true, force: true });
  }
}

test('the channel itself, run on this server: the catch-up, a message of now, a late one and a spoken one arrive with the tag and words they always had, and are acked', { skip: NONE, timeout: 120e3 }, async () => {
  for (const { file, code } of channels) {
    await withChannel(file, async ({ store, before, tags, tagOf }) => {
      const v = code.VERSION, iso = ms => new Date(ms).toISOString();
      const caught = await tagOf(before.id);
      assert.equal(caught.meta.catch_up, '1', v);
      assert.ok(caught.content.endsWith(`[${iso(before.at)}] jeff: Is the gate shut? (id: ${before.id})`), `${v}: ${caught.content}`);
      const send = (text, meta) => store.append({ from: 'jeff', text, device: 'a tablet', state: 'queued', meta });
      const now = await send('C&P', { tappedAt: Date.now() - 300 });
      const tag = await tagOf(now.id);
      assert.equal(tag.content, 'C&P', v);
      for (const [k, is] of Object.entries({ chat_id: 'jos', user: 'jeff', device: 'a tablet', ts: iso(now.at), seq: String(now.seq), late: undefined, written: undefined })) assert.equal(tag.meta[k], is, `${v}: ${k}`);
      const tapped = Date.now() - 20 * MIN;
      const old = await send('C&P 2', { tappedAt: tapped, composedAt: tapped });
      const oldTag = await tagOf(old.id);
      assert.deepEqual([oldTag.meta.late, oldTag.meta.written, oldTag.meta.ts], ['1', iso(tapped), iso(old.at)], v);
      assert.match(oldTag.content, /^\[Written [^\]]+ late\. Read it as of when it was written\.\]\n\nC&P 2$/, v);
      const spoken = await send('Water the fern.', { tappedAt: Date.now(), voice: { seconds: 4, edited: false } });
      assert.match((await tagOf(spoken.id)).content, /^\[Voice note from Jeff, 0:04, [^\]]+\]\n\nWater the fern\.$/, v);
      await until(() => store.deliveredSeq === spoken.seq, () => `${v}: the acks`);
      assert.equal(tags().length, 4, `${v}: each once, and nothing else`);
    });
  }
});

guardLivePort(test, assert);
