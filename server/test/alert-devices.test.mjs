// sendAlert's device leg (board e5157761, Retire Discord Phase 1, Ultron's 12-15 M5):
// lib/alert-devices.mjs (what counts as delivered), notify.mjs sendAlert (when the leg
// runs, and what counts as sent), and server.mjs's wiring. Every push here is a fake: no
// test reaches a push service, ntfy, Discord or the real switch file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createAlertDeviceLeg, DEVICE_LEG_WAIT_MS } from '../lib/alert-devices.mjs';
import { sendAlert, sendAlertOrThrow, entryAlert, setAlertDeviceLeg } from '../notify.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

// ---- the leg ----

// Manual timers: `fire()` runs every timer not cleared.
const timers = () => {
  const list = [];
  return {
    setTimer: (fn, ms) => { const t = { fn, ms, cleared: false, unref() { this.unrefd = true; } }; list.push(t); return t; },
    clearTimer: t => { if (t) t.cleared = true; },
    fire: () => { for (const t of list) if (!t.cleared) t.fn(); },
    list
  };
};

test('the leg: delivered only when a push service took it for a device', async () => {
  const seen = [];
  const leg = answer => createAlertDeviceLeg({ push: () => async (title, opts) => { seen.push([title, opts]); return answer; } });
  assert.deepEqual(await leg({ tried: 2, reached: 1 })({ ntfyTitle: NTFY.jobs, priority: 'high' }), { delivered: true, push: 'on', tried: 2, reached: 1 });
  assert.deepEqual(seen, [[NTFY.jobs, { priority: 'high' }]], 'the title and the priority, nothing else');
  // Every device refused it (a 429, a 500), no device, a count past what was tried, junk.
  assert.deepEqual(await leg({ tried: 2, reached: 0 })({ ntfyTitle: NTFY.jobs }), { delivered: false, push: 'on', tried: 2, reached: 0 });
  assert.deepEqual(await leg({ tried: 0, reached: 0 })({ ntfyTitle: NTFY.jobs }), { delivered: false, push: 'on', tried: 0, reached: 0 });
  assert.deepEqual(await leg({ tried: 1, reached: 3 })({}), { delivered: true, push: 'on', tried: 1, reached: 1 });
  assert.deepEqual(await leg({ tried: 0, reached: 1 })({}), { delivered: false, push: 'on', tried: 0, reached: 0 }, 'reached is never more than tried');
  for (const junk of [null, undefined, 'sent', { reached: '1', tried: 1 }, { reached: 1.5, tried: 2 }, { reached: true, tried: 1 }]) {
    assert.equal((await leg(junk)({})).delivered, false, JSON.stringify(junk));
  }
  // Push off: the service says so, or there is no service yet.
  assert.deepEqual(await leg({ tried: 0, reached: 0, off: true })({}), { delivered: false, push: 'off', tried: 0, reached: 0 });
  assert.deepEqual(await leg({ tried: 2, reached: 2, off: true })({}), { delivered: false, push: 'off', tried: 0, reached: 0 }, 'off wins');
  assert.deepEqual(await createAlertDeviceLeg()({}), { delivered: false, push: 'off', tried: 0, reached: 0 });
  assert.deepEqual(await createAlertDeviceLeg({ push: () => 'not a function' })({}), { delivered: false, push: 'off', tried: 0, reached: 0 });
  assert.deepEqual(await createAlertDeviceLeg({ push: () => { throw new Error('x'); } })({}), { delivered: false, push: 'off', tried: 0, reached: 0 });
  // The defaults: a 15 s wait, a default priority.
  assert.equal(DEVICE_LEG_WAIT_MS, 15e3);
  seen.length = 0;
  await leg({ tried: 1, reached: 1 })({ ntfyTitle: NTFY.jobs });
  assert.deepEqual(seen, [[NTFY.jobs, { priority: 'default' }]]);
});

