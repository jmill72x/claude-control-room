// Every kill switch reads its file the one way (board e6477a55, Ultron's 11-19 L5): by
// lstat (lib/kill-file.mjs, killFileThere), so a link whose target is gone still counts
// as there. `existsSync` follows the link and called a dangling one "not there", which
// left on the very thing the file was put there to stop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, symlink, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { killFileThere, readKillFile, killSwitch, unreadableSwitchPage, SWITCH_PAGE_EVERY_MS } from '../lib/kill-file.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';
import { killFileThere as fromHeal } from '../lib/heal.mjs';
import { createEvents } from '../lib/events.mjs';
import { createApprovals } from '../lib/approvals.mjs';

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
  const sw = killSwitch('/secret/path/events-off', { name: 'events-off', log: l => logs.push(l), onError: (name, code) => { pages.push([name, code]); }, lstat, now: () => clock.t });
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
test('killSwitch: a flapping file pages at most once in 6 h; a spell held inside the window pages once it ends if still unreadable', () => {
  assert.equal(SWITCH_PAGE_EVERY_MS, 6 * 3600e3);
  const HOUR = 3600e3;
  const logs = [];
  const pages = [];
  let bad = false;
  const lstat = () => { if (bad) throw Object.assign(new Error('no'), { code: 'EACCES' }); return {}; };
  const clock = { t: 1000 };
  const sw = killSwitch('/k', { name: 'local-alerts-off', log: l => logs.push(l), onError: (name, code) => { pages.push([clock.t, code]); }, lstat, now: () => clock.t });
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
  const s2 = killSwitch('/k', { name: 'events-off', log: () => {}, onError: () => { late.push(c2.t); }, lstat, now: () => c2.t });
  bad = true; s2(); bad = false; s2();
  c2.t = HOUR;
  bad = true; s2();
  c2.t = SWITCH_PAGE_EVERY_MS;
  s2();
  c2.t = 3 * SWITCH_PAGE_EVERY_MS;
  s2();
  assert.deepEqual(late, [0, SWITCH_PAGE_EVERY_MS]);
  // A wall clock set back is no concern: `now` is monotonic by default.
  const mono = killSwitch('/k', { name: 'events-off', log: () => {}, onError: () => { pages.push('mono'); }, lstat });
  bad = true; mono(); bad = false; mono(); bad = true; mono();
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
  assert.equal(logs.at(-1), 'kill switch local-alerts-off: telling the owner failed (EPIPE)');
  const rejects = killSwitch('/k', { name: 'events-off', log: l => logs.push(l), onError: async () => { throw new Error('net'); }, lstat: err });
  assert.equal(rejects(), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(logs.at(-1), 'kill switch events-off: telling the owner failed (error)');
  const quiet = [];
  const plain = killSwitch('/k', { name: 'idle-off', log: l => quiet.push(l), lstat: err });
  assert.equal(plain(), true);
  assert.equal(quiet.length, 1, 'said, with no page to fail');
  const unnamed = killSwitch('/k', { log: l => quiet.push(l), lstat: err });
  unnamed();
  assert.match(quiet.at(-1), /^kill switch a kill file: /);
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
    const own = uses.filter(l => l.startsWith(`const ${fn} = killSwitch(${path}, { name: ${name}`));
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
  // (Ultron's 12-07 re-read of L3).
  assert.match(src, /createRestartLoop\(\{\s*settings: healSettings,\s*ledger: healLedger,\s*status: \(\) => heal\.status\(\),\s*killed: healOff,/);
  assert.match(src, /killed: \(\) => \(localAlertsOff \?\?= killSwitch\(join\(stateDir, LOCAL_ALERTS_KILL_FILE\), \{ name: LOCAL_ALERTS_KILL_FILE, onError: pageSwitch\(/);
  assert.match(src, /const eventsOff = killSwitch\(eventsOffPath, \{ name: 'events-off', onError: pageSwitch\(/);
  assert.match(src, /killPath: join\(stateDir, 'approvals-off'\), exists: killSwitch\(join\(stateDir, 'approvals-off'\), \{ name: 'approvals-off' \}\),/);
  // The page goes through sendAlert at high priority with its own ntfy title.
  assert.match(src, /const pageSwitch = what => async \(name, code\) => sendAlert\(\{ topic: await getTopic\(\), title: 'JarvisOS', message: unreadableSwitchPage\(name, code, what\), ntfyTitle: NTFY\.killSwitch, priority: 'high' \}\);/);
  // Only the two alert switches page.
  assert.equal([...src.matchAll(/onError: pageSwitch\(/g)].length, 2);
});
