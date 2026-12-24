// What a card is (NEXT §187): three short lines at the top of every approval card, and one
// in its notification. Who asks and in the asker's own words what for; whether it only
// reads; and what happens if the card is left. Checked by test/card-line.test.mjs.
//
// A MARK, NEVER A GUARD. Nothing here is asked before an Allow or a Deny, nothing here
// answers a card, and the hash a verdict carries (lib/approvals.mjs, shownHash) does not
// cover it. The mark follows from the exact command, which that hash does cover: a card
// whose exact text changes is a changed card to the gate already.
//
// The kind is worked out from the exact text of the command as the report-only hook gave
// it (lib/exact-commands.mjs: `p.exact`), and from nothing else: never the description
// (the asker's claim), never the relayed preview (its spaces are folded and it may be
// cut). No exact text, no kind: "Can't tell from here" is the default, and every doubt
// below ends there. A wrong "Only reads" is worse than no mark.
//
//   reads    every part of the line is a command from the short list below, used in a
//            way that neither writes a file nor starts another program, and no word of it
//            names a private place (a key, a token, an .env, the Keychain, the config)
//   changes  a part of it is one of a few sure signs (a restart, an install, a commit or
//            a push, a delete, a release, a board write, output sent into a file), each
//            with fixed words. A sign is looked for in every command the line can be
//            split into (lib/shell-words.mjs), also when the line as a whole can't be
//            followed: in a `$(…)`, a subshell and a group too, since what stands there
//            runs; never inside a here-document or a quoted text, which are not commands.
//            "Writes a scratch file" is said only when the rest of the line only reads.
//            When the line holds more than its signs say (a command that is no sign and
//            not known to only read, a line that is not whole, more signs than are
//            named), `more` is set and the words end in MORE_WORDS.
//   unknown  everything else
//
// The way to make the mark safer is a wider "unknown", never a cleverer reading: no
// wildcard, no tmux, and a folder named by `cd` or `git -C` is carried to the words after it.
//
// What "only reads" can't see, said in the README too: what the shell's own profile makes
// of a name (an alias for `cat`), what a repo's git settings run for a `git diff`, and a
// private file that a link or a wide search reaches without naming it.
import { parsePreview, markerReasons, revealHidden, plainAscii } from './approvals.mjs';
import { EXACT_WINDOW_AFTER_MS } from './exact-commands.mjs';
import { shellCommands } from './shell-words.mjs';
import { secretShapes } from './secret-shape.mjs';
import { clockOf } from './approval-wait.mjs';

export const LINE_VERSION = 1;
export const KINDS = Object.freeze(['reads', 'changes', 'unknown']);
// The sure signs, and the words each gets after "Changes something: " (the page has the
// same table: web/src/lib/orbit/card-line.js).
export const CHANGE_WORDS = Object.freeze({
  'restart-self': 'restarts JarvisOS',
  'restart-lead': 'restarts Jarvis',
  restart: 'restarts or stops a service',
  stop: 'stops a program',
  install: 'installs or updates software',
  commit: 'commits or pushes',
  delete: 'deletes something',
  release: 'runs a Jarvis release',
  board: 'writes the to-do board',
  write: 'writes a file',
  scratch: 'writes a scratch file'
});
export const KIND_WORDS = Object.freeze({ reads: 'Only reads', changes: 'Changes something', unknown: 'Can\'t tell from here' });
export const FOR_MAX = 100;
const UNKNOWN = Object.freeze({ kind: 'unknown', what: [] });

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---- private places ----

// A word that names a place whose reading should never look harmless: keys, tokens,
// passwords, .env files, the Keychain, the channels folder, the JarvisOS state folder and
// config, other apps' private data. Tested against each word, lower-cased, whatever its
// place in the command: a search pattern that says "token" is on the cautious side too.
const PRIVATE = [
  /(^|\/)\.ssh(\/|$)/, /(^|\/)\.env(\.[^/]*)?$/, /\.dev\.vars/, /(^|\/)id_/,
  // The shell's own files, a repo's config (a remote's address may hold a token),
  // everything under a `.config` folder (each tool keeps its logins there), and `.claude`
  // as a whole (a wide search of it reaches the channels folder).
  /(^|\/)\.(zshrc|zprofile|zshenv|zlogin|bashrc|bash_profile|profile)$/, /(^|\/)\.git\/config$/, /(^|\/)\.config(\/|$)/,
  /(^|\/)\.claude\/?$/,
  /\.(pem|key|p12|pfx|keychain|keychain-db)$/, /(^|\/)\.(netrc|npmrc|pypirc|gitconfig|vault-token)$/,
  /(^|\/)\.claude\.json/,
  /(^|\/)\.(cloudflared|aws|docker|gnupg|wrangler|azure|okta|kube)(\/|$)/, /_history$/,
  /(^|\/)\.claude\/channels(\/|$)/, /(^|\/)\.local\/state\/jarvis-os(\/|$)/,
  /library\/(keychains|cookies|messages|mail|application support)(\/|$)/,
  /(^|\/)server\/config\.json$/, /(^|\/)server\/data\/chat(\/|$)/, /browser-profile/,
  /secret/, /token/, /passw/, /credential/, /vapid/, /keychain/, /device-keys/, /sealed/
];
// A whole disk or a whole home folder as the place to look: it holds all of the above.
const WIDE = /^(?:\/|~\/?|\/users(?:\/[^/]+)?\/?)$/;
// The word as a whole, and each part of it that a colon, an equals sign or a comma sets
// apart (`HEAD:.env`, `--file=.env`).
export const privateWord = w => {
  const t = String(w ?? '').toLowerCase();
  return [t, ...t.split(/[:=,]/)].some(x => WIDE.test(x) || PRIVATE.some(re => re.test(x)));
};
// A word as it reads from inside a folder a `cd` or a `git -C` named: `gh/hosts.yml` in
// `~/.config`. Null for a word that is a place of its own (`/…`, `~…`) or an option.
const under = (dir, word) => (/^[/~-]/.test(word) || word === '' ? null : `${dir.replace(/\/+$/, '')}/${word.replace(/^(?:\.\/)+/, '')}`);
const climbs = word => word.split(/[/:=,]/).includes('..');

