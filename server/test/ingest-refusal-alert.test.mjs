// The alert for an ingest post the TCP port refused (board 01c73164, Ultron's L1 of
// 12-04): every ingest post goes to the Unix socket since board 4f457fe5, so one on the
// port means a hook or script points at the old place and what it carries is lost.
// At most one a day, in fixed words. No real send: `send` is a fake throughout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createIngestRefusalAlert, ingestRefusalWords, INGEST_REFUSAL_EVERY_MS } from '../lib/ingest-refusal-alert.mjs';
// Added on pepper/lows-1215, read through the namespace so the file loads on a server without it.
import * as refusalAlert from '../lib/ingest-refusal-alert.mjs';
const INGEST_REFUSAL_RETRY_MS = refusalAlert.INGEST_REFUSAL_RETRY_MS;
import { INGEST_ROUTES } from '../routes.mjs';
import { NTFY, isNtfyTitle } from '../lib/ntfy-note.mjs';

const DAY = 24 * 60 * 60 * 1000;
const harness = () => {
  const clock = { t: Date.parse('2026-12-05T12:00:00Z') };
  const sent = [];
  const alert = createIngestRefusalAlert({ routes: INGEST_ROUTES, clock: () => clock.t, send: async words => { sent.push(words); } });
  return { clock, sent, alert };
};

