// The channel's socket, from the channel's end-to-end run (2026-11-11): the inbound
// replay pages through the whole backlog with no gap before the live messages, an
// ack moves the cursor only as far as was sent, `POST /v1/bye` frees the place at
// once, a holder whose stream closed and who then missed a heartbeat is stale at
// 20 s, and the holder's own re-hello supersedes its stream rather than replacing
// it. Each test gets its own store and router on a temp socket; every message here
// is invented, and nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { chmod, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatStore } from '../lib/chat-store.mjs';
import { createSocketRouter, HEARTBEAT_FRESH_MS, HEARTBEAT_MISSED_MS, REPLAY_PAGE, SESSION_HEADER, INBOUND_BUFFER_MAX, QUICK_RESTART_MS, restartNotice } from '../lib/chat-socket.mjs';

const call = ({ socketPath, method = 'GET', path, headers = {}, body }) => new Promise((resolve, reject) => {
  const raw = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const req = request({ socketPath, method, path, headers: { ...(raw ? { 'Content-Type': 'application/json', 'Content-Length': raw.length } : {}), ...headers } }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let json = null;
      try { json = JSON.parse(text); } catch { json = null; }
      resolve({ status: res.statusCode, text, json });
    });
  });
  req.on('error', reject);
  if (raw) req.write(raw);
  req.end();
});

// A streaming GET held open until `close()` (or until the server ends it).
// `paused` reads nothing until `resume()`: a holder that has stopped reading.
function openStream({ socketPath, path, headers, paused = false }) {
  let text = '';
  let req;
  let response = null;
  const ended = new Promise((resolve, reject) => {
    req = request({ socketPath, method: 'GET', path, headers }, res => {
      response = res;
      if (paused) res.pause();
      res.setEncoding('utf8');
      res.on('data', c => { text += c; });
      res.on('end', () => resolve('server'));
      res.on('close', () => resolve('closed'));
    });
    req.on('error', err => (err.code === 'ECONNRESET' ? resolve('closed') : reject(err)));
    req.end();
  });
  // Whole lines only: a line still arriving is left for the next look.
  return { lines: () => text.slice(0, text.lastIndexOf('\n') + 1).split('\n').filter(Boolean).map(l => JSON.parse(l)), ended, close: () => { req.destroy(); return ended; }, resume: () => response?.resume(), started: () => response !== null };
}
// How a stream ended, or 'still open' after a second.
const endedSoon = st => Promise.race([st.ended, new Promise(r => setTimeout(() => r('still open'), 1000).unref())]);
const until = async (fn, what, ms = 2000) => {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
};

async function setup({ wrap = s => s, router = {} } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'chat-sock-'));
  const clock = { t: 1794380000000 };
  const events = [];
  const logs = [];
  const store = createChatStore({ dir: join(dir, 'chat'), now: () => clock.t });
  await store.load();
  const socket = createSocketRouter({ store: wrap(store), now: () => clock.t, onEvent: e => events.push(e), log: l => logs.push(l), pingMs: 60e3, verifyRestart: async () => ({ ok: true }), ...router });
  const socketPath = join(dir, 's.sock');
  // `pending`: handlers not yet returned (an inbound one returns once its replay ends).
  const srv = createServer(async (req, res) => { env.pending++; try { await socket.handler(req, res); } finally { env.pending--; } });
  await new Promise(r => srv.listen(socketPath, r));
  const env = { dir, clock, events, logs, store, socket, socketPath, token: null, streams: [], pending: 0 };
  env.call = opts => call({ socketPath, ...opts, headers: { ...(env.token ? { [SESSION_HEADER]: env.token } : {}), ...(opts.headers ?? {}) } });
  env.stranger = opts => call({ socketPath, ...opts });
  env.hello = async (body = { pid: 100 }) => { const h = await env.call({ method: 'POST', path: '/v1/hello', body }); if (h.status === 200) env.token = h.json.token; return h; };
  env.inbound = (after, { paused = false } = {}) => { const s = openStream({ socketPath, path: `/v1/inbound${after === undefined ? '' : `?after=${after}`}`, headers: { [SESSION_HEADER]: env.token }, paused }); env.streams.push(s); return s; };
  env.ack = seq => env.call({ method: 'POST', path: '/v1/ack', body: { seq, epoch: store.epoch } });
  env.done = async () => {
    for (const s of env.streams) await s.close();
    await new Promise(r => srv.close(r));
    await rm(dir, { recursive: true, force: true });
  };
  return env;
}
const msgs = lines => lines.filter(l => l.type === 'message');

