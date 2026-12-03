// The only file in this repo's server, bin, mod and deploy code that imports
// node:child_process (test/child-process.test.mjs holds that). Every program the server
// starts goes through the two functions here, and each one gets xcrun_nocache=1 in its
// environment, whatever else that environment holds (board 434c0ddd, Ultron's H2, 12-03).
//
// Why: /usr/bin/python3 and /usr/bin/git are xcrun's shims. A shim finds the real
// binary through a per-user lookup cache (a file under the user's temp folder, the
// `xcrun_db` it prints with --verbose), and trusts it as it stands. Anything running
// as this user can write that file, so a forged entry would choose what the shim
// starts. With xcrun_nocache=1 the shim ignores the cache and looks the tool up afresh.
// The variable is inherited, so it also reaches what a child starts: the git that
// claude or git-read runs, the python3 behind a script's `#!/usr/bin/python3` line.
//
// The call shapes are node's own, so a file changes only its import line. A caller's
// options and env objects are never changed; an `env` it passes is kept, with the
// variable added (and set to 1 over any other value); with no `env`, the child gets
// this process's environment as node would give it, plus the variable.
import { execFile as nodeExecFile, spawn as nodeSpawn } from 'node:child_process';
import { promisify } from 'node:util';

export const XCRUN_NOCACHE = Object.freeze({ xcrun_nocache: '1' });

// `env` with the variable: what a call site passes when it builds an environment itself.
export const noCacheEnv = (env = process.env) => ({ ...env, ...XCRUN_NOCACHE });

const withNoCache = options => ({ ...options, env: noCacheEnv(options?.env ?? process.env) });

// node's optional arguments, (file[, args][, options][, callback]), told apart as node
// tells them: a list is the arguments, a function the callback, anything else the options.
function shape(rest) {
  let args = [];
  let options;
  let callback;
  for (const value of rest) {
    if (Array.isArray(value)) args = value;
    else if (typeof value === 'function') callback = value;
    else if (value !== null && value !== undefined) options = value;
  }
  return { args, options, callback };
}

export function spawn(file, ...rest) {
  const { args, options } = shape(rest);
  return nodeSpawn(file, args, withNoCache(options));
}

export function execFile(file, ...rest) {
  const { args, options, callback } = shape(rest);
  return nodeExecFile(file, args, withNoCache(options), callback);
}

// util.promisify(execFile) settles with { stdout, stderr }, as node's own does.
const nodeExecFileAsync = promisify(nodeExecFile);
execFile[promisify.custom] = (file, ...rest) => {
  const { args, options } = shape(rest);
  return nodeExecFileAsync(file, args, withNoCache(options));
};