// ---- commands that only read ----

const SYSTEM_DIRS = ['/bin/', '/usr/bin/', '/sbin/', '/usr/sbin/', '/opt/homebrew/bin/', '/usr/local/bin/'];
// A command's name: as written, or its last part when it is written with one of the
// system's own folders. Any other path is no name here.
function nameOf(word) {
  if (!isObject(word) || word.glob) return null;
  // (A word with a part that could not be read holds U+0000 there, and equals no name.)
  const t = word.text;
  if (!t.includes('/')) return t;
  const dir = SYSTEM_DIRS.find(d => t.startsWith(d) && !t.slice(d.length).includes('/'));
  return dir ? t.slice(dir.length) : null;
}

// Commands none of whose options writes a file or starts a program, on macOS and in
// GNU's versions: any arguments pass (but a wildcard or a private word, see commandReads).
const LOOSE = new Set(['cat', 'head', 'wc', 'ls', 'stat', 'du', 'df', 'grep', 'egrep', 'fgrep', 'basename', 'dirname', 'realpath', 'readlink',
  'echo', 'printf', 'true', 'false', 'pwd', 'test', 'whoami', 'id', 'uname', 'uptime', 'sw_vers', 'which', 'type', 'whence',
  'cut', 'tr', 'nl', 'rev', 'fold', 'column', 'paste', 'comm', 'cmp', 'expand', 'od', 'hexdump', 'strings', 'shasum', 'sha256sum', 'md5',
  'md5sum', 'cksum', 'pgrep', 'diff', 'cd', 'seq']);

const texts = args => args.map(a => a.text);
// A long option given whole or cut short (git and GNU take any prefix nobody else has):
// `--out` is `--output`. True when `arg` is one of `names`, a prefix of one, or one with
// a value after `=`.
const longIs = (arg, names) => {
  if (!arg.startsWith('--') || arg.length < 3) return false;
  const n = arg.split('=')[0];
  return names.some(name => name.startsWith(n) || n.startsWith(name));
};
// A cluster of single-letter options that holds one of `letters` (`-uo`, `-50f`).
const shortHas = (arg, letters) => arg.startsWith('-') && !arg.startsWith('--') && Array.from(arg.slice(1)).some(ch => letters.includes(ch));

