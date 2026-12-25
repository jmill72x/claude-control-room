// Loop 3 by the day's yes (lib/heal-restart.mjs with lib/updates-day.mjs;
// docs/readme/updates-go-in-by-themselves-by-day.md): restarts of this server with no tap, from 7 AM
// to 11 PM, while the owner's row in Switches is on. The world is test/helpers/day-world.mjs: a
// fake checkout, launchd, clock and timers, the real yeses, ledger and runner on scratch files.
// Nothing here runs launchctl or touches :8322; every commit, label and device is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { world, settle, tappedLine, at, NOON, MIN, HOUR, A, B, C, D, PHONE } from './helpers/day-world.mjs';
import { RESTART, CLASS, RESTART_PAGE, TIMED_AGAIN_MS, VERIFY_MS, KICK_DELAY_MS, dayHoldOf, timedHoldOf, timedWaitsWords } from '../lib/heal-restart.mjs';
import { RESTARTS_PER_DAY, TIMED_RESTARTS_PER_DAY, WHY_WORDS, withLoopParts } from '../lib/heal.mjs';
import { checkRestart, restartText } from '../lib/restart-text.mjs';
import { DAY_WORDS, DAY_END_WHY } from '../lib/updates-day.mjs';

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
      assert.deepEqual(w.kinds(), when === 'after' ? ['open-day', 'going-day', 'off-day'] : ['open-day'], `${why} ${when}`);
      if (when === 'after') assert.notEqual(restartText(w.told.at(-1), w.clock.t), null, `${why}: words for the lead`);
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
  assert.deepEqual([q.day.look(), q.dayLine().ended.why], ['off', 'trouble']);
  assert.ok(w.logs.some(l => /started by no restart of its own/.test(l)));
  assert.deepEqual(w.pushes, [], 'that start itself pages nobody here');
  // At night too: it stands then, so what happens then counts.
  const n = await world(t, { at: at(23, 23, 30) });
  const a = await n.start();
  await a.turnOn();
  assert.equal(a.day.look(), 'rest');
  const b = await n.start();
  await settle();
  assert.equal(b.dayLine().ended.why, 'trouble');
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
  assert.equal(e.dayLine().ended.why, 'trouble', 'it came back and stopped again before its check was over');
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
  // After 11 PM the night's yes alone counts, and asks nothing of the day's two.
  w.clock.t = at(23, 23, 5);
  w.land(C);
  w.dayHold = 'upload';
  const asked = w.dayHoldAsked;
  await q.looks(3);
  assert.deepEqual(w.runs, [B, C]);
  assert.equal(w.dayHoldAsked, asked, 'not even asked');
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
  assert.deepEqual(Object.keys(p.dayLine()).sort(), ['at', 'ended', 'hours', 'id', 'next', 'on', 'waits', 'went']);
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
    assert.equal(now.w.dayHoldAsked, 0, `${kind}: the day's holds are never asked`);
  }
});

const planted = w => writeFile(w.dayPath, `${JSON.stringify({ v: 1, id: 'c'.repeat(16), device: PHONE, at: w.clock.t - HOUR, ended: null })}\n`, { mode: 0o600 });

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
  assert.deepEqual([n.runs, r.day.look(), r.dayLine().ended.why], [[], 'off', 'trouble']);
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

// ---- what the lead reads of it (lib/restart-text.mjs) ----

test('the lead\'s lines by day: fixed words that say the hours and what to do, approve nothing, and count only for the plain true', () => {
  const ref = 'f'.repeat(16), t = NOON + HOUR;
  const open = restartText({ kind: 'open', ref, at: NOON, day: true }, t);
  assert.match(open, /^JarvisOS updates: at \d\d:\d\d the owner turned on, with Face ID, updates that go in by themselves by day, with no tap on each: from 7 AM to 11 PM every day, until he turns it off or the first trouble stops it\. /);
  assert.match(open, / So land only server code whose start you have rehearsed; land nothing in this repo between a line that says the server goes down and the line that says it is back; and start the server by no command of your own while this is on, at any hour, since a start that no update of the card or of this kind explains stops it as trouble\. /);
  assert.match(open, / Outside those hours an update waits for the owner's tap\. On each line that says the server goes down by this yes, wait until its "by" time and look for the line that says it is back\. /);
  assert.match(open, / It approves no commit, push or landing: the usual rules stand\.$/);
  assert.deepEqual(checkRestart({ kind: 'open', ref, at: NOON, day: true }, t), { kind: 'open', ref, at: NOON, day: true, from: null, to: null });
  for (const why of Object.keys(DAY_END_WHY)) {
    const shut = restartText({ kind: 'shut', ref, at: NOON, day: true, why }, t);
    assert.equal(shut, `JarvisOS updates: since ${/at (\d\d:\d\d) /.exec(open)[1]} updates no longer go in by themselves by day, and wait for the owner's tap again: ${DAY_END_WHY[why]}. Only the owner turns it back on, with Face ID.`, why);
  }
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