// The channel keeps a reply and says it again after a 5xx, and gives it up after a 4xx.
test('a reply whose file can\'t be written is answered 500, leaves no file behind however often it comes, and goes whole once there is room', async () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64').toString('base64');
  const state = { full: 0 };
  const env = await setup({ wrap: s => Object.assign(Object.create(s), {
    putAttachment: async a => { if (state.full === 1 && a.name === 'b.png') throw Object.assign(new Error('ENOSPC: no space left, write /private/somewhere'), { code: 'ENOSPC' }); return s.putAttachment(a); },
    append: async m => { if (state.full === 2) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); return s.append(m); }
  }) });
  const error = console.error;
  console.error = () => {};
  try {
    await env.hello();
    const files = () => readdir(join(env.dir, 'chat', 'files'));
    const file = name => ({ name, type: 'image/png', data: PNG });
    const reply = (list = [file('a.png'), file('b.png')]) => env.call({ method: 'POST', path: '/v1/reply', body: { clientId: 'r-1', text: 'The fern, twice', files: list } });
    for (state.full of [1, 1, 2]) {
      const r = await reply();
      assert.deepEqual([r.status, r.json], [500, { error: 'internal error' }]);
      assert.deepEqual(await files(), [], 'the first of the two is gone as well');
    }
    state.full = 0;
    // What the store itself refuses stays final, and leaves nothing either.
    const bad = await reply([file('a.png'), { name: 'b.png', type: 'image/png', data: 'bm8=' }]);
    assert.deepEqual([bad.status, (await files()).length], [415, 0]);
    assert.equal((await reply()).status, 200);
    assert.equal((await reply()).json.duplicate, true);
    assert.equal((await files()).length, 2);
    // The store's own write, refused by the disk itself.
    await chmod(join(env.dir, 'chat', 'files'), 0o500);
    const shut = await env.call({ method: 'POST', path: '/v1/reply', body: { clientId: 'r-2', text: 'One more', files: [file('c.png')] } });
    await chmod(join(env.dir, 'chat', 'files'), 0o700);
    assert.equal(shut.status, 500);
  } finally { console.error = error; await env.done(); }
});

test('GET /v1/status says when the lead last answered the owner: a card, a brief, a digest and a reply to an event don\'t count, and with no answer at all it is null', async () => {
  const env = await setup();
  try {
    const last = async () => { const r = await env.stranger({ path: '/v1/status' }); assert.equal(r.status, 200); assert.ok('lastAnswerAt' in r.json, 'always there, by this name'); return r.json.lastAnswerAt; };
    const later = () => { env.clock.t += 60e3; };
    assert.equal(await last(), null, 'an empty thread');
    const asked = await env.store.append({ from: 'jeff', text: 'Is the fern watered?', state: 'queued' });
    assert.equal(await last(), null, 'he asked, and has no answer yet');
    later();
    await env.store.append({ from: 'jarvis', text: 'An invented brief.', meta: { routine: 'brief' } });
    await env.store.append({ from: 'jarvis', text: 'An invented digest.', meta: { routine: 'digest' } });
    // A card is stored as the lead's own message, of the kind permission.
    const card = async requestId => { later(); await env.store.openPermission({ requestId, tool: 'Bash', description: 'Water the fern', inputPreview: '{}' }); };
    await card('abcde');
    assert.equal(env.store.newest(1)[0].kind, 'permission');
    assert.equal(env.store.newest(1)[0].from, 'jarvis');
    assert.equal(await last(), null, 'a card that waits is no answer');
    const event = await env.store.append({ from: 'system', kind: 'event', text: 'An invented event.' });
    later();
    await env.store.append({ from: 'jarvis', text: 'Looking at it.', replyTo: event.id });
    assert.equal(await last(), null);
    later();
    const answer = await env.store.append({ from: 'jarvis', text: 'It is.', replyTo: asked.id });
    assert.equal(await last(), answer.at);
    later();
    await env.store.append({ from: 'jarvis', text: 'Still looking.', replyTo: event.id });
    await env.store.append({ from: 'jeff', text: 'And the moss?', state: 'queued' });
    await card('abcdf');
    assert.equal(await last(), answer.at, 'and what came after it doesn\'t move it, a card after his next message either');
    assert.equal(env.store.lastJarvisAt(), env.clock.t, 'the page\'s slow state counts the card, as before');
  } finally { await env.done(); }
});

