// What kind of step an approval card asked for, for the day's count (lib/card-count.mjs; README
// "The day's cards, by who and what"). Checked by test/card-family.test.mjs.
//
// FOR COUNTING ONLY. This is not the card's Kind row (lib/card-line.mjs): that one is read by
// somebody about to answer, so every doubt ends in "Can't tell from here", and most real lines
// hold one (a variable, a here-document, a program it does not know). Here a wrong answer costs
// one card in the wrong pile, so the line is read by the first word of its commands and the
// rest is passed over. Never show a family on a card, and never let one decide anything: a line
// counted as "git-read" may do more than read.
//
// What comes out is always one of FAMILIES, so no word of a command can leave this file.
import { shellCommands } from './shell-words.mjs';
import { parsePreview } from './approvals.mjs';

// In the order a line with several is counted by: the first of these any of its commands is.
//   land        the landing program with a commit, a merge or a push asked for
//   restart     starts, stops or restarts a service, or the lead
//   agent       starts an agent (the Agent tool)
//   git-change  git, with a subcommand that is not on the reading list
// Then what the line's first command is, a `cd` and the shell's own small words passed over:
//   tests       a test runner
//   write       an editing tool, a copy, a delete, or a text sent into a file
//   git-read    git, with a subcommand that only looks
//   read        a tool or a command that looks at files
//   script      a program of somebody's own: an interpreter, or anything run by its path
//   other       everything else, and what can't be read
export const FAMILIES = Object.freeze(['land', 'restart', 'agent', 'git-change', 'tests', 'write', 'git-read', 'read', 'script', 'other']);
const FIRST = Object.freeze(['land', 'restart', 'git-change']);

const TOOLS = Object.freeze({ Agent: 'agent', Read: 'read', Glob: 'read', Grep: 'read', Edit: 'write', Write: 'write', MultiEdit: 'write', NotebookEdit: 'write' });
const LANDERS = new Set(['commit-check', 'commit-check-card']);
const LANDS = new Set(['--commit', '--land', '--merge']);
const LAUNCHCTL = new Set(['kickstart', 'bootout', 'bootstrap', 'stop', 'start', 'load', 'unload', 'kill', 'enable', 'disable', 'remove']);
const GIT_READS = new Set(['status', 'diff', 'log', 'show', 'rev-parse', 'rev-list', 'ls-files', 'ls-tree', 'ls-remote', 'blame', 'shortlog', 'describe', 'merge-base', 'merge-tree',
  'cat-file', 'for-each-ref', 'show-ref', 'count-objects', 'name-rev', 'check-ignore', 'grep', 'diff-tree', 'diff-index', 'diff-files', 'cherry', 'range-diff', 'whatchanged', 'fsck', 'archive', 'version', '--version']);
// git's subcommands that look or change by what follows, with the words that make them look
// (with none after it, each of these only lists).
const GIT_EITHER = Object.freeze({ branch: ['-a', '-r', '-v', '-vv', '-l', '--list', '--all', '--show-current', '--merged', '--no-merged', '--contains'], tag: ['-l', '--list', '--contains'], stash: ['list', 'show'], worktree: ['list'], remote: ['-v', 'show', 'get-url'], reflog: ['show'], config: ['--get', '--list', '-l', 'get', 'list'] });
const READS = new Set(['cat', 'head', 'tail', 'less', 'wc', 'ls', 'stat', 'du', 'df', 'file', 'find', 'grep', 'egrep', 'fgrep', 'rg', 'sed', 'awk', 'jq', 'sort', 'uniq', 'cut', 'diff', 'cmp', 'comm', 'nl', 'strings', 'od',
  'hexdump', 'xxd', 'shasum', 'md5', 'cksum', 'realpath', 'readlink', 'tree', 'plutil', 'sqlite3']);
