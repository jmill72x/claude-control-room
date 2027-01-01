// Loop 3 by the timed yes (lib/heal-restart.mjs with lib/updates-yes.mjs; NEXT §196): restarts of
// this server with no tap, for one night the owner allowed. A fake checkout, launchd, clock and
// timers; the real yes, ledger and runner on scratch files. A "process" is a new loop over the
// same files. Nothing here runs launchctl or touches :8322; every commit and label is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, chmod, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRestartLoop, RESTART, CLASS, RESTART_PAGE, KICK_DELAY_MS, NO_RESTART_MS, VERIFY_MS, SEND_WAIT_MS, SEND_LOOK_MS, TIMED_LOOKS, TIMED_AGAIN_MS, NIGHT_SHOWN_MS, LANDED_FRESH_MS, TIMED_WAITS, timedHoldOf, timedWaitsWords, deafPush, restartPush, TELL_WAIT_MS } from '../lib/heal-restart.mjs';
import { TAKEN_WAIT_MS, TAKEN_LOOK_MS } from '../lib/restart-line.mjs';
import { createUpdatesYes, endOf, YES_FILE, CLOCK_BACK_MS } from '../lib/updates-yes.mjs';
import { createHealRunner } from '../lib/heal-runner.mjs';
import { createHealLedger } from '../lib/heal-ledger.mjs';
import { createCheckoutReader, upstreamArgs } from '../lib/heal-programs.mjs';
import { readHealConfig, RESTARTS_PER_DAY, TIMED_RESTARTS_PER_DAY, WHY_WORDS, withLoopParts } from '../lib/heal.mjs';
import { checkRestart } from '../lib/restart-text.mjs';
import { EventEmitter } from 'node:events';
import { createRelease, releasePlaces } from '../lib/release-run.mjs';
import { HOLD_WORDS } from '../lib/release-text.mjs';
import { createSentStore } from '../lib/sent-store.mjs';
import { createStarts } from '../lib/starts.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const LABEL = 'com.example.control-room', PID = 4321, PHONE = 'phone-0001';
const A = 'a1'.repeat(20), B = 'b2'.repeat(20), C = 'c3'.repeat(20), D = 'd4'.repeat(20);
const EVE = new Date(2026, 11, 23, 23, 10).getTime(); // local, in the quiet hours
const SEVEN = new Date(2026, 11, 24, 7, 0).getTime();

// The only real waiting here is for files: the ledger's, the yes's and the starts'. `counted` keeps
// how many calls to a store are still open, and settle() waits until none is and nothing follows
// from the last one, however slow the disk or the Mac. What waits on this file's own clock (an
// answer that never comes) opens no such call, so it is found standing.
let openCalls = 0;
const yeses = new Set(); // of the test that runs now
const count = v => { if (typeof v?.then === 'function') { openCalls++; const done = () => { openCalls--; }; v.then(done, done); } return v; };
const counted = store => Object.fromEntries(Object.entries(store).map(([k, f]) => [k, typeof f === 'function' ? (...args) => count(f(...args)) : f]));
const turn = () => new Promise(ok => setImmediate(ok));
const LIMIT_MS = 20_000; // a real time, for a test that waits for what never comes
async function until(what, holds) {
  const give = performance.now() + LIMIT_MS;
  while (!holds()) { assert.ok(performance.now() < give, `${what}: not within ${LIMIT_MS / 1e3} s`); await turn(); }
}
async function settle() {
  for (let quiet = 0; quiet < 5; quiet++) {
    // Behind whatever each yes still writes: a witness that is none is written nowhere.
    for (const y of yeses) await y.mark(undefined);
    await turn();
    if (openCalls > 0) { quiet = -1; await until('the files', () => openCalls === 0); }
  }
}