test('replay sends every queued message after the cursor, past one page of 100, each once and in order; the ack then marks them all delivered', async () => {
  const env = await setup();
  try {
    // 250 of the owner's messages with a reply of the lead's after every 25th: three
    // pages of 100 by seq, the replies on the store but not on the stream.
    let owner = 0;
    for (let i = 1; i <= 250; i++) {
      await env.store.append({ from: 'jeff', text: `q${i}`, state: 'queued' });
      owner++;
      if (i % 25 === 0) await env.store.append({ from: 'jarvis', text: `a${i}` });
    }
    assert.ok(env.store.seq > 2 * REPLAY_PAGE, 'more than two pages queued');
    assert.equal((await env.hello()).json.cursor, 0);
    const s = env.inbound(0);
    await until(() => msgs(s.lines()).length >= owner, 'the whole backlog');
    await new Promise(r => setTimeout(r, 30));
    const got = msgs(s.lines());
    assert.equal(got.length, owner, 'every queued message, not the first 100');
    assert.deepEqual(got.map(l => l.text), Array.from({ length: owner }, (_, i) => `q${i + 1}`), 'each once, oldest first');
    const seqs = got.map(l => l.seq);
    assert.ok(seqs.every((q, i) => i === 0 || q > seqs[i - 1]), 'seqs rising');
    // A live message after the backlog, then the ack of everything.
    const live = await env.store.append({ from: 'jeff', text: 'live', state: 'queued' });
    await until(() => msgs(s.lines()).some(l => l.text === 'live'), 'the live message');
    assert.deepEqual((await env.ack(live.seq)).json, { deliveredSeq: live.seq, epoch: env.store.epoch });
    assert.ok(env.store.list({ after: 0, limit: 100 }).concat(env.store.list({ after: 100, limit: 100 }), env.store.list({ after: 200, limit: 100 }))
      .filter(m => m.from === 'jeff').every(m => m.state === 'delivered'), 'all delivered');
    // Without `after` the stream starts at the cursor: nothing is replayed twice.
    const again = env.inbound();
    await new Promise(r => setTimeout(r, 40));
    assert.deepEqual(msgs(again.lines()), []);
  } finally { await env.done(); }
});

test('no live message falls between the replay and the subscription, and none comes twice', async () => {
  // A store whose afterLine(), on its first call, plays two live events through whoever
  // has subscribed by then: one the replay will also list (must come once) and one
  // past the store's end (must come after the replay, not lost and not early).
  let listener = null;
  let fired = false;
  let extra = null;
  const wrap = store => new Proxy(store, {
    get(target, prop) {
      if (prop === 'subscribe') return fn => { listener = fn; const off = target.subscribe(fn); return () => { listener = null; off(); }; };
      if (prop === 'afterLine') {
        return (n, limit) => {
          const out = target.afterLine(n, limit);
          if (!fired) {
            fired = true;
            const overlap = target.list({ after: 150, limit: 1 })[0];
            // At the store's clock: a message from 1970 would be sent marked late (board dacb4f5d).
            extra = { seq: target.seq + 1, id: 'm_zzzzzzzz', at: overlap.at, from: 'jeff', kind: 'chat', text: 'between', attachments: [] };
            if (listener) { listener({ type: 'message', message: overlap }); listener({ type: 'message', message: extra }); }
          }
          return out;
        };
      }
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    }
  });
  const env = await setup({ wrap });
  try {
    for (let i = 1; i <= 160; i++) await env.store.append({ from: 'jeff', text: `q${i}`, state: 'queued' });
    await env.hello();
    const s = env.inbound(0);
    await until(() => msgs(s.lines()).length >= 161, 'the backlog and the live one', 1000).catch(() => {});
    await new Promise(r => setTimeout(r, 30));
    const texts = msgs(s.lines()).map(l => l.text);
    assert.equal(texts.filter(t => t === 'q151').length, 1, 'the overlap once');
    assert.equal(texts.length, 161, 'all 160 and the live one');
    assert.deepEqual(texts.slice(0, 160), Array.from({ length: 160 }, (_, i) => `q${i + 1}`), 'the backlog in order, not cut short by the live one');
    assert.equal(texts.at(-1), 'between', 'the live one after the backlog');
  } finally { await env.done(); }
});

