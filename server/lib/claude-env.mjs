// Claude Code updates itself unless DISABLE_AUTOUPDATER is set (the owner turned
// updates off on 2026-11-21, board a24a6aee). The owner's switch lives in the user
// settings file's `env`, which a claude started with `--setting-sources project`
// never reads, and which a process this server starts can't be sure of. So every
// claude this repo starts gets the variable itself, through this module:
//
//   - collectors/usage.mjs, the five-minute `claude -p /usage` poll;
//   - collectors/plan.mjs, the daily `claude auth status --json`;
//   - lib/jarvis-recover.mjs, Restart Jarvis, whose script starts the lead's claude
//     (its environment is built from scratch, so the variable is added there);
//   - bin/exact-hook-check.mjs, the console test's scratch settings (`env`), which
//     a `--setting-sources project` session still reads, as `--settings`.
//
// server/test/no-autoupdate.test.mjs pins each one, and fails when a new file names
// `claude` as a program to run without importing this module.
export const NO_AUTOUPDATE = Object.freeze({ DISABLE_AUTOUPDATER: '1' });

// The Command Line Tools, where the real git and python3 live. /usr/bin/git and
// /usr/bin/python3 are xcrun's shims: each run looks the tool up and adds to the
// per-user xcrun_db cache, which Vision found (12-13) had grown about half from this
// server, the git that claude runs for the five-minute /usage poll among it. With
// this folder ahead of /usr/bin on claude's PATH, a bare `git` is the real binary
// and no shim runs (board 792b32ca). SDKROOT goes with it, since the shim used to
// hand its child one; xcrun_nocache=1 keeps any shim still reached (one named by its
// full path) off the cache. These are the values the LinkedIn jobs' plists and the
// lead's start and restart scripts set.
export const CLT_BIN = '/Library/Developer/CommandLineTools/usr/bin';
export const CLT_SDK = '/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk';
export const CLT_ENV = Object.freeze({ SDKROOT: CLT_SDK, xcrun_nocache: '1' });

// launchd's own PATH for a job whose plist sets none: what a missing or empty PATH
// stands for here.
export const DEFAULT_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';

// One PATH entry, its trailing slashes off ('/usr/bin/' is '/usr/bin').
const entry = dir => (dir.length > 1 ? dir.replace(/\/+$/, '') : dir);

// `path` with CLT_BIN just before its first /usr/bin. Nothing else moves: a CLT_BIN
// already ahead of /usr/bin leaves the PATH as it is, and one after it is moved up.
// A PATH with no /usr/bin gets CLT_BIN at its end, so it changes no earlier choice.
export function cltFirstPath(path) {
  const parts = (typeof path === 'string' && path !== '' ? path : DEFAULT_PATH).split(':');
  const usrBin = parts.findIndex(d => entry(d) === '/usr/bin');
  const clt = parts.findIndex(d => entry(d) === CLT_BIN);
  if (clt !== -1 && (usrBin === -1 || clt < usrBin)) return parts.join(':');
  const rest = parts.filter(d => entry(d) !== CLT_BIN);
  if (usrBin === -1) return [...rest, CLT_BIN].join(':');
  const at = rest.findIndex(d => entry(d) === '/usr/bin');
  return [...rest.slice(0, at), CLT_BIN, ...rest.slice(at)].join(':');
}

// This server's environment for an exec of claude: updates off, the Command Line
// Tools ahead of /usr/bin on PATH, SDKROOT and xcrun_nocache set. The fixed variables
// win over a base that sets them to anything else; the base itself is not changed.
export const claudeEnv = (base = process.env) => ({
  ...base,
  PATH: cltFirstPath(base?.PATH),
  ...CLT_ENV,
  ...NO_AUTOUPDATE
});
