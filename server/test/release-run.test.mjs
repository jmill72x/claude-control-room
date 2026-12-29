// "Release from the phone" (build 34; NEXT §198): lib/release-card.mjs and lib/release-run.mjs.
// The three faults they must not have: a tap that starts another release than the one shown, a
// page that says "in place" when it is not, and a release beside something else. A fake stands
// in for the script (its `--card` answer, its process and the state file it would write); every
// folder is a scratch one and every id, title and name is invented. The real script never runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { chmodSync, linkSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bootTime, createRelease, outcomeOf, readReleaseConfig, releaseEnv, releasePlaces, runsGoing, ORPHAN_MS, PASS_MS, STANDING_ASKED_MS, STANDING_EVERY_MS, SHOWN_MS, STUCK_MS, STUCK_START_MS, STUCK_TESTS_MS, CARD_EVERY_MS, TELL_FOR_MS } from '../lib/release-run.mjs';
import { BOUND_KEYS, parseCard, pinnedCommit, readOffer, readState } from '../lib/release-card.mjs';
import { HOLD_WORDS, OUTCOMES, RELEASE_WORDS, RESTART_WORDS, STUCK_PUSH, endedPush } from '../lib/release-text.mjs';
import { createSentStore } from '../lib/sent-store.mjs';

const T0 = new Date(2026, 11, 23, 14, 0).getTime();
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const hex = (c, n = 40) => c.repeat(n);
const NEW = hex('a'), OLD = hex('b'), TREE = hex('c'), CHAT = hex('d', 64), OTHER = hex('e');
const SECRET = 'line 12 of /Users/someone/private';
const folders = [];
test.after(() => { for (const d of folders) rmSync(d, { recursive: true, force: true }); });

const bind = r => createHash('sha256').update(JSON.stringify(BOUND_KEYS.map(k => r[k]))).digest('hex');
function record(over = {}) {
  const r = {
    v: 1, commit: NEW, tree: TREE, chat: CHAT, was: OLD, finishing: false, verdict: 'GO', counts: '0C/0H/1M/2L', report: 'review-one.md', report_sha256: hex('f', 64),
    changes: 2, titles: ['Second invented change', 'First invented change'], chat_changes: false, instructions_change: false, restart_needed: false,
    running: OLD, tests_seconds: 1800, last_pin_hours: 9, quiet: [], moved: over.finishing === true, needs_mini: false, complete: false, ...over
  };
  return { ...r, bound: over.bound ?? bind(r) };
}

test('a Mac that will not say when it started counts every live pid as this start\'s, and breaks nothing', () => {
  assert.ok(Math.abs(bootTime(() => 100) - (Date.now() - 100e3)) < 2000);
  assert.equal(bootTime(() => { throw new Error('EPERM'); }), 0);
});

function world(x = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'release-'));
  folders.push(dir);
  const pin = join(dir, 'pin'), gitdir = join(dir, 'gitdir'), folder = join(dir, 'state');
  for (const d of [pin, join(pin, 'bin'), gitdir, folder]) mkdirSync(d, { mode: 0o700 });
  writeFileSync(join(pin, 'bin', 'release'), '#!/bin/false\n', { mode: 0o755 });
  writeFileSync(join(pin, '.git'), `gitdir: ${gitdir}\n`);
  const w = {
    dir, t: T0, boot: T0 - 10 * HOUR, on: true, killed: false, alive: new Set(), nextPid: 4100, calls: [], children: [], alerts: [], told: [], logs: [], tellStatus: 'made',
    runs: { known: true, n: 0 }, cards: 0, drill: false, restart: false, recover: false, restarted: null, table: new Map(), says: {}, record: record(), exit: 0, raw: null, onCard: null, spawnThrows: false, onSave: null,
    ...x
  };
  w.places = { file: '/bin/false', script: join(pin, 'bin', 'release'), cwd: dir, pin, offer: join(folder, 'offer'), state: join(folder, 'state.json') };
  w.pinAt = c => writeFileSync(join(gitdir, 'HEAD'), `${c}\n`);
  w.pinAt(OLD);
  w.offer = (commit = NEW, at = null) => { writeFileSync(w.places.offer, `${commit}\n`, { mode: 0o600 }); chmodSync(w.places.offer, 0o600); const s = (at ?? w.t - MIN) / 1000; utimesSync(w.places.offer, s, s); };
  w.state = (over = {}) => {
    const s = { v: 1, run: hex('1', 16), pid: 4100, started: Math.floor(w.t / 1000), updated: Math.floor(w.t / 1000), commit: NEW, tree: TREE, chat: CHAT, was: OLD, finishing: false, restart_needed: false, step: 'checks', done: [], ending: null, code: '', line: SECRET, left_running: null, step_at: Math.floor(w.t / 1000), moved: false, needs_mini: false, child: null, ...over };
    for (const k of Object.keys(s)) if (s[k] === undefined) delete s[k];
    writeFileSync(`${w.places.state}.new`, JSON.stringify(s), { mode: 0o600 });
    renameSync(`${w.places.state}.new`, w.places.state);
  };
  const file = createSentStore(join(dir, 'release.json'));
  w.writing = 0;
  w.store = { read: file.read, write: async v => { if (w.saveFails) throw Object.assign(new Error('full'), { code: 'ENOSPC' }); w.writing++; try { await file.write(v); } finally { w.writing--; } await w.onSave?.(); } };
  w.ledger = () => { try { return JSON.parse(readFileSync(join(dir, 'release.json'), 'utf8')); } catch { return {}; } };
  w.spawn = (f, args, opts) => {
    if (w.spawnThrows) throw Object.assign(new Error('no'), { code: 'EAGAIN' });
    w.calls.push({ f, args, opts, ledger: w.ledger() });
    writeSync(opts.stdio[1], `${SECRET}\n`);
    const child = new EventEmitter();
    child.pid = w.nextPid++;
    child.unref = () => {};
    w.alive.add(child.pid);
    child.end = code => { w.alive.delete(child.pid); child.emit('exit', code, null); };
    w.children.push(child);
    return child;
  };
  w.runCard = async o => {
    w.asked = (w.asked ?? 0) + 1;
    w.lastAsk = o;
    await w.onCard?.(w.asked);
    const own = w.says[o.args.at(-1)]; // what it says of one commit alone, whatever it says of the rest
    if (own !== undefined) { (w.askedOf ??= []).push(o.args.at(-1)); return own; }
    return { exit: w.exit, stdout: w.raw ?? `${JSON.stringify(w.record)}\n` };
  };
  w.no = (code, over = {}) => { w.exit = 1; w.raw = `${JSON.stringify({ v: 1, commit: NEW, stopped: code, words: 'words', detail: SECRET, moved: false, needs_mini: false, ...over })}\n`; };
  w.yes = (over = {}) => { w.exit = 0; w.raw = null; w.record = record(over); };
  // `--card` on one commit: no card, and where that release is now.
  w.stands = (commit, over = {}) => { w.says[commit] = { exit: 1, stdout: `${JSON.stringify({ v: 1, commit, stopped: 'not-ahead', words: 'words', detail: SECRET, moved: false, needs_mini: false, quiet: [], ...over })}\n` }; };
  w.make = () => createRelease({
    home: dir, places: w.places, outDir: join(dir, 'out'), store: w.store, enabled: () => w.on, killed: () => w.killed,
    checks: { runs: () => w.runs, cards: () => w.cards, drill: () => w.drill, restart: () => w.restart, recover: () => w.recover },
    now: () => w.t, bootAt: () => w.boot, isAlive: p => w.alive.has(p), spawn: w.spawn, runCard: w.runCard, env: { USER: 'someone', LOGNAME: 'someone', TMPDIR: '/tmp/x/', PATH: '/x', SECRET_TOKEN: 'x' },
    processes: async () => { if (w.table === null) throw new Error('ps failed'); return w.table; },
    tell: async f => { w.told.push(f); return { status: w.tellStatus }; }, alert: async m => { w.alerts.push(m); }, restartedAt: () => w.restarted, waitMs: x.waitMs ?? 2000, log: l => w.logs.push(l)
  });
  w.release = w.make();
  // What the file shows is there a moment before the server's own save is through: then it is, too.
  w.until = async (f, what = 'it') => { for (let i = 0; i < 400; i++) { if (w.writing === 0 && f()) { await new Promise(ok => setImmediate(ok)); return; } await new Promise(ok => setTimeout(ok, 5)); } assert.fail(`${what} never came`); };
  // What the page sees once a look that was due has been made.
  w.see = async () => { w.release.view(); await w.release.looked(); return w.release.view(); };
  // The page's whole way: it shows the card, then Face ID passes and the start is asked for.
  w.tap = async (bound = null) => {
    const b = bound ?? (await w.see()).card?.bound;
    const f = await w.release.fresh(b);
    if (!f.ok) return f;
    const g = await w.release.fresh(b);
    return g.ok ? w.release.start({ card: g.card, by: 'Kitchen iPhone' }) : g;
  };
  // A run started by a tap; its state file as the script would leave it, then its exit.
  // `says`: what --card says of it from its end on, there before the first look.
  w.run = async (over = {}, exit = 0, says = null) => {
    const r = await w.tap();
    assert.equal(r.ok, true, r.code);
    const child = w.children.at(-1);
    if (over !== null) w.state({ pid: child.pid, ...over });
    if (says !== null) w.stands(NEW, says);
    child.end(exit);
    return child;
  };
  w.ended = () => w.until(() => w.ledger().starts?.at(-1)?.toldAt > 0, 'the end');
  w.offer();
  return w;
}