test('an ack moves the cursor only as far as this session has sent: not past the stream, not with no stream, not across a new hello', async () => {
  const env = await setup();
  try {
    for (let i = 1; i <= 5; i++) await env.store.append({ from: 'jeff', text: `q${i}`, state: 'queued' });
    await env.hello();
    // No stream yet: nothing was sent, so nothing is delivered.
    assert.deepEqual((await env.ack(5)).json, { deliveredSeq: 0, epoch: env.store.epoch });
    assert.ok(env.logs.some(l => /ack for seq 5 moved the cursor only to 0/.test(l)));
    assert.equal(env.store.list({ after: 0 }).filter(m => m.state === 'delivered').length, 0);
    // A stream from 0 sends 1-5; the ack of 3 moves the cursor to 3.
    const s = env.inbound(0);
    await until(() => msgs(s.lines()).length === 5, 'five lines');
    assert.equal((await env.ack(3)).json.deliveredSeq, 3);
    // A new hello starts from the cursor: what the old session sent counts no more.
    await env.hello();
    assert.equal((await env.ack(5)).json.deliveredSeq, 3, '4 and 5 went to the old session only');
    const s1 = env.inbound();
    await until(() => msgs(s1.lines()).length === 2, 'q4 and q5 again, from the cursor');
    assert.equal((await env.ack(5)).json.deliveredSeq, 5);
    await s1.close();
    await until(() => env.socket.status().streaming === false, 'the stream to close');
    // A message the store takes after the stream closed was never sent.
    await env.store.append({ from: 'jeff', text: 'q6', state: 'queued' });
    assert.equal((await env.ack(6)).json.deliveredSeq, 5, 'seq 6 came after the stream closed: never sent, never delivered');
    assert.equal(env.store.list({ after: 5 })[0].state, 'queued');
    // The channel may say it has messages already (`after` past the cursor): that
    // is its word, so an ack up to there moves the cursor, though nothing was sent.
    const s2 = env.inbound(6);
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(msgs(s2.lines()), []);
    assert.equal((await env.ack(6)).json.deliveredSeq, 6);
    await env.store.append({ from: 'jeff', text: 'q7', state: 'queued' });
    await until(() => msgs(s2.lines()).length === 1, 'q7 live');
    assert.equal((await env.ack(7)).json.deliveredSeq, 7);
    // Past the store's end it claims nothing.
    const s3 = env.inbound(999);
    await new Promise(r => setTimeout(r, 20));
    await env.store.append({ from: 'jeff', text: 'q8', state: 'queued' });
    await until(() => msgs(s3.lines()).length === 1, 'q8 after a claim past the end');
    assert.equal(msgs(s3.lines())[0].seq, 8);
    assert.equal((await env.ack(999)).json.deliveredSeq, 8, 'an ack past the store moves nothing past it');
  } finally { await env.done(); }
});