async function world(t, { at = EVE } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'heal-timed-'));
  yeses.clear();
  t.after(async () => { await settle(); await chmod(join(dir, 'data'), 0o700).catch(() => {}); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  const settings = readHealConfig({ heal: { enabled: true, targets: { 'control-room': { label: LABEL, actions: [RESTART] } } } });
  // What every process sees: the machine.
  const w = { dir, clock: { t: at }, head: A, upstream: null, why: null, files: 1, changes: {}, updates: {}, cardOpen: false, sending: 0, hold: null, hears: true, dayHold: null, releasing: false, may: true, killed: false, failing: [], pid: PID, programFails: null, told: [], pushes: [], logs: [], runs: [], tellAnswer: 'made', made: new Set(), upstreamFails: false, starts: 0 };
  w.path = join(dir, YES_FILE);
  w.start = async ({ firstPass = Promise.resolve({ failed: [] }), self = {}, headFails = false } = {}) => {
    const p = { timers: [] };
    const ledger = counted(createHealLedger({ path: join(dir, 'data', 'heals.json'), now: () => w.clock.t }));
    const heal = createHealRunner({ settings, ledger, launchctlPrint: async () => { throw new Error('none'); }, killed: () => w.killed, now: () => w.clock.t, log: () => {} });
    p.yes = createUpdatesYes({ path: w.path, now: () => w.clock.t, log: l => w.logs.push(l), approver: () => w.may, onChange: () => p.loop.yesChanged() });
    yeses.add(p.yes);
    p.yes.load();
    p.ledger = ledger;
    await heal.load();
    p.loop = createRestartLoop({
      settings, ledger, status: () => heal.status(), killed: () => ({ there: w.killed, why: w.killed ? 'file' : 'missing' }),
      git: {
        head: async () => { if (headFails) throw new Error('x'); return w.head; },
        checkout: async from => { if (w.checkoutFails || from === null) throw new Error('x'); return { head: w.head, why: w.why }; },
        upstream: async () => { w.onUpstream?.(); if (w.upstreamFails) throw new Error('x'); return w.upstream ?? w.head; },
        changed: async (from, to) => w.changes[to] ?? { files: w.files, merges: 1 },
        updates: async (from, to) => w.updates[to] ?? []
      },
      launchctlPrint: async () => { await w.onPrint?.(p); return `\tpid = ${w.pid}\n`; },
      runProgram: async () => { w.runs.push(w.head); if (w.programFails) throw w.programFails; },
      self: { label: LABEL, launchd: true, pid: PID, ...self },
      onCommit: c => { if (w.onStarts) return w.onStarts(c); return p.noted = count(createStarts({ on: true, store: createSentStore(join(dir, 'data', 'starts.json')), startedAt: w.clock.t + ++w.starts, log: l => w.logs.push(l) }).note(c)); },
      firstPass: () => firstPass, failingNow: () => w.failing, startedAt: w.clock.t, now: () => w.clock.t, log: l => w.logs.push(l),
      openCard: () => w.cardOpen, sending: () => w.sending, pageBuild: () => ({ state: 'current', behind: null }),
      yes: p.yes, releasing: () => { if (w.releasing === 'throws') throw new Error('x'); return w.releasing; }, timedHold: () => { if (w.hold === 'throws') throw new Error('x'); return w.hold; },
      leadHears: () => { if (w.hears === 'throws') throw new Error('x'); return w.hears; },
      // The two more that the night's yes waits for since 12-25 (dayHoldOf): quiet unless a test says.
      dayHold: () => { if (w.dayHold === 'throws') throw new Error('x'); return w.dayHold; },
      // The events' ledger: one it has made is known to every later process.
      tell: async line => {
        const key = `${line.ref}:${line.kind}`;
        if (w.made.has(key)) return { status: 'known' };
        if (w.tellAnswer === 'made') w.made.add(key);
        w.told.push(line); w.onTell?.(line);
        if (line.kind === 'going' && w.going) return w.going(key);
        return { status: w.tellAnswer, ...(line.kind === 'going' && line.timed && w.tellAnswer === 'made' ? { taken: true } : {}) }; // lib/restart-line.mjs
      },
      notify: async (m, o) => { w.pushes.push([m, o?.priority]); return w.pushed ? w.pushed(m) : { sent: true }; },
      defer: (fn, ms) => { const d = { fn, at: w.clock.t + ms, done: false }; p.timers.push(d); return d; }
    });
    p.lines = () => ledger.lines().filter(l => l.class === CLASS && l.outcome !== 'proposed');
    p.outcomes = () => p.lines().map(l => [l.outcome, l.why]);
    p.card = () => p.loop.view().proposals[0] ?? null;
    p.night = () => p.loop.view().night;
    p.run = async ms => {
      const end = w.clock.t + ms;
      for (;;) {
        const d = p.timers.filter(x => !x.done && x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!d) break;
        w.clock.t = Math.max(w.clock.t, d.at);
        d.done = true;
        const ran = d.fn();
        if (!w.hangs) await ran; // else it may stand at a wait that only this clock ends
        await settle();
      }
      w.clock.t = end;
    };
    // One look a minute, as the server has it, with what falls due in between.
    p.looks = async (n = 1) => { for (let i = 0; i < n; i++) { await p.loop.pass(); await p.run(MIN); } };
    p.allow = async () => { const r = await p.yes.grant({ device: PHONE, until: endOf(w.clock.t) }); assert.equal(r.ok, true, JSON.stringify(r)); return r.yes; };
    w.last = p; w.goingAtFirst = p.loop.going();
    await p.loop.start();
    await p.noted?.catch(() => {}); // its own start is on disk before a test starts the next process
    return p;
  };
  // Commit `to` lands, on origin/main too.
  w.land = to => { w.head = to; };
  // A card is open and allowed for the night, at the look before the one that acts.
  w.ready = async (to = B) => { const p = await w.start(); w.land(to); await p.loop.pass(); const y = await p.allow(); await settle(); return { p, y }; };
  w.kinds = () => w.told.map(l => l.kind);
  return w;
}
// A restart somebody tapped for, begun now and not closed.
const tappedLine = (w, expected, x = {}) => ({ at: w.clock.t, class: CLASS, action: RESTART, tier: 'T2', target: 'control-room', outcome: 'verifying', why: 'tapped', ref: 'f'.repeat(16), from: D, expected, failing: [], ...x });

test('the whole night: allowed once, two landings, each live by itself, and the morning says when', async t => {
  const w = await world(t);
  w.updates = { [B]: ['An invented fix'], [C]: ['A second one', 'An invented fix'] };
  const { p, y } = await w.ready();
  assert.equal(w.runs.length, 0, 'nothing at the tap itself');
  await p.looks();
  assert.deepEqual(w.runs, [B]);
  assert.deepEqual(p.lines().map(l => [l.outcome, l.why, l.yes, l.by]), [['verifying', 'timed', y.id, null]]);
  assert.deepEqual(w.kinds(), ['open', 'going']);
  assert.equal(w.told[1].timed, true);
  // launchd starts the next process, on that commit.
  const q = await w.start();
  await settle();
  assert.deepEqual(q.outcomes().at(-1), ['healed', 'restarted']);
  const back1 = w.clock.t;
  assert.equal(q.night().on, true, 'the yes outlives the restart it allowed');
  await q.looks();
  assert.equal(w.runs.length, 1, 'and that commit is not tried again');
  assert.deepEqual([q.night().went, q.night().updates, q.night().merges], [[{ at: back1, to: B.slice(0, 7) }], ['An invented fix'], 1]);
  w.clock.t = new Date(2026, 11, 24, 1, 9).getTime();
  w.land(C);
  await q.looks(1);
  assert.equal(w.runs.length, 1, 'one look alone is no quiet moment');
  await q.looks(1);
  assert.deepEqual(w.runs, [B, C]);
  const r = await w.start();
  await settle();
  const back2 = w.clock.t;
  assert.deepEqual(w.kinds(), ['open', 'going', 'back', 'going', 'back']);
  assert.ok(w.told.every(l => ['open', 'shut'].includes(l.kind) || l.timed === true));
  assert.ok(w.told.every(l => checkRestart(l, w.clock.t) !== null), 'each is a line the events take');
  assert.ok(!JSON.stringify(w.told).includes('invented'), 'and none has a commit\'s words');
  assert.deepEqual(w.pushes, [], 'nobody is woken');
  // Morning.
  w.clock.t = SEVEN + 30 * MIN;
  await r.looks();
  assert.deepEqual([r.night().on, r.night().ended, r.night().went.map(x => x.at), r.night().updates], [false, { at: SEVEN, why: 'time' }, [back1, back2], ['A second one', 'An invented fix']]);
  assert.equal(w.told.at(-1).kind, 'shut');
  w.land(D);
  await r.looks(4);
  assert.equal(w.runs.length, 2, 'after 7 a landing waits for a tap again');
  assert.equal(r.card().canAct, true);
  assert.equal(w.pushes.length, 1, 'with its push, as before');
  w.clock.t = SEVEN + NIGHT_SHOWN_MS;
  assert.equal(r.night(), null);
  // The next evening nothing is on by itself.
  w.clock.t = EVE + 24 * HOUR;
  await r.looks(3);
  assert.equal(w.runs.length, 2);
});

test('without the yes nothing restarts by itself, and a card offers one only in the evening and the night', async t => {
  const w = await world(t, { at: new Date(2026, 11, 23, 12, 0).getTime() });
  const p = await w.start();
  assert.equal(p.loop.letInUntil(), null, 'no card, none to give');
  w.land(B);
  await p.looks(5);
  assert.deepEqual(w.runs, []);
  assert.equal(p.card().letIn, null, 'noon');
  w.clock.t = EVE;
  assert.equal(p.card().letIn, SEVEN);
  assert.equal(p.loop.letInUntil(), SEVEN);
  await p.looks(5);
  assert.deepEqual(w.runs, []);
  await p.allow();
  assert.deepEqual([p.card().letIn, p.card().timed], [null, true]);
  // The page's view carries it only when there is one.
  assert.equal('night' in withLoopParts({ open: [] }, [{ open: [], proposals: [], night: null }]), false);
  assert.deepEqual(withLoopParts({ open: [] }, [null, { night: { id: 'x' } }]).night, { id: 'x' });
});

const HOLDS = {
  'not pushed': [w => { w.why = 'not-pushed'; }, w => { w.why = null; }, /is not on GitHub yet/],
  'behind origin/main': [w => { w.upstream = C; }, w => { w.upstream = null; }, /not the same as GitHub's yet/],
  'origin/main not readable': [w => { w.upstreamFails = true; }, w => { w.upstreamFails = false; }, /not the same as GitHub's yet/],
  'changes in the checkout': [w => { w.why = 'dirty-tree'; }, w => { w.why = null; }, /changes that are not finished/],
  'a card he could allow': [w => { w.cardOpen = true; }, w => { w.cardOpen = false; }, /^an approval card is open\. Answer it first/],
  'any other card or prompt': [w => { w.hold = 'card-open'; }, w => { w.hold = null; }, /^an approval card is open/],
  'a fire drill': [w => { w.hold = 'drill'; }, w => { w.hold = null; }, /^a fire drill/],
  'a Restart Jarvis under way': [w => { w.hold = 'recover'; }, w => { w.hold = null; }, /^Restart Jarvis is running$/],
  'Jarvis not connected': [w => { w.hold = 'no-channel'; }, w => { w.hold = null; }, /^Jarvis is not connected, so he would not hear/],
  'a pairing or a Face ID check': [w => { w.hold = 'face-id'; }, w => { w.hold = null; }, /^a pairing or a Face ID check is open/],
  'a hold that cannot be asked': [w => { w.hold = 'throws'; }, w => { w.hold = null; }, /isn't known yet$/],
  'a hold nobody knows': [w => { w.hold = 'toString'; }, w => { w.hold = null; }, /isn't known yet$/],
  'no answer to the hold': [w => { w.hold = undefined; }, w => { w.hold = null; }, /isn't known yet$/],
  'something being sent': [w => { w.sending = 1; }, w => { w.sending = 0; }, /still being sent$/],
  'who may approve not known yet': [w => { w.may = null; }, w => { w.may = true; }, /isn't known yet$/]
};
for (const [what, [on, off, words]] of Object.entries(HOLDS)) {
  test(`it waits, and begins nothing, while: ${what}`, async t => {
    const w = await world(t);
    const { p } = await w.ready();
    on(w);
    await p.looks(5);
    assert.deepEqual([w.runs, p.lines(), w.kinds()], [[], [], ['open']]);
    assert.equal(p.night().on, true, 'the yes stays');
    assert.match(p.card().timedWaits, words, 'and the page says why');
    off(w);
    await p.looks(2);
    assert.deepEqual(w.runs, [B], 'and it goes once that is over');
  });
}

test('what must be quiet, one check at a time: only the plain quiet answer lets it go', () => {
  const quiet = { cards: () => 0, drill: () => false, recovering: () => false, hears: () => true, faceId: () => false };
  assert.equal(timedHoldOf(quiet), null);
  const loud = { cards: ['card-open', [1, null, undefined, NaN, false]], drill: ['drill', [true, null, undefined]], recovering: ['recover', [true, null, undefined]], hears: ['no-channel', [false, null, undefined, 1, 'yes']], faceId: ['face-id', [true, null, undefined]] };
  for (const [k, [why, answers]] of Object.entries(loud)) {
    for (const a of answers) assert.equal(timedHoldOf({ ...quiet, [k]: () => a }), why, `${k}: ${a}`);
    assert.throws(() => timedHoldOf({ ...quiet, [k]: () => { throw new Error('x'); } }), k);
    assert.equal(typeof WHY_WORDS[why], 'string');
  }
  assert.equal(timedHoldOf({ ...quiet, recovering: () => true, hears: () => false }), 'recover', 'the restart of Jarvis is why he is away');
  for (const why of Object.keys(TIMED_WAITS)) assert.ok(Object.hasOwn(WHY_WORDS, why), why);
  for (const why of [null, undefined, 'soon', 'toString', '__proto__']) assert.equal(timedWaitsWords(why), null);
});

test('the same holds at the last moment: called off, he alone is told, and tried again ten minutes on', async t => {
  const cases = { 'card-open': w => { w.hold = 'card-open'; }, release: w => { w.releasing = true; }, drill: w => { w.hold = 'drill'; }, recover: w => { w.hold = 'recover'; }, 'no-channel': w => { w.hold = 'no-channel'; }, 'face-id': w => { w.hold = 'face-id'; }, 'not-level': w => { w.upstream = C; }, 'not-pushed': w => { w.why = 'not-pushed'; }, moved: w => { w.head = C; } };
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
      // A checkout that changed under it is said to him once, also before he was told that it goes
      // (Ultron's M1 of 12-25; test/heal-day.test.mjs has the rest of it).
      assert.deepEqual(w.kinds(), when === 'after' ? ['open', 'going', 'off'] : why === 'moved' ? ['open', 'off'] : ['open'], `${why} ${when}`);
      assert.equal(w.told.at(-1).once === true, when !== 'after' && why === 'moved', `${why} ${when}`);
      assert.deepEqual(w.pushes, [], 'no push: nobody tapped');
      w.onTell = null; w.hold = null; w.releasing = false; w.upstream = null; w.why = null; w.head = B;
      const again = w.clock.t;
      while (w.runs.length === 0 && w.clock.t < again + HOUR) await p.looks();
      assert.deepEqual(w.runs, [B]);
      assert.ok(w.clock.t - again >= TIMED_AGAIN_MS - MIN && w.clock.t - again < TIMED_AGAIN_MS + 5 * MIN, `${why}: ${(w.clock.t - again) / MIN} minutes`);
    }
  }
});

// ---- a release (lib/release-run.mjs; NEXT §198): neither starts beside the other ----

// The real release over the same machine, with a stand-in for the script's process. Its `restart`
// check and the loop's `releasing` are server.mjs's own (test/release-routes.test.mjs pins them).
function releaseBeside(w) {
  const places = releasePlaces(w.dir), spawned = [];
  const release = createRelease({
    home: w.dir, places, outDir: join(w.dir, 'out'), store: createSentStore(join(w.dir, 'release.json')), enabled: () => true, there: () => true,
    checks: { runs: () => ({ known: true, n: 0 }), cards: () => 0, drill: () => false, restart: () => w.last.loop.going(), recover: () => false },
    now: () => w.clock.t, bootAt: () => 0, isAlive: () => false, pinNow: () => null, runCard: async () => ({ exit: null, stdout: '' }), log: () => {},
    spawn: () => { const c = Object.assign(new EventEmitter(), { pid: 777, unref() {} }); spawned.push(c); return c; }
  });
  const card = { commit: D, tree: A, chat: 'e5'.repeat(32), was: A, finishing: false, tests_seconds: 60, quiet: [] };
  return { release, spawned, start: () => release.start({ card, by: 'A phone' }) };
}

test('while a release runs no timed update restarts the server, however long it takes; the page says why, and it goes in once that has ended', async t => {
  for (const on of [true, 'throws']) {
    const w = await world(t);
    const { p } = await w.ready();
    w.releasing = on;
    await p.looks(45);
    // Since 12-25 the lead has one line of a wait that lasts (HELD_LEAD_MS), and only one.
    assert.deepEqual([w.runs, p.lines(), w.kinds(), p.card().state], [[], [], ['open', 'held'], 'waiting'], 'not begun, not called off: it waits');
    assert.deepEqual([w.told.at(-1).why, w.told.at(-1).timed, 'day' in w.told.at(-1), w.pushes], ['release', true, false, []], 'and by night nobody is pushed for it');
    assert.equal(p.card().timedWaits, WHY_WORDS.release);
    assert.equal(p.night().on, true, 'the yes stands');
    w.releasing = false;
    await p.looks(2);
    assert.deepEqual(w.runs, [B]);
  }
});

test('a release does not start while an update is going in, nor while the server that came back is being watched', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  const r = releaseBeside(w);
  const refused = async what => { const a = await r.start(); assert.deepEqual([a.ok === true, a.code, a.error, r.spawned.length], [false, 'restart', HOLD_WORDS.restart, 0], what); };
  // A change that only waits, for its moment or for a tap, stops no release: the release then holds it.
  assert.equal(p.loop.going(), false);
  // Taken up: its last looks are still being read, then the seconds before launchd is asked.
  w.onPrint = async o => { w.onPrint = null; assert.equal(o.card().state, 'acting'); await refused('taken up'); w.seen = true; };
  await p.loop.pass();
  assert.equal(w.seen, true);
  assert.equal(p.card().state, 'restarting');
  await refused('about to restart');
  await p.run(KICK_DELAY_MS);
  assert.deepEqual(w.runs, [B]);
  await refused('launchd was asked');
  // The new process: before it has read anything, then until its first pass is through.
  let passed;
  const starting = w.start({ firstPass: new Promise(ok => { passed = ok; }) });
  await until('the new process', () => w.last !== p);
  assert.equal(w.goingAtFirst, true, 'from its first moment');
  await refused('just back');
  await settle();
  assert.equal(w.last.loop.view().open[0].step, 'verifying');
  await refused('watched');
  passed({ failed: [] });
  const q = await starting;
  assert.deepEqual(q.outcomes().at(-1), ['healed', 'restarted']);
  // Now it starts, and from then on it is the update that waits.
  assert.deepEqual([(await r.start()).ok, r.spawned.length, r.release.running()], [true, 1, true]);
  w.releasing = r.release.running();
  w.land(C);
  await q.looks(20);
  assert.deepEqual([w.runs, q.card().timedWaits], [[B], WHY_WORDS.release]);
});

// ---- the line before the restart, which the lead's own watch starts from (Ultron's A-M1) ----

test('a timed restart goes on only once that line is stored: off, held, failed, a throw or no answer in time calls it off, and the page says why', async t => {
  const cases = {
    'the events switched off': { going: async () => ({ status: 'off' }) },
    'past their cap': { going: async () => ({ status: 'held' }) },
    failed: { going: async () => ({ status: 'failed' }) },
    'no line at all': { going: async () => ({ status: 'refused' }) },
    'an answer that is none': { going: async () => undefined, sent: true },
    'a throw': { going: async () => { throw new Error('x'); }, sent: true },
    'no answer in time': { going: () => new Promise(() => {}), sent: true, hangs: true },
    // Stored is not enough: his channel must have acknowledged it (lib/restart-line.mjs).
    'stored, and his channel did not take it': { going: async () => ({ status: 'made', taken: false }), sent: true },
    'stored, and nobody can say': { going: async () => ({ status: 'made' }), sent: true },
    'stored before': { going: async () => ({ status: 'known' }), sent: true },
    'none made, since he has not taken the last one': { going: async () => ({ status: 'untaken' }) }
  };
  for (const [what, { going, sent = false, hangs = false }] of Object.entries(cases)) {
    const w = await world(t);
    const { p } = await w.ready();
    w.going = going; w.hangs = hangs;
    await p.looks();
    await settle();
    assert.deepEqual([w.runs, p.outcomes().at(-1)], [[], ['cleared', 'not-told']], what);
    assert.equal(p.yes.look(), 'on', `${what}: the yes stands`);
    // Where he may have the line all the same, he hears that nothing came of it; else there is nothing to take back.
    assert.deepEqual(w.kinds(), sent ? ['open', 'going', 'off'] : ['open', 'going'], what);
    for (const l of w.told) assert.ok(checkRestart(l, w.clock.t) !== null, what);
    assert.deepEqual(w.pushes, [], what);
    assert.equal(p.night().waits, WHY_WORDS['not-told'], `${what}: on the yes's line, also before the card is back`);
    await p.looks();
    assert.equal(p.card().timedWaits, WHY_WORDS['not-told'], `${what}: on the card`);
    assert.equal(p.card().canAct, true, 'and a tap still works');
    await p.looks(7);
    assert.equal(w.told.filter(l => l.kind === 'going').length, 1, `${what}: not again before ten minutes`);
    // Heard again: it goes in, and nothing is said of it any more.
    w.going = null; w.hangs = false;
    const again = w.clock.t;
    while (w.runs.length === 0 && w.clock.t < again + HOUR) await p.looks();
    assert.deepEqual([w.runs, p.night().waits], [[B], null], what);
  }
  // Nothing is due any more: nothing is said to wait.
  const gone = await world(t);
  const g = (await gone.ready()).p;
  gone.going = async () => ({ status: 'held' });
  await g.looks(2);
  assert.equal(g.night().waits, WHY_WORDS['not-told']);
  gone.head = A;
  await g.looks(1);
  assert.deepEqual([g.night().on, g.night().waits], [true, null]);
});

test('a night update that waits because the lead can\'t be told is said to the owner once: after an hour in the evening', async t => {
  // Before he let updates in, the card itself was pushed: that is not what is looked at here.
  const evening = async () => {
    const n = await world(t, { at: new Date(2026, 11, 23, 17, 30).getTime() });
    const { p: loop } = await n.ready();
    assert.deepEqual(n.pushes.splice(0).map(([m]) => m), [restartPush(1)]);
    return [n, loop];
  };
  const [w, p] = await evening();
  const since = w.clock.t;
  w.hold = 'no-channel';
  await p.looks(60);
  assert.deepEqual([w.pushes, p.card().timedWaits], [[], WHY_WORDS['no-channel']], 'under an hour the card alone says it');
  await p.looks(1);
  assert.deepEqual(w.pushes, [[deafPush(since, WHY_WORDS['no-channel']), 'default']]);
  assert.match(w.pushes[0][0], /^A JarvisOS update has waited since 5:30 PM to go in by itself: Jarvis is not connected, .* Needs you has Update now\.$/);
  await p.looks(120);
  assert.equal(w.pushes.length, 1, 'once, however long it lasts');
  w.clock.t = SEVEN;
  await p.looks(3);
  assert.equal(w.pushes.length, 1, 'nor again in the morning');
  // One that began at 10:30 PM is an hour old in the quiet hours: in the morning, though the card was pushed before.
  const [n, l] = await evening();
  n.clock.t = new Date(2026, 11, 23, 22, 30).getTime();
  n.hold = 'no-channel';
  await l.looks(100);
  assert.deepEqual(n.pushes, []);
  n.clock.t = SEVEN;
  await l.looks(3);
  assert.deepEqual(n.pushes, [[deafPush(new Date(2026, 11, 23, 22, 30).getTime(), WHY_WORDS['no-channel'], SEVEN), 'default']]);
  // Its tries that are called off, ten minutes apart, are one wait.
  const [u, q] = await evening();
  u.going = async () => ({ status: 'made', taken: false });
  await q.looks(70);
  assert.deepEqual([u.runs, u.pushes.length, u.pushes[0]?.[0].includes(WHY_WORDS['not-told'])], [[], 1, true]);
  // Anything else it waits for is not said by the night's yes, and ends that wait.
  const [o, r] = await evening();
  o.hold = 'no-channel';
  await r.looks(50);
  o.hold = 'card-open';
  await r.looks(90);
  assert.deepEqual(o.pushes, []);
  o.hold = 'no-channel';
  await r.looks(50);
  assert.deepEqual(o.pushes, [], 'a new one, not an hour old yet');
});

test('in the quiet hours it waits for the morning: one push at 7 says why it is not in, in place of the card\'s own', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  const since = w.clock.t;
  w.hold = 'no-channel';
  await p.looks(90);
  assert.deepEqual(w.pushes, [], 'nobody is woken');
  w.clock.t = SEVEN - 2 * MIN;
  await p.looks(1);
  assert.deepEqual(w.pushes, []);
  await p.looks(5);
  assert.deepEqual(w.pushes, [[deafPush(since, WHY_WORDS['no-channel'], SEVEN), 'default']]);
  assert.match(w.pushes[0][0], /has waited since 11:10 PM yesterday to go in by itself/);
  assert.deepEqual([w.runs, p.card().canAct, p.night().on], [[], true, false], 'and the card waits for his tap');
  await p.looks(200);
  assert.equal(w.pushes.length, 1, 'once');
  // Nothing to say in the morning, so the card's own push as ever: it began minutes before 7, it is about
  // another commit by then, he turned the yes off, or something else held it last.
  const cases = {
    'minutes only': async (n, q) => { n.clock.t = SEVEN - 10 * MIN; await q.looks(1); n.hold = 'no-channel'; await q.looks(8); },
    'another commit': async (n, q) => { n.hold = 'no-channel'; await q.looks(60); n.land(C); },
    'turned off': async (n, q, y) => { n.hold = 'no-channel'; await q.looks(60); await q.yes.stop({ id: y.id }); await settle(); },
    'another reason since': async (n, q) => { n.hold = 'no-channel'; await q.looks(60); n.hold = 'card-open'; await q.looks(2); },
    'taken back in the night, and landed again in the morning': async (n, q) => { n.hold = 'no-channel'; await q.looks(60); n.land(A); await q.looks(2); n.clock.t = SEVEN; await q.looks(1); n.land(B); }
  };
  for (const [what, run] of Object.entries(cases)) {
    const n = await world(t);
    const { p: q, y } = await n.ready();
    n.hold = what === 'minutes only' ? 'card-open' : null;
    await run(n, q, y);
    n.clock.t = SEVEN;
    await q.looks(4);
    assert.deepEqual(n.pushes.map(([m]) => m), [restartPush(1)], what);
  }
  // He put one aside in the evening (Not now), and another landed later: since that one, not the first.
  const l = await world(t);
  const { p: o } = await l.ready();
  l.hold = 'no-channel';
  await o.looks(30);
  assert.equal((await o.loop.decline(o.card().id, 'A phone')).status, 200);
  await o.looks(30);
  l.land(C);
  const later = l.clock.t;
  await o.looks(30);
  l.clock.t = SEVEN;
  await o.looks(2);
  assert.deepEqual(l.pushes, [[deafPush(later, WHY_WORDS['no-channel'], SEVEN), 'default']]);
  // While the card's button is off it waits: the push says that the card has Update now.
  const m = await world(t);
  const { p: q } = await m.ready();
  const from = m.clock.t;
  m.hold = 'no-channel';
  await q.looks(60);
  m.clock.t = SEVEN; m.cardOpen = true;
  await q.looks(3);
  assert.deepEqual([m.pushes, q.card().canAct], [[], false]);
  m.cardOpen = false;
  await q.looks(1);
  assert.deepEqual(m.pushes, [[deafPush(from, WHY_WORDS['no-channel'], SEVEN), 'default']]);
});

test('that wait is over only once he can hear: another reason that is named first does not end it', async t => {
  const night = async () => {
    const w = await world(t, { at: new Date(2026, 11, 23, 17, 30).getTime() });
    const { p } = await w.ready();
    w.pushes.length = 0; // the card's own, before he let updates in: it is not pushed again
    w.clock.t = EVE;
    return [w, p];
  };
  const says = (why, since = EVE) => [[deafPush(since, WHY_WORDS[why], SEVEN), 'default']];
  // His channel is down all night, and the last look before 7 finds an approval card open too.
  for (const hears of [false, 'throws', null]) {
    const [w, p] = await night();
    Object.assign(w, { hold: 'no-channel', hears });
    await p.looks(60);
    w.hold = 'card-open';
    await p.looks(2);
    w.clock.t = SEVEN; w.hold = null;
    await p.looks(3);
    assert.deepEqual(w.pushes, says('no-channel'), String(hears));
  }
  // Connected, and the last line was not taken: he can't be told either.
  const [u, q] = await night();
  u.going = async () => ({ status: 'made', taken: false });
  await q.looks(60);
  u.hold = 'card-open';
  await q.looks(2);
  u.clock.t = SEVEN; u.hold = null;
  await q.looks(3);
  assert.deepEqual([u.runs, u.pushes], [[], says('not-told', EVE + MIN)], 'since its first try, a look on');
  // Back, and then only the open card holds it: nothing of that to say.
  const [b, r] = await night();
  Object.assign(b, { hold: 'no-channel', hears: false });
  await r.looks(60);
  Object.assign(b, { hold: 'card-open', hears: true });
  await r.looks(2);
  b.clock.t = SEVEN;
  await r.looks(3);
  assert.deepEqual(b.pushes, []);
});

test('the push that an update has waited is the card\'s own as well: none at 7 for the same commit, also after tries that were called off', async t => {
  const holds = { 'not connected': w => Object.assign(w, { hold: 'no-channel', hears: false }), 'a line not taken': w => { w.going = async () => ({ status: 'made', taken: false }); } };
  for (const [what, hold] of Object.entries(holds)) {
    for (const landsMore of [false, true]) {
      const w = await world(t, { at: new Date(2026, 11, 23, 19, 0).getTime() });
      const p = await w.start();
      await p.allow();
      hold(w);
      w.land(B);
      await p.looks(75);
      assert.deepEqual([w.runs, w.pushes.length], [[], 1], what);
      assert.match(w.pushes[0][0], /has waited since .* Needs you has Update now\.$/);
      if (landsMore) { w.clock.t = SEVEN - 5 * MIN; w.land(C); }
      w.clock.t = SEVEN;
      await p.looks(90);
      assert.deepEqual(w.pushes.slice(1).map(([m]) => m), landsMore ? [restartPush(1)] : [], `${what}: one for each commit`);
      assert.equal(Number.isFinite(p.card().announcedAt), true, 'and the card says that it was pushed');
    }
  }
});

test('a push that an update has waited counts only when it was sent: else 7 AM is the second chance, and one that hangs is still one push', async t => {
  // Landed under the night's yes at 7 PM, with the lead not connected; the first push goes at 8.
  const evening = async () => {
    const w = await world(t, { at: new Date(2026, 11, 23, 19, 0).getTime() });
    const p = await w.start();
    await p.allow();
    Object.assign(w, { hold: 'no-channel', hears: false });
    w.land(B);
    await p.looks(60);
    assert.deepEqual(w.pushes, []);
    return [w, p];
  };
  const since = new Date(2026, 11, 23, 19, 0).getTime();
  const first = deafPush(since, WHY_WORDS['no-channel']), morning = deafPush(since, WHY_WORDS['no-channel'], SEVEN);
  const nowhere = { sent: false, ntfy: { sent: false }, discord: { sent: false } };
  const answers = {
    'sent': [async () => ({ sent: true }), []],
    'the post may have gone': [async () => ({ ...nowhere, discord: { sent: false, maybe: true } }), []],
    'nowhere': [async () => nowhere, [morning]],
    'no answer': [async () => undefined, [morning]],
    'a throw': [async () => { throw new Error('x'); }, [morning]]
  };
  for (const [what, [answer, later]] of Object.entries(answers)) {
    const [w, p] = await evening();
    w.pushed = answer;
    await p.looks(100);
    assert.deepEqual(w.pushes.map(([m]) => m), [first], `${what}: not tried again that evening`);
    w.pushed = null;
    w.clock.t = SEVEN;
    await p.looks(90);
    assert.deepEqual(w.pushes.slice(1).map(([m]) => m), later, what);
  }
  // It hangs till after 7 AM, and the looks of the night find it still at it: none sends another meanwhile.
  for (const [end, later] of [[{ sent: true }, []], [nowhere, [morning]]]) {
    const [w, p] = await evening();
    let answer = null;
    w.pushed = () => new Promise(resolve => { answer = resolve; });
    const look = p.loop.pass();
    await settle();
    assert.equal(w.pushes.length, 1);
    await p.looks(60);
    w.clock.t = SEVEN;
    await p.looks(3);
    assert.equal(w.pushes.length, 1, 'while it hangs');
    w.pushed = null;
    answer(end);
    await look;
    await p.looks(90);
    assert.deepEqual(w.pushes.map(([m]) => m), [first, ...later]);
  }
});

test('Update now is there again the moment a try by a yes is called off: the same card, saying why, with no look in between', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  const { id } = p.card();
  w.going = async () => ({ status: 'made', taken: false });
  await p.loop.pass();
  assert.deepEqual([p.card().canAct, p.loop.going()], [false, true], 'while the try has it');
  assert.equal((await p.loop.approve(id, RESTART, 'A phone', B.slice(0, 7))).status, 409);
  await p.run(KICK_DELAY_MS);
  await settle();
  assert.deepEqual([p.outcomes().at(-1), p.card().id, p.card().canAct, p.card().timedWaits, p.loop.going()], [['cleared', 'not-told'], id, true, WHY_WORDS['not-told'], false]);
  assert.equal((await p.loop.approve(id, RESTART, 'A phone', B.slice(0, 7))).status, 202);
  assert.equal(p.yes.current().going.ref, p.lines().at(-1).ref, 'and the yes names the tapped one');
  await p.run(KICK_DELAY_MS + TELL_WAIT_MS);
  await settle();
  assert.deepEqual(w.runs, [B], 'whatever became of the line, a tap goes on');
  // One that the checkout stopped: a tap on what the card showed is told to look again, as ever.
  const m = await world(t);
  const { p: q } = await m.ready();
  const card = q.card().id;
  await q.loop.pass();
  m.land(C);
  await q.run(KICK_DELAY_MS);
  await settle();
  assert.deepEqual([q.outcomes().at(-1), q.card().id], [['cleared', 'moved'], card]);
  const r = await q.loop.approve(card, RESTART, 'A phone', B.slice(0, 7));
  assert.deepEqual([r.status, /look again/.test(r.error), m.runs], [409, true, []]);
  // Not by itself again before its ten minutes.
  await q.looks(8);
  assert.deepEqual(m.runs, []);
  await q.looks(4);
  assert.deepEqual(m.runs, [C]);
  // A tap that is called off is as it was: its card goes, and a new one comes with the next look.
  const n = await world(t);
  const { p: o, y } = await n.ready();
  await o.yes.stop({ id: y.id });
  await settle();
  const first = o.card().id;
  assert.equal((await o.loop.approve(first, RESTART, 'A phone', B.slice(0, 7))).status, 202);
  n.cardOpen = true;
  await o.run(KICK_DELAY_MS);
  await settle();
  assert.deepEqual([o.outcomes().at(-1), o.card()], [['cleared', 'card-open'], null]);
  n.cardOpen = false;
  await o.loop.pass();
  assert.ok(o.card().canAct && o.card().id !== first);
});

test('a tapped restart does not wait for that line: whatever becomes of it, it goes on', async t => {
  for (const on of [true, false]) {
    for (const going of [async () => ({ status: 'off' }), async () => ({ status: 'held' }), async () => ({ status: 'failed' }), async () => { throw new Error('x'); }, () => new Promise(() => {})]) {
      const w = await world(t);
      const { p, y } = await w.ready();
      if (!on) { await p.yes.stop({ id: y.id }); await settle(); }
      w.going = going; w.hangs = true;
      const r = await p.loop.approve(p.card().id, RESTART, 'A phone', B.slice(0, 7));
      assert.equal(r.status, 202, JSON.stringify(r));
      await p.run(KICK_DELAY_MS + TELL_WAIT_MS); await settle();
      assert.deepEqual(w.runs, [B], 'two seconds for the line at most, not the longer wait of a yes');
      await p.run(MIN - KICK_DELAY_MS - TELL_WAIT_MS - 1); await settle();
      assert.deepEqual([w.runs, p.outcomes().at(-1)], [[B], ['verifying', 'tapped']]);
      assert.equal(w.told.filter(l => l.kind === 'off').length, 0);
    }
  }
});

test('by a yes his channel has its whole wait: taken in the last of its seconds still counts', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  w.hangs = true;
  w.going = () => new Promise(ok => { p.timers.push({ fn: () => ok({ status: 'made', taken: true }), at: w.clock.t + TAKEN_WAIT_MS + TAKEN_LOOK_MS, done: false }); });
  await p.looks();
  await settle();
  assert.deepEqual([w.runs, w.kinds()], [[B], ['open', 'going']]);
});

test('turned off, or 7 o\'clock, in the seconds before it runs: nothing restarts', async t => {
  for (const [what, spoil, why] of [
    ['turned off', async (w, p, y) => { await p.yes.stop({ id: y.id }); }, 'owner'],
    ['his device revoked', async w => { w.may = false; }, 'device'],
    ['the file gone', async w => { await unlink(w.path); }, 'file']
  ]) {
    const w = await world(t);
    const { p, y } = await w.ready();
    await p.loop.pass();
    assert.equal(p.card().state, 'restarting', what);
    await spoil(w, p, y);
    await p.run(MIN);
    assert.deepEqual([w.runs, p.outcomes().at(-1)], [[], ['cleared', 'yes-over']], what);
    assert.equal(p.yes.current().ended.why, why);
    await p.looks(15);
    assert.deepEqual(w.runs, [], what);
    assert.equal(p.card().canAct, true, 'the card waits for a tap');
  }
  // Turned off and allowed again in those seconds: the restart was the first one's.
  const again = await world(t);
  const first = await again.ready();
  await first.p.loop.pass();
  await first.p.yes.stop({ id: first.y.id });
  await first.p.allow();
  await first.p.run(5e3);
  assert.deepEqual([again.runs, first.p.outcomes().at(-1)], [[], ['cleared', 'yes-over']]);
  const w = await world(t, { at: SEVEN - 2 * MIN });
  const { p } = await w.ready();
  w.clock.t = SEVEN - 1000;
  await p.loop.pass();
  assert.equal(p.card().state, 'restarting');
  await p.run(MIN);
  assert.deepEqual([w.runs, p.outcomes().at(-1)], [[], ['cleared', 'yes-over']]);
});

test('a send that begins in those seconds goes first; one that never ends calls it off', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  await p.loop.pass();
  w.sending = 1;
  await p.run(KICK_DELAY_MS + 30e3);
  assert.deepEqual([w.runs, w.kinds()], [[], ['open']]);
  w.sending = 0;
  await p.run(SEND_LOOK_MS);
  assert.deepEqual(w.runs, [B]);
  const n = await world(t);
  const no = (await n.ready()).p;
  await no.loop.pass();
  n.sending = 1;
  await no.run(KICK_DELAY_MS + SEND_WAIT_MS + SEND_LOOK_MS);
  assert.deepEqual([n.runs, no.outcomes().at(-1), n.pushes], [[], ['cleared', 'sending'], []]);
});

