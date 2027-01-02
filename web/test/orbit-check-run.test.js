// One run of "Check this iPhone" (src/lib/orbit/check-run.js), broken off at every step it has: the
// page, the server and the storage are stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCheckRun, LOST_MS, PUSH_MS, SENT_MS, WAIT_MS } from '../src/lib/orbit/check-run.js';
import { ALONE, CHECKS, EACH, SCREENS, bad, not, ok, skip, totals } from '../src/lib/orbit/device-check.js';

const settle = () => new Promise(done => { setImmediate(done); });
const REF = 'cd'.repeat(8);
const TYPED = { type: ok(), keyboard: ok(), zoom: ok(), back: ok() };
const FOUND = Object.fromEntries(ALONE.filter(k => !['quiet', 'push', ...Object.keys(TYPED)].includes(k)).map(k => [k, ok()]));

// `hold`: the screen it waits at until `go()`.
function world({ hold = null, blocked = null, notify = { can: true }, kept = null, report = async () => true, push = async () => ({ ref: REF }), screen = null } = {}) {
  const w = { t: 1e12, timers: [], log: [], reports: [], last: null, kept, held: false, pushes: 0, releases: [] };
  const each = key => Object.fromEntries(EACH.map(c => [`${key}.${c}`, ok()]));
  w.waitAt = name => (hold === name ? new Promise(done => { w.releases.push(done); }) : null);
  w.page = {
    blocked: () => blocked,
    begin: () => { w.log.push('begin'); w.held = true; }, end: () => { w.log.push('end'); w.held = false; },
    screen: async (key, over) => { w.log.push(key); await w.waitAt(key); w.over = over(); return screen ? screen(key) : each(key); },
    alone: async () => { await w.waitAt('alone'); return FOUND; },
    quiet: () => (w.tried ? bad(w.tried) : ok()),
    openBox: () => w.log.push('focus'),
    typed: async () => { w.log.push('typed'); await w.waitAt('typed'); return w.typed === undefined ? TYPED : w.typed; },
    notify: () => notify
  };
  w.make = () => createCheckRun({
    page: w.page,
    api: { push: async () => { w.pushes++; await w.waitAt('push'); return push(); }, report: async r => { w.reports.push(structuredClone(r)); return report(); } },
    keep: { get: () => w.kept, set: r => { w.kept = JSON.stringify(r); }, drop: () => { w.kept = null; }, last: r => { w.last = r; } },
    now: () => w.t, newId: () => 'ab'.repeat(8),
    setTimer: (fn, ms) => { const x = { fn, at: w.t + ms }; w.timers.push(x); return x; }, clearTimer: x => { w.timers = w.timers.filter(y => y !== x); }
  });
  w.run = w.make();
  w.go = async () => { for (const f of w.releases.splice(0)) f(); await settle(); };
  w.pass = async ms => { w.t += ms; for (const x of w.timers.filter(y => y.at <= w.t)) { w.timers = w.timers.filter(y => y !== x); x.fn(); } await settle(); };
  return w;
}
const phase = w => w.run.get().phase;
const to = async (w, step) => {
  w.run.start(); await settle();
  if (step === 'type') return;
  await w.run.type(); await settle();
  if (step === 'push') return;
  await w.run.push(); await settle();
};
const notFinished = (w, why) => {
  const r = w.run.get().results;
  assert.equal(totals(r).finished, false);
  assert.equal(Object.keys(r).length, CHECKS.length);
  assert.ok(Object.values(r).some(x => x.s === 'not' && x.w === why), why);
};

test('the whole way: every screen, then a letter by his tap, then a notification he taps', async () => {
  const w = world();
  w.run.start();
  assert.equal(w.held, true, 'the guard is on before the first screen');
  await settle();
  assert.deepEqual(w.log, ['begin', ...SCREENS.map(([k]) => k)]);
  assert.equal(phase(w), 'type');
  await settle();
  assert.equal(phase(w), 'type', 'it waits for his tap');
  w.run.type();
  assert.equal(w.log.at(-2), 'focus', 'the cursor goes in inside the tap, before anything waits');
  await settle();
  assert.equal(phase(w), 'push');
  assert.equal(w.pushes, 0, 'and none is sent without another');
  await w.run.push(); await settle();
  assert.equal(phase(w), 'sent');
  assert.equal(w.run.arrived('ef'.repeat(8)), false, "another one's address ends nothing");
  assert.equal(phase(w), 'sent');
  assert.equal(w.run.arrived(REF), true); await settle();
  assert.deepEqual([phase(w), w.run.get().told, w.held], ['done', true, false]);
  assert.deepEqual(totals(w.run.get().results), { fine: CHECKS.length, wrong: [], left: [], skipped: [], asked: CHECKS.length, measured: CHECKS.length, finished: true });
  assert.equal(w.reports.length, 1);
  assert.deepEqual([w.kept, w.last.told], [null, true]);
});

