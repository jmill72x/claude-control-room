// "The server goes down now", for an update nobody tapped for: it counts only once the lead's
// channel has acknowledged that very line (lib/restart-line.mjs). The first tests are on a pretend
// store; the last ones on the real store, events and channel routes, on a loopback port of their
// own and a scratch folder. Every commit and time is invented; nothing touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRestartTell, ownLineTaken, TAKEN_WAIT_MS, TAKEN_LOOK_MS, RETRY_MS } from '../lib/restart-line.mjs';
import { TELL_WAIT_MS, TELL_GRACE_MS, TELL_TAKEN_WAIT_MS } from '../lib/heal-restart.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createSocketRouter, SESSION_HEADER } from '../lib/chat-socket.mjs';
import { createEvents } from '../lib/events.mjs';

const MIN = 60e3;
const A = 'a1'.repeat(20), B = 'b2'.repeat(20);
const T0 = Date.parse('2026-12-23T12:00:00.000Z');
const line = (x = {}) => ({ kind: 'going', ref: '0'.repeat(15) + '1', tappedAt: T0, at: T0, by: T0 + 10 * MIN, from: A, to: B, timed: true, ...x });

// A pretend store: `takes(ms, id)` says whether the channel has the line after that long.
function pretend({ takes = () => true, answer = null } = {}) {
  const w = { t: 0, made: [], slept: [], cursor: 0, takes };
  w.tell = createRestartTell({
    make: async l => { w.made.push(l); return answer ?? { status: 'made', id: `m${w.made.length}`, seq: w.made.length * 10 }; },
    told: id => { w.asked = id; return w.takes(w.t - (w.from ?? 0), id); },
    cursor: () => w.cursor,
    graceMs: TELL_GRACE_MS, now: () => w.t, sleep: async ms => { w.slept.push(ms); w.t += ms; }
  });
  return w;
}

test('by a yes: taken once his channel acknowledged that line, and not before', async () => {
  const w = pretend({ takes: ms => ms >= 300 });
  assert.deepEqual(await w.tell(line()), { status: 'made', id: 'm1', seq: 10, taken: true });
  assert.deepEqual([w.t, w.asked], [300, 'm1'], 'it asks for that one line, and does not wait longer than it must');
  const now = pretend();
  assert.equal((await now.tell(line())).taken, true);
  assert.deepEqual(now.slept, [], 'taken at once: no wait at all');
});

test('stored and not acknowledged in time is not taken, also when his cursor has moved past it', async () => {
  const w = pretend({ takes: () => false });
  w.cursor = 1000;
  assert.deepEqual(await w.tell(line()), { status: 'made', id: 'm1', seq: 10, taken: false });
  assert.ok(w.t >= TAKEN_WAIT_MS && w.t <= TAKEN_WAIT_MS + TAKEN_LOOK_MS, String(w.t));
  // Only `true` is an acknowledgement.
  for (const odd of [undefined, null, 1, 'yes', {}]) assert.equal((await pretend({ takes: () => odd }).tell(line())).taken, false, String(odd));
});

test('after one that was not taken no other is made until he acknowledged something later, or an hour has passed', async () => {
  const w = pretend({ takes: () => false });
  await w.tell(line());
  w.cursor = 9;
  w.t += 10 * MIN;
  assert.deepEqual(await w.tell(line({ ref: '0'.repeat(15) + '2' })), { status: 'untaken' });
  assert.equal(w.made.length, 1, 'no line, so none of the day\'s lines used');
  w.cursor = 11; // the line that said it was called off, say
  w.takes = () => true;
  assert.equal((await w.tell(line({ ref: '0'.repeat(15) + '3' }))).taken, true);
  assert.equal(w.made.length, 2);
  w.cursor = 0;
  assert.equal((await w.tell(line({ ref: '0'.repeat(15) + '4' }))).taken, true, 'taken: nothing stands in the way of the next');
  const slow = pretend({ takes: () => false });
  await slow.tell(line());
  slow.t += RETRY_MS;
  assert.equal((await slow.tell(line())).status, 'made', 'a cursor that never moves again does not end it for good');
});

