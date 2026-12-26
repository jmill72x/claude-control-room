// Local alerts (lib/local-alerts.mjs; board 5f892918): a local script's alert, taken on
// the ingest socket only, pushed to the paired devices and shown in the strip and Needs
// you. Everything runs on scratch sockets under a temporary folder and a fake push
// service, never the real state folder, the dashboard's port or a real device. Every
// name here is invented.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtemp, mkdir, chmod, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createECDH, randomBytes } from 'node:crypto';
import {
  checkLocalAlert, checkLocalAlertClear, createLocalAlerts, cleanTitle, cleanBody, cut, proxyHeaderOf, alertKey,
  LOCAL_ALERT_ROUTE, LOCAL_ALERT_CLEAR_ROUTE, LOCAL_ALERT_BODY_MAX, TITLE_MAX, BODY_MAX, DEDUPE_MS, PER_HOUR, HOUR_MS, KEEP_MS, KEEP_MAX, WITHHELD_TITLE,
  JARVIS_DOWN_RESERVE, PUSH_PER_HOUR, PUSH_PER_DAY, PUSH_PER_KEY_HOUR, PUSH_PER_KEY_DAY, DAY_MS, KILL_FILE, PUSH_WAIT_MS,
  DOWN_REPEAT_HOUR, DOWN_REPEAT_DAY, DOWN_PER_HOUR, DOWN_PER_DAY, DOWN_PER_HOUR_LATE, HELD_CHECK_MS, HELD_RETRY_MS
} from '../lib/local-alerts.mjs';
import { createIngestHandler, createHandler, INGEST_ROUTES } from '../routes.mjs';
import { listenIngestSocket } from '../lib/ingest-socket.mjs';
import { readmeSection, sectionOf } from './helpers/notes.mjs';
import { RECOVER_LINE } from '../lib/recover-command.mjs';
import { PROXY_HEADERS } from '../lib/proxy-headers.mjs';
import { createCache } from '../cache.mjs';
import { createNeedsYouStore } from '../lib/needs-you.mjs';
import { createPushService, payloadFor, ALERT_TTL_S, ALERT_PAYLOAD_MAX, ALERT_FALLBACK_TITLE, ALERT_FALLBACK_BODY, ALERT_TITLE_PREFIX } from '../lib/chat-push.mjs';
import { vapidKeys, newVapidKeys, decrypt, b64u } from '../lib/webpush.mjs';
import { activeAcks, addAck, removeAck, matchingAck, makeAck, sinceToleranceFor, SINCE_TOLERANCE_MS } from '../lib/acks.mjs';

const MIN = 60e3;
const T0 = 1794380000000;
const ELLIPSIS = String.fromCodePoint(0x2026);
// Built from code points, never typed: a right-to-left override, a zero-width space, a
// line separator, a C1 control, a tag character and an astral letter.
const RLO = String.fromCodePoint(0x202e);
const ZWSP = String.fromCodePoint(0x200b);
const LSEP = String.fromCodePoint(0x2028);
const NEL = String.fromCodePoint(0x85);
const TAG_A = String.fromCodePoint(0xe0041);
const ASTRAL = String.fromCodePoint(0x1d4b3);
const TOKEN = `ghp_${'a1B2'.repeat(6)}`;

const clockAt = (t = T0) => {
  const c = { t, now: () => c.t };
  return c;
};

// ---- the request ----

test('checkLocalAlert: defaults, the allowed fields and values, and refusals in fixed words that never repeat the text', () => {
  const ok = checkLocalAlert({ title: 'Jarvis failed to start' });
  assert.deepEqual(ok, { ok: true, value: { title: 'Jarvis failed to start', body: '', severity: 'warning', kind: 'other', withheld: [] } });
  assert.deepEqual(checkLocalAlert({ title: 'x', body: null, severity: null, kind: null }).value, { title: 'x', body: '', severity: 'warning', kind: 'other', withheld: [] });
  for (const severity of ['info', 'warning', 'critical']) assert.equal(checkLocalAlert({ title: 'x', severity }).value.severity, severity);
  for (const kind of ['jarvis-down', 'jarvis-back', 'other']) assert.equal(checkLocalAlert({ title: 'x', kind }).value.kind, kind);
  const refusals = [
    [['MARKER'], /must be an object/],
    [null, /must be an object/],
    ['MARKER', /must be an object/],
    [{ title: 'MARKER', from: 'jeff' }, /only title, body, severity and kind/],
    [{ body: 'MARKER' }, /title must be text/],
    [{ title: 7 }, /title must be text/],
    [{ title: 'MARKER', body: 7 }, /body must be text/],
    [{ title: 'MARKER', severity: 'MARKER' }, /severity must be one of info, warning, critical/],
    [{ title: 'MARKER', severity: 'Critical' }, /severity must be one of/],
    [{ title: 'MARKER', kind: 'MARKER' }, /kind must be one of jarvis-down, jarvis-back, other/],
    [{ title: `  ${ZWSP}${RLO}\n\t ` }, /title must hold some visible text/]
  ];
  for (const [body, words] of refusals) {
    const r = checkLocalAlert(body);
    assert.equal(r.ok, false, JSON.stringify(body));
    assert.ok(words.test(r.error), r.error);
    assert.ok(!r.error.includes('MARKER'), 'the error repeats none of the text');
  }
});

test('the title is one plain line: breaks, tabs and separators become spaces, hidden characters go, spaces collapse', () => {
  assert.equal(cleanTitle(`  Jarvis\r\nfailed\tto${LSEP}start ${RLO}now${ZWSP}${TAG_A}${NEL}  `), 'Jarvis failed to start now');
  assert.equal(cleanTitle(`a${'   '}b`), 'a b');
  // A bare line break is a space, never nothing (hidden characters are taken out, which would join the words).
  assert.equal(cleanTitle('a\nb'), 'a b');
  assert.equal(cleanTitle('a\rb'), 'a b');
  // A lone surrogate becomes U+FFFD, never a broken string.
  assert.equal(cleanTitle(`x${String.fromCharCode(0xd800)}y`), `x${String.fromCodePoint(0xfffd)}y`);
});

test('the body keeps its line breaks: CRLF and separators become \\n, tabs spaces, hidden characters go, at most one blank line', () => {
  assert.equal(cleanBody(`line one  \r\nline${RLO} two\r\r\n\n\n\nline\tthree${LSEP}four${ZWSP}\n\n`), 'line one\nline two\n\nline three\nfour');
  assert.equal(cleanBody(''), '');
  // A lone CR is a line end too, and exactly three breaks are cut to two.
  assert.equal(cleanBody('a\rb'), 'a\nb');
  assert.equal(cleanBody('a\n\n\nb'), 'a\n\nb');
  assert.equal(cleanBody('a\n\nb'), 'a\n\nb');
});

test('the title is cut at 120 and the body at 1,000 code points, astral ones counted as one, with an ellipsis', () => {
  assert.equal(TITLE_MAX, 120);
  assert.equal(BODY_MAX, 1000);
  assert.equal(cut('abc', 3), 'abc');
  assert.equal(cut('abcd', 3), `ab${ELLIPSIS}`);
  const title = checkLocalAlert({ title: ASTRAL.repeat(TITLE_MAX) }).value.title;
  assert.equal([...title].length, TITLE_MAX, 'exactly at the cap: kept whole');
  assert.ok(!title.endsWith(ELLIPSIS));
  const long = checkLocalAlert({ title: ASTRAL.repeat(TITLE_MAX + 1), body: ASTRAL.repeat(BODY_MAX + 1) }).value;
  assert.equal([...long.title].length, TITLE_MAX);
  assert.ok(long.title.endsWith(ELLIPSIS));
  assert.equal([...long.body].length, BODY_MAX);
  assert.ok(long.body.endsWith(ELLIPSIS));
  assert.equal([...checkLocalAlert({ title: 'x', body: 'b'.repeat(BODY_MAX) }).value.body].length, BODY_MAX);
  assert.ok(!checkLocalAlert({ title: 'x', body: 'b'.repeat(BODY_MAX) }).value.body.endsWith(ELLIPSIS));
});

test('text shaped like a credential is withheld, the answer names the pattern, and a token the cut would split is still caught', () => {
  const inBody = checkLocalAlert({ title: 'Start failed', body: `token was ${TOKEN}` }).value;
  assert.equal(inBody.title, 'Start failed');
  assert.deepEqual(inBody.withheld, ['a GitHub token']);
  assert.ok(!inBody.body.includes(TOKEN));
  assert.match(inBody.body, /withheld: it looked like a GitHub token/);
  const inTitle = checkLocalAlert({ title: `failed with ${TOKEN}`, body: 'fine' }).value;
  assert.equal(inTitle.title, WITHHELD_TITLE);
  assert.ok(!inTitle.body.includes('fine'), 'the body goes too: the title said something it should not have');
  assert.deepEqual(inTitle.withheld, ['a GitHub token']);
  // The token straddles the 1,000th character: the cut alone would leave 19 of its characters.
  const straddle = checkLocalAlert({ title: 'x', body: `${'y'.repeat(BODY_MAX - 6)} ${TOKEN}` }).value;
  assert.deepEqual(straddle.withheld, ['a GitHub token']);
  assert.ok(!straddle.body.includes('ghp_'));
  // Split by a hidden character, it is found once that goes.
  assert.deepEqual(checkLocalAlert({ title: 'x', body: `ghp_${ZWSP}${'a1B2'.repeat(6)}` }).value.withheld, ['a GitHub token']);
});

test('proxyHeaderOf names the first proxy header a request carries, empty ones included', () => {
  assert.equal(proxyHeaderOf({ headers: { host: 'localhost' } }), null);
  for (const h of PROXY_HEADERS) assert.equal(proxyHeaderOf({ headers: { host: 'localhost', [h]: '' } }), h);
  assert.equal(proxyHeaderOf({}), null);
});

// ---- the store ----

const value = (over = {}) => checkLocalAlert({ title: 'Jarvis failed to start', body: 'MARKER the bot token is missing', severity: 'critical', kind: 'jarvis-down', ...over }).value;
const other = (over = {}) => value({ kind: 'other', severity: 'warning', ...over });
// `push`: null (off), 'record' (every device reached), 'none' (tried, reached nobody), or a function.
// One fake clock is both the wall and the monotonic clock, unless it has its own `mono`
// (the clock-jump tests).
const store = ({ c = clockAt(), push = null, killed = () => false, isAcked = () => false, pushWaitMs, setTimer, clearTimer } = {}) => {
  const logs = [];
  const pushed = [];
  const s = createLocalAlerts({
    now: c.now, mono: c.mono ?? c.now, log: l => logs.push(l), killed, isAcked,
    push: () => push === null ? null
      : push === 'record' ? (a => { pushed.push(a); return { tried: 2, reached: 2 }; })
      : push === 'none' ? (a => { pushed.push(a); return { tried: 2, reached: 0 }; })
      : push,
    ...(pushWaitMs ? { pushWaitMs } : {}), ...(setTimer ? { setTimer } : {}), ...(clearTimer ? { clearTimer } : {})
  });
  return { s, c, logs, pushed };
};
const KEY = alertKey('jarvis-down', 'Jarvis failed to start');
const ID = KEY.slice(KEY.lastIndexOf(':') + 1);

test('the key is the kind and a short hash of the cleaned title: the same condition always has the same key', () => {
  assert.match(KEY, /^local:jarvis-down:[0-9a-f]{12}$/);
  assert.equal(alertKey('jarvis-down', 'Jarvis failed to start'), KEY);
  assert.notEqual(alertKey('other', 'Jarvis failed to start'), KEY, 'the kind is part of it');
  assert.notEqual(alertKey('jarvis-down', 'Jarvis failed to start!'), KEY);
});

test('a taken alert is pushed once with its title, body and severity, and shown the last-seen first in the alerts\' shape', async () => {
  const e = store({ push: 'record' });
  const r = await e.s.post(value());
  assert.deepEqual(r, { status: 200, body: { ok: true, id: ID, key: KEY, push: 'on', devices: { tried: 2, reached: 2 } } });
  // A "jarvis-down" alert's push carries the way back as its tail (board 98a30b15).
  assert.deepEqual(e.pushed, [{ title: 'Jarvis failed to start', body: 'MARKER the bot token is missing', severity: 'critical', tail: RECOVER_LINE }]);
  e.c.t += MIN;
  await e.s.post(other({ title: 'Routine failed', severity: 'info' }));
  const view = e.s.view(e.c.t);
  assert.deepEqual(view.map(a => a.text), ['Routine failed', 'Jarvis failed to start']);
  assert.deepEqual(view[1], { text: 'Jarvis failed to start', kind: 'local', key: KEY, since: T0, at: T0, severity: 'critical', about: 'jarvis-down', body: 'MARKER the bot token is missing' });
  assert.equal(view[0].about, 'other');
  assert.equal(view[0].severity, 'info');
  assert.ok(!e.logs.join('\n').includes('MARKER'), 'no log line holds the body');
  assert.ok(!e.logs.join('\n').includes('failed to start'), 'or the title');
  assert.equal(e.logs[0], `local-alert: jarvis-down critical alert ${ID} taken; pushed to 2 of 2 devices`);
});

