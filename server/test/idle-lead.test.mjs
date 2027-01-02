// The lead at rest after a turn is not waiting for an answer (lib/needs-you.mjs, `rest`), and
// what must alert all the same: every approval prompt and question, his too. Sessions are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkNeedsYou, createNeedsYouStore, NEEDS_YOU_ALERT_MS } from '../lib/needs-you.mjs';
import { runNotifier, entrySender } from '../collectors/notifier.mjs';
import { entryAlert, sendAlert } from '../notify.mjs';
import { createAlertDeviceLeg } from '../lib/alert-devices.mjs';
import { goesQuiet } from '../lib/quiet-night.mjs';
import { pushableFrom } from '../lib/push-alerts.mjs';

const MIN = 60e3;
const LEAD = 's-lead', OTHER = 's-other';
const NIGHT = new Date(2027, 0, 2, 2, 0).getTime(), DAY = new Date(2027, 0, 2, 14, 0).getTime();
const TYPES = { permission: 'permission_prompt', idle: 'idle_prompt', question: 'elicitation_dialog' };
const notice = (sid, kind, at) => checkNeedsYou({ hook_event_name: 'Notification', session_id: sid, notification_type: TYPES[kind], at }).value;
const event = (name, sid, at, extra = {}) => checkNeedsYou({ hook_event_name: name, session_id: sid, at, ...extra }).value;
const storeOf = (extra = {}) => createNeedsYouStore({ whoFor: id => (id === LEAD ? 'Quill' : null), isLead: id => id === LEAD, ...extra });

// One pass of the notifier, through the server's own sender down to the paired devices' copy.
// Answers what reached them: [{ message, sound }].
async function told(store, now, sent = {}) {
  const out = [];
  let message = null;
  const devices = createAlertDeviceLeg({ push: () => async (title, { priority }) => {
    out.push({ message, sound: !goesQuiet('alert-copy', { urgent: priority !== 'low' && priority !== 'min' }, now) });
    return { tried: 2, reached: 2 };
  } });
  await runNotifier({
    snapshot: { needsYou: { status: 'ok', data: store.view(now), fetchedAt: now, error: null } }, config: {}, now,
    readSent: async () => sent, writeSent: async () => {},
    send: entrySender({ alert: entryAlert({ topic: null, notSent: new Set(), tried: new Map(), send: a => {
      message = a.message;
      return sendAlert({ ...a, devices, switchedOff: () => true, log: () => {}, logError: () => {}, counter: null, ntfy: async () => ({ sent: false, reason: null }), discord: async () => ({ sent: false, skipped: true, kept: true, reason: null }) });
    } }) })
  });
  return out;
}
const ONE = '1 session is waiting on you — open the dashboard for detail';

test('the lead idle after a turn brings no alert, by day or at night', async () => {
  for (const at of [DAY, NIGHT]) {
    const store = storeOf();
    store.record(event('Stop', LEAD, at - MIN), at - MIN);
    store.record(notice(LEAD, 'idle', at), at);
    assert.equal(store.view(at)[0].rest, true);
    assert.deepEqual(await told(store, at + NEEDS_YOU_ALERT_MS), []);
  }
});

test('a permission prompt and a question alert with a sound at any hour, in every session, the lead\'s too', async () => {
  for (const at of [DAY, NIGHT]) for (const sid of [LEAD, OTHER]) for (const kind of ['permission', 'question']) {
    const store = storeOf();
    store.record(notice(sid, kind, at), at);
    assert.deepEqual(await told(store, at + NEEDS_YOU_ALERT_MS - 1), [], 'not yet five minutes');
    assert.deepEqual(await told(store, at + NEEDS_YOU_ALERT_MS), [{ message: ONE, sound: true }], `${sid} ${kind}`);
    // Also one that comes while the session sits idle.
    const after = storeOf();
    after.record(notice(sid, 'idle', at - 2 * MIN), at - 2 * MIN);
    after.record(notice(sid, kind, at), at);
    assert.deepEqual(await told(after, at + NEEDS_YOU_ALERT_MS), [{ message: ONE, sound: true }], `${sid} ${kind} after idle`);
  }
});

test('a prompt still open when the idle notification takes its place alerts as before: a subagent asks after the turn has ended', async () => {
  for (const sid of [LEAD, OTHER]) for (const kind of ['permission', 'question']) {
    const store = storeOf();
    store.record(event('Stop', sid, NIGHT - MIN), NIGHT - MIN);
    store.record(notice(sid, kind, NIGHT - 30e3), NIGHT - 30e3);
    store.record(notice(sid, 'idle', NIGHT), NIGHT);
    store.record(notice(sid, 'idle', NIGHT + MIN), NIGHT + MIN);
    const [w] = store.view(NIGHT + MIN);
    assert.deepEqual([w.kind, w.hides, w.rest, w.since], ['idle', true, undefined, NIGHT]);
    assert.deepEqual(await told(store, NIGHT + NEEDS_YOU_ALERT_MS), [{ message: ONE, sound: true }], `${sid} ${kind}`);
    // Once that is over, the next idle is only idle.
    store.record(event('UserPromptSubmit', sid, NIGHT + 6 * MIN), NIGHT + 6 * MIN);
    store.record(notice(sid, 'idle', NIGHT + 7 * MIN), NIGHT + 7 * MIN);
    assert.equal(store.view(NIGHT + 7 * MIN)[0].hides, undefined);
  }
});

test('when nobody can tell whose session it is, it alerts', async () => {
  const unsure = { 'not the lead': () => false, 'not known yet': () => null, 'not a plain true': () => 'yes', throws: () => { throw new Error('x'); }, none: undefined };
  for (const [why, isLead] of Object.entries(unsure)) {
    const store = storeOf({ isLead });
    store.record(notice(LEAD, 'idle', DAY), DAY);
    assert.equal(store.view(DAY)[0].rest, undefined, why);
    assert.equal((await told(store, DAY + NEEDS_YOU_ALERT_MS)).length, 1, why);
  }
});

test('another session that sits idle: as before by day, without a sound at night; with a prompt beside it the message sounds', async () => {
  const idle = at => { const s = storeOf(); s.record(notice(OTHER, 'idle', at), at); return s; };
  assert.deepEqual(await told(idle(DAY), DAY + NEEDS_YOU_ALERT_MS), [{ message: ONE, sound: true }]);
  assert.deepEqual(await told(idle(NIGHT), NIGHT + NEEDS_YOU_ALERT_MS), [{ message: ONE, sound: false }]);
  // By day nothing of it is marked, so ntfy rings as before too.
  assert.deepEqual([false, true].map(night => pushableFrom([{ kind: 'needs-you', key: 'needs-you:a', idle: true }], { night })[0].priority), [undefined, 'low']);
  const both = idle(NIGHT);
  both.record(notice(LEAD, 'permission', NIGHT), NIGHT);
  const key = both.view(NIGHT).find(w => w.kind === 'idle').key;
  assert.deepEqual(await told(both, NIGHT + NEEDS_YOU_ALERT_MS, { [key]: NIGHT }), [{ message: '2 sessions are waiting on you — open the dashboard for detail', sound: true }]);
});

test('server.mjs knows the lead by his session\'s name, as everywhere else', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const made = src.slice(src.indexOf('const needsYou = createNeedsYouStore({'));
  assert.ok(made.slice(0, 400).includes('isLead: id => LEAD_NAME !== null && (sessionAgents.get(id) ?? null) === LEAD_NAME,'));
});