// ---- what the script says ----

test('an offer is exactly one: a 0600 file of 40 hex and a newline', () => {
  const w = world();
  assert.deepEqual(readOffer(w.places.offer), { commit: NEW, at: T0 - MIN });
  for (const [name, text, mode] of [['short', NEW, 0o600], ['upper', `${NEW.toUpperCase()}\n`, 0o600], ['two', `${NEW}\n\n`, 0o600], ['open', `${NEW}\n`, 0o644], ['space', `${NEW} `, 0o600], ['empty', '', 0o600]]) {
    const p = join(w.dir, name);
    writeFileSync(p, text, { mode });
    chmodSync(p, mode);
    assert.equal(readOffer(p), null, name);
  }
  symlinkSync(w.places.offer, join(w.dir, 'link'));
  assert.equal(readOffer(join(w.dir, 'link')), null);
  linkSync(w.places.offer, join(w.dir, 'second'));
  assert.equal(readOffer(w.places.offer), null, 'a file with a second name');
  assert.equal(readOffer(join(w.dir, 'missing')), null);
  assert.equal(readOffer(w.dir), null, 'a folder');
});

test('a card is taken only whole; a field that is not as the contract says is no card', () => {
  const line = r => `${JSON.stringify(r)}\n`;
  const ok = parseCard(line(record()), 0, NEW);
  assert.equal(ok.kind, 'card');
  assert.equal(ok.card.bound, record().bound, 'the hash is the script\'s own');
  assert.equal(parseCard(line(record({ titles: ['Café … “quoted” 🙂', 'b'] })), 0, NEW).kind, 'card', 'a title with other letters is no trouble: nothing is hashed here');
  const bad = {
    commit: OTHER, tree: 'x', chat: hex('d'), was: NEW, finishing: 'no', verdict: 'NO-GO', counts: '0C/1H/0M/0L', report: '', report_sha256: '', changes: 0, titles: [], chat_changes: null, instructions_change: 1, restart_needed: undefined,
    running: 'x', tests_seconds: -1, last_pin_hours: 1.5, quiet: null, bound: 'x', v: 2
  };
  for (const [k, v] of Object.entries(bad)) assert.equal(parseCard(line({ ...record(), [k]: v }), 0, NEW).kind, 'none', k);
  assert.equal(parseCard(line(record({ counts: '1C/0H/0M/0L' })), 0, NEW).kind, 'none');
  assert.equal(parseCard(line(record({ titles: ['a', 'b', 'c'] })), 0, NEW).kind, 'none', 'more titles than changes');
  assert.equal(parseCard(line(record()) + line(record()), 0, NEW).kind, 'none', 'two lines');
  for (const exit of [2, null, 137]) assert.equal(parseCard(line(record()), exit, NEW).kind, 'none');
  assert.equal(parseCard('Traceback (most recent call last):\n', 1, NEW).kind, 'none');
  assert.deepEqual(parseCard(line(record({ quiet: ['load', 'moon', 'load'] })), 0, NEW).card.quiet, ['load', 'other'], 'a word this server does not know is not quiet');
  const no = parseCard(line({ v: 1, commit: NEW, stopped: 'verdict', words: 'x', detail: 'd', moved: null, needs_mini: false }), 1, NEW);
  assert.deepEqual([no.kind, no.code, no.moved, no.mini], ['no', 'verdict', null, false]);
  // What is not quiet, at exit 1 too: null when the record has no list, never an empty one.
  const quietAt1 = quiet => { const r = parseCard(line({ v: 1, commit: NEW, stopped: 'origin', moved: null, needs_mini: false, quiet }), 1, NEW); return r.kind === 'no' ? r.quiet : r.kind; };
  assert.deepEqual([undefined, [], ['release-pin'], ['unknown'], ['load', 'moon'], [7], 'release-pin', null, {}].map(quietAt1), [null, [], ['release-pin'], ['other'], ['load', 'other'], ['other'], 'none', 'none', 'none']);
  // A record that does not say where the release is, is none: that is read as "the machine".
  for (const over of [{ moved: undefined }, { needs_mini: undefined }, { moved: 'no' }, { needs_mini: null }]) assert.equal(parseCard(line({ v: 1, commit: NEW, stopped: 'verdict', moved: false, needs_mini: false, ...over }), 1, NEW).kind, 'none', JSON.stringify(over));
  for (const over of [{ moved: true }, { moved: undefined }, { needs_mini: true }, { complete: undefined }]) assert.equal(parseCard(line(record(over)), 0, NEW).kind, 'none', JSON.stringify(over));
});

test('the state file, whole or not at all; one that says nothing usable is not "nothing runs"', () => {
  const w = world();
  assert.equal(readState(w.places.state).kind, 'none');
  w.state();
  assert.deepEqual([readState(w.places.state).state.moved, readState(w.places.state).state.child], [false, null]);
  w.state({ moved: null, needs_mini: true, child: { pid: 5, started: 7, what: SECRET } });
  const { state } = readState(w.places.state);
  assert.deepEqual([state.moved, state.mini, state.child], [null, true, { pid: 5, started: 7000 }]);
  for (const over of [{ moved: undefined }, { needs_mini: undefined }, { step_at: undefined }, { child: undefined }, { child: { pid: 0, started: 1 } }, { child: { pid: 9 } },{ v: 2 }, { run: 'x' }, { pid: 1 }, { step: 'dance' }, { ending: 'fine' }, { commit: '' }, { started: 'now' }]) { w.state(over); assert.equal(readState(w.places.state).kind, 'unreadable', JSON.stringify(over)); }
  writeFileSync(w.places.state, '{');
  assert.equal(readState(w.places.state).kind, 'unreadable');
  assert.deepEqual(w.release.holds(null).map(h => h.key), ['state']);
});

test('the commit the release folder stands on is read from its own HEAD, or not known', () => {
  const w = world();
  assert.equal(pinnedCommit(w.places.pin), OLD);
  writeFileSync(join(w.places.pin, '.git'), 'nothing\n');
  assert.equal(pinnedCommit(w.places.pin), null);
});

// ---- off ----

test('with no offer, no script, the switch off or the kill file there: one word, and the script is never run', async () => {
  const w = world();
  const bare = { on: false, run: null, ended: null, card: null, holds: [], checking: false };
  w.on = false;
  assert.deepEqual(await w.see(), bare);
  assert.equal((await w.release.fresh(record().bound)).code, 'off');
  w.on = true; w.killed = true;
  assert.deepEqual(await w.see(), bare);
  w.killed = false;
  renameSync(w.places.script, `${w.places.script}.gone`);
  assert.deepEqual(await w.see(), bare);
  renameSync(`${w.places.script}.gone`, w.places.script);
  chmodSync(w.places.script, 0o777);
  assert.deepEqual(await w.see(), bare, 'a script others can write is no script');
  chmodSync(w.places.script, 0o755);
  unlinkSync(w.places.offer);
  assert.deepEqual(await w.see(), { ...bare, on: true, still: null });
  assert.equal(w.asked, undefined);
  assert.deepEqual([readReleaseConfig({}).on, readReleaseConfig({ release: { enabled: true } }).on, readReleaseConfig({ release: { enabled: 'yes' } }).on, readReleaseConfig({ release: true }).on], [false, true, false, false]);
  assert.equal(readReleaseConfig({ release: { enabled: 'yes', dir: '/x' } }).problems.length, 2);
});

// ---- the card and the tap ----

test('the look at the switch: at once and without a page, and only when a page would have been given one', async () => {
  const w = world({ on: false });
  w.release.lookNow();
  await w.release.looked();
  assert.equal(w.asked ?? 0, 0, 'switched off, nothing is asked');
  w.on = true;
  w.release.lookNow();
  w.release.lookNow();
  await w.release.looked();
  assert.deepEqual([w.asked, w.lastAsk.args.slice(-2)], [1, ['--card', NEW]], 'one look, and nothing but the card is asked for');
  assert.deepEqual([w.release.view().card?.commit, w.calls.length], ['aaaaaaa', 0], 'the card is there for the first page, and nothing was started');
  const slow = world();
  slow.release.lookNow();
  assert.equal(slow.release.view().checking, true, 'a page that asks meanwhile hears that it is being checked');
  await slow.release.looked();
  const none = world();
  rmSync(none.places.offer, { force: true });
  none.release.lookNow();
  await none.release.looked();
  assert.deepEqual([none.asked ?? 0, none.release.view().checking], [0, false], 'nothing offered, nothing to check');
});

test('what a release that was cut off left is being worked out: the page asks as often, and is told that it is no look at a card', async () => {
  const w = world();
  w.state({ pid: 999, step: 'chat', moved: true, started: (T0 - 90 * DAY) / 1000 });
  rmSync(w.places.offer, { force: true });
  const v = w.release.view();
  assert.deepEqual([v.checking, v.cut, v.card, v.run], [true, true, null, null]);
  w.offer();
  const both = w.release.view();
  assert.deepEqual([both.checking, both.cut], [true, undefined], 'an offer that waits for its first card is said');
  assert.equal(world().release.view().cut, undefined);
});