test('the leg: a push still going after the wait is pending, not delivered; the wait is unref\'d and cleared when the push answers', async () => {
  const t = timers();
  let settle = null;
  const leg = createAlertDeviceLeg({ push: () => () => new Promise(resolve => { settle = resolve; }), ...t, waitMs: 1234 });
  const going = leg({ ntfyTitle: NTFY.jobs });
  await new Promise(r => setImmediate(r));
  assert.equal(t.list.length, 1);
  assert.equal(t.list[0].ms, 1234);
  assert.equal(t.list[0].unrefd, true);
  t.fire();
  assert.deepEqual(await going, { delivered: false, push: 'pending', tried: 0, reached: 0 });
  settle({ tried: 1, reached: 1 }); // landing late changes nothing already answered
  const t2 = timers();
  const quick = createAlertDeviceLeg({ push: () => async () => ({ tried: 1, reached: 1 }), ...t2 });
  assert.equal((await quick({})).delivered, true);
  assert.equal(t2.list[0].cleared, true, 'the wait is cleared');
});

test('the leg: a push that throws is failed, logged by its code or class name, never its text', async () => {
  const lines = [];
  const leg = err => createAlertDeviceLeg({ push: () => async () => { throw err; }, log: l => lines.push(l) });
  assert.deepEqual(await leg(Object.assign(new Error('secret words'), { code: 'EPIPE' }))({}), { delivered: false, push: 'failed', tried: 0, reached: 0 });
  await leg(new TypeError('secret words'))({});
  await leg(Object.assign(new Error('secret words'), { code: 'not a code', name: 'not a name' }))({});
  const sync = createAlertDeviceLeg({ push: () => () => { throw new RangeError('secret'); }, log: l => lines.push(l) });
  assert.equal((await sync({})).push, 'failed', 'a send that throws before its promise');
  assert.deepEqual(lines, ["push: an alert's device copy failed (EPIPE)", "push: an alert's device copy failed (TypeError)", "push: an alert's device copy failed (error)", "push: an alert's device copy failed (RangeError)"]);
});

// ---- sendAlert ----

// One sendAlert with fakes for every leg; answers its result and the order the legs ran in.
const DELIVERED = { delivered: true, push: 'on', tried: 1, reached: 1 };
const NOT = { delivered: false, push: 'on', tried: 1, reached: 0 };
const POSTED = { sent: true, reason: null };
const KEPT = { sent: false, skipped: true, kept: true, reason: null };
async function alertWith({ ntfySent = false, discord = POSTED, switchedOff = () => false, leg = async () => DELIVERED, logError = () => {}, logKey = null, notSent = new Set() } = {}) {
  const order = [];
  const legCalls = [];
  const result = await sendAlert({
    topic: 't', title: 'JarvisOS', message: 'a message the device never sees', ntfyTitle: NTFY.jobs, priority: 'high',
    ntfy: async () => { order.push('ntfy'); return ntfySent ? { sent: true, reason: null } : { sent: false, reason: 'no topic configured' }; },
    discord: async () => { order.push('discord'); return discord; },
    switchedOff: () => { order.push('switch'); return switchedOff(); },
    devices: typeof leg === 'function' ? async args => { order.push('devices'); legCalls.push(args); return leg(args); } : leg,
    logError, logKey, notSent
  });
  return { result, order, legCalls };
}

test('M5: with the switch off and the post on Discord, there is no device leg and the answer is as before', async () => {
  const { result, order, legCalls } = await alertWith();
  assert.deepEqual(result, { sent: true, ntfy: { sent: false, reason: 'no topic configured' }, discord: POSTED });
  assert.deepEqual(order, ['ntfy', 'discord', 'switch']);
  assert.deepEqual(legCalls, []);
  // A Discord failure alone is not the switch: no leg (the notifier retries it).
  const failed = await alertWith({ discord: { sent: false, reason: 'discord-post exited 3' } });
  assert.equal(failed.result.sent, false);
  assert.equal(failed.result.devices, undefined);
  assert.deepEqual(failed.legCalls, []);
});