test('two landings close together make one restart, onto the second', async t => {
  const w = await world(t);
  const { p } = await w.ready(B);
  w.clock.t += 20e3;
  w.land(C);
  await p.looks(1);
  assert.deepEqual(w.runs, []);
  await p.looks(1);
  assert.deepEqual(w.runs, [C]);
  assert.equal(TIMED_LOOKS, 2);
});

const TROUBLE = {
  'it came back on another commit': [async w => { w.head = C; return w.start(); }, 'wrong-commit'],
  'something it reads fails now': [async w => { w.failing = ['health']; return w.start({ firstPass: Promise.resolve({ failed: ['health'] }) }); }, 'first-pass'],
  'it was back too late': [async w => { w.clock.t += VERIFY_MS + MIN; return w.start(); }, 'not-checked'],
  'it came back on a checkout with changes': [async w => { w.why = 'dirty-tree'; return w.start(); }, 'dirty-tree']
};
for (const [what, [next, why]] of Object.entries(TROUBLE)) {
  test(`the first trouble ends it for the night: ${what}`, async t => {
    const w = await world(t);
    const { p } = await w.ready();
    await p.looks();
    assert.deepEqual(w.runs, [B]);
    const q = await next(w);
    await settle();
    assert.deepEqual(q.outcomes().at(-1), ['escalated', why]);
    assert.deepEqual([q.night().on, q.night().ended.why], [false, 'trouble']);
    assert.equal(JSON.parse(await readFile(w.path, 'utf8')).ended.why, 'trouble');
    assert.deepEqual(w.pushes, [[RESTART_PAGE, 'high']], 'the page a tap\'s trouble sends');
    assert.deepEqual(w.told.slice(-2).map(l => [l.kind, l.why]).sort(), [['shut', 'trouble'], ['trouble', why]].sort());
    // All is well again and more lands: it waits for him.
    w.failing = []; w.why = null; w.head = D;
    const r = await w.start();
    await settle();
    w.land('e5'.repeat(20));
    await r.looks(20);
    assert.equal(w.runs.length, 1);
    assert.equal(r.loop.letInUntil(), SEVEN, 'and he may allow it again');
  });
}