test('the card shows what the script worked out, asked for at most once a minute and at once for a new offer', async () => {
  const w = world();
  const first = w.release.view();
  assert.deepEqual([first.card, first.checking], [null, true], 'nothing is shown before the script has answered');
  const v = await w.see();
  assert.deepEqual(v.card, { bound: record().bound, commit: 'aaaaaaa', changes: 2, titles: ['Second invented change', 'First invented change'], counts: '0C/0H/1M/2L', finishing: false, chatChanges: false, instructionsChange: false, restartNeeded: false, testsSeconds: 1800, lastPinHours: 9, at: T0, button: 'start' });
  assert.deepEqual(w.lastAsk.args, ['-I', w.places.script, '--card', NEW]);
  await w.see(); await w.see();
  assert.equal(w.asked, 1);
  w.t += CARD_EVERY_MS;
  await w.see();
  assert.equal(w.asked, 2);
  w.offer(OTHER);
  w.yes({ commit: OTHER });
  assert.equal(w.release.view().card, null, 'a card for the earlier offer is gone at once');
  assert.equal((await w.see()).card.commit, 'eeeeeee');
  // No card, and why only in the log: a line of the script's never reaches the page.
  w.offer(NEW);
  w.no('verdict');
  const none = await w.see();
  assert.deepEqual([none.card, none.checking], [null, false]);
  assert.ok(!JSON.stringify(none).includes('private') && w.logs.some(l => l.includes('verdict') && l.includes('private')));
  // A character that hides or turns text is made visible.
  w.t += CARD_EVERY_MS;
  w.yes({ titles: ['a\u202eb', 'c'] });
  assert.equal((await w.see()).card.titles[0], 'a⟦U+202E⟧b');
});

test('a tap starts exactly the card shown: the pinned script, the four ids, its own session, a short environment, and the ledger first', async () => {
  const w = world();
  const r = await w.tap();
  assert.equal(r.ok, true);
  const c = w.calls[0];
  assert.deepEqual([c.f, c.args], ['/bin/false', ['-I', w.places.script, '--start', NEW, TREE, CHAT, OLD]]);
  assert.deepEqual([c.opts.cwd, c.opts.detached, c.opts.stdio[0], c.opts.stdio[1] === c.opts.stdio[2], c.opts.shell], [w.dir, true, 'ignore', true, undefined]);
  assert.deepEqual(c.opts.env, { HOME: w.dir, USER: 'someone', LOGNAME: 'someone', TMPDIR: '/tmp/x/' });
  assert.deepEqual([c.ledger.starts.length, c.ledger.starts[0].commit, c.ledger.starts[0].pid], [1, NEW, null], 'written down before it starts');
  assert.deepEqual(w.told, [{ kind: 'started', id: r.id, commit: NEW, at: T0, finishing: false }]);
  assert.equal(w.asked, 3, 'the script is asked before Face ID and again at the tap');
  assert.deepEqual(releaseEnv('/h', {}), { HOME: '/h' });
  const p = releasePlaces('/Users/someone');
  assert.deepEqual([p.file, p.script, p.cwd, p.offer, p.state], ['/Library/Developer/CommandLineTools/usr/bin/python3', '/Users/someone/Projects/.worktrees/jarvis-release/bin/release', '/Users/someone/Projects', '/Users/someone/.local/state/jarvis-os/release/offer', '/Users/someone/.local/state/jarvis-os/release/state.json']);
});

test('any difference from the card shown starts nothing, whichever field it is in, and even with the same hash', async () => {
  const change = { tree: OTHER, chat: hex('9', 64), was: OTHER, finishing: true, counts: '0C/0H/2M/2L', report: 'review-two.md', report_sha256: hex('8', 64), changes: 3, titles: ['Second invented change', 'Another change'], chat_changes: true, instructions_change: true, restart_needed: true };
  for (const [k, v] of Object.entries(change)) {
    for (const bound of [undefined, record().bound]) {
      const w = world();
      const shown = (await w.see()).card.bound;
      w.yes({ [k]: v, ...(bound ? { bound } : {}) });
      const r = await w.release.fresh(shown);
      assert.deepEqual([r.ok, r.code, r.error], [false, 'changed', RELEASE_WORDS.changed], `${k} ${bound ? 'same hash' : ''}`);
    }
  }
  const w = world();
  const shown = (await w.see()).card.bound;
  // Another hash than one this server showed, or none.
  for (const b of [hex('0', 64), null, 'x', undefined]) assert.equal((await w.release.fresh(b)).code, 'changed');
  // Another offer, though the script would still give the same card.
  w.offer(OTHER);
  assert.equal((await w.release.fresh(shown)).code, 'changed');
  // The offer replaced while the script was looking.
  w.offer(NEW);
  w.onCard = async () => { w.offer(OTHER); };
  assert.equal((await w.release.fresh(shown)).code, 'changed');
  w.onCard = null;
  w.offer(NEW);
  // The script gives no card any more.
  w.no('origin');
  assert.equal((await w.release.fresh(shown)).code, 'changed');
  unlinkSync(w.places.offer);
  assert.equal((await w.release.fresh(shown)).code, 'none');
  assert.equal(w.calls.length, 0);
});

test('a script that takes too long to answer starts nothing, then or later', async () => {
  const w = world({ waitMs: 30 });
  const shown = (await w.see()).card.bound;
  let free;
  w.onCard = () => new Promise(ok => { free = ok; });
  assert.equal((await w.release.fresh(shown)).code, 'slow');
  free();
  await new Promise(ok => setTimeout(ok, 30));
  assert.equal(w.calls.length, 0);
});

// ---- the holds ----

test('each thing that is not quiet refuses a start by itself, and what cannot be seen is not quiet', async () => {
  const cases = {
    runs: w => { w.runs = { known: true, n: 2 }; }, unseen: w => { w.runs = { known: false, n: 0 }; }, card: w => { w.cards = 1; }, drill: w => { w.drill = true; }, restart: w => { w.restart = true; }, recover: w => { w.recover = true; },
    'release-pin': w => w.yes({ quiet: ['release-pin'] }), 'jarvis-start': w => w.yes({ quiet: ['jarvis-start'] }), landing: w => w.yes({ quiet: ['landing'] }), load: w => w.yes({ quiet: ['load'] }), clock: w => w.yes({ quiet: ['clock'] }), other: w => w.yes({ quiet: ['moon'] })
  };
  for (const [key, set] of Object.entries(cases)) {
    const w = world();
    set(w);
    const v = await w.see();
    assert.deepEqual(v.holds.map(h => h.key), [key], 'the page says why');
    const r = await w.release.fresh(v.card.bound);
    assert.deepEqual([r.status, r.code, r.error], [409, key, HOLD_WORDS[key]]);
    assert.equal((await w.release.start({ card: { ...record(), quiet: w.record.quiet }, by: 'x' })).code, key, 'and the start looks by itself');
    assert.equal(w.calls.length, 0);
  }
  assert.deepEqual(world({ runs: { known: true, n: 2 } }).release.holds(null), [{ key: 'runs', n: 2 }]);
  for (const over of [{ runs: null }, { runs: { known: true, n: -1 } }, { runs: { known: true } }]) assert.ok(world(over).release.holds(null).some(h => h.key === 'unseen'), JSON.stringify(over));
  for (const over of [{ cards: null }, { drill: null }, { restart: 'no' }, { recover: undefined }]) assert.deepEqual(world(over).release.holds(null).map(h => h.key), ['watch'], JSON.stringify(over));
  const w = world();
  const bare = createRelease({ home: w.dir, places: w.places, outDir: w.dir, store: w.store, enabled: () => true, now: () => T0, log: () => {} });
  assert.deepEqual(bare.holds(null).map(h => h.key), ['unseen', 'watch'], 'with nothing to ask, nothing starts');
});

test('something that begins while the start is written down stops it, and that start counts for nothing', async () => {
  for (const [key, set] of [['card', w => { w.cards = 1; }], ['runs', w => { w.runs = { known: true, n: 1 }; }], ['off', w => { w.on = false; }]]) {
    const w = world();
    const shown = (await w.see()).card.bound;
    w.onSave = async () => { set(w); w.onSave = null; };
    const f = await w.release.fresh(shown);
    const r = await w.release.start({ card: f.card, by: 'x' });
    assert.deepEqual([r.ok, r.code, w.calls.length, w.release.running(), w.ledger().starts], [false, key, 0, false, []]);
  }
  const full = world({ saveFails: true });
  assert.equal((await full.tap()).code, 'unsaved');
  assert.deepEqual([full.calls.length, full.release.running()], [0, false]);
  const no = world({ spawnThrows: true });
  assert.equal((await no.tap()).code, 'spawn');
  assert.deepEqual([no.release.running(), no.ledger().starts, no.told], [false, [], []]);
});

test('two taps at once start one release', async () => {
  const w = world();
  const shown = (await w.see()).card.bound;
  const [a, b] = await Promise.all([w.release.fresh(shown), w.release.fresh(shown)]);
  const r = await Promise.all([w.release.start({ card: a.card, by: 'iPhone' }), w.release.start({ card: b.card, by: 'iPad' })]);
  assert.deepEqual(r.map(x => x.code ?? 'started'), ['started', 'running']);
  assert.equal(w.calls.length, 1);
});