test('broken off at any step: not finished, told once, the guard off, and what comes in late is dropped', async () => {
  for (const [how, why] of [['stop', 'stopped'], ['hidden', 'hidden']]) {
    for (const hold of ['overview', 'files', 'chat', 'alone']) {
      const w = world({ hold });
      w.run.start(); await settle();
      assert.equal(phase(w), 'walk', hold);
      w.run[how](); await settle();
      notFinished(w, why);
      const results = structuredClone(w.run.get().results);
      await w.go();
      assert.deepEqual(w.run.get().results, results, 'late');
      assert.deepEqual([phase(w), w.held, w.reports.length, w.log.filter(x => x === 'end').length], ['done', false, 1, 1], `${how} at ${hold}`);
      assert.equal(w.run.get().results.push.w, why);
    }
    for (const step of ['type', 'push']) {
      const w = world();
      await to(w, step);
      w.run[how](); await settle();
      notFinished(w, why);
      assert.equal(w.reports.length, 1);
    }
    const w = world({ hold: 'typed' });
    await to(w, 'type'); w.run.type(); await settle();
    w.run[how](); await w.go();
    notFinished(w, why);
    assert.equal(w.run.get().results.type.w, why);
  }
});

test('a page out of sight ends it, but for the wait on the notification: the lock screen and Notification Center are part of that', async () => {
  const w = world();
  await to(w, 'sent');
  w.run.hidden(); await settle();
  assert.equal(phase(w), 'sent');
  w.run.arrived(REF); await settle();
  assert.equal(totals(w.run.get().results).finished, true);
});

test('a screen that never answers, or throws, is not finished, and the others go on', async () => {
  for (const screen of [key => (key === 'feed' ? null : Object.fromEntries(EACH.map(c => [`${key}.${c}`, ok()]))), key => { if (key === 'feed') throw new Error('x'); return Object.fromEntries(EACH.map(c => [`${key}.${c}`, ok()])); }]) {
    const w = world({ screen });
    await to(w, 'type');
    assert.equal(phase(w), 'type');
    assert.deepEqual([w.run.get().results['feed.width'], w.run.get().results['chat.width']], [not('slow'), ok()]);
  }
  const w = world();
  w.page.alone = async () => { throw new Error('x'); };
  await to(w, 'sent'); w.run.arrived(REF); await settle();
  notFinished(w, 'stopped');
});

test('typing: no letter in time is not finished; his "It didn\'t work" is a finding; Skip is neither', async () => {
  const w = world();
  w.typed = null;
  await to(w, 'push');
  assert.deepEqual(w.run.get().results.type, not('slow'));
  for (const [act, want] of [['noLetter', bad()], ['pass', not('skipped')]]) {
    const v = world({ hold: 'typed' });
    await to(v, 'type'); v.run.type(); await settle();
    v.run[act]();
    assert.equal(phase(v), 'push');
    await v.go();
    assert.deepEqual(v.run.get().results.type, want, act);
    assert.equal(v.run.get().results.keyboard.s, 'not');
  }
  const v = world();
  await to(v, 'type'); v.run.noLetter();
  assert.equal(phase(v), 'type', 'before he tried it says nothing');
});

test('the notification: it did not come, its tap did nothing, passed over, or nobody tapped in time', async () => {
  for (const [act, want] of [[r => r.notHere('none'), bad(1, 'none')], [r => r.notHere('elsewhere'), bad(1, 'elsewhere')], [r => r.pass(), not('skipped')]]) {
    const w = world();
    await to(w, 'sent'); act(w.run); await settle();
    assert.deepEqual(w.run.get().results.push, want);
    assert.equal(w.run.arrived(REF), false, 'over');
  }
  const w = world();
  await to(w, 'sent');
  await w.pass(PUSH_MS - 1);
  assert.equal(phase(w), 'sent');
  await w.pass(1);
  assert.deepEqual(w.run.get().results.push, not('slow'));
});

test('one the server could not send: refused is a finding, no answer can be tried again', async () => {
  for (const status of [409, 403, 400]) {
    const w = world({ push: async () => { throw Object.assign(new Error('x'), { status }); } });
    await to(w, 'sent');
    assert.deepEqual([phase(w), w.run.get().results.push], ['done', bad(1, 'refused')], String(status));
  }
  for (const status of [undefined, 429, 502, 503, 504]) {
    const w = world({ push: async () => { throw Object.assign(new TypeError('Load failed'), { status }); } });
    await to(w, 'sent');
    assert.deepEqual([phase(w), w.run.get().failed, w.run.get().results.push], ['push', true, undefined], String(status));
  }
  // Two taps are one notification.
  const w = world({ hold: 'push' });
  await to(w, 'push'); w.run.push(); w.run.push(); await w.go();
  assert.equal(w.pushes, 1);
});

