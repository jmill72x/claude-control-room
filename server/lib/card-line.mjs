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
// wildcard, no tmux, no search through a folder's files (so no `grep` but of a pipe), no `..`, and a folder named by `cd`
// or `git -C` is carried to the words after it. Before any such folder every place on the
// line has to be written in full, since the shell may stand anywhere (NEXT §192).
//
// What "only reads" can't see, said in the README too: what the shell's own profile makes
// of a name (an alias for `cat`), what a repo's git settings run for a `git diff`, what a
// repo itself keeps (a `git diff`, `git show` or `git grep` of a tracked private file), and
// a link that points at a private file.
import { parsePreview, markerReasons, revealHidden, plainAscii } from './approvals.mjs';
import { EXACT_MAX_CHARS, EXACT_WINDOW_AFTER_MS } from './exact-commands.mjs';
import { shellCommands } from './shell-words.mjs';
import { secretShapes } from './secret-shape.mjs';
import { cardFamily } from './card-family.mjs';
import { clockOf } from './approval-wait.mjs';

export const LINE_VERSION = 1;
export const KINDS = Object.freeze(['named', 'reads', 'changes', 'unknown']);
// ---- what a card is called (NEXT §205) ----
//
//   named    the card is one of a few things that have a name of their own, each with fixed
//            words: a start of an agent (the Agent tool, by Claude Code's own name for it),
//            or a line that is, as a whole, one program of NAMED_PROGRAMS run in the one
//            way its row says. `name` is the key of NAMED_WORDS. Looked for first; whatever
//            does not fit a row to the letter is read as before, by the three kinds above.
//
// A name that is wrong is worse than "can't tell", so a program is named only when the whole
// line is that program and nothing else: written by its full path (from the disk's root, or
// from `~/`), every word after it plain letters or one plain quoted text, each option one
// of the row's own, written out. A second command, a pipe, a redirect, a `$`, a backquote, a
// backslash, a `!`, a line break, a wildcard, a `NAME=value` in front, a path with anything
// spare in it, an option the row does not list (a shortened one too): none is named. The
// words say what the line itself proves and no more: "a commit", never "a reviewed build".
// `--land` does push, so that is said.
//
// The same thing has the same words as in "a tap is coming" (lib/coming-note.mjs: "to start
// an agent", "to land a build"). There the caller says what is coming; here the line is
// read, so it lands "a commit": that it is a build is on no line.
export const NAMED_WORDS = Object.freeze({ agent: 'Starts an agent', land: 'Lands and pushes a commit' });
// With the agent's roster name: "Starts one agent: <name>".
export const AGENT_ONE = 'Starts one agent: ';
// The two switches in the code: `false` here, or an empty table, gives the words of before.
// (`chat.cardNames: false` in config turns both off without a change here: namesOn.)
export const AGENT_KIND = true;
// A row: the program, from the home folder; the name it gets; how many words that are no
// option it takes (`places`); its options, each with one value after it (`values`); and
// the ones that have to be there (`needs`). Counted before it was written (NEXT §205): a
// program gets a row only when it was a card's whole line three times in three days.
export const NAMED_PROGRAMS = Object.freeze([
  Object.freeze({ path: 'Projects/jarvis/bin/commit-check-card', name: 'land', places: 1, values: Object.freeze(['--commit', '--trailer', '--tree', '--land']), needs: Object.freeze(['--commit', '--land']) })
]);
export const namesOn = config => config?.chat?.cardNames !== false;
// The sure signs, and the words each gets after "Changes something: " (the page has the
// same table: web/src/lib/orbit/card-line.js).
export const CHANGE_WORDS = Object.freeze({
  'restart-self': 'restarts the JarvisOS server',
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
  // as a whole (a wide search of it reaches the channels folder). A name with more after it
  // is a copy of the same file (`.zshrc.bak-20260102`), here and for `server/config.json`.
  /(^|\/)\.(zshrc|zprofile|zshenv|zlogin|bashrc|bash_profile|profile)[^/]*$/, /(^|\/)\.git\/config[^/]*$/, /(^|\/)\.config(\/|$)/,
  /(^|\/)\.claude\/?$/,
  /\.(pem|key|p12|pfx|keychain|keychain-db)$/, /(^|\/)\.(netrc|npmrc|pypirc|gitconfig|vault-token)[^/]*$/,
  /(^|\/)\.claude\.json/,
  /(^|\/)\.(cloudflared|aws|docker|gnupg|wrangler|azure|okta|kube)(\/|$)/, /_history$/,
  /(^|\/)\.claude\/channels(\/|$)/, /(^|\/)\.local\/state\/jarvis-os(\/|$)/,
  /library\/(keychains|cookies|messages|mail|application support)(\/|$)/,
  /(^|\/)server\/config\.json[^/]*$/, /(^|\/)server\/data\/chat(\/|$)/, /browser-profile/,
  /secret/, /token/, /passw/, /credential/, /vapid/, /keychain/, /device-keys/, /sealed/
];
// A whole disk or a whole home folder as the place to look: it holds all of the above. So
// may a `~` with anything but a slash after it: another way to write a home (`~name`), or a
// folder that is on no line (`~-`, `~1`, a name the shell's profile gave).
const WIDE = /^(?:\/|~|~[^/].*|\/users(?:\/[^/]+)?)$/s;
// A path without its spare parts: `a//b/./c/.` is `a/b/c`.
const tidy = p => { const t = p.split('/').filter((x, i) => x !== '.' && (x !== '' || i === 0)).join('/'); return t === '' && p.startsWith('/') ? '/' : t; };
// Each part of a word that may be a place of its own: what a colon, an equals sign or a comma
// sets apart (`HEAD:.env`, `--file=.env`), and what is glued to a short option or to a few
// of them (`-f.env`, `-nf.env`: after each of the first letters, seven at most).
const partsOf = word => {
  const parts = word.split(/[:=,]/);
  const letters = /^-[A-Za-z0-9]+/.exec(parts[0])?.[0].length ?? 0;
  for (let k = 2; k <= Math.min(letters, 8); k++) parts.push(parts[0].slice(k));
  return parts;
};
export const privateWord = w => partsOf(String(w ?? '').toLowerCase()).some(x => { const t = tidy(x); return WIDE.test(t) || PRIVATE.some(re => re.test(t)); });
// A place written in full: from the disk's root, or from the asker's own home.
const inFull = word => word === '~' || word.startsWith('/') || word.startsWith('~/');
// A word as it reads from inside a folder: `gh/hosts.yml` in `~/.config`. Null for a place
// written in full and for an option.
const under = (dir, word) => (/^[/~-]/.test(word) || word === '' ? null : `${dir}/${word}`);
// A `..` anywhere in it: where it ends up is not worked out.
const climbs = word => partsOf(word).some(x => x.split('/').includes('..'));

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
// GNU's versions: any arguments pass (but a wildcard, a private word or a `..`, see
// commandReads). `diff` and `rg` are on no list: given a folder they read every file in it,
// a private one too, and a word does not say whether it is a folder.
const LOOSE = new Set(['cat', 'head', 'wc', 'ls', 'stat', 'du', 'df', 'basename', 'dirname', 'realpath', 'readlink',
  'echo', 'printf', 'true', 'false', 'pwd', 'test', 'whoami', 'id', 'uname', 'uptime', 'sw_vers', 'which', 'type', 'whence',
  'cut', 'tr', 'nl', 'rev', 'fold', 'column', 'paste', 'comm', 'cmp', 'expand', 'od', 'hexdump', 'strings', 'shasum', 'sha256sum', 'md5',
  'md5sum', 'cksum', 'pgrep', 'cd', 'seq']);
// Those that open no file by a name on the line, or say nothing of what is in it: they read
// the same whatever folder the shell stands in.
const NO_FOLDER = new Set(['df', 'basename', 'dirname', 'echo', 'printf', 'true', 'false', 'pwd', 'test', 'whoami', 'id', 'uname', 'uptime', 'sw_vers', 'which', 'type', 'whence',
  'tr', 'pgrep', 'seq', 'date', 'hostname', 'sleep', 'ps', 'launchctl', 'crontab', 'sysctl', 'command', 'node', 'npm', 'python3', 'claude']);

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
// environment, as `env` prints it), no ARGV (it can name a file to read inside the
// program's own text), and none read from a file (-f).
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
    if (program === null) { program = t; if (/system|[>|@`]|getline|close|ENVIRON|PROCINFO|ARGV/.test(t)) return false; }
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

// (`--no-index` and `--untracked` search or compare files that the repo does not keep.)
const GIT_BAD = ['--no-index', '--untracked', '--output', '--ext-diff', '--textconv', '--filters', '--open-files-in-pager', '--exec', '--upload-pack', '--receive-pack', '--paginate', '--lost-found'];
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
  // Of two places written in full, git may compare the folders themselves (`--no-index` unsaid).
  if (sub === 'diff' && rest.some(inFull)) return false;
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

// grep: only one that reads a pipe, with its pattern and no place on the line at all. In
// Claude Code's own shell `grep` is a function that runs ugrep, and that searches the files
// of a folder it is given, private ones too, with no -r said (NEXT §192); a word doesn't say
// whether it is a folder. Its options are the plain ones here, each written out: ugrep has
// others that read the names of files out of a file (--from), run a program (--filter,
// --pager), write a file (--save-config), or go down into folders (a bare number, `-2`).
const GREP_SHORT = /^-[abcEFGhHilLnoPqsvwxy]*(?:[ABCm]\d*)?$/;
const GREP_LONG = new Set(['--count', '--ignore-case', '--line-number', '--invert-match', '--only-matching', '--word-regexp', '--line-regexp', '--quiet', '--silent',
  '--no-messages', '--fixed-strings', '--extended-regexp', '--basic-regexp', '--perl-regexp', '--text', '--no-filename', '--with-filename', '--files-with-matches', '--files-without-match',
  '--line-buffered', '--color', '--colour']);
const GREP_VALUE = /^--(?:(?:after-context|before-context|context|max-count)=\d+|colou?r=(?:never|always|auto))$/;
function grepReads(args, { piped = false } = {}) {
  if (!piped) return false;
  let patterns = 0, options = true;
  for (let i = 0; i < args.length; i++) {
    const t = args[i].text;
    if (!options || t === '' || !t.startsWith('-')) { patterns++; continue; }
    if (t === '--') { options = false; continue; }
    if (GREP_LONG.has(t) || GREP_VALUE.test(t)) continue;
    if (t === '-' || !GREP_SHORT.test(t)) return false;
    // `-A 3`: the number is that option's.
    if (/[ABCm]$/.test(t) && !/^\d+$/.test(args[++i]?.text ?? '')) return false;
  }
  return patterns === 1;
}

// Each other command on the list, with the uses of it that only read.
const STRICT = {
  grep: grepReads,
  egrep: grepReads,
  fgrep: grepReads,
  // No -f or -F: a tail that follows never ends, and the session waits on it.
  tail: args => !texts(args).some(t => shortHas(t, 'fF') || longIs(t, ['--follow', '--retry', '--pid'])),
  // No -C, which writes a compiled magic file.
  file: args => texts(args).every(t => !t.startsWith('-') || /^-[bhikLprsz0I]+$/.test(t) || ['--brief', '--mime', '--mime-type', '--mime-encoding'].includes(t)),
  // With -j it never sets the clock; without it, only a format and options that print.
  date: args => { const t = texts(args); return t.some(x => /^-[a-zA-Z]*j/.test(x)) || t.every((x, i) => x === '-u' || x === '-R' || x.startsWith('+') || x.startsWith('-I') || x === '-r' || x === '-v' || t[i - 1] === '-r' || t[i - 1] === '-v'); },
  hostname: args => all(texts(args), ['-s', '-f']),
  sleep: args => args.length === 1 && /^\d+(?:\.\d+)?$/.test(args[0].text),
  // No -o (the file it writes), no -T (where it writes its work files), no --compress-program
  // and no --files0-from (it prints files whose names stand in another file).
  sort: args => !texts(args).some(t => shortHas(t, 'oT') || longIs(t, ['--output', '--compress-program', '--temporary-directory', '--files0-from'])),
  // Its second file is the one it writes: options only, from a pipe.
  uniq: args => texts(args).every(t => /^-[cdiu]+$/.test(t)),
  sed: sedReads,
  awk: awkReads,
  find: findReads,
  // A filter that can neither write nor run; `env` and `$ENV` would print the environment,
  // and `import` and `include` read a file named inside the filter.
  jq: args => !texts(args).some(t => /env|input_filename|\$__|import|include/i.test(t) || shortHas(t, 'f') || longIs(t, ['--from-file'])),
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

// `timeout N command` as its command, once; any other command as it is.
function pastTimeout(words) {
  if (nameOf(words[0]) !== 'timeout') return words;
  let i = 1;
  while (i < words.length && (words[i].text === '-k' || words[i].text === '-s')) i += 2;
  if (i + 1 >= words.length || !/^\d+(?:\.\d+)?[smh]?$/.test(words[i].text)) return words;
  return words.slice(i + 1);
}
// One simple command (past its `timeout`): does it only read, as far as its own words say?
// (`piped`: its input is what the command before it on the line prints.)
function commandReads(words, piped) {
  const name = nameOf(words[0]);
  if (name === null) return false;
  const args = words.slice(1);
  if (args.some(a => privateWord(a.text) || climbs(a.text))) return false;
  // (Only the shell's own `cd` moves the shell. Where to: foldersFrom.)
  if (name === 'cd') return words[0].text === 'cd' && args.length === 1;
  if (LOOSE.has(name)) return true;
  if (!Object.hasOwn(STRICT, name)) return false;
  try { return STRICT[name](args, { piped }) === true; } catch { return false; }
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

// Does a command that only reads count on the folder the shell stands in? It does when it
// looks at that folder itself (`ls` with no place), or when a word of it may be a place that
// is not written in full (any git does: its subcommand is such a word). A plain number and a
// word of signs alone (`-n 5`, `-d ' '`) are no places, nor is the first word of a command
// that begins with its pattern or its program.
const FIRST_IS_TEXT = new Set(['grep', 'egrep', 'fgrep', 'sed', 'awk', 'jq']);
const LOOKS_AROUND = new Set(['ls', 'du', 'find']);
function takesFolder(name, args) {
  if (NO_FOLDER.has(name)) return false;
  // find's places come before its first test.
  const test = name === 'find' ? args.findIndex(t => t.startsWith('-') && !/^-[LHPEsx]+$/.test(t)) : -1;
  const given = test < 0 ? args : args.slice(0, test);
  let named = given.filter(t => !t.startsWith('-'));
  // (`du -d 1` and `ls 5` name none: a number may be an option's, or a folder's own name.)
  if (LOOKS_AROUND.has(name) && !named.some(inFull)) return true;
  // (With -e or -f the pattern stands there, and the first word is a file.)
  if (FIRST_IS_TEXT.has(name) && !given.some(t => shortHas(t, 'ef') || longIs(t, ['--regexp', '--file']))) named = named.slice(1);
  if (named.some(t => !inFull(t) && !/^(?:[+-]?\d+[A-Za-z]?|[^A-Za-z0-9.]*)$/.test(t))) return true;
  // A place glued to an option, or after its `=`.
  const glued = given.filter(t => t.startsWith('-')).map(t => (!t.startsWith('--') ? t.slice(2) : t.includes('=') ? t.slice(t.indexOf('=') + 1) : ''));
  return glued.some(t => /[./]/.test(t) && !inFull(t));
}
// How much of a line is judged at most; past any of these it can't be told. Every part of a
// word is read under every folder, and folders grow out of one another, so without a bound a
// line of a few thousand characters takes seconds, and the page's server waits (Ultron, on
// NEXT §192). A real line has one or two folders and a few dozen words.
export const JUDGED_MAX = Object.freeze({ parts: 400, folders: 8, folder: 300 });
// A folder as the words after it are read under it: its last three names. All of it was
// judged as it was named, and no private place above is spread over more names than that, so
// a long path is not read again for every word. Null for one with names too long.
const folderEnd = d => {
  const end = tidy(d).split('/').slice(-3).join('/');
  return end.length > JUDGED_MAX.folder ? null : end;
};
// The folder `to` names, seen from each of `dirs`; null when it can't be placed, or when
// they come to too many together with `had` others.
function foldersFrom(dirs, to, had) {
  const ends = (inFull(to) ? [to] : dirs.map(d => under(d, to))).map(d => (d === null ? null : folderEnd(d)));
  return ends.length === 0 || ends.includes(null) || ends.length + had > JUDGED_MAX.folders ? null : ends;
}
// The folders git's own -C options name, one inside the other, from each of `dirs`; null as
// above.
function gitFolders(args, dirs) {
  let at = dirs;
  const named = [];
  for (let i = 0; i < args.length && args[i].startsWith('-'); i++) {
    if (args[i] !== '-C') continue;
    at = foldersFrom(at, args[++i], dirs.length + named.length);
    if (at === null) return null;
    named.push(...at);
  }
  return named;
}

// Do these commands, in their order, only read? Each one by itself (commandReads), and
// each word once more as it reads from inside every folder an earlier `cd`, or its own
// `git -C`, named: `cd ~/.config && cat gh/hosts.yml` reads a private place that no single
// word names. A `cd` whose folder is on no line (none, `-`, an option) ends it: can't tell.
// So does a command that counts on the shell's folder before any is known: the shell keeps
// the folder of an earlier call's `cd`, and nothing that comes with the card says which
// (NEXT §192). `skip(words)`: the commands not asked about; `piped`: those that read a pipe.
function lineReads(commands, piped, skip = () => false) {
  let dirs = [];        // every folder named so far: a `cd` may fail, and leave the one before
  let left = JUDGED_MAX.parts;
  const privateIn = (here, t) => partsOf(t).some(piece => here.some(d => { const j = under(d, piece); return j !== null && privateWord(j); }));
  for (const line of commands) {
    if (skip(line)) continue;
    // A wildcard is never taken: what it matches is on no line (a private file, or a name
    // that becomes an option).
    if (line.some(w => w.glob)) return false;
    for (const w of line) { left -= partsOf(w.text).length; if (left < 0) return false; }
    const words = pastTimeout(line);
    if (!commandReads(words, piped.has(line))) return false;
    const name = nameOf(words[0]);
    const args = texts(words.slice(1));
    // (`timeout 5 cd x` moves nothing.)
    if (name === 'cd' && words !== line) return false;
    const own = name === 'git' ? gitFolders(args, dirs) : [];
    if (own === null) return false;
    const here = [...dirs, ...own];
    if (here.length === 0 && takesFolder(name, args)) return false;
    if (args.some(t => privateIn(here, t))) return false;
    if (name === 'cd') {
      const now = foldersFrom(dirs, args[0], dirs.length);
      if (now === null) return false;
      dirs = [...dirs, ...now];
    }
  }
  return true;
}
// Does a command that shows a sign carry something besides? find's other actions, a further
// command in a tmux line, and git settings given on the line, which can name a program. And
// any `NAME=value` in front of it, for the same reason (`GIT_EDITOR=./tool git commit`).
function carriesMore(words) {
  const w = unwrap(words);
  if (words.slice(0, words.length - w.length).some(a => ASSIGNS.test(a.text))) return true;
  const name = nameOf(w[0]);
  const args = w.slice(1);
  if (name === 'find') return !findReads(args.filter(a => a.text !== '-delete'));
  if (name === 'tmux') return args.some(a => /;|#\(/.test(a.text));
  if (name === 'git') { const t = texts(args); return t.slice(0, t.length - gitSub(args).rest.length).some(x => x === '-c' || longIs(x, ['--config-env', '--exec-path'])); }
  return false;
}

// The kind of a Bash command, from its exact text: { kind, what, more } (`what`: the signs
// of a change, in the table's order, SIGNS_MAX at most; `more`: the line also holds
// something that is neither a named sign nor known to only read. Both empty and false for
// the other two kinds).
export function commandKind(exact, { ownLabel = null } = {}) {
  // (No longer text gets here: the hook's report is refused past EXACT_MAX_CHARS.)
  if (typeof exact !== 'string' || exact === '' || exact.length > EXACT_MAX_CHARS) return UNKNOWN;
  const { whole, rest, commands, writes, piped } = shellCommands(exact);
  const signed = new Map(commands.map(words => [words, signsOf(words, { ownLabel })]));
  const signs = new Set([...signed.values()].flat());
  // Is all of the line accounted for: read whole (but for `>file`), and every command
  // that shows no sign only reads, and none that shows one carries more?
  const shows = words => signed.get(words).length > 0;
  const plain = (whole || rest) && lineReads(commands, piped, shows) && !commands.some(words => shows(words) && carriesMore(words));
  // "Writes a scratch file" reads as harmless, so it is said only when every file written
  // is the asker's own scratch and all the rest is accounted for. Else it is a file like
  // any other.
  if (writes.length > 0) signs.add(plain && writes.every(scratchFile) ? 'scratch' : 'write');
  if (signs.size > 0) {
    const what = SIGN_ORDER.filter(k => signs.has(k));
    return { kind: 'changes', what: what.slice(0, SIGNS_MAX), more: !plain || what.length > SIGNS_MAX };
  }
  // No sign: `plain` says that every command only reads.
  return whole && commands.length > 0 && plain ? { kind: 'reads', what: [] } : UNKNOWN;
}

// ---- a line that is one named program, and nothing else ----

// Anything here ends the reading: what the shell would make something of inside a quoted
// text too (`$`, a backquote, a backslash, `!`), and every character that is not a plain
// printable one (a line break and a tab among them).
const ODD = /[^\x20-\x7e]|[$`\\!]/;
// One word: a quoted text with no quote of its own kind in it, or plain letters. A plain
// word may begin with `~/` and never with `=` (the shell reads `=name` as a program's place).
const WORD = /"([^"]*)"|'([^']*)'|((?:~\/)?[A-Za-z0-9_@%+:,./-][A-Za-z0-9_@%+=:,./-]*)/y;
// The words of a line that is one simple command: [{ text, quoted }], or null for any line
// that is more, or that this can't read to the letter. Words stand apart by spaces alone;
// a quoted text glued to another word is not read.
export function plainWords(exact) {
  if (typeof exact !== 'string' || exact === '' || exact.length > EXACT_MAX_CHARS || ODD.test(exact)) return null;
  const words = [];
  let at = 0;
  while (at < exact.length) {
    WORD.lastIndex = at;
    const m = WORD.exec(exact);
    if (m === null) return null;
    words.push({ text: m[1] ?? m[2] ?? m[3], quoted: m[3] === undefined });
    at = WORD.lastIndex;
    if (at === exact.length) break;
    if (exact[at] !== ' ') return null;
    while (exact[at] === ' ') at++;
    if (at === exact.length) return null;
  }
  return words;
}
const HOME = /^(?:\/[A-Za-z0-9._-]+)+$/;
// The name a line gets as one of `programs` (a key of NAMED_WORDS), or null. `home`: the
// folder `~/` stands for, so that the same program written from the disk's root is known too.
export function programName(exact, { home = null, programs = NAMED_PROGRAMS } = {}) {
  const words = plainWords(exact);
  if (words === null || words[0].quoted) return null;
  const first = words[0].text;
  const from = typeof home === 'string' && HOME.test(home) && first.startsWith(`${home}/`) ? first.slice(home.length + 1) : first.startsWith('~/') ? first.slice(2) : null;
  const row = programs.find(r => r.path === from);
  if (row === undefined) return null;
  const given = new Set();
  let places = 0;
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    // An option counts only written plain. Its value, and a word that is no option, is never
    // empty and never begins with a dash: the program would take such a one for an option.
    const option = !w.quoted && row.values.includes(w.text);
    const value = option ? words[++i] : w;
    if (value === undefined || value.text === '' || value.text.startsWith('-')) return null;
    if (option) given.add(w.text); else places++;
  }
  return places === row.places && row.needs.every(o => given.has(o)) ? row.name : null;
}