test('two starts for one commit and three a day; finishing a release counts against neither', async () => {
  const w = world();
  for (let i = 0; i < 2; i++) { await w.run({ step: 'tests', ending: 'stopped', code: 'tests', moved: false, needs_mini: false }, 1); await w.ended(); w.t += MIN; }
  assert.deepEqual([(await w.see()).holds.map(h => h.key), (await w.see()).card.button], [['tries'], 'again']);
  assert.equal((await w.tap()).code, 'tries');
  w.offer(OTHER);
  w.yes({ commit: OTHER });
  await w.run({ commit: OTHER, ending: 'stopped', code: 'tests', moved: false }, 1);
  await w.ended();
  w.offer(hex('7')); w.yes({ commit: hex('7') });
  assert.equal((await w.tap()).code, 'day');
  // What only finishes one still may.
  w.yes({ commit: hex('7'), finishing: true });
  w.t += CARD_EVERY_MS;
  assert.deepEqual((await w.see()).holds, []);
  await w.run({ commit: hex('7'), finishing: true, ending: 'stopped', code: 'chat', moved: true }, 1);
  await w.ended();
  assert.equal(w.calls.length, 4);
  // Finishing one first takes nothing from the two either.
  const x = world();
  x.yes({ finishing: true });
  for (let i = 0; i < 3; i++) { await x.run({ finishing: true, ending: 'stopped', code: 'chat', moved: true }, 1); await x.ended(); x.t += MIN; }
  x.yes();
  assert.deepEqual((await x.see()).holds, []);
  assert.equal((await x.tap()).ok, true);
  // A day on the count is over, and the finishing one was never in it.
  w.t += DAY;
  w.offer(hex('6')); w.yes({ commit: hex('6') });
  assert.equal((await w.tap()).ok, true);
});

// ---- while it runs ----

test('while it runs every hold is on, the page reads only the state file, and a second tap finds it taken', async () => {
  const w = world();
  assert.equal(w.release.running(), false);
  await w.tap();
  assert.equal(w.release.running(), true, 'before the script wrote anything');
  const asked = w.asked;
  assert.deepEqual(w.release.view().run, { commit: 'aaaaaaa', step: 'lock', minutes: 0, of: 30, by: 'Kitchen iPhone', finishing: false, early: false, stuck: false });
  w.state({ pid: 4100, step: 'tests' });
  w.t += 12 * MIN + 1000;
  const v = await w.see();
  assert.deepEqual([v.run.step, v.run.minutes, v.run.of, v.card, v.ended], ['tests', 12, 30, null, null]);
  assert.equal(w.asked, asked, 'the pinned script may be half written: it is not run');
  assert.equal((await w.release.fresh(record().bound)).code, 'running');
  assert.match(w.release.restartHold(), /^A release is running\./);
  // Switched off in the middle: it goes on, it is still shown, and the holds stay.
  w.on = false;
  assert.deepEqual([w.release.running(), w.release.view().run.step], [true, 'tests']);
});

test('a release begun at the machine is seen and held for as well', async () => {
  const w = world();
  w.alive.add(777);
  w.state({ pid: 777, step: 'tests' });
  assert.deepEqual([w.release.running(), w.release.view().run.by, w.release.view().run.of], [true, null, null]);
  w.boot = T0 + MIN;
  assert.equal(w.release.running(), false, 'begun before the Mac last started: dead, whatever that pid is now');
});

test('a run is followed over a restart of this server', async () => {
  const w = world();
  await w.tap();
  w.state({ pid: 4100, step: 'tests' });
  const next = w.make();
  assert.equal(await next.load(), 1);
  assert.deepEqual([next.running(), next.view().run.by], [true, 'Kitchen iPhone']);
  w.state({ pid: 4100, step: 'end', ending: 'ready', moved: true });
  w.pinAt(NEW);
  await next.pass();
  assert.equal(next.running(), true, 'its process still lives');
  w.alive.delete(4100);
  await next.pass();
  assert.deepEqual([next.running(), next.view().ended.outcome], [false, 'ready']);
  // The server stopped before it could write the pid down: the state file has it.
  const x = world();
  await x.tap();
  x.state({ pid: 4100 });
  const kept = x.ledger();
  kept.starts[0].pid = null;
  await x.store.write(kept);
  const again = x.make();
  await again.load();
  assert.equal(again.running(), true);
  x.alive.clear();
  x.state({ pid: 4100, step: 'tests', ending: 'stopped', code: 'tests' });
  await again.pass();
  await x.ended();
  assert.equal(x.ledger().starts[0].outcome, 'before', 'its own end, not "it did not start"');
  // And with nothing that says it began, it did not.
  const y = world();
  await y.tap();
  const k = y.ledger();
  k.starts[0].pid = null;
  await y.store.write(k);
  y.alive.clear();
  const third = y.make();
  await third.load();
  await y.ended();
  assert.equal(third.running(), false);
  assert.equal(y.ledger().starts[0].outcome, 'unstarted');
});

// ---- how it ends ----

test('each ending the script has: its outcome, one push in fixed words, one line for the lead, never a line of the script\'s', async () => {
  const cases = [
    ['ready', { ending: 'ready', step: 'end', moved: true }, 0, true],
    ['untested', { ending: 'in-place-untested', step: 'end', code: 'dry-untested', moved: true }, 4, true],
    ['failed', { ending: 'in-place-failed', step: 'end', code: 'dry-failed', moved: true }, 5, true],
    ['before', { ending: 'stopped', step: 'checks', code: 'not-quiet', moved: false, needs_mini: false }, 1, false],
    ['before', { ending: 'stopped', step: 'tests', code: 'tests', moved: false, needs_mini: false }, 1, false],
    ['after', { ending: 'stopped', step: 'chat', code: 'chat-slow', moved: true, needs_mini: false }, 1, true],
    ['after', { ending: 'stopped', step: 'instructions', code: 'instructions-edited', moved: true }, 1, true],
    ['untested', { ending: 'in-place-untested', step: 'end', code: 'dry-slow', moved: true, left_running: 77 }, 4, true],
    ['before', { ending: 'stopped', step: 'tests', code: 'pin-refused', moved: false }, 1, false],
    ['before', { ending: 'stopped', step: 'checks', code: 'some-new-code', moved: false }, 1, false],
    ['mini', { ending: 'stopped', step: 'tests', code: 'error', moved: null }, 1, true],
    ['mini', { ending: 'stopped', step: 'final', code: 'final', moved: true, needs_mini: true }, 1, true],
    ['mini', { ending: 'stopped', step: 'tests', code: 'move', moved: null, needs_mini: true }, 1, true],
    ['mini', { ending: 'stopped', step: 'checks', code: 'old-pin', moved: true }, 1, true],
    ['mini', { ending: 'stopped', step: 'checks', code: 'pin-state', moved: null, needs_mini: true }, 1, false]
  ];
  for (const [outcome, over, exit, moved] of cases) {
    const w = world();
    if (moved) w.pinAt(NEW);
    const child = await w.run(over, exit);
    await w.ended();
    assert.equal(w.release.running(), false);
    const at = `${outcome} ${over.code}`;
    assert.equal(w.ledger().starts[0].exit, exit, at);
    assert.deepEqual(w.alerts, [endedPush({ outcome })], at);
    assert.deepEqual([w.told[1].kind, w.told[1].outcome, w.told[1].cut, w.told[1].code, w.told[1].step], ['done', outcome, false, over.code ?? '', over.step], at);
    const v = await w.see();
    assert.deepEqual([v.ended.outcome, v.ended.cut, v.ended.commit], [outcome, false, 'aaaaaaa'], at);
    assert.ok(!/private/.test(JSON.stringify([v, w.alerts, w.told])), at);
    child.end(0);
    await new Promise(ok => setTimeout(ok, 5));
    assert.equal(w.alerts.length, 1, 'one push, however often the end is seen');
  }
});

test('"in place" is said only when the exit code and the release folder say so too', async () => {
  for (const [name, over, exit, pin] of [['another exit', { ending: 'ready' }, 1, NEW], ['the folder stands elsewhere', { ending: 'ready' }, 0, OLD], ['a failed start with exit 0', { ending: 'in-place-failed' }, 0, NEW], ['untested, elsewhere', { ending: 'in-place-untested' }, 4, OLD]]) {
    const w = world();
    w.pinAt(pin);
    await w.run({ step: 'end', moved: true, ...over }, exit);
    await w.ended();
    assert.equal(w.ledger().starts[0].outcome, 'unsure', name);
    assert.ok(w.alerts.every(m => !/is in place/.test(m)), name);
    const v = await w.see();
    assert.ok(v.ended === null || v.ended.outcome === 'unsure', `${name}: ${JSON.stringify(v.ended)}`);
  }
  // Later: rolled back at the machine, it is no longer said; a folder that can't be read, not sure.
  const w = world();
  w.pinAt(NEW);
  await w.run({ ending: 'ready', step: 'end', moved: true }, 0);
  await w.ended();
  assert.equal((await w.see()).ended.outcome, 'ready');
  w.pinAt(OLD);
  assert.equal((await w.see()).ended, null);
  writeFileSync(join(w.places.pin, '.git'), 'x');
  assert.equal((await w.see()).ended.outcome, 'unsure');
});

test('a script that never wrote its state did not start: exit 2, 3, 1 with nothing written, and one that belongs to another run', async () => {
  for (const [exit, state] of [[2, null], [3, { pid: 999, step: 'tests' }], [1, null], [0, { pid: 4100, commit: OTHER, ending: 'ready' }], [0, { pid: 4100, started: T0 / 1000 - 600, ending: 'ready' }]]) {
    const w = world();
    const r = await w.tap();
    if (state) w.state(state);
    assert.equal(r.ok, true);
    w.children[0].end(exit);
    await w.ended();
    assert.deepEqual([w.ledger().starts[0].outcome, w.alerts], ['unstarted', [endedPush({ outcome: 'unstarted' })]], `exit ${exit}`);
    if (state?.pid !== 999) assert.equal((await w.see()).ended.outcome, 'unstarted');
  }
});

