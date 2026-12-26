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
import { chmod, lstat, mkdir, readdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bareEnv, CLT, GIT_MS, gitWith, ID as COMMIT, inOwnFolder, mine, NPM, npmCi, run, STATE, statOf, steps, stop } from './closed-folder.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PLACE = join(STATE, 'page-builds');
const BUILD_MS = 3 * 60e3;
// RENAME_SWAP is 2 (sys/stdio.h). Node has no call for it.
const SWAP = `import ctypes, os, sys
libc = ctypes.CDLL(None, use_errno=True)
if libc.renamex_np(os.fsencode(sys.argv[1]), os.fsencode(sys.argv[2]), ctypes.c_uint(2)) != 0:
    sys.exit(os.strerror(ctypes.get_errno()))
`;

// `npm` and `env` are for the tests: another npm, and variables its children need.
export async function buildPage({ commit, repo = REPO, place = PLACE, npm = NPM, env = {}, now = Date.now, log = console.log, step = async () => {} }) {
  const say = l => log(`build-page: ${l}`);
  if (typeof commit !== 'string' || !COMMIT.test(commit)) stop('name the commit by all its 40 digits');
  const web = join(await realpath(repo), 'web'), dist = join(web, 'dist');
  if (await realpath(web) !== web) stop('web is not a folder of the checkout itself');
  const served = await statOf(dist);
  if (served !== null && !mine(served)) stop('web/dist is not a folder of yours');

  return inOwnFolder({ place, kind: 'build', say, now }, async dir => {
    const src = join(dir, 'src'), out = join(dir, 'dist'), home = join(dir, 'home');
    await mkdir(home);
    // vite climbs from web/ to the first folder that says it is a workspace, and runs a PostCSS config it
    // finds on the way. The climb ends here, whatever stands above. npm's ends by `--prefix`.
    await writeFile(join(dir, 'lerna.json'), '{}');
    const bare = { ...bareEnv(home, dir), ...env }, git = gitWith(bare), doing = steps(say);
    const onMain = async () => { if (await git(repo, 'rev-parse', '--verify', 'refs/heads/main') !== commit) stop('main is not at that commit'); };

    await onMain();
    await doing('a fresh export of the commit', async () => {
      await mkdir(src);
      await git(src, 'init', '-q', '--initial-branch=build');
      await git(src, '-c', 'fetch.fsckObjects=true', 'fetch', '-q', '--depth=1', '--no-tags', `file://${encodeURI(await realpath(repo))}`, 'refs/heads/main');
      if (await git(src, 'rev-parse', 'FETCH_HEAD') !== commit) stop('main moved while it was read');
      await git(src, 'checkout', '-q', '--detach', commit);
    });
    const at = join(src, 'web');
    await doing('npm ci', () => npmCi(npm, at, { dir, home, env: bare }));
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
    say(`the page is built from ${commit.slice(0, 7)} (${files} files)`);
    return { commit, files };
  });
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