// The roster name of the agent an Agent card starts, or null: only from a preview that is
// whole JSON with no field but the tool's known ones, whose `subagent_type` is a roster
// agent's own key to the letter (`agentName(type)`, the server's). A part of the brief may
// be elided or masked: that field is never read.
const AGENT_FIELDS = new Set(['description', 'prompt', 'subagent_type', 'model', 'run_in_background', 'effort']);
function agentOf(p, agentName) {
  const v = parsePreview(p.inputPreview)?.raw;
  if (!isObject(v) || typeof v.subagent_type !== 'string' || Object.keys(v).some(k => !AGENT_FIELDS.has(k))) return null;
  let name = null;
  try { name = agentName(v.subagent_type); } catch { name = null; }
  return safeName(name);
}

const READ_TOOLS = new Set(['Read', 'Glob']);
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
// The kind of a card. Bash: from the hook's exact text alone (`p.exact`). The tools whose
// own name says what they do: Read and Glob read (Glob only lists names), unless a part of
// the preview is hidden or cut, one of its words names a private place or climbs with a
// `..`, or its place is not written in full; Edit, Write, MultiEdit and NotebookEdit write a
// file. The tool's name is Claude Code's, never the asker's words. Every other tool can't be
// told, Grep too: it searches every file of a folder, and its path doesn't say it is one.
// First of all, with `names` on (NEXT §205): the Agent tool starts an agent, whatever its
// preview holds, and is named with the agent's roster name when the preview gives one
// (agentOf; `agentName` is the server's); a Bash card whose exact text is one named program
// as a whole gets that name (programName), and every other one is read as before.
export function cardKind(p, { ownLabel = null, names = false, home = null, agentName = () => null } = {}) {
  if (!isObject(p)) return UNKNOWN;
  if (names && AGENT_KIND && p.tool === 'Agent') { const agent = agentOf(p, agentName); return { kind: 'named', name: 'agent', what: [], ...(agent !== null ? { agent } : {}) }; }
  if (p.tool === 'Bash') {
    if (typeof p.exact !== 'string') return UNKNOWN;
    const name = names ? programName(p.exact, { home }) : null;
    return name !== null ? { kind: 'named', name, what: [] } : commandKind(p.exact, { ownLabel });
  }
  if (WRITE_TOOLS.has(p.tool)) return { kind: 'changes', what: ['write'] };
  if (READ_TOOLS.has(p.tool)) {
    if (p.cut || markerReasons(p.inputPreview).length > 0) return UNKNOWN;
    const parsed = parsePreview(p.inputPreview);
    if (!parsed || parsed.hidden) return UNKNOWN;
    const v = parsed.raw;
    const where = [v.file_path, v.path, v.pattern].filter(x => x !== undefined);
    if (where.length === 0 || where.some(x => typeof x !== 'string' || !plainAscii(x) || climbs(x) || privateWord(x) || x.split(/\s+/).some(privateWord))) return UNKNOWN;
    // (Glob with no path lists the folder its session stands in, which is on no card.)
    if ([v.file_path, v.path].every(x => x === undefined) || [v.file_path, v.path].some(x => x !== undefined && !inFull(x))) return UNKNOWN;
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

// Whether only the lead's prompt hook says so (lib/card-asker.mjs), and no transcript yet.
const byHook = who => isObject(who) && who.hook === true;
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
// A named card's words, from its typed fields (NEXT §205): fixed words, with the roster
// name of the agent it starts when there is one. Null for a name that is off the table.
export function namedWords(l) {
  if (!isObject(l) || l.kind !== 'named' || typeof l.name !== 'string' || !Object.hasOwn(NAMED_WORDS, l.name)) return null;
  const agent = l.name === 'agent' ? safeName(l.agent) : null;
  return agent !== null ? `${AGENT_ONE}${agent}` : NAMED_WORDS[l.name];
}
// The key a card is counted under in the day's count (lib/card-count.mjs): a named card
// by its name, any other by its kind.
export const countKey = l => (namedWords(l) !== null ? l.name : l?.kind === 'reads' || l?.kind === 'changes' ? l.kind : 'unknown');
const NAMED = `(?:${Object.values(NAMED_WORDS).join('|')}|${AGENT_ONE}${NAME})`;
const PUSH_SHAPE = new RegExp(`^(?:(?:${NAMED}\\.|Only reads\\.|Can't tell from here what it does\\.|Changes something: ${CHANGE}(?:, ${CHANGE}){0,3}(?:, ${MORE_WORDS})?\\.) (?:${NAME} waits on it until ${CLOCK}\\.|Only ${NAME} waits on it until ${CLOCK}\\.|It refuses itself at ${CLOCK}\\.|${NAME} waits until you answer\\.|Only ${NAME} waits until you answer\\.|It waits until you answer\\.|Its time ran out at ${CLOCK}\\.)|\\d{1,2} approvals wait\\.(?: All only read\\.)?(?: The first refuses itself at ${CLOCK}\\.)?)$`);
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
    const named = namedWords(c);
    const kind = named !== null ? `${named}.` : c.kind === 'reads' ? KIND_PUSH.reads : c.kind === 'changes' && what.length > 0 ? `Changes something: ${what.map(k => CHANGE_WORDS[k]).join(', ')}${more ? `, ${MORE_WORDS}` : ''}.` : KIND_PUSH.unknown;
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
  // A named card: its name, and the roster name of the agent it starts when it had one.
  const named = namedWords(line) === null ? null : `${line.name}${line.name === 'agent' && safeName(line.agent) ? ` (${line.agent})` : ''}`;
  return `card-line: request ${p?.requestId ?? '?'} ${END_WORDS[p?.state] ?? 'closed'} after ${mins} min: ${named ?? line?.kind ?? 'unknown'}${what}, ${asker}`;
}

// A card that ended, for the day's count by who and what (lib/card-count.mjs): { who, run, family,
// end, minutes }, fixed words, a roster name and a number.
// - Who asked: what the transcripts say as it ends (`who`), else what they last said while it was
//   open (`sure`, { who, run }). A sessions pass finds it, once a minute, by the card's open call.
//   A card that ends before that is `unknown`, though its line named somebody: that name is the lead's prompt hook's
//   alone (lib/card-asker.mjs), and the week's event reads this count. No later pass can tell its call
//   from another thread's, and it is never guessed from what the card asks.
// - How long it stood: whole minutes from its relay to its answer, or to the time the channel
//   refuses it when nobody answered. None for one answered elsewhere: it closes here only once
//   its call has run, so when it was answered is not known; nor for one that just closed.
const END_OF = Object.freeze({ allowed: 'allowed', denied: 'denied', refused: 'ranOut', elsewhere: 'elsewhere' });
export function askOf(p, sure, who, lead, now) {
  const found = byHook(who) ? { who: null } : whoOf(who, lead);
  const asker = found.who !== null ? found : sure;
  const end = END_OF[p.state] ?? (p.state === 'expired' && p.timedOut === true ? 'ranOut' : 'closed');
  const until = end === 'ranOut' && Number.isFinite(p.refuses) ? p.relayedAt + p.refuses : now;
  const stood = ['allowed', 'denied', 'ranOut'].includes(end) && Number.isFinite(p.relayedAt) ? Math.max(0, Math.round((until - p.relayedAt) / 60e3)) : 0;
  return { who: asker?.who ?? 'unknown', run: asker?.run ?? null, family: cardFamily(p), end, minutes: stood };
}

// The lines of this server's cards. `who(p)` and `going()` are server.mjs's (the sessions
// pass's threads, the sessions panel's live runs); `store` is the chat store, `exactMode()`
// whether Bash cards can get an exact text at all.
//   lineOf(p)     what a page gets as `line` with the card
//   pushBody()    the approval push's words for the cards open now, or null (the old line)
//   pushWait(p)   how long a new card's push may wait for the hook's exact text: only a
//                 Bash card that has none yet, and never past the moment after which no
//                 report can still be this card's (EXACT_WINDOW_AFTER_MS from its relay);
//                 and for who asked (`askerWait(p)`: lib/card-asker.mjs, half a second at most)
//   refresh()     after a sessions pass: every open card whose line changed since a page
//                 last got it is sent again (a redraw: no second push)
//   ended(p)      the log line, once
//   plainKindOf(p)  the kind without the names of NEXT §205, for the event about a stuck
//                 card (lib/events.mjs knows the three kinds): a landing "commits or pushes"
// For the names of NEXT §205: `names()` whether they are on at all (off: every card reads
// as before), `home` the folder `~/` stands for, `agentName(type)` the roster name of the
// agent whose key is exactly `type`, or null; `counted(key, card)` is told each card's kind once,
// as it ends, and who asked for what (askOf; the day's count: lib/card-count.mjs).
export function createCardLines({ store = null, lead = null, who = () => null, going = () => null, exactMode = () => false, ownLabel = null, names = () => false, home = null, agentName = () => null, counted = null, askerWait = () => 0, now = () => Date.now(), log = console.log } = {}) {
  const told = new Map();   // card -> the line a page last got, as JSON
  const sure = new Map();   // card -> who asked by the transcripts, as its line was last made; null for none
  const said = new Set();   // the cards whose end is logged
  const idOf = p => `${p.requestId}:${p.relayedAt}`;
  const leadName = safeName(lead);
  const safe = (fn, ...args) => { try { return fn(...args); } catch { return null; } };
  const kindOf = p => cardKind(p, { ownLabel, names: safe(names) === true, home, agentName });
  function build(p) {
    const k = kindOf(p);
    const whose = safe(who, p);
    const w = whoOf(whose, leadName);
    sure.set(idOf(p), byHook(whose) || w.who === null ? null : w);
    if (sure.size > 600) sure.delete(sure.keys().next().value);
    const text = forText(p);
    const open = safe(() => store?.openPermissions?.().length) ?? 0;
    return {
      v: LINE_VERSION, kind: k.kind, ...(k.kind === 'named' ? { name: k.name, ...(k.agent ? { agent: k.agent } : {}) } : {}),
      ...(k.what.length > 0 ? { what: k.what } : {}), ...(k.more === true ? { more: true } : {}),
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
  const textWait = p => {
    if (p.tool !== 'Bash' || typeof p.exact === 'string' || p.exactSettled === true || safe(exactMode) !== true) return 0;
    if (markerReasons(p.inputPreview).length > 0 || !Number.isFinite(p.relayedAt)) return 0;
    return Math.max(0, Math.min(EXACT_WINDOW_AFTER_MS, p.relayedAt + EXACT_WINDOW_AFTER_MS - now()));
  };
  return {
    lineOf,
    kindOf,
    plainKindOf: p => cardKind(p, { ownLabel }),
    pushBody() {
      const open = safe(() => store?.openPermissions?.()) ?? [];
      const at = now();
      return pushWords(open.map(p => { const l = build(p); return { ...l, refusesAt: safe(() => store.publicPermission(p).refusesAt) ?? null }; }), at, { lead: leadName });
    },
    pushWait(p) {
      return isObject(p) ? Math.max(textWait(p), safe(askerWait, p) ?? 0) : 0;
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
      const line = last ? JSON.parse(last) : build(p);
      const at = now();
      safe(log, endLine(p, line, at));
      if (typeof counted === 'function') safe(counted, countKey(line), askOf(p, sure.get(idOf(p)) ?? null, safe(who, p), leadName, at));
      sure.delete(idOf(p));
    }
  };
}