test('a script gone in its tests leaves release-pin going alone: that is still this release, and the script is not asked', async () => {
  const w = world();
  await w.tap();
  const asked = w.asked;
  w.alive.add(5200);
  w.state({ step: 'tests', moved: null, child: { pid: 5200, started: T0 / 1000, what: 'release-pin' } });
  w.children[0].end(null);
  for (let i = 0; i < 3; i++) { w.t += MIN; await w.release.pass(); }
  assert.deepEqual([w.release.running(), w.release.view().run.early, w.alerts, w.asked], [true, true, [], asked]);
  assert.match(w.release.restartHold(), /running/);
  // Over a restart of this server as well.
  const next = w.make();
  await next.load();
  await next.pass();
  assert.deepEqual([next.running(), w.asked, w.ledger().starts[0].endedAt], [true, asked, null]);
  // It ends, and it had moved the pin.
  w.alive.delete(5200);
  w.yes({ finishing: true });
  await next.pass();
  await w.ended();
  assert.deepEqual([next.running(), w.alerts], [false, [endedPush({ outcome: 'after', cut: true })]]);
  // The same pid from before the Mac last started is another program.
  const x = world();
  x.alive.add(5200);
  x.state({ pid: 999, step: 'tests', moved: null, child: { pid: 5200, started: (x.boot - HOUR) / 1000, what: 'release-pin' } });
  await x.release.pass();
  assert.equal(x.release.running(), false);
});

test('a run cut off is not "nothing moved": every hold stays while release-pin works on, then the script says what moved', async () => {
  const w = world();
  await w.tap();
  w.state({ step: 'tests', moved: null });
  w.record = record({ quiet: ['release-pin'] });
  w.children[0].end(null);
  await w.until(() => w.ledger().judged !== undefined);
  assert.equal(w.release.running(), true, 'its pid is gone and release-pin is not');
  assert.deepEqual([w.alerts, w.release.view().run.early], [[], true]);
  assert.match(w.release.restartHold(), /running/);
  await w.release.pass();
  w.t += MIN;
  w.yes({ finishing: true });
  await w.release.pass();
  await w.ended();
  assert.equal(w.release.running(), false);
  assert.deepEqual([w.ledger().starts[0].outcome, w.ledger().starts[0].cut], ['after', true]);
  assert.deepEqual(w.alerts, [endedPush({ outcome: 'after', cut: true })]);
  const v = await w.see();
  assert.deepEqual([v.ended.outcome, v.ended.cut, v.card.button], ['after', true, 'finish']);
});

test('one begun at the machine and cut off holds everything until the script has said what it left; its end is read once', async () => {
  const w = world();
  w.state({ pid: 999, step: 'chat', moved: true });
  assert.equal(w.release.running(), true, 'nothing of it lives, and nobody has asked yet');
  assert.equal(w.release.view().run.early, true);
  w.yes({ finishing: true });
  await w.release.pass();
  assert.equal(w.release.running(), false);
  assert.equal(w.release.restartHold(), RESTART_WORDS.after, 'also with another commit in the folder: only the script can say that nothing is left');
  // The child's end and the timer's look at the same time: one end, one push.
  const x = world();
  await x.tap();
  x.state({ step: 'chat' });
  let free;
  x.onCard = () => new Promise(ok => { free = ok; });
  x.children[0].end(null);
  await x.until(() => free !== undefined);
  const second = Promise.all([x.release.pass(), x.release.pass()]);
  await new Promise(ok => setTimeout(ok, 10));
  free();
  await second;
  await x.ended();
  await new Promise(ok => setTimeout(ok, 10));
  assert.deepEqual([x.alerts.length, x.told.filter(f => f.kind === 'done').length], [1, 1]);
});

test('a card the script calls complete is none, whatever the offer and the state file say', async () => {
  const w = world();
  const shown = (await w.see()).card.bound;
  w.record = { ...w.record, complete: true };
  assert.equal((await w.release.fresh(shown)).code, 'changed');
  w.t += CARD_EVERY_MS;
  assert.equal((await w.see()).card, null);
  // Every field the same and another hash: something was covered that this server does not see.
  const x = world();
  const b = (await x.see()).card.bound;
  x.record = { ...x.record, bound: hex('5', 64) };
  assert.equal((await x.release.fresh(b)).code, 'changed');
});

test('cut off, by what the script then says: moved, not moved, can\'t tell, the machine, or no answer at all', async () => {
  const cases = [
    ['before', w => w.yes()], ['after', w => w.yes({ finishing: true })],
    ['before', w => w.no('verdict')], ['after', w => w.no('origin', { moved: true })], ['mini', w => w.no('objects', { moved: null })],
    ['mini', w => w.no('pin-state', { moved: null, needs_mini: true })], ['mini', w => w.no('old-pin', { moved: true })], ['mini', w => { w.exit = 1; w.raw = 'Traceback\n'; }], ['mini', w => { w.exit = null; w.raw = ''; }]
  ];
  for (const [outcome, set] of cases) {
    const w = world();
    await w.tap();
    w.state({ step: 'chat' });
    set(w);
    w.children[0].end(null);
    if (parseCard(w.raw ?? JSON.stringify(w.record), w.exit, NEW).kind === 'none') {
      // One look that failed is no verdict (Ultron's L2): asked three times, a minute apart.
      for (const n of [1, 2]) {
        await w.until(() => w.ledger().judged?.tries === n);
        assert.deepEqual([w.release.running(), w.alerts.length], [true, 0], `after look ${n}: every hold stays`);
        w.t += 30e3;
        await w.release.pass();
        assert.equal(w.asked - 3, n, 'not again within the minute');
        w.t += 31e3;
        // A look at the same moment as the one before it is still writing does nothing: again.
        await w.until(() => { w.release.pass(); return w.asked - 3 > n; }, 'the next look');
      }
      assert.equal(w.asked - 3, 3);
    }
    await w.ended();
    const e = w.ledger().starts[0];
    assert.deepEqual([e.outcome, e.cut, w.alerts], [outcome, true, [endedPush({ outcome, cut: true })]]);
  }
  // release-pin was begun and no program is named: an answer that does not say what is quiet
  // can't rule it out, and the holds stay until it must have given up.
  for (const set of [w => w.no('origin'), w => { w.exit = null; w.raw = ''; }]) {
    const w = world();
    await w.tap();
    w.state({ step: 'tests', moved: null });
    set(w);
    w.children[0].end(null);
    await w.until(() => w.ledger().judged !== undefined);
    w.t += ORPHAN_MS - 10 * MIN;
    await w.release.pass();
    assert.equal(w.release.running(), true);
    w.t += 10 * MIN;
    await w.until(() => { w.t += MIN; w.release.pass(); return w.ledger().starts[0].toldAt > 0; }, 'the end');
    assert.equal(w.release.running(), false);
  }
});

test('cut off, and the script says what is not quiet with no card (exit 1): only a list without release-pin and without "can\'t tell" ends the wait', async () => {
  // Quiet: over at once, though the state says release-pin was begun and names no program, and
  // what the record says of the release is what counts.
  for (const quiet of [[], ['load', 'clock']]) {
    const w = world();
    await w.tap();
    w.state({ step: 'tests', moved: null });
    w.no('origin', { moved: true, quiet });
    w.children[0].end(null);
    await w.ended();
    assert.deepEqual([w.release.running(), w.ledger().starts[0].outcome, w.alerts], [false, 'after', [endedPush({ outcome: 'after', cut: true })]], JSON.stringify(quiet));
  }
  // Not quiet, or can't tell: every hold stays and it is asked again each minute, past the 75
  // minutes that stand in for a missing list, also when the state says nothing was begun.
  for (const quiet of [['release-pin'], ['unknown'], ['load', 'release-pin'], ['a-name-from-later']]) {
    for (const moved of [null, false]) {
      const what = `${JSON.stringify(quiet)} ${moved}`;
      const w = world();
      await w.tap();
      w.state({ step: 'tests', moved });
      w.no('origin', { moved: null, needs_mini: true, quiet });
      w.children[0].end(null);
      await w.until(() => w.ledger().judged !== undefined);
      for (let i = 0; i < 3; i++) {
        w.t += 40 * MIN;
        await w.release.pass();
        assert.deepEqual([w.release.running(), w.release.view().run.early, w.release.view().card], [true, true, null], what);
        assert.equal(w.release.restartHold(), RESTART_WORDS.running, what);
        assert.deepEqual(w.release.holds(null).map(h => h.key), ['running'], what);
      }
      assert.deepEqual([w.alerts, w.release.view().run.stuck], [[STUCK_PUSH], true], `${what}: a long one is told, once`);
      w.no('origin', { moved: false, quiet: [] });
      w.t += 2 * MIN;
      await w.release.pass();
      await w.ended();
      assert.deepEqual([w.release.running(), w.ledger().starts[0].outcome, w.alerts.length], [false, 'before', 2], what);
    }
  }
  // At exit 0 "can't tell" keeps the wait as well.
  const w = world();
  await w.tap();
  w.state({ step: 'tests' });
  w.yes({ quiet: ['unknown'] });
  w.children[0].end(null);
  await w.until(() => w.ledger().judged !== undefined);
  assert.equal(w.release.running(), true);
});

test('a Mac that went down in the middle: dead whatever the pid is now, told once, and never "nothing moved" by itself', async () => {
  const w = world();
  await w.tap();
  w.state({ step: 'tests' });
  w.boot = T0 + 5 * MIN;
  w.t += 10 * MIN;
  w.yes({ finishing: true });
  const next = w.make();
  await next.load(); // pid 4100 lives again, as another program's
  await w.ended();
  assert.equal(next.running(), false);
  assert.deepEqual(w.alerts, [endedPush({ outcome: 'after', cut: true })]);
});

