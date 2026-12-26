// What build-page.mjs and test-tree.mjs share: a folder of their own to work in, git and other programs
// with nothing of the caller's environment, and steps that say which of them failed.
// Tests: server/test/build-page.test.mjs and test-tree.test.mjs.
import { promisify } from 'node:util';
import { lstat, mkdir, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFile } from '../server/lib/child-process.mjs';

export const run = promisify(execFile);
export const CLT = '/Library/Developer/CommandLineTools/usr/bin';
// The server's state folder, with its sockets in it: outside what the agents' sandbox lets them
// write, as is every folder above it.
export const STATE = join(homedir(), '.local', 'state', 'jarvis-os');
export const ID = /^[0-9a-f]{40}$/;
export const GIT_MS = 60e3;
export const LEFT_MS = 24 * 3600e3; // a folder a killed run left is taken away after this long

// An error whose words are for whoever ran the program.
export const stop = why => { throw Object.assign(new Error(why), { said: true }); };
export const statOf = async path => { try { return await lstat(path); } catch (err) { if (err.code === 'ENOENT') return null; throw err; } };
export const mine = s => s.isDirectory() && s.uid === process.getuid();

// A folder of this user's that nobody else may read or write, by its real path.
async function ownPlace(place) {
  await mkdir(place, { recursive: true, mode: 0o700 });
  const s = await lstat(place);
  if (!mine(s) || (s.mode & 0o077) !== 0) stop(`${place} must be a folder of yours alone (mode 700)`);
  return realpath(place);
}

// `work` with a fresh folder in `place`, named `<kind>-…`, which goes whatever becomes of it.
export async function inOwnFolder({ place, kind, say, now = Date.now }, work) {
  const root = await ownPlace(place);
  for (const name of await readdir(root)) {
    const old = name.startsWith(`${kind}-`) ? await statOf(join(root, name)) : null;
    if (old !== null && now() - old.mtimeMs > LEFT_MS) await rm(join(root, name), { recursive: true, force: true });
  }
  const dir = await mkdtemp(join(root, `${kind}-`));
  try { return await work(dir); } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(err => say(`${dir} could not be taken away (${err.code})`));
  }
}

// The whole environment of a program: no variable of npm's, git's or node's from outside chooses anything.
export const bareEnv = (home, tmp) => ({ PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, TMPDIR: tmp, LANG: 'en_US.UTF-8' });

// git with that environment: `git(at, …args)` gives its words, `git.raw(input, at, …args)` its bytes.
export function gitWith(env) {
  const gitEnv = { ...env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
  const raw = async (input, at, ...args) => {
    const p = run(join(CLT, 'git'), ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'gc.auto=0', '-C', at, ...args], { env: gitEnv, timeout: GIT_MS, killSignal: 'SIGKILL', maxBuffer: 256 * 1024 * 1024, encoding: 'buffer' });
    p.child.stdin.on('error', () => {}); // it ended before it read all: its exit says why
    p.child.stdin.end(input);
    return (await p).stdout;
  };
  return Object.assign(async (at, ...args) => (await raw('', at, ...args)).toString('utf8').trim(), { raw });
}

export const NPM = join(dirname(process.execPath), 'npm');
// The packages that `at`'s package-lock.json names, each checked against its hash there: no install
// script, no settings file (the two named don't exist, and npm wants two different names), and a cache
// of its own in `dir`.
export const npmCi = (npm, at, { dir, home, env, more = [] }) => run(npm, ['ci', ...more, '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier', `--prefix=${at}`, '--registry=https://registry.npmjs.org/', `--cache=${join(dir, 'npm')}`, `--userconfig=${join(home, 'user-npmrc')}`, `--globalconfig=${join(home, 'global-npmrc')}`],
  { cwd: at, env, timeout: 5 * 60e3, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 });

// `doing(what, fn)` says the step and runs it; what fails is told by its name and its last words.
export const steps = say => async (what, fn) => {
  say(what);
  try { return await fn(); } catch (err) {
    if (err.said) throw err;
    const words = [err.stderr, err.stdout, err.message].map(x => String(x ?? '').trim()).find(x => x !== '') ?? '';
    return stop(`${what} failed${err.killed ? ' (it took too long)' : ''}:\n${words.split('\n').slice(-15).join('\n')}`);
  }
};