test('trouble in the old process ends it too, and that commit is never tried again', async t => {
  for (const [what, fails, why] of [['launchctl fails', Object.assign(new Error('x'), { code: 'exit-5' }), 'restart-failed'], ['it answers and nothing happens', null, 'no-restart']]) {
    const w = await world(t);
    w.programFails = fails;
    const { p } = await w.ready();
    await p.looks();
    await p.run(NO_RESTART_MS);
    assert.deepEqual([w.runs.length, p.outcomes().at(-1)], [1, ['escalated', why]], what);
    assert.equal(p.yes.current().ended.why, 'trouble', what);
    await p.looks(15);
    assert.equal(w.runs.length, 1);
    // Nor can he allow another night while that needs a look, whatever lands.
    w.land(C);
    await p.looks(2);
    assert.deepEqual([p.loop.letInUntil(), p.card()?.letIn ?? null], [null, null], what);
  }
});

test('a tap\'s own trouble ends the yes as well', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  w.hold = 'drill';
  await p.looks(1);
  const r = await p.loop.approve(p.card().id, RESTART, 'iPhone', B.slice(0, 7));
  assert.equal(r.status, 202);
  await p.run(KICK_DELAY_MS + 1000);
  assert.deepEqual(w.runs, [B], 'a tap does not wait for the drill, as before');
  assert.equal(p.lines()[0].yes, undefined);
  w.head = C;
  const q = await w.start();
  await settle();
  assert.equal(q.yes.current().ended.why, 'trouble');
  assert.equal(w.told.find(l => l.kind === 'trouble').timed, undefined);
});

