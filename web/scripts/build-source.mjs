// What a build of the page is made from, for build.json (vite.config.js): the commit the
// checkout is on, and whether the build's inputs are that commit's, unchanged. The server
// compares it with main to say whether the page waits for a build (server/lib/whats-live.mjs;
// board c151649b). Null when it can't be read (no git, a copy that is no checkout): the build
// goes on, and the page then says "not known", never "up to date".
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

// The build's inputs, by the server's list (PAGE_PATHS, server/lib/heal-programs.mjs).
export const BUILD_PATHS = Object.freeze(['web/src', 'web/public', 'web/index.html', 'web/vite.config.js', 'web/package.json', 'web/package-lock.json']);
// The Command Line Tools' git where there is one, never macOS's shim for it (README, "No xcrun shim").
const CLT_GIT = '/Library/Developer/CommandLineTools/usr/bin/git';
const TIMEOUT_MS = 10e3;

const runGit = (repo, args) => execFileSync(existsSync(CLT_GIT) ? CLT_GIT : 'git',
  ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-C', repo, ...args], {
    encoding: 'utf8', timeout: TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '/', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_OPTIONAL_LOCKS: '0', GIT_NO_REPLACE_OBJECTS: '1' }
  });

export function buildSource(repo, { run = runGit } = {}) {
  try {
    // `--show-cdup` is empty only in a checkout's top folder: a copy inside some other
    // repository must not pass that one's commit off as its own.
    const [up, commit] = String(run(repo, ['rev-parse', '--show-cdup', 'HEAD'])).split('\n');
    if (up !== '' || !/^[0-9a-f]{40}$/.test(commit)) return null;
    const changed = String(run(repo, ['status', '--porcelain', '--untracked-files=all', '--', ...BUILD_PATHS]));
    return { commit, clean: changed.trim() === '' };
  } catch {
    return null;
  }
}
