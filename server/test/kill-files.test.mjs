// Every kill switch reads its file the one way (board e6477a55, Ultron's 11-19 L5): by
// lstat (lib/kill-file.mjs, killFileThere), so a link whose target is gone still counts
// as there. `existsSync` follows the link and called a dangling one "not there", which
// left on the very thing the file was put there to stop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, symlink, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { killFileThere, readKillFile, killSwitch, unreadableSwitchPage, SWITCH_PAGE_EVERY_MS, SWITCH_PAGE_RETRY_MS } from '../lib/kill-file.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';
import { killFileThere as fromHeal } from '../lib/heal.mjs';
import { createEvents } from '../lib/events.mjs';
import { createApprovals } from '../lib/approvals.mjs';

// Lets every answer already settled land (an async page's).
const settle = () => new Promise(resolve => setImmediate(resolve));

async function scratch(t) {
  const dir = await mkdtemp(join(tmpdir(), 'kill-files-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return dir;
}

test('killFileThere: a file or a dangling link is there; only "no such file" is not; anything else counts as there', async t => {
  const dir = await scratch(t);
  assert.equal(fromHeal, killFileThere, 'heal.mjs hands on the one function');
  assert.equal(killFileThere(join(dir, 'x-off')), false);
  assert.equal(killFileThere(join(dir, 'no-folder', 'x-off')), false, 'a missing folder is no file');
  await writeFile(join(dir, 'x-off'), '');
  assert.equal(killFileThere(join(dir, 'x-off')), true);
  await symlink(join(dir, 'gone'), join(dir, 'y-off'));
  assert.equal(killFileThere(join(dir, 'y-off')), true, 'a link to nothing is still the switch');
  assert.equal(killFileThere(join(dir, 'x-off', 'under-a-file')), true, 'ENOTDIR: the switch cannot be read, so it is on');
  assert.equal(killFileThere('/k', () => { throw Object.assign(new Error('no'), { code: 'EACCES' }); }), true);
  assert.equal(killFileThere('/k', () => { throw Object.assign(new Error('no'), { code: 'ENOENT' }); }), false);
});

// Ultron's 12-07 L5: a switch that reads as on only because its file can't be read (EACCES,
// ENOTDIR, ELOOP) silenced local-alerts-off's and events-off's alerts with nothing said.
test('readKillFile says why: a file, no file, or the error that made it read as there', async t => {
  const dir = await scratch(t);
  assert.deepEqual(readKillFile(join(dir, 'x-off')), { there: false, why: 'missing' });
  await writeFile(join(dir, 'x-off'), '');
  assert.deepEqual(readKillFile(join(dir, 'x-off')), { there: true, why: 'file' });
  await symlink(join(dir, 'gone'), join(dir, 'y-off'));
  assert.deepEqual(readKillFile(join(dir, 'y-off')), { there: true, why: 'file' }, 'a dangling link is the switch itself');
  assert.deepEqual(readKillFile(join(dir, 'x-off', 'under')), { there: true, why: 'ENOTDIR' });
  // A loop of links, below which the file is looked for.
  await symlink(join(dir, 'loop-b'), join(dir, 'loop-a'));
  await symlink(join(dir, 'loop-a'), join(dir, 'loop-b'));
  assert.deepEqual(readKillFile(join(dir, 'loop-a', 'z-off')), { there: true, why: 'ELOOP' });
  const fail = code => () => { throw Object.assign(new Error('no'), { code }); };
  assert.deepEqual(readKillFile('/k', fail('EACCES')), { there: true, why: 'EACCES' });
  for (const odd of [undefined, 42, 'not a code', 'A'.repeat(40), '/etc/passwd']) assert.deepEqual(readKillFile('/k', fail(odd)), { there: true, why: 'error' }, String(odd));
  assert.equal(killFileThere('/k', fail('EACCES')), true);
});

test('killSwitch: one line when a spell of "can\'t be read" starts and one when it ends; the page once a spell; a real file is no spell', async () => {
  const logs = [];
  const pages = [];
  let answer = () => ({});
  const lstat = () => answer();
  const clock = { t: 0 };
  const sw = killSwitch('/secret/path/events-off', { name: 'events-off', log: l => logs.push(l), onError: (name, code) => { pages.push([name, code]); return { sent: true }; }, lstat, now: () => clock.t });
  const err = code => () => { throw Object.assign(new Error('no'), { code }); };
  assert.equal(sw(), true, 'a file');
  answer = err('ENOENT');
  assert.equal(sw(), false);
  assert.deepEqual([logs, pages], [[], []], 'a file there or not is the owner\'s switch: nothing said');
  answer = err('EACCES');
  assert.equal(sw(), true);
  assert.equal(sw(), true);
  answer = err('ELOOP');
  assert.equal(sw(), true);
  assert.deepEqual(pages, [['events-off', 'EACCES']], 'once a spell, whatever the code becomes');
  assert.deepEqual(logs, ['kill switch events-off: its file could not be read (EACCES), so the switch reads as on until it can']);
  answer = err('ENOENT');
  assert.equal(sw(), false);
  assert.equal(logs.at(-1), 'kill switch events-off: its file can be read again (it is not there)');
  // Past the page's window (below), a new spell pages again.
  clock.t += SWITCH_PAGE_EVERY_MS;
  answer = err('ENOTDIR');
  sw();
  answer = () => ({});
  assert.equal(sw(), true);
  assert.equal(logs.at(-1), 'kill switch events-off: its file can be read again (it is there)');
  assert.deepEqual(pages, [['events-off', 'EACCES'], ['events-off', 'ENOTDIR']], 'a new spell pages again');
  assert.equal(logs.length, 4);
  assert.ok(logs.every(l => !l.includes('/secret')), 'never the path');
});

// Ultron's 12-07 re-read of L5: a file that flaps between readable and not starts a spell
// on every good read, and each spell paged at high priority (sendAlert has no limit).
test('killSwitch: a flapping file pages at most once in 6 h; a spell held inside the window pages once it ends if still unreadable', async () => {
  assert.equal(SWITCH_PAGE_EVERY_MS, 6 * 3600e3);
  const HOUR = 3600e3;
  const logs = [];
  const pages = [];
  let bad = false;
  const lstat = () => { if (bad) throw Object.assign(new Error('no'), { code: 'EACCES' }); return {}; };
  const clock = { t: 1000 };
  const sw = killSwitch('/k', { name: 'local-alerts-off', log: l => logs.push(l), onError: (name, code) => { pages.push([clock.t, code]); return { sent: true }; }, lstat, now: () => clock.t });
  // Flapping every minute for an hour: sixty spells, one page.
  for (let i = 0; i < 60; i++) { bad = true; sw(); bad = false; sw(); clock.t += 60e3; }
  assert.deepEqual(pages, [[1000, 'EACCES']]);
  const held = 'kill switch local-alerts-off: not paged again yet (at most one page in 6 h); paged then if its file still can\'t be read';
  assert.equal(logs.filter(l => l === held).length, 59, 'each held spell says so');
  assert.equal(logs.filter(l => l.includes('could not be read')).length, 60, 'every spell is still logged');
  // A spell that started inside the window and still runs past its end pages then, once.
  bad = true;
  sw();
  clock.t = 1000 + SWITCH_PAGE_EVERY_MS - 1;
  sw();
  assert.equal(pages.length, 1, 'a millisecond short of the window');
  clock.t = 1000 + SWITCH_PAGE_EVERY_MS;
  sw();
  assert.deepEqual(pages, [[1000, 'EACCES'], [1000 + SWITCH_PAGE_EVERY_MS, 'EACCES']]);
  clock.t += HOUR;
  sw();
  sw();
  assert.equal(pages.length, 2, 'that spell paged; it owes nothing more');
  // A short spell inside the window that ends before it owes nothing.
  bad = false; sw();
  bad = true; sw();
  bad = false; sw();
  clock.t += SWITCH_PAGE_EVERY_MS;
  sw();
  assert.equal(pages.length, 2, 'ended before the window did');
  // And the window counts from the last page, not the last spell: a new spell now pages.
  bad = true; sw();
  assert.equal(pages.length, 3);
  // A spell whose owed page went owes nothing more, however long it runs.
  const late = [];
  const c2 = { t: 0 };
  const s2 = killSwitch('/k', { name: 'events-off', log: () => {}, onError: () => { late.push(c2.t); return true; }, lstat, now: () => c2.t });
  bad = true; s2(); bad = false; s2();
  c2.t = HOUR;
  bad = true; s2();
  c2.t = SWITCH_PAGE_EVERY_MS;
  s2();
  c2.t = 3 * SWITCH_PAGE_EVERY_MS;
  s2();
  assert.deepEqual(late, [0, SWITCH_PAGE_EVERY_MS]);
  // A wall clock set back is no concern: `now` is monotonic by default.
  const mono = killSwitch('/k', { name: 'events-off', log: () => {}, onError: async () => { pages.push('mono'); return { sent: true }; }, lstat });
  // An async page's answer lands on a later turn: let it, so the window has started.
  bad = true; mono(); await settle(); bad = false; mono(); bad = true; mono(); await settle();
  assert.equal(pages.filter(p => p === 'mono').length, 1, 'the default clock holds the second page too');
  // A switch with no page to send logs no held line.
  const quiet = [];
  const plain = killSwitch('/k', { name: 'idle-off', log: l => quiet.push(l), lstat, now: () => clock.t });
  bad = true; plain(); bad = false; plain(); bad = true; plain();
  assert.ok(!quiet.some(l => l.includes('not paged')));
});

test('killSwitch: a page that throws or rejects is logged, never thrown; no onError, no page', async () => {
  const logs = [];
  const err = () => { throw Object.assign(new Error('no'), { code: 'EACCES' }); };
  const throws = killSwitch('/k', { name: 'local-alerts-off', log: l => logs.push(l), onError: () => { throw Object.assign(new Error('x'), { code: 'EPIPE' }); }, lstat: err });
  assert.equal(throws(), true);
  assert.equal(logs.at(-1), 'kill switch local-alerts-off: telling the owner failed (EPIPE); tried again on a read at least 5 min on while its file can\'t be read');
  const rejects = killSwitch('/k', { name: 'events-off', log: l => logs.push(l), onError: async () => { throw new Error('net'); }, lstat: err });
  assert.equal(rejects(), true);
  await settle();
  assert.equal(logs.at(-1), 'kill switch events-off: telling the owner failed (error); tried again on a read at least 5 min on while its file can\'t be read');
  const quiet = [];
  const plain = killSwitch('/k', { name: 'idle-off', log: l => quiet.push(l), lstat: err });
  assert.equal(plain(), true);
  assert.equal(quiet.length, 1, 'said, with no page to fail');
  const unnamed = killSwitch('/k', { log: l => quiet.push(l), lstat: err });
  unnamed();
  assert.match(quiet.at(-1), /^kill switch a kill file: /);
});

// Ultron's 12-08 L2 on §84: loop 3 must tell the owner's file from one that can't be read.
test('killSwitch .read: readKillFile\'s answer from the same read, spells and pages as a plain read', () => {
  const logs = [];
  const pages = [];
  let answer = () => ({});
  const sw = killSwitch('/k', { name: 'heal-off', log: l => logs.push(l), onError: (n, c) => { pages.push(c); return true; }, lstat: () => answer(), now: () => 0 });
  const err = code => () => { throw Object.assign(new Error('no'), { code }); };
  assert.deepEqual(sw.read(), { there: true, why: 'file' });
  answer = err('ENOENT');
  assert.deepEqual(sw.read(), { there: false, why: 'missing' });
  answer = err('EACCES');
  assert.deepEqual(sw.read(), { there: true, why: 'EACCES' });
  assert.equal(sw(), true);
  assert.deepEqual([logs.length, pages], [1, ['EACCES']], 'one spell, whichever way it was read');
  answer = err('ENOENT');
  assert.deepEqual(sw.read(), { there: false, why: 'missing' });
  assert.match(logs.at(-1), /can be read again/);
});

// Ultron's 12-08 L3 on §84: a page that failed (ntfy and #pepper both down) started the
// 6-hour window all the same, so the spells after it were held behind a page nobody got.
test('killSwitch: only a page that went starts the window; one not sent stays owed, tried again 5 min on, said once a spell', async () => {
  assert.equal(SWITCH_PAGE_RETRY_MS, 5 * 60e3);
  const MIN = 60e3;
  const logs = [];
  const tries = [];
  let bad = true;
  let answer = { sent: false };
  const lstat = () => { if (bad) throw Object.assign(new Error('no'), { code: 'EACCES' }); return {}; };
  const clock = { t: 0 };
  const sw = killSwitch('/k', { name: 'events-off', log: l => logs.push(l), onError: async (name, code) => { tries.push([clock.t, code]); return answer; }, lstat, now: () => clock.t });
  sw();
  await settle();
  assert.deepEqual(tries, [[0, 'EACCES']]);
  const failLine = 'kill switch events-off: telling the owner failed (not sent); tried again on a read at least 5 min on while its file can\'t be read';
  assert.equal(logs.at(-1), failLine);
  // Reads inside the retry gap don't try again.
  for (const t of [MIN, 4 * MIN, 5 * MIN - 1]) { clock.t = t; sw(); await settle(); }
  assert.equal(tries.length, 1, 'a millisecond short of 5 min');
  // From 5 min on, a read tries again; a second failure is not said again.
  clock.t = 5 * MIN;
  sw();
  await settle();
  assert.deepEqual(tries.map(([t]) => t), [0, 5 * MIN]);
  assert.equal(logs.filter(l => l === failLine).length, 1, 'once a spell');
  // Sendable again: the next try goes, says so, and that page starts the window.
  answer = { sent: true, ntfy: { sent: false }, discord: { sent: true } };
  clock.t = 10 * MIN;
  sw();
  await settle();
  assert.equal(tries.length, 3);
  assert.equal(logs.at(-1), 'kill switch events-off: paged on a later try');
  clock.t = 20 * MIN;
  sw();
  await settle();
  assert.equal(tries.length, 3, 'paged: the spell owes nothing more');
  // The window runs from the page that went (10 min), not the first try (0).
  bad = false; sw();
  bad = true;
  clock.t = SWITCH_PAGE_EVERY_MS + 5 * MIN;
  sw();
  await settle();
  assert.equal(tries.length, 3, 'inside the window from the page that went');
  clock.t = SWITCH_PAGE_EVERY_MS + 10 * MIN;
  sw();
  await settle();
  assert.equal(tries.length, 4, 'owed, and paged once the window from 10 min ends');

  // A failed page doesn't hold the next spell's page for 6 h: only the retry gap.
  const t2 = [];
  const c2 = { t: 0 };
  const s2 = killSwitch('/k', { name: 'local-alerts-off', log: () => {}, onError: () => { t2.push(c2.t); return t2.length > 1; }, lstat, now: () => c2.t });
  bad = true; s2(); bad = false; s2();
  c2.t = 6 * MIN;
  bad = true; s2();
  assert.deepEqual(t2, [0, 6 * MIN], 'the first page failed, so the second spell pages at once');
  bad = false; s2();
  c2.t = 7 * MIN;
  bad = true; s2();
  assert.deepEqual(t2, [0, 6 * MIN], 'the second went: now the window holds');
  // A spell that starts inside a failed page's retry gap is not held by the window: no
  // held line, and it pages once the gap is over. Its own failure is said again.
  const l3 = [];
  const c3 = { t: 0 };
  let ok3 = false;
  const s3 = killSwitch('/k', { name: 'events-off', log: l => l3.push(l), onError: () => ok3, lstat, now: () => c3.t });
  bad = true; s3(); bad = false; s3();
  c3.t = MIN;
  bad = true; s3();
  assert.ok(!l3.some(l => l.includes('not paged again yet')), 'the retry gap is no 6-hour window');
  c3.t = 5 * MIN;
  s3();
  const said = l3.filter(l => l.includes('telling the owner failed'));
  assert.equal(said.length, 2, 'each spell says its own first failure');
  ok3 = true;
  c3.t = 10 * MIN;
  s3();
  assert.equal(l3.at(-1), 'kill switch events-off: paged on a later try');
  // A plain answer that is not `true` or `{ sent: true }` is a page not sent.
  for (const odd of [undefined, null, false, 1, 'sent', { sent: 'yes' }, { sent: 1 }]) {
    const n = [];
    const c = { t: 0 };
    const s = killSwitch('/k', { name: 'events-off', log: () => {}, onError: () => { n.push(c.t); return odd; }, lstat, now: () => c.t });
    bad = true; s();
    c.t = 5 * MIN; s();
    assert.equal(n.length, 2, JSON.stringify(odd));
  }
});

test('killSwitch: a page in flight holds the others; its answer counts for the window whichever spell it was', async () => {
  const MIN = 60e3;
  const logs = [];
  const tries = [];
  const pending = [];
  let bad = true;
  const lstat = () => { if (bad) throw Object.assign(new Error('no'), { code: 'EACCES' }); return {}; };
  const clock = { t: 0 };
  const sw = killSwitch('/k', { name: 'events-off', log: l => logs.push(l), onError: () => new Promise(resolve => { tries.push(clock.t); pending.push(resolve); }), lstat, now: () => clock.t });
  sw();
  clock.t = 10 * MIN;
  sw();
  sw();
  assert.deepEqual(tries, [0], 'one page in flight at a time');
  // The spell ends and a new one starts while the page is in flight.
  bad = false; sw();
  bad = true; sw();
  assert.deepEqual(tries, [0]);
  pending.shift()({ sent: false });
  await settle();
  assert.equal(logs.filter(l => l.includes('telling the owner failed')).length, 1);
  assert.equal(logs.at(-1), 'kill switch events-off: telling the owner failed (not sent)', 'its spell has ended: no more try said');
  // The new spell is owed its page, and the retry gap from the failed try (0) is over.
  clock.t = 10 * MIN + 1;
  sw();
  assert.deepEqual(tries, [0, 10 * MIN + 1]);
  pending.shift()({ sent: true });
  await settle();
  assert.ok(!logs.some(l => l.includes('later try')), 'this spell had no failure of its own');
  // Paged: a spell after it is held by the window.
  bad = false; sw();
  bad = true; sw();
  assert.deepEqual(tries, [0, 10 * MIN + 1]);
  assert.match(logs.at(-1), /not paged again yet/);

  // A spell that ends while its page is in flight, with no spell after it: a failure owes
  // nothing, so its line has no retry clause, and a later spell's failure is said in full.
  const l4 = [];
  const p4 = [];
  const c4 = { t: 0 };
  const s4 = killSwitch('/k', { name: 'events-off', log: l => l4.push(l), onError: () => new Promise(resolve => p4.push(resolve)), lstat, now: () => c4.t });
  bad = true; s4();
  bad = false; s4();
  p4.shift()({ sent: false });
  await settle();
  assert.equal(l4.at(-1), 'kill switch events-off: telling the owner failed (not sent)');
  c4.t = 5 * MIN;
  bad = true; s4();
  p4.shift()({ sent: false });
  await settle();
  assert.match(l4.at(-1), /telling the owner failed \(not sent\); tried again/);
  // A page that went for a spell that has ended: the window starts from it, and the spell
  // that began while it was in flight is owed its page until the window ends.
  const t2 = [];
  const p2 = [];
  const c2 = { t: 0 };
  const s2 = killSwitch('/k', { name: 'local-alerts-off', log: () => {}, onError: () => new Promise(resolve => { t2.push(c2.t); p2.push(resolve); }), lstat, now: () => c2.t });
  bad = true; s2();
  c2.t = MIN;
  bad = false; s2();
  bad = true; s2();
  p2.shift()(true);
  await settle();
  c2.t = SWITCH_PAGE_EVERY_MS - 1;
  s2();
  assert.deepEqual(t2, [0], 'inside the window of the page that went');
  c2.t = SWITCH_PAGE_EVERY_MS;
  s2();
  assert.deepEqual(t2, [0, SWITCH_PAGE_EVERY_MS], 'owed, and paged when the window ends');
  p2.shift()(true);
  await settle();
});

test('the page for an alert switch: fixed words, its name, the code, no path; ntfy gets only its title', () => {
  const words = unreadableSwitchPage('events-off', 'EACCES', 'no event is delivered to Jarvis');
  assert.equal(words, "The kill file events-off can't be read (EACCES), so JarvisOS reads it as on: no event is delivered to Jarvis until it can be read or is removed. The service log says when it started.");
  assert.doesNotMatch(words, /\//);
  assert.equal(NTFY.killSwitch, 'Alert switch unreadable');
});

test('events-off: a dangling link turns events off; no path means no switch', async t => {
  const dir = await scratch(t);
  const path = join(dir, 'events-off');
  const make = killSwitchPath => createEvents({ store: {}, ledgerPath: join(dir, 'events.json'), killSwitchPath });
  const ev = make(path);
  assert.equal(ev.killed(), false);
  await symlink(join(dir, 'gone'), path);
  assert.equal(ev.killed(), true);
  assert.equal(make(undefined).killed(), false);
  assert.equal(make('').killed(), false);
});

test('approvals-off: by default a dangling link turns the page\'s approvals off', async t => {
  const dir = await scratch(t);
  const killPath = join(dir, 'approvals-off');
  const g = createApprovals({ mode: 'on', killPath });
  assert.equal(g.serverMode(), 'on');
  assert.notEqual(g.mode(), 'off');
  await symlink(join(dir, 'gone'), killPath);
  assert.equal(g.mode(), 'off');
});

// The code of server.mjs with its whole-line comments taken out.
const code = text => text.split('\n').filter(l => !/^\s*(\/\/|\/\*|\*)/.test(l)).join('\n');

test('server.mjs reads every kill file through killSwitch, and existsSync only for the two programs', async () => {
  const src = code(await readFile(new URL('../server.mjs', import.meta.url), 'utf8'));
  const exists = [...src.matchAll(/\bexistsSync\(([^)]*)\)/g)].map(m => m[1]);
  assert.deepEqual(exists.sort(), ['SAY', 'SIPS']);
  // Since Ultron's 12-07 L5 every switch is a killSwitch (lib/kill-file.mjs): the variable
  // that holds its path is used once, as killSwitch's first argument, and nothing reads
  // a kill file another way.
  assert.doesNotMatch(src, /killFileThere/);
  for (const [path, fn, name] of [['routineOffPath', 'routineOff', "'routine-chat-off'"], ['speechOffPath', 'speechOff', "'speech-off'"], ['recoverOffPath', 'recoverOff', 'RECOVER_KILL_FILE'], ['shortcutsOffPath', 'shortcutsOff', "'shortcuts-off'"], ['proactiveOffPath', 'proactiveOff', "'proactive-off'"], ['idleOffPath', 'idleOff', "'idle-off'"], ['healOffPath', 'healOff', "'heal-off'"], ['eventsOffPath', 'eventsOff', "'events-off'"]]) {
    const uses = [...src.matchAll(new RegExp(`[^\\n]*\\b${path}\\b[^\\n]*`, 'g'))].map(m => m[0].trim()).filter(l => !l.startsWith(`const ${path} = `));
    // Four of them are joined with the autonomy all-stop (Run B; withShared, below).
    const shared = ['proactiveOff', 'idleOff', 'healOff', 'eventsOff'].includes(fn);
    const own = uses.filter(l => l.startsWith(shared ? `const ${fn} = withShared(killSwitch(${path}, { name: ${name}` : `const ${fn} = killSwitch(${path}, { name: ${name}`));
    if (shared) assert.ok(own.every(l => l.endsWith('), autonomyOff);')), `${path}: joined with autonomy-off`);
    assert.equal(own.length, 1, `${path}: one killSwitch, named ${name}`);
    // events-off's path also goes to the events module, for its own default (no read there).
    const rest = uses.filter(l => !own.includes(l));
    if (path === 'eventsOffPath') {
      assert.equal(rest.length, 1, path);
      assert.match(rest[0], /killSwitchPath: eventsOffPath, killed: eventsOff,/);
    } else {
      assert.deepEqual(rest, [], path);
    }
  }
  assert.match(src, /killed: healOff,/);
  // Loop 3 reads the same switch itself, to tell the owner's from a heals problem
  // (Ultron's 12-07 re-read of L3), by its `.read`, so a file that can't be read is told
  // from one that is there (Ultron's 12-08 L2).
  assert.ok(/createRestartLoop\(\{\s*settings: healSettings,\s*ledger: healLedger,\s*status: \(\) => heal\.status\(\),\s*killed: healOff\.read,/.test(src), 'loop 3 is given healOff.read');
  assert.equal([...src.matchAll(/killed: healOff\b/g)].length, 2, 'the runner and loop 3, nothing else');
  assert.match(src, /const localAlertsKilled = \(\) => \(localAlertsOff \?\?= killSwitch\(join\(stateDir, LOCAL_ALERTS_KILL_FILE\), \{ name: LOCAL_ALERTS_KILL_FILE, onError: pageSwitch\(/);
  assert.match(src, /const eventsOff = withShared\(killSwitch\(eventsOffPath, \{ name: 'events-off', onError: pageSwitch\(/);
  assert.match(src, /killPath: join\(stateDir, 'approvals-off'\), exists: killSwitch\(join\(stateDir, 'approvals-off'\), \{ name: 'approvals-off' \}\),/);
  // The page goes through sendAlert at high priority with its own ntfy title.
  assert.match(src, /const pageSwitch = what => async \(name, code\) => sendAlert\(\{ topic: await getTopic\(\), title: 'JarvisOS', message: unreadableSwitchPage\(name, code, what\), ntfyTitle: NTFY\.killSwitch, priority: 'high' \}\);/);
  // Only the two alert switches page, and the autonomy all-stop (it stops events too): its
  // switch is made before the pager exists, so it pages through `autonomyPage` once set.
  assert.equal([...src.matchAll(/onError: pageSwitch\(/g)].length, 2);
  assert.match(src, /const autonomyOff = killSwitch\(join\(homedir\(\), '\.local', 'state', 'jarvis-os', AUTONOMY_KILL_FILE\), \{ name: AUTONOMY_KILL_FILE, onError: \(name, code\) => \(autonomyPage \? autonomyPage\(name, code\) : false\) \}\);/);
  assert.match(src, /\nautonomyPage = pageSwitch\('/);
  // The all-stop is joined to exactly the four autonomy switches, here and nowhere else
  // (Ultron's 12-16 ruling 2), and no other code under lib/ reads its file.
  assert.equal([...src.matchAll(/withShared\(killSwitch\(/g)].length, 4);
  assert.equal([...src.matchAll(/, autonomyOff\);/g)].length, 4);
});