test('after a second in a row the hour is kept whatever he acknowledges, so a channel that is always late costs two tries an hour at most', async () => {
  const w = pretend({ takes: () => false });
  const late = () => { w.cursor = w.made.length * 10 + 5; }; // the line itself, a moment past the wait
  await w.tell(line()); late();
  w.t += 10 * MIN;
  assert.equal((await w.tell(line())).taken, false, 'he acknowledged something since: tried again');
  const second = w.t; late();
  for (let i = 0; i < 5; i++) { w.t += 10 * MIN; assert.deepEqual(await w.tell(line()), { status: 'untaken' }); }
  w.t = second + RETRY_MS - 1;
  assert.deepEqual(await w.tell(line()), { status: 'untaken' });
  w.t += 1;
  assert.equal((await w.tell(line())).taken, false);
  late(); w.t += 10 * MIN;
  assert.deepEqual([await w.tell(line()), w.made.length], [{ status: 'untaken' }, 3], 'a third keeps its hour too');
  w.t += RETRY_MS; w.takes = () => true;
  assert.equal((await w.tell(line())).taken, true);
  w.takes = () => false;
  await w.tell(line()); late(); w.t += 10 * MIN;
  assert.equal((await w.tell(line())).status, 'made', 'one that was taken starts the count anew');
});

test('a tapped one and every other line are as they were: whatever became of it is the answer', async () => {
  const w = pretend({ takes: () => { throw new Error('not asked'); } });
  assert.deepEqual(await w.tell(line({ timed: undefined })), { status: 'made', id: 'm1', seq: 10 });
  assert.deepEqual(w.slept, [TELL_GRACE_MS], 'its second of grace');
  for (const kind of ['off', 'back', 'trouble', 'held', 'open', 'shut']) assert.equal('taken' in await w.tell(line({ kind })), false, kind);
  assert.deepEqual(w.slept, [TELL_GRACE_MS], 'no other line waits');
  for (const status of ['off', 'held', 'failed', 'refused', 'known']) {
    const n = pretend({ answer: { status }, takes: () => true });
    assert.deepEqual([await n.tell(line()), n.slept], [{ status }, []], status);
  }
  await assert.rejects(createRestartTell({ make: async () => { throw new Error('x'); }, told: () => true, cursor: () => 0, graceMs: 0 })(line()));
});

test('the waits fit into each other', () => {
  assert.ok(TELL_GRACE_MS < TELL_WAIT_MS);
  assert.ok(TAKEN_WAIT_MS + TAKEN_LOOK_MS + TELL_WAIT_MS <= TELL_TAKEN_WAIT_MS, '"not taken" is an answer; only a store that hangs is none');
});

// ---- the real store, events and channel routes ----

