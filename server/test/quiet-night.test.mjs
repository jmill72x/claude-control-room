// At night an alert that can wait makes no sound, and nothing else is quieter (lib/quiet-night.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { canWait, goesQuiet, silenced, QUIET_NIGHT_ON } from '../lib/quiet-night.mjs';
import { createPushService, payloadFor, TOPICS, ALERT_TTL_S } from '../lib/chat-push.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';
import { NOT_READ_TEXT } from '../lib/limit-warnings.mjs';
import { vapidKeys, newVapidKeys, decrypt, b64u } from '../lib/webpush.mjs';

const at = (h, m = 0, s = 0) => new Date(2026, 11, 30, h, m, s).getTime();
const ORIGIN = 'https://mini.example.ts.net';
const TAG = `jos-project-${'a'.repeat(16)}`;
const local = severity => ({ title: 'The disk has room again', body: 'All clear.', severity });
const project = severity => ({ title: 'Writer: Drafts are ready', feed: true, tag: TAG, severity });

// The real service with one device, a clock the test sets and a push service that only takes notes.
function rig({ status = 201 } = {}) {
  const e = createECDH('prime256v1');
  e.generateKeys();
  const auth = b64u(randomBytes(16));
  const target = { id: 'f'.repeat(16), name: 'phone', push: { endpoint: 'https://web.push.apple.com/x', origin: ORIGIN, keys: { p256dh: b64u(e.getPublicKey()), auth } } };
  const w = { t: at(3), got: [], logs: [] };
  w.svc = createPushService({
    devices: { pushTargets: () => [target], dropPush: async () => true },
    store: { subscribe: () => () => {}, openPermissions: () => [] },
    socket: { status: () => ({ channelConnected: true }) }, lastStream: () => null,
    vapid: { ...vapidKeys(newVapidKeys().privateKey), subject: 'mailto:owner@example.com' },
    now: () => w.t, startedAt: w.t, log: l => w.logs.push(l), checkMs: 3600e3,
    fetchImpl: async (url, init) => {
      w.got.push({ ...JSON.parse(decrypt({ body: init.body, uaPrivate: e.getPrivateKey(), authSecret: auth })), headers: init.headers });
      return { status, arrayBuffer: async () => new ArrayBuffer(0) };
    }
  });
  return w;
}

test('it is on, and the night is 23:00 to 07:00', () => {
  assert.equal(QUIET_NIGHT_ON, true);
  const quiet = t => goesQuiet('alert', { severity: 'info' }, t);
  for (const t of [at(23), at(23, 59, 59), at(0), at(3), at(6, 59, 59)]) assert.equal(quiet(t), true, new Date(t).toString());
  for (const t of [at(7), at(12), at(22), at(22, 59, 59)]) assert.equal(quiet(t), false, new Date(t).toString());
  for (const t of [NaN, undefined]) assert.equal(quiet(t), false, 'a time that can\'t be read is no night');
});

test('switched off, nothing is quieter', () => {
  for (const off of [false, null, 'true', 1]) assert.equal(goesQuiet('alert', { severity: 'info' }, at(3), off), false, String(off));
});

test('only an alert that says itself that it can wait; in doubt it sounds', () => {
  for (const kind of ['alert', 'project']) {
    assert.equal(canWait(kind, { severity: 'info' }), true, kind);
    for (const severity of ['warning', 'critical', undefined, null, 'Info', '', ['info']]) assert.equal(canWait(kind, { severity }), false, `${kind} ${severity}`);
    for (const body of [null, undefined, 'info']) assert.equal(canWait(kind, body), false, kind);
  }
  assert.equal(canWait('alert-copy', { urgent: false }), true);
  for (const body of [{ urgent: true }, {}, null, { urgent: 0 }]) assert.equal(canWait('alert-copy', body), false);
  // Every other kind, even one whose body says that it can wait.
  const kinds = [...Object.keys(TOPICS), 'repush', 'token-off', 'token-changed', 'remind', 'bell', 'waited', 'coming', 'ready', 'check', 'one-added-later'];
  for (const kind of kinds) for (const body of [null, { severity: 'info', urgent: false }]) assert.equal(canWait(kind, body), false, kind);
});

