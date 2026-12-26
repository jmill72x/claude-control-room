#!/usr/bin/env node
// Builds the page the server serves (web/dist) from a landed commit alone:
//
//   node bin/build-page.mjs <commit>     the commit main is at, all 40 digits
//
// What is served should be what was reviewed. `npm run build` in web/ runs the packages installed
// there, which are no part of any commit. This takes nothing from the checkout but the commit:
//
//   1. The commit must be main's tip, here and once more right before the swap.
//   2. A fresh folder of its own is made in PLACE, beside the server's sockets: 0700, and outside
//      what the agents' sandbox lets them write, as is every folder above it. All below happens there.
//   3. The commit is fetched into a new repository, a clone of that one commit. That names every
//      object by its content again, so one that was forged in the checkout's store does not come
//      along: the fetch fails.
//   4. `npm ci` with no install scripts and a home and a cache of its own: exactly what
//      package-lock.json names, each checked against its hash there.
//   5. The build, whose build.json must name the commit and say that nothing was changed.
//   6. The new folder and web/dist trade places in one step (macOS renamex_np, RENAME_SWAP): the
//      server reads the old page or the new one, never half of either.
// A step that fails ends it before 6, so the old page stays. The folder goes either way.
//
// Exit 0 built, 1 failed, 2 usage. It needs registry.npmjs.org. It restarts nothing.
// Tests: server/test/build-page.test.mjs. Why and what else: docs/readme/a-page-build.md.
import { promisify } from 'node:util';
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from '../server/lib/child-process.mjs';

const run = promisify(execFile);
const CLT = '/Library/Developer/CommandLineTools/usr/bin';
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PLACE = join(homedir(), '.local', 'state', 'jarvis-os', 'page-builds');
const COMMIT = /^[0-9a-f]{40}$/;
const GIT_MS = 60e3, NPM_MS = 5 * 60e3, BUILD_MS = 3 * 60e3;
export const LEFT_MS = 24 * 3600e3; // a folder a killed build left is taken away after this long
const REGISTRY = 'https://registry.npmjs.org/';
// RENAME_SWAP is 2 (sys/stdio.h). Node has no call for it.
const SWAP = `import ctypes, os, sys
libc = ctypes.CDLL(None, use_errno=True)
if libc.renamex_np(os.fsencode(sys.argv[1]), os.fsencode(sys.argv[2]), ctypes.c_uint(2)) != 0:
    sys.exit(os.strerror(ctypes.get_errno()))
`;

const stop = why => { throw Object.assign(new Error(why), { said: true }); };
const statOf = async path => { try { return await lstat(path); } catch (err) { if (err.code === 'ENOENT') return null; throw err; } };
const mine = s => s.isDirectory() && s.uid === process.getuid();

// A folder of this user's that nobody else may read or write, by its real path.
async function ownPlace(place) {
  await mkdir(place, { recursive: true, mode: 0o700 });
  const s = await lstat(place);
  if (!mine(s) || (s.mode & 0o077) !== 0) stop(`${place} must be a folder of yours alone (mode 700)`);
  return realpath(place);
}