test('bye frees the place at once with no alert, and ends the inbound stream; it takes the token', async () => {
  const env = await setup();
  try {
    await env.hello();
    const s = env.inbound(0);
    await new Promise(r => setTimeout(r, 20));
    assert.equal((await env.stranger({ method: 'POST', path: '/v1/bye' })).status, 409, 'not without the token');
    assert.equal(env.socket.status().channelConnected, true);
    const bye = await env.call({ method: 'POST', path: '/v1/bye' });
    assert.equal(bye.status, 200);
    assert.deepEqual(bye.json, { ok: true });
    assert.equal(await endedSoon(s), 'server', 'the stream ended');
    assert.deepEqual(s.lines().at(-1), { type: 'bye' });
    assert.ok(env.logs.includes('chat: the channel said bye'));
    assert.deepEqual(env.socket.status(), { channelConnected: false, lastHeartbeatAt: null, helloAt: null, version: null, streaming: false });
    assert.equal((await env.call({ method: 'POST', path: '/v1/heartbeat' })).status, 409, 'the token died');
    // The restarted channel is let straight in: no wait, no refusal, no takeover alert.
    const next = await env.stranger({ method: 'POST', path: '/v1/hello', body: { pid: 200, startedAt: env.clock.t } });
    assert.equal(next.status, 200);
    assert.deepEqual(env.events, [], 'a clean bye and a new hello push nothing');
  } finally { await env.done(); }
});

test('a holder whose stream closed and who then missed a heartbeat is stale at 20 s; one with its stream open, or still beating, keeps 45 s', async () => {
  const env = await setup();
  try {
    await env.hello({ pid: 100 });
    // No stream ever opened: the 45 s rule alone.
    env.clock.t += HEARTBEAT_MISSED_MS + 5e3;
    assert.equal((await env.stranger({ method: 'POST', path: '/v1/hello', body: { pid: 200 } })).status, 409);
    assert.equal((await env.call({ method: 'POST', path: '/v1/heartbeat' })).status, 200);
    // A stream closed by the holder and a new one opened: the new one counts.
    const s0 = env.inbound(0);
    await new Promise(r => setTimeout(r, 20));
    await s0.close();
    await until(() => env.socket.status().streaming === false, 'the first stream to close');
    env.inbound(0);
    await until(() => env.socket.status().streaming === true, 'the second stream');
    env.clock.t += HEARTBEAT_MISSED_MS + 5e3;
    assert.equal(env.socket.status().channelConnected, true, 'a stream is open again: 45 s');
    assert.equal((await env.call({ method: 'POST', path: '/v1/heartbeat' })).status, 200);
    // A stream the holder closes itself, then a heartbeat: still alive.
    const s = env.inbound(0);
    await new Promise(r => setTimeout(r, 20));
    await s.close();
    await until(() => env.socket.status().streaming === false, 'the stream to close');
    env.clock.t += 10e3;
    assert.equal((await env.call({ method: 'POST', path: '/v1/heartbeat' })).status, 200);
    env.clock.t += HEARTBEAT_MISSED_MS - 1;
    assert.equal((await env.stranger({ method: 'POST', path: '/v1/hello', body: { pid: 200 } })).status, 409, 'just under 20 s since the last heartbeat');
    env.clock.t += 1;
    assert.equal(env.socket.status().channelConnected, false, 'stale at 20 s');
    const taken = await env.stranger({ method: 'POST', path: '/v1/hello', body: { pid: 200 } });
    assert.equal(taken.status, 200, 'the restart is let in');
    assert.deepEqual(env.events.map(e => e.kind), ['client-refused', 'client-refused', 'client-replaced'], 'a crash is still a takeover, alerted');
    assert.equal(env.events.at(-1).staleFor, HEARTBEAT_MISSED_MS);
    // The holder's own second stream supersedes its first; the first closing that
    // way is the server's doing and never marks the holder as gone.
    env.token = taken.json.token;
    const a = env.inbound(0);
    await new Promise(r => setTimeout(r, 20));
    const b = env.inbound(0);
    assert.equal(await endedSoon(a), 'server');
    assert.deepEqual(a.lines().at(-1), { type: 'superseded' });
    await new Promise(r => setTimeout(r, 20));
    env.clock.t += HEARTBEAT_FRESH_MS - 1;
    assert.equal(env.socket.status().channelConnected, true, 'b is open: 45 s, not 20');
    void b;
  } finally { await env.done(); }
});