test('M5: a post the poster kept in the feed goes to the devices, after Discord; it counts as sent only when the leg delivered it', async () => {
  const kept = await alertWith({ discord: KEPT });
  assert.deepEqual(kept.order, ['ntfy', 'discord', 'devices'], 'the switch need not be read: the poster said so');
  assert.deepEqual(kept.legCalls, [{ ntfyTitle: NTFY.jobs, priority: 'high', feed: 'pepper' }], 'the leg gets the fixed title, the priority and whose Feed has it, never the message');
  assert.deepEqual(kept.result, { sent: true, ntfy: { sent: false, reason: 'no topic configured' }, discord: KEPT, devices: DELIVERED });
  // Kept and not delivered, with ntfy down too: not sent. A kept post is never a sent one.
  for (const answer of [NOT, { delivered: false, push: 'pending', tried: 0, reached: 0 }, { delivered: false, push: 'off', tried: 0, reached: 0 }, { delivered: 'yes' }, { delivered: 1 }, null, 'delivered']) {
    const r = await alertWith({ discord: KEPT, leg: async () => answer });
    assert.equal(r.result.sent, false, JSON.stringify(answer));
  }
  // ntfy still counts on its own.
  assert.equal((await alertWith({ discord: KEPT, leg: async () => NOT, ntfySent: true })).result.sent, true);
});

test('M5: with the switch read on, the leg runs even when the poster posted (an older poster that knows no switch)', async () => {
  const on = await alertWith({ switchedOff: () => true });
  assert.deepEqual(on.order, ['ntfy', 'discord', 'switch', 'devices']);
  assert.deepEqual(on.result.devices, DELIVERED);
  assert.equal(on.result.sent, true);
  // Switch on, Discord failing (switch on and the feed log failing is the poster's exit 3): the leg carries it.
  const down = await alertWith({ switchedOff: () => true, discord: { sent: false, reason: 'discord-post exited 3' } });
  assert.equal(down.result.sent, true);
  assert.equal((await alertWith({ switchedOff: () => true, discord: { sent: false, reason: 'discord-post exited 3' }, leg: async () => NOT })).result.sent, false);
  // A switch that throws, or answers anything but true, reads off.
  for (const sw of [() => { throw new Error('x'); }, () => 'yes', () => 1, () => undefined]) {
    const r = await alertWith({ switchedOff: sw });
    assert.deepEqual(r.legCalls, [], String(sw));
  }
});

test('M5: a leg that throws or is missing delivers nothing and never fails the alert', async () => {
  const thrown = await alertWith({ discord: KEPT, leg: async () => { throw new Error('x'); } });
  assert.equal(thrown.result.sent, false);
  assert.deepEqual(thrown.result.devices, { delivered: false, push: 'failed', tried: 0, reached: 0 });
  const missing = await alertWith({ discord: KEPT, leg: null });
  assert.deepEqual(missing.result.devices, { delivered: false, push: 'off', tried: 0, reached: 0 });
  assert.equal(missing.result.sent, false);
});

test('M5: a leg that delivers lets the alert\'s "not sent" key go, as any send that worked', async () => {
  const notSent = new Set(['k']);
  await alertWith({ discord: KEPT, logKey: 'k', notSent });
  assert.equal(notSent.has('k'), false);
  const still = new Set(['k']);
  await alertWith({ discord: KEPT, leg: async () => NOT, logKey: 'k', notSent: still });
  assert.equal(still.has('k'), true);
});

