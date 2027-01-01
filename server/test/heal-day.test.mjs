// Loop 3 by the day's yes (lib/heal-restart.mjs with lib/updates-day.mjs;
// docs/readme/updates-go-in-by-themselves-by-day.md): restarts of this server with no tap, from 7 AM
// to 11 PM, while the owner's row in Switches is on. The world is test/helpers/day-world.mjs: a
// fake checkout, launchd, clock and timers, the real yeses, ledger and runner on scratch files.
// Nothing here runs launchctl or touches :8322; every commit, label and device is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile, writeFile, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { world, settle, tappedLine, at, NOON, MIN, HOUR, A, B, C, D, PHONE } from './helpers/day-world.mjs';
import { RESTART, CLASS, RESTART_PAGE, TIMED_AGAIN_MS, KICK_DELAY_MS, CHECKOUT_OFF, HELD_LEAD_MS, HELD_OWNER_MS, TIMED_WAITS, dayHoldOf, timedHoldOf, timedWaitsWords, heldPush, deafPush, restartPush, dayStoppedPush } from '../lib/heal-restart.mjs';
import { RESTARTS_PER_DAY, TIMED_RESTARTS_PER_DAY, WHY_WORDS, withLoopParts } from '../lib/heal.mjs';
import { checkRestart, restartText } from '../lib/restart-text.mjs';
import { DAY_WORDS, DAY_END_WHY, DAY_START_WHY } from '../lib/updates-day.mjs';
import { endOf } from '../lib/updates-yes.mjs';

test('the whole day: turned on once, two landings, each live by itself, and the line says how many', async t => {
  const w = await world(t);
  const { p, y } = await w.ready();
  assert.equal(w.runs.length, 0, 'nothing at the tap itself, and one look alone is no quiet moment');
  assert.deepEqual([p.card().timed, p.card().byDay, p.card().pushWait], [true, true, 'by-day']);
  await p.looks();
  assert.deepEqual(w.runs, [B]);
  assert.deepEqual(p.lines().map(l => [l.outcome, l.why, l.yes, l.by]), [['verifying', 'by-day', y.id, null]]);
  assert.deepEqual(w.kinds(), ['open-day', 'going-day']);
  assert.equal(w.told[1].timed, true, 'nobody tapped for it');
  // launchd starts the next process, on that commit.
  const q = await w.start();
  await settle();
  assert.deepEqual(q.outcomes().at(-1), ['healed', 'restarted']);
  const back1 = w.clock.t;
  assert.deepEqual([q.dayLine().on, q.dayLine().hours, q.dayLine().next], [true, true, at(23, 23)], 'the yes outlives the restart it allowed');
  await q.looks();
  assert.equal(w.runs.length, 1, 'and that commit is not tried again');
  assert.deepEqual(q.dayLine().went, [{ at: back1, to: B.slice(0, 7) }]);
  w.clock.t = at(23, 14, 13);
  w.land(C);
  await q.looks(1);
  assert.equal(w.runs.length, 1, 'one look alone is no quiet moment');
  await q.looks(1);
  assert.deepEqual(w.runs, [B, C]);
  const r = await w.start();
  await settle();
  assert.deepEqual(w.kinds(), ['open-day', 'going-day', 'back-day', 'going-day', 'back-day']);
  assert.ok(w.told.every(l => checkRestart(l, w.clock.t) !== null), 'each is a line the events take');
  assert.ok(w.told.every(l => /^JarvisOS updates?: /.test(restartText(l, w.clock.t)) && !/restart/i.test(restartText(l, w.clock.t))), 'and each says update');
  assert.deepEqual(w.pushes, [], 'no notification for an update that goes in');
  assert.equal(r.dayLine().went.length, 2);
  assert.equal(r.night(), null, 'the night\'s line has nothing of it');
  // The next day it still stands, and yesterday's are not today's.
  w.clock.t = at(24, 9, 0);
  assert.deepEqual([r.dayLine().on, r.dayLine().hours, r.dayLine().went, r.dayLine().next], [true, true, [], at(24, 23)]);
  assert.equal(r.day.current().id, y.id, 'nothing renewed it: it is the one he gave');
});

test('its hours: 7 AM to 11 PM. Before and after, the card waits for a tap as it always did', async t => {
  for (const [from, goes] of [[at(23, 6, 55, 30), false], [at(23, 6, 57, 30), true], [at(23, 22, 58, 30), true], [at(23, 22, 59, 30), false], [at(23, 23, 30), false], [at(24, 2, 0), false]]) {
    const w = await world(t, { at: at(23, 5, 0) });
    const p = await w.start();
    await p.turnOn();
    assert.equal(p.dayLine().on, true, 'it can be turned on at any hour');
    w.clock.t = from;
    w.land(B);
    // Four looks, a minute apart, the last three minutes on: a look sees the commit, and the next
    // one that falls inside the hours is the quiet moment.
    await p.looks(4);
    assert.deepEqual(w.runs, goes ? [B] : [], new Date(from).toString());
    if (!goes) {
      assert.deepEqual([p.card().timed, p.card().byDay, p.card().timedWaits, p.card().canAct], [false, undefined, null, true], 'a card he can tap');
      assert.equal(p.dayLine().on, true, 'and the yes stands, for the morning');
    }
  }
});

test('the first and the last minute, to the second', async t => {
  // What landed at 6:58 waits until 7:00:00 and no longer: the looks before it count as looks.
  const w = await world(t, { at: at(23, 6, 58, 0) });
  const p = await w.start();
  await p.turnOn();
  w.land(B);
  await p.loop.pass();
  w.clock.t = at(23, 6, 59, 59, 999);
  await p.loop.pass();
  await p.run(10e3);
  assert.deepEqual([w.runs, p.dayLine().hours, p.dayLine().next], [[], true, at(23, 23)], 'by now it is past seven, and nothing was begun before');
  await p.loop.pass();
  await p.run(10e3);
  assert.deepEqual(w.runs, [B], 'the look at 7:00:10');
  // A landing at 10:59 PM: its second look comes at 11:00, so it waits for his tap.
  const n = await world(t, { at: at(23, 22, 59, 0) });
  const q = await n.start();
  await q.turnOn();
  n.land(B);
  await q.loop.pass();
  n.clock.t = at(23, 23, 0, 0);
  await q.looks(3);
  assert.deepEqual([n.runs, q.card().timed, q.dayLine().hours, q.dayLine().next], [[], false, false, at(24, 7)]);
  // One begun at 10:59:58 PM is asked again at the last moment, after 11: called off, and no attempt.
  const m = await world(t, { at: at(23, 22, 58, 58) });
  const r = await m.start();
  await r.turnOn();
  m.land(B);
  await r.loop.pass();
  m.clock.t = at(23, 22, 59, 58);
  await r.loop.pass();
  assert.equal(r.card().state, 'restarting');
  await r.run(MIN);
  await settle();
  assert.deepEqual([m.runs, r.outcomes().at(-1)], [[], ['cleared', 'yes-over']]);
  assert.deepEqual(m.pushes, [], 'nobody tapped, so nobody is told that it did not go in');
  await r.looks(1);
  assert.deepEqual([r.card().canAct, r.card().timed], [true, false], 'the card is back for a tap');
  assert.equal((await r.loop.approve(r.card().id, RESTART, 'iPhone', B.slice(0, 7))).status, 202, 'which goes at night as before');
});

test('eight landings in two minutes make one restart, onto the last', async t => {
  const w = await world(t, { at: at(23, 7, 0, 0) });
  const p = await w.start();
  await p.turnOn();
  const heads = [...'01234567'].map(c => c.repeat(40));
  for (const [i, h] of heads.entries()) {
    w.land(h);
    await p.loop.pass();
    await p.run(i % 4 === 3 ? MIN : 0); // four in one minute, four in the next
  }
  assert.deepEqual(w.runs, [], 'while main still moves, nothing');
  await p.looks(2);
  assert.deepEqual(w.runs, [heads[7]]);
  assert.equal(p.lines().filter(l => l.outcome === 'verifying').length, 1);
});