test('the holder\'s re-hello ends its stream with `superseded`; a takeover after 45 s ends it with `replaced`', async () => {
  const env = await setup();
  try {
    await env.hello({ pid: 100 });
    const a = env.inbound(0);
    await new Promise(r => setTimeout(r, 20));
    await env.hello({ pid: 100 });
    assert.equal(await endedSoon(a), 'server');
    assert.deepEqual(a.lines(), [{ type: 'superseded' }]);
    const b = env.inbound(0);
    await new Promise(r => setTimeout(r, 20));
    env.clock.t += HEARTBEAT_FRESH_MS;
    const taken = await env.stranger({ method: 'POST', path: '/v1/hello', body: { pid: 200 } });
    assert.equal(taken.status, 200);
    assert.equal(await endedSoon(b), 'server');
    assert.deepEqual(b.lines(), [{ type: 'replaced' }]);
    assert.deepEqual(env.events.map(e => e.kind), ['client-replaced']);
  } finally { await env.done(); }
});

// Backpressure and the restart notice (Ultron's third 11-11 re-read).
const BIG = 30000;
const big = i => `${String(i).padStart(4, '0')}${'x'.repeat(BIG - 4)}`;
const cutLog = env => env.logs.find(l => /inbound stream was cut/.test(l));

test('the cap is 4 MB by default', () => {
  assert.equal(INBOUND_BUFFER_MAX, 4 * 1024 * 1024);
  assert.equal(QUICK_RESTART_MS, 5e3);
});

test('the notice\'s time is HH:MM in local time, zero-padded', () => {
  assert.equal(restartNotice(new Date(2026, 10, 11, 9, 5, 30).getTime()), 'Jarvis\'s channel restarted 09:05');
  assert.equal(restartNotice(new Date(2026, 10, 11, 23, 59).getTime()), 'Jarvis\'s channel restarted 23:59');
});

test('replay waits for drain: a 3 MB backlog to a slow reader stays under a 512 KB cap and arrives whole, in order', async () => {
  const env = await setup({ router: { inboundBufferMax: 512 * 1024 } });
  try {
    for (let i = 1; i <= 100; i++) await env.store.append({ from: 'jeff', text: big(i), state: 'queued' });
    await env.hello();
    const s = env.inbound(0, { paused: true });
    await until(() => s.started(), 'the stream to start');
    await new Promise(r => setTimeout(r, 150));
    assert.equal(cutLog(env), undefined, 'not cut while the reader is slow');
    assert.equal(env.pending, 1, 'the replay is waiting for drain, not done');
    assert.equal(env.socket.status().streaming, true);
    s.resume();
    await until(() => msgs(s.lines()).length >= 100, 'the whole backlog', 5000);
    const got = msgs(s.lines());
    assert.deepEqual(got.map(l => l.text.slice(0, 4)), Array.from({ length: 100 }, (_, i) => String(i + 1).padStart(4, '0')));
    assert.equal(cutLog(env), undefined);
    assert.equal(env.pending, 0, 'the replay finished');
    // Live messages still flow after a paced replay.
    await env.store.append({ from: 'jeff', text: 'live', state: 'queued' });
    await until(() => msgs(s.lines()).some(l => l.text === 'live'), 'the live message');
  } finally { await env.done(); }
});