test('M5: the retried alerts: a kept post the leg did not deliver throws ENOTSENT; one it delivered is sent', async () => {
  const base = { topic: null, title: 'JarvisOS', message: 'm', ntfy: async () => ({ sent: false, reason: 'no topic configured' }), discord: async () => KEPT, logError: () => {}, notSent: new Set(), logKey: 'x' };
  assert.equal((await sendAlertOrThrow({ ...base, devices: async () => DELIVERED })).sent, true);
  await assert.rejects(sendAlertOrThrow({ ...base, devices: async () => NOT }), { code: 'ENOTSENT' });
  // The notifier's entries the same way: not sent is tried again at its next pass.
  const send = opts => sendAlert({ ...opts, ntfy: base.ntfy, discord: base.discord, devices: async () => NOT });
  const r = await entryAlert({ topic: null, send, logError: () => {} })({ title: 'JarvisOS', message: 'm', ntfyTitle: NTFY.jobs, keys: ['a'] });
  assert.equal(r.sent, false);
});

test('M5: setAlertDeviceLeg sets the server\'s leg and switch, read at each call; with none set there is no leg and the switch reads off', async t => {
  t.after(() => setAlertDeviceLeg());
  const quiet = { topic: null, title: 'JarvisOS', message: 'm', ntfyTitle: NTFY.jobs, ntfy: async () => ({ sent: false, reason: 'no topic configured' }), discord: async () => POSTED, logError: () => {} };
  // None set: the switch reads off, so no leg; a kept post finds no leg.
  assert.equal((await sendAlert(quiet)).devices, undefined);
  assert.deepEqual((await sendAlert({ ...quiet, discord: async () => KEPT })).devices, { delivered: false, push: 'off', tried: 0, reached: 0 });
  const calls = [];
  setAlertDeviceLeg({ devices: async args => { calls.push(args); return DELIVERED; }, switchedOff: () => true });
  const r = await sendAlert(quiet);
  assert.deepEqual(r.devices, DELIVERED);
  assert.deepEqual(calls, [{ ntfyTitle: NTFY.jobs, priority: 'default' }]);
  // Junk in the setter reads as none.
  setAlertDeviceLeg({ devices: 'x', switchedOff: 'y' });
  assert.equal((await sendAlert(quiet)).devices, undefined);
  setAlertDeviceLeg();
  assert.equal((await sendAlert(quiet)).devices, undefined);
});

// ---- server.mjs's wiring ----

const code = s => s.replace(/^\s*\/\/.*$/gm, '');
test('server.mjs reads the real switch, sets the leg once, and points it at the push service\'s alertCopy once the chat\'s push is made', async () => {
  const src = code(await readFile(new URL('../server.mjs', import.meta.url), 'utf8'));
  const switchLine = 'const discordFeedsOff = discordSwitch(DISCORD_SWITCH_PATH);';
  const setLine = 'setAlertDeviceLeg({ devices: createAlertDeviceLeg({ push: () => alertCopyPush, findPost }), switchedOff: discordFeedsOff });';
  const pushLine = '\n  alertCopyPush = (ntfyTitle, opts) => push.alertCopy(ntfyTitle, opts);\n';
  for (const l of [switchLine, setLine, pushLine, 'let alertCopyPush = null;']) assert.equal(src.split(l).length, 2, `once: ${l}`);
  assert.ok(src.indexOf('let alertCopyPush = null;') < src.indexOf(setLine));
  assert.ok(src.indexOf(switchLine) < src.indexOf(setLine));
  assert.ok(src.indexOf(setLine) < src.indexOf(pushLine));
  assert.ok(src.indexOf('const push = createPushService(') < src.indexOf(pushLine), 'set after the push service is made');
  assert.equal(src.match(/alertCopyPush = /g).length, 2, 'null until the chat is on, then set once');
  assert.equal(src.match(/setAlertDeviceLeg\(/g).length, 1);
  // The leg is set before the first alert can go: before the server listens.
  assert.ok(src.indexOf('server.listen(PORT') > 0 && src.indexOf(setLine) < src.indexOf('server.listen(PORT'), 'before listen');
});

guardLivePort(test, assert);