test('where none can be sent, it is not asked for, and that is said', async () => {
  for (const as of [skip('tab'), skip('off'), not('net')]) {
    const w = world({ notify: { can: false, as } });
    await to(w, 'push');
    assert.deepEqual([phase(w), w.run.get().results.push, w.pushes], ['done', as, 0]);
  }
});

test('something the page tried to send meanwhile is a finding, whatever ended the run', async () => {
  const w = world(); w.tried = 2;
  await to(w, 'sent'); w.run.arrived(REF); await settle();
  assert.deepEqual(w.run.get().results.quiet, bad(2));
  const v = world({ hold: 'feed' }); v.tried = 1;
  v.run.start(); await settle(); v.run.stop(); await settle();
  assert.deepEqual(v.run.get().results.quiet, bad(1));
});

test('a page that loads again: at the notification\'s address the run goes on, at any other step it is over', async () => {
  const w = world(); w.tried = 1;
  await to(w, 'sent');
  const kept = w.kept;
  const again = world({ kept }); again.t = w.t + 5000;
  assert.equal(again.run.resume(REF), true); await settle();
  assert.deepEqual([phase(again), again.run.get().results.push, again.run.get().results.quiet, totals(again.run.get().results).finished], ['done', ok(), bad(1), true]);
  assert.equal(again.reports[0].run, 'ab'.repeat(8), 'the same run');
  // Loaded again with no address: it goes on waiting, for the time that is left.
  const wait = world({ kept }); wait.t = w.t + 5000;
  wait.run.resume(null); await settle();
  assert.equal(phase(wait), 'sent');
  await wait.pass(PUSH_MS);
  assert.deepEqual(wait.run.get().results.push, not('slow'));
  const old = world({ kept }); old.t = w.t + SENT_MS;
  assert.equal(old.run.resume(REF), false);
  assert.equal(phase(old), 'idle');
  // Closed in the walk.
  const walk = world({ hold: 'feed' });
  walk.run.start(); await settle();
  const lost = world({ kept: walk.kept }); lost.t = walk.t + 3000;
  assert.equal(lost.run.resume(null), true); await settle();
  notFinished(lost, 'closed');
  assert.deepEqual([lost.run.get().results['overview.width'], lost.run.get().results['feed.width'], lost.reports.length], [ok(), not('closed'), 1]);
  const late = world({ kept: walk.kept }); late.t = walk.t + LOST_MS;
  assert.equal(late.run.resume(null), false);
  assert.deepEqual([late.kept, late.last.told, totals(late.last.results).finished, late.reports.length], [null, false, false, 0]);
  const none = world({ kept: '{"run":"x"}' });
  assert.equal(none.run.resume(REF), false);
  assert.equal(none.kept, null);
});

test('it does not start twice, or while something is unsent, or before the last result is read', async () => {
  const w = world({ blocked: 'Something is unsent.' });
  w.run.start(); await settle();
  assert.deepEqual([phase(w), w.run.get().refused, w.log], ['idle', 'Something is unsent.', []]);
  const v = world({ hold: 'settings' });
  v.run.start(); v.run.start(); await settle();
  assert.deepEqual(v.log, ['begin', 'settings']);
});

test('a report that did not arrive is said, and goes again by his tap; one with nothing in it is not sent', async () => {
  let up = false;
  const w = world({ report: async () => { if (!up) throw new TypeError('Load failed'); return true; } });
  await to(w, 'type'); w.run.stop(); await settle();
  assert.deepEqual([phase(w), w.run.get().told, w.last.told], ['done', false, false]);
  up = true;
  w.run.again(); await settle();
  assert.deepEqual([w.run.get().told, w.last.told, w.reports.length], [true, true, 2]);
  assert.equal(w.reports[0].run, w.reports[1].run);
  w.run.close();
  assert.equal(phase(w), 'idle');
  const v = world({ hold: 'settings' });
  v.run.start(); await settle(); v.run.stop(); await settle();
  assert.deepEqual([phase(v), v.run.get().told, v.reports.length], ['done', null, 0]);
});

