// The Discord switch's read rule (lib/discord-switch.mjs; board e5157761, Ultron's 12-15
// M6): on only for a plain file of this user's at the path; anything else that is there
// reads as off and is said loudly. The cases are one table (fixtures/discord-switch-cases.json)
// so the lead's Python reader can run the very same ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, symlink, chmod, rm, readFile } from 'node:fs/promises';
import { lstatSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import net from 'node:net';
import { readDiscordSwitch, discordSwitch, isOddSwitch, DISCORD_SWITCH_NAME, DISCORD_SWITCH_PATH, SWITCH_WHY_WORDS } from '../lib/discord-switch.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const TABLE = JSON.parse(await readFile(new URL('./fixtures/discord-switch-cases.json', import.meta.url), 'utf8'));
const UID = process.getuid();

// Makes `make` at `<dir>/discord-feeds-off` and answers the path to read, the uid to read
// it as, and a cleanup.
async function make(dir, kind) {
  const path = join(dir, DISCORD_SWITCH_NAME);
  const done = [];
  let uid = UID;
  switch (kind) {
    case 'nothing': break;
    case 'file': await writeFile(path, 'off\n'); break;
    case 'empty-file': await writeFile(path, ''); break;
    case 'link-to-file': await writeFile(join(dir, 'real'), 'off\n'); await symlink(join(dir, 'real'), path); break;
    case 'link-to-folder': await mkdir(join(dir, 'real-dir')); await symlink(join(dir, 'real-dir'), path); break;
    case 'dangling-link': await symlink(join(dir, 'gone'), path); break;
    case 'folder': await mkdir(path); break;
    case 'fifo': execFileSync('/usr/bin/mkfifo', [path]); break;
    case 'socket': {
      const server = net.createServer();
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(path, resolve); });
      done.push(() => new Promise(resolve => server.close(() => resolve())));
      break;
    }
    case 'file-of-another-user': await writeFile(path, 'off\n'); uid = UID + 1; break;
    case 'under-a-file': await writeFile(join(dir, 'parent'), 'x'); return { path: join(dir, 'parent', DISCORD_SWITCH_NAME), uid, done };
    case 'in-unreadable-folder': {
      const parent = join(dir, 'locked');
      await mkdir(parent);
      await writeFile(join(parent, DISCORD_SWITCH_NAME), 'off\n');
      await chmod(parent, 0o000);
      done.push(() => chmod(parent, 0o700));
      return { path: join(parent, DISCORD_SWITCH_NAME), uid, done };
    }
    default: throw new Error(`no maker for ${kind}`);
  }
  return { path, uid, done };
}

test('the shared table covers every answer the reader gives', () => {
  const whys = new Set(TABLE.cases.map(c => c.why));
  for (const w of ['file', 'missing', ...Object.keys(SWITCH_WHY_WORDS)]) assert.ok(whys.has(w), w);
  for (const c of TABLE.cases) assert.equal(c.on, c.why === 'file', `${c.make}: on exactly for a plain file`);
});

for (const c of TABLE.cases) {
  test(`shared case: ${c.make} reads ${c.on ? 'on' : 'off'} (${c.why})`, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'dsw-'));
    const { path, uid, done } = await make(dir, c.make);
    t.after(async () => { for (const d of done) await d(); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
    if (c.make === 'in-unreadable-folder') {
      // root (or a reader that can still search the folder) gets past mode 000.
      let blocked = false;
      try { lstatSync(path); } catch { blocked = true; }
      if (!blocked) { t.skip('this user can still search a mode-000 folder'); return; }
    }
    assert.deepEqual(readDiscordSwitch(path, { uid }), { on: c.on, why: c.why });
  });
}

test('the switch\'s path is the JarvisOS state folder\'s, not the agents\' writable one (Ultron\'s H1)', () => {
  assert.equal(DISCORD_SWITCH_PATH, join(homedir(), '.local', 'state', 'jarvis-os', 'discord-feeds-off'));
  assert.ok(!DISCORD_SWITCH_PATH.includes('/.local/state/jarvis/'), 'never ~/.local/state/jarvis/');
});