// Ultron's L4 on pepper/replay-late (board 52301e7b): a message that arrives live while a
// slow replay waits for drain, and goes only after the replay has run past 5 minutes,
// waited as surely as one replayed after a restart: its line is marked late at the time
// it goes (lib/chat-late.mjs leadTimes), while the backlog sent before then is not.
test('a live message that arrives while a slow replay waits for drain, and goes more than 5 minutes later, is marked late', async () => {
  const env = await setup({ router: { inboundBufferMax: 512 * 1024 } });
  try {
    const T0 = env.clock.t;
    for (let i = 1; i <= 100; i++) await env.store.append({ from: 'jeff', text: big(i), state: 'queued' });
    await env.hello();
    const s = env.inbound(0, { paused: true });
    await until(() => s.started(), 'the stream to start');
    await new Promise(r => setTimeout(r, 150));
    assert.equal(env.pending, 1, 'the replay is waiting for drain');
    const live = await env.store.append({ from: 'jeff', text: 'C&P', state: 'queued' });
    assert.equal(live.at, T0);
    env.clock.t = T0 + 6 * 60e3;
    s.resume();
    await until(() => msgs(s.lines()).some(l => l.id === live.id), 'the live message', 5000);
    const got = msgs(s.lines());
    const line = got.find(l => l.id === live.id);
    assert.deepEqual([line.at, line.composedAt], [T0 + 6 * 60e3, T0], 'sent at 6 min, written (reached the server) at 0');
    assert.match(line.text, /^\[Written [^\]]+: 6 min late\. Read it as of when it was written\.\]\n\nC&P$/);
    assert.deepEqual([got[0].at, 'composedAt' in got[0]], [T0, false], 'the first of the backlog went at once, unmarked');
    assert.equal(got.at(-1).id, live.id, 'after the backlog, in seq order');
    assert.equal(cutLog(env), undefined);
  } finally { await env.done(); }
});

// Ultron's L3 (board 52301e7b): a clock set back since a message was stored hides its
// wait from leadTimes, so the stream says so in its log, once per stream.
test('a clock set back since messages were stored is logged once per stream, and nothing is marked', async () => {
  const env = await setup();
  try {
    const T0 = env.clock.t;
    for (const text of ['one', 'two']) await env.store.append({ from: 'jeff', text, state: 'queued' });
    env.clock.t = T0 - 3600e3;
    await env.hello();
    const s = env.inbound(0);
    await until(() => msgs(s.lines()).length >= 2, 'both messages');
    await env.store.append({ from: 'jeff', text: 'three', state: 'queued' });
    await until(() => msgs(s.lines()).length >= 3, 'the live one');
    assert.deepEqual(msgs(s.lines()).map(l => [l.text, 'composedAt' in l]), [['one', false], ['two', false], ['three', false]]);
    assert.deepEqual(env.logs.filter(l => /clock/.test(l)), ['chat: the inbound stream (logged once per stream): the server\'s clock reads up to 3600 s before the arrival of 1 owner message, set back since it was stored, so no wait can be measured and none is marked late']);
  } finally { await env.done(); }
});

test('a holder that stops reading is cut once its unsent bytes pass the cap, logged, not alerted; its reconnect from the cursor gets everything', async () => {
  const env = await setup({ router: { inboundBufferMax: 256 * 1024 } });
  try {
    await env.hello();
    const s = env.inbound(0, { paused: true });
    await until(() => env.socket.status().streaming === true, 'the stream');
    for (let i = 1; i <= 40; i++) await env.store.append({ from: 'jeff', text: big(i), state: 'queued' });
    await until(() => cutLog(env) !== undefined, 'the cut');
    assert.match(cutLog(env), /cut with \d+ bytes unsent \(the cap is 262144\)/);
    const unsent = Number(/with (\d+) bytes/.exec(cutLog(env))[1]);
    assert.ok(unsent > 256 * 1024 && unsent < 256 * 1024 + 2 * BIG, 'cut just past the cap, not after everything');
    assert.equal(env.socket.status().streaming, false);
    s.resume();
    assert.equal(await endedSoon(s), 'closed', 'the socket was destroyed, not ended after its buffer drained');
    assert.ok(msgs(s.lines()).length < 40, 'the stalled stream got only part');
    assert.deepEqual(env.events, [], 'logged, never pushed');
    // The server cut it, so it is no sign of a crash: the 45 s rule still holds.
    env.clock.t += HEARTBEAT_MISSED_MS + 1;
    assert.equal(env.socket.status().channelConnected, true);
    // Nothing was acked, so nothing is delivered, and a reconnect from the cursor gets all 40.
    assert.equal(env.store.deliveredSeq, 0);
    const again = env.inbound();
    await until(() => msgs(again.lines()).length === 40, 'all 40 again', 5000);
    assert.equal(env.logs.filter(l => /inbound stream was cut/.test(l)).length, 1);
  } finally { await env.done(); }
});