test('a process that died before it could end the yes: the next one reads the trouble from the ledger', async t => {
  const w = await world(t);
  const { p, y } = await w.ready();
  await p.looks();
  w.head = C;
  const dead = await w.start();
  await settle();
  // The end never reached the disk, and a tap since then explains the next start: its line, and
  // the witness of it in the yes's own file.
  const tap = tappedLine(w, C, { from: C }); // the process that began it ran C
  await writeFile(w.path, JSON.stringify({ ...y, going: { ref: tap.ref, at: tap.at, taken: false } }), { mode: 0o600 });
  await dead.ledger.append(tap);
  const q = await w.start();
  assert.equal(q.yes.look(), 'on', 'the file alone would allow it');
  await settle();
  w.land(D);
  await q.looks(5);
  assert.equal(w.runs.length, 1);
  assert.equal(q.yes.current().ended.why, 'trouble');
});

test('a server that came back, was checked and then crashed: the start nobody asked for ends the yes', async t => {
  const w = await world(t);
  const { p, y } = await w.ready();
  await p.looks();
  const q = await w.start();
  await settle();
  await q.looks(3);
  assert.deepEqual([q.outcomes().at(-1), q.night().on], [['healed', 'restarted'], true]);
  // It dies, and launchd starts it again.
  const r = await w.start();
  await settle();
  assert.deepEqual([r.yes.current().id, r.yes.current().ended], [y.id, { at: w.clock.t, why: 'trouble' }]);
  assert.equal(JSON.parse(await readFile(w.path, 'utf8')).ended.why, 'trouble', 'on disk too');
  assert.deepEqual([w.told.at(-1).kind, w.told.at(-1).why], ['shut', 'trouble'], 'the lead hears of it');
  assert.equal(w.logs.filter(l => /started by no restart of its own/.test(l)).length, 1);
  w.land(C);
  await r.looks(10);
  assert.deepEqual([w.runs, r.card().canAct, r.card().timed], [[B], true, false], 'the next change waits for a tap');
  assert.equal(r.loop.letInUntil(), SEVEN, 'and he may allow it again');
});

