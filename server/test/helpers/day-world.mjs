// A machine for loop 3 with both yeses: the night's (lib/updates-yes.mjs) and the day's
// (lib/updates-day.mjs). A fake checkout, launchd, clock and timers; the real yeses, ledger and
// runner on scratch files. A "process" is a new loop over the same files. The same shape as the
// world of test/heal-timed.test.mjs, which has its own on purpose: that file is what holds the
// night's yes to what it was. Nothing here runs launchctl or touches :8322; every commit,
// label and device is invented.
import assert from 'node:assert/strict';
import { mkdtemp, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRestartLoop, RESTART, CLASS } from '../../lib/heal-restart.mjs';
import { createUpdatesYes, endOf, YES_FILE } from '../../lib/updates-yes.mjs';
import { createUpdatesDay, DAY_FILE } from '../../lib/updates-day.mjs';
import { createHealRunner } from '../../lib/heal-runner.mjs';
import { createHealLedger } from '../../lib/heal-ledger.mjs';
import { readHealConfig } from '../../lib/heal.mjs';
import { createSentStore } from '../../lib/sent-store.mjs';
import { createStarts } from '../../lib/starts.mjs';

export const MIN = 60e3, HOUR = 60 * MIN;
export const LABEL = 'com.example.control-room', PID = 4321, PHONE = 'phone-0001';
export const A = 'a1'.repeat(20), B = 'b2'.repeat(20), C = 'c3'.repeat(20), D = 'd4'.repeat(20);
// Local times, so the file passes in any zone.
export const at = (d, h, m = 0, s = 0, ms = 0) => new Date(2026, 11, d, h, m, s, ms).getTime();
export const NOON = at(23, 12, 10);
// A fixed time, long enough for a line's write on a busy disk. test/heal-timed.test.mjs waits for
// the writes themselves instead: do the same here if a test of this world fails now and then.
export const settle = () => new Promise(r => setTimeout(r, 60));
// A restart somebody tapped for, begun now and not closed.
export const tappedLine = (w, expected, x = {}) => ({ at: w.clock.t, class: CLASS, action: RESTART, tier: 'T2', target: 'control-room', outcome: 'verifying', why: 'tapped', ref: 'f'.repeat(16), from: D, expected, failing: [], ...x });