test('the first refused post is told at once, in fixed words naming its route and where it came from', async () => {
  const { sent, alert } = harness();
  assert.deepEqual(await alert({ route: '/api/ingest/needs-you', proxied: false }), { sent: true });
  assert.deepEqual(sent, [ingestRefusalWords('/api/ingest/needs-you', false)]);
  assert.match(sent[0], /^JarvisOS's TCP port refused a post to \/api\/ingest\/needs-you from this machine\. /);
  assert.match(ingestRefusalWords('/api/ingest/exact-command', true), /exact-command through a proxy \(from the tailnet, not this machine\)/);
  // Only `true` is a proxy.
  const other = harness();
  await other.alert({ route: '/api/ingest/crons', proxied: 'yes' });
  assert.deepEqual(other.sent, [ingestRefusalWords('/api/ingest/crons', false)]);
  assert.match(sent[0], /Unix socket only/);
  assert.match(sent[0], /at most once a day/);
});

test('then nothing until a day has passed, whatever the route or how many posts', async () => {
  const { clock, sent, alert } = harness();
  await alert({ route: '/api/ingest/needs-you', proxied: false });
  for (const route of INGEST_ROUTES) {
    clock.t += 60 * 60 * 1000 / 8;
    assert.deepEqual(await alert({ route, proxied: true }), { sent: false, reason: 'held' }, route);
  }
  clock.t = Date.parse('2026-12-05T12:00:00Z') + DAY - 1;
  assert.equal((await alert({ route: '/api/ingest/crons' })).sent, false, 'one millisecond short of the day');
  clock.t += 1;
  assert.deepEqual(await alert({ route: '/api/ingest/exact-command', proxied: true }), { sent: true });
  assert.equal(sent.length, 2);
  assert.match(sent[1], /exact-command through a proxy/);
  assert.equal(INGEST_REFUSAL_EVERY_MS, DAY);
});

test('a route that is not the ingest\'s is never put in the words, and does not use up the day', async () => {
  const { sent, alert } = harness();
  for (const route of ['/api/ingest/nothing', '/api/todos', '/api/ingest/needs-you?x=1', 'x'.repeat(5000), undefined, null, 7, { toString: () => '/api/ingest/needs-you' }]) {
    assert.deepEqual(await alert({ route, proxied: false }), { sent: false, reason: 'not an ingest route' });
  }
  assert.deepEqual(await alert(), { sent: false, reason: 'not an ingest route' });
  assert.deepEqual(sent, []);
  assert.equal((await alert({ route: '/api/ingest/needs-you' })).sent, true, 'the day was not used up');
});

test('a send that fails still uses the day: a failing poster is not tried on every post', async () => {
  const clock = { t: 0 };
  let tries = 0;
  const alert = createIngestRefusalAlert({ routes: INGEST_ROUTES, clock: () => clock.t, send: async () => { tries++; throw new Error('poster down'); } });
  await assert.rejects(alert({ route: '/api/ingest/needs-you' }), /poster down/);
  clock.t += 1000;
  assert.deepEqual(await alert({ route: '/api/ingest/needs-you' }), { sent: false, reason: 'held' });
  assert.equal(tries, 1);
});

// Ultron's 12-06 low 2 on §79: a failed send used up the whole day. Fails on 30e3779.
test('12-06 low 2: after a send that failed, the next refusal 15 minutes on tries again; one that works uses the day', async () => {
  const clock = { t: 0 };
  let tries = 0, fail = true;
  const alert = createIngestRefusalAlert({ routes: INGEST_ROUTES, clock: () => clock.t, send: async () => { tries++; if (fail) throw new Error('not sent'); } });
  await assert.rejects(alert({ route: '/api/ingest/needs-you' }), /not sent/);
  clock.t = 15 * 60e3 - 1;
  assert.deepEqual(await alert({ route: '/api/ingest/needs-you' }), { sent: false, reason: 'held' });
  clock.t += 1;
  await assert.rejects(alert({ route: '/api/ingest/needs-you' }), /not sent/, 'tried again at 15 minutes');
  fail = false;
  clock.t += 15 * 60e3;
  assert.deepEqual(await alert({ route: '/api/ingest/needs-you' }), { sent: true });
  clock.t += 23 * 60 * 60e3;
  assert.deepEqual(await alert({ route: '/api/ingest/needs-you' }), { sent: false, reason: 'held' }, 'a sent one holds the day');
  assert.equal(tries, 3);
  assert.equal(INGEST_REFUSAL_RETRY_MS, 15 * 60e3);
});

test('the words hold nothing from a request, and ntfy gets its own fixed title', () => {
  for (const route of INGEST_ROUTES) {
    for (const proxied of [true, false]) {
      const words = ingestRefusalWords(route, proxied);
      assert.ok(!/[<>`$]|https?:|@|\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/.test(words), words);
      assert.ok(words.length < 400, words);
    }
  }
  assert.equal(NTFY.ingestRefused, 'Ingest post refused');
  assert.ok(isNtfyTitle(NTFY.ingestRefused));
});

test('server.mjs hands every TCP refusal to the day-limited alert, sent to #pepper with that ntfy title', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  // Through the send that throws when neither ntfy nor #pepper got it (Ultron's 12-06 low 2
  // on §79), with a "not sent" line of its own (Ultron's 12-15 low 3 on §105).
  assert.match(src, /onIngestRefusal: createIngestRefusalAlert\(\{\s*routes: INGEST_ROUTES,\s*send: async words => sendAlertOrThrow\(\{ topic: await getTopic\(\), title: 'JarvisOS', message: words, ntfyTitle: NTFY\.ingestRefused, logKey: 'ingest-refusal' \}\)/);
});

// Ultron's 12-15 low 3 on §105: no cap on the 15-minute retries. Fails on 5c7ab1b.
test('12-15 low 3: a refusal alert whose send keeps failing is tried five times 15 minutes apart, then a day on', async () => {
  const T0 = Date.parse('2026-12-15T09:00:00Z');
  const clock = { t: T0 };
  const tries = [];
  const alert = createIngestRefusalAlert({ routes: new Set(['/api/needs-you']), clock: () => clock.t, send: async () => { tries.push(clock.t - T0); throw Object.assign(new Error('x'), { code: 'ENOTSENT' }); } });
  for (let m = 0; m <= 24 * 60 + 90; m++) {
    clock.t = T0 + m * 60e3;
    await alert({ route: '/api/needs-you', proxied: false }).catch(() => {});
  }
  const MIN = 60e3;
  assert.deepEqual(tries, [0, 15, 30, 45, 60, 60 + 24 * 60, 60 + 24 * 60 + 15, 60 + 24 * 60 + 30].map(m => m * MIN));
});
