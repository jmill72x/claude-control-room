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
// Every program is named by its absolute path, `claude` alone excepted (board 6deb4fa8,
// Ultron's M1, 12-03). The service's PATH starts with folders this user can write
// (~/.local/bin, /opt/homebrew/bin), so a bare `security` would run whatever was put
// there first, and a forged one could choose the ntfy topic. `claude` is found through
// PATH on purpose: it lives where its own installer puts it, and the PATH is the
// launchd template's. A file name that is neither is refused before any child starts
// (ERR_PROGRAM_NOT_ABSOLUTE): thrown by spawn and the callback execFile, a rejection
// from the promisified one, as node does for its own bad arguments.
//
// The call shapes are node's own, so a file changes only its import line, and a shape
// node refuses is refused here too: a string where the argument list goes, options that
// are not an object (and a callback that is not a function, by node itself, since this
// passes it on as it is). Options must also be a plain
// object (Ultron's low, 12-03): they are copied to add the variable, and a copy of a
// class instance or a Map would quietly lose what it holds. A caller's options and env
// objects are never changed; an `env` it passes is kept, with the variable added (and
// set to 1 over any other value); with no `env`, the child gets this process's
// environment as node would give it, plus the variable.
import { execFile as nodeExecFile, spawn as nodeSpawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';

export const XCRUN_NOCACHE = Object.freeze({ xcrun_nocache: '1' });

// The one program started by its bare name.
export const BY_NAME = 'claude';

// `env` with the variable: what a call site passes when it builds an environment itself.
export const noCacheEnv = (env = process.env) => ({ ...env, ...XCRUN_NOCACHE });

const withNoCache = options => ({ ...options, env: noCacheEnv(options?.env ?? process.env) });

// No shell (board 01c73164, Ultron's low of 12-03): with one, node hands the joined
// command line to /bin/sh, which finds names through PATH and reads its own syntax, so
// an absolute program name would no longer say what runs. A `shell` that node would
// act on (any truthy value: node's own test) is refused before a child starts
// (ERR_SHELL_REFUSED). An inherited one is refused too, though node 26 copies options
// onto a null prototype and would not read it.
function checkShell(options) {
  const shell = options?.shell;
  if (!shell) return;
  const err = new TypeError(`A program is started without a shell. Received a "shell" option of ${said(shell)}`);
  err.code = 'ERR_SHELL_REFUSED';
  throw err;
}

const said = value => (typeof value === 'string' ? `type string (${JSON.stringify(value.slice(0, 40))})` : value === null ? 'null' : `type ${typeof value}`);
function typeError(name, want, value) {
  const err = new TypeError(`The "${name}" argument must be ${want}. Received ${said(value)}`);
  err.code = 'ERR_INVALID_ARG_TYPE';
  return err;
}

// Throws unless `file` is an absolute path or exactly BY_NAME. A file that is not a
// string is left to node, which refuses it in its own words.
export function checkProgram(file) {
  if (typeof file !== 'string' || file === BY_NAME || isAbsolute(file)) return;
  const err = new TypeError(`A program is started by its absolute path, "${BY_NAME}" alone excepted. Received ${said(file)}`);
  err.code = 'ERR_PROGRAM_NOT_ABSOLUTE';
  throw err;
}

// A primitive (a string, a number) has its wrapper's prototype, an array Array's, a
// function Function's: none of them is plain.
const isPlain = value => {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

// node's optional arguments, (file[, args][, options][, callback]), by position as node
// reads them: an object where the list goes is the options (and what follows it the
// callback), and with `withCallback` a function in either place is the callback.
function shape(rest, withCallback) {
  let [args, options, callback] = rest;
  if (withCallback && typeof args === 'function') {
    callback = args;
    options = undefined;
    args = undefined;
  } else if (args !== null && args !== undefined && !Array.isArray(args)) {
    if (typeof args !== 'object') throw typeError('args', 'an array', args);
    callback = options;
    options = args;
    args = undefined;
  }
  if (withCallback && typeof options === 'function') {
    callback = options;
    options = undefined;
  }
  if (options !== null && options !== undefined && !isPlain(options)) throw typeError('options', 'a plain object', options);
  checkShell(options);
  // A callback that is not a function goes on to node's execFile, which refuses it.
  return { args: args ?? [], options: options ?? undefined, callback: callback ?? undefined };
}

export function spawn(file, ...rest) {
  const { args, options } = shape(rest, false);
  checkProgram(file);
  return nodeSpawn(file, args, withNoCache(options));
}

export function execFile(file, ...rest) {
  const { args, options, callback } = shape(rest, true);
  checkProgram(file);
  return nodeExecFile(file, args, withNoCache(options), callback);
}

// util.promisify(execFile) settles with { stdout, stderr }, as node's own does, and
// rejects (never throws) on arguments it refuses.
const nodeExecFileAsync = promisify(nodeExecFile);
execFile[promisify.custom] = (file, ...rest) => {
  try {
    const { args, options } = shape(rest, false);
    checkProgram(file);
    return nodeExecFileAsync(file, args, withNoCache(options));
  } catch (err) {
    return Promise.reject(err);
  }
};