// `npm` and `env` are for the tests: another npm, and variables its children need.
export async function buildPage({ commit, repo = REPO, place = PLACE, npm = join(dirname(process.execPath), 'npm'), env = {}, now = Date.now, log = console.log, step = async () => {} }) {
  if (typeof commit !== 'string' || !COMMIT.test(commit)) stop('name the commit by all its 40 digits');
  const web = join(await realpath(repo), 'web'), dist = join(web, 'dist');
  if (await realpath(web) !== web) stop('web is not a folder of the checkout itself');
  const served = await statOf(dist);
  if (served !== null && !mine(served)) stop('web/dist is not a folder of yours');

  const root = await ownPlace(place);
  for (const name of await readdir(root)) {
    const old = name.startsWith('build-') ? await statOf(join(root, name)) : null;
    if (old !== null && now() - old.mtimeMs > LEFT_MS) await rm(join(root, name), { recursive: true, force: true });
  }
  const dir = await mkdtemp(join(root, 'build-'));
  try {
    const src = join(dir, 'src'), out = join(dir, 'dist'), home = join(dir, 'home');
    await mkdir(home);
    // vite climbs from web/ to the first folder that says it is a workspace, and runs a PostCSS config it
    // finds on the way. The climb ends here, whatever stands above. npm's ends by `--prefix`.
    await writeFile(join(dir, 'lerna.json'), '{}');
    // Nothing of this process's own environment: no variable of npm's, git's or node's chooses anything.
    const bare = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, TMPDIR: dir, LANG: 'en_US.UTF-8', ...env };
    const gitEnv = { ...bare, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
    const git = async (at, ...args) => (await run(join(CLT, 'git'), ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'gc.auto=0', '-C', at, ...args], { env: gitEnv, timeout: GIT_MS, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 })).stdout.trim();
    const onMain = async () => { if (await git(repo, 'rev-parse', '--verify', 'refs/heads/main') !== commit) stop('main is not at that commit'); };
    const doing = async (what, fn) => {
      log(`build-page: ${what}`);
      try { return await fn(); } catch (err) {
        if (err.said) throw err;
        const tail = String(err.stderr || err.stdout || err.message).trim().split('\n').slice(-15).join('\n');
        stop(`${what} failed${err.killed ? ' (it took too long)' : ''}:\n${tail}`);
      }
    };

    await onMain();
    await doing('a fresh export of the commit', async () => {
      await mkdir(src);
      await git(src, 'init', '-q', '--initial-branch=build');
      await git(src, '-c', 'fetch.fsckObjects=true', 'fetch', '-q', '--depth=1', '--no-tags', `file://${encodeURI(await realpath(repo))}`, 'refs/heads/main');
      if (await git(src, 'rev-parse', 'FETCH_HEAD') !== commit) stop('main moved while it was read');
      await git(src, 'checkout', '-q', '--detach', commit);
    });
    const at = join(src, 'web');
    // The two settings files don't exist, and npm wants two different names.
    await doing('npm ci', () => run(npm, ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier', `--prefix=${at}`, `--registry=${REGISTRY}`, `--cache=${join(dir, 'npm')}`, `--userconfig=${join(home, 'user-npmrc')}`, `--globalconfig=${join(home, 'global-npmrc')}`],
      { cwd: at, env: bare, timeout: NPM_MS, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 }));
    await doing('the build', () => run(process.execPath, [join(at, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', out, '--emptyOutDir'],
      { cwd: at, env: bare, timeout: BUILD_MS, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 }));
    const files = await doing('a look at what was built', () => checkBuilt(out, commit));

    await step('built');
    await onMain();
    await doing('the swap', async () => {
      await chmod(out, 0o755);
      if (served === null) await rename(out, dist); // the first build there is
      else await run(join(CLT, 'python3'), ['-I', '-S', '-c', SWAP, out, dist], { env: bare, timeout: GIT_MS, killSignal: 'SIGKILL' });
    });
    log(`build-page: the page is built from ${commit.slice(0, 7)} (${files} files)`);
    return { commit, files };
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(err => log(`build-page: ${dir} could not be taken away (${err.code})`));
  }
}

// What is there to be served: plain files and folders alone, a page with every file it names, and the
// stamp of this commit. Resolves to how many files there are.
async function checkBuilt(out, commit) {
  if (!(await lstat(out)).isDirectory()) stop('the build made no folder');
  let files = 0;
  for (const e of await readdir(out, { recursive: true, withFileTypes: true })) {
    if (e.isFile()) files += 1; else if (!e.isDirectory()) stop('the build holds something that is no plain file');
  }
  const html = await readFile(join(out, 'index.html'), 'utf8');
  const named = [...html.matchAll(/(?:src|href)="\/([^"?#]+)"/g)].map(m => m[1]);
  if (!named.some(f => f.endsWith('.js'))) stop('the page names no script');
  for (const f of named) if ((await statOf(join(out, f)))?.isFile() !== true) stop(`the page names ${f}, which was not built`);
  const stamp = JSON.parse(await readFile(join(out, 'build.json'), 'utf8'));
  if (stamp?.commit !== commit || stamp.clean !== true) stop('build.json does not say that it is that commit, unchanged');
  return files;
}

if (process.argv[1] && await realpath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !COMMIT.test(args[0])) {
    console.error('usage: node bin/build-page.mjs <commit, all 40 digits>');
    process.exitCode = 2;
  } else {
    try { await buildPage({ commit: args[0] }); } catch (err) {
      console.error(`build-page: ${err.said ? err.message : err.code ?? err.name}\nbuild-page: the page that is served was not changed`);
      process.exitCode = 1;
    }
  }
}