test('a repeat with the same kind and title is one entry: since stays the first time, the rest is the latest post', async () => {
  const e = store({ push: 'record' });
  await e.s.post(value());
  e.c.t += 20 * MIN;
  const r = await e.s.post(value({ body: 'MARKER still no token', severity: 'warning' }));
  assert.equal(r.body.key, KEY);
  assert.equal(r.body.duplicate, undefined, 'a new body is not a duplicate');
  const view = e.s.view(e.c.t);
  assert.equal(view.length, 1);
  assert.equal(view[0].since, T0);
  assert.equal(view[0].at, T0 + 20 * MIN);
  assert.equal(view[0].body, 'MARKER still no token');
  assert.equal(view[0].severity, 'warning');
  // A repeat moves it to the front.
  await e.s.post(other({ title: 'Routine failed' }));
  e.c.t += MIN;
  await e.s.post(value({ body: 'MARKER again' }));
  assert.deepEqual(e.s.view(e.c.t).map(a => a.about), ['jarvis-down', 'other']);
});

test('one ack covers every repeat: an acked alert is shown and never pushed, with the alert as the page sees it handed to the check', async () => {
  const asked = [];
  let acked = false;
  const e = store({ push: 'record', isAcked: a => { asked.push(a); return acked; } });
  await e.s.post(value());
  acked = true;
  for (let i = 1; i <= 3; i++) {
    e.c.t += 15 * MIN;
    const r = await e.s.post(value({ body: `MARKER repeat ${i}` }));
    assert.equal(r.status, 200);
    assert.equal(r.body.push, 'acked');
    assert.deepEqual(r.body.devices, { tried: 0, reached: 0 });
  }
  assert.equal(e.pushed.length, 1, 'only the first, before the ack');
  assert.equal(e.s.view(e.c.t).length, 1, 'still shown (the page moves it to acked)');
  assert.deepEqual(asked.map(a => [a.key, a.kind, a.since]), Array(4).fill([KEY, 'local', T0]));
  assert.ok(e.logs.at(-1).endsWith('not pushed: it is acknowledged'));
  // A check that fails reads as not acked: the push goes. So does any answer but true.
  const broken = store({ push: 'record', isAcked: async () => { throw new Error('no file'); } });
  assert.equal((await broken.s.post(value())).body.push, 'on');
  const odd = store({ push: 'record', isAcked: () => ({ key: KEY }) });
  assert.equal((await odd.s.post(value())).body.push, 'on');
});

test('the kill file stops every push and nothing else: the alert is still taken and shown', async () => {
  let off = true;
  const e = store({ push: 'record', killed: () => off });
  const r = await e.s.post(value());
  assert.deepEqual(r.body, { ok: true, id: ID, key: KEY, push: 'killed', devices: { tried: 0, reached: 0 } });
  assert.equal(e.pushed.length, 0);
  assert.equal(e.s.view(e.c.t).length, 1);
  assert.ok(e.logs[0].endsWith('not pushed: the kill file (local-alerts-off) is there'));
  assert.equal(KILL_FILE, 'local-alerts-off');
  // Checked on every post: gone, the next one pushes.
  off = false;
  e.c.t += MIN;
  assert.equal((await e.s.post(value({ body: 'MARKER next' }))).body.push, 'on');
});

test('pushes are capped below the intake, 2 an hour and 9 a day, and jarvis-down\'s apart from them; capped alerts are still shown', async () => {
  assert.deepEqual([PUSH_PER_HOUR, PUSH_PER_DAY, DOWN_REPEAT_HOUR, DOWN_REPEAT_DAY, DOWN_PER_HOUR, DOWN_PER_DAY, DOWN_PER_HOUR_LATE], [2, 9, 2, 8, 3, 12, 1]);
  const e = store({ push: 'record' });
  // Other kinds: 2 an hour.
  assert.equal((await e.s.post(other({ title: 'o1' }))).body.push, 'on');
  assert.equal((await e.s.post(other({ title: 'o2' }))).body.push, 'on');
  const third = await e.s.post(other({ title: 'o3' }));
  assert.equal(third.status, 200);
  assert.equal(third.body.push, 'capped');
  assert.ok(e.logs.at(-1).endsWith('not pushed: over the push limit (2 an hour, 9 a day)'));
  assert.equal('held' in third.body, false, 'another kind is not kept to go later');
  // jarvis-down has its own.
  assert.equal((await e.s.post(value())).body.push, 'on');
  assert.equal((await e.s.post(value({ title: 'Jarvis started degraded' }))).body.push, 'on');
  assert.equal((await e.s.post(value({ title: 'Jarvis up but not ready' }))).body.push, 'capped', 'a third of one outage in the hour');
  assert.equal(e.pushed.length, 4);
  assert.equal(e.s.view(e.c.t).length, 6, 'every one is on the page');
  // The hour rolls; the day keeps counting, for each of the two apart.
  const day = store({ push: 'record' });
  let others = 0;
  for (let h = 0; h < 8; h++) {
    for (let i = 0; i < 2; i++) if ((await day.s.post(other({ title: `h${h} n${i}` }))).body.push === 'on') others++;
    day.c.t += HOUR_MS;
  }
  assert.equal(others, PUSH_PER_DAY, 'other kinds stop at 9 a day');
  for (let i = 0; i < 10; i++) {
    const r = await day.s.post(value({ title: `down ${i}` }));
    assert.equal(r.body.push, i < DOWN_REPEAT_DAY ? 'on' : 'capped', `jarvis-down ${i}`);
    day.c.t += HOUR_MS;
  }
  // A day after the first push, room again.
  day.c.t = T0 + DAY_MS;
  assert.equal((await day.s.post(other({ title: 'next day' }))).body.push, 'on');
  // With push off nothing is counted against the caps: once it is on, the pushes go.
  let send = null;
  const c = clockAt();
  const offLater = createLocalAlerts({ now: c.now, mono: c.now, log: () => {}, push: () => send });
  for (let i = 0; i < 5; i++) assert.equal((await offLater.post(other({ title: `x${i}` }))).body.push, 'off');
  send = () => ({ tried: 1, reached: 1 });
  assert.equal((await offLater.post(other({ title: 'y1' }))).body.push, 'on');
  assert.equal((await offLater.post(other({ title: 'y2' }))).body.push, 'on');
});

test('an identical alert within 10 minutes whose push reached a device is a duplicate, answered with that push\'s outcome', async () => {
  const e = store({ push: 'record' });
  await e.s.post(value());
  e.c.t += DEDUPE_MS - 1;
  assert.deepEqual(await e.s.post(value()), { status: 200, body: { ok: true, id: ID, key: KEY, duplicate: true, push: 'on', devices: { tried: 2, reached: 2 } } });
  assert.equal(e.pushed.length, 1);
  assert.equal(e.s.view(e.c.t)[0].at, T0 + DEDUPE_MS - 1, 'a duplicate still counts as seen');
  // Cleaned text is compared: hidden characters and spacing don't make a new alert.
  assert.equal((await e.s.post(checkLocalAlert({ title: `Jarvis  failed${ZWSP} to start`, body: 'MARKER the bot token is missing  ', severity: 'critical', kind: 'jarvis-down' }).value)).body.duplicate, true);
  for (const over of [{ severity: 'warning' }, { body: 'MARKER other words' }]) {
    assert.equal((await e.s.post(value(over))).body.duplicate, undefined, JSON.stringify(over));
  }
  e.c.t = T0 + 3 * DEDUPE_MS;
  assert.equal((await e.s.post(value({ body: 'MARKER other words' }))).body.duplicate, undefined, 'ten minutes after it was taken, it is new');
  // Exactly ten minutes on is new too.
  const edge = store({ push: 'record' });
  await edge.s.post(value());
  edge.c.t = T0 + DEDUPE_MS;
  assert.equal((await edge.s.post(value())).body.duplicate, undefined);
  assert.match(e.logs.find(l => /duplicate/.test(l)), new RegExp(`^local-alert: a duplicate of ${ID} within 10 minutes, not pushed again$`));
});

test('an identical alert whose push reached nobody is taken again, so it gets another try', async () => {
  let mode = 'none';
  const e = store({ push: () => (mode === 'none' ? { tried: 1, reached: 0 } : { tried: 1, reached: 1 }) });
  assert.deepEqual((await e.s.post(value())).body.devices, { tried: 1, reached: 0 });
  mode = 'ok';
  e.c.t += MIN;
  const again = await e.s.post(value());
  assert.equal(again.body.duplicate, undefined);
  assert.deepEqual(again.body.devices, { tried: 1, reached: 1 });
  e.c.t += MIN;
  assert.equal((await e.s.post(value())).body.duplicate, true, 'now it reached one, the next is a duplicate');
  // Push off reaches nobody too.
  const off = store();
  await off.s.post(value());
  assert.equal((await off.s.post(value())).body.duplicate, undefined);
});

test('an identical post that arrives while the first one\'s push is still going is taken too, never answered from a push with no outcome yet', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const e = store({ push: async () => { await gate; return { tried: 1, reached: 1 }; } });
  const first = e.s.post(value());
  const second = e.s.post(value());
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.body.push, 'on');
  assert.equal(b.status, 200);
  assert.equal(b.body.duplicate, undefined);
  assert.equal(b.body.push, 'on');
});