test('a step that waits for his tap waits five minutes: then it is over, not finished', async () => {
  for (const step of ['type', 'push']) {
    const w = world();
    await to(w, step);
    await w.pass(WAIT_MS - 1);
    assert.equal(phase(w), step);
    await w.pass(1);
    notFinished(w, 'slow');
    assert.deepEqual([phase(w), w.reports.length, w.held], ['done', 1, false], step);
  }
  // A tap in time ends that wait, and one that has to be sent again starts it anew.
  const w = world({ push: async () => { throw Object.assign(new Error('x'), { status: 503 }); } });
  await to(w, 'push');
  await w.pass(WAIT_MS - 1000);
  await w.run.push(); await settle();
  await w.pass(2000);
  assert.deepEqual([phase(w), w.run.get().failed], ['push', true]);
  await w.pass(WAIT_MS);
  assert.equal(phase(w), 'done');
  const v = world();
  await to(v, 'type'); await v.pass(WAIT_MS - 1000);
  await v.run.type(); await settle(); await v.run.push(); await settle();
  await v.pass(2000);
  assert.equal(phase(v), 'sent');
  // The old wait running out while he types, or while the send is on its way, ends nothing.
  for (const [hold, act, at] of [['typed', 'type', 'typing'], ['push', 'push', 'sending']]) {
    const u = world({ hold });
    await to(u, act); await u.pass(WAIT_MS - 1000);
    u.run[act](); await settle(); await u.pass(2000);
    assert.equal(phase(u), at);
  }
});

test('Done works while the result is on its way, and what is kept says whether it came', async () => {
  for (const came of [true, false]) {
    let answer;
    const w = world({ report: () => new Promise((yes, no) => { answer = came ? () => yes(true) : () => no(new TypeError('Load failed')); }) });
    await to(w, 'type'); w.run.stop(); await settle();
    assert.equal(phase(w), 'telling');
    w.run.close();
    assert.deepEqual([phase(w), w.run.get().reporting, w.last.told], ['idle', true, false]);
    answer(); await settle();
    assert.deepEqual([phase(w), w.run.get().reporting, w.last.told], ['idle', false, came]);
  }
});

test('a new start that is refused leaves the last result on its way: a new build still waits for it', async () => {
  let answer, unsent = null;
  const w = world({ report: () => new Promise(yes => { answer = yes; }) });
  w.page.blocked = () => unsent;
  await to(w, 'type'); w.run.stop(); await settle(); w.run.close();
  unsent = 'Something is not sent.';
  w.run.start(); await settle();
  assert.deepEqual([phase(w), w.run.get().refused, w.run.get().reporting], ['idle', unsent, true]);
  answer(true); await settle();
  assert.deepEqual([w.run.get().reporting, w.last.told], [false, true]);
});

test("an older result that comes in late is not kept over a newer one's", async () => {
  const answers = [];
  const w = world({ report: () => new Promise(yes => { answers.push(yes); }) });
  await to(w, 'type'); w.run.stop(); await settle(); w.run.close();
  w.t += 1000;
  await to(w, 'type'); w.run.stop(); await settle();
  answers[0](true); await settle();
  assert.deepEqual([w.last.at, w.last.told, phase(w), w.run.get().reporting], [w.t, false, 'telling', true]);
  answers[1](true); await settle();
  assert.deepEqual([w.last.told, phase(w)], [true, 'done']);
});

test("a notification tapped before the server's answer came counts, and only the right one", async () => {
  for (const [ref, now] of [[REF, 'done'], ['ef'.repeat(8), 'sent']]) {
    const w = world({ hold: 'push' });
    await to(w, 'push'); w.run.push(); await settle();
    assert.equal(phase(w), 'sending');
    w.run.arrived(ref);
    await w.go();
    assert.equal(phase(w), now);
    if (now === 'done') assert.deepEqual(w.run.get().results.push, ok());
  }
});

test('gone on with after a reload, it leaves the screen he is on alone', async () => {
  const walk = world({ hold: 'feed' });
  walk.run.start(); await settle();
  const again = world({ kept: walk.kept }); again.t = walk.t + 1000;
  again.run.resume(null); await settle();
  assert.deepEqual([phase(again), again.log], ['done', []], 'no end(), which goes to the chat');
  // And a run already going is not taken over by a kept one.
  assert.equal(walk.run.resume(null), false);
  assert.equal(phase(walk), 'walk');
});

test('refused because another tab has one going: said, and only while nothing runs here', async () => {
  const w = world({ hold: 'feed' });
  w.run.refuse('Elsewhere.');
  assert.deepEqual([phase(w), w.run.get().refused], ['idle', 'Elsewhere.']);
  w.run.start(); await settle();
  w.run.refuse('Elsewhere.');
  assert.deepEqual([phase(w), w.run.get().refused], ['walk', null]);
});