test('a replay waiting on a stalled holder ends when the holder re-hellos; nothing is written after `superseded`', async () => {
  const env = await setup({ router: { inboundBufferMax: 8 * 1024 * 1024 } });
  try {
    for (let i = 1; i <= 60; i++) await env.store.append({ from: 'jeff', text: big(i), state: 'queued' });
    await env.hello();
    const s = env.inbound(0, { paused: true });
    await until(() => s.started(), 'the stream to start');
    await new Promise(r => setTimeout(r, 100));
    assert.equal(env.pending, 1, 'the replay waits');
    await env.hello();
    await until(() => env.pending === 0, 'the waiting replay to end', 1000);
    s.resume();
    assert.equal(await endedSoon(s), 'server');
    const lines = s.lines();
    assert.deepEqual(lines.at(-1), { type: 'superseded' });
    assert.ok(msgs(lines).length < 60, 'the replay stopped part way');
  } finally { await env.done(); }
});

test('a bye then a fresh hello logs the gap and records a quiet notice in the chat; no push, nothing on the channel\'s stream', async () => {
  const env = await setup();
  const hhmm = at => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  const notices = () => env.store.list({ after: 0, limit: 100 }).filter(m => m.kind === 'notice');
  try {
    // A first hello is no restart.
    await env.hello({ pid: 100 });
    assert.deepEqual(notices(), []);
    await env.call({ method: 'POST', path: '/v1/bye' });
    env.clock.t += 3200;
    const h = await env.hello({ pid: 101 });
    assert.equal(h.status, 200);
    assert.ok(env.logs.includes('chat: the channel is back 3.2 s after its bye (a quick restart, under 5 s)'), env.logs.join('\n'));
    const [n] = notices();
    assert.equal(n.from, 'system');
    assert.equal(n.text, `Jarvis's channel restarted ${hhmm(env.clock.t)}`);
    assert.equal(n.text, restartNotice(env.clock.t));
    assert.match(n.text, /^Jarvis's channel restarted \d\d:\d\d$/);
    assert.equal(n.at, env.clock.t);
    assert.equal(h.json.seq, n.seq, 'the hello answers the seq after the notice');
    // A slow restart: no "quick".
    await env.call({ method: 'POST', path: '/v1/bye' });
    env.clock.t += QUICK_RESTART_MS;
    await env.hello({ pid: 102 });
    assert.ok(env.logs.includes('chat: the channel is back 5.0 s after its bye'), env.logs.join('\n'));
    assert.equal(notices().length, 2);
    // A re-hello by the holder, or a takeover after a stale heartbeat (no bye), is no restart.
    await env.hello({ pid: 102 });
    env.clock.t += HEARTBEAT_FRESH_MS;
    const t = await env.stranger({ method: 'POST', path: '/v1/hello', body: { pid: 300 } });
    assert.equal(t.status, 200);
    env.token = t.json.token;
    assert.equal(notices().length, 2);
    assert.equal(env.logs.filter(l => /after its bye/.test(l)).length, 2);
    // Never pushed: the only event is the takeover's.
    assert.deepEqual(env.events.map(e => e.kind), ['client-replaced']);
    // The channel's stream carries the owner's messages only, not the notices.
    await env.store.append({ from: 'jeff', text: 'hi', state: 'queued' });
    const s = env.inbound(0);
    await until(() => msgs(s.lines()).length === 1, 'the one message');
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(s.lines().map(l => l.type), ['message']);
  } finally { await env.done(); }
});

test('a notice the store refuses still lets the channel in, and the failure is logged', async () => {
  const wrap = store => new Proxy(store, {
    get(target, prop) {
      if (prop === 'append') return opts => (opts?.kind === 'notice' ? Promise.reject(new Error('disk full')) : target.append(opts));
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    }
  });
  const env = await setup({ wrap });
  try {
    await env.hello();
    await env.call({ method: 'POST', path: '/v1/bye' });
    const h = await env.hello({ pid: 2 });
    assert.equal(h.status, 200);
    assert.ok(env.logs.includes('chat: the restart notice was not recorded (disk full)'));
  } finally { await env.done(); }
});