test('a server that came back and stopped before its check was over: the second start on that commit ends the yes, as does one that can\'t be told', async t => {
  // It came back, and died while its first pass still ran; launchd started it again.
  for (const how of ['timed', 'tapped']) {
    const w = await world(t);
    const { p, y } = await w.ready();
    if (how === 'timed') await p.looks();
    else { assert.equal((await p.loop.approve(p.card().id, RESTART, 'A phone', B.slice(0, 7))).status, 202); await p.run(MIN - 1); }
    assert.deepEqual(w.runs, [B]);
    w.start({ firstPass: new Promise(() => {}) });
    await settle();
    assert.equal(w.last.yes.look(), 'on', `${how}: the restart explains the first start`);
    w.clock.t += MIN;
    const q = await w.start();
    await settle();
    assert.deepEqual(q.outcomes().at(-1), ['healed', 'restarted'], 'the restart itself is checked as before');
    assert.deepEqual([q.yes.current().id, q.yes.current().ended.why], [y.id, 'trouble'], how);
    assert.equal(JSON.parse(await readFile(w.path, 'utf8')).ended.why, 'trouble');
    assert.deepEqual([w.told.filter(l => l.kind === 'shut').length, w.logs.filter(l => /started before since the restart/.test(l)).length], [1, 1]);
    w.land(C);
    await q.looks(5);
    assert.deepEqual([w.runs, q.card().canAct], [[B], true], 'the next change waits for a tap');
  }
  // The starts before this one can't be told: over too.
  for (const onStarts of [async () => null, async () => [], async () => { throw new Error('x'); }, async () => [{ at: 1, commit: null }]]) {
    const w = await world(t);
    await (await w.ready()).p.looks();
    w.onStarts = onStarts;
    assert.equal((await w.start()).yes.current().ended?.why, 'trouble');
  }
});