test('silenced: the same payload with silent: true, and the one given is left alone', () => {
  const p = payloadFor('project', ORIGIN, project('info'));
  const before = structuredClone(p);
  assert.deepEqual(silenced(p), { web_push: 8030, notification: { ...before.notification, silent: true } });
  assert.deepEqual(p, before);
});

test('at 3 AM an alert that can wait goes at once, whole and without a sound', async () => {
  const w = rig();
  try {
    assert.deepEqual(await w.svc.localAlert(local('info')), { tried: 1, reached: 1 });
    assert.equal((await w.svc.projectAlert(project('info'))).took, 1);
    for (const priority of ['low', 'min']) assert.deepEqual(await w.svc.alertCopy(NTFY.cardWatch, { priority }), { tried: 1, reached: 1 });
    assert.equal(w.got.length, 4, 'none is held back');
    const loud = [payloadFor('alert', ORIGIN, local('info')), payloadFor('project', ORIGIN, project('info')), ...[1, 2].map(() => payloadFor('alert-copy', ORIGIN, { ntfyTitle: NTFY.cardWatch }))];
    w.got.forEach((p, i) => {
      assert.deepEqual(p.notification, { ...loud[i].notification, silent: true }, 'nothing else differs');
      assert.equal(p.web_push, 8030);
      assert.deepEqual([p.headers.Urgency, p.headers.TTL, p.headers.Topic], ['normal', String(ALERT_TTL_S), undefined]);
    });
    assert.equal(w.logs.filter(l => /it is night, so the (alert|project|alert-copy) push to phone went without a sound$/.test(l)).length, 4);
  } finally { w.svc.stop(); }
});

test('the time is read as each push goes: by day the same alerts say nothing about sound', async () => {
  const w = rig();
  try {
    for (const t of [at(22, 59, 59), at(7), at(12)]) {
      w.t = t;
      await w.svc.localAlert(local('info'));
      await w.svc.projectAlert(project('info'));
      await w.svc.alertCopy(NTFY.cardWatch, { priority: 'low' });
    }
    assert.equal(w.got.length, 9);
    for (const p of w.got) assert.equal(Object.hasOwn(p.notification, 'silent'), false);
    assert.equal(w.logs.some(l => l.includes('without a sound')), false);
  } finally { w.svc.stop(); }
});

test('at 3 AM what can\'t wait still sounds', async () => {
  const w = rig();
  try {
    for (const severity of ['warning', 'critical', undefined]) {
      await w.svc.localAlert(local(severity));
      await w.svc.projectAlert(project(severity));
    }
    for (const priority of ['default', 'high', 'urgent']) await w.svc.alertCopy(NTFY.services, { priority });
    await w.svc.alertCopy(NTFY.leadDown);
    await w.svc.limitWarning(NOT_READ_TEXT);
    await w.svc.approvalReminder('Jarvis has waited 10 min on an approval card.');
    await w.svc.boardTokenOff();
    await w.svc.boardTokenChanged();
    await w.svc.remind({});
    await w.svc.checkPush('f'.repeat(16), 'a'.repeat(16));
    for (const item of ['approval', 'chat', 'alert']) await w.svc.resend(item);
    assert.ok(w.got.length >= 17, `${w.got.length} went`);
    for (const p of w.got) assert.equal(Object.hasOwn(p.notification, 'silent'), false, p.notification.body);
  } finally { w.svc.stop(); }
});

test('a push that was refused is not said to have gone', async () => {
  const w = rig({ status: 500 });
  try {
    assert.deepEqual(await w.svc.localAlert(local('info')), { tried: 1, reached: 0 });
    assert.equal(w.logs.some(l => l.includes('without a sound')), false);
  } finally { w.svc.stop(); }
});