test('at most 10 are taken in any hour, 2 of them kept for jarvis-down; one over the limit is a 429 but still shown, with no push', async () => {
  assert.equal(PER_HOUR, 10);
  assert.equal(JARVIS_DOWN_RESERVE, 2);
  const e = store({ push: 'record' });
  for (let i = 0; i < PER_HOUR - JARVIS_DOWN_RESERVE; i++) {
    assert.equal((await e.s.post(other({ title: `alert ${i}` }))).status, 200);
    e.c.t += MIN;
  }
  // 8 minutes in: other kinds are full, and their oldest leaves the hour at T0 + 60 min.
  const r = await e.s.post(other({ title: 'one too many' }));
  assert.equal(r.status, 429);
  assert.equal(r.headers['Retry-After'], String((HOUR_MS - 8 * MIN) / 1000));
  assert.match(r.body.error, /^at most 10 local alerts an hour \(8 for kinds other than jarvis-down\); it is shown on the page but not pushed; try again in 3120 s$/);
  assert.equal(r.body.shown, true);
  assert.equal(r.body.key, alertKey('other', 'one too many'));
  assert.ok(e.s.view(e.c.t).some(a => a.text === 'one too many'), 'kept on the page');
  const pushesBefore = e.pushed.length;
  // jarvis-down still gets in, twice.
  assert.equal((await e.s.post(value())).status, 200);
  assert.equal((await e.s.post(value({ title: 'Jarvis started degraded' }))).status, 200);
  assert.equal((await e.s.post(value({ title: 'Jarvis down a third way' }))).status, 429, 'the hour is full for every kind');
  assert.equal(e.pushed.length, pushesBefore + 2, 'the refused ones are not pushed');
  for (let i = 0; i < 5; i++) assert.equal((await e.s.post(other({ title: `more ${i}` }))).status, 429);
  assert.equal(e.logs.filter(l => /over the hour's limit/.test(l)).length, 1, 'refusals are logged once a minute');
  // Refused ones are not counted: room comes back as soon as the first leaves the hour.
  e.c.t = T0 + HOUR_MS - 1;
  assert.equal((await e.s.post(other({ title: 'still full' }))).status, 429);
  e.c.t = T0 + HOUR_MS;
  assert.equal((await e.s.post(other({ title: 'room again' }))).status, 200);
  // An hour on from the last of them, a full hour again names its own oldest for Retry-After.
  e.c.t = T0 + 2 * HOUR_MS;
  for (let i = 0; i < 8; i++) assert.equal((await e.s.post(other({ title: `later ${i}` }))).status, 200);
  const later = await e.s.post(other({ title: 'later, too many' }));
  assert.equal(later.status, 429);
  assert.equal(later.headers['Retry-After'], String(HOUR_MS / 1000));
});

test('alerts are kept 24 hours after they were last seen, at most 20 of them, the oldest dropped first', async () => {
  const e = store();
  await e.s.post(value());
  e.c.t = T0 + KEEP_MS - 1;
  assert.equal(e.s.view(e.c.t).length, 1);
  e.c.t = T0 + KEEP_MS;
  assert.equal(e.s.view(e.c.t).length, 0);
  // A repeat keeps it: 24 hours from the last one.
  const r = store();
  await r.s.post(value());
  r.c.t = T0 + 20 * 3600e3;
  await r.s.post(value({ body: 'MARKER later' }));
  r.c.t = T0 + KEEP_MS + MIN;
  assert.equal(r.s.view(r.c.t).length, 1);
  assert.equal(r.s.view(r.c.t)[0].since, T0);
  const f = store();
  for (let i = 0; i < KEEP_MAX + 5; i++) {
    await f.s.post(other({ title: `alert ${i}` }));
    f.c.t += HOUR_MS / (PER_HOUR - JARVIS_DOWN_RESERVE);
  }
  const kept = f.s.view(f.c.t);
  assert.equal(kept.length, KEEP_MAX);
  assert.equal(kept[0].text, `alert ${KEEP_MAX + 4}`);
  assert.equal(kept.at(-1).text, 'alert 5');
});

test('with push off the alert is still shown; a push that throws or hangs never fails the post', async () => {
  const off = store();
  assert.deepEqual((await off.s.post(value())).body, { ok: true, id: ID, key: KEY, push: 'off', devices: { tried: 0, reached: 0 }, held: true });
  assert.match(off.logs[0], /push is off$/);
  assert.equal(off.s.view(off.c.t).length, 1);
  const offService = store({ push: async () => ({ tried: 0, reached: 0, off: true }) });
  assert.equal((await offService.s.post(value())).body.push, 'off');
  const broken = store({ push: () => { throw Object.assign(new Error('MARKER'), { code: 'EBROKEN' }); } });
  assert.deepEqual((await broken.s.post(value())).body, { ok: true, id: ID, key: KEY, push: 'failed', devices: { tried: 0, reached: 0 }, held: true });
  assert.ok(broken.logs.some(l => l === 'local-alert: the push failed (EBROKEN)'));
  assert.ok(!broken.logs.join('\n').includes('MARKER'));
  const hangs = store({ push: () => new Promise(() => {}), pushWaitMs: 30 });
  const started = Date.now();
  assert.deepEqual((await hangs.s.post(value())).body, { ok: true, id: ID, key: KEY, push: 'pending', devices: { tried: 0, reached: 0 }, held: true });
  assert.ok(Date.now() - started < 1000);
  assert.equal(hangs.s.view(hangs.c.t).length, 1);
  // Odd counts from the push are read as numbers or nothing.
  const odd = store({ push: async () => ({ tried: 2, reached: 5 }) });
  assert.deepEqual((await odd.s.post(value())).body.devices, { tried: 2, reached: 2 });
  const junk = store({ push: async () => ({ tried: 'x', reached: -1 }) });
  assert.deepEqual((await junk.s.post(value())).body.devices, { tried: 0, reached: 0 });
});

test('the wait for the push is an unref\'d timer, cleared once the push answers', async () => {
  const timers = [];
  const cleared = [];
  const e = store({
    push: 'record',
    setTimer: (fn, ms) => { const t = { fn, ms, unrefd: false, unref() { this.unrefd = true; } }; timers.push(t); return t; },
    clearTimer: t => cleared.push(t)
  });
  await e.s.post(value());
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 15e3);
  assert.equal(timers[0].unrefd, true);
  assert.deepEqual(cleared, [timers[0]]);
});

test('with a withheld text the answer names the pattern and the log says so, without the text', async () => {
  const e = store({ push: 'record' });
  const r = await e.s.post(checkLocalAlert({ title: 'Start failed', body: `token ${TOKEN}` }).value);
  assert.deepEqual(r.body.withheld, ['a GitHub token']);
  assert.ok(!JSON.stringify(e.pushed).includes(TOKEN));
  assert.match(e.logs[0], /\(its text was withheld\)/);
});

// ---- the clear (board a29e2dbc) ----

test('checkLocalAlertClear: kind and title name the key a post of the same words got, or a key alone; nothing wider is taken', () => {
  assert.deepEqual(checkLocalAlertClear({ kind: 'jarvis-down', title: 'Jarvis failed to start' }), { ok: true, value: { key: KEY } });
  assert.deepEqual(checkLocalAlertClear({ key: KEY }), { ok: true, value: { key: KEY } });
  for (const kind of ['jarvis-down', 'jarvis-back', 'other']) {
    assert.equal(checkLocalAlertClear({ kind, title: 'x' }).value.key, alertKey(kind, 'x'));
  }
  // Cleaned and cut exactly as a post is: the messy words a script posted clear the alert they made.
  for (const title of [`  Jarvis\tfailed${ZWSP} to${LSEP}start${RLO}  `, ASTRAL.repeat(TITLE_MAX + 5), `a${'  '}b\nc`]) {
    const posted = checkLocalAlert({ title, kind: 'other' }).value;
    assert.equal(checkLocalAlertClear({ title, kind: 'other' }).value.key, alertKey('other', posted.title), JSON.stringify(title));
  }
  const refusals = [
    [['MARKER'], /must be an object/],
    [null, /must be an object/],
    ['MARKER', /must be an object/],
    [{}, /title must be text/],
    [{ kind: 'other' }, /title must be text/],
    [{ title: 'MARKER' }, /kind is required/],
    [{ title: 'MARKER', kind: null }, /kind is required/],
    [{ title: 'MARKER', kind: 'MARKER' }, /kind must be one of jarvis-down, jarvis-back, other/],
    [{ title: 'MARKER', kind: 'other', body: 'MARKER' }, /only kind and title, or key/],
    [{ title: 'MARKER', kind: 'other', severity: 'info' }, /only kind and title, or key/],
    [{ title: 7, kind: 'other' }, /title must be text/],
    [{ title: `  ${ZWSP}${RLO}\n `, kind: 'other' }, /title must hold some visible text/],
    [{ title: `failed with ${TOKEN}`, kind: 'other' }, /looks like a GitHub token.*by its key/],
    // The withheld title itself, as it is or as it cleans to (L4): every withheld alert of the kind shares it.
    [{ title: WITHHELD_TITLE, kind: 'other' }, /the withheld title.*by its key/],
    [{ title: WITHHELD_TITLE, kind: 'jarvis-down' }, /the withheld title.*by its key/],
    [{ title: `  ${WITHHELD_TITLE.replace(' ', `\t${ZWSP}`)}\n`, kind: 'other' }, /the withheld title.*by its key/],
    [{ key: KEY, title: 'MARKER' }, /a key alone, or kind and title, not both/],
    [{ key: KEY, kind: 'jarvis-down' }, /a key alone, or kind and title, not both/],
    [{ key: 7 }, /key must be a local alert's key/],
    [{ key: null }, /key must be a local alert's key/],
    // No wildcard, prefix, pattern, other source's key or near miss is a key.
    ...['local:other:*', 'local:*', 'local:other:', 'local:jarvis-down', '*', '', `${KEY} `, ` ${KEY}`, `${KEY}\n`, KEY.toUpperCase(), KEY.slice(0, -1),
      `${KEY}0`, `local:mine:${ID}`, `cron:jarvis-down:${ID}`, `local:jarvis-down:${ID.slice(0, 11)}g`, `local:jarvis-down:.*`, 'MARKER']
      .map(key => [{ key }, /key must be a local alert's key/])
  ];
  for (const [body, words] of refusals) {
    const r = checkLocalAlertClear(body);
    assert.equal(r.ok, false, JSON.stringify(body));
    assert.ok(words.test(r.error), `${JSON.stringify(body)}: ${r.error}`);
    assert.ok(!r.error.includes('MARKER') && !r.error.includes(TOKEN), 'the error repeats none of the text');
  }
});

// The page's ack as server.mjs checks it, on the store's clock.
const ackedStore = () => {
  const c = clockAt();
  const acks = ackMemory();
  const e = store({ c, push: 'record', isAcked: async alert => matchingAck(alert, await acks.read(c.t), c.t) !== null });
  const ack = async key => {
    const alert = e.s.view(c.t).find(a => a.key === key);
    const made = makeAck(alert, { by: 'jeff', note: null }, c.t);
    assert.ok(made.ok, made.error);
    await acks.add(made.value, c.t);
  };
  return { ...e, acks, ack };
};

test('after a clear the same alert pushes again, even though the page acked it: within 5 minutes of its first raise too', async () => {
  for (const gap of [MIN, 20 * MIN, 23 * 3600e3]) {
    const e = ackedStore();
    assert.equal((await e.s.post(value())).body.push, 'on');
    await e.ack(KEY);
    e.c.t += Math.min(gap / 4, MIN);
    assert.equal((await e.s.post(value({ body: 'MARKER still lapsed' }))).body.push, 'acked', 'the ack covers its repeats');
    e.c.t += Math.min(gap / 4, MIN);
    const r = e.s.clear(checkLocalAlertClear({ kind: 'jarvis-down', title: 'Jarvis failed to start' }).value);
    assert.deepEqual(r, { status: 200, body: { ok: true, id: ID, key: KEY, cleared: true } });
    assert.deepEqual(e.s.view(e.c.t), [], 'gone from the strip, Needs you and its card');
    e.c.t = T0 + gap;
    const again = await e.s.post(value());
    assert.equal(again.body.push, 'on', `a relapse ${gap / MIN} minutes after the first raise pushes`);
    assert.equal(again.body.key, KEY, 'the same key: one condition');
    assert.equal(e.pushed.length, 2);
    assert.equal(e.s.view(e.c.t)[0].since, T0 + gap, 'a new instance: its own since');
    assert.ok(e.logs.includes(`local-alert: jarvis-down alert ${ID} cleared (its caller says the condition ended)`));
    assert.ok(!e.logs.join('\n').includes('failed to start'), 'no log line holds the title');
  }
});

test('without a clear, a relapse within the day is still covered by the ack: the gap the clear closes', async () => {
  const e = ackedStore();
  await e.s.post(value());
  await e.ack(KEY);
  e.c.t += 3 * 3600e3;
  assert.equal((await e.s.post(value())).body.push, 'acked');
  assert.equal(e.pushed.length, 1);
});

test('a clear by key works the same, and a clear of a key not raised is a no-op, logged at most once a minute', async () => {
  const e = store({ push: 'record' });
  await e.s.post(value());
  await e.s.post(other({ title: 'Routine failed' }));
  const otherKey = alertKey('other', 'Routine failed');
  assert.deepEqual(e.s.clear({ key: otherKey }), { status: 200, body: { ok: true, id: otherKey.slice(-12), key: otherKey, cleared: true } });
  assert.deepEqual(e.s.view(e.c.t).map(a => a.key), [KEY], 'only the one named');
  const before = e.logs.length;
  const again = e.s.clear({ key: otherKey });
  assert.deepEqual(again, { status: 200, body: { ok: true, id: otherKey.slice(-12), key: otherKey, cleared: false } });
  const never = alertKey('other', 'Never raised');
  assert.equal(e.s.clear({ key: never }).body.cleared, false);
  assert.deepEqual(e.s.view(e.c.t).map(a => a.key), [KEY], 'a no-op changes nothing');
  assert.deepEqual(e.logs.slice(before), [`local-alert: a clear for ${otherKey.slice(-12)}, which is not raised; nothing to do`], 'once a minute');
  e.c.t += MIN;
  e.s.clear({ key: never });
  assert.equal(e.logs.at(-1), `local-alert: a clear for ${never.slice(-12)}, which is not raised; nothing to do`);
  // A forgotten alert (quiet for 24 hours) is not raised either.
  e.c.t += KEEP_MS;
  assert.equal(e.s.clear({ key: KEY }).body.cleared, false);
});

test('a clear ends only the alert it names exactly: not the same words of another kind, nor one word off, nor another title', async () => {
  const e = store({ push: 'record' });
  await e.s.post(value());                                        // jarvis-down "Jarvis failed to start"
  await e.s.post(other({ title: 'Jarvis failed to start' }));      // other, same words
  await e.s.post(value({ title: 'Jarvis started degraded' }));    // jarvis-down, other words
  const keys = () => e.s.view(e.c.t).map(a => a.key).sort();
  const all = keys();
  for (const [kind, title] of [['jarvis-down', 'Jarvis failed to start!'], ['jarvis-down', 'Jarvis failed'], ['jarvis-back', 'Jarvis failed to start'], ['jarvis-down', 'jarvis failed to start']]) {
    assert.equal(e.s.clear(checkLocalAlertClear({ kind, title }).value).body.cleared, false, `${kind} ${title}`);
  }
  assert.deepEqual(keys(), all, 'none of those near misses cleared anything');
  assert.equal(e.s.clear(checkLocalAlertClear({ kind: 'other', title: 'Jarvis failed to start' }).value).body.cleared, true);
  assert.deepEqual(keys(), [KEY, alertKey('jarvis-down', 'Jarvis started degraded')].sort(), 'the jarvis-down alert with the same words stays');
  // Never the whole kind: the other jarvis-down alert stays.
  assert.equal(e.s.clear(checkLocalAlertClear({ kind: 'jarvis-down', title: 'Jarvis failed to start' }).value).body.cleared, true);
  assert.deepEqual(keys(), [alertKey('jarvis-down', 'Jarvis started degraded')]);
  await e.s.post(value());
  // A store asked with no key, or a key of another shape, clears nothing.
  assert.equal(e.s.clear({}).body.cleared, false);
  assert.equal(e.s.clear().body.cleared, false);
  assert.equal(e.s.view(e.c.t).length, 2);
});

test('the shared withheld entry is never cleared by its words, only by its key; a title one word off it is an ordinary title', async () => {
  const e = store({ push: 'record' });
  const posted = await e.s.post(checkLocalAlert({ title: `failed with ${TOKEN}`, kind: 'other' }).value);
  const withheldKey = alertKey('other', WITHHELD_TITLE);
  assert.equal(posted.body.key, withheldKey);
  assert.equal(checkLocalAlertClear({ kind: 'other', title: WITHHELD_TITLE }).ok, false);
  // Near misses are not refused, and name other keys, so they clear nothing.
  for (const title of [`${WITHHELD_TITLE}!`, WITHHELD_TITLE.toLowerCase(), 'Local alert']) {
    const r = checkLocalAlertClear({ kind: 'other', title });
    assert.equal(r.ok, true, title);
    assert.notEqual(r.value.key, withheldKey);
    assert.equal(e.s.clear(r.value).body.cleared, false, title);
  }
  assert.deepEqual(e.s.view(e.c.t).map(a => a.key), [withheldKey], 'the withheld entry stays');
  assert.equal(e.s.clear(checkLocalAlertClear({ key: withheldKey }).value).body.cleared, true, 'by its key it goes');
});

test('the "cleared" line is logged at most once a minute, and the clears held in that minute are logged as one count when it ends (L1)', async () => {
  const timers = [];
  const cleared = [];
  const e = store({
    push: 'record',
    setTimer: (fn, ms) => { const t = { fn, ms, unrefd: false, unref() { this.unrefd = true; } }; timers.push(t); return t; },
    clearTimer: t => { if (t) cleared.push(t); }
  });
  const line = `local-alert: other alert ${ID} cleared (its caller says the condition ended)`;
  const count = n => `local-alert: ${n} more clear${n === 1 ? '' : 's'} in the last minute, not logged one by one: other ${ID} (${n})`;
  const loop = async n => { for (let i = 0; i < n; i++) { await e.s.post(other()); assert.equal(e.s.clear({ key: alertKey('other', other().title) }).body.cleared, true); } };
  const clearLines = () => e.logs.filter(l => l.includes(' clear'));
  // One clear alone: its line, and no timer.
  await loop(1);
  assert.deepEqual(clearLines(), [line]);
  assert.equal(timers.filter(t => t.ms !== PUSH_WAIT_MS).length, 0, 'no timer without a repeat (the push wait\'s own timer aside)');
  // 500 more in the same minute (a buggy post-then-clear loop): no more lines, one timer, unref'd, for the rest of the minute.
  e.c.t += 10e3;
  await loop(500);
  assert.deepEqual(clearLines(), [line], 'the log does not grow with the loop');
  const clearTimers = timers.filter(t => t.ms !== PUSH_WAIT_MS);
  assert.equal(clearTimers.length, 1, 'one timer for the minute, however many clears');
  assert.equal(clearTimers[0].ms, 50e3, 'it ends with the minute that the logged line began');
  assert.equal(clearTimers[0].unrefd, true, 'it never keeps the server up');
  e.c.t += 50e3;
  clearTimers[0].fn();
  assert.deepEqual(clearLines(), [line, count(500)]);
  // The next minute starts afresh: its first clear is logged, a single repeat is counted as 1.
  await loop(1);
  e.c.t += 1e3;
  await loop(1);
  assert.deepEqual(clearLines(), [line, count(500), line]);
  assert.equal(timers.filter(t => t.ms !== PUSH_WAIT_MS).length, 2, 'the new minute\'s repeat made its own timer');
  // If the clock passes the minute before the timer runs, the count comes first and the timer is dropped.
  e.c.t += MIN;
  await loop(1);
  assert.deepEqual(clearLines(), [line, count(500), line, count(1), line]);
  assert.ok(cleared.includes(timers.filter(t => t.ms !== PUSH_WAIT_MS).at(-1)), 'the late timer was cleared');
  // A timer that then runs anyway logs nothing more.
  timers.filter(t => t.ms !== PUSH_WAIT_MS).at(-1).fn();
  assert.deepEqual(clearLines(), [line, count(500), line, count(1), line]);
  // The posts still push each time the caps allow: the throttle is the log's only.
  assert.ok(e.pushed.length >= 2);
});

// ---- Ultron's 11-28 L2 on §63/§64: the count names its alerts, close flushes it, the windows are monotonic ----

const fakeTimers = () => {
  const timers = [];
  return {
    timers,
    clearOnes: () => timers.filter(t => t.ms !== PUSH_WAIT_MS),
    setTimer: (fn, ms) => { const t = { fn, ms, unref() {} }; timers.push(t); return t; },
    clearTimer: t => { if (t) t.cleared = true; }
  };
};

test('the clears\' count line names the kind, id and count of the first five alerts held, in order, and how many were of others (L2)', async () => {
  const ft = fakeTimers();
  const e = store({ push: 'record', setTimer: ft.setTimer, clearTimer: ft.clearTimer });
  const alerts = [
    value({ title: 'Jarvis failed to start' }), other({ title: 'Routine A failed' }), other({ title: 'Routine B failed' }),
    value({ title: 'Jarvis start died' }), other({ title: 'Routine C failed' }), other({ title: 'Routine D failed' }), other({ title: 'Routine E failed' })
  ];
  const idOf = v => alertKey(v.kind, v.title).split(':')[2];
  const postClear = async v => { await e.s.post(v); assert.equal(e.s.clear({ key: alertKey(v.kind, v.title) }).body.cleared, true); };
  await postClear(alerts[0]); // the minute's logged line
  // Held: the first again twice, then each of the others once, the sixth and seventh twice.
  for (const v of [alerts[0], alerts[0], alerts[1], alerts[2], alerts[3], alerts[4], alerts[5], alerts[6], alerts[5], alerts[6]]) await postClear(v);
  const clearLines = () => e.logs.filter(l => / clear/.test(l));
  assert.equal(clearLines().length, 1);
  ft.clearOnes()[0].fn();
  assert.equal(clearLines()[1], `local-alert: 10 more clears in the last minute, not logged one by one: jarvis-down ${idOf(alerts[0])} (2), other ${idOf(alerts[1])} (1), other ${idOf(alerts[2])} (1), jarvis-down ${idOf(alerts[3])} (1), other ${idOf(alerts[4])} (1); 4 of them for other alerts`);
  for (const l of e.logs) assert.ok(!l.includes('Routine') && !l.includes('MARKER'), 'never the title or body');
  // The next minute's count names only its own.
  e.c.t += MIN;
  await postClear(alerts[6]);
  await postClear(alerts[6]);
  ft.clearOnes().at(-1).fn();
  assert.equal(clearLines().at(-1), `local-alert: 1 more clear in the last minute, not logged one by one: other ${idOf(alerts[6])} (1)`);
});

test('close() logs a held clear count at once and drops its timer; with nothing held it logs nothing (L2)', async () => {
  const ft = fakeTimers();
  const e = store({ push: 'record', setTimer: ft.setTimer, clearTimer: ft.clearTimer });
  e.s.close();
  assert.deepEqual(e.logs, [], 'nothing held, nothing logged');
  for (let i = 0; i < 3; i++) { await e.s.post(value()); e.s.clear({ key: KEY }); }
  const before = e.logs.length;
  e.s.close();
  assert.deepEqual(e.logs.slice(before), [`local-alert: 2 more clears in the last minute, not logged one by one: jarvis-down ${ID} (2)`]);
  assert.equal(ft.clearOnes()[0].cleared, true, 'the minute\'s timer is dropped');
  e.s.close();
  ft.clearOnes()[0].fn();
  assert.equal(e.logs.length, before + 1, 'logged once, not again by a second close or the timer');
});

// A wall clock (`t`) and a monotonic one (`m`) that the test moves apart.
const twoClocks = () => {
  const c = { t: T0, m: 1e6, now: () => c.t, mono: () => c.m };
  return c;
};

test('the push caps run on the monotonic clock: a wall clock set forward doesn\'t open them, one set back doesn\'t hold them shut (L2)', async () => {
  const c = twoClocks();
  const e = store({ c, push: 'record' });
  const flap = async () => { const r = await e.s.post(lapsed()); e.s.clear({ key: LAPSED_KEY }); return r.body.push; };
  assert.equal(await flap(), 'on');
  c.m += MIN; c.t += MIN;
  assert.equal(await flap(), 'on');
  c.m += MIN; c.t += MIN;
  assert.equal(await flap(), 'capped', 'the key\'s 2 an hour');
  // The wall clock jumps two hours ahead; a minute passes.
  c.t += 2 * HOUR_MS; c.m += MIN;
  assert.equal(await flap(), 'capped', 'still the same hour');
  // Then three hours back; an hour has passed since the first push.
  c.t -= 3 * HOUR_MS; c.m = 1e6 + HOUR_MS;
  assert.equal(await flap(), 'on', 'the first push\'s hour is over');
  // By default the windows run on performance.now, not Date.now: Date.now moved two hours on opens nothing.
  const realNow = Date.now;
  let wallT = T0;
  Date.now = () => wallT;
  try {
    const d = createLocalAlerts({ log: () => {}, push: () => () => ({ tried: 1, reached: 1 }) });
    const dflap = async () => { const r = await d.post(lapsed()); d.clear({ key: LAPSED_KEY }); return r.body.push; };
    assert.deepEqual([await dflap(), await dflap(), await dflap()], ['on', 'on', 'capped']);
    wallT += 2 * HOUR_MS;
    assert.equal(await dflap(), 'capped', 'a wall clock moved on opens nothing');
  } finally {
    Date.now = realNow;
  }
});

test('a duplicate counts as the alert seen again, so a repeated one is kept a day from its last repeat (L2)', async () => {
  const e = store({ push: 'record' });
  await e.s.post(value());
  e.c.t += 9 * MIN;
  assert.equal((await e.s.post(value())).body.duplicate, true);
  assert.deepEqual(e.s.view(T0 + KEEP_MS + MIN).map(a => a.key), [KEY], 'a day after the first post, kept');
  assert.deepEqual(e.s.view(T0 + 9 * MIN + KEEP_MS).map(a => a.key), [], 'a day after the duplicate, gone');
});

test('the intake\'s Retry-After, the duplicate window and the keep time run on the monotonic clock too (L2)', async () => {
  const c = twoClocks();
  const e = store({ c, push: 'record' });
  // Duplicate window: the wall says 11 minutes, a minute has passed: still a duplicate.
  await e.s.post(value());
  c.t += 11 * MIN; c.m += MIN;
  assert.equal((await e.s.post(value())).body.duplicate, true);
  // The wall goes back an hour, 11 minutes have passed: taken again, not a duplicate.
  c.t -= HOUR_MS; c.m += 10 * MIN;
  const again = await e.s.post(value());
  assert.equal(again.body.duplicate, undefined);
  // Keep time: the wall jumps a day and more; the entry, and the instance an ack is keyed on, stay.
  c.t += KEEP_MS + HOUR_MS; c.m += MIN;
  assert.deepEqual(e.s.view().map(a => [a.key, a.since]), [[KEY, T0]], 'kept, its since the first raise');
  assert.deepEqual(e.s.view(c.t).map(a => a.key), [KEY], 'a view as of now is the same');
  assert.deepEqual(e.s.view(c.t + KEEP_MS).map(a => a.key), [], 'a view a day on prunes it');
  // Intake: the other kinds' 8 taken, the wall then set back an hour: Retry-After is the hour left, not two.
  const f = twoClocks();
  const g = store({ c: f, push: null });
  for (let i = 0; i < PER_HOUR - JARVIS_DOWN_RESERVE; i++) assert.equal((await g.s.post(other({ title: `r${i}` }))).status, 200);
  f.t -= HOUR_MS;
  const over = await g.s.post(other({ title: 'one more' }));
  assert.equal(over.status, 429);
  assert.equal(over.headers['Retry-After'], '3600');
});

// Board c7831a40 (Ultron's 11-28 L1): the monotonic clock of a process starts near 0, so
// for its first ten minutes `m - takenAt` with a null `takenAt` is under DEDUPE_MS.
test('an alert never taken is no duplicate, on a monotonic clock that starts at 0', async () => {
  const c = { t: T0, m: 0, now: () => c.t, mono: () => c.m };
  const e = store({ c, push: 'record' });
  for (let i = 0; i < PER_HOUR - JARVIS_DOWN_RESERVE; i++) assert.equal((await e.s.post(other({ title: `r${i}` }))).status, 200);
  // Shown, never taken: the hour's intake is full.
  const held = await e.s.post(other({ title: 'held back' }));
  assert.deepEqual([held.status, held.body.shown], [429, true]);
  // The same post a minute on (m is 60,000, far under the ten minutes): refused again as
  // the hour's limit, never answered as a duplicate of a push that was never made.
  c.m += MIN; c.t += MIN;
  const again = await e.s.post(other({ title: 'held back' }));
  assert.deepEqual([again.status, again.body.shown, again.body.duplicate], [429, true, undefined]);
  // Once the hour has room it is taken and pushed, and only then is a repeat a duplicate.
  c.m = HOUR_MS; c.t = T0 + HOUR_MS;
  const taken = await e.s.post(other({ title: 'held back' }));
  assert.deepEqual([taken.status, taken.body.push, taken.body.duplicate], [200, 'on', undefined]);
  c.m += MIN; c.t += MIN;
  assert.equal((await e.s.post(other({ title: 'held back' }))).body.duplicate, true);
});

test('the clear\'s once-a-minute lines run on the monotonic clock: a wall clock set forward doesn\'t let a loop log every clear (L2)', async () => {
  const ft = fakeTimers();
  const c = twoClocks();
  const e = store({ c, push: 'record', setTimer: ft.setTimer, clearTimer: ft.clearTimer });
  for (let i = 0; i < 3; i++) {
    await e.s.post(value());
    e.s.clear({ key: KEY });
    e.s.clear({ key: KEY }); // a no-op
    c.t += 2 * MIN; c.m += 1e3;
  }
  assert.equal(e.logs.filter(l => / cleared \(/.test(l)).length, 1, 'one "cleared" line in the minute');
  assert.equal(e.logs.filter(l => /not raised/.test(l)).length, 1, 'one no-op line in the minute');
  assert.equal(ft.clearOnes()[0].ms, 59e3, 'the count\'s timer runs to the end of the monotonic minute (a second in)');
});

test('a clear leaves the push caps and pushes nothing, so a condition that flaps still pushes at most its hour\'s share', async () => {
  const e = store({ push: 'record' });
  const outcomes = [];
  for (let i = 0; i < 4; i++) {
    outcomes.push((await e.s.post(other({ title: 'Routine failed' }))).body.push);
    e.s.clear({ key: alertKey('other', 'Routine failed') });
    e.c.t += MIN;
  }
  assert.deepEqual(outcomes, ['on', 'on', 'capped', 'capped'], `${PUSH_PER_KEY_HOUR} an hour for one alert`);
  assert.equal(e.pushed.length, PUSH_PER_KEY_HOUR);
});

// ---- one alert's own push cap (board 95e175f6, Ultron's 11-28 L2) ----

const KEY_LINE = 'not pushed: over this alert\'s own push limit (2 an hour, 4 a day)';
const SHARED_LINE = 'not pushed: over the push limit (2 an hour, 9 a day)';
const DOWN_LINE = 'not pushed: over the limit for jarvis-down pushes; it goes when there is room, if it is still raised';
const LAPSED = 'Claude Code\'s login on the mini has lapsed';
const lapsed = (over = {}) => value({ kind: 'other', title: LAPSED, body: 'MARKER the login lapsed', ...over });
const LAPSED_KEY = alertKey('other', LAPSED);
// One relapse: raised, then cleared by its caller when the login comes back.
const relapse = async e => {
  const r = await e.s.post(lapsed());
  assert.equal(e.s.clear({ key: LAPSED_KEY }).body.cleared, true);
  return r;
};
// The last post's log line (a relapse's clear logs after it).
const takenLine = e => e.logs.filter(l => / alert [0-9a-f]{12} taken/.test(l)).at(-1);

test('one alert pushes at most 2 an hour and 4 a day; past that it is held, shown, and logged as its own limit', async () => {
  assert.deepEqual([PUSH_PER_KEY_HOUR, PUSH_PER_KEY_DAY], [2, 4]);
  assert.ok(PUSH_PER_KEY_DAY < PUSH_PER_DAY, 'inside the day\'s shared cap, so one alert always leaves some of it');
  const e = store({ push: 'record' });
  const outcomes = [];
  for (let i = 0; i < 4; i++) {
    outcomes.push((await relapse(e)).body.push);
    e.c.t += 10 * MIN;
  }
  assert.deepEqual(outcomes, ['on', 'on', 'capped', 'capped'], 'a login that flaps every 10 minutes: two pushes in the hour');
  assert.equal(e.pushed.length, 2);
  assert.equal(takenLine(e), `local-alert: other critical alert ${LAPSED_KEY.slice(-12)} taken; ${KEY_LINE}`);
  assert.ok(!e.logs.join('\n').includes('lapsed'), 'no log line holds the title');
  // Held, not hidden: the capped post is on the page until its caller clears it.
  const held = await e.s.post(lapsed());
  assert.equal(held.status, 200);
  assert.equal(held.body.push, 'capped');
  assert.equal(held.body.key, LAPSED_KEY);
  assert.deepEqual(e.s.view(e.c.t).map(a => a.key), [LAPSED_KEY]);
  e.s.clear({ key: LAPSED_KEY });
  // The hour runs from the first push: an hour after it, room for one more; then two.
  e.c.t = T0 + HOUR_MS;
  assert.equal((await relapse(e)).body.push, 'on');
  e.c.t = T0 + HOUR_MS + 10 * MIN;
  assert.equal((await relapse(e)).body.push, 'on', 'the second push\'s hour has passed too');
  e.c.t += MIN;
  assert.equal((await relapse(e)).body.push, 'capped');
  // Four in the day: the hour after that, still held, by the day's count.
  e.c.t = T0 + 3 * HOUR_MS;
  assert.equal((await relapse(e)).body.push, 'capped');
  assert.ok(takenLine(e).endsWith(KEY_LINE));
  assert.equal(e.pushed.length, PUSH_PER_KEY_DAY);
  // A day after the first push, its room comes back.
  e.c.t = T0 + DAY_MS;
  assert.equal((await relapse(e)).body.push, 'on');
});

test('an alert at its own cap leaves the day\'s to the others, and a jarvis-down alert is never behind it', async () => {
  const e = store({ push: 'record' });
  for (let i = 0; i < 3; i++) {
    await relapse(e);
    e.c.t += 5 * MIN;
  }
  assert.equal(e.pushed.length, 2, 'the flapping login took the hour\'s two');
  const failed = await e.s.post(value());
  assert.equal(failed.body.push, 'on', '"Jarvis failed to start" goes all the same');
  assert.deepEqual(e.pushed.map(a => a.title), [LAPSED, LAPSED, 'Jarvis failed to start']);
  // The board's case: a login that lapses and comes back every hour, all day.
  const day = store({ push: 'record' });
  const outcomes = [];
  for (let h = 0; h < 12; h++) {
    day.c.t = T0 + h * HOUR_MS;
    outcomes.push((await relapse(day)).body.push);
  }
  assert.deepEqual(outcomes, [...Array(PUSH_PER_KEY_DAY).fill('on'), ...Array(12 - PUSH_PER_KEY_DAY).fill('capped')]);
  day.c.t = T0 + 11 * HOUR_MS + 30 * MIN;
  assert.equal((await day.s.post(value())).body.push, 'on', 'the late start failure pushes');
  assert.equal((await day.s.post(value({ title: 'Jarvis started degraded' }))).body.push, 'on', 'and another down alert too');
  assert.equal(day.pushed.length, PUSH_PER_KEY_DAY + 2);
  // Other kinds are held per key the same way, and leave the rest to each other.
  const o = store({ push: 'record' });
  for (let i = 0; i < 3; i++) await o.s.post(other({ title: 'Routine failed', body: `MARKER ${i}` }));
  assert.equal(o.pushed.length, 2);
  assert.ok(o.logs.at(-1).endsWith(KEY_LINE));
});

test('one alert\'s count outlives its entry: a clear and the keep limit leave it, and a held push is never counted', async () => {
  const e = store({ push: 'record' });
  await relapse(e);
  e.c.t += MIN;
  await e.s.post(lapsed());
  // A clear ends the entry, not the count.
  e.c.t += MIN;
  assert.equal(e.s.clear({ key: LAPSED_KEY }).body.cleared, true);
  e.c.t += MIN;
  assert.equal((await e.s.post(lapsed())).body.push, 'capped');
  // Its day's four pushed, then pushed out of the store by KEEP_MAX newer alerts: its
  // count still holds it for the rest of the day.
  const k = store({ push: 'record' });
  for (const at of [0, MIN, HOUR_MS, HOUR_MS + MIN]) {
    k.c.t = T0 + at;
    assert.equal((await relapse(k)).body.push, 'on');
  }
  await k.s.post(lapsed());
  for (let i = 0; i < KEEP_MAX; i++) {
    k.c.t += 9 * MIN;
    await k.s.post(other({ title: `filler ${i}` }));
  }
  assert.ok(!k.s.view(k.c.t).some(a => a.key === LAPSED_KEY), 'forgotten');
  assert.ok(k.c.t - T0 < DAY_MS, 'still within the day');
  const late = await k.s.post(lapsed());
  assert.equal(late.status, 200, 'taken (the intake had room)');
  assert.equal(late.body.push, 'capped');
  assert.ok(k.logs.at(-1).endsWith(KEY_LINE));
  // A held push takes none of the shared slots: after the login's two and five held
  // relapses, the slot of the first is there for another alert once its hour is over.
  const h = store({ push: 'record' });
  await relapse(h);
  h.c.t += HOUR_MS / 2;
  await relapse(h);
  for (let i = 0; i < 5; i++) assert.equal((await relapse(h)).body.push, 'capped');
  h.c.t = T0 + HOUR_MS;
  assert.equal((await h.s.post(other({ title: 'Routine failed' }))).body.push, 'on');
  assert.equal(h.pushed.length, 3);
});

test('the shared caps still hold over the key\'s own: alerts with room of their own still meet the hour\'s 2, and the day\'s 9', async () => {
  // 2 an hour between them, and jarvis-down apart.
  const o = store({ push: 'record' });
  assert.equal((await o.s.post(other({ title: 'o1' }))).body.push, 'on');
  assert.equal((await o.s.post(other({ title: 'o2' }))).body.push, 'on');
  assert.equal((await o.s.post(other({ title: 'o3' }))).body.push, 'capped');
  assert.ok(o.logs.at(-1).endsWith(SHARED_LINE));
  assert.equal((await o.s.post(value())).body.push, 'on', 'apart from them');
  // The day: two an hour; the 10th push of the day is capped.
  const d = store({ push: 'record' });
  const titles = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'];
  let on = 0;
  for (let hour = 0; hour < 5; hour++) {
    d.c.t = T0 + hour * HOUR_MS;
    for (const title of titles.slice(hour, hour + 2)) if ((await d.s.post(other({ title, body: `MARKER ${hour}` }))).body.push === 'on') on++;
  }
  assert.equal(on, PUSH_PER_DAY, '9 in the day');
  d.c.t = T0 + 5 * HOUR_MS;
  assert.equal((await d.s.post(other({ title: 'fresh' }))).body.push, 'capped', 'a fresh key meets the day\'s cap');
  assert.ok(d.logs.at(-1).endsWith(SHARED_LINE));
});

// ---- only a push that reached a device counts (board 663c2264, Ultron's 11-28 M1 and L3) ----

// A push service whose network is down until `net.up` (tried 2, reached 0, as
// lib/chat-push.mjs answers a failed send), or that throws while `net.throws`.
const network = () => {
  const net = { up: false, throws: false, tries: 0 };
  net.push = async () => {
    net.tries++;
    if (net.throws) throw Object.assign(new Error('MARKER'), { code: 'ENETDOWN' });
    return { tried: 2, reached: net.up ? 2 : 0 };
  };
  return net;
};
// A push service the test answers by hand: each call waits until `calls[i].resolve(r)`.
const heldPush = () => {
  const calls = [];
  return { calls, push: () => new Promise(resolve => calls.push({ resolve })) };
};
const settle = () => new Promise(resolve => setImmediate(resolve));

test('a push that reached no device counts against no cap: the watch\'s retries through an outage, then the one that gets through, pushes', async () => {
  // The Jarvis watch retries an alert that reached nobody every 15 minutes. Four tries
  // in the hour reach nobody (one of them throws); the fifth, once the network is back,
  // is pushed. Before the fix the third was already held by the key's 2 an hour.
  const net = network();
  const e = store({ push: net.push });
  for (let i = 0; i < 4; i++) {
    net.throws = i === 2;
    const r = (await e.s.post(value())).body;
    assert.deepEqual([r.push, r.devices.reached], i === 2 ? ['failed', 0] : ['on', 0], `try ${i + 1}`);
    e.c.t += 15 * MIN;
  }
  net.throws = false;
  net.up = true;
  const through = (await e.s.post(value())).body;
  assert.deepEqual([through.push, through.devices], ['on', { tried: 2, reached: 2 }]);
  assert.equal(net.tries, 5, 'every try went to the push service');
  // The same over a day: four hourly tries that reach nobody, then the fifth reaches a
  // device. Before the fix the key's 4 a day held the fifth.
  const day = network();
  const d = store({ push: day.push });
  for (let h = 0; h < 4; h++) {
    d.c.t = T0 + h * HOUR_MS;
    assert.equal((await d.s.post(lapsed())).body.devices.reached, 0);
  }
  day.up = true;
  d.c.t = T0 + 4 * HOUR_MS;
  assert.equal((await d.s.post(lapsed())).body.devices.reached, 2, 'the fifth push of the day reaches Jeff');
  // A push that reached a device still counts: one more in that hour, then held.
  d.c.t += MIN;
  assert.equal((await d.s.post(lapsed({ body: 'MARKER again' }))).body.push, 'on');
  d.c.t += MIN;
  assert.equal((await d.s.post(lapsed({ body: 'MARKER a third' }))).body.push, 'capped');
  assert.ok(takenLine(d).endsWith(KEY_LINE));
});

test('a push still going counts until it answers: two pending hold the key\'s hour, and one that ends reaching nobody gives its slot back', async () => {
  const h = heldPush();
  const e = store({ push: h.push, pushWaitMs: 30 });
  assert.equal((await e.s.post(lapsed())).body.push, 'pending');
  assert.equal((await e.s.post(lapsed())).body.push, 'pending');
  assert.equal((await e.s.post(lapsed())).body.push, 'capped', 'two still going are two of the key\'s hour');
  assert.ok(takenLine(e).endsWith(KEY_LINE));
  assert.equal(h.calls.length, 2);
  // The first ends late, reaching nobody: its slot no longer counts.
  h.calls[0].resolve({ tried: 2, reached: 0 });
  await settle();
  const next = e.s.post(lapsed());
  await settle();
  assert.equal(h.calls.length, 3, 'tried again');
  h.calls[2].resolve({ tried: 2, reached: 1 });
  assert.equal((await next).body.push, 'on');
  // The second is still going and the third reached a device: the hour is full again.
  assert.equal((await e.s.post(lapsed({ body: 'MARKER more' }))).body.push, 'capped');
  // A late answer that says push is off gives its slot back too.
  h.calls[1].resolve({ tried: 0, reached: 0, off: true });
  await settle();
  const after = e.s.post(lapsed({ body: 'MARKER last' }));
  await settle();
  assert.equal(h.calls.length, 4);
  h.calls[3].resolve({ tried: 2, reached: 2 });
  assert.equal((await after).body.push, 'on');
});

test('the shared caps count only pushes that reached a device too: the hour\'s 2 and the day\'s, for jarvis-down and for the rest', async () => {
  // The hour: three down alerts that reach nobody, then a fourth that gets through.
  const net = network();
  const e = store({ push: net.push });
  for (const title of ['d1', 'd2', 'd3']) assert.equal((await e.s.post(value({ title }))).body.devices.reached, 0);
  net.up = true;
  assert.deepEqual((await e.s.post(value({ title: 'd4' }))).body.devices, { tried: 2, reached: 2 }, 'the hour had room');
  // Reached pushes still count: one more in the hour, then held.
  assert.equal((await e.s.post(value({ title: 'd5' }))).body.push, 'on');
  assert.equal((await e.s.post(value({ title: 'd6' }))).body.push, 'capped');
  assert.ok(e.logs.at(-1).endsWith(DOWN_LINE));
  // Other kinds' share (2 an hour) the same way.
  const onet = network();
  const o = store({ push: onet.push });
  for (const title of ['o1', 'o2']) await o.s.post(other({ title }));
  onet.up = true;
  assert.equal((await o.s.post(other({ title: 'o3' }))).body.devices.reached, 2);
  // The day: thirteen alerts, one every half hour, all reaching nobody; the fourteenth
  // gets through. None of them counts for the day.
  const dnet = network();
  const d = store({ push: dnet.push });
  for (let i = 0; i < 13; i++) {
    d.c.t = T0 + i * 30 * MIN;
    assert.equal((await d.s.post(value({ title: `day ${i}` }))).body.push, 'on');
  }
  dnet.up = true;
  d.c.t = T0 + 13 * 30 * MIN;
  assert.equal((await d.s.post(value({ title: 'day 13' }))).body.devices.reached, 2);
  assert.equal(dnet.tries, 14);
});

test('two posts of one alert while its push is going can\'t both pass its cap: the slot is taken before the push goes (L3)', async () => {
  const h = heldPush();
  const e = store({ push: h.push });
  const posts = [0, 1, 2].map(i => e.s.post(lapsed({ body: `MARKER ${i}` })));
  await settle();
  assert.equal(h.calls.length, 2, 'the third met the key\'s hour while the first two were still going');
  for (const c of h.calls) c.resolve({ tried: 2, reached: 2 });
  assert.deepEqual((await Promise.all(posts)).map(r => r.body.push), ['on', 'on', 'capped']);
  // A down alert's hour the same way: two in flight, then the rest are held.
  const s = heldPush();
  const f = store({ push: s.push });
  const four = ['d1', 'd2', 'd3', 'd4'].map(title => f.s.post(value({ title })));
  await settle();
  assert.equal(s.calls.length, DOWN_REPEAT_HOUR);
  for (const c of s.calls) c.resolve({ tried: 2, reached: 2 });
  assert.deepEqual((await Promise.all(four)).map(r => r.body.push), ['on', 'on', 'capped', 'capped']);
  // A slot whose push turns out off is given back: two in flight answer off, then the
  // key pushes again.
  const g = heldPush();
  const k = store({ push: g.push });
  const offs = [0, 1].map(i => k.s.post(lapsed({ body: `MARKER ${i}` })));
  await settle();
  for (const c of g.calls) c.resolve({ tried: 0, reached: 0, off: true });
  assert.deepEqual((await Promise.all(offs)).map(r => r.body.push), ['off', 'off']);
  const back = k.s.post(lapsed());
  await settle();
  assert.equal(g.calls.length, 3);
  g.calls[2].resolve({ tried: 2, reached: 2 });
  assert.equal((await back).body.push, 'on');
});

test('a clear ends the duplicate window too: the same post right after it is taken and pushed, not answered as a duplicate', async () => {
  const e = store({ push: 'record' });
  await e.s.post(value());
  e.c.t += MIN;
  assert.equal((await e.s.post(value())).body.duplicate, true);
  e.s.clear({ key: KEY });
  const r = await e.s.post(value());
  assert.equal(r.body.duplicate, undefined);
  assert.equal(r.body.push, 'on');
  assert.equal(e.pushed.length, 2);
});

test('a local alert\'s ack matches its instance exactly, so one resolved by jarvis-back and raised again minutes later pushes; other kinds keep the tolerance', async () => {
  assert.equal(sinceToleranceFor('local'), 0);
  assert.equal(sinceToleranceFor('service'), SINCE_TOLERANCE_MS);
  assert.equal(sinceToleranceFor('cron'), SINCE_TOLERANCE_MS);
  const ack = { key: KEY, kind: 'local', since: T0, by: 'jeff', note: null, at: T0, until: T0 + DAY_MS };
  assert.ok(matchingAck({ key: KEY, kind: 'local', since: T0 }, [ack], T0 + MIN));
  assert.equal(matchingAck({ key: KEY, kind: 'local', since: T0 + 1 }, [ack], T0 + MIN), null);
  const svc = { ...ack, key: 'svc:x', kind: 'service' };
  assert.ok(matchingAck({ key: 'svc:x', kind: 'service', since: T0 + 4 * MIN }, [svc], T0 + MIN), 'a wandering reading still matches');
  // A renewal of a local ack counts on only for the same instance.
  const renewed = addAck([ack], { ...ack, since: T0 + 2 * MIN, at: T0 + 3 * MIN }, T0 + 3 * MIN);
  assert.equal(renewed[0].renewals, 0, 'a new instance starts at 0');
  assert.equal(addAck([ack], { ...ack, at: T0 + 3 * MIN }, T0 + 3 * MIN)[0].renewals, 1);
  // jarvis-back's resolve, then a relapse 3 minutes after the first raise.
  const e = ackedStore();
  await e.s.post(value());
  await e.ack(KEY);
  e.c.t += MIN;
  await e.s.post(checkLocalAlert({ title: 'Jarvis is answering again', severity: 'info', kind: 'jarvis-back' }).value);
  e.c.t += 2 * MIN;
  assert.equal((await e.s.post(value())).body.push, 'on');
});

// ---- over the ingest socket ----

const scratch = async () => mkdtemp(join(tmpdir().length <= 60 ? tmpdir() : '/tmp', 'la-'));
const clean = dir => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
const send = (socketPath, payload, { method = 'POST', path = LOCAL_ALERT_ROUTE, headers = {} } = {}) => new Promise((resolve, reject) => {
  const body = payload === undefined ? '' : typeof payload === 'string' ? payload : JSON.stringify(payload);
  const req = request({ socketPath, method, path, agent: false, headers: { host: 'localhost', 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...headers } }, res => {
    let text = '';
    res.on('data', c => { text += c; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
  });
  req.on('error', err => ((err.code === 'EPIPE' || err.code === 'ECONNRESET') && body.length > LOCAL_ALERT_BODY_MAX ? resolve({ status: 'hung up', text: '' }) : reject(err)));
  req.end(body);
});
const opened = [];
after(async () => { for (const s of opened) if (s.listening) await new Promise(r => { s.closeAllConnections?.(); s.close(r); }); });
async function socketEnv({ withAlerts = true, push = 'record' } = {}) {
  const dir = await scratch();
  const sockDir = join(dir, 's');
  await mkdir(sockDir, { mode: 0o700 });
  await chmod(sockDir, 0o700);
  const path = join(sockDir, 'ingest.sock');
  const e = store({ push });
  const handler = createIngestHandler({ cache: createCache(), needsYou: createNeedsYouStore({ whoFor: () => null }), log: l => e.logs.push(l), ...(withAlerts ? { onLocalAlert: v => e.s.post(v), onLocalAlertClear: v => e.s.clear(v) } : {}) });
  const { server, problems } = await listenIngestSocket({ path, handler });
  assert.deepEqual(problems, []);
  opened.push(server);
  return { ...e, path, close: async () => { await new Promise(r => server.close(r)); await clean(dir); } };
}

test('over the ingest socket: an alert is taken, pushed and shown; a bad one is refused and its text never comes back or reaches a log', async () => {
  const e = await socketEnv();
  try {
    const ok = await send(e.path, { title: 'Jarvis failed to start', body: 'MARKER no bot token', severity: 'critical', kind: 'jarvis-down' });
    assert.equal(ok.status, 200, ok.text);
    assert.deepEqual(JSON.parse(ok.text), { ok: true, id: ID, key: KEY, push: 'on', devices: { tried: 2, reached: 2 } });
    assert.equal(e.pushed.length, 1);
    assert.equal(e.s.view(e.c.t)[0].about, 'jarvis-down');
    const refusals = [
      [{ title: 'MARKER', severity: 'loud' }, 400, /severity must be one of/],
      [{ title: 'MARKER', from: 'jeff' }, 400, /only title, body, severity and kind/],
      ['{"title":"MARKER"', 400, /./],
      [['MARKER'], 400, /must be an object/]
    ];
    for (const [body, status, words] of refusals) {
      const r = await send(e.path, body);
      assert.equal(r.status, status, r.text);
      assert.ok(words.test(JSON.parse(r.text).error), r.text);
      assert.ok(!r.text.includes('MARKER'), 'the answer repeats none of the text');
    }
    assert.equal((await send(e.path, { title: 'MARKER' }, { headers: { 'content-type': 'text/plain' } })).status, 415);
    assert.equal((await send(e.path, { title: 'MARKER' }, { headers: { origin: 'https://evil.example' } })).status, 403);
    assert.equal((await send(e.path, undefined, { method: 'GET' })).status, 404);
    assert.equal((await send(e.path, { title: 'MARKER' }, { path: `${LOCAL_ALERT_ROUTE}/` })).status, 404);
    const big = await send(e.path, { title: 'MARKER', body: 'M'.repeat(LOCAL_ALERT_BODY_MAX) });
    assert.ok(big.status === 413 || big.status === 'hung up', String(big.status));
    assert.equal(e.s.view(e.c.t).length, 1, 'none of the refused posts was taken');
    assert.equal(e.pushed.length, 1, 'or pushed');
    assert.ok(!e.logs.join('\n').includes('MARKER'), 'no log line holds the text');
  } finally { await e.close(); }
});

test('over the ingest socket: a request carrying any proxy header is refused unread, and the log names the header, never its value', async () => {
  const e = await socketEnv();
  try {
    for (const h of PROXY_HEADERS) {
      const r = await send(e.path, { title: 'MARKER' }, { headers: { [h]: 'MARKER-value' } });
      assert.equal(r.status, 403, h);
      assert.deepEqual(JSON.parse(r.text), { error: 'a local alert never comes through a proxy' });
      assert.equal(r.headers.connection, 'close', 'answered and hung up, the body unread');
    }
    // An empty one counts too: a proxy that sets a header sets it.
    assert.equal((await send(e.path, { title: 'MARKER' }, { headers: { 'x-forwarded-for': '' } })).status, 403);
    assert.equal(e.s.view(e.c.t).length, 0);
    assert.equal(e.pushed.length, 0);
    assert.ok(e.logs.includes('local-alert: refused a post that came through a proxy (tailscale-user-login)'));
    assert.ok(!e.logs.join('\n').includes('MARKER'));
  } finally { await e.close(); }
});

test('over the ingest socket: the limits answer as the store does, and without a store the route answers 503', async () => {
  const e = await socketEnv();
  try {
    assert.equal((await send(e.path, { title: 'same', kind: 'jarvis-down' })).status, 200);
    const sameKey = alertKey('jarvis-down', 'same');
    assert.deepEqual(JSON.parse((await send(e.path, { title: 'same', kind: 'jarvis-down' })).text),
      { ok: true, id: sameKey.slice(-12), key: sameKey, duplicate: true, push: 'on', devices: { tried: 2, reached: 2 } });
    for (let i = 1; i < PER_HOUR; i++) assert.equal((await send(e.path, { title: `n${i}`, kind: 'jarvis-down' })).status, 200);
    const r = await send(e.path, { title: 'eleventh' });
    assert.equal(r.status, 429);
    assert.equal(r.headers['retry-after'], String(HOUR_MS / 1000));
    assert.equal(JSON.parse(r.text).shown, true);
    assert.ok(e.s.view(e.c.t).some(a => a.text === 'eleventh'), 'refused by the limit, still on the page');
  } finally { await e.close(); }
  const off = await socketEnv({ withAlerts: false });
  try {
    const r = await send(off.path, { title: 'x' });
    assert.equal(r.status, 503);
    assert.deepEqual(JSON.parse(r.text), { error: 'local alerts are not set up on this server' });
  } finally { await off.close(); }
});

test('over the ingest socket: a clear ends one alert, so its next post pushes again; a bad clear is refused in fixed words', async () => {
  const e = await socketEnv();
  const clear = (payload, opts = {}) => send(e.path, payload, { path: LOCAL_ALERT_CLEAR_ROUTE, ...opts });
  try {
    assert.equal((await send(e.path, { title: 'Jarvis failed to start', body: 'MARKER no login', severity: 'critical', kind: 'jarvis-down' })).status, 200);
    assert.equal((await send(e.path, { title: 'Routine failed' })).status, 200);
    const r = await clear({ kind: 'jarvis-down', title: 'Jarvis failed to start' });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(JSON.parse(r.text), { ok: true, id: ID, key: KEY, cleared: true });
    assert.deepEqual(e.s.view(e.c.t).map(a => a.text), ['Routine failed'], 'the other alert stays');
    // The same post right away: not a duplicate, pushed again.
    const again = JSON.parse((await send(e.path, { title: 'Jarvis failed to start', body: 'MARKER no login', severity: 'critical', kind: 'jarvis-down' })).text);
    assert.equal(again.duplicate, undefined);
    assert.equal(again.push, 'on');
    assert.equal(e.pushed.length, 3);
    // By key, and a key not raised: both 200.
    assert.deepEqual(JSON.parse((await clear({ key: KEY })).text), { ok: true, id: ID, key: KEY, cleared: true });
    assert.deepEqual(JSON.parse((await clear({ key: KEY })).text), { ok: true, id: ID, key: KEY, cleared: false });
    const refusals = [
      [{ title: 'MARKER' }, 400, /kind is required/],
      [{ kind: 'other' }, 400, /title must be text/],
      [{ key: 'local:other:*' }, 400, /key must be a local alert's key/],
      [{ key: KEY, title: 'MARKER' }, 400, /not both/],
      [{ title: 'MARKER', kind: 'other', body: 'MARKER' }, 400, /only kind and title, or key/],
      ['{"title":"MARKER"', 400, /./],
      [['MARKER'], 400, /must be an object/]
    ];
    for (const [body, status, words] of refusals) {
      const res = await clear(body);
      assert.equal(res.status, status, res.text);
      assert.ok(words.test(JSON.parse(res.text).error), res.text);
      assert.ok(!res.text.includes('MARKER'), 'the answer repeats none of the text');
    }
    assert.equal((await clear({ key: KEY }, { headers: { 'content-type': 'text/plain' } })).status, 415);
    assert.equal((await clear({ key: KEY }, { headers: { origin: 'https://evil.example' } })).status, 403);
    assert.equal((await clear(undefined, { method: 'GET' })).status, 404);
    assert.equal((await send(e.path, { key: KEY }, { path: `${LOCAL_ALERT_CLEAR_ROUTE}/` })).status, 404);
    const big = await clear({ kind: 'other', title: 'M'.repeat(LOCAL_ALERT_BODY_MAX) });
    assert.ok(big.status === 413 || big.status === 'hung up', String(big.status));
    assert.deepEqual(e.s.view(e.c.t).map(a => a.text), ['Routine failed'], 'no refused clear touched an alert');
    for (const h of PROXY_HEADERS) {
      const p = await clear({ kind: 'other', title: 'Routine failed' }, { headers: { [h]: 'MARKER-value' } });
      assert.equal(p.status, 403, h);
      assert.deepEqual(JSON.parse(p.text), { error: 'a local alert\'s clear never comes through a proxy' });
      assert.equal(p.headers.connection, 'close');
    }
    assert.deepEqual(e.s.view(e.c.t).map(a => a.text), ['Routine failed'], 'a proxied clear cleared nothing');
    assert.ok(e.logs.includes('local-alert: refused a clear that came through a proxy (via)'));
    assert.ok(!e.logs.join('\n').includes('MARKER'), 'no log line holds the text');
  } finally { await e.close(); }
  const off = await socketEnv({ withAlerts: false });
  try {
    const r = await send(off.path, { key: KEY }, { path: LOCAL_ALERT_CLEAR_ROUTE });
    assert.equal(r.status, 503);
    assert.deepEqual(JSON.parse(r.text), { error: 'local alerts are not set up on this server' });
  } finally { await off.close(); }
});

test('a proxied clear is answered and hung up before its body is read', async () => {
  const logs = [];
  const handler = createIngestHandler({ cache: createCache(), log: l => logs.push(l), onLocalAlertClear: () => { throw new Error('a proxied clear reached the store'); } });
  let read = false;
  const req = {
    method: 'POST', url: LOCAL_ALERT_CLEAR_ROUTE, headers: { host: 'localhost', 'content-type': 'application/json', 'x-forwarded-for': '100.64.0.7' },
    on(evt, fn) { if (evt === 'data') { read = true; fn(Buffer.from('{"key":"x"}')); } if (evt === 'end') fn(); return req; },
    destroy() {}, unpipe() {}, pause() {}
  };
  const res = { statusCode: 200, body: '', headers: {}, headersSent: false, writeHead(code, h) { if (res.finished) throw new Error('writeHead twice'); res.statusCode = code; Object.assign(res.headers, h ?? {}); }, end(body) { res.body = body ?? ''; res.finished = true; } };
  await handler(req, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.headers.Connection, 'close');
  assert.equal(read, false, 'the body is never read');
  assert.deepEqual(logs, ['local-alert: refused a clear that came through a proxy (x-forwarded-for)']);
});

test('a proxied post is answered and hung up before its body is read', async () => {
  const logs = [];
  const handler = createIngestHandler({ cache: createCache(), log: l => logs.push(l), onLocalAlert: () => { throw new Error('a proxied post reached the store'); } });
  let read = false;
  const req = {
    method: 'POST', url: LOCAL_ALERT_ROUTE, headers: { host: 'localhost', 'content-type': 'application/json', via: '1.1 proxy' },
    on(evt, fn) { if (evt === 'data') { read = true; fn(Buffer.from('{"title":"x"}')); } if (evt === 'end') fn(); return req; },
    destroy() {}, unpipe() {}, pause() {}
  };
  const res = { statusCode: 200, body: '', headers: {}, headersSent: false, writeHead(code, h) { if (res.finished) throw new Error('writeHead twice'); res.statusCode = code; Object.assign(res.headers, h ?? {}); }, end(body) { res.body = body ?? ''; res.finished = true; } };
  await handler(req, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.headers.Connection, 'close');
  assert.equal(read, false, 'the body is never read');
  assert.deepEqual(logs, ['local-alert: refused a post that came through a proxy (via)']);
});

// ---- never on the TCP port ----

test('the TCP port refuses the route and its clear unread, from loopback with no proxy header too, whatever ingest.tcp says', async () => {
  assert.ok(INGEST_ROUTES.has(LOCAL_ALERT_ROUTE));
  assert.ok(INGEST_ROUTES.has(LOCAL_ALERT_CLEAR_ROUTE));
  for (const url of [LOCAL_ALERT_ROUTE, LOCAL_ALERT_CLEAR_ROUTE]) await tcpRefuses(url);
});

async function tcpRefuses(url) {
  const cases = [
    ['loopback', { host: '127.0.0.1:8322' }, { remoteAddress: '127.0.0.1' }],
    ['localhost', { host: 'localhost:8322' }, { remoteAddress: '::1' }],
    ['through Serve', { host: 'mini.example.ts.net', 'x-forwarded-for': '100.64.0.7', 'tailscale-user-login': 'someone@example.com' }, { remoteAddress: '127.0.0.1' }],
    ['from the network', { host: '127.0.0.1:8322' }, { remoteAddress: '100.64.0.7' }]
  ];
  for (const ingest of [undefined, { tcp: 'legacy' }, { tcp: 'off' }]) {
    for (const [name, headers, socket] of cases) {
      const logged = [];
      const handler = createHandler({
        cache: createCache(), needsYou: createNeedsYouStore({ whoFor: () => null }), log: l => logged.push(l),
        todos: { readState: async () => ({ todos: [], revision: null }), save: async l => ({ todos: l, revision: null }) },
        config: { warnThreshold: 85, showAlertBanner: true, present: true, ...(ingest ? { ingest } : {}) },
        localAlerts: { view: () => [], post: () => { throw new Error('the TCP port reached the store'); }, clear: () => { throw new Error('the TCP port reached the clear'); } },
        onLocalAlert: () => { throw new Error('the TCP port reached the way in'); },
        onLocalAlertClear: () => { throw new Error('the TCP port reached the clear\'s way in'); }
      });
      let read = false;
      const req = {
        method: 'POST', url, headers: { ...headers, 'content-type': 'application/json' }, socket,
        on(evt, fn) { if (evt === 'data') { read = true; fn(Buffer.from('{"title":"x"}')); } if (evt === 'end') fn(); return req; },
        destroy() {}, unpipe() {}, pause() {}
      };
      const res = { statusCode: 200, body: '', headers: {}, setHeader() {}, writeHead(code, h) { if (res.finished) throw new Error('writeHead twice'); res.statusCode = code; Object.assign(res.headers, h ?? {}); }, end(body) { res.body = body ?? ''; res.finished = true; } };
      await handler(req, res);
      assert.equal(res.statusCode, 403, `${url} ${name} ${JSON.stringify(ingest)}`);
      assert.match(JSON.parse(res.body).error, /Unix socket only/);
      assert.equal(res.headers.Connection, 'close');
      assert.equal(read, false, 'the body is never read');
    }
  }
}

// ---- the push ----

const receiver = () => {
  const ua = createECDH('prime256v1');
  ua.generateKeys();
  const auth = b64u(randomBytes(16));
  return { ua, auth, sub: { endpoint: `https://web.push.apple.com/${randomBytes(6).toString('hex')}`, expirationTime: null, keys: { p256dh: b64u(ua.getPublicKey()), auth }, origin: 'https://mini.example.ts.net' } };
};
function pushEnv({ vapid = true, status = 201, targets = 2, countedDevices = [], fails = [] } = {}) {
  const sent = [];
  const logs = [];
  const rs = Array.from({ length: targets }, receiver);
  const svc = createPushService({
    devices: { pushTargets: () => rs.map((r, i) => ({ id: `d${i}`, name: `device ${i}`, push: r.sub })), dropPush: async () => false },
    store: { subscribe: () => () => {}, openPermissions: () => [] },
    socket: { status: () => ({ channelConnected: true, lastHeartbeatAt: Date.now() }) },
    lastStream: () => null,
    vapid: vapid ? { ...vapidKeys(newVapidKeys().privateKey), subject: 'mailto:owner@example.com' } : null,
    log: l => logs.push(l),
    fetchImpl: async (url, init) => { sent.push({ url, init }); return { status: fails.some(i => rs[i].sub.endpoint === url) ? 500 : status, arrayBuffer: async () => new ArrayBuffer(0) }; },
    checkMs: 3600e3, countedDevices
  });
  const opened = i => sent.filter(x => x.url === rs[i].sub.endpoint).map(x => JSON.parse(decrypt({ body: x.init.body, uaPrivate: rs[i].ua.getPrivateKey(), authSecret: rs[i].auth })));
  return { svc, sent, logs, rs, opened };
}

test('localAlert pushes the alert\'s own title and body to every device: urgent unless info, no Topic, kept 6 hours, a tap to the Overview, no badge', async () => {
  const p = pushEnv();
  try {
    assert.deepEqual(await p.svc.localAlert({ title: 'Jarvis failed to start', body: 'No bot token.\nSee the log.', severity: 'critical' }), { tried: 2, reached: 2 });
    assert.equal(p.sent.length, 2);
    for (const i of [0, 1]) {
      assert.deepEqual(p.opened(i), [{ web_push: 8030, notification: { title: 'Local alert: Jarvis failed to start', body: 'No bot token.\nSee the log.', navigate: 'https://mini.example.ts.net/#overview' } }]);
    }
    for (const s of p.sent) {
      assert.equal(s.init.headers.Urgency, 'high');
      assert.equal(s.init.headers.TTL, String(ALERT_TTL_S));
      assert.equal(ALERT_TTL_S, 6 * 3600);
      assert.equal(s.init.headers.Topic, undefined, 'two alerts never replace each other');
    }
    await p.svc.localAlert({ title: 'a', body: 'b', severity: 'warning' });
    await p.svc.localAlert({ title: 'a', body: 'b', severity: 'info' });
    assert.deepEqual(p.sent.slice(2).map(s => s.init.headers.Urgency), ['high', 'high', 'normal', 'normal']);
    assert.ok(p.logs.includes('push: a local alert went to 2 of 2 devices'));
    assert.ok(!p.logs.join('\n').includes('bot token'));
  } finally { p.svc.stop(); }
});

test('localAlert reports what the push service took, and says off with no key', async () => {
  const failing = pushEnv({ status: 500, targets: 1 });
  try {
    assert.deepEqual(await failing.svc.localAlert({ title: 'a', body: 'b', severity: 'warning' }), { tried: 1, reached: 0 });
    assert.ok(failing.logs.includes('push: a local alert went to 0 of 1 device'));
  } finally { failing.svc.stop(); }
  const off = pushEnv({ vapid: false });
  try {
    assert.deepEqual(await off.svc.localAlert({ title: 'a', body: 'b', severity: 'warning' }), { tried: 0, reached: 0, off: true });
    assert.equal(off.sent.length, 0);
  } finally { off.svc.stop(); }
});

test('localAlert says how many counted devices took it, only while one takes pushes, and can go to those alone', async () => {
  const words = { title: 'a', body: 'b', severity: 'warning' };
  for (const [opts, all, alone, sent, line] of [
    [{ countedDevices: ['d1'] }, { tried: 2, reached: 2, counted: 1 }, { tried: 1, reached: 1, counted: 1 }, [1, 2], '1 of 1 counted device'],
    [{ countedDevices: ['d1'], fails: [1] }, { tried: 2, reached: 1, counted: 0 }, { tried: 1, reached: 0, counted: 0 }, [1, 2], '0 of 1 counted device'],
    [{ countedDevices: ['gone'] }, { tried: 2, reached: 2 }, { tried: 0, reached: 0 }, [1, 1], '0 of 0 counted devices']
  ]) {
    const p = pushEnv(opts);
    try {
      assert.deepEqual(await p.svc.localAlert(words), all);
      assert.deepEqual(await p.svc.localAlert(words, { countedOnly: true }), alone);
      assert.deepEqual([0, 1].map(i => p.sent.filter(x => x.url === p.rs[i].sub.endpoint).length), sent);
      assert.equal(p.logs.at(-1), `push: a local alert went to ${line}`);
    } finally { p.svc.stop(); }
  }
});

test('the longest alert there can be still goes out in one record and reaches the device', async () => {
  assert.equal(ALERT_PAYLOAD_MAX, 3072, 'well under one record (4,096 bytes less the tag and the delimiter)');
  const p = pushEnv({ targets: 1 });
  try {
    const worst = String.fromCodePoint(0x1f600).repeat(BODY_MAX);
    assert.deepEqual(await p.svc.localAlert({ title: ASTRAL.repeat(TITLE_MAX), body: worst, severity: 'critical' }), { tried: 1, reached: 1 });
    assert.equal(p.opened(0)[0].notification.title, `Local alert: ${ASTRAL.repeat(TITLE_MAX)}`);
  } finally { p.svc.stop(); }
});

test('a body too long for one record is cut to fit, and an empty title or body gets fixed words', () => {
  const big = payloadFor('alert', 'https://mini.example.ts.net', { title: ASTRAL.repeat(TITLE_MAX), body: ASTRAL.repeat(BODY_MAX), severity: 'critical' });
  assert.ok(Buffer.byteLength(JSON.stringify(big)) <= ALERT_PAYLOAD_MAX);
  assert.ok(big.notification.body.endsWith(ELLIPSIS));
  assert.ok(big.notification.body.startsWith(ASTRAL.repeat(100)), 'cut from the end, by whole code points');
  assert.equal(big.notification.title, `Local alert: ${ASTRAL.repeat(TITLE_MAX)}`, 'the title is never cut here');
  const small = payloadFor('alert', 'https://mini.example.ts.net', { title: 'short', body: 'b'.repeat(BODY_MAX) });
  assert.equal(small.notification.body, 'b'.repeat(BODY_MAX), 'a body that fits is untouched');
  assert.deepEqual(payloadFor('alert', 'http://evil.example', { title: '', body: '' }), { web_push: 8030, notification: { title: ALERT_FALLBACK_TITLE, body: ALERT_FALLBACK_BODY, navigate: '/#overview' } });
  assert.equal(ALERT_FALLBACK_TITLE, 'Local alert');
});

test('every local alert\'s push title carries the fixed marker, so a script can\'t pass for the server\'s own lines', () => {
  assert.equal(ALERT_TITLE_PREFIX, 'Local alert: ');
  for (const title of ['Jarvis', 'Jarvis needs an approval', 'JarvisOS', 'Control Room']) {
    const n = payloadFor('alert', 'https://mini.example.ts.net', { title, body: 'Jarvis needs an approval' }).notification;
    assert.equal(n.title, `Local alert: ${title}`);
    assert.notEqual(n.title, 'Jarvis');
  }
});

test('end to end over the socket: the store asks for the push service on each post, so an alert after the chat starts is pushed', async () => {
  const p = pushEnv({ targets: 1 });
  let live = null;
  const dir = await scratch();
  const sockDir = join(dir, 's');
  await mkdir(sockDir, { mode: 0o700 });
  const path = join(sockDir, 'ingest.sock');
  const s = createLocalAlerts({ push: () => live, log: () => {} });
  const { server } = await listenIngestSocket({ path, handler: createIngestHandler({ cache: createCache(), onLocalAlert: v => s.post(v) }) });
  opened.push(server);
  try {
    assert.equal(JSON.parse((await send(path, { title: 'before the chat' })).text).push, 'off');
    live = a => p.svc.localAlert(a);
    const r = JSON.parse((await send(path, { title: 'Jarvis started degraded', body: 'The Discord plugin did not load.', kind: 'jarvis-down' })).text);
    assert.deepEqual(r.devices, { tried: 1, reached: 1 });
    assert.deepEqual(p.opened(0)[0].notification, { title: 'Local alert: Jarvis started degraded', body: `The Discord plugin did not load.\n\n${RECOVER_LINE}`, navigate: 'https://mini.example.ts.net/#overview' });
  } finally {
    p.svc.stop();
    await new Promise(r => server.close(r));
    await clean(dir);
  }
});

// ---- the strip, Needs you and acks ----

const mockRes = () => {
  const res = { statusCode: 200, headers: {}, body: '' };
  res.writeHead = (code, hdrs) => { if (res.finished) throw new Error('writeHead twice'); res.statusCode = code; Object.assign(res.headers, hdrs ?? {}); };
  res.end = body => { res.body = body ?? ''; res.finished = true; };
  return res;
};
const call = async (handler, method, url, body, headers = {}) => {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const req = {
    method, url, socket: { remoteAddress: '127.0.0.1' },
    headers: { host: '127.0.0.1:8322', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    on(evt, fn) {
      if (evt === 'data' && body !== undefined) fn(Buffer.from(raw));
      if (evt === 'end') fn();
      return req;
    },
    unpipe() {}, pause() {}
  };
  const res = mockRes();
  await handler(req, res);
  return res;
};
const ackMemory = () => {
  let list = [];
  return {
    read: async now => activeAcks(list, now),
    add: async (a, now) => { list = addAck(list, a, now); return list; },
    remove: async (k, now) => { list = removeAck(list, k, now); return list; }
  };
};
const dashboardHandler = (localAlerts, { showAlertBanner = true, acks = ackMemory() } = {}) => {
  const cache = createCache();
  cache.set('health', { jobs: { status: 'ok', error: null, list: [] }, services: [{ key: 'launchd:Tunnel', kind: 'launchd', name: 'Tunnel', state: 'down', downSince: Date.now() - 3600e3 }] });
  return createHandler({
    cache, localAlerts, acks, log: () => {},
    todos: { readState: async () => ({ todos: [], revision: null }), save: async l => ({ todos: l, revision: null }) },
    config: { warnThreshold: 85, showAlertBanner, present: true }
  });
};

test('the dashboard lists local alerts first in `alerts`, with what the strip and Needs you draw; acking one moves it to `acked`', async () => {
  const s = createLocalAlerts({ log: () => {} });
  await s.post(value());
  const handler = dashboardHandler(s);
  const payload = JSON.parse((await call(handler, 'GET', '/api/dashboard')).body);
  assert.deepEqual(payload.alerts.map(a => a.kind), ['local', 'service']);
  const local = payload.alerts[0];
  assert.equal(local.text, 'Jarvis failed to start');
  assert.equal(local.body, 'MARKER the bot token is missing');
  assert.equal(local.about, 'jarvis-down');
  assert.equal(local.severity, 'critical');
  assert.ok(Number.isFinite(local.at) && local.since === local.at);
  // The ack: the default is 24 hours, the alert's own life.
  const acked = await call(handler, 'POST', '/api/acks', { key: local.key, note: 'seen' }, { origin: 'http://127.0.0.1:8322' });
  assert.equal(acked.statusCode, 200, acked.body);
  const after = JSON.parse((await call(handler, 'GET', '/api/dashboard')).body);
  assert.deepEqual(after.alerts.map(a => a.kind), ['service']);
  assert.deepEqual(after.acked.map(a => a.key), [local.key]);
  assert.equal(after.acked[0].ack.kind, 'local');
  assert.ok(Math.abs(after.acked[0].ack.until - (after.acked[0].ack.at + 24 * 3600e3)) < 1000);
});

test('with the banner off no local alert reaches the page, and a server without the store raises none', async () => {
  const s = createLocalAlerts({ log: () => {} });
  await s.post(value());
  const payload = JSON.parse((await call(dashboardHandler(s, { showAlertBanner: false }), 'GET', '/api/dashboard')).body);
  assert.deepEqual(payload.alerts, []);
  const bare = JSON.parse((await call(dashboardHandler(undefined), 'GET', '/api/dashboard')).body);
  assert.deepEqual(bare.alerts.map(a => a.kind), ['service']);
});

test('with server.mjs\'s ack check, one ack from the page covers the repeats: they stay in `acked` and are never pushed', async () => {
  const acks = ackMemory();
  const pushed = [];
  const s = createLocalAlerts({
    log: () => {},
    push: () => a => { pushed.push(a); return { tried: 1, reached: 1 }; },
    isAcked: async alert => matchingAck(alert, await acks.read(Date.now()), Date.now()) !== null
  });
  await s.post(value());
  const handler = dashboardHandler(s, { acks });
  const key = JSON.parse((await call(handler, 'GET', '/api/dashboard')).body).alerts[0].key;
  assert.equal(key, KEY);
  assert.equal((await call(handler, 'POST', '/api/acks', { key }, { origin: 'http://127.0.0.1:8322' })).statusCode, 200);
  for (const body of ['MARKER repeat one', 'MARKER repeat two']) {
    const r = await s.post(value({ body }));
    assert.equal(r.body.push, 'acked');
  }
  assert.equal(pushed.length, 1);
  const after = JSON.parse((await call(handler, 'GET', '/api/dashboard')).body);
  assert.deepEqual(after.alerts.map(a => a.kind), ['service']);
  assert.deepEqual(after.acked.map(a => [a.key, a.body]), [[KEY, 'MARKER repeat two']]);
});

test('a cleared alert leaves the dashboard\'s `alerts` and `acked`, and its next post is back in `alerts`', async () => {
  const acks = ackMemory();
  const s = createLocalAlerts({
    log: () => {},
    push: () => () => ({ tried: 1, reached: 1 }),
    isAcked: async alert => matchingAck(alert, await acks.read(Date.now()), Date.now()) !== null
  });
  await s.post(value());
  const handler = dashboardHandler(s, { acks });
  assert.equal((await call(handler, 'POST', '/api/acks', { key: KEY }, { origin: 'http://127.0.0.1:8322' })).statusCode, 200);
  assert.deepEqual(JSON.parse((await call(handler, 'GET', '/api/dashboard')).body).acked.map(a => a.key), [KEY]);
  assert.equal(s.clear({ key: KEY }).body.cleared, true);
  const cleared = JSON.parse((await call(handler, 'GET', '/api/dashboard')).body);
  assert.deepEqual(cleared.alerts.map(a => a.kind), ['service']);
  assert.deepEqual(cleared.acked, [], 'the stale card goes too');
  // The relapse, a moment later on the real clock: a new instance the old ack doesn't cover.
  await new Promise(r => setTimeout(r, 2));
  assert.equal((await s.post(value())).body.push, 'on');
  assert.deepEqual(JSON.parse((await call(handler, 'GET', '/api/dashboard')).body).alerts.map(a => a.kind), ['local', 'service']);
});

// ---- the docs ----

test('README: a caller\'s body carries fixed words and a log path only, and reached under 1 means not delivered', async () => {
  const s = readmeSection("### A local script's alert");
  const flat = s.replace(/\s+/g, ' ');
  assert.ok(flat.includes('never carries a log tail, command output or a URL with parameters'), 'the L7 rule');
  assert.ok(flat.includes('only fixed words and the path of the log'), 'what it carries instead');
  assert.ok(flat.includes('`reached` under 1 means not delivered'), 'the L3 rule');
  assert.ok(flat.includes('local-alerts-off'), 'the kill file');
});

test('README and NEXT §20: the ntfy reasoning is general, never a claim about the live machine\'s Keychain', async () => {
  // §1-§100 moved to docs/NEXT-archive-1.md on 2026-12-18, numbers unchanged.
  const next = await readFile(new URL('../../docs/NEXT-archive-1.md', import.meta.url), 'utf8');
  const parts = [readmeSection("### A local script's alert"), readmeSection('### Project alerts'), sectionOf(next, '## 20. ')];
  for (const s of parts) {
    const flat = s.replace(/\s+/g, ' ');
    assert.ok(!/missing from the Keychain|Keychain items missing|ntfy fallback is dead|dead ntfy|found missing/i.test(flat), flat.slice(0, 80));
  }
});

// ---- the wiring ----

// server.mjs starts `claude -p` and can't run in a test.
test('server.mjs: the ingest socket\'s handler gets onLocalAlert, the TCP handler the store\'s view, and the chat sets the push', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /handler: createIngestHandler\(\{[^}]*\bonLocalAlert\b[^}]*\}\)/);
  assert.match(src, /const localAlertsKilled = \(\) => \(localAlertsOff \?\?= killSwitch\(join\(stateDir, LOCAL_ALERTS_KILL_FILE\), \{ name: LOCAL_ALERTS_KILL_FILE, onError: pageSwitch\('no local or project alert is pushed to the devices'\) \}\)\)\(\);/);
  assert.match(src, /const localAlerts = createLocalAlerts\(\{\s*push: \(\) => localAlertPush,\s*killed: localAlertsKilled,\s*isAcked: async alert => matchingAck\(alert, await ackStore\.read\(Date\.now\(\)\), Date\.now\(\)\) !== null,\s*onPushed: told => \{ reached\.landed\(told\.key, told\.at\); repush\?\.note\(\{ kind: 'alert', \.\.\.told \}\); \},\s*onOver: key => reached\.cleared\(key\)\s*\}\);/);
  assert.match(src, /import \{ createLocalAlerts, KILL_FILE as LOCAL_ALERTS_KILL_FILE \} from '\.\/lib\/local-alerts\.mjs';/);
  assert.match(src, /const stateDir = join\(homedir\(\), '\.local', 'state', 'jarvis-os'\);/);
  assert.match(src, /const onLocalAlert = value => reached\.local\(value, \(\) => localAlerts\.post\(value\)\);/);
  assert.match(src, /localAlertPush = \(alert, opts\) => push\.localAlert\(alert, opts\);/);
  assert.match(src, /const api = createHandler\(\{\s*cache, todos, config, acks: ackStore, needsYou, localAlerts,/);
  // Only the socket's handler takes posts: the TCP handler is never given the way in.
  const uses = src.split('\n').filter(l => /\bonLocalAlert\b/.test(l) && !/^\s*\/\//.test(l));
  assert.equal(uses.length, 2, 'the definition and the socket\'s handler');
  // The clear (board a29e2dbc): on the socket's handler alone too.
  assert.match(src, /handler: createIngestHandler\(\{[^}]*\bonLocalAlertClear\b[^}]*\}\)/);
  assert.match(src, /const onLocalAlertClear = value => \{ reached\.cleared\(value\.key\); return localAlerts\.clear\(value\); \};/);
  const clears = src.split('\n').filter(l => /\bonLocalAlertClear\b/.test(l) && !/^\s*\/\//.test(l));
  assert.equal(clears.length, 2, 'the clear\'s definition and the socket\'s handler');
  // A held clear count is logged as the process exits (Ultron's 11-28 L2), on 'exit' only:
  // nothing in the server catches a signal (test/heal-restart.test.mjs, L8).
  assert.match(src, /\nprocess\.on\('exit', \(\) => localAlerts\.close\(\)\);/);
});