const HOLDS = {
  'not pushed': [w => { w.why = 'not-pushed'; }, w => { w.why = null; }, /is not on GitHub yet/],
  'not exactly origin/main': [w => { w.upstream = C; }, w => { w.upstream = null; }, /not the same as GitHub's yet/],
  'origin/main not readable': [w => { w.upstreamFails = true; }, w => { w.upstreamFails = false; }, /not the same as GitHub's yet/],
  'changes in the checkout': [w => { w.why = 'dirty-tree'; }, w => { w.why = null; }, /changes that are not finished/],
  'a card he could allow': [w => { w.cardOpen = true; }, w => { w.cardOpen = false; }, /^an approval card is open\. Answer it first/],
  'any other card or prompt': [w => { w.hold = 'card-open'; }, w => { w.hold = null; }, /^an approval card is open/],
  'a fire drill': [w => { w.hold = 'drill'; }, w => { w.hold = null; }, /^a fire drill/],
  'a Restart Jarvis under way': [w => { w.hold = 'recover'; }, w => { w.hold = null; }, /^Restart Jarvis is running$/],
  'Jarvis not connected': [w => { w.hold = 'no-channel'; }, w => { w.hold = null; }, /^Jarvis is not connected, so he would not hear/],
  'a pairing or a Face ID check': [w => { w.hold = 'face-id'; }, w => { w.hold = null; }, /^a pairing or a Face ID check is open/],
  'a release': [w => { w.releasing = true; }, w => { w.releasing = false; }, /^a release is running/],
  'a hold that cannot be asked': [w => { w.hold = 'throws'; }, w => { w.hold = null; }, /isn't known yet$/],
  'a hold nobody knows': [w => { w.hold = 'toString'; }, w => { w.hold = null; }, /isn't known yet$/],
  'a message being sent': [w => { w.sending = 1; }, w => { w.sending = 0; }, /still being sent$/],
  'who may approve not known yet': [w => { w.may = null; }, w => { w.may = true; }, /isn't known yet$/],
  // The day's own.
  'a voice note or a file attached, not sent yet': [w => { w.dayHold = 'upload'; }, w => { w.dayHold = null; }, /^a photo, a file or a voice note is attached to a message that is not sent yet/],
  'an answer inside its Undo': [w => { w.dayHold = 'undo'; }, w => { w.dayHold = null; }, /^an answer is still inside its ten seconds of Undo$/],
  'a day hold that cannot be asked': [w => { w.dayHold = 'throws'; }, w => { w.dayHold = null; }, /isn't known yet$/],
  'a day hold nobody knows': [w => { w.dayHold = 'valueOf'; }, w => { w.dayHold = null; }, /isn't known yet$/],
  'no answer to the day hold': [w => { w.dayHold = undefined; }, w => { w.dayHold = null; }, /isn't known yet$/]
};
for (const [what, [on, off, words]] of Object.entries(HOLDS)) {
  test(`by day it waits, and begins nothing, while: ${what}`, async t => {
    const w = await world(t);
    const { p } = await w.ready();
    on(w);
    await p.looks(5);
    assert.deepEqual([w.runs, p.lines(), w.kinds()], [[], [], ['open-day']]);
    assert.equal(p.dayLine().on, true, 'the yes stays');
    assert.match(p.card().timedWaits, words, 'and the card says why');
    assert.equal(p.card().canAct, !['not pushed', 'changes in the checkout', 'a card he could allow', 'a release'].includes(what), 'Update now is there wherever a tap may go');
    off(w);
    await p.looks(2);
    assert.deepEqual(w.runs, [B], 'and it goes once that is over');
  });
}

test('what must be quiet by day besides, one check at a time: only the plain quiet answer lets it go', () => {
  const quiet = { files: () => false, undo: () => false };
  assert.equal(dayHoldOf(quiet), null);
  const loud = { files: ['upload', [true, null, undefined, 0, 1]], undo: ['undo', [true, null, undefined, 0]] };
  for (const [k, [why, answers]] of Object.entries(loud)) {
    for (const a of answers) assert.equal(dayHoldOf({ ...quiet, [k]: () => a }), why, `${k}: ${a}`);
    assert.throws(() => dayHoldOf({ ...quiet, [k]: () => { throw new Error('x'); } }), k);
    assert.equal(typeof WHY_WORDS[why], 'string');
    assert.equal(timedWaitsWords(why), WHY_WORDS[why]);
    assert.notEqual(restartText({ kind: 'off', ref: 'f'.repeat(16), tappedAt: NOON, at: NOON + MIN, from: A, to: B, why, timed: true, day: true }, NOON + HOUR), null, 'the lead has words for it');
  }
  // The night's list is the night's: none of the day's two is on it.
  assert.equal(timedHoldOf({ cards: () => 0, drill: () => false, recovering: () => false, hears: () => true, faceId: () => false, files: () => true, undo: () => true }), null);
});

test('the same holds at the last moment: called off, the lead alone is told, and tried again ten minutes on', async t => {
  const cases = { 'card-open': w => { w.hold = 'card-open'; }, release: w => { w.releasing = true; }, drill: w => { w.hold = 'drill'; }, recover: w => { w.hold = 'recover'; }, 'no-channel': w => { w.hold = 'no-channel'; }, 'face-id': w => { w.hold = 'face-id'; }, 'not-level': w => { w.upstream = C; }, 'not-pushed': w => { w.why = 'not-pushed'; }, moved: w => { w.head = C; }, upload: w => { w.dayHold = 'upload'; }, undo: w => { w.dayHold = 'undo'; } };
  for (const [why, spoil] of Object.entries(cases)) {
    for (const when of ['before he is told', 'after']) {
      const w = await world(t);
      const { p } = await w.ready();
      if (when === 'after') w.onTell = l => { if (l.kind === 'going') spoil(w); };
      await p.loop.pass();
      assert.equal(p.card().state, 'restarting');
      if (when !== 'after') spoil(w);
      await p.run(MIN);
      await settle();
      assert.deepEqual([w.runs, p.outcomes().at(-1)], [[], ['cleared', why]], `${why} ${when}`);
      // Called off before he was told that it goes: nothing to take back, so no line. But a
      // checkout that changed under it is said once (the test after this one).
      assert.deepEqual(w.kinds(), when === 'after' ? ['open-day', 'going-day', 'off-day'] : why === 'moved' ? ['open-day', 'off-day'] : ['open-day'], `${why} ${when}`);
      if (when === 'after' || why === 'moved') assert.notEqual(restartText(w.told.at(-1), w.clock.t), null, `${why}: words for the lead`);
      assert.equal(w.told.at(-1).once === true, when !== 'after' && why === 'moved', `${why} ${when}: only that one is the once-line`);
      assert.deepEqual(w.pushes, [], 'no push: nobody tapped');
      w.onTell = null; w.hold = null; w.dayHold = null; w.releasing = false; w.upstream = null; w.why = null; w.head = B;
      const again = w.clock.t;
      while (w.runs.length === 0 && w.clock.t < again + HOUR) await p.looks();
      assert.deepEqual(w.runs, [B]);
      assert.ok(w.clock.t - again >= TIMED_AGAIN_MS - MIN && w.clock.t - again < TIMED_AGAIN_MS + 5 * MIN, `${why}: ${(w.clock.t - again) / MIN} minutes`);
    }
  }
});

test('a message that is being sent in the last seconds is let finish first, and given up for after two minutes', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  await p.loop.pass();
  w.sending = 1;
  await p.run(30e3);
  assert.deepEqual([w.runs, p.card().state], [[], 'restarting'], 'it waits for the send');
  w.sending = 0;
  await p.run(10e3);
  assert.deepEqual(w.runs, [B]);
  const n = await world(t);
  const q = (await n.ready()).p;
  await q.loop.pass();
  n.sending = 1;
  await q.run(3 * MIN);
  await settle();
  assert.deepEqual([n.runs, q.outcomes().at(-1)], [[], ['cleared', 'sending']], 'the restart is given up, never the send');
});

test('turned off from another device while one is about to go: called off, and the card is back for a tap', async t => {
  const w = await world(t);
  const { p, y } = await w.ready();
  await p.loop.pass();
  assert.equal(p.card().state, 'restarting');
  await p.run(KICK_DELAY_MS - 1000);
  assert.deepEqual(await p.day.stop({ id: y.id }), { ok: true, was: 'on' });
  await p.run(MIN);
  await settle();
  assert.deepEqual([w.runs, p.outcomes().at(-1)], [[], ['cleared', 'yes-over']]);
  assert.equal(p.dayLine(), null, 'his own turning off leaves no line');
  assert.equal(JSON.parse(await readFile(w.dayPath, 'utf8')).ended.why, 'owner');
  await p.looks(15);
  assert.deepEqual(w.runs, [], 'and nothing goes in by itself any more');
  assert.deepEqual([p.card().timed, p.card().canAct], [false, true]);
  assert.deepEqual(w.kinds(), ['open-day', 'shut-day']);
  assert.match(restartText(w.told.at(-1), w.clock.t), /wait for the owner's tap again: it was turned off\. Only the owner turns it back on, with Face ID\.$/);
});

test('the yes is asked once more after the last check: 11 PM, or a device in doubt, in that instant begins nothing', async t => {
  for (const [what, then] of [['11 PM comes', w => { w.clock.t = at(23, 23, 0, 0); }], ['the device is in doubt', w => { w.may = null; }]]) {
    const w = await world(t, { at: at(23, 22, 50, 0) });
    const { p } = await w.ready();
    // The last thing the loop asks before it acts is what else must be quiet: once at the look's
    // beginning and once at its end (the world reads `dayHold` twice a time). Right after the last:
    let read = 0;
    Object.defineProperty(w, 'dayHold', { get: () => { if (++read === 4) then(w); return null; } });
    await p.loop.pass();
    assert.equal(read, 4, what);
    await p.run(MIN);
    await settle();
    assert.deepEqual([w.runs, p.lines(), w.kinds()], [[], [], ['open-day']], `${what}: nothing begun, nothing written, the lead told nothing`);
    assert.equal(p.day.current().ended, null, `${what}: and it still stands`);
  }
});

test('the first trouble stops it until he turns it back on; and Back on waits until JarvisOS is clean', async t => {
  const w = await world(t);
  const { p, y } = await w.ready();
  await p.looks();
  assert.deepEqual(w.runs, [B]);
  // It comes back on another commit.
  w.head = C;
  const q = await w.start();
  await settle();
  assert.deepEqual(q.outcomes().at(-1), ['escalated', 'wrong-commit']);
  assert.deepEqual(w.pushes, [[RESTART_PAGE, 'high']], 'one notification, for the trouble');
  const line = q.dayLine();
  assert.deepEqual([line.id, line.on, line.hours, line.ended.why], [y.id, false, false, 'trouble']);
  assert.equal(JSON.parse(await readFile(w.dayPath, 'utf8')).ended.why, 'trouble', 'on disk too');
  assert.deepEqual(w.kinds().slice(-2).sort(), ['shut-day', 'trouble-day']);
  assert.match(restartText(w.told.find(l => l.kind === 'trouble'), w.clock.t), /by the owner's standing yes for the day and no tap, begun at .* Updates by day are stopped until the owner turns them back on: updates wait for a tap\./);
  // The next process too: trouble is on file, and nothing renews the yes.
  w.head = D;
  const s = await w.start({ firstPass: new Promise(() => {}) });
  await s.looks(5);
  assert.deepEqual([w.runs, s.dayLine().on, s.day.look()], [[B], false, 'off']);
  // Back on while the last update still needs a look: refused in words, and nothing changes.
  const no = await s.day.row.set('on', { device: PHONE });
  assert.deepEqual([no.ok, no.status, no.error], [false, 409, DAY_WORDS.trouble]);
  assert.equal(s.loop.dayMay(), 'trouble');
  assert.equal(s.dayLine().ended.why, 'trouble');
  // A start that came through clean: now he may, and it is a new yes.
  const u = await w.start();
  await settle();
  assert.equal(u.loop.dayMay(), null);
  const again = await u.turnOn();
  assert.notEqual(again.id, y.id);
  assert.deepEqual([u.dayLine().on, u.dayLine().ended], [true, null]);
  w.land('e5'.repeat(20));
  await u.looks(2);
  assert.deepEqual(w.runs, [B, 'e5'.repeat(20)], 'and updates go in by themselves again');
});

test('a tapped update that has trouble stops it too; one that goes well keeps it', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  w.hold = 'no-channel'; // so that only the tap can go
  assert.equal((await p.loop.approve(p.card().id, RESTART, 'iPhone', B.slice(0, 7))).status, 202);
  await p.run(MIN);
  assert.deepEqual(w.runs, [B]);
  w.hold = null;
  const q = await w.start();
  await settle();
  assert.deepEqual([q.outcomes().at(-1), q.dayLine().on], [['healed', 'restarted'], true], 'a tap leaves its line, so this start is explained');
  assert.deepEqual(q.dayLine().went, [], 'what he tapped for did not go in by itself');
  w.land(C);
  await q.loop.pass();
  w.hold = 'no-channel';
  assert.equal((await q.loop.approve(q.card().id, RESTART, 'iPhone', C.slice(0, 7))).status, 202);
  await q.run(MIN);
  w.hold = null;
  w.head = D;
  const r = await w.start();
  await settle();
  assert.deepEqual([r.outcomes().at(-1), r.dayLine().on, r.dayLine().ended.why], [['escalated', 'wrong-commit'], false, 'trouble']);
});

test('a start that no update explains stops it: a crash, the Mac, a start by hand, a fire drill\'s return', async t => {
  const w = await world(t);
  const p = await w.start();
  await p.turnOn();
  const q = await w.start();
  await settle();
  assert.deepEqual([q.day.look(), q.dayLine().ended.why], ['off', 'start']);
  assert.ok(w.logs.some(l => /started by no restart of its own/.test(l)));
  assert.deepEqual(w.pushes, [], 'that start itself pages nobody: no update had trouble');
  // At night too: it stands then, so what happens then counts.
  const n = await world(t, { at: at(23, 23, 30) });
  const a = await n.start();
  await a.turnOn();
  assert.equal(a.day.look(), 'rest');
  const b = await n.start();
  await settle();
  assert.equal(b.dayLine().ended.why, 'start');
  // The line that explains a start explains one: a second start since ends it.
  const m = await world(t);
  const { p: c } = await m.ready();
  await c.looks();
  assert.deepEqual(m.runs, [B]);
  m.start({ firstPass: new Promise(() => {}) }); // it dies while its first pass still runs
  await settle();
  assert.equal(m.last.dayLine().on, true, 'the first start is the update\'s own');
  m.clock.t += MIN;
  const e = await m.start();
  await settle();
  assert.deepEqual(e.outcomes().at(-1), ['healed', 'restarted'], 'the update itself is checked as before');
  assert.equal(e.dayLine().ended.why, 'unsteady', 'it came back and stopped again before its check was over: said as that, since the update is behind that one');
  assert.equal(m.logs.filter(l => /started before since the restart that is being checked/.test(l)).length, 1, 'said once');
  assert.equal(JSON.parse(await readFile(m.dayPath, 'utf8')).going.taken, true, 'known by the witness, which the first start took');
});

test('an update that came back, stopped during its check and started again: its own end, and one push once the update is checked', async t => {
  // To there: the update goes in by the day's yes, and the process that came back dies in its check.
  const twice = async (w, opts) => {
    const { p } = await w.ready();
    await p.looks();
    assert.deepEqual(w.runs, [B]);
    w.start({ firstPass: new Promise(() => {}) });
    await settle();
    w.clock.t += MIN;
    return opts === undefined ? w.start() : (w.start(opts), settle().then(() => w.last));
  };
  // Checked clean in the end: no page goes out for the update, so this push is the word he gets.
  const w = await world(t);
  const e = await twice(w);
  await settle();
  assert.deepEqual([e.dayLine().ended.why, e.outcomes().at(-1), w.pushes], ['unsteady', ['healed', 'restarted'], []]);
  await e.looks(4);
  assert.deepEqual(w.pushes, [[dayStoppedPush('unsteady'), 'default']], 'once');
  assert.match(w.pushes[0][0], /^Updates no longer go in by themselves by day: an update went in, and JarvisOS then stopped and started once more before the update was checked\. They wait for your tap/);
  assert.doesNotMatch(w.pushes[0][0], /restart/i);
  assert.deepEqual(w.kinds().slice(-2).sort(), ['back-day', 'shut-day'], 'and the lead has both: it is back, and the day\'s yes is over');
  assert.equal(w.told.find(l => l.kind === 'shut').why, 'unsteady');
  // While the second start's check still runs, nothing is said yet: how it ends decides.
  const u = await world(t);
  let pass = null;
  const f = await twice(u, { firstPass: new Promise(ok => { pass = ok; }) });
  await f.looks(3);
  assert.deepEqual([f.dayLine().ended.why, u.pushes], ['unsteady', []]);
  pass({ failed: [] });
  await settle();
  await f.looks(2);
  assert.deepEqual(u.pushes, [[dayStoppedPush('unsteady'), 'default']]);
  // The update needs a look after all (the second start is on another commit): its page is the word he gets, and no second one.
  const x = await world(t);
  const { p: g } = await x.ready();
  await g.looks();
  x.start({ firstPass: new Promise(() => {}) });
  await settle();
  x.clock.t += MIN;
  x.land(C);
  const h = await x.start();
  await settle();
  assert.deepEqual([h.dayLine().ended.why, h.outcomes().at(-1)], ['unsteady', ['escalated', 'wrong-commit']]);
  const paged = x.pushes.length;
  assert.ok(paged >= 1, 'the update\'s own page');
  await h.looks(4);
  assert.deepEqual([x.pushes.length, x.pushes.some(([m]) => m === dayStoppedPush('unsteady'))], [paged, false]);
  // At night it waits for the morning, like every push of the day's yes.
  const n = await world(t, { at: at(23, 21, 50) });
  const k = await twice(n);
  await settle();
  n.clock.t = at(23, 23, 30);
  await k.looks(5);
  assert.deepEqual([k.dayLine().ended.why, n.pushes], ['unsteady', []]);
  n.clock.t = at(24, 7, 1);
  await k.looks(1);
  assert.deepEqual(n.pushes, [[dayStoppedPush('unsteady'), 'default']]);
  // The night's yes keeps its one word for it.
  const v = await world(t, { at: at(23, 18, 0) });
  const c = await v.start();
  await c.allow();
  v.land(B);
  await c.loop.pass();
  await settle();
  await c.looks();
  assert.deepEqual(v.runs, [B]);
  v.start({ firstPass: new Promise(() => {}) });
  await settle();
  v.clock.t += MIN;
  const d = await v.start();
  await settle();
  assert.deepEqual([d.yes.current().ended.why, d.outcomes().at(-1), v.pushes.some(([m]) => /by day/.test(m))], ['trouble', ['healed', 'restarted'], false]);
  // Known by the starts on file where the witness is not yet taken: the start before this one ran
  // another commit than the one the update came from. The same end, and the same one push.
  const s = await world(t);
  await (await s.ready()).p.looks();
  s.onStarts = async () => [{ at: 1, commit: A }, { at: 2, commit: C }];
  const i = await s.start();
  await settle();
  assert.deepEqual([i.dayLine().ended.why, i.outcomes().at(-1), s.logs.filter(l => /started before since the restart that is being checked/.test(l)).length], ['unsteady', ['healed', 'restarted'], 1]);
  await i.looks(2);
  assert.deepEqual(s.pushes, [[dayStoppedPush('unsteady'), 'default']]);
  // Which starts came before can't be told: over as well, but not said as a second start, which nobody knows it was.
  for (const onStarts of [async () => null, async () => [], async () => { throw new Error('x'); }, async () => [{ at: 1, commit: null }]]) {
    const c2 = await world(t);
    await (await c2.ready()).p.looks();
    c2.onStarts = onStarts;
    const j = await c2.start();
    await settle();
    assert.deepEqual([j.dayLine().ended.why, j.outcomes().at(-1)], ['trouble', ['healed', 'restarted']]);
  }
  // The start before was the one that began the update: its own first start, and the yes stands.
  const o = await world(t);
  await (await o.ready()).p.looks();
  o.onStarts = async () => [{ at: 1, commit: A }];
  const l = await o.start();
  await settle();
  assert.deepEqual([l.dayLine().on, l.outcomes().at(-1), o.pushes], [true, ['healed', 'restarted'], []]);
});

test('a clock set back, heals switched off, the device no longer an approver: each stops it, none brings it back', async t => {
  for (const [why, spoil, unspoil] of [
    ['clock', w => { w.clock.t -= 6 * MIN; }, w => { w.clock.t += 6 * MIN; }],
    ['heals-off', w => { w.killed = true; }, w => { w.killed = false; }],
    ['device', w => { w.may = false; }, w => { w.may = true; }]
  ]) {
    const w = await world(t);
    const { p } = await w.ready();
    spoil(w);
    await p.looks(2);
    await settle();
    assert.deepEqual([w.runs, p.day.current().ended.why], [[], why]);
    unspoil(w);
    await p.looks(15);
    assert.deepEqual([w.runs, p.day.look()], [[], 'off'], `${why}: it does not come back by itself`);
    if (why !== 'heals-off') assert.equal(p.dayLine().ended.why, why, 'the line says so, with Back on');
  }
});

test('the 13th update of 24 hours waits for a tap: 12 by themselves, taps counted, 4 kept for him', async t => {
  assert.deepEqual([TIMED_RESTARTS_PER_DAY, RESTARTS_PER_DAY], [12, 16]);
  for (const [n, runs] of [[11, [B]], [12, []]]) {
    const w = await world(t);
    const { p } = await w.ready();
    for (let i = 0; i < n; i++) await p.ledger.append(tappedLine(w, A, { at: NOON - HOUR, ref: i.toString(16).padStart(16, '0'), ...(i % 2 ? { why: 'by-day', yes: 'a'.repeat(16) } : {}) }));
    await p.looks(3);
    assert.deepEqual(w.runs, runs, String(n));
    if (n < 12) continue;
    assert.equal(p.card().timedWaits, WHY_WORDS['cap-timed']);
    assert.equal(p.dayLine().on, true);
    assert.equal((await p.loop.approve(p.card().id, RESTART, 'iPhone', B.slice(0, 7))).status, 202, 'a tap still goes');
  }
});

test('the lead must have the line first: with none stored it is called off, and the day\'s line says so', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  w.tellAnswer = 'held';
  await p.looks();
  await settle();
  assert.deepEqual([w.runs, p.outcomes().at(-1)], [[], ['cleared', 'not-told']]);
  assert.equal(p.dayLine().waits, WHY_WORDS['not-told']);
  w.tellAnswer = 'made';
  const again = w.clock.t;
  while (w.runs.length === 0 && w.clock.t < again + HOUR) await p.looks();
  assert.deepEqual(w.runs, [B]);
});

test('a restart that cannot be written down ends it, and nothing is begun', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  await p.ledger.append({ at: w.clock.t, class: 'missed-run', action: 'rerun-job', tier: 'T2', target: 'x', outcome: 'acked', why: 'acked' });
  await chmod(join(w.dir, 'data'), 0o500);
  await p.looks(3);
  assert.deepEqual([w.runs, p.day.current().ended.why], [[], 'unsaved']);
});

test('where both count, the day\'s goes first, since it holds for more; after 11 PM the night\'s own rules', async t => {
  const w = await world(t, { at: at(23, 18, 0) });
  const p = await w.start();
  const d = await p.turnOn();
  w.land(B);
  await p.loop.pass();
  const n = await p.allow();
  await settle();
  w.dayHold = 'upload';
  await p.looks(4);
  assert.deepEqual(w.runs, [], 'the evening, both on: what is attached holds it');
  assert.match(p.card().timedWaits, /^a photo, a file or a voice note/);
  assert.deepEqual([p.dayLine().on, p.night().on], [true, true]);
  w.dayHold = null;
  await p.looks(1);
  assert.deepEqual(w.runs, [B]);
  assert.deepEqual(p.lines().map(l => [l.why, l.yes]), [['by-day', d.id]]);
  const q = await w.start();
  await settle();
  assert.deepEqual([q.dayLine().went.length, q.night().went.length], [1, 0], 'counted where it belongs');
  // After 11 PM the night's yes alone counts. Since 12-25 it waits for the same two.
  w.clock.t = at(23, 23, 5);
  w.land(C);
  w.dayHold = 'upload';
  await q.looks(4);
  assert.deepEqual(w.runs, [B], 'what is attached holds the night\'s yes too');
  assert.match(q.card().timedWaits, /^a photo, a file or a voice note/);
  assert.equal(q.dayLine().held, null, 'the day\'s line says nothing of a wait outside its hours');
  w.dayHold = null;
  await q.looks(1);
  assert.deepEqual(w.runs, [B, C]);
  assert.deepEqual(q.lines().filter(l => l.outcome === 'verifying').map(l => [l.why, l.yes]), [['by-day', d.id], ['timed', n.id]]);
  assert.deepEqual(w.kinds().filter(k => k.startsWith('going')), ['going-day', 'going']);
});

test('nothing of it reaches the page while there is none; and what it may say is fixed', async t => {
  const w = await world(t);
  const p = await w.start();
  assert.deepEqual([p.dayLine(), p.loop.dayMay()], [null, null]);
  assert.equal('day' in withLoopParts({ open: [] }, [{ open: [], proposals: [], night: null, day: null }]), false);
  assert.deepEqual(withLoopParts({ open: [] }, [null, { day: { id: 'x' } }]).day, { id: 'x' });
  w.land(B);
  await p.loop.pass();
  assert.equal('byDay' in p.card(), false, 'the card has no new field');
  await p.turnOn();
  assert.deepEqual(Object.keys(p.dayLine()).sort(), ['at', 'ended', 'held', 'hours', 'id', 'next', 'on', 'waits', 'went']);
  // A loop that could not act on one says so, and none is given.
  w.killed = true;
  const q = await w.start();
  assert.equal(q.loop.dayMay(), 'unready');
  const n = await world(t, { withDay: false });
  const r = await n.start();
  assert.deepEqual([r.loop.dayMay(), r.dayLine()], ['unready', null]);
});

// ---- with the row off, nothing changes ----

// One story of the card, a tap, the night's yes and trouble, told three ways: with no day's yes in
// the loop at all (as the server was), with one that was never given, and with one that he gave
// and turned off again. Everything that leaves the loop is compared: the ledger, the lead's lines,
// the pushes, the log and each page view.
async function story(t, kind) {
  const w = await world(t, { at: at(23, 16, 40), withDay: kind !== 'none' });
  const seen = [];
  let p = await w.start();
  if (kind === 'ended') {
    const said = [w.told.length, w.logs.length];
    const y = await p.turnOn();
    await p.day.stop({ id: y.id });
    await settle();
    // What the turning on and off themselves said is theirs: the story starts after it.
    assert.deepEqual([w.told.length - said[0], w.logs.length - said[1]], [2, 2]);
    w.told.length = said[0]; w.logs.length = said[1];
  }
  const look = () => seen.push(JSON.stringify(p.loop.view()));
  look();
  w.land(B); await p.looks(3); look();                      // a card by day, pushed
  w.clock.t = at(23, 17, 30); await p.looks(1); look();     // the night's button is offered
  await p.allow(); await settle(); look();
  w.hold = 'card-open'; await p.looks(2); look();
  w.hold = null; await p.looks(1); look();                  // goes in by the night's yes
  p = await w.start(); await settle(); look();
  w.land(C); await p.looks(1);
  assert.equal((await p.loop.approve(p.card().id, RESTART, 'iPhone', C.slice(0, 7))).status, 202); look();
  await p.run(MIN);
  w.head = D;                                                // trouble
  p = await w.start(); await settle(); look();
  await p.looks(3); look();
  w.clock.t = at(24, 7, 30); await p.looks(2); look();
  w.clock.t = at(24, 12, 30); w.land('e5'.repeat(20)); await p.looks(3); look();
  return { w, seen, lines: p.ledger.lines(), told: w.told, pushes: w.pushes, logs: w.logs, runs: w.runs };
}
// Ids made at random or counted (a restart's ref, a card's id, a yes's) differ from run to run;
// each becomes its order.
const plain = v => {
  const ids = new Map();
  return JSON.parse(JSON.stringify(v).replace(/"(ref|id|yes)":"([0-9a-f]{16}|[0-9a-f]{32})"/g, (m, k, id) => `"${k}":"#${ids.get(id) ?? ids.set(id, ids.size).get(id)}"`));
};

test('with the row off nothing changes: the same ledger, lines to the lead, pushes, log and page as before there was one', async t => {
  const base = await story(t, 'none');
  assert.deepEqual(base.runs, [B, C], 'the story has an update by the night\'s yes and a tapped one');
  assert.deepEqual(base.lines.filter(l => l.class === CLASS && l.outcome !== 'proposed').map(l => [l.outcome, l.why]), [['verifying', 'timed'], ['healed', 'restarted'], ['verifying', 'tapped'], ['escalated', 'wrong-commit']], 'one that went well and one that had trouble');
  assert.ok(base.told.length >= 6 && base.pushes.length >= 2 && base.seen.length === 12);
  for (const kind of ['never', 'ended']) {
    const now = await story(t, kind);
    assert.deepEqual(now.runs, base.runs, kind);
    assert.deepEqual(plain(now.lines), plain(base.lines), `${kind}: the ledger`);
    assert.deepEqual(plain(now.told), plain(base.told), `${kind}: what the lead is told`);
    assert.deepEqual(now.pushes, base.pushes, `${kind}: the pushes`);
    assert.deepEqual(now.logs, base.logs, `${kind}: the log`);
    assert.deepEqual(plain(now.seen.map(s => JSON.parse(s))), plain(base.seen.map(s => ({ ...JSON.parse(s), day: null }))), `${kind}: each view`);
    assert.ok(now.seen.every(s => JSON.parse(s).day === null), `${kind}: and no day's line`);
    assert.equal(now.w.dayHoldAsked, base.w.dayHoldAsked, `${kind}: the two holds are asked for the night's yes alone, as often`);
  }
});

const planted = (w, going = null) => writeFile(w.dayPath, `${JSON.stringify({ v: 2, id: 'c'.repeat(16), device: PHONE, at: w.clock.t - HOUR, ended: null, going })}\n`, { mode: 0o600 });

test('a file put there by hand is no yes: not while the server runs, and not through an update either', async t => {
  // While it runs: the process goes by what it gave or found at its start, and takes no other.
  const w = await world(t);
  const p = await w.start();
  await planted(w);
  w.land(B);
  await p.looks(5);
  assert.deepEqual([w.runs, p.day.look(), p.dayLine(), p.day.row.read().value], [[], 'off', null, 'off']);
  // He taps Update now. The new process finds the file, and the update's line does not name it:
  // the process that began the update never had it. Over before it counted, and said so.
  assert.equal((await p.loop.approve(p.card().id, RESTART, 'iPhone', B.slice(0, 7))).status, 202);
  await p.run(MIN - 1);
  assert.deepEqual(w.runs, [B]);
  assert.equal('carries' in p.lines().at(-1), false);
  const q = await w.start();
  await settle();
  assert.deepEqual(q.outcomes().at(-1), ['healed', 'restarted']);
  assert.deepEqual([q.day.look(), q.dayLine().on, q.dayLine().ended.why], ['off', false, 'file']);
  assert.equal(w.logs.filter(l => /is not the one this server had when its update began/.test(l)).length, 1);
  w.land(C);
  await q.looks(5);
  assert.deepEqual([w.runs, q.card().timed, q.card().canAct], [[B], false, true], 'nothing goes in by itself');
  // Found at a start with no update under way: over at once, as trouble.
  const n = await world(t);
  await planted(n);
  const r = await n.start();
  await settle();
  n.land(B);
  await r.looks(5);
  assert.deepEqual([n.runs, r.day.look(), r.dayLine().ended.why], [[], 'off', 'start']);
});

// ---- the witness beside the yes (Ultron's M2 of 12-25) ----

const onDisk = async path => JSON.parse(await readFile(path, 'utf8'));

test('the witness: the update\'s ref is in the yes\'s own file before the server goes down, taken by the next start, and gone once it is checked', async t => {
  const w = await world(t);
  const { p, y } = await w.ready();
  assert.deepEqual([(await onDisk(w.dayPath)).v, (await onDisk(w.dayPath)).going], [2, null], 'none while no update is under way');
  let atKick = 'not asked';
  w.onTell = l => { if (l.kind === 'going') atKick = JSON.parse(JSON.stringify(p.day.current().going)); };
  await p.looks();
  assert.deepEqual(w.runs, [B]);
  const line = p.lines().at(-1);
  assert.deepEqual(atKick, { ref: line.ref, at: line.at, taken: false }, 'there before launchd is asked');
  assert.deepEqual((await onDisk(w.dayPath)).going, { ref: line.ref, at: line.at, taken: false }, 'and on disk');
  assert.equal(p.day.look(), 'on', 'a witness in the file is no change to the yes');
  // The next process takes it, once, before it waits for anything.
  w.start({ firstPass: new Promise(() => {}) }); // its check waits for a first pass that never ends
  await settle();
  const q = w.last;
  assert.deepEqual((await onDisk(w.dayPath)).going, { ref: line.ref, at: line.at, taken: true });
  assert.deepEqual([q.dayLine().on, q.day.current().id], [true, y.id]);
  // Checked: nothing names that update any longer.
  const r = await world(t);
  const { p: a } = await r.ready();
  await a.looks();
  const b = await r.start();
  await settle();
  assert.deepEqual([b.outcomes().at(-1), (await onDisk(r.dayPath)).going, b.dayLine().on], [['healed', 'restarted'], null, true]);
  // Called off: the same.
  const s = await world(t);
  const { p: c } = await s.ready();
  await c.loop.pass();
  assert.notEqual((await onDisk(s.dayPath)).going, null);
  s.hold = 'card-open';
  await c.run(MIN);
  await settle();
  assert.deepEqual([c.outcomes().at(-1), (await onDisk(s.dayPath)).going, c.dayLine().on], [['cleared', 'card-open'], null, true]);
});

test('a line written into the ledger explains no start: without the witness in its own file the yes is over', async t => {
  // The yes is on, no update is under way, and something writes a fresh open line that carries its id.
  for (const [what, going, why] of [
    ['no witness', () => null, 'file'],
    ['a witness for another update', l => ({ ref: 'e'.repeat(16), at: l.at, taken: false }), 'file'],
    ['a witness of another time', l => ({ ref: l.ref, at: l.at - 1, taken: false }), 'file'],
    ['a witness a start has taken already', l => ({ ref: l.ref, at: l.at, taken: true }), 'unsteady']
  ]) {
    const w = await world(t);
    const p = await w.start();
    const y = await p.turnOn();
    const forged = tappedLine(w, A, { from: A, carries: y.id });
    await p.ledger.append(forged);
    if (going(forged) !== null) assert.equal(await p.day.mark(going(forged)), true);
    const q = await w.start();
    await settle();
    assert.deepEqual([q.day.look(), q.dayLine().ended.why], ['off', why], what);
    w.land(B);
    await q.looks(4);
    assert.deepEqual(w.runs, [], `${what}: nothing goes in by itself`);
  }
  // With the witness the same line is the update's own: this is what a real one leaves.
  const w = await world(t);
  const p = await w.start();
  const y = await p.turnOn();
  const real = tappedLine(w, A, { from: A, carries: y.id });
  await p.ledger.append(real);
  assert.equal(await p.day.mark({ ref: real.ref, at: real.at, taken: false }), true);
  const q = await w.start();
  await settle();
  assert.deepEqual([q.dayLine().on, q.outcomes().at(-1)], [true, ['healed', 'restarted']]);
  // The line must name the day's yes as well (`carries`): a witness for a line that names another, or none, is not enough.
  for (const carries of [{ carries: 'd'.repeat(16) }, {}]) {
    const n = await world(t);
    const a = await n.start();
    await a.turnOn();
    const other = tappedLine(n, A, { from: A, ...carries });
    await a.ledger.append(other);
    assert.equal(await a.day.mark({ ref: other.ref, at: other.at, taken: false }), true);
    const b = await n.start();
    await settle();
    assert.deepEqual([b.day.look(), b.dayLine().ended.why], ['off', 'file'], JSON.stringify(carries));
  }
  // With more than one line open, the newest is the one the file must name. Either way the yes is
  // over: an older update that was never closed needs a look, which is trouble.
  for (const [what, named, why] of [['the newest', 1, 'trouble'], ['an older one', 0, 'file']]) {
    const n = await world(t);
    const a = await n.start();
    const yes = await a.turnOn();
    const open = [tappedLine(n, A, { from: A, carries: yes.id, ref: '1'.repeat(16), at: n.clock.t - MIN }), tappedLine(n, A, { from: A, carries: yes.id, ref: '2'.repeat(16) })];
    for (const l of open) await a.ledger.append(l);
    assert.equal(await a.day.mark({ ref: open[named].ref, at: open[named].at, taken: false }), true);
    const b = await n.start();
    await settle();
    assert.equal(b.day.current().ended?.why, why, what);
  }
});

test('a witness that cannot be written ends the yes: the next process would not take it', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  p.day.mark = async () => false;
  await p.looks();
  await settle();
  assert.deepEqual([w.runs, p.day.current().ended.why, p.outcomes().at(-1)], [[], 'unsaved', ['cleared', 'yes-over']]);
  // One that cannot be taken out again, after a try that was called off, ends nothing: a
  // witness left there names an update that is over, and vouches for no other.
  const o = await world(t);
  const { p: r } = await o.ready();
  const mark = r.day.mark;
  r.day.mark = async g => (g === null ? false : mark(g));
  await r.loop.pass();
  assert.equal(r.card().state, 'restarting');
  o.why = 'dirty-tree';
  await r.run(MIN);
  await settle();
  o.why = null;
  assert.deepEqual([o.runs, r.outcomes().at(-1), r.day.look(), r.day.current().ended], [[], ['cleared', 'dirty-tree'], 'on', null]);
  assert.equal(JSON.parse(await readFile(o.dayPath, 'utf8')).going.taken, false, 'left as it was');
  // A start marks the witness as taken before it does anything else: it is on disk when the start first reads the checkout.
  const k = await world(t);
  const { p: j } = await k.ready();
  await j.looks();
  assert.deepEqual(k.runs, [B]);
  const seen = [];
  k.atHead = () => seen.push(JSON.parse(readFileSync(k.dayPath, 'utf8')).going?.taken);
  await k.start();
  k.atHead = null;
  assert.equal(seen[0], true);
  // A start that cannot mark the witness as taken ends the yes too: a second start could not be told from this one.
  const v = await world(t);
  t.after(() => chmod(v.dir, 0o700).catch(() => {}));
  const { p: s } = await v.ready();
  await s.looks();
  assert.deepEqual(v.runs, [B]);
  await chmod(v.dir, 0o500); // the folder of the yes's file takes no write; the ledger's own folder does
  const u = await v.start();
  await settle();
  await chmod(v.dir, 0o700);
  assert.deepEqual([u.day.look(), u.day.current().ended.why, u.outcomes().at(-1)], ['off', 'unsaved', ['healed', 'restarted']]);
  // What is no witness is not written: the file stays as it was.
  const n = await world(t);
  const { p: q } = await n.ready();
  const before = await readFile(n.dayPath, 'utf8');
  for (const bad of [undefined, {}, { ref: 'x', at: 1, taken: false }, { ref: 'f'.repeat(16), at: 0, taken: false }, { ref: 'f'.repeat(16), at: 1 }, { ref: 'f'.repeat(16), at: 1, taken: 'no' }, { ref: 'f'.repeat(16), at: 1, taken: false, more: 1 }, []]) assert.equal(await q.day.mark(bad), false, JSON.stringify(bad));
  assert.equal(await readFile(n.dayPath, 'utf8'), before);
  // With no yes on there is nothing to write it beside, and that is fine.
  await q.day.stop({ id: q.day.current().id });
  const ended = await readFile(n.dayPath, 'utf8');
  assert.equal(await q.day.mark({ ref: 'f'.repeat(16), at: 1, taken: false }), true);
  assert.equal(await readFile(n.dayPath, 'utf8'), ended);
});

test('a file from before there was a witness is a yes with none: the first start ends it, in words', async t => {
  const old = w => writeFile(w.dayPath, `${JSON.stringify({ v: 1, id: 'c'.repeat(16), device: PHONE, at: w.clock.t - HOUR, ended: null })}\n`, { mode: 0o600 });
  const w = await world(t);
  await old(w);
  const p = await w.start();
  await settle();
  assert.deepEqual([p.day.look(), p.dayLine().ended.why], ['off', 'start']);
  assert.equal((await onDisk(w.dayPath)).v, 2, 'rewritten as this server writes it');
  // Through an update: its line names no such yes, and the file names no update.
  const n = await world(t);
  const a = await n.start();
  n.land(B);
  await a.loop.pass();
  assert.equal((await a.loop.approve(a.card().id, RESTART, 'iPhone', B.slice(0, 7))).status, 202);
  await old(n);
  await a.run(MIN);
  const b = await n.start();
  await settle();
  assert.deepEqual([b.day.look(), b.dayLine().ended.why], ['off', 'file']);
});

test('the one he gave is carried through every update, tapped or not, by the update\'s own line', async t => {
  const w = await world(t);
  const { p, y } = await w.ready();
  w.hold = 'no-channel';
  assert.equal((await p.loop.approve(p.card().id, RESTART, 'iPhone', B.slice(0, 7))).status, 202);
  assert.deepEqual([p.lines().at(-1).why, p.lines().at(-1).carries], ['tapped', y.id]);
  // While that update is on its way no new one is given: its line could not name it.
  await p.day.stop({ id: y.id });
  const no = await p.day.row.set('on', { device: PHONE });
  assert.deepEqual([no.ok, no.status, no.error], [false, 409, DAY_WORDS.going]);
  assert.equal(p.loop.dayMay(), 'going');
  assert.doesNotMatch(DAY_WORDS.going, /restart/i);
});

test('damaged, or not what this server writes: off, said once in the log, and left where it is', async t => {
  for (const text of ['{', '[]', JSON.stringify({ v: 1, id: 'c'.repeat(16), device: PHONE, at: NOON - HOUR, until: NOON + HOUR, ended: null }), JSON.stringify({ v: 2, id: 'c'.repeat(16), device: PHONE, at: NOON - HOUR, ended: null }), JSON.stringify({ v: 1, id: 'c'.repeat(16), device: PHONE, at: NOON - HOUR, ended: null, on: true })]) {
    const n = await world(t);
    await writeFile(n.dayPath, text, { mode: 0o600 });
    const r = await n.start();
    n.land(B);
    await r.looks(4);
    assert.deepEqual([n.runs, r.day.look(), r.dayLine()], [[], 'off', null], text);
    assert.equal(n.logs.filter(l => /updates-by-day\.json is there but counts for nothing/.test(l)).length, 1, text);
    assert.equal(await readFile(n.dayPath, 'utf8'), text);
  }
});

// ---- Ultron's review of 12-25: a checkout that changes under it, a wait that lasts, the two looks ----

// One look whose own read finds the checkout fit, and whose second read, a moment later when the
// restart is begun, finds it `what`. A look that begins nothing reads once, so nothing is spoiled.
async function lookSpoiled(w, p, what) {
  let n = 0;
  w.why = () => { if (++n !== 2) return null; if (what === 'moved') { w.head = C; return null; } return what; };
  await p.loop.pass();
  w.why = null; w.head = B;
}

test('a restart by a yes that the checkout calls off: the lead gets one line, once for a commit and a cause, and not every ten minutes', async t => {
  assert.deepEqual([...CHECKOUT_OFF], ['dirty-tree', 'not-main', 'not-ancestor', 'moved']);
  for (const by of ['day', 'night']) {
    const off = by === 'day' ? 'off-day' : 'off';
    for (const why of CHECKOUT_OFF) {
      for (const when of ['as it is begun', 'in its last seconds']) {
        const what = `${by}, ${why}, ${when}`;
        const w = await world(t, { at: at(23, 18, 0), withDay: by === 'day' });
        const p = await w.start();
        const y = by === 'day' ? await p.turnOn() : await p.allow();
        await settle();
        w.land(B);
        await p.loop.pass();
        // Half an hour of tries, each called off for the same thing.
        let tries = 0;
        for (let i = 0; i < 30; i++) {
          if (when === 'as it is begun') await lookSpoiled(w, p, why);
          else {
            await p.loop.pass();
            if (p.card()?.state === 'restarting') { tries++; if (why === 'moved') w.head = C; else w.why = why; }
          }
          await p.run(MIN);
          w.why = null; w.head = B;
        }
        await settle();
        if (when === 'as it is begun') tries = w.logs.filter(l => new RegExp(`by ${by === 'day' ? "the day's yes" : 'the timed yes'} was not begun \\(409: `).test(l)).length;
        assert.ok(tries >= 3, `${what}: ${tries} tries`);
        assert.deepEqual(w.runs, [], what);
        assert.equal(w.kinds().filter(k => k === off).length, 1, `${what}: said once, however often`);
        assert.equal(w.asks, w.told.length, `${what}: and his events are asked once for a line, not at every try`);
        const line = w.told.find(l => l.kind === 'off');
        assert.deepEqual([line.why, line.once, line.timed, line.day === true, line.from, line.to, /^[0-9a-f]{16}$/.test(line.ref)], [why, true, true, by === 'day', A, B, true], what);
        const text = restartText(line, w.clock.t);
        assert.match(text, / was called off at the last moment: .+\. The server never stopped and still runs commit a1a1a1a\. /, what);
        assert.match(text, / The checkout was fit to run a moment before, so something changed it in between: if that was not you, find out what before the next update goes in\. It is tried again ten minutes on at the earliest, and this is said once for this commit and cause, however often it happens\.$/, what);
        assert.doesNotMatch(text, /restart/i);
        assert.deepEqual(w.pushes, [], 'no push: nobody tapped');
        assert.equal((by === 'day' ? p.day : p.yes).current().ended, null, 'the yes stands');
        assert.equal(w.kinds().includes('going') || w.kinds().includes('going-day'), false, 'he was never told that it goes');
        if (when === 'as it is begun') assert.deepEqual(p.lines(), [], 'nothing was written down: it never began');
        else assert.ok(p.outcomes().every(o => o[0] === 'verifying' || (o[0] === 'cleared' && o[1] === why)), what);
        // Another cause for the same commit is another line; and it goes in once the checkout stays fit.
        if (by === 'day' && when === 'as it is begun') {
          const other = CHECKOUT_OFF.find(c => c !== why);
          for (let i = 0; i < 12; i++) { await lookSpoiled(w, p, other); await p.run(MIN); }
          await settle();
          assert.deepEqual(w.told.filter(l => l.kind === 'off').map(l => l.why), [why, other]);
          assert.notEqual(w.told.filter(l => l.kind === 'off')[0].ref, w.told.filter(l => l.kind === 'off')[1].ref);
        }
        await p.looks(12);
        assert.deepEqual(w.runs, [B], `${what}: and then it goes`);
        assert.equal(y.id.length, 16);
      }
    }
  }
});

test('that line is made of the commit and the cause, so the lead\'s events keep it; one they did not take is said at the next try; other causes say nothing', async t => {
  // Not stored (his events held it): not counted as said.
  const w = await world(t);
  const { p } = await w.ready();
  w.tellAnswer = 'held';
  await lookSpoiled(w, p, 'dirty-tree');
  await settle();
  assert.deepEqual(w.told.map(l => [l.kind, l.once]), [['open', undefined], ['off', true]], 'offered');
  w.tellAnswer = 'made';
  for (let i = 0; i < 11; i++) { await lookSpoiled(w, p, 'dirty-tree'); await p.run(MIN); }
  await settle();
  const offs = w.told.filter(l => l.kind === 'off');
  assert.deepEqual([offs.length, offs[0].ref === offs[1].ref], [2, true], 'offered again at the next try, under the same ref');
  // A process that starts later makes the same ref, so his events know it (the world's `made`).
  const again = await world(t);
  const { p: q } = await again.ready();
  await lookSpoiled(again, q, 'dirty-tree');
  await settle();
  assert.equal(again.told.find(l => l.kind === 'off').ref, offs[0].ref, 'the same yes, cause and commit');
  // The next commit, called off for the same cause, is another line.
  again.land(C);
  for (let i = 0; i < 14; i++) { let k = 0; again.why = () => (++k === 2 ? 'dirty-tree' : null); await q.loop.pass(); again.why = null; await q.run(MIN); }
  await settle();
  const two = again.told.filter(l => l.kind === 'off');
  assert.deepEqual([two.map(l => [l.why, l.to]), two[0].ref === two[1].ref, again.runs], [[['dirty-tree', B], ['dirty-tree', C]], false, []]);
  // Called off as it is begun for a commit that is not pushed, or for launchd's record: no line.
  for (const spoil of [(x, n) => (n === 2 ? 'not-pushed' : null), (x, n) => { if (n === 2) x.pid = 1; return null; }]) {
    const n = await world(t);
    const { p: r } = await n.ready();
    let reads = 0;
    n.why = () => spoil(n, ++reads);
    await r.loop.pass();
    await settle();
    assert.deepEqual([n.runs, n.kinds()], [[], ['open-day']]);
    assert.ok(n.logs.some(l => /by the day's yes was not begun \(409: /.test(l)), 'the log names the day\'s yes');
  }
});

test('a look counts only once the commit is pushed: one made minutes ago and pushed a moment ago waits its two looks from the push', async t => {
  const w = await world(t);
  const p = await w.start();
  await p.turnOn();
  w.why = 'not-pushed';
  w.land(B);
  await p.looks(6);
  assert.deepEqual([w.runs, p.card()], [[], null], 'committed and not pushed: no card, and nothing goes');
  w.why = null; // pushed
  await p.looks(1);
  assert.deepEqual([w.runs, p.card().timed], [[], true], 'the first look that finds it pushed is one look');
  await p.looks(1);
  assert.deepEqual(w.runs, [B], 'the second is the quiet moment');
  // With a card open already: a new commit on top, not pushed yet, starts the count again.
  const n = await world(t);
  const { p: q } = await n.ready();
  n.hold = 'card-open';
  await q.looks(3);
  n.hold = null; n.why = 'not-pushed'; n.land(C);
  await q.looks(4);
  assert.deepEqual(n.runs, []);
  n.why = null;
  await q.looks(1);
  assert.deepEqual(n.runs, [], 'one look since the push');
  await q.looks(1);
  assert.deepEqual(n.runs, [C]);
  // The night's yes counts the same way.
  const e = await world(t, { at: at(23, 18, 0), withDay: false });
  const a = await e.start();
  await a.allow();
  e.why = 'dirty-tree'; e.land(B);
  await a.looks(5);
  e.why = null;
  await a.looks(1);
  assert.deepEqual(e.runs, []);
  await a.looks(1);
  assert.deepEqual(e.runs, [B]);
});

test('a wait by day for a lead who can\'t be told is no night\'s: once he turned the day off, the card is pushed as ever', async t => {
  const w = await world(t, { at: at(22, 20, 0) });
  const p = await w.start();
  await p.allow();
  await p.turnOn();
  w.clock.t = at(23, 15, 0); // the night's yes ended by time hours ago, with nothing due
  await p.looks(1);
  assert.equal(p.yes.current().ended.why, 'time');
  w.hold = 'no-channel';
  w.land(B);
  await p.looks(30);
  assert.deepEqual([w.runs, w.pushes], [[], []]);
  await p.day.stop({ id: p.day.current().id });
  await settle();
  await p.looks(2);
  assert.deepEqual(w.pushes, [[restartPush(1), 'default']]);
});

test('the push that an update has waited is the card\'s own only when it names the card\'s button', async t => {
  for (const [hold, pushes] of [['card-open', [heldPush, restartPush]], ['no-channel', [deafPush]]]) {
    const w = await world(t);
    const { p } = await w.ready();
    const since = w.clock.t;
    w.hold = hold;
    await p.looks(65);
    await p.day.stop({ id: p.day.current().id });
    await settle();
    await p.looks(2);
    assert.deepEqual(w.pushes.map(([m]) => m), pushes.map(f => (f === restartPush ? f(1) : f(since, WHY_WORDS[hold]))), hold);
  }
});

test('a push by day that reached nobody is tried again the next day, once a day until one is sent', async t => {
  for (const [hold, push] of [['card-open', heldPush], ['no-channel', deafPush]]) {
    const w = await world(t);
    const { p } = await w.ready();
    const since = w.clock.t, said = when => push(since, WHY_WORDS[hold], when);
    w.hold = hold;
    w.pushed = async () => ({ sent: false });
    await p.looks(61);
    assert.deepEqual(w.pushes.map(([m]) => m), [said(since)], hold);
    const until = async when => { w.clock.t = when - MIN; await p.looks(1); };
    await p.looks(180);
    await until(at(23, 22, 59));
    await p.looks(3);
    assert.equal(w.pushes.length, 1, `${hold}: not that day`);
    await until(at(24, 6, 59));
    assert.equal(w.pushes.length, 1, `${hold}: nothing before 7 AM`);
    await p.looks(1); // 6:59
    await p.looks(1); // 7:00
    assert.deepEqual(w.pushes.slice(1).map(([m]) => m), [said(at(24, 7, 0))], `${hold}: at the first look of the next day`);
    await p.looks(180);
    assert.equal(w.pushes.length, 2, `${hold}: and once that day`);
    w.pushed = null;
    await until(at(25, 7, 0));
    await p.looks(1);
    assert.deepEqual(w.pushes.slice(2).map(([m]) => m), [said(at(25, 7, 0))], `${hold}: this one is sent`);
    await p.looks(60);
    await until(at(26, 7, 0));
    await p.looks(60);
    assert.deepEqual([w.pushes.length, w.runs], [3, []], `${hold}: so no more`);
  }
});

test('an update that waits is said: on the day\'s line since when and for what, to the lead once after 15 minutes, to him once after an hour', async t => {
  assert.deepEqual([HELD_LEAD_MS, HELD_OWNER_MS], [15 * MIN, HOUR]);
  const w = await world(t);
  const { p } = await w.ready();
  const since = w.clock.t;
  assert.equal(p.dayLine().held, null, 'its two looks are a matter of a minute: nothing to say');
  w.hold = 'card-open';
  await p.looks(1);
  assert.deepEqual(p.dayLine().held, { since, why: WHY_WORDS['card-open'], off: false }, 'since the first look at which it could have gone in');
  await p.looks(14);
  assert.deepEqual([w.kinds(), w.pushes], [['open-day'], []], 'under 15 minutes nobody is told');
  await p.looks(1);
  assert.deepEqual(w.kinds(), ['open-day', 'held-day']);
  const line = w.told.at(-1);
  assert.deepEqual([line.why, line.tappedAt, line.at, line.from, line.to, line.timed, line.day], ['card-open', since, since + 15 * MIN, A, B, true, true]);
  assert.equal(restartText(line, w.clock.t), "JarvisOS update: an update (from a1a1a1a to b2b2b2b) has waited since 12:10 to go in by the owner's standing yes for the day: an approval card is open, and the update would take its Allow away. Nothing went down, and the server still runs commit a1a1a1a. This is said once while it waits; the update's card, and by day the line at the top of the Overview, say what it waits for now. The owner gets one push if it has waited an hour, outside the quiet hours.");
  await p.looks(44);
  assert.deepEqual(w.pushes, [], 'under an hour he is not');
  w.hold = 'no-channel'; // what it waits for now is what is said
  await p.looks(1);
  assert.deepEqual(w.pushes, [[deafPush(since, WHY_WORDS['no-channel']), 'default']]);
  assert.match(w.pushes[0][0], /^A JarvisOS update has waited since 12:10 PM to go in by itself: Jarvis is not connected, so he would not hear of the update\. JarvisOS runs on the version from before; the update's card in Needs you has Update now\.$/, 'and not that Jarvis is told as well');
  assert.doesNotMatch(w.pushes[0][0], /restart/i);
  const asks = w.asks;
  await p.looks(150);
  assert.deepEqual([w.kinds(), w.pushes.length, w.runs], [['open-day', 'held-day'], 1, []], 'each once, however long it lasts');
  assert.equal(w.asks, asks, 'and his events are not asked again at each look');
  assert.deepEqual(p.dayLine().held, { since, why: WHY_WORDS['no-channel'], off: false });
  assert.equal(p.card().timedWaits, WHY_WORDS['no-channel'], 'the card says the same');
  // Over: it goes in, and nothing waits any more.
  w.hold = null;
  await p.looks(1);
  assert.deepEqual(w.runs, [B]);
  const q = await w.start();
  await settle();
  assert.equal(q.dayLine().held, null);
  // The next one that waits is a new wait: said once again.
  w.land(C);
  w.hold = 'drill';
  await q.looks(62);
  assert.deepEqual([w.kinds().filter(k => k === 'held-day').length, w.pushes.length], [2, 2]);
});

test('a checkout that git can\'t read while an update is known to be due is a wait like any other, and is told', async t => {
  const unreadable = () => { throw new Error('x'); };
  const w = await world(t);
  const { p } = await w.ready();
  const since = w.clock.t;
  w.why = unreadable;
  await p.looks(1);
  assert.deepEqual([w.runs, p.dayLine().held], [[], { since, why: "the Mac mini's copy could not be read", off: false }], 'on the day\'s line from the first look');
  assert.equal(TIMED_WAITS['git-unreadable'], "the Mac mini's copy could not be read");
  await p.looks(14);
  assert.deepEqual([w.kinds(), w.pushes], [['open-day'], []]);
  await p.looks(1);
  const line = w.told.at(-1);
  assert.deepEqual([w.kinds(), line.why, line.tappedAt, line.from, line.to], [['open-day', 'held-day'], 'git-unreadable', since, A, B]);
  assert.match(restartText(line, w.clock.t), /has waited since 12:10 to go in by the owner's standing yes for the day: the checkout could not be read at the last try\. Nothing went down/);
  await p.looks(45);
  assert.deepEqual(w.pushes, [[heldPush(since, "the Mac mini's copy could not be read"), 'default']], 'and to him after the hour');
  await p.looks(30);
  assert.deepEqual([w.kinds().length, w.pushes.length, w.runs], [2, 1, []], 'each once');
  // Readable again: it goes in after its two looks, as ever.
  w.why = null;
  await p.looks(3);
  assert.deepEqual(w.runs, [B]);
  // What changed can't be read for a commit that came on top: the same wait, for that commit.
  const c = await world(t);
  const { p: q } = await c.ready();
  c.land(C);
  c.changes = new Proxy({}, { get: unreadable });
  await q.looks(16);
  assert.deepEqual([c.runs, q.dayLine().held?.why, c.told.at(-1).kind, c.told.at(-1).why, c.told.at(-1).to], [[], "the Mac mini's copy could not be read", 'held', 'git-unreadable', C]);
  // Nothing known to be due: an unreadable checkout says nothing, as before, whatever landed meanwhile.
  const n = await world(t);
  const a = await n.start();
  await a.turnOn();
  n.why = unreadable;
  n.land(B);
  await a.looks(70);
  assert.deepEqual([n.kinds(), n.pushes, a.dayLine().held, a.card()], [['open-day'], [], null, null]);
  const m = await world(t);
  const b = await m.start();
  await b.turnOn();
  m.land(B);
  m.changes = new Proxy({}, { get: unreadable });
  await b.looks(70);
  assert.deepEqual([m.kinds(), m.pushes, b.dayLine().held, b.card()], [['open-day'], [], null, null]);
  // With no yes that counts it is no wait of a yes's: the card waits for his tap, and nobody is told.
  const o = await world(t, { withDay: false });
  const d = await o.start();
  o.land(B);
  await d.looks(2);
  assert.notEqual(d.card(), null);
  o.why = unreadable;
  await d.looks(70);
  assert.deepEqual([o.told, o.pushes.filter(([x]) => /waited/.test(x))], [[], []]);
  // The card was open before the yes counted, and the checkout is unreadable when it begins to:
  // the card is what is known to be due, and the wait begins with the yes.
  const g = await world(t);
  const f = await g.start();
  g.land(B);
  await f.looks(2);
  assert.notEqual(f.card(), null);
  g.why = unreadable;
  await f.looks(30);
  assert.deepEqual([g.told, g.pushes.filter(([x]) => /waited/.test(x))], [[], []]);
  await f.turnOn();
  const began = g.clock.t;
  await f.looks(16);
  assert.deepEqual([g.runs, f.dayLine().held, g.told.at(-1).kind, g.told.at(-1).why, g.told.at(-1).tappedAt], [[], { since: began, why: "the Mac mini's copy could not be read", off: false }, 'held', 'git-unreadable', began]);
  // His Not now parks the commit: nothing waits for it, readable or not.
  const k = await world(t);
  const { p: e } = await k.ready();
  assert.equal((await e.loop.decline(e.card().id, 'iPhone')).status, 200);
  k.why = unreadable;
  await e.looks(70);
  assert.deepEqual([k.kinds(), k.pushes, e.dayLine().held], [['open-day'], [], null]);
});

test('the line that an update waits is offered until the lead\'s events take it, under one ref for one wait', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  w.hold = 'card-open';
  w.tellAnswer = 'held'; // his events are past their cap
  await p.looks(18);
  const offered = w.told.filter(l => l.kind === 'held');
  assert.ok(offered.length >= 2, 'at each look, while they do not take it');
  assert.equal(new Set(offered.map(l => l.ref)).size, 1);
  assert.equal(new Set(offered.map(l => l.tappedAt)).size, 1, 'since the same moment');
  w.tellAnswer = 'made';
  await p.looks(5);
  assert.equal(w.told.filter(l => l.kind === 'held').length, offered.length + 1, 'taken once, and no more');
  // A wait that ended and one that begins later are two: another ref.
  w.hold = null;
  await p.looks(1);
  assert.deepEqual(w.runs, [B]);
  const q = await w.start();
  await settle();
  w.land(C);
  w.hold = 'drill';
  await q.looks(20);
  const refs = new Set(w.told.filter(l => l.kind === 'held').map(l => l.ref));
  assert.equal(refs.size, 2);
});

test('it waits with no card too: a checkout that is not fit when the update lands is said the same way', async t => {
  const w = await world(t);
  const p = await w.start();
  await p.turnOn();
  w.why = 'dirty-tree';
  w.land(B);
  await p.looks(1);
  assert.deepEqual([p.card(), p.dayLine().held], [null, { since: NOON, why: timedWaitsWords('dirty-tree'), off: false }]);
  await p.looks(15);
  assert.deepEqual([w.kinds(), w.told.at(-1).why], [['open-day', 'held-day'], 'dirty-tree']);
  assert.match(restartText(w.told.at(-1), w.clock.t), /: the checkout has changes that are not committed\. Nothing went down/);
  await p.looks(45);
  assert.deepEqual(w.pushes, [[heldPush(NOON, "the Mac mini's copy has changes that are not finished"), 'default']]);
  // A wait that has no words (a commit landing at every look: "soon") is said to nobody, however long.
  const m = await world(t);
  const o = await m.start();
  await o.turnOn();
  for (let i = 0; i < 75; i++) { m.land(i.toString(16).padStart(40, '7')); await o.looks(1); }
  assert.deepEqual([m.kinds(), m.pushes, m.runs, o.dayLine().held], [['open-day'], [], [], null]);
  // Not now parks it: his own word, so nothing waits for a yes.
  const n = await world(t);
  const { p: q } = await n.ready();
  n.hold = 'card-open';
  await q.looks(3);
  assert.notEqual(q.dayLine().held, null);
  assert.equal((await q.loop.decline(q.card().id, 'iPhone')).status, 200);
  await q.looks(70);
  assert.deepEqual([q.dayLine().held, n.kinds(), n.pushes], [null, ['open-day'], []]);
  // Turned off: no yes, so no wait of its own.
  const e = await world(t);
  const { p: r, y } = await e.ready();
  e.hold = 'card-open';
  await r.looks(3);
  await r.day.stop({ id: y.id });
  await r.looks(70);
  assert.deepEqual([r.dayLine(), e.kinds().includes('held-day'), e.pushes.filter(x => /has waited/.test(x[0]))], [null, false, []]);
  // And what waits under a yes given after that is a new wait: from then, and said again.
  const f = await world(t);
  const { p: s, y: first } = await f.ready();
  f.hold = 'card-open';
  await s.looks(20);
  await s.day.stop({ id: first.id });
  await s.looks(2);
  const again = f.clock.t;
  await s.turnOn();
  await s.looks(20);
  const said = f.told.filter(l => l.kind === 'held');
  assert.deepEqual([said.length, said[0].ref === said[1].ref, said[0].tappedAt, said[1].tappedAt], [2, false, NOON, again]);
});

test('no push at night: a wait that turns an hour old after 11 PM is pushed once the day is back, and the lead is not told twice', async t => {
  const w = await world(t, { at: at(23, 22, 10) });
  const { p } = await w.ready();
  w.hold = 'card-open';
  await p.looks(20);
  assert.deepEqual(w.kinds(), ['open-day', 'held-day'], 'the lead at any hour');
  await p.looks(95); // to 12:05 AM
  assert.deepEqual(w.pushes, [], 'an hour old at 11:10 PM: the quiet hours');
  assert.equal(p.dayLine().held, null, 'out of its hours nothing waits for it');
  w.clock.t = at(24, 6, 58);
  await p.looks(1);
  assert.equal(p.dayLine().held, null);
  await p.looks(1);
  assert.deepEqual(w.pushes, [], 'nothing before 7 AM');
  await p.looks(1); // 7:00 AM
  // It lasted the night: the line and the push say when it really began, and which day that was.
  const since = at(23, 22, 10);
  assert.deepEqual(p.dayLine().held, { since, why: WHY_WORDS['card-open'], off: false }, 'since it began, not since the hours came back');
  assert.deepEqual(w.pushes, [[heldPush(since, WHY_WORDS['card-open'], at(24, 7, 0)), 'default']], 'in the morning, at the first look of its hours');
  assert.match(w.pushes[0][0], /^A JarvisOS update has waited since 10:10 PM yesterday to go in by itself: /);
  await p.looks(90);
  assert.equal(w.pushes.length, 1, 'once');
  assert.equal(w.kinds().filter(k => k === 'held-day').length, 1, 'the same wait: the lead has it');
  // The day is said only when it is not today's, and by its name when it is older than yesterday.
  assert.match(heldPush(at(23, 9, 5), 'x', at(23, 10, 5)), /since 9:05 AM to go in/);
  assert.match(heldPush(at(23, 9, 5), 'x'), /since 9:05 AM to go in/);
  assert.match(heldPush(at(23, 23, 59), 'x', at(24, 0, 1)), /since 11:59 PM yesterday to go in/);
  assert.match(heldPush(at(21, 9, 5), 'x', at(23, 10, 5)), /since 9:05 AM on Monday to go in/);
  assert.match(heldPush(at(17, 9, 5), 'x', at(23, 10, 5)), /since 9:05 AM on Thursday to go in/);
  assert.match(heldPush(at(16, 9, 5), 'x', at(23, 10, 5)), /since 9:05 AM on December 16 to go in/, 'a week back the weekday would be the wrong one');
  assert.match(heldPush(at(24, 9, 5), 'x', at(23, 10, 5)), /since 9:05 AM to go in/, 'a clock put back names no day');
  // By the night's yes nobody is pushed at any hour; the lead is told the same.
  const n = await world(t, { at: at(23, 18, 0), withDay: false });
  const a = await n.start();
  await a.allow();
  n.land(B);
  n.hold = 'card-open';
  await a.looks(200);
  assert.deepEqual([n.kinds(), n.pushes, a.night().waits], [['open', 'held'], [], null]);
  assert.match(restartText(n.told.at(-1), n.clock.t), /to go in by the owner's timed yes: .+ say what it waits for now\.$/);
});

test('after a try that was called off, the day\'s line says what called it off until the next one', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  await lookSpoiled(w, p, 'dirty-tree');
  await p.run(MIN);
  await p.looks(1);
  assert.deepEqual(p.dayLine().held, { since: NOON, why: "the Mac mini's copy has changes that are not finished", off: true });
  // Only for those ten minutes: later, what it waits for is what holds it then.
  w.why = 'not-pushed';
  await p.looks(11);
  assert.deepEqual(p.dayLine().held, { since: NOON, why: timedWaitsWords('not-pushed'), off: false });
  w.why = null;
  await p.looks(1);
  assert.equal(p.dayLine().held, null, 'the first of its two quiet looks again: a minute, and nothing to say');
  await p.looks(1);
  assert.deepEqual(w.runs, [B]);
});

test('turning it on while an update is on its way is refused: from the moment a tap takes the card, and while the server that came back is checked', async t => {
  const w = await world(t);
  const p = await w.start();
  w.land(B);
  await p.loop.pass();
  const seen = [];
  // The tap has taken the card and reads the checkout; its line is not written yet.
  w.why = () => { seen.push([p.card().state, p.loop.dayMay()]); return null; };
  assert.equal(p.loop.dayMay(), null);
  assert.equal((await p.loop.approve(p.card().id, RESTART, 'iPhone', B.slice(0, 7))).status, 202);
  assert.deepEqual(seen, [['acting', 'going']], 'a yes given then would not be in its line');
  w.why = null;
  assert.equal(p.loop.dayMay(), 'going');
  await p.run(MIN - 1);
  // The new process, while its first pass runs: not "not set up".
  w.start({ firstPass: new Promise(() => {}) });
  await settle();
  assert.equal(w.last.loop.dayMay(), 'going');
  const no = await w.last.day.row.set('on', { device: PHONE });
  assert.deepEqual([no.ok, no.status, no.error], [false, 409, DAY_WORDS.going]);
  // Checked: now he may.
  const q = await w.start();
  await settle();
  assert.equal(q.loop.dayMay(), null);
});

test('one yes over while the other still lets updates in: the lead\'s line and the owner\'s push say so, and neither says that they wait now', async t => {
  // The day's ends at 6 PM with the night's on, from the same evening on: its file was changed.
  const w = await world(t, { at: at(23, 17, 30) });
  const p = await w.start();
  const y = await p.turnOn();
  const n = await p.allow();
  await p.day.end('file');
  await settle();
  const end = p.day.current().ended.at;
  assert.deepEqual(w.told.at(-1), { kind: 'shut', at: end, why: 'file', ref: y.id, day: true, night: n.until });
  await p.looks(1);
  assert.deepEqual(w.pushes, [[dayStoppedPush('file', n.until), 'default']]);
  assert.equal(w.pushes[0][0], "Updates no longer go in by themselves by day: the Mac's note of it was gone or changed. Until 7:00 AM they still do, as you let them in for the night; after that they wait for your tap. Back on is on the line at the top of the Overview, with Face ID.");
  // The night's ends with the day's on: at its own time, every morning, and by his tap.
  for (const why of ['time', 'owner']) {
    const m = await world(t, { at: at(23, 17, 30) });
    const q = await m.start();
    await q.turnOn();
    const z = await q.allow();
    if (why === 'time') { m.clock.t = at(24, 7, 0, 30); await q.looks(1); } else await q.yes.end(why);
    await settle();
    const l = m.told.at(-1);
    assert.deepEqual([l.kind, l.why, l.ref, l.byDay, 'night' in l], ['shut', why, z.id, true, false]);
    assert.match(restartText(l, m.clock.t), /they are no longer let in for the night: .*\. By day, from 7 AM to 11 PM, they still go in by themselves, by the owner's standing yes; outside those hours they wait for his tap\.$/);
  }
  // Trouble ends both, and then neither line names the other: updates do wait.
  const b = await world(t, { at: at(23, 17, 30) });
  const r = await b.start();
  await r.turnOn();
  await r.allow();
  await Promise.all([r.yes.end('clock'), r.day.end('clock')]);
  await settle();
  const ends = b.told.filter(l => l.kind === 'shut');
  assert.deepEqual([ends.length, ends.some(l => 'night' in l || 'byDay' in l)], [2, false]);
  for (const l of ends) assert.match(restartText(l, b.clock.t), /wait for the owner's tap again/);
});

test('a stop that no update is behind says what it was, and he gets one push of it: a fire drill\'s return and the Mac starting in their own calm words', async t => {
  for (const [was, why] of [['drill', 'drill'], ['reboot', 'reboot'], ['start', 'start'], ['throws', 'start'], ['trouble', 'start'], [undefined, 'start']]) {
    const w = await world(t);
    const p = await w.start();
    const y = await p.turnOn();
    w.startWas = was;
    w.clock.t += 5 * MIN;
    const q = await w.start();
    await settle();
    assert.deepEqual([q.day.look(), q.dayLine().ended], ['off', { at: w.clock.t, why }], String(was));
    assert.deepEqual(w.told.at(-1), { kind: 'shut', at: w.clock.t, why, ref: y.id, day: true });
    assert.deepEqual(w.pushes, []);
    await q.looks(1);
    assert.deepEqual(w.pushes, [[dayStoppedPush(why), 'default']], String(was));
    await q.looks(5);
    w.clock.t += MIN;
    const r = await w.start();
    await settle();
    await r.looks(3);
    assert.equal(w.pushes.length, 1, 'once: not at each look, and not by a later process');
  }
  // The Mac starting is calm only for launchd's first run of the job: a later run came after
  // starts that failed, and one launchd can't vouch for is not known to be the first.
  for (const [what, set, why] of [
    ['its first run', w => { w.launchdRuns = 1; }, 'reboot'],
    ['its second run', w => { w.launchdRuns = 2; }, 'start'],
    ['its fifth', w => { w.launchdRuns = 5; }, 'start'],
    ['no count of runs', w => { w.print = () => `\tstate = running\n\tpid = ${w.pid}\n`; }, 'start'],
    ['a count that is none', w => { w.print = () => `\truns = many\n\tpid = ${w.pid}\n`; }, 'start'],
    ['launchd not answering', w => { w.print = () => { throw new Error('none'); }; }, 'start'],
    ['another process under that name', w => { w.print = () => `\truns = 1\n\tpid = ${w.pid + 1}\n`; }, 'start']
  ]) {
    const w = await world(t);
    const p = await w.start();
    const y = await p.turnOn();
    w.startWas = 'reboot';
    set(w);
    w.clock.t += 5 * MIN;
    const q = await w.start();
    await settle();
    assert.deepEqual([q.day.look(), q.dayLine().ended], ['off', { at: w.clock.t, why }], what);
    assert.deepEqual(w.told.at(-1), { kind: 'shut', at: w.clock.t, why, ref: y.id, day: true }, what);
    await q.looks(1);
    assert.deepEqual(w.pushes, [[dayStoppedPush(why), 'default']], what);
  }
  // Both yeses on: while launchd is still asked, nothing is said yet of the night's, which would
  // say that updates still go in by day. Once it has answered, both are said at once.
  {
    const w = await world(t, { at: at(22, 20) });
    const p = await w.start();
    const y = await p.turnOn(), n = await p.allow();
    await settle();
    w.startWas = 'reboot';
    let answer;
    w.print = () => new Promise(ok => { answer = ok; });
    w.clock.t += 5 * MIN;
    const before = w.told.length, starting = w.start();
    await settle();
    assert.deepEqual([typeof answer, w.last.yes.look(), w.told.length], ['function', 'off', before], 'over, and not yet said');
    w.print = null;
    answer(`\truns = 1\n\tpid = ${w.pid}\n`);
    await starting;
    await settle();
    assert.deepEqual(w.told.slice(before).map(l => [l.ref, l.kind, l.why, 'byDay' in l, 'night' in l]), [[n.id, 'shut', 'trouble', false, false], [y.id, 'shut', 'reboot', false, false]]);
  }
  // A fire drill's return and a plain start are said as they were, whatever launchd counts.
  for (const was of ['drill', 'start']) {
    const w = await world(t);
    const p = await w.start();
    await p.turnOn();
    w.startWas = was;
    w.launchdRuns = 4;
    const q = await w.start();
    await settle();
    assert.equal(q.dayLine().ended.why, was);
  }
  assert.equal(dayStoppedPush('drill'), 'Updates no longer go in by themselves by day: the fire drill took JarvisOS down and brought it back, and every start like that turns this off. They wait for your tap, as before. Back on is on the line at the top of the Overview, with Face ID.');
  assert.match(dayStoppedPush('reboot'), /: the Mac mini started up again, and every start like that turns this off\. /);
  assert.match(dayStoppedPush('start'), /: JarvisOS stopped and started again with no update under way\. /);
  for (const why of Object.keys(DAY_END_WHY)) assert.doesNotMatch(dayStoppedPush(why) ?? '', /restart/i, why);
  for (const why of ['time', 'toString', '__proto__', undefined, null, 7]) assert.equal(dayStoppedPush(why), null, String(why));
  // The night's yes beside it ends as it always did: trouble.
  const b = await world(t, { at: at(23, 18, 0) });
  const c = await b.start();
  await c.turnOn();
  await c.allow();
  b.startWas = 'drill';
  b.clock.t += MIN;
  const d = await b.start();
  await settle();
  assert.deepEqual([d.yes.current().ended.why, d.day.current().ended.why], ['trouble', 'drill']);
  // At night it waits for the morning; his own Leave off in between takes it back.
  for (const leaves of [false, true]) {
    const n = await world(t, { at: at(23, 23, 30) });
    const e = await n.start();
    const y = await e.turnOn();
    n.clock.t += MIN;
    const f = await n.start();
    await settle();
    await f.looks(5);
    assert.deepEqual(n.pushes, [], 'not in the quiet hours');
    if (leaves) await f.day.stop({ id: y.id });
    n.clock.t = at(24, 7, 0);
    await f.looks(2);
    assert.deepEqual(n.pushes, leaves ? [] : [[dayStoppedPush('start'), 'default']]);
  }
  // His own tap, and an update's trouble (which has its page): no push of this kind.
  const o = await world(t);
  const { p: g, y: mine } = await o.ready();
  await g.day.stop({ id: mine.id });
  await g.looks(3);
  assert.deepEqual(o.pushes.filter(x => /no longer go in by themselves/.test(x[0])), []);
  const tr = await world(t);
  const { p: h } = await tr.ready();
  await h.looks();
  tr.head = D;
  const i = await tr.start();
  await settle();
  await i.looks(3);
  assert.deepEqual([i.dayLine().ended.why, tr.pushes.map(x => x[0])], ['trouble', [RESTART_PAGE]]);
});

test('"went in today" counts what went in by itself today, also under the yes before a Back on', async t => {
  const w = await world(t);
  const { p, y } = await w.ready();
  await p.looks();
  const q = await w.start();
  await settle();
  assert.equal(q.dayLine().went.length, 1);
  await q.day.stop({ id: y.id });
  const again = await q.turnOn();
  assert.notEqual(again.id, y.id);
  assert.deepEqual(q.dayLine().went.map(x => x.to), [B.slice(0, 7)], 'a new yes, the same day');
  w.clock.t = at(24, 9, 0);
  assert.deepEqual(q.dayLine().went, [], 'yesterday\'s are not today\'s');
});

// ---- the night's yes, where the brief asked for the same (12-25) ----

test('the night\'s yes waits for the same two: what is attached and not sent, and an answer inside its Undo', async t => {
  for (const hold of ['upload', 'undo', 'throws', 'valueOf', undefined]) {
    const w = await world(t, { at: at(23, 18, 0), withDay: false });
    const p = await w.start();
    await p.allow();
    await settle();
    w.land(B);
    await p.loop.pass();
    w.dayHold = hold;
    await p.looks(4);
    assert.deepEqual([w.runs, p.lines()], [[], []], String(hold));
    assert.equal(p.card().timedWaits, WHY_WORDS[hold === 'upload' || hold === 'undo' ? hold : 'not-known'], String(hold));
    assert.equal(p.card().canAct, true, 'Update now still puts it in');
    w.dayHold = null;
    await p.looks(2);
    assert.deepEqual(w.runs, [B], String(hold));
  }
  // At the last moment too: called off, and tried again.
  const w = await world(t, { at: at(23, 18, 0), withDay: false });
  const p = await w.start();
  await p.allow();
  await settle();
  w.land(B);
  await p.looks(1);
  await p.loop.pass();
  assert.equal(p.card().state, 'restarting');
  w.dayHold = 'undo';
  await p.run(MIN);
  await settle();
  assert.deepEqual([w.runs, p.outcomes().at(-1)], [[], ['cleared', 'undo']]);
});

test('the night\'s yes has the witness too: a file put there during a night is not taken through an update, and one from before has none', async t => {
  const night = (w, x = {}) => writeFile(w.path, `${JSON.stringify({ v: 2, id: 'c'.repeat(16), device: PHONE, at: w.clock.t - MIN, until: endOf(w.clock.t), ended: null, going: null, ...x })}\n`, { mode: 0o600 });
  // While the server runs: this process never took it.
  const w = await world(t, { at: at(23, 18, 0), withDay: false });
  const p = await w.start();
  await night(w);
  w.land(B);
  await p.looks(4);
  assert.deepEqual([w.runs, p.night(), p.yes.look()], [[], null, 'off']);
  // He taps Update now. Before 12-25 the next process took the file, since a line was open.
  assert.equal((await p.loop.approve(p.card().id, RESTART, 'iPhone', B.slice(0, 7))).status, 202);
  await p.run(MIN - 1);
  assert.deepEqual(w.runs, [B]);
  const q = await w.start();
  await settle();
  assert.deepEqual([q.outcomes().at(-1), q.yes.look(), q.yes.current().ended.why], [['healed', 'restarted'], 'off', 'file']);
  assert.equal(w.logs.filter(l => /the yes on file is not the one this server had when its update began/.test(l)).length, 1);
  w.land(C);
  await q.looks(5);
  assert.deepEqual([w.runs, q.card().timed], [[B], false], 'nothing goes in by itself');
  // The one he gave goes through a tapped update and one by itself, with its witness each time.
  const n = await world(t, { at: at(23, 18, 0), withDay: false });
  const a = await n.start();
  const y = await a.allow();
  n.land(B);
  await a.looks(2);
  assert.deepEqual(n.runs, [B]);
  const line = a.lines().at(-1);
  assert.deepEqual(JSON.parse(await readFile(n.path, 'utf8')).going, { ref: line.ref, at: line.at, taken: false });
  const b = await n.start();
  await settle();
  assert.deepEqual([b.yes.look(), b.yes.current().id, JSON.parse(await readFile(n.path, 'utf8')).going], ['on', y.id, null]);
  // Given with Face ID in the seconds between a tap on Update now and the server going down: it
  // gets that update's witness, and is on afterwards, as it always was.
  const g = await world(t, { at: at(23, 18, 0), withDay: false });
  const c = await g.start();
  g.land(B);
  await c.loop.pass();
  assert.equal((await c.loop.approve(c.card().id, RESTART, 'iPhone', B.slice(0, 7))).status, 202);
  const late = await c.allow();
  await settle();
  const began = c.lines().at(-1);
  assert.deepEqual(JSON.parse(await readFile(g.path, 'utf8')).going, { ref: began.ref, at: began.at, taken: false });
  await c.run(MIN - 1);
  assert.deepEqual(g.runs, [B]);
  const d = await g.start();
  await settle();
  assert.deepEqual([d.yes.look(), d.yes.current().id, d.outcomes().at(-1)], ['on', late.id, ['healed', 'restarted']]);
  // One written before there was a witness (v 1): a yes with none, so the first update ends it, in words.
  const o = await world(t, { at: at(23, 18, 0), withDay: false });
  await (await o.start()).ledger.append(tappedLine(o, A, { from: A }));
  await writeFile(o.path, `${JSON.stringify({ v: 1, id: 'c'.repeat(16), device: PHONE, at: o.clock.t - MIN, until: endOf(o.clock.t), ended: null })}\n`, { mode: 0o600 });
  const e = await o.start();
  await settle();
  assert.deepEqual([e.yes.look(), e.yes.current().ended.why], ['off', 'file']);
});

// ---- what the lead reads of it (lib/restart-text.mjs) ----

test('the lead\'s lines by day: fixed words that say the hours and what to do, approve nothing, and count only for the plain true', () => {
  const ref = 'f'.repeat(16), t = NOON + HOUR;
  const open = restartText({ kind: 'open', ref, at: NOON, day: true }, t);
  assert.match(open, /^JarvisOS updates: at \d\d:\d\d the owner turned on, with Face ID, updates that go in by themselves by day, with no tap on each: from 7 AM to 11 PM every day, until he turns it off or the first trouble stops it\. /);
  assert.match(open, / So land only server code whose start you have rehearsed; land nothing in this repo between a line that says the server goes down and the line that says it is back; and start the server by no command of your own while this is on, at any hour, since a start that no update of the card or of this kind explains turns it off until the owner turns it back on\. /);
  assert.match(open, / Outside those hours an update waits for the owner's tap, unless he lets updates in for the night\. On each line that says the server goes down by this yes, wait until its "by" time and look for the line that says it is back\. /);
  assert.match(open, / It approves no commit, push or landing: the usual rules stand\.$/);
  assert.deepEqual(checkRestart({ kind: 'open', ref, at: NOON, day: true }, t), { kind: 'open', ref, at: NOON, day: true, from: null, to: null });
  for (const why of Object.keys(DAY_END_WHY)) {
    const shut = restartText({ kind: 'shut', ref, at: NOON, day: true, why }, t);
    // A drill's or the Mac's own start is said as what is meant to be; and whatever is not his
    // tap or an update's trouble (which has its own page) says that he gets one push of it.
    const calm = why === 'drill' || why === 'reboot' ? ' That is as it is meant to be: every start of the server that no update explains turns it off.' : '';
    // For an update that did not stay up at first the push waits for that update's check, and is left to the update's own page when it needs a look.
    const pushed = why === 'owner' || why === 'trouble' ? '' : why === 'unsteady' ? ' Once that update is checked, the owner is sent one push that says so, outside the quiet hours; if the update then needs a look, the page for that is the word he gets.' : ' The owner is sent one push that says so, outside the quiet hours.';
    assert.equal(shut, `JarvisOS updates: since ${/at (\d\d:\d\d) /.exec(open)[1]} updates no longer go in by themselves by day, and wait for the owner's tap again: ${DAY_END_WHY[why]}.${calm}${pushed} Only the owner turns it back on, with Face ID.`, why);
    assert.equal(dayStoppedPush(why) === null, why === 'owner' || why === 'trouble', `${why}: and that push has words`);
  }
  assert.deepEqual(Object.keys(DAY_END_WHY).sort(), ['clock', 'device', 'drill', 'file', 'heals-off', 'owner', 'reboot', 'start', 'trouble', 'unsaved', 'unsteady']);
  assert.deepEqual(DAY_START_WHY, ['start', 'drill', 'reboot']);
  // With updates let in for the night as well, the line says until when they still go in, and never that they wait now.
  const seven = t + 9 * HOUR, clockOf = /at (\d\d:\d\d) /.exec(restartText({ kind: 'open', ref, at: seven, day: true }, seven))[1];
  for (const why of Object.keys(DAY_END_WHY)) {
    const f = { kind: 'shut', ref, at: NOON, day: true, why }, plain = restartText(f, t);
    const both = restartText({ ...f, night: seven }, t);
    assert.equal(both, plain.replace(", and wait for the owner's tap again: ", ': ').replace(`: ${DAY_END_WHY[why]}.`, `: ${DAY_END_WHY[why]}. Until ${clockOf} they still go in by themselves, as the owner let them in for the night, and only after that wait for his tap.`), why);
    assert.doesNotMatch(both, /wait for the owner's tap again/);
    assert.ok(both.endsWith(' Only the owner turns it back on, with Face ID.'));
    for (const night of [t, t - 1, 'x', null, undefined, NaN, true]) assert.equal(restartText({ ...f, night }, t), plain, String(night));
  }
  assert.ok(!('night' in checkRestart({ kind: 'open', ref, at: NOON, day: true, night: seven }, t)), 'on an end alone');
  // Not the day's: a reason of the night's alone, one off the list, a time that is not yet, a ref that is none.
  for (const bad of [{ why: 'time' }, { why: 'toString' }, { why: undefined }, { at: t + 1 }, { at: 'x' }, { ref: 'x' }]) assert.equal(checkRestart({ kind: 'shut', ref, at: NOON, day: true, why: 'owner', ...bad }, t), null, JSON.stringify(bad));
  // Only the plain true is the day's: anything else on a line with no end is no line at all.
  for (const day of [1, 'true', 'yes', {}, [], null, undefined, false]) assert.equal(checkRestart({ kind: 'open', ref, at: NOON, day }, t), null, String(day));
  // An update's own lines: `day` counts beside `timed` only, so a tapped one never says it.
  const going = { kind: 'going', ref, tappedAt: NOON, at: NOON + 3000, by: NOON + 10 * MIN, from: A, to: B };
  assert.equal(restartText({ ...going, day: true }, t), restartText(going, t));
  assert.equal('day' in checkRestart({ ...going, day: true }, t), false);
  assert.equal('day' in checkRestart({ ...going, timed: true }, t), false, 'the night\'s line has no new field');
  assert.equal(checkRestart({ ...going, timed: true, day: true }, t).day, true);
  for (const day of [1, 'true', {}]) assert.equal(restartText({ ...going, timed: true, day }, t), restartText({ ...going, timed: true }, t), String(day));
  const byDay = restartText({ ...going, timed: true, day: true }, t);
  assert.match(byDay, /by the owner's standing yes for the day and no tap, begun at \d\d:\d\d/);
  assert.match(restartText({ ...going, timed: true }, t), /by the owner's timed yes and no tap, begun at/);
  const off = { kind: 'off', ref, tappedAt: NOON, at: NOON + MIN, from: A, to: B, why: 'yes-over', timed: true };
  assert.match(restartText({ ...off, day: true }, t), /called off at the last moment: the day's hours were over, or the owner had turned it off\. The server never stopped/);
  assert.doesNotMatch(restartText(off, t), /the day's hours/);
  const trouble = { kind: 'trouble', ref, tappedAt: NOON, at: NOON + MIN, from: A, to: B, got: C, why: 'wrong-commit', timed: true };
  assert.match(restartText({ ...trouble, day: true }, t), / Updates by day are stopped until the owner turns them back on: updates wait for a tap\. /);
  assert.match(restartText(trouble, t), / The timed yes is over: updates wait for a tap\. /);
  const all = [open, byDay, restartText({ ...off, day: true }, t), restartText({ ...trouble, day: true }, t), restartText({ kind: 'back', ref, tappedAt: NOON, at: NOON + MIN, from: A, to: B, got: B, timed: true, day: true }, t), ...Object.keys(DAY_END_WHY).map(why => restartText({ kind: 'shut', ref, at: NOON, day: true, why }, t)), ...['upload', 'undo'].map(why => restartText({ ...off, why, day: true }, t))];
  for (const line of all) { assert.equal(typeof line, 'string'); assert.doesNotMatch(line, /restart/i, line); assert.ok(line.length < 1500, String(line.length)); }
});