test('what a stop left is the script\'s to say: "nothing moved" takes a plain false for both, whatever the code or the step', () => {
  for (const code of ['tests', 'tests-slow', 'chat', 'final', 'some-new-code', '']) {
    assert.equal(outcomeOf({ ending: 'stopped', code, moved: false, mini: false }), 'before', code);
    assert.equal(outcomeOf({ ending: 'stopped', code, moved: true, mini: false }), 'after', code);
    for (const f of [{ moved: null, mini: false }, { moved: false, mini: true }, { moved: true, mini: true }, { moved: false, mini: null }, { mini: false }, { moved: false }, {}]) assert.equal(outcomeOf({ ending: 'stopped', code, ...f }), 'mini', JSON.stringify(f));
  }
  for (const code of ['move', 'old-pin']) assert.equal(outcomeOf({ ending: 'stopped', code, moved: false, mini: false }), 'mini');
});

test('after each ending the right button, or none', async () => {
  const after = async (over, exit, card, pin = NEW) => {
    const w = world();
    w.pinAt(pin);
    await w.run(over, exit);
    card(w);
    await w.ended();
    w.t += CARD_EVERY_MS;
    return [w, await w.see()];
  };
  // Ready: no card, though the script would still give one, and it is not even asked.
  let [w, v] = await after({ ending: 'ready', step: 'end', moved: true, restart_needed: true }, 0, x => x.yes({ finishing: true }));
  const asked = w.asked;
  w.t += CARD_EVERY_MS;
  v = await w.see();
  assert.deepEqual([v.card, v.checking, v.ended.restartNeeded, w.asked], [null, false, true, asked]);
  w.restarted = w.t;
  assert.equal(w.release.view().ended, null, 'he has been restarted since');
  // A card the script itself calls complete is none.
  [, v] = await after({ ending: 'in-place-untested', step: 'end', code: 'dry-untested', moved: true }, 4, x => { x.yes({ finishing: true }); x.record.complete = true; });
  assert.equal(v.card, null);
  for (const [ending, exit, code] of [['in-place-untested', 4, 'dry-untested'], ['in-place-failed', 5, 'dry-failed']]) {
    [, v] = await after({ ending, step: 'end', code, moved: true }, exit, x => x.yes({ finishing: true }));
    assert.equal(v.card.button, 'retest', ending);
  }
  [, v] = await after({ ending: 'stopped', step: 'tests', code: 'tests', moved: false }, 1, x => x.yes(), OLD);
  assert.equal(v.card.button, 'again');
  [, v] = await after({ ending: 'stopped', step: 'chat', code: 'chat', moved: true }, 1, x => x.yes({ finishing: true }));
  assert.equal(v.card.button, 'finish');
  // The machine: no card, even one that would finish it, until it is offered again.
  for (const over of [{ code: 'move', moved: null }, { code: 'old-pin', moved: true }, { code: 'pin-state', moved: null, needs_mini: true }]) {
    [w, v] = await after({ ending: 'stopped', step: 'tests', ...over }, 1, x => x.yes({ finishing: true }));
    assert.deepEqual([v.card, v.ended.outcome, (await w.release.fresh(record().bound)).code], [null, 'mini', 'none'], over.code);
    w.offer(NEW, w.t);
    assert.equal((await w.see()).card.button, 'finish');
  }
});

test('Restart Jarvis waits after each ending that left a restart that may not come up, and after no other', async () => {
  for (const [held, over] of [
    [null, { ending: 'ready', step: 'end', moved: true }], [null, { ending: 'in-place-untested', step: 'end', code: 'dry-slow', moved: true }], [null, { ending: 'stopped', step: 'tests', code: 'tests' }],
    ['failed', { ending: 'in-place-failed', step: 'end', code: 'dry-failed', moved: true }], ['after', { ending: 'stopped', step: 'chat', code: 'chat', moved: true }], ['mini', { ending: 'stopped', step: 'tests', code: 'move', moved: null, needs_mini: true }]
  ]) {
    const w = world();
    w.pinAt(over.moved === false || over.moved === undefined ? OLD : NEW);
    w.state({ pid: 999, ...over });
    const words = held === null ? null : RESTART_WORDS[held];
    w.yes({ finishing: true });
    if (held === 'mini') w.no('move', { moved: null, needs_mini: true, quiet: [] });
    assert.equal(w.release.restartHold(), words, over.code);
    await w.see();
    w.t += SHOWN_MS.failed + HOUR;
    assert.equal(w.release.restartHold(), words, 'for as long as it is so');
    if (held !== null) assert.equal((await w.see()).ended.outcome, held, 'and shown for as long');
    w.killed = true;
    assert.equal(w.release.restartHold(), null);
  }
  const w = world();
  w.pinAt(NEW);
  await w.run({ ending: 'in-place-failed', step: 'end', code: 'dry-failed', moved: true }, 5);
  await w.ended();
  assert.match(w.release.restartHold(), /failed its test start.*Try the test start again first/);
  w.on = false;
  assert.notEqual(w.release.restartHold(), null, 'the switch does not make it start');
  w.killed = true;
  assert.equal(w.release.restartHold(), null, 'the kill file is the way out at the machine');
  w.killed = false;
  w.state({ run: hex('6', 16), ending: 'in-place-untested', step: 'end' });
  const git = readFileSync(join(w.places.pin, '.git'));
  writeFileSync(join(w.places.pin, '.git'), 'x');
  assert.notEqual(w.release.restartHold(), null, 'a folder that can not be read lifts nothing');
  writeFileSync(join(w.places.pin, '.git'), git);
  assert.equal(w.release.restartHold(), null, 'and it does once it can be read');
});

// ---- what holds Restart Jarvis is what is there now (Ultron's M1 on §198, M2 on the script) ----

const BADLY = {
  failed: [{ ending: 'in-place-failed', step: 'end', code: 'dry-failed', moved: true }, 5, { moved: true }],
  after: [{ ending: 'stopped', step: 'chat', code: 'chat', moved: true }, 1, { moved: true }],
  mini: [{ ending: 'stopped', step: 'tests', code: 'move', moved: null, needs_mini: true }, 1, { moved: null, needs_mini: true }]
};
// Release A (NEW) ended badly; then B (OTHER) is offered and started, and ends as `over` says.
async function thenB(w, over, exit, says = null) {
  w.t += HOUR;
  w.offer(OTHER);
  w.says[OTHER] = { exit: 0, stdout: `${JSON.stringify(record({ commit: OTHER, was: NEW }))}\n` };
  const r = await w.tap();
  assert.equal(r.ok, true, r.code);
  w.state({ pid: w.children.at(-1).pid, commit: OTHER, run: hex('2', 16), ...over });
  if (says !== null) w.stands(OTHER, says);
  w.children.at(-1).end(exit);
  await w.until(() => w.ledger().starts?.at(-1)?.commit === OTHER && w.ledger().starts.at(-1).toldAt > 0, "B's end");
}

test('a second release that stops before its move never lifts the hold the first one left, and the page says both', async () => {
  for (const [bad, ending] of Object.entries(BADLY)) {
    for (const stop of [{ ending: 'stopped', step: 'checks', code: 'not-quiet', moved: false }, { ending: 'stopped', step: 'tests', code: 'tests', moved: false }]) {
      const what = `A ${bad}, B at its ${stop.step}`;
      const w = world();
      w.pinAt(NEW);
      await w.run(...ending);
      await w.ended();
      const words = bad === 'mini' ? RESTART_WORDS.mini : RESTART_WORDS[`${bad}-ask`];
      await thenB(w, stop, 1);
      const check = async (rel, when) => {
        assert.equal(rel.restartHold(), words, `${what}, ${when}`);
        const v = rel.view();
        assert.deepEqual([v.ended.commit, v.ended.outcome, v.still], [OTHER.slice(0, 7), 'before', { commit: NEW.slice(0, 7), outcome: bad }], `${what}, ${when}`);
      };
      await check(w.release, 'at once');
      await w.until(() => w.ledger().standing[0].seen !== null, 'its answer');
      await check(w.release, 'once asked');
      // The state file has forgotten A; the ledger has not, over a restart of this server too.
      const next = w.make();
      await next.load();
      await check(next, 'after a restart of the server');
      // The first try of B ended before its tests or in them, so its card is there again.
      assert.equal((await w.see()).card.button, 'again');
      w.killed = true;
      assert.equal(next.restartHold(), null, 'the kill file is the way out at the machine');
    }
  }
});