test('a restart of the Mac or by hand ends it too, also one after a restart that was called off; what had ended keeps its reason', async t => {
  const w = await world(t);
  await w.ready();
  assert.equal((await w.start()).yes.current().ended.why, 'trouble');
  const off = await world(t);
  const { p } = await off.ready();
  await p.loop.pass();
  off.hold = 'drill';
  await p.run(MIN);
  assert.deepEqual(p.outcomes().at(-1), ['cleared', 'drill']);
  assert.equal((await off.start()).yes.current().ended.why, 'trouble');
  const own = await world(t);
  const mine = await own.ready();
  await mine.p.yes.stop({ id: mine.y.id });
  assert.equal((await own.start()).yes.current().ended.why, 'owner');
  assert.equal(own.logs.filter(l => /started by no restart/.test(l)).length, 0, 'and nothing is said of it');
  const late = await world(t);
  await late.ready();
  late.clock.t = SEVEN + MIN;
  assert.equal((await late.start()).yes.current().ended.why, 'time');
});

test('the clock set back while the server restarts: a few minutes are nothing, more ends it', async t => {
  for (const [by, ended] of [[CLOCK_BACK_MS - MIN, null], [2 * HOUR, 'clock']]) {
    const w = await world(t);
    const p = (await w.ready()).p;
    w.clock.t += 3 * HOUR;
    await p.looks(1);
    assert.deepEqual(w.runs, [B]);
    w.clock.t = p.lines()[0].at - by;
    const q = await w.start();
    assert.equal(q.yes.current().ended?.why ?? null, ended, String(by));
  }
});

test('the kill switch ends it, and so does a server launchd did not start', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  w.killed = true;
  assert.equal(p.card().letIn, null);
  await p.looks(1);
  w.killed = false;
  await p.looks(5);
  assert.deepEqual([w.runs, p.yes.current().ended.why], [[], 'heals-off']);
  await p.allow();
  await p.looks(1);
  assert.deepEqual(w.runs, [B]);
  const r = await w.start({ self: { launchd: false } });
  await settle();
  await r.looks(3);
  assert.equal(r.yes.current().ended.why, 'heals-off');
  assert.equal(r.loop.letInUntil(), null);
});