const WRITES = new Set(['cp', 'mv', 'rm', 'rmdir', 'mkdir', 'touch', 'ln', 'tee', 'chmod', 'chown', 'rsync', 'install', 'patch', 'trash', 'unlink', 'truncate']);
const SAYS = new Set(['echo', 'printf', 'cat']);
const RUNNERS = new Set(['pytest', 'vitest', 'jest', 'mocha', 'playwright']);
const SCRIPTS = new Set(['node', 'python', 'python3', 'bun', 'deno', 'ruby', 'perl', 'sh', 'bash', 'zsh', 'osascript', 'swift', 'npm', 'npx', 'pnpm', 'yarn', 'make']);
// Passed over on the way to the first command that says something.
const SMALL = new Set(['for', 'case', 'select', 'done', 'fi', 'esac', 'cd','pushd', 'popd', 'export', 'set', 'unset', 'setopt', 'local', 'readonly', 'typeset', 'umask', 'ulimit', 'true', 'false', ':', 'test', '[', '[[', 'sleep', 'wait', 'trap', 'source', '.', 'date', 'pwd']);
const BEFORE = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', 'time', '{', 'sudo', 'env', 'nohup', 'exec', 'command', 'timeout', 'xargs', 'nice', 'caffeinate']);
const ASSIGNS = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;
const has = (o, k) => Object.hasOwn(o, k);

// A command's own words, past `NAME=value`, `then`, `env A=b`, `timeout 60` and the like.
function unwrap(words) {
  let w = words;
  while (w.length > 0) {
    if (ASSIGNS.test(w[0])) { w = w.slice(1); continue; }
    if (!BEFORE.has(w[0])) break;
    let i = 1;
    while (i < w.length && (w[i].startsWith('-') || ASSIGNS.test(w[i]) || /^\d+(?:\.\d+)?[smhd]?$/.test(w[i]))) i++;
    w = w.slice(i);
  }
  return w;
}

function gitFamily(args) {
  let i = 0;
  for (; i < args.length; i++) {
    if (args[i] === '-C' || args[i] === '-c') { i++; continue; }
    if (args[i] === '--version' || !args[i].startsWith('-')) break;
  }
  const sub = args[i], rest = args.slice(i + 1);
  if (sub === undefined) return 'other';
  if (GIT_READS.has(sub)) return 'git-read';
  if (has(GIT_EITHER, sub)) return rest.length === 0 && sub !== 'stash' ? 'git-read' : GIT_EITHER[sub].includes(rest[0]) ? 'git-read' : 'git-change';
  // (A subcommand held in a variable is no word of git's.)
  return /^[a-z-]+$/.test(sub) ? 'git-change' : 'other';
}

// One simple command, by its first word; null for one that says nothing of the step.
function commandFamily(words) {
  const w = unwrap(words);
  if (w.length === 0) return null;
  const name = w[0].slice(w[0].lastIndexOf('/') + 1), args = w.slice(1);
  if (SMALL.has(name)) return null;
  if (LANDERS.has(name)) return args.some(a => LANDS.has(a)) ? 'land' : 'script';
  if (name === 'launchctl') return LAUNCHCTL.has(args[0]) ? 'restart' : 'read';
  if (name === 'jarvis-recover' || (name === 'jarvis-start' && args.includes('--restart'))) return 'restart';
  if (name === 'git') return gitFamily(args);
  if (RUNNERS.has(name)) return 'tests';
  if (SCRIPTS.has(name)) return args.some((a, i) => a === '--test' || a === 'test' || a.startsWith('test:') || RUNNERS.has(a) || (a === '-m' && args[i + 1] === 'unittest')) ? 'tests' : 'script';
  if (WRITES.has(name) || (name === 'sed' && args.some(a => /^-[nEr]*i/.test(a)))) return 'write';
  if (READS.has(name)) return 'read';
  if (SAYS.has(name)) return null;
  // By its path, and none of the system's own above: somebody's own program.
  return w[0].includes('/') ? 'script' : 'other';
}

// A Bash line's family.
export function lineFamily(text) {
  if (typeof text !== 'string') return 'other';
  // (That reader takes plain ASCII alone. No first word that counts here holds anything else, so
  // a dash or an accent further on is made a plain letter instead of ending the reading.)
  const { commands, writes } = shellCommands(text.replace(/[^\x20-\x7e\n\t]/g, 'x'));
  // (`dim`: a part of the word could not be read; it is U+0000 there and equals no name.)
  const lines = commands.map(c => c.map(w => w.text));
  const found = lines.map(commandFamily).filter(f => f !== null);
  const strong = FIRST.find(f => found.includes(f));
  if (strong) return strong;
  // A text sent into a file, by the first command that is no small word: `cat > file`, `echo x > file`.
  const first = lines.map(unwrap).find(w => w.length > 0 && !SMALL.has(w[0]));
  if (writes.length > 0 && first && SAYS.has(first[0]) && (first[0] !== 'cat' || first.length === 1)) return 'write';
  return found[0] ?? 'other';
}

// A card's family: by its tool, and a Bash card's by its exact text, or by the command its
// preview shows when no exact text came (the preview's folded spaces change no first word).
export function cardFamily(p) {
  if (p === null || typeof p !== 'object') return 'other';
  if (p.tool === 'Bash') return lineFamily(typeof p.exact === 'string' ? p.exact : parsePreview(p.inputPreview)?.raw?.command);
  return typeof p.tool === 'string' && has(TOOLS, p.tool) ? TOOLS[p.tool] : 'other';
}