test('the hold ends when the script finds nothing of that release left, and only then', async () => {
  for (const [bad, [over, exit, says0]] of Object.entries(BADLY)) {
    const w = world();
    w.pinAt(NEW);
    await w.run(over, exit, says0);
    await w.ended();
    unlinkSync(w.places.offer);
    const held = () => w.release.restartHold();
    const nextLook = () => { w.t += STANDING_EVERY_MS; return w.until(() => { w.release.pass(); return w.ledger().standing[0]?.askedAt === w.t; }, 'the look'); };
    // Each of these keeps it: moved, can't tell, needs the machine, no usable answer, or
    // release-pin at work (or perhaps at work) again.
    const keep = [[{ moved: true }, bad === 'failed' ? 'failed-ask' : 'after-ask'], [{ moved: null }, 'mini'], [{ moved: false, needs_mini: true }, 'mini'], [{ moved: true, needs_mini: true }, 'mini'], [{ moved: true, stopped: 'verdict' }, 'mini']];
    for (const [says, key] of keep) {
      w.stands(NEW, says);
      await nextLook();
      assert.equal(held(), RESTART_WORDS[key], `${bad}: ${JSON.stringify(says)}`);
      const v = w.release.view();
      assert.deepEqual([v.ended?.outcome, v.still], [key.replace('-ask', ''), null], 'the page says what is so now');
      assert.equal(v.ended.code, says.stopped === 'verdict' ? 'verdict' : over.code);
    }
    for (const set of [() => { w.says[NEW] = { exit: 1, stdout: 'Traceback\n' }; }, () => { w.says[NEW] = { exit: null, stdout: '' }; }, () => w.stands(NEW, { quiet: ['release-pin'] }), () => w.stands(NEW, { quiet: ['unknown'] })]) {
      set();
      await nextLook();
      assert.equal(held(), RESTART_WORDS.mini, 'as it was');
    }
    // Rolled back, or put right, at the machine: the state file says what it always said.
    w.stands(NEW, { quiet: ['load'] });
    w.t += STANDING_ASKED_MS;
    assert.notEqual(held(), null, 'asked, and held until the answer is there');
    await w.until(() => { held(); return w.ledger().standing.length === 0; }, 'its end');
    assert.equal(held(), null);
    const v = w.release.view();
    assert.deepEqual([v.ended, v.still], [null, null], 'and the page has nothing left to say of it');
    const next = w.make();
    await next.load();
    assert.deepEqual([next.restartHold(), next.view().ended], [null, null], 'also after a restart of the server');
  }
});

test('a release that ends in place ends every older hold; one that says so while the folder says something else ends none', async () => {
  for (const [end, exit] of [['ready', 0], ['in-place-untested', 4]]) {
    const w = world();
    w.pinAt(NEW);
    await w.run(...BADLY.after);
    await w.ended();
    w.pinAt(OTHER);
    await thenB(w, { ending: end, step: 'end', moved: true }, exit);
    assert.deepEqual([w.release.restartHold(), w.release.view().still, w.release.view().ended.commit], [null, null, OTHER.slice(0, 7)], end);
    // Taken back at the machine to the one before, that one counts again, also after a restart of
    // the server; and it is A that is asked about.
    w.pinAt(NEW);
    const next = w.make();
    await w.until(() => w.ledger().standing[0]?.under === OTHER, 'the ledger');
    await next.load();
    for (const rel of [w.release, next]) assert.deepEqual([rel.restartHold(), rel.view().still], [RESTART_WORDS['after-ask'], { commit: NEW.slice(0, 7), outcome: 'after' }], end);
    w.pinAt(OTHER);
    assert.equal(next.restartHold(), null);
    writeFileSync(join(w.places.pin, '.git'), 'x');
    assert.notEqual(next.restartHold(), null, 'a folder that can not be read lifts nothing');
    w.pinAt(NEW);
    const x = world();
    x.pinAt(NEW);
    await x.run(...BADLY.after);
    await x.ended();
    await thenB(x, { ending: end, step: 'end', moved: true }, exit); // the folder still stands on A
    assert.notEqual(x.release.restartHold(), null, `${end}, says the script alone`);
    // Nor does the same release end its own hold so.
    x.pinAt(OLD);
    x.state({ run: hex('7', 16), pid: 999, ending: end, step: 'end', moved: true });
    assert.notEqual(x.release.restartHold(), null, `${end} of the same one, with the folder elsewhere`);
  }
  // The same release, tried again: finished, it holds nothing; failed again, it does.
  const w = world();
  w.pinAt(NEW);
  await w.run(...BADLY.failed);
  await w.ended();
  delete w.says[NEW];
  w.offer(NEW, w.t);
  w.yes({ finishing: true });
  assert.equal((await w.see()).card.button, 'retest');
  assert.equal(w.release.restartHold(), RESTART_WORDS.failed, 'with its card there, the words send him to it');
  w.on = false;
  assert.equal(w.release.restartHold(), RESTART_WORDS['failed-ask'], 'without one they don\'t');
  w.on = true;
  w.state({ run: hex('3', 16), pid: 999, ending: 'in-place-failed', step: 'end', moved: true });
  assert.equal(w.release.restartHold(), RESTART_WORDS.failed);
  w.state({ run: hex('4', 16), pid: 999, ending: 'in-place-untested', step: 'end', moved: true });
  assert.equal(w.release.restartHold(), null);
});

test('two that moved are both remembered: the second put right leaves the first one\'s hold', async () => {
  const w = world();
  w.pinAt(NEW);
  await w.run(...BADLY.after);
  await w.ended();
  await thenB(w, ...BADLY.mini);
  assert.deepEqual([w.release.restartHold(), w.release.view().ended.outcome, w.release.view().still?.outcome], [RESTART_WORDS.mini, 'mini', 'after']);
  w.stands(OTHER);
  w.t += STANDING_EVERY_MS;
  await w.until(() => w.release.restartHold() !== RESTART_WORDS.mini, "B's end");
  assert.deepEqual([w.release.restartHold(), w.release.view().ended, w.release.view().still], [RESTART_WORDS['after-ask'], null, { commit: NEW.slice(0, 7), outcome: 'after' }]);
});

test('a second one cut off in its tests: held while it is not known, then the first one again, and never the second in its place', async () => {
  const w = world();
  w.pinAt(NEW);
  await w.run(...BADLY.after);
  await w.ended();
  w.t += HOUR;
  w.offer(OTHER);
  w.says[OTHER] = { exit: 0, stdout: `${JSON.stringify(record({ commit: OTHER, was: NEW }))}\n` };
  assert.equal((await w.tap()).ok, true);
  w.state({ pid: w.children.at(-1).pid, commit: OTHER, run: hex('2', 16), step: 'tests', moved: null });
  assert.equal(w.release.restartHold(), RESTART_WORDS.running);
  w.stands(OTHER, { quiet: ['release-pin'] });
  w.children.at(-1).end(null);
  await w.until(() => w.ledger().judged?.over === false, 'the look');
  assert.equal(w.release.restartHold(), RESTART_WORDS.running, 'release-pin may still move it');
  w.stands(OTHER);
  w.t += MIN;
  await w.until(() => { w.release.pass(); return w.ledger().starts.at(-1).toldAt > 0; }, "B's end");
  const next = w.make();
  await next.load();
  for (const rel of [w.release, next]) assert.deepEqual([rel.restartHold(), rel.view().ended.outcome, rel.view().still], [RESTART_WORDS['after-ask'], 'before', { commit: NEW.slice(0, 7), outcome: 'after' }]);
});

test('with no usable answer, or release-pin at work, it is asked again after a minute, and not sooner', async () => {
  for (const set of [w => { w.says[NEW] = { exit: 1, stdout: 'Traceback\n' }; }, w => w.stands(NEW, { quiet: ['release-pin'] }), w => w.stands(NEW, { quiet: ['unknown'] }), w => w.stands(NEW, { quiet: undefined })]) {
    const w = world();
    w.pinAt(NEW);
    await w.run(...BADLY.after);
    await w.ended();
    await w.until(() => { w.release.pass(); return w.ledger().standing[0]?.askedAt === w.t; }, 'the first look');
    set(w);
    w.t += STANDING_EVERY_MS;
    await w.until(() => { w.release.pass(); return w.ledger().standing[0].askedAt === w.t; }, 'the look');
    assert.notEqual(w.release.restartHold(), null, 'it keeps the hold');
    const n = w.askedOf.length;
    w.t += MIN - 1000;
    await w.release.pass(); await new Promise(ok => setTimeout(ok, 20));
    assert.equal(w.askedOf.length, n);
    w.t += 1000;
    await w.until(() => { w.release.pass(); return w.askedOf.length === n + 1; }, 'the next look');
  }
});

test('of two that hold it, the one that needs the machine is spoken of first, also when it is the older', async () => {
  const w = world();
  w.pinAt(NEW);
  await w.run(...BADLY.mini);
  await w.ended();
  await thenB(w, ...BADLY.after);
  assert.equal(w.release.restartHold(), RESTART_WORDS.mini);
  await w.until(() => w.ledger().standing.length === 2, 'the ledger');
});

test('how often it is asked: every ten minutes by itself, each minute while somebody asks for the hold, never while a release runs or with the kill file there', async () => {
  const w = world();
  w.pinAt(NEW);
  await w.run(...BADLY.after);
  await w.ended();
  const looks = () => w.askedOf.length;
  const settled = async () => { await new Promise(ok => setTimeout(ok, 20)); await w.until(() => true); };
  await w.release.pass(); await settled();
  assert.equal(looks(), 1, 'at once after its end');
  w.askedOf = [];
  w.t += STANDING_EVERY_MS;
  await w.release.pass(); await settled();
  assert.equal(looks(), 1);
  w.t += STANDING_EVERY_MS - MIN;
  await w.release.pass(); await settled();
  assert.equal(looks(), 1);
  w.release.restartHold(); w.release.restartHold(); await settled();
  w.release.restartHold(); await settled();
  assert.equal(looks(), 2);
  w.t += STANDING_EVERY_MS;
  w.killed = true;
  await w.release.pass(); await settled();
  w.killed = false;
  chmodSync(w.places.script, 0o777);
  await w.release.pass(); await settled();
  chmodSync(w.places.script, 0o755);
  w.state({ pid: 777, commit: OTHER, run: hex('5', 16), step: 'tests' });
  w.alive.add(777);
  await w.release.pass(); await settled();
  assert.equal(looks(), 2);
});