// sed: only -n, -E and -r, and one script that prints, deletes or quits by line number
// or by a plain /pattern/, or one substitution with no flag but g, p, I or a number. No
// -i, and no script that can write (w), run (e) or read a file's name out of its text.
const SED_ADDR = '(?:\\d+|\\$|/(?:[^/\\\\\\n]|\\\\.)*/)';
const SED_STEP = `(?:${SED_ADDR}(?:,(?:${SED_ADDR}|\\+\\d+))?)?[pdq]`;
const SED_PRINT = new RegExp(`^${SED_STEP}(?:;${SED_STEP})*$`);
const SED_SUB = /^s([/|,#:@!])(?:(?!\1)[^\\\n]|\\.)*\1(?:(?!\1)[^\\\n]|\\.)*\1[gpI0-9]*$/;
function sedReads(args) {
  let script = null;
  for (let i = 0; i < args.length; i++) {
    const t = args[i].text;
    if (script === null && t.startsWith('-')) {
      if (!/^-[nEr]+$/.test(t)) return false;
      continue;
    }
    if (args[i].glob) return false;
    if (script === null) { script = t; if (!SED_PRINT.test(t) && !SED_SUB.test(t)) return false; }
    else if (t.startsWith('-')) return false;
  }
  return script !== null;
}

// awk: -F and -v, and a program with no way out of it: no `system`, no `>` (a file), no
// `|` (a program), no `@` (gawk's load and include), no ENVIRON or PROCINFO (the
// environment, as `env` prints it), and none read from a file (-f).
function awkReads(args) {
  let program = null;
  for (let i = 0; i < args.length; i++) {
    const t = args[i].text;
    if (program === null && t.startsWith('-')) {
      if (t === '-F' || t === '-v') { i++; if (i >= args.length) return false; continue; }
      if (/^-F.+$/.test(t)) continue;
      return false;
    }
    if (args[i].glob) return false;
    if (program === null) { program = t; if (/system|[>|@`]|getline|close|ENVIRON|PROCINFO/.test(t)) return false; }
  }
  return program !== null;
}

// find: only tests and prints from this list; no -exec, -ok, -delete or -fprint.
const FIND_OK = new Set(['-name', '-iname', '-path', '-ipath', '-type', '-maxdepth', '-mindepth', '-mtime', '-mmin', '-ctime', '-cmin', '-atime',
  '-amin', '-newer', '-newermt', '-size', '-print', '-print0', '-not', '-o', '-or', '-a', '-and', '-empty', '-regex', '-iregex', '-L', '-H', '-P',
  '-E', '-s', '-x', '-xdev', '-depth', '-prune', '-ls', '-user', '-group', '-perm', '-links', '-samefile', '-follow']);
const findReads = args => args.every(a => !a.glob && (!a.text.startsWith('-') || FIND_OK.has(a.text) || /^-\d+$/.test(a.text)));

// (xargs is on no list: the names it hands on come from what it read, so a private file
// could be among them unnamed, and an option among them could write.)

const GIT_BAD = ['--output', '--ext-diff', '--textconv', '--filters', '--open-files-in-pager', '--exec', '--upload-pack', '--receive-pack', '--paginate', '--lost-found'];
const GIT_READS = new Set(['status', 'diff', 'log', 'show', 'rev-parse', 'rev-list', 'ls-files', 'ls-tree', 'blame', 'shortlog', 'describe', 'merge-base',
  'cat-file', 'for-each-ref', 'show-ref', 'count-objects', 'name-rev', 'check-ignore', 'grep', 'diff-tree', 'diff-index', 'diff-files', 'show-branch',
  'cherry', 'range-diff', 'whatchanged', 'version', 'fsck']);
const all = (list, set) => list.every(t => set.includes(t));
// git: -C and --no-pager before the subcommand and nothing else there (no -c, which sets
// config, no -p, which starts a pager); a subcommand that only reads; and no option of it
// that writes a file or names a program, given whole or cut short.
function gitReads(args) {
  let i = 0;
  for (; i < args.length; i++) {
    const t = args[i].text;
    if (t === '-C') { i++; if (i >= args.length) return false; continue; }
    if (t === '--no-pager' || t === '--no-optional-locks') continue;
    break;
  }
  if (i >= args.length) return false;
  const sub = args[i].text;
  const rest = texts(args.slice(i + 1));
  if (sub === '--version') return rest.length === 0;
  if (rest.some(t => longIs(t, GIT_BAD))) return false;
  if (sub === 'grep') return !rest.some(t => shortHas(t, 'O'));
  if (GIT_READS.has(sub)) return true;
  if (sub === 'branch') return all(rest, ['-a', '-r', '-v', '-vv', '-l', '--list', '--all', '--remotes', '--show-current', '--no-color', '--merged', '--no-merged']);
  if (sub === 'tag') return rest.length === 0 || ((rest[0] === '-l' || rest[0] === '--list') && rest.slice(1).every(t => !t.startsWith('-')));
  if (sub === 'stash') return rest[0] === 'list' && rest.slice(1).every(t => !t.startsWith('-'));
  // (`remote` is not here: with -v or get-url it prints addresses, and one may hold a token.)
  if (sub === 'remote') return rest.length === 0;
  if (sub === 'worktree') return rest[0] === 'list' && all(rest.slice(1), ['--porcelain', '-v']);
  if (sub === 'reflog') return rest.length === 0 || (!['expire', 'delete', 'drop', 'write'].includes(rest[0]) && rest[0] !== 'exists');
  if (sub === 'symbolic-ref') return rest.filter(t => !t.startsWith('-')).length <= 1 && all(rest.filter(t => t.startsWith('-')), ['--short', '-q', '--quiet']);
  return false;
}

// Each other command on the list, with the uses of it that only read.
const STRICT = {
  // No -f or -F: a tail that follows never ends, and the session waits on it.
  tail: args => !texts(args).some(t => shortHas(t, 'fF') || longIs(t, ['--follow', '--retry', '--pid'])),
  // No -C, which writes a compiled magic file.
  file: args => texts(args).every(t => !t.startsWith('-') || /^-[bhikLprsz0I]+$/.test(t) || ['--brief', '--mime', '--mime-type', '--mime-encoding'].includes(t)),
  // With -j it never sets the clock; without it, only a format and options that print.
  date: args => { const t = texts(args); return t.some(x => /^-[a-zA-Z]*j/.test(x)) || t.every((x, i) => x === '-u' || x === '-R' || x.startsWith('+') || x.startsWith('-I') || x === '-r' || x === '-v' || t[i - 1] === '-r' || t[i - 1] === '-v'); },
  hostname: args => all(texts(args), ['-s', '-f']),
  sleep: args => args.length === 1 && /^\d+(?:\.\d+)?$/.test(args[0].text),
  // No -o (the file it writes), no -T (where it writes its work files) and no --compress-program.
  sort: args => !texts(args).some(t => shortHas(t, 'oT') || longIs(t, ['--output', '--compress-program', '--temporary-directory'])),
  // Its second file is the one it writes: options only, from a pipe.
  uniq: args => texts(args).every(t => /^-[cdiu]+$/.test(t)),
  sed: sedReads,
  awk: awkReads,
  find: findReads,
  // No --pre and no --hostname-bin, which name a program to run, and no -z, which starts
  // the unpacking programs.
  rg: args => !texts(args).some(t => longIs(t, ['--pre', '--hostname-bin', '--search-zip']) || shortHas(t, 'z')),
  // A filter that can neither write nor run; `env` and `$ENV` would print the environment.
  jq: args => !texts(args).some(t => /env|input_filename|\$__/i.test(t) || shortHas(t, 'f') || longIs(t, ['--from-file'])),
  // No E, and no `e` among BSD's bare letters (`ps eww`): both print each program's environment.
  ps: args => { const t = texts(args); return t.every((x, i) => (x.startsWith('-') ? !shortHas(x, 'E') : ['-o', '-p', '-u', '-U', '-g', '-t'].includes(t[i - 1]) || !/e/i.test(x))); },
  git: gitReads,
  // (No `print`: it shows a service's environment. And tmux is on no list: any of its
  // commands can carry another after a `;` of its own, or run one in a format.)
  launchctl: args => ['list', 'blame', 'managername', 'managerpid', 'manageruid', 'version', 'help'].includes(args[0]?.text),
  crontab: args => args.length === 1 && args[0].text === '-l',
  sysctl: args => !texts(args).some(t => t.includes('=') || shortHas(t, 'w')),
  command: args => args.length === 2 && args[0].text === '-v',
  node: args => args.length === 1 && ['-v', '--version'].includes(args[0].text),
  npm: args => args.length === 1 && ['-v', '--version'].includes(args[0].text),
  python3: args => args.length === 1 && ['-V', '--version'].includes(args[0].text),
  claude: args => args.length === 1 && ['-v', '--version'].includes(args[0].text)
};

// One simple command: does it only read? A wildcard is never taken: what it matches is
// on no line (a private file, or a name that becomes an option).
function commandReads(words, depth = 0) {
  const name = nameOf(words[0]);
  if (name === null) return false;
  const args = words.slice(1);
  if (args.some(a => a.glob || privateWord(a.text))) return false;
  // timeout N command: as its command.
  if (name === 'timeout' && depth === 0) {
    let i = 0;
    while (i < args.length && (args[i].text === '-k' || args[i].text === '-s')) i += 2;
    if (i >= args.length || !/^\d+(?:\.\d+)?[smh]?$/.test(args[i].text) || i + 1 >= args.length) return false;
    return commandReads(args.slice(i + 1), 1);
  }
  if (LOOSE.has(name)) return true;
  if (!Object.hasOwn(STRICT, name)) return false;
  try { return STRICT[name](args) === true; } catch { return false; }
}

// ---- sure signs of a change ----

const WRAPPERS = new Set(['sudo', 'env', 'nohup', 'exec', 'timeout', 'xargs', 'nice', 'caffeinate']);
// Words of the shell's own that stand before a command it then runs.
const LEADS = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', 'time']);
const ASSIGNS = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;
// The command a part really runs: past `then` and `do`, a `NAME=value` before it, and
// `sudo`, `env A=b`, `timeout 60`, `xargs -0` and the like (their options, assignments and
// numbers are skipped). (`command` is not among them: `command -v rm` only looks.)
function unwrap(words) {
  let w = words;
  for (let n = 0; n < 6 && w.length > 0; n++) {
    if (!w[0].glob && (LEADS.has(w[0].text) || ASSIGNS.test(w[0].text))) { w = w.slice(1); continue; }
    const name = nameOf(w[0]);
    if (name === null || !WRAPPERS.has(name)) break;
    let i = 1;
    while (i < w.length && (w[i].text.startsWith('-') || w[i].text.includes('=') || /^\d+(?:\.\d+)?[smhd]?$/.test(w[i].text))) i++;
    w = w.slice(i);
  }
  return w;
}
// A program's own name, wherever it is kept: the last part of its path.
const lastPart = word => (!isObject(word) || word.glob ? null : word.text.slice(word.text.lastIndexOf('/') + 1));
const LAUNCHCTL_CHANGES = ['kickstart', 'bootout', 'bootstrap', 'stop', 'start', 'load', 'unload', 'kill', 'enable', 'disable', 'remove'];
// git's subcommand, past -C and the options before it.
function gitSub(args) {
  let i = 0;
  for (; i < args.length; i++) {
    const t = args[i].text;
    if (t === '-C' || t === '-c') { i++; continue; }
    if (t.startsWith('-')) continue;
    break;
  }
  return { sub: args[i]?.text ?? null, rest: texts(args.slice(i + 1)) };
}
// The signs one simple command shows, as keys of CHANGE_WORDS.
function signsOf(words, { ownLabel = null } = {}) {
  const w = unwrap(words);
  if (w.length === 0) return [];
  const name = nameOf(w[0]);
  const base = lastPart(w[0]);
  const args = w.slice(1);
  const t = texts(args);
  const out = [];
  // A script asked only for its help, a check or a dry run does none of its work: only as
  // its first word, since further on it may be another option's value or a file's name.
  const looks = ['--help', '-h', '--version', '--check', '--dry-run', '--status', '--list'].includes(t[0]);
  if (base === 'release-pin' && args.length > 0 && !looks) out.push('release');
  if (name === 'launchctl' && LAUNCHCTL_CHANGES.includes(t[0])) {
    const self = typeof ownLabel === 'string' && ownLabel !== '' && t.some(x => x === ownLabel || x.endsWith(`/${ownLabel}`));
    out.push(self ? 'restart-self' : 'restart');
  }
  if (name === 'reboot' || name === 'shutdown' || name === 'halt') out.push('restart');
  if ((base === 'jarvis-recover' && !looks) || (base === 'jarvis-start' && t.includes('--restart'))) out.push('restart-lead');
  // (`kill -0` only asks whether a program is there, and `kill -l` lists the signals.)
  if ((name === 'kill' || name === 'pkill' || name === 'killall') && !t.includes('-0') && !t.includes('-l')) out.push('stop');
  if ((base === 'commit-check' || base === 'commit-check-card') && t.some(x => x === '--commit' || x === '--merge')) out.push('commit');
  if (base === 'board-write' && !looks) out.push('board');
  if (name === 'tmux' && ['kill-session', 'kill-server', 'kill-window', 'kill-pane'].includes(t[0])) out.push('stop');
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(name) && ['install', 'i', 'ci', 'add', 'update', 'upgrade', 'uninstall', 'remove', 'rm', 'link'].includes(t[0])) out.push('install');
  if (['pip', 'pip3', 'gem', 'cargo', 'go', 'uv', 'pipx'].includes(name) && t.some(x => x === 'install' || x === 'uninstall')) out.push('install');
  if (['python', 'python3'].includes(name) && t[0] === '-m' && t[1] === 'pip' && ['install', 'uninstall'].includes(t[2])) out.push('install');
  if (name === 'brew' && ['install', 'upgrade', 'reinstall', 'uninstall', 'remove', 'update', 'tap', 'link'].includes(t[0])) out.push('install');
  if (name === 'claude' && ['plugin', 'plugins', 'mcp'].includes(t[0]) && ['install', 'update', 'uninstall', 'add', 'remove', 'enable', 'disable'].includes(t[1])) out.push('install');
  if (name === 'claude' && ['update', 'install'].includes(t[0])) out.push('install');
  if (name === 'softwareupdate' && t.some(x => shortHas(x, 'i') || longIs(x, ['--install']))) out.push('install');
  // A script run by its path whose own name starts with "install".
  if (base !== null && /^install(?:[-.][a-z0-9.-]*)?$/.test(base) && w[0].text.includes('/') && !looks) out.push('install');
  if (name === 'git') {
    const { sub, rest } = gitSub(args);
    if (sub === 'commit' || sub === 'push') out.push('commit');
    if (sub === 'clean' || (sub === 'branch' && rest.some(x => shortHas(x, 'dD') || x === '--delete')) || (sub === 'worktree' && rest[0] === 'remove')
      || (sub === 'stash' && ['drop', 'clear'].includes(rest[0])) || (sub === 'tag' && rest.some(x => shortHas(x, 'd') || x === '--delete')) || sub === 'rm') out.push('delete');
  }
  if (name === 'rm' || name === 'rmdir' || name === 'unlink' || name === 'trash' || name === 'srm') out.push('delete');
  if (name === 'find' && t.includes('-delete')) out.push('delete');
  return out;
}

// ---- the kind ----

const SIGN_ORDER = Object.keys(CHANGE_WORDS);
// A redirect's file that is the asker's own scratch file by its spelling: under the
// session's own $TMPDIR (never the shared /tmp), plain letters after that, and no `..` to
// climb out with.
const SCRATCH = /^"?(?:\$TMPDIR|\$\{TMPDIR\})\/[A-Za-z0-9._/-]+"?$/;
const scratchFile = raw => typeof raw === 'string' && SCRATCH.test(raw) && !raw.split('/').includes('..') && (raw.startsWith('"') === raw.endsWith('"'));
// How many signs are named at most; a line with more says so (`more`).
export const SIGNS_MAX = 4;

// Do these commands, in their order, only read? Each one by itself (commandReads), and
// each word once more as it reads from inside every folder an earlier `cd`, or its own
// `git -C`, named: `cd ~/.config && cat gh/hosts.yml` reads a private place that no single
// word names. A `cd` whose folder is on no line (none, `-`, an option, `..`) and a `..`
// after any `cd` end it: can't tell. `skip(words)`: the commands not asked about.
function lineReads(commands, skip = () => false) {
  let dirs = [];
  const privateIn = (here, t) => here.some(d => t.split(/[:=,]/).some(piece => { const j = under(d, piece); return j !== null && privateWord(j); }));
  for (const words of commands) {
    if (skip(words)) continue;
    if (!commandReads(words)) return false;
    const name = nameOf(words[0]);
    const args = texts(words.slice(1));
    const own = name === 'git' ? args.filter((t, i) => args[i - 1] === '-C') : [];
    const here = [...dirs, ...own, ...own.flatMap(t => dirs.map(d => under(d, t)).filter(j => j !== null))];
    if (here.length > 0 && args.some(t => climbs(t) || privateIn(here, t))) return false;
    if (name === 'cd') {
      if (args.length !== 1 || args[0].startsWith('-') || climbs(args[0])) return false;
      dirs = [...dirs, args[0], ...dirs.map(d => under(d, args[0])).filter(j => j !== null)];
      if (dirs.length > 12) return false;
    }
  }
  return true;
}

// The kind of a Bash command, from its exact text: { kind, what, more } (`what`: the signs
// of a change, in the table's order, SIGNS_MAX at most; `more`: the line also holds
// something that is neither a named sign nor known to only read. Both empty and false for
// the other two kinds).
export function commandKind(exact, { ownLabel = null } = {}) {
  if (typeof exact !== 'string' || exact === '') return UNKNOWN;
  const { whole, rest, commands, writes } = shellCommands(exact);
  const signed = new Map(commands.map(words => [words, signsOf(words, { ownLabel })]));
  const signs = new Set([...signed.values()].flat());
  // Is all of the line accounted for: read whole (but for `>file`), and every command
  // that shows no sign only reads?
  const plain = (whole || rest) && lineReads(commands, words => signed.get(words).length > 0);
  // "Writes a scratch file" reads as harmless, so it is said only when every file written
  // is the asker's own scratch and all the rest is accounted for. Else it is a file like
  // any other.
  if (writes.length > 0) signs.add(plain && writes.every(scratchFile) ? 'scratch' : 'write');
  if (signs.size > 0) {
    const what = SIGN_ORDER.filter(k => signs.has(k));
    return { kind: 'changes', what: what.slice(0, SIGNS_MAX), more: !plain || what.length > SIGNS_MAX };
  }
  if (!whole || commands.length === 0) return UNKNOWN;
  return lineReads(commands) ? { kind: 'reads', what: [] } : UNKNOWN;
}

const READ_TOOLS = new Set(['Read', 'Glob', 'Grep']);
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
// The kind of a card. Bash: from the hook's exact text alone (`p.exact`). The tools whose
// own name says what they do: Read, Glob and Grep read, unless a part of the preview is
// hidden or cut, or one of its words names a private place; Edit, Write, MultiEdit and
// NotebookEdit write a file. The tool's name is Claude Code's, never the asker's words.
// Every other tool: can't tell.
export function cardKind(p, { ownLabel = null } = {}) {
  if (!isObject(p)) return UNKNOWN;
  if (p.tool === 'Bash') return typeof p.exact === 'string' ? commandKind(p.exact, { ownLabel }) : UNKNOWN;
  if (WRITE_TOOLS.has(p.tool)) return { kind: 'changes', what: ['write'] };
  if (READ_TOOLS.has(p.tool)) {
    if (p.cut || markerReasons(p.inputPreview).length > 0) return UNKNOWN;
    const parsed = parsePreview(p.inputPreview);
    if (!parsed || parsed.hidden) return UNKNOWN;
    const v = parsed.raw;
    const where = [v.file_path, v.path, v.pattern, v.glob].filter(x => x !== undefined);
    if (where.length === 0 || where.some(x => typeof x !== 'string' || !plainAscii(x) || privateWord(x) || x.split(/\s+/).some(privateWord))) return UNKNOWN;
    return { kind: 'reads', what: [] };
  }
  return UNKNOWN;
}

// ---- what it is for ----

// The asker's own words, as one line of at most FOR_MAX characters: the Bash call's own
// description from the preview, else Claude Code's summary. A claim, shown in quotes and
// never read for the kind. Null when there is none, or when it looks like it holds a
// secret (the store keeps such a summary off the disk too).
// The page shows these words between double quotes, so none of their own may close that
// quote and start a line that looks like the card's: every kind of double quote becomes a
// single one. And two marks on a letter at most (what real writing needs), so that no
// stack of them climbs over the lines beside it.
const DOUBLE_QUOTES = /["\u201c\u201d\u201e\u201f\u00ab\u00bb\u2033\u2036\u301d\u301e\u301f\uff02]/gu;
export const plainSaid = s => String(s).normalize('NFD').replace(/(\p{M}{2})\p{M}+/gu, '$1').normalize('NFC').replace(/\s+/gu, ' ').replace(DOUBLE_QUOTES, '\'').trim();
export function forText(p) {
  if (!isObject(p)) return null;
  const own = parsePreview(p.inputPreview)?.raw?.description;
  const raw = typeof own === 'string' && own.trim() !== '' ? own : typeof p.description === 'string' ? p.description : '';
  const line = plainSaid(revealHidden(raw));
  if (line === '' || secretShapes(line).length > 0) return null;
  const cps = Array.from(line);
  return cps.length <= FOR_MAX ? line : `${cps.slice(0, FOR_MAX - 1).join('').trimEnd()}…`;
}

// ---- the card's line, and the notification's ----

const SAFE_NAME = /^[A-Za-z][A-Za-z0-9 ._'-]{0,39}$/;
const safeName = v => (typeof v === 'string' && SAFE_NAME.test(v) ? v : null);
const count = n => (Number.isSafeInteger(n) && n >= 0 && n <= 99 ? n : null);

// Whose card it is, from what the last sessions pass found (`who`: null while that is not
// known, { own: true } for the lead's own thread and no other, { own: false, run } for a
// subagent's, `run` its roster name or null), as the page gets it.
function whoOf(who, lead) {
  if (!isObject(who) || lead === null) return { who: null };
  if (who.own === true) return { who: 'lead' };
  if (who.own === false) return { who: 'run', ...(safeName(who.run) ? { run: safeName(who.run) } : {}), ...(['build', 'review'].includes(who.runKind) ? { runKind: who.runKind } : {}) };
  return { who: null };
}

// What goes on while the lead waits on his own card: the live builds and reviews, only
// when the sessions panel could list every run (`going`: { builds, reviews } or null).
function goingOf(going) {
  if (!isObject(going)) return {};
  const builds = count(going.builds), reviews = count(going.reviews);
  return builds === null || reviews === null ? {} : { builds, reviews };
}

// The builds and reviews going now, as `going()` gives them, from the sessions panel as the
// cache holds it (`cache.get('sessions')`): { builds, reviews }, or null when the count
// can't be whole. It is whole by the idle wake-up's own rule (lib/proactive.mjs, idleCheck):
// the reading is current, the list is not cut (`more`), every row has a kind, no live
// subagent is without a row (`unplaced`), and the pass missed nothing that could hide a run
// (`mayHide`: lib/live-agents.mjs, sessionsMayHideRun).
const RUN_KINDS = ['build', 'review', 'other'];
export function goingNow(sessions, { mayHide = () => true } = {}) {
  const live = sessions?.status === 'ok' ? sessions.data?.liveAgents : null;
  if (!isObject(live) || !Array.isArray(live.runs) || live.more !== 0 || !Number.isInteger(live.unplaced)) return null;
  if (live.runs.some(r => !isObject(r) || !RUN_KINDS.includes(r.kind))) return null;
  let hide = true;
  try { hide = mayHide(sessions.data) !== false; } catch { hide = true; }
  if (hide || live.unplaced - live.runs.filter(r => r.direct !== true && r.session === null).length > 0) return null;
  return { builds: live.runs.filter(r => r.kind === 'build').length, reviews: live.runs.filter(r => r.kind === 'review').length };
}

// Whose card it is, as `who(p)` gives it, from the wait the chat's own list makes of the
// card (lib/approval-wait.mjs, cardWaits: `wait`, or undefined while its threads are not
// found). The lead's own only when no subagent's thread may be it too; a subagent's with
// its roster name when there is exactly one name, and its kind (`kindOf(wait)`: 'build' or
// 'review' from the live row) when that can be told. Anything else: null, not known.
export function whoNow(wait, { kindOf = () => null } = {}) {
  if (!isObject(wait) || !Array.isArray(wait.runs)) return null;
  if (wait.own === true) return wait.runs.length === 0 ? { own: true } : null;
  if (wait.own !== false) return null;
  let runKind = null;
  try { runKind = kindOf(wait); } catch { runKind = null; }
  return { own: false, run: wait.run === 'a subagent' ? null : wait.run, runKind };
}

// The notification's words: fixed words, a roster name and a time of day, and nothing of
// the command or its description. One card: its kind, then what waits and until when.
// More than one open: how many, and "all only read" only when every one does.
const KIND_PUSH = Object.freeze({ reads: 'Only reads.', unknown: 'Can\'t tell from here what it does.' });
const CLOCK = '(?:[1-9]|1[0-2]):[0-5]\\d [ap]m';
const NAME = '[A-Za-z][A-Za-z0-9 ._\'-]{0,39}';
const CHANGE = `(?:${Object.values(CHANGE_WORDS).join('|')})`;
// What follows the named signs when the line holds more than they say.
export const MORE_WORDS = 'and more it can\'t tell from here';
const PUSH_SHAPE = new RegExp(`^(?:(?:Only reads\\.|Can't tell from here what it does\\.|Changes something: ${CHANGE}(?:, ${CHANGE}){0,3}(?:, ${MORE_WORDS})?\\.) (?:${NAME} waits on it until ${CLOCK}\\.|Only ${NAME} waits on it until ${CLOCK}\\.|It refuses itself at ${CLOCK}\\.|${NAME} waits until you answer\\.|Only ${NAME} waits until you answer\\.|It waits until you answer\\.|Its time ran out at ${CLOCK}\\.)|\\d{1,2} approvals wait\\.(?: All only read\\.)?(?: The first refuses itself at ${CLOCK}\\.)?)$`);
export const isCardPush = body => typeof body === 'string' && body.length <= 240 && PUSH_SHAPE.test(body);
// `cards`: the open cards' lines with their times ([{ kind, what, who, run, refusesAt }]),
// oldest first. Null when there is none. (What goes out is checked once more where the
// push is made: lib/chat-push.mjs, payloadFor, takes only a body isCardPush knows.)
export function pushWords(cards, now, { lead = null } = {}) {
  const list = (Array.isArray(cards) ? cards : []).filter(isObject);
  if (list.length === 0) return null;
  const until = c => (Number.isFinite(c.refusesAt) && c.refusesAt > now ? c.refusesAt : null);
  let body;
  if (list.length > 1) {
    const first = list.map(until).filter(t => t !== null).sort((a, b) => a - b)[0] ?? null;
    body = `${Math.min(99, list.length)} approvals wait.${list.every(c => c.kind === 'reads') ? ' All only read.' : ''}${first !== null ? ` The first refuses itself at ${clockOf(first)}.` : ''}`;
  } else {
    const c = list[0];
    const given = c.kind === 'changes' && Array.isArray(c.what) ? c.what : [];
    const what = given.filter(k => Object.hasOwn(CHANGE_WORDS, k)).slice(0, SIGNS_MAX);
    const more = c.more === true || what.length < given.length;
    const kind = c.kind === 'reads' ? KIND_PUSH.reads : c.kind === 'changes' && what.length > 0 ? `Changes something: ${what.map(k => CHANGE_WORDS[k]).join(', ')}${more ? `, ${MORE_WORDS}` : ''}.` : KIND_PUSH.unknown;
    const name = c.who === 'lead' ? safeName(lead) : c.who === 'run' ? safeName(c.run) : null;
    const waiter = name === null ? null : c.who === 'run' ? `Only ${name}` : name;
    const t = until(c);
    // A card still open past the time it was to refuse itself: no "until you answer".
    const past = Number.isFinite(c.refusesAt) && c.refusesAt <= now;
    const leave = past ? `Its time ran out at ${clockOf(c.refusesAt)}.`
      : t !== null
        ? (waiter ? `${waiter} waits on it until ${clockOf(t)}.` : `It refuses itself at ${clockOf(t)}.`)
        : (waiter ? `${waiter} waits until you answer.` : 'It waits until you answer.');
    body = `${kind} ${leave}`;
  }
  return body;
}

// The service log's line when a card ends: its kind, whose it was, how long it waited and
// how it ended. Labels and numbers only, never a word of the command or its description.
const END_WORDS = Object.freeze({ allowed: 'allowed', denied: 'denied', elsewhere: 'answered elsewhere', refused: 'refused itself', expired: 'ended unanswered here' });
export function endLine(p, line, now) {
  const mins = Math.max(0, Math.round((now - (p?.relayedAt ?? now)) / 60e3));
  const what = line?.kind === 'changes' && Array.isArray(line.what) && line.what.length > 0 ? ` (${line.what.join(', ')}${line.more === true ? ', and more' : ''})` : '';
  const asker = line?.who === 'lead' ? 'the lead\'s own' : line?.who === 'run' ? `a subagent's${line.run ? ` (${line.run})` : ''}` : 'asker not known';
  return `card-line: request ${p?.requestId ?? '?'} ${END_WORDS[p?.state] ?? 'closed'} after ${mins} min: ${line?.kind ?? 'unknown'}${what}, ${asker}`;
}

// The lines of this server's cards. `who(p)` and `going()` are server.mjs's (the sessions
// pass's threads, the sessions panel's live runs); `store` is the chat store, `exactMode()`
// whether Bash cards can get an exact text at all.
//   lineOf(p)     what a page gets as `line` with the card
//   pushBody()    the approval push's words for the cards open now, or null (the old line)
//   pushWait(p)   how long a new card's push may wait for the hook's exact text: only a
//                 Bash card that has none yet, and never past the moment after which no
//                 report can still be this card's (EXACT_WINDOW_AFTER_MS from its relay)
//   refresh()     after a sessions pass: every open card whose line changed since a page
//                 last got it is sent again (a redraw: no second push)
//   ended(p)      the log line, once
export function createCardLines({ store = null, lead = null, who = () => null, going = () => null, exactMode = () => false, ownLabel = null, now = () => Date.now(), log = console.log } = {}) {
  const told = new Map();   // card -> the line a page last got, as JSON
  const said = new Set();   // the cards whose end is logged
  const idOf = p => `${p.requestId}:${p.relayedAt}`;
  const leadName = safeName(lead);
  const safe = (fn, ...args) => { try { return fn(...args); } catch { return null; } };
  function build(p) {
    const k = cardKind(p, { ownLabel });
    const w = whoOf(safe(who, p), leadName);
    const text = forText(p);
    const open = safe(() => store?.openPermissions?.().length) ?? 0;
    return {
      v: LINE_VERSION, kind: k.kind, ...(k.what.length > 0 ? { what: k.what } : {}), ...(k.more === true ? { more: true } : {}),
      ...(leadName ? { lead: leadName } : {}), ...w, ...(text !== null ? { for: text } : {}),
      // Only for the lead's own card, with no other card open: a run that waits on a card of
      // its own is not going on.
      ...(w.who === 'lead' && open <= 1 ? goingOf(safe(going)) : {})
    };
  }
  function lineOf(p) {
    if (!isObject(p) || typeof p.requestId !== 'string') return null;
    const line = build(p);
    told.set(idOf(p), JSON.stringify(line));
    if (told.size > 600) told.delete(told.keys().next().value);
    return line;
  }
  return {
    lineOf,
    kindOf: p => cardKind(p, { ownLabel }),
    pushBody() {
      const open = safe(() => store?.openPermissions?.()) ?? [];
      const at = now();
      return pushWords(open.map(p => { const l = build(p); return { ...l, refusesAt: safe(() => store.publicPermission(p).refusesAt) ?? null }; }), at, { lead: leadName });
    },
    pushWait(p) {
      if (!isObject(p) || p.tool !== 'Bash' || typeof p.exact === 'string' || p.exactSettled === true || safe(exactMode) !== true) return 0;
      if (markerReasons(p.inputPreview).length > 0 || !Number.isFinite(p.relayedAt)) return 0;
      return Math.max(0, Math.min(EXACT_WINDOW_AFTER_MS, p.relayedAt + EXACT_WINDOW_AFTER_MS - now()));
    },
    refresh() {
      let n = 0;
      for (const p of safe(() => store?.openPermissions?.()) ?? []) {
        if (p.messageId === null || !told.has(idOf(p))) continue;
        if (JSON.stringify(build(p)) !== told.get(idOf(p)) && safe(() => store.redrawPermission(p)) === true) n++;
      }
      return n;
    },
    ended(p) {
      if (!isObject(p) || p.state === 'open' || said.has(idOf(p))) return;
      said.add(idOf(p));
      if (said.size > 600) said.delete(said.keys().next().value);
      // By the line a page last got: the exact text is dropped once a card has closed.
      const last = told.get(idOf(p));
      told.delete(idOf(p));
      safe(log, endLine(p, last ? JSON.parse(last) : build(p), now()));
    }
  };
}