async function real(t) {
  const dir = await mkdtemp(join(tmpdir(), 'restart-line-'));
  const store = createChatStore({ dir: join(dir, 'chat'), log: () => {} });
  await store.load();
  const events = createEvents({ store, ledgerPath: join(dir, 'events.json'), killSwitchPath: join(dir, 'events-off'), log: () => {}, setTimer: () => 0 });
  await events.load();
  const socket = createSocketRouter({ store, log: () => {}, pingMs: 60e3, inboundBufferMax: 64 * 1024, verifyRestart: async () => ({ ok: true }), events });
  const server = await new Promise(ok => { const s = createServer(socket.handler); s.listen(0, '127.0.0.1', () => ok(s)); });
  const port = server.address().port;
  let token = null, epoch = null, stream = null;
  const post = (path, body) => new Promise((ok, no) => {
    const raw = Buffer.from(JSON.stringify(body));
    const req = request({ host: '127.0.0.1', port, method: 'POST', path, agent: false, headers: { 'Content-Type': 'application/json', 'Content-Length': raw.length, ...(token ? { [SESSION_HEADER]: token } : {}) } }, res => {
      let text = '';
      res.on('data', c => { text += c; });
      res.on('end', () => ok({ status: res.statusCode, json: JSON.parse(text) }));
    });
    req.on('error', no);
    req.end(raw);
  });
  const e = { store, events, lines: [], acks: true };
  // A channel as the lead's: it reads the stream and acknowledges each line, unless told not to.
  e.connect = async () => {
    const h = await post('/v1/hello', { pid: 100, version: '0.4.16', capabilities: ['events'] });
    assert.equal(h.status, 200, JSON.stringify(h.json));
    token = h.json.token; epoch = h.json.epoch;
    stream = request({ host: '127.0.0.1', port, path: '/v1/inbound', agent: false, headers: { [SESSION_HEADER]: token } }, res => {
      let text = '';
      res.on('error', () => {});
      res.on('data', c => {
        text += c;
        const parts = text.split('\n');
        text = parts.pop();
        for (const p of parts) {
          let l = null;
          try { l = JSON.parse(p); } catch { continue; }
          if (!Number.isInteger(l.seq) || l.type === 'ping') continue;
          e.lines.push(l);
          if (e.acks) post('/v1/ack', { seq: l.seq, epoch }).catch(() => {});
        }
      });
    });
    stream.on('error', () => {});
    stream.end();
    const t0 = Date.now();
    while (!socket.status().streaming) { assert.ok(Date.now() - t0 < 5000, 'the stream'); await new Promise(r => setTimeout(r, 5)); }
  };
  e.tell = createRestartTell({ make: l => events.restart(l), told: id => ownLineTaken(store.get(id)), cursor: () => store.deliveredSeq, graceMs: 0 });
  t.after(async () => {
    stream?.destroy();
    server.closeAllConnections();
    await new Promise(r => server.close(r));
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return e;
}
const nowLine = ref => { const at = Date.now(); return line({ ref: ref.repeat(16), tappedAt: at, at, by: at + 10 * MIN }); };

test('on the real channel routes: a channel that acknowledges has it in a moment', async t => {
  const e = await real(t);
  await e.connect();
  const t0 = Date.now();
  const r = await e.tell(nowLine('1'));
  assert.deepEqual([r.status, r.taken], ['made', true]);
  assert.ok(Date.now() - t0 < TAKEN_WAIT_MS, 'well inside the wait');
  assert.equal(e.lines.length, 1);
  assert.match(JSON.stringify(e.lines[0]), /goes down now and comes back on commit b2b2b2b/);
});

test('one that reads and never acknowledges has not taken it; nor is there anybody with no channel; then none is made until he acknowledges again', async t => {
  const e = await real(t);
  assert.deepEqual((({ status, taken }) => [status, taken])(await e.tell(nowLine('2'))), ['made', false], 'stored, and nobody there');
  e.acks = false;
  const events = () => e.store.list({ after: 0, limit: 50 }).filter(m => m.kind === 'event').length;
  assert.deepEqual([await e.tell(nowLine('3')), events()], [{ status: 'untaken' }, 1]);
  e.acks = true;
  await e.connect();
  const t0 = Date.now();
  while (e.store.deliveredSeq < 1) { assert.ok(Date.now() - t0 < 5000, 'the first acknowledgement'); await new Promise(r => setTimeout(r, 5)); }
  assert.equal((await e.tell(nowLine('4'))).taken, true, 'he hears again');
});

test('one that came back in those seconds and was told of it in a summary of several has not taken it: a summary can leave its words out', async t => {
  const e = await real(t);
  const at = Date.now();
  // Something else waits for him already, so the two go as one line once he is back.
  assert.equal((await e.events.restart(line({ kind: 'held', ref: '5'.repeat(16), tappedAt: at, at, why: 'card-open' }))).status, 'made');
  const answer = e.tell(nowLine('6'));
  const stored = () => e.store.list({ after: 0, limit: 50 }).filter(m => m.kind === 'event');
  while (stored().length < 2) { assert.ok(Date.now() - at < 5000, 'stored'); await new Promise(r => setTimeout(r, 5)); }
  await e.connect();
  assert.deepEqual((({ status, taken }) => [status, taken])(await answer), ['made', false]);
  assert.deepEqual(e.lines.map(l => [l.event, l.count]), [['summary', 2]]);
  assert.equal(stored()[1].id, e.lines[0].id, 'under its own id, so the id alone would not tell');
  assert.equal(e.store.get(stored()[1].id).told.n, 2, 'acknowledged, as one of two');
  assert.equal((await e.tell(nowLine('7'))).taken, true, 'the next one goes by itself, and he has it');
});

test('what counts as taken: the event\'s own line, acknowledged', () => {
  const m = told => ({ id: 'x', told });
  assert.equal(ownLineTaken(m({ at: T0, as: 'x', n: 1 })), true);
  for (const odd of [null, undefined, {}, m(undefined), m(null), m({ at: T0, as: 'y', n: 1 }), m({ at: T0, as: 'x', n: 2 }), { told: { at: T0, n: 1 } }]) assert.equal(ownLineTaken(odd), false, JSON.stringify(odd));
});

test('server.mjs hands it the events, the stored event\'s own mark and the cursor (source test)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /restartHooks\.tell = createRestartTell\(\{\n {4}make: line => events\.restart\(line\),\n {4}told: id => ownLineTaken\(chatStore\.get\(id\)\),\n {4}cursor: \(\) => chatStore\.deliveredSeq,\n {4}graceMs: TELL_GRACE_MS\n {2}\}\);/);
  assert.equal((src.match(/restartHooks\.tell = /g) ?? []).length, 1);
});
