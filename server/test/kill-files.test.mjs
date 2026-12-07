// Every kill switch reads its file the one way (board e6477a55, Ultron's 11-19 L5): by
// lstat (lib/kill-file.mjs, killFileThere), so a link whose target is gone still counts
// as there. `existsSync` follows the link and called a dangling one "not there", which
// left on the very thing the file was put there to stop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, symlink, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { killFileThere } from '../lib/kill-file.mjs';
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

test('server.mjs reads every kill file through killFileThere, and existsSync only for the two programs', async () => {
  const src = code(await readFile(new URL('../server.mjs', import.meta.url), 'utf8'));
  const exists = [...src.matchAll(/\bexistsSync\(([^)]*)\)/g)].map(m => m[1]);
  assert.deepEqual(exists.sort(), ['SAY', 'SIPS']);
  // Each switch by name: the variable that holds its path is read only by killFileThere.
  const reads = name => [...src.matchAll(new RegExp(`(\\w+)\\(${name}\\)`, 'g'))].map(m => m[1]);
  for (const name of ['routineOffPath', 'speechOffPath', 'recoverOffPath', 'shortcutsOffPath', 'proactiveOffPath', 'idleOffPath', 'healOffPath']) {
    const r = reads(name);
    assert.ok(r.length > 0, `${name} is read`);
    assert.deepEqual([...new Set(r)], ['killFileThere'], name);
  }
  assert.match(src, /killFileThere\(join\(stateDir, LOCAL_ALERTS_KILL_FILE\)\)/);
  assert.match(src, /killSwitchPath: eventsOffPath/);
  assert.match(src, /killPath: join\(stateDir, 'approvals-off'\)/);
});