test('an lstat error with no errno-shaped code reads off as "error", and never throws', () => {
  const thrower = err => () => { throw err; };
  assert.deepEqual(readDiscordSwitch('/x', { lstat: thrower(new Error('boom')) }), { on: false, why: 'error' });
  assert.deepEqual(readDiscordSwitch('/x', { lstat: thrower(Object.assign(new Error('x'), { code: 'not a code; rm -rf' })) }), { on: false, why: 'error' });
  assert.deepEqual(readDiscordSwitch('/x', { lstat: thrower(Object.assign(new Error('x'), { code: 'ELOOP' })) }), { on: false, why: 'ELOOP' });
  assert.deepEqual(readDiscordSwitch('/x', { lstat: thrower(Object.assign(new Error('x'), { code: 'ENOENT' })) }), { on: false, why: 'missing' });
});

// A stat stand-in for the kinds, so the owner check is seen apart from the kind checks.
const statOf = ({ file = false, dir = false, link = false, fifo = false, uid = UID } = {}) => () => ({
  isFile: () => file, isDirectory: () => dir, isSymbolicLink: () => link, isFIFO: () => fifo, uid
});
test('each check stands alone: a link is refused before its kind, and the owner is checked on a regular file', () => {
  assert.deepEqual(readDiscordSwitch('/x', { lstat: statOf({ file: true }) }), { on: true, why: 'file' });
  assert.deepEqual(readDiscordSwitch('/x', { lstat: statOf({ file: true, uid: UID + 7 }) }), { on: false, why: 'not-mine' });
  assert.deepEqual(readDiscordSwitch('/x', { lstat: statOf({ file: true, link: true }) }), { on: false, why: 'link' });
  assert.deepEqual(readDiscordSwitch('/x', { lstat: statOf({ dir: true }) }), { on: false, why: 'folder' });
  assert.deepEqual(readDiscordSwitch('/x', { lstat: statOf({ fifo: true }) }), { on: false, why: 'fifo' });
  assert.deepEqual(readDiscordSwitch('/x', { lstat: statOf({}) }), { on: false, why: 'not-a-file' });
  // The default uid is this process's own.
  assert.deepEqual(readDiscordSwitch('/x', { lstat: statOf({ file: true }) }).on, true);
});

test('the server\'s switch: a plain file is on, nothing is off, both quietly; an odd one is said once a spell, and its end once', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsw-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, DISCORD_SWITCH_NAME);
  const lines = [];
  const sw = discordSwitch(path, { log: l => lines.push(l) });
  assert.equal(sw(), false);
  await writeFile(path, '');
  assert.equal(sw(), true);
  assert.deepEqual(sw.read(), { on: true, why: 'file' });
  assert.deepEqual(lines, [], 'a plain file and no file are the normal states');
  await rm(path);
  await symlink(join(dir, 'elsewhere'), path);
  assert.equal(sw(), false);
  assert.equal(sw(), false);
  assert.equal(lines.length, 1, 'once a spell');
  assert.match(lines[0], /^discord switch discord-feeds-off: there is something at its path, but it is a symbolic link, so it reads as off and Discord keeps posting; only a plain file of this user's turns it on$/);
  assert.ok(!lines[0].includes(dir), 'never the path');
  // A different oddity is a new line.
  await rm(path);
  await mkdir(path);
  assert.equal(sw(), false);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /but it is a folder,/);
  await rm(path, { recursive: true });
  assert.equal(sw(), false);
  assert.deepEqual(lines.slice(2), ['discord switch discord-feeds-off: it reads plainly again (off: it is not there)']);
  await mkdir(path);
  sw();
  await rm(path, { recursive: true });
  await writeFile(path, 'x');
  assert.equal(sw(), true);
  assert.equal(lines.at(-1), 'discord switch discord-feeds-off: it reads plainly again (on: Discord is switched off)');
  // An error with a code is named by it.
  const errLines = [];
  const bad = discordSwitch('/x', { log: l => errLines.push(l), lstat: () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); } });
  assert.equal(bad(), false);
  assert.match(errLines[0], /but it could not be read \(EACCES\), so it reads as off/);
});

test('isOddSwitch: only a plain on or a plain absence is quiet', () => {
  assert.equal(isOddSwitch({ on: true, why: 'file' }), false);
  assert.equal(isOddSwitch({ on: false, why: 'missing' }), false);
  for (const why of ['link', 'folder', 'fifo', 'not-a-file', 'not-mine', 'EACCES', 'error']) assert.equal(isOddSwitch({ on: false, why }), true, why);
});

guardLivePort(test, assert);