// `withDay: false` makes each loop with no day's yes at all, as the server made it before there
// was one. The two holds that came with the day's yes (`dayHold`) are the night's too since
// 12-25, so they are always handed in; `w.startWas` is what a start that no update explains was.
export async function world(t, { at: start = NOON, withDay = true } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'day-world-'));
  t.after(async () => { await chmod(join(dir, 'data'), 0o700).catch(() => {}); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  const settings = readHealConfig({ heal: { enabled: true, targets: { 'control-room': { label: LABEL, actions: [RESTART] } } } });
  // What every process sees: the machine.
  const w = { dir, clock: { t: start }, head: A, upstream: null, why: null, files: 1, changes: {}, updates: {}, cardOpen: false, sending: 0, hold: null, dayHold: null, dayHoldAsked: 0, releasing: false, may: true, killed: false, failing: [], pid: PID, programFails: null, told: [], pushes: [], logs: [], runs: [], tellAnswer: 'made', made: new Set(), upstreamFails: false, starts: 0, ids: 0, asks: 0, startWas: 'start', launchdRuns: 1 };
  w.path = join(dir, YES_FILE);
  w.dayPath = join(dir, DAY_FILE);
  w.start = async ({ firstPass = Promise.resolve({ failed: [] }) } = {}) => {
    const p = { timers: [] };
    const ledger = createHealLedger({ path: join(dir, 'data', 'heals.json'), now: () => w.clock.t });
    const heal = createHealRunner({ settings, ledger, launchctlPrint: async () => { throw new Error('none'); }, killed: () => w.killed, now: () => w.clock.t, log: () => {} });
    const newId = () => (++w.ids).toString(16).padStart(16, '0');
    p.yes = createUpdatesYes({ path: w.path, now: () => w.clock.t, log: l => w.logs.push(l), approver: () => w.may, onChange: () => p.loop.yesChanged(), newId });
    p.yes.load();
    p.day = withDay ? createUpdatesDay({ path: w.dayPath, now: () => w.clock.t, log: l => w.logs.push(l), approver: () => w.may, mayGive: () => p.loop.dayMay(), onChange: () => p.loop.yesChanged(), newId }) : null;
    p.day?.load();
    p.ledger = ledger;
    await heal.load();
    p.loop = createRestartLoop({
      settings, ledger, status: () => heal.status(), killed: () => ({ there: w.killed, why: w.killed ? 'file' : 'missing' }),
      git: {
        head: async () => { w.atHead?.(); return w.head; },
        // `w.why` may be a function, asked at each read: what the checkout is at that one.
        checkout: async from => { if (from === null) throw new Error('x'); const why = typeof w.why === 'function' ? w.why() : w.why; return { head: w.head, why }; },
        upstream: async () => { if (w.upstreamFails) throw new Error('x'); return w.upstream ?? w.head; },
        changed: async (from, to) => w.changes[to] ?? { files: w.files, merges: 1 },
        updates: async (from, to) => w.updates[to] ?? []
      },
      // As launchd prints its job: `w.print` is a test's own (a function may throw), else the pid and how often it ran.
      launchctlPrint: async () => (typeof w.print === 'function' ? w.print() : `\tstate = running\n\truns = ${w.launchdRuns}\n\tpid = ${w.pid}\n`),
      runProgram: async () => { w.runs.push(w.head); if (w.programFails) throw w.programFails; },
      self: { label: LABEL, launchd: true, pid: PID },
      // `w.onStarts` is a test's own answer to "which starts came before this one".
      onCommit: c => (typeof w.onStarts === 'function' ? w.onStarts(c) : p.noted = createStarts({ on: true, store: createSentStore(join(dir, 'data', 'starts.json')), startedAt: w.clock.t + ++w.starts, log: l => w.logs.push(l) }).note(c)),
      firstPass: () => firstPass, failingNow: () => w.failing, startedAt: w.clock.t, now: () => w.clock.t, log: l => w.logs.push(l),
      openCard: () => w.cardOpen, sending: () => w.sending, pageBuild: () => ({ state: 'current', behind: null }),
      yes: p.yes, releasing: () => w.releasing, timedHold: () => { if (w.hold === 'throws') throw new Error('x'); return w.hold; },
      dayHold: () => { w.dayHoldAsked++; if (w.dayHold === 'throws') throw new Error('x'); return w.dayHold; },
      ...(withDay ? { day: p.day, startWas: () => { if (w.startWas === 'throws') throw new Error('x'); return w.startWas; } } : {}),
      // The events' ledger: one it has made is known to every later process.
      tell: async line => {
        w.asks++; // every line offered, also one his events know already
        const key = `${line.ref}:${line.kind}`;
        if (w.made.has(key)) return { status: 'known' };
        if (w.tellAnswer === 'made') w.made.add(key);
        w.told.push(line); w.onTell?.(line);
        return { status: w.tellAnswer, ...(line.kind === 'going' && line.timed && w.tellAnswer === 'made' ? { taken: true } : {}) }; // lib/restart-line.mjs
      },
      notify: async (m, o) => { w.pushes.push([m, o?.priority]); return w.pushed ? w.pushed(m) : { sent: true }; },
      defer: (fn, ms) => { const d = { fn, at: w.clock.t + ms, done: false }; p.timers.push(d); return d; }
    });
    p.lines = () => ledger.lines().filter(l => l.class === CLASS && l.outcome !== 'proposed');
    p.outcomes = () => p.lines().map(l => [l.outcome, l.why]);
    p.card = () => p.loop.view().proposals[0] ?? null;
    p.night = () => p.loop.view().night;
    p.dayLine = () => p.loop.view().day;
    p.run = async ms => {
      const end = w.clock.t + ms;
      for (;;) {
        const d = p.timers.filter(x => !x.done && x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!d) break;
        w.clock.t = Math.max(w.clock.t, d.at);
        d.done = true;
        await d.fn();
      }
      w.clock.t = end;
    };
    // One look a minute, as the server has it, with what falls due in between.
    p.looks = async (n = 1) => { for (let i = 0; i < n; i++) { await p.loop.pass(); await p.run(MIN); } };
    // The night's yes, as its route gives it; the day's, as its row in Switches does.
    p.allow = async () => { const r = await p.yes.grant({ device: PHONE, until: endOf(w.clock.t) }); assert.equal(r.ok, true, JSON.stringify(r)); return r.yes; };
    p.turnOn = async () => { const r = await p.day.row.set('on', { device: PHONE }); assert.equal(r.ok, true, JSON.stringify(r)); await settle(); return p.day.current(); };
    w.last = p;
    await p.loop.start();
    await p.noted?.catch(() => {}); // its own start is on disk before a test starts the next process
    return p;
  };
  // Commit `to` lands, on origin/main too.
  w.land = to => { w.head = to; };
  // The row is on and a card is open, at the look before the one that acts.
  w.ready = async (to = B) => { const p = await w.start(); const y = await p.turnOn(); w.land(to); await p.loop.pass(); await settle(); return { p, y }; };
  w.kinds = () => w.told.map(l => `${l.kind}${l.day === true ? '-day' : ''}`);
  return w;
}