test('after a move, a review that refuses the release now sends him to the mini, with no button that can\'t work (E-L4)', async () => {
  const w = world();
  w.pinAt(NEW);
  await w.run({ ending: 'stopped', step: 'checks', code: 'verdict', moved: true }, 1);
  await w.ended();
  const v = await w.see();
  assert.deepEqual([v.ended.outcome, v.ended.code, v.card], ['mini', 'verdict', null]);
  assert.equal(w.release.restartHold(), RESTART_WORDS.mini);
  // The same found out after a cut-off.
  const x = world();
  await x.tap();
  x.state({ step: 'chat', moved: true });
  x.no('verdict', { moved: true, quiet: [] });
  x.children[0].end(null);
  await x.ended();
  assert.deepEqual([x.ledger().starts[0].outcome, x.ledger().starts[0].code, x.release.view().ended.code], ['mini', 'verdict', 'verdict']);
  assert.equal(outcomeOf({ ending: 'stopped', code: 'verdict', moved: false, mini: false }), 'before', 'before the move it is a plain stop');
});

test('a state file nobody can read holds a fire drill and this server\'s own restart too, until the kill file is there', () => {
  const w = world();
  assert.equal(w.release.mayRun(), false);
  writeFileSync(w.places.state, '{"v": 2}', { mode: 0o600 });
  assert.deepEqual([w.release.running(), w.release.mayRun()], [false, true]);
  w.killed = true;
  assert.equal(w.release.mayRun(), false);
  w.state({ step: 'tests' });
  w.alive.add(4100);
  assert.deepEqual([w.release.running(), w.release.mayRun()], [true, true], 'a release that runs is no matter of the kill file');
});

test('a pid that belongs to another program by now is no release that runs', async () => {
  for (const [began, runs] of [[2 * MIN - 1000, true], [2 * MIN, false], [2 * HOUR, false], [null, true]]) {
    const w = world();
    w.state({ pid: 777, step: 'tests' });
    w.alive.add(777);
    w.table = new Map([[777, { startedAt: began === null ? null : T0 + began }]]);
    w.no('origin');
    await w.release.pass();
    assert.equal(w.release.running(), runs, String(began));
  }
  // The program it waited for, by the time that one began; and what can't be told is the run.
  const w = world();
  w.state({ pid: 777, step: 'tests', moved: null, child: { pid: 778, started: T0 / 1000 + 600, what: 'release-pin' } });
  w.alive.add(778);
  w.table = null;
  await w.release.pass();
  assert.equal(w.release.running(), true, 'ps failed');
  w.t += 2 * MIN;
  w.table = new Map([[778, { startedAt: T0 + 601e3 }]]);
  await w.release.pass();
  assert.equal(w.release.running(), true);
  w.t += 2 * MIN;
  w.table = new Map([[778, { startedAt: T0 + 3 * HOUR }]]);
  w.no('origin', { quiet: [] });
  await w.release.pass();
  assert.equal(w.release.running(), false);
  // One of ours, looked at again after a restart of this server.
  const x = world();
  await x.tap();
  x.table = new Map([[4100, { startedAt: T0 + 2 * HOUR }]]);
  const next = x.make();
  await next.load();
  await x.ended();
  assert.equal(next.running(), false);
});

test('that a release began is offered to the lead again, each minute while it runs, until he has it', async () => {
  const w = world({ tellStatus: 'failed' });
  await w.tap();
  const n = () => w.told.filter(f => f.kind === 'started').length;
  assert.equal(n(), 1);
  await w.release.pass();
  assert.equal(n(), 1, 'not at every look');
  w.t += MIN;
  await w.release.pass();
  assert.equal(n(), 2);
  w.t += MIN;
  w.tellStatus = 'made';
  const next = w.make(); // the server restarted, and he still does not know
  await next.load();
  await w.until(() => w.ledger().starts[0].startTold === true, 'it');
  assert.equal(n(), 3);
  w.t += MIN;
  await next.pass();
  assert.equal(n(), 3);
  assert.ok(w.told.every(f => f.kind !== 'started' || f.at === T0), 'with the time it began');
  // Two within one minute: each has its own line at once.
  const x = world();
  await x.run({ ending: 'stopped', step: 'checks', code: 'not-quiet', moved: false }, 1);
  await x.ended();
  await x.tap();
  assert.equal(x.told.filter(f => f.kind === 'started').length, 2);
});

test('a try that tested nothing is none of the two a release has, and one of the three a day', async () => {
  const w = world();
  for (const [over, exit] of [[{ ending: 'stopped', step: 'checks', code: 'not-quiet', moved: false }, 1], [null, 2]]) {
    await w.run(over, exit);
    await w.ended();
    assert.equal((await w.see()).holds.length, 0, 'it can be started again');
    if (over !== null) unlinkSync(w.places.state);
  }
  await w.run({ ending: 'stopped', step: 'tests', code: 'tests', moved: false }, 1);
  await w.ended();
  assert.deepEqual((await w.see()).holds.map(h => h.key), ['day']);
  w.t += 25 * HOUR;
  assert.deepEqual((await w.see()).holds, [], 'one of its two is spent');
  await w.run({ ending: 'stopped', step: 'tests', code: 'tests', moved: false }, 1);
  await w.ended();
  assert.deepEqual((await w.see()).holds.map(h => h.key), ['tries']);
});

test('switched off, a run that was cut off is still asked about, by a script only this user can write', async () => {
  const w = world();
  w.on = false;
  w.state({ pid: 999, step: 'chat', moved: true });
  chmodSync(w.places.script, 0o777);
  await w.release.pass();
  assert.deepEqual([w.asked, w.release.running()], [undefined, true]);
  chmodSync(w.places.script, 0o755);
  w.yes({ finishing: true });
  w.t += MIN;
  await w.release.pass();
  assert.deepEqual([w.asked, w.release.running(), w.lastAsk.args.includes('--card')], [1, false, true]);
});

test('stuck: one push and one line for each step that stands still too long, and nothing is ended', async () => {
  const w = world();
  await w.tap();
  w.state({ step: 'tests' });
  w.t += STUCK_TESTS_MS - 2 * PASS_MS;
  w.state({ step: 'tests', step_at: T0 / 1000 }); // written again a moment ago, at the same step
  await w.release.pass();
  assert.deepEqual(w.alerts, []);
  w.t += 3 * PASS_MS;
  await w.release.pass(); await w.release.pass();
  assert.deepEqual([w.alerts, w.told.at(-1).kind, w.told.at(-1).step, w.release.view().run.stuck], [[STUCK_PUSH], 'stuck', 'tests', true]);
  // Not again after a restart of this server, and a write at the same step changes nothing.
  const next = w.make();
  await next.load();
  w.state({ step: 'tests', step_at: T0 / 1000 });
  await next.pass();
  assert.deepEqual([w.alerts.length, next.view().run.stuck], [1, true]);
  assert.equal(w.release.view().run.minutes, Math.floor((w.t - T0) / MIN), 'the minutes are the step\'s own, not the last write\'s');
  // The test start has a limit of its own: the script ends that wait at 30 minutes itself.
  w.state({ step: 'test-start' });
  w.t += STUCK_START_MS - PASS_MS;
  await w.release.pass();
  assert.equal(w.alerts.length, 1);
  assert.ok(STUCK_START_MS > 30 * MIN);
  w.state({ step: 'chat' });
  await w.release.pass();
  w.t += STUCK_MS - PASS_MS;
  await w.release.pass();
  assert.equal(w.alerts.length, 1);
  w.t += 2 * PASS_MS;
  await w.release.pass();
  assert.equal(w.alerts.length, 2);
  assert.deepEqual([w.release.running(), w.alive.has(4100)], [true, true]);
});

test('an end the lead could not be told of is offered again for an hour, and each ending leaves the page in time', async () => {
  const w = world({ tellStatus: 'off' });
  await w.run({ ending: 'stopped', step: 'tests', code: 'tests', moved: false }, 1);
  await w.until(() => w.told.length === 2);
  await w.release.pass();
  const n = w.told.length;
  await w.release.pass();
  assert.equal(w.told.length, n, 'once a minute');
  w.t += MIN; w.tellStatus = 'made';
  await w.release.pass();
  assert.equal(w.told.length, n + 1);
  w.t += MIN;
  await w.release.pass();
  assert.equal(w.told.length, n + 1);
  assert.ok(TELL_FOR_MS === HOUR && w.alerts.length === 1);
  assert.equal((await w.see()).ended.outcome, 'before');
  w.t = T0 + SHOWN_MS.before;
  assert.equal((await w.see()).ended, null);
  assert.deepEqual(Object.keys(SHOWN_MS).sort(), [...OUTCOMES].sort());
});

// ---- the agent runs ----

test('the agent runs are known only from a whole, current reading, and one at a card still counts', () => {
  const panel = (runs, over = {}, data = {}) => ({ status: 'ok', data: { liveAgents: { runs, more: 0, unplaced: 0, ...over }, unavailableRoots: [], unreadableRecent: 0, ...data } });
  const run = (id, x = {}) => ({ id, kind: 'build', session: 'Jarvis', ...x });
  assert.deepEqual(runsGoing(panel([]), []), { known: true, n: 0 });
  assert.deepEqual(runsGoing(panel([run('r1'), run('r2', { direct: true })]), []), { known: true, n: 2 });
  assert.deepEqual(runsGoing(panel([run('r1')]), [{ row: 'r1' }, { row: 'r9' }, { row: null }]), { known: true, n: 2 });
  for (const p of [null, { ...panel([]), status: 'stale' }, panel([], { more: 1 }), panel([], { unplaced: 1 }), panel([], {}, { unreadableRecent: 1 }), panel([], {}, { unavailableRoots: ['x'] })]) assert.equal(runsGoing(p, []).known, false);
  assert.equal(runsGoing(panel([]), null).known, false);
});