test('a ledger that cannot be written: nothing restarts, and the yes ends', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  // Something of the ledger first, so its folder is there to be closed.
  await p.ledger.append({ at: w.clock.t, class: 'missed-run', action: 'rerun-job', tier: 'T2', target: 'x', outcome: 'acked', why: 'acked' });
  await chmod(join(w.dir, 'data'), 0o500);
  await p.looks(3);
  assert.deepEqual([w.runs, p.yes.current().ended.why], [[], 'unsaved']);
});

test('it begins none past 12 restarts in 24 hours, tapped or timed, so 4 are left for taps', async t => {
  assert.deepEqual([TIMED_RESTARTS_PER_DAY, RESTARTS_PER_DAY], [12, 16]);
  for (const [n, runs] of [[11, [B]], [12, []]]) {
    const w = await world(t);
    const { p } = await w.ready();
    for (let i = 0; i < n; i++) await p.ledger.append(tappedLine(w, A, { at: EVE - HOUR, ref: i.toString(16).padStart(16, '0'), ...(i % 2 ? { why: 'timed', yes: 'a'.repeat(16) } : {}) }));
    await p.looks(3);
    assert.deepEqual(w.runs, runs, String(n));
    if (n < 12) continue;
    assert.equal(p.card().timedWaits, WHY_WORDS['cap-timed']);
    assert.match(p.card().timedWaits, /12 times in 24 hours, and the last 4 are kept for your taps$/);
    assert.equal(p.night().on, true);
    assert.equal((await p.loop.approve(p.card().id, RESTART, 'iPhone', B.slice(0, 7))).status, 202, 'a tap still goes');
  }
});

test('the day\'s limits count, and launchd\'s record must name this process', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  for (let i = 0; i < RESTARTS_PER_DAY; i++) await p.ledger.append({ at: EVE - HOUR, class: CLASS, action: RESTART, tier: 'T2', target: 'control-room', outcome: 'verifying', why: 'tapped', ref: i.toString(16).padStart(16, '0'), expected: A });
  await p.looks(3);
  assert.deepEqual(w.runs, []);
  assert.equal(p.card().timedWaits, WHY_WORDS['cap-restarts']);
  const n = await world(t);
  n.pid = 999;
  const no = (await n.ready()).p;
  await no.looks(3);
  assert.deepEqual([n.runs, no.lines()], [[], []]);
  assert.equal(n.logs.filter(l => /by the timed yes was not begun \(409/.test(l)).length, 1, 'said once in ten minutes');
});

test('Not now parks the commit for the yes too, until the next one', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  assert.equal((await p.loop.decline(p.card().id, 'iPhone')).status, 200);
  await p.looks(5);
  assert.deepEqual(w.runs, []);
  w.land(C);
  await p.looks(2);
  assert.deepEqual(w.runs, [C]);
});

test('page only: no restart. And a tap still works while it is on', async t => {
  const w = await world(t);
  const { p } = await w.ready();
  w.changes = { [C]: { files: 0, merges: 0 } };
  w.land(C);
  await p.looks(5);
  assert.deepEqual([w.runs, p.card()], [[], null]);
  const m = await world(t);
  const q = (await m.ready()).p;
  assert.equal(q.card().canAct, true);
  assert.equal((await q.loop.approve(q.card().id, RESTART, 'iPhone', B.slice(0, 7))).status, 202);
  await q.run(5e3);
  const after = await m.start();
  await settle();
  await after.looks(2);
  assert.deepEqual(m.runs, [B], 'once, by the tap');
  assert.deepEqual([after.outcomes().at(-1), after.night().on, after.night().went], [['healed', 'restarted'], true, []], 'what he tapped is not what went in by itself');
  // Something begins while git is still being asked.
  const n = await world(t);
  const r = (await n.ready()).p;
  n.onUpstream = () => { n.sending = 1; };
  await r.looks();
  assert.deepEqual([n.runs, r.outcomes(), r.card().state], [[], [], 'waiting'], 'not even begun');
});

test('the lead hears of the yes when it is given and when it ends, offered again until he has it', async t => {
  const w = await world(t);
  w.tellAnswer = 'off';
  const { p, y } = await w.ready();
  w.hold = 'drill';
  w.tellAnswer = 'made';
  await p.looks(2);
  assert.deepEqual(w.told.map(l => [l.kind, l.ref]), [['open', y.id], ['open', y.id]], 'once more after the one that was not taken');
  await p.yes.stop({ id: y.id });
  await settle();
  assert.deepEqual([w.told.at(-1).kind, w.told.at(-1).why], ['shut', 'owner']);
  const n = w.told.length;
  await p.looks(3);
  assert.equal(w.told.length, n);
});

test('no push for a card that goes in by itself; one after the yes is over', async t => {
  const w = await world(t, { at: new Date(2026, 11, 23, 18, 0).getTime() });
  const p = await w.start();
  const tap = tappedLine(w, A, { from: A }); // the process that began it ran A
  await writeFile(w.path, JSON.stringify({ v: 2, id: '0123456789abcdef', device: PHONE, at: w.clock.t - HOUR, until: SEVEN, ended: null, going: { ref: tap.ref, at: tap.at, taken: false } }), { mode: 0o600 });
  await p.ledger.append(tap);
  const q = await w.start();
  await settle();
  w.hold = 'drill';
  w.land(B);
  await q.looks(3);
  assert.deepEqual([w.pushes, q.card().pushWait], [[], 'timed']);
  await q.yes.stop({ id: '0123456789abcdef' });
  await q.looks(1);
  assert.equal(w.pushes.length, 1);
  assert.equal(p.yes.look(), 'off', 'a file that appears beside a running server is not taken up');
});

test('for the fire drill: whether the next start would run other code, read afresh, and unknown when it cannot be told', async t => {
  const w = await world(t);
  const p = await w.start();
  const look = async () => { const r = await p.loop.lookLanded(); assert.equal(p.loop.landed(), r); return r; };
  assert.equal(p.loop.landed(), 'unknown', 'before any look');
  assert.equal(await look(), 'none');
  w.head = B;
  assert.equal(await look(), 'waiting', 'with no look of the loop\'s own yet, and no card');
  for (const why of ['not-pushed', 'not-ancestor']) { w.why = why; assert.equal(await look(), 'waiting', why); }
  for (const why of ['dirty-tree', 'not-main']) for (const head of [A, B]) { w.why = why; w.head = head; assert.equal(await look(), 'unknown', why); }
  w.why = null; w.head = B; w.files = 0;
  assert.equal(await look(), 'none', 'only the page changed');
  w.killed = true; w.files = 1;
  assert.equal(await look(), 'waiting', 'the heals\' switch does not hide it');
  w.killed = false;
  w.clock.t += LANDED_FRESH_MS;
  assert.equal(p.loop.landed(), 'unknown', 'an old look says nothing');
  // One declined, or one a card waits for, is waiting all the same.
  await p.looks(1);
  await p.loop.decline(p.card().id, 'iPhone');
  assert.equal(await look(), 'waiting');
  w.head = null;
  w.checkoutFails = true;
  assert.equal(await look(), 'unknown');
  w.checkoutFails = false; w.head = 'x';
  const q = await w.start({ headFails: true });
  assert.equal(await q.loop.lookLanded(), 'unknown', 'a commit never read at the start');
});

test('origin/main is read by its full name, and only a full hash counts', async () => {
  assert.deepEqual(upstreamArgs(), ['rev-list', '--max-count=1', 'refs/remotes/origin/main', '--']);
  const asked = [], answers = [`${B}\n`, '', 'origin/main'];
  const c = createCheckoutReader({ gitRead: '/x/git-read', repo: '/x/repo', run: async (g, r, { args }) => { asked.push(args); return answers.shift(); } });
  assert.equal(await c.upstream(), B);
  assert.deepEqual(asked, [upstreamArgs()]);
  await assert.rejects(c.upstream(), e => e.code === 'not-a-commit');
  await assert.rejects(c.upstream(), e => e.code === 'not-a-commit');
});
