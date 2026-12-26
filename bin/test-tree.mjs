#!/usr/bin/env node
// Runs both test suites on one exact tree, before it lands:
//
//   node bin/test-tree.mjs <tree>     all 40 digits: `git write-tree` for what is staged
//
// What is tested should be what was reviewed. A worktree is a folder like any other, so its files can
// have changed since. This takes nothing from it but the objects the tree names:
//
//   1. A fresh folder of its own is made in PLACE, as build-page.mjs makes one (closed-folder.mjs).
//   2. The tree's objects are packed out of this checkout's store, which its worktrees share, and read
//      into a new repository there. That names every object by its content again, and a tree with one
//      missing is refused: so one that was forged in the store ends it, before any test runs.
//   3. A commit of that tree is made there, for the tests that ask git, and checked out.
//   4. `npm ci` in web/, as for the page but without what only a build needs: a few web tests load
//      React. The server's suite needs no package.
//   5. The server's suite, then the web's: never side by side, since some tests measure time.
// The totals and names are the test runner's own events, not what a test prints. The folder goes.
//
// Run it from the main checkout, after its own commit landed: never the copy in the worktree that is
// tested. It needs registry.npmjs.org. Exit 0 every test passed (one skipped did not), 1 not so, 2 usage.
// Tests: server/test/test-tree.test.mjs. Why, and what it does not do: docs/readme/tests-of-an-exact-tree.md.
import { mkdir, readFile, realpath } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bareEnv, gitWith, ID, inOwnFolder, NPM, npmCi, run, STATE, statOf, steps, stop } from './closed-folder.mjs';

const SELF = fileURLToPath(import.meta.url);
const REPO = resolve(dirname(SELF), '..');
export const PLACE = join(STATE, 'test-runs');
const SUITE_MS = 20 * 60e3;
const SUITES = ['server', 'web'];

// The runner's reporter (`--test-reporter` names this file): one line of JSON for each thing worth
// saying, and the totals. What the tests print arrives as other events, which are left out.
export default async function* report(source) {
  for await (const { type, data } of source) {
    if (type === 'test:summary' && data.file === undefined) yield `${JSON.stringify({ counts: data.counts, success: data.success })}\n`;
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const how = data.skip !== undefined ? 'skipped' : data.todo !== undefined ? 'todo' : type === 'test:fail' ? 'failed' : null;
    const err = data.details?.error;
    if (how === null || err?.failureType === 'subtestsFailed') continue; // those are named themselves
    const why = how === 'failed' ? err?.message : data.skip ?? data.todo;
    yield `${JSON.stringify({ how, name: data.name, file: data.file, why: typeof why === 'string' ? why.trim().split('\n')[0].slice(0, 200) : '' })}\n`;
  }
}

// `npm` and `tmp` are for the tests: another npm, and a temp folder of their own.
export async function testTree({ tree, repo = REPO, place = PLACE, npm = NPM, tmp, now = Date.now, log = console.log }) {
  if (typeof tree !== 'string' || !ID.test(tree)) stop('name the tree by all its 40 digits');
  if ((await statOf(join(repo, '.git')))?.isDirectory() !== true) stop('run it from the main checkout, not from a worktree');
  const say = l => log(`test-tree: ${l}`);
  return inOwnFolder({ place, kind: 'run', say, now }, async dir => {
    const src = join(dir, 'src'), home = join(dir, 'home');
    await mkdir(home);
    const bare = bareEnv(home, dir), git = gitWith(bare), doing = steps(say);
    const files = await doing('a fresh copy of the tree', async () => {
      const type = await git(repo, 'cat-file', '-t', tree);
      if (type !== 'tree') stop(`${tree} is a ${type}, not a tree`);
      await mkdir(src);
      await git(src, 'init', '-q', '--initial-branch=test');
      const pack = await git.raw(`${tree}\n`, repo, 'pack-objects', '--revs', '--stdout', '-q');
      await git.raw(pack, src, 'index-pack', '--stdin', '--strict');
      const commit = await git(src, '-c', 'user.name=test-tree', '-c', 'user.email=test-tree@localhost', 'commit-tree', tree, '-m', 'The tree under test');
      await git(src, 'checkout', '-q', '--detach', commit);
      // Each suite as its own package.json runs it: `node --test <files>`, and nothing else.
      const found = {};
      for (const name of SUITES) {
        const script = JSON.parse(await readFile(join(src, name, 'package.json'), 'utf8')).scripts?.test;
        found[name] = /^node --test (test\/[\w.*-]+)$/.exec(script)?.[1] ?? stop(`${name}/package.json runs its tests in a way this does not know`);
      }
      return found;
    });
    await doing('npm ci', () => npmCi(npm, join(src, 'web'), { dir, home, env: bare, more: ['--omit=dev'] }));
    // The tests run as whoever runs this, in the account's own home and temp folder: some compare a
    // copy here with the file it was made from there.
    const { username, homedir } = userInfo();
    const temp = tmp ?? (await run('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'])).stdout.trim();
    const env = { ...bareEnv(homedir, temp), USER: username, LOGNAME: username };
    const suites = [];
    for (const name of SUITES) suites.push(await doing(`the ${name} suite`, () => suite(name, join(src, name), files[name], env, log)));
    const ok = suites.every(s => s.ok);
    say(`tree ${tree} ${ok ? 'passed' : 'did NOT pass'}`);
    return { ok, suites };
  });
}

async function suite(name, at, files, env, log) {
  const began = Date.now();
  // A failed test ends the runner with 1: its events say which.
  const r = await run(process.execPath, ['--test', `--test-reporter=${SELF}`, '--test-reporter-destination=stdout', files],
    { cwd: at, env, timeout: SUITE_MS, maxBuffer: 64 * 1024 * 1024 }).catch(err => err);
  const lines = String(r.stdout ?? '').split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l));
  const total = lines.findLast(l => l.counts);
  if (total === undefined || r.killed) stop(`the ${name} suite gave no totals${r.killed ? ' (it took too long)' : ''}:\n${String(r.stderr || r.message || '').trim().split('\n').slice(-15).join('\n')}`);
  const { tests, passed, failed, cancelled, skipped, todo } = total.counts;
  log(`  ${name}: ${tests} tests, ${passed} passed, ${failed} failed, ${cancelled} cancelled, ${skipped} skipped, ${todo} todo (${Math.round((Date.now() - began) / 1000)} s)`);
  for (const l of lines) if (l.how) log(`  ${l.how}: ${l.name} (${l.file ? relative(dirname(at), l.file) : '?'})${l.why ? `: ${l.why}` : ''}`);
  return { name, counts: { tests, passed, failed, cancelled, skipped, todo }, ok: r.code === undefined && total.success === true && tests > 0 && passed === tests };
}

// (As the runner's reporter this file is only imported, and what stands there is a pattern.)
if (process.argv[1] && await realpath(process.argv[1]).catch(() => null) === SELF) {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !ID.test(args[0])) {
    console.error('usage: node bin/test-tree.mjs <tree, all 40 digits>');
    process.exitCode = 2;
  } else {
    try { if (!(await testTree({ tree: args[0] })).ok) process.exitCode = 1; } catch (err) {
      console.error(`test-tree: ${err.said ? err.message : err.code ?? err.name}\ntest-tree: tree ${args[0]} was NOT tested to its end`);
      process.exitCode = 1;
    }
  }
}
