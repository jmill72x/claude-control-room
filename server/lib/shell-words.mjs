// A Bash command line as the simple commands it is made of, for the card's mark
// (lib/card-line.mjs, NEXT §187). Never a guard: nothing is allowed or refused by this.
// Checked by test/card-line.test.mjs.
//
// shellCommands(text) answers { whole, rest, commands, writes, piped }:
//
//   commands  each a list of words ({ text, glob, dim }): the word with its quotes taken
//             off, whether it held a wildcard outside quotes, and whether a part of it
//             could not be read (a variable, a substitution: that part is U+0000 in
//             `text`, so no name ever equals it)
//   piped     a Set of those commands (the same lists) that stand right after a single `|`.
//             To be relied on for a `whole` line only, or one with `rest`
//   whole     true only when every character was read in the plain way below. "Only
//             reads" is said of a `whole` line and of no other.
//   writes    the files a `>` sends output into, each as it was written (quotes and
//             variables included; '' for one whose name could not be read)
//   rest      true when the line would be `whole` but for its `>file` and `>>file`,
//             also with a plain `$NAME` or `${NAME}` in the file's name (that is in
//             `writes`, as written): what "writes a scratch file" is said of. Anything
//             else after a `$` there, and a backtick, can run a command of its own.
//
// The plain way: words, single quotes, double quotes with no `$` and no backtick in them,
// wildcards, and parts joined by `;`, `&&`, `||`, `|` or a line break (after one of the
// last three a line break may follow). The only redirects taken are the ones that write
// nothing: `2>/dev/null`, `>/dev/null`, `2>&1`, `>&2`.
//
// Everything else makes the line not `whole`, and is read on only to find the commands
// in it, for the sure signs of a change: a variable (not read), a `$(…)` or backticks (the
// commands inside run, so they are read as commands of their own, three deep at most), a
// backslash, a here-document (its body is passed over: it is text, not commands), a
// redirect into a file or from one, a comment, `&` and `|&`, a subshell `( … )`, a group
// `{ …; }`, `<(…)` and `>(…)` (their commands run and are read), `;;`. Passed over, since
// it holds no command: `((…))`, a bracket in the middle of a word (`f()`, `a=(x y)`,
// `*(N)`), a pattern in `[[ … ]]`, and a `case` pattern before its `)`. The reading ends,
// keeping the words complete before that point, at anything left open.
import { exactTextOk } from './exact-commands.mjs';

const NO_WRITE = /^(?:[ \t]*\/dev\/null|&[12])(?=[ \t\n;|&]|$)/;
const ENDS_WORD = ' \t\n;|&<>()';
export const DIM = '\u0000';

// How many `$(…)`, `${…}` and quotes may stand one inside the other: these four functions
// call each other once for each, so a line of nothing else would use up the stack. What is
// nested deeper is taken as never closed.
export const NESTED_MAX = 50;

// The index just past a `$…` that starts at `i`, or -1 when it never closes.
function pastDollar(text, i, deep = 0) {
  const c = text[i + 1];
  if (c === '(') return pastGroup(text, i + 2, '(', ')', deep + 1);
  if (c === '{') return pastGroup(text, i + 2, '{', '}', deep + 1);
  if (c === '\'') {
    for (let k = i + 2; k < text.length; k++) { if (text[k] === '\\') k++; else if (text[k] === '\'') return k + 1; }
    return -1;
  }
  if (c !== undefined && /[A-Za-z0-9_]/.test(c)) { let k = i + 1; while (k < text.length && /[A-Za-z0-9_]/.test(text[k])) k++; return k; }
  if (c !== undefined && '?$!#@*-'.includes(c)) return i + 2;
  return i + 1;
}
// Past a double-quoted string whose opening quote is at `i`, or -1.
function pastDouble(text, i, deep = 0) {
  for (let k = i + 1; k < text.length; k++) {
    const ch = text[k];
    if (ch === '\\') k++;
    else if (ch === '"') return k + 1;
    else if (ch === '$') { const j = pastDollar(text, k, deep); if (j < 0) return -1; k = j - 1; }
    else if (ch === '`') { const j = pastTick(text, k); if (j < 0) return -1; k = j - 1; }
  }
  return -1;
}
function pastTick(text, i) {
  for (let k = i + 1; k < text.length; k++) { if (text[k] === '\\') k++; else if (text[k] === '`') return k + 1; }
  return -1;
}
// A here-document's delimiter after `<<` at `i` (the index of the first `<`): { word, dash, end }
// (`end`: the index just past it), or null for `<<<` and for one with no word.
function hereWord(text, i) {
  let k = i + 2;
  if (text[k] === '<') return null;
  const dash = text[k] === '-';
  if (dash) k++;
  while (text[k] === ' ' || text[k] === '\t') k++;
  const from = k;
  while (k < text.length && !ENDS_WORD.includes(text[k])) k++;
  const word = text.slice(from, k).replace(/['"\\]/g, '');
  return word === '' ? null : { word, dash, end: k };
}
// Past the bodies of the here-documents that wait at the line break at `i`: the index of
// the last character of the last closing line, or -1 when one never closes.
function pastBodies(text, i, waiting) {
  let pos = i + 1;
  for (const h of waiting) {
    for (;;) {
      if (pos > text.length) return -1;
      const nl = text.indexOf('\n', pos);
      const end = nl < 0 ? text.length : nl;
      const line = text.slice(pos, end);
      pos = end + 1;
      if ((h.dash ? line.replace(/^\t+/, '') : line) === h.word) break;
      if (nl < 0) return -1;
    }
  }
  return Math.min(pos - 1, text.length);
}
// Past a `$(…)` or `${…}` whose inside starts at `i`, or -1: quotes, nested ones,
// comments and here-documents in it are passed over, so a bracket in any of them is not
// counted.
function pastGroup(text, i, open, close, deep = 0) {
  if (deep > NESTED_MAX) return -1;
  let depth = 1;
  let waiting = [];
  for (let k = i; k < text.length; k++) {
    const ch = text[k];
    if (ch === '\\') { k++; continue; }
    if (ch === '\'') { const j = text.indexOf('\'', k + 1); if (j < 0) return -1; k = j; continue; }
    if (ch === '"') { const j = pastDouble(text, k, deep); if (j < 0) return -1; k = j - 1; continue; }
    if (ch === '`') { const j = pastTick(text, k); if (j < 0) return -1; k = j - 1; continue; }
    if (ch === '$') { const j = pastDollar(text, k, deep); if (j < 0) return -1; k = j - 1; continue; }
    if (open === '(' && ch === '#' && (k === i || ' \t\n;('.includes(text[k - 1]))) { const j = text.indexOf('\n', k); if (j < 0) return -1; k = j - 1; continue; }
    if (open === '(' && ch === '<' && text[k + 1] === '<') {
      const h = hereWord(text, k);
      if (h) { waiting.push(h); k = h.end - 1; } else k += 2;
      continue;
    }
    if (ch === '\n' && waiting.length > 0) { const j = pastBodies(text, k, waiting); if (j < 0) return -1; waiting = []; k = j; continue; }
    if (ch === open) depth++;
    else if (ch === close && --depth === 0) return k + 1;
  }
  return -1;
}

export function shellCommands(text, depth = 0) {
  const commands = [];
  let whole = true;
  let par = 0;          // subshells open
  const writes = [];
  const inside = [];    // the commands found inside substitutions
  const piped = new Set();
  let fromPipe = false; // the next command stands after a single `|`
  let redirected = false; // a redirect was read since the last command ended
  let pipeFrom = 0;     // where in `commands` the pipeline being read began
  let rest = true;      // whole, but for `>file` and `>>file`
  const out = () => ({ whole, rest, commands: inside.length > 0 ? [...inside, ...commands] : commands, writes, piped });
  if (typeof text !== 'string' || text === '' || !exactTextOk(text)) { whole = false; rest = false; return out(); }
  let words = [];
  let i = 0;
  let cur = null;       // the word being read: { text, glob, bare, dim, from }
  let needs = false;    // an `&&`, `||` or `|` still waits for its command
  let drop = false;     // the next word is a redirect's, not an argument: 'file' (written to) or 'other'
  let waiting = [];     // here-documents whose bodies start at the next line break
  const add = (s, { glob = false, bare = true, dim = false } = {}) => {
    if (cur === null) cur = { text: '', glob: false, bare: true, dim: false, from: i };
    cur.text += s;
    if (glob) cur.glob = true;
    if (!bare) cur.bare = false;
    if (dim) cur.dim = true;
  };
  // A word ends at `i`. A redirect's file is kept as it was written, quotes and all.
  const endWord = () => {
    if (cur === null) return;
    if (drop) { if (drop === 'file') writes.push(text.slice(cur.from, i)); drop = false; } else words.push({ text: cur.text, glob: cur.glob, dim: cur.dim });
    cur = null;
  };
  // A redirect into a file whose name never came, or could not be read: a file all the same.
  const noFile = () => { if (drop === 'file') writes.push(''); drop = false; };
  // A command that ends is the one an `&&`, `||` or `|` before it waited for.
  // (`pipe`: it ends at a single `|`, so the pipeline goes on.)
  const endCommand = (pipe = false) => {
    endWord(); noFile();
    const had = words.length > 0;
    // (After a `|` a line break may come before its command: nothing has ended there yet. But a
    // redirect with no program, `| 2>/dev/null`, is a command: the pipe is its own.)
    if (had) { if (fromPipe) piped.add(words); commands.push(words); words = []; needs = false; }
    if (had || redirected) fromPipe = pipe;
    redirected = false;
    if (!pipe) pipeFrom = commands.length;
    return had;
  };
  // The end of the reading: the words complete before it are kept, the one cut is not.
  const stop = () => { whole = false; rest = false; noFile(); if (words.length > 0) commands.push(words); return out(); };
  const loose = () => { whole = false; rest = false; };
  // A variable or a substitution, from `at` to just before `end`. Only a plain variable in
  // the name of a file written to (`> $TMPDIR/x`) is no part of the rest, since that name is
  // judged as it was written (`writes`).
  const dollar = (at, end) => { if (drop !== 'file' || !/^\$(?:[A-Za-z_]\w*|\{[A-Za-z_]\w*\})$/.test(text.slice(at, end))) loose(); };
  // The commands inside a `$(…)` or between backticks run too: read for the signs of a
  // change, as commands of their own (`at`: where it starts, `end`: just past it). Not
  // `$((…))`, which is arithmetic.
  const readInside = (at, end) => {
    if (depth >= 3) return;
    const tick = text[at] === '`';
    if (!tick && (text[at + 1] !== '(' || text[at + 2] === '(')) return;
    const sub = shellCommands(text.slice(at + (tick ? 1 : 2), end - 1), depth + 1);
    for (const w of sub.commands) inside.push(w);
    for (const f of sub.writes) writes.push(f);
  };
  for (i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === ' ' || c === '\t') { endWord(); continue; }
    if (c === '\n') {
      endCommand();
      if (waiting.length > 0) { const j = pastBodies(text, i, waiting); if (j < 0) return stop(); waiting = []; i = j; }
      continue;
    }
    if (c === ';') {
      // `;;` and `;&` end a branch of a `case`.
      if (text[i + 1] === ';' || text[i + 1] === '&') { loose(); endCommand(); i++; continue; }
      if (!endCommand()) loose();
      continue;
    }
    if (c === '&' || c === '|') {
      const two = text[i + 1] === c;
      if (c === '&' && text[i + 1] === '>') {
        redirected = true;
        // `&>file`: both streams into a file.
        loose(); endWord(); noFile(); drop = 'file';
        i += text[i + 2] === '>' ? 2 : 1;
        continue;
      }
      if (c === '&' && !two) { loose(); endCommand(); if (text[i + 1] === '!' || text[i + 1] === '|') i++; continue; }
      if (c === '|' && text[i + 1] === '&') { loose(); i++; }
      if (!endCommand(c === '|' && !two)) loose();
      needs = true;
      if (two) i++;
      continue;
    }
    if (c === '>') {
      // `[[ a > b ]]` compares, and writes nothing.
      if (words[0]?.text === '[[') { loose(); add(c); continue; }
      redirected = true;
      const fd = cur !== null && cur.bare && /^\d$/.test(cur.text);
      const m = (cur === null || (fd && (cur.text === '1' || cur.text === '2'))) ? NO_WRITE.exec(text.slice(i + 1)) : null;
      if (m) { cur = null; i += m[0].length; continue; }
      // Any other `>`: into a file, or a kind of redirect not read here. Only `>file` and
      // `>>file`, of the output or the errors, leave `rest` standing.
      whole = false;
      if ((fd && cur.text !== '1' && cur.text !== '2') || text[i + 1] === '(' || text[i + 1] === '|' || text[i + 1] === '&' || (text[i + 1] === '>' && text[i + 2] === '&')) rest = false;
      // `>(…)`: a program that runs, read as a subshell is.
      if (text[i + 1] === '(') { endWord(); continue; }
      if (fd) cur = null; else endWord();
      noFile();
      let k = i + 1;
      if (text[k] === '>' || text[k] === '|') k++;
      if (text[k] === '&' && /[0-9-]/.test(text[k + 1] ?? '')) {
        // `>&2`, `>&-`: one stream into another, no file.
        k++;
        while (k < text.length && /[0-9-]/.test(text[k])) k++;
      } else if (text[k] === '&') {
        // `>&file`: both streams into a file.
        k++; drop = 'file';
      } else drop = /^[ \t]*\/dev\/(?:null|stderr|stdout|tty)(?=[ \t\n;|&]|$)/.test(text.slice(k)) ? 'other' : 'file';
      i = k - 1;
      continue;
    }
    if (c === '<') {
      loose();
      redirected = true;
      // `<(…)`: a program that runs, read as a subshell is.
      if (text[i + 1] === '(') { endWord(); continue; }
      if (cur !== null && cur.bare && /^\d$/.test(cur.text)) cur = null; else endWord();
      if (text[i + 1] === '<') {
        const h = hereWord(text, i);
        if (h) { waiting.push(h); i = h.end - 1; } else i += 2;   // `<<<`: its word is read as an argument
        continue;
      }
      if (text[i + 1] === '&') i++;
      noFile();
      drop = 'other';
      continue;
    }
    if (c === '\'') {
      const j = text.indexOf('\'', i + 1);
      if (j < 0) return stop();
      add(text.slice(i + 1, j), { bare: false });
      i = j;
      continue;
    }
    if (c === '"') {
      let k = i + 1;
      let s = '';
      let dim = false;
      for (;; k++) {
        const ch = text[k];
        if (ch === undefined) return stop();
        if (ch === '"') break;
        if (ch === '$' || ch === '`') {
          const j = ch === '$' ? pastDollar(text, k) : pastTick(text, k);
          if (j < 0) return stop();
          dollar(k, j); dim = true; s += DIM;
          readInside(k, j);
          k = j - 1;
          continue;
        }
        if (ch === '\\') {
          const nx = text[k + 1];
          if (nx === undefined) return stop();
          if (nx === '\n') { loose(); k++; continue; }
          if (nx === '"' || nx === '\\' || nx === '$' || nx === '`') { s += nx; k++; } else s += ch;
          continue;
        }
        s += ch;
      }
      add(s, { bare: false, dim });
      i = k;
      continue;
    }
    if (c === '$' || c === '`') {
      const j = c === '$' ? pastDollar(text, i) : pastTick(text, i);
      if (j < 0) return stop();
      dollar(i, j);
      // `$"…"` is a double-quoted string after its `$`.
      if (c === '$' && text[i + 1] === '"') continue;
      add(DIM, { bare: false, dim: true });
      readInside(i, j);
      i = j - 1;
      continue;
    }
    if (c === '\\') {
      loose();
      if (text[i + 1] === undefined) return stop();
      if (text[i + 1] !== '\n') add(text[i + 1], { bare: false });
      i++;
      continue;
    }
    if (c === '(') {
      loose();
      // In the middle of a word (`f()`, `a=(x y)`, `*(N)`), `((` and a pattern in `[[ ]]`:
      // not commands. Its inside is passed over.
      if (cur !== null || text[i + 1] === '(' || words[0]?.text === '[[') {
        const j = pastGroup(text, i + 1, '(', ')');
        if (j < 0) return stop();
        add(DIM, { bare: false, dim: true });
        i = j - 1;
        continue;
      }
      // A subshell: the commands in it run, so they are read like any others.
      endCommand();
      par++;
      continue;
    }
    if (c === ')') {
      loose();
      // With no `(` open it ends a `case` pattern (`a|b)`), which is no command.
      if (par > 0) { par--; endCommand(); } else { cur = null; words = []; noFile(); commands.length = pipeFrom; }
      continue;
    }
    if (c === '{' || c === '}') {
      loose();
      // Alone, it opens or closes a group of commands that run; in a word it is the
      // shell's own expansion, which is not read.
      if (cur === null && (c === '}' || text[i + 1] === undefined || ' \t\n'.includes(text[i + 1]))) endCommand();
      else add(DIM, { bare: false, dim: true });
      continue;
    }
    if (c === '#' && cur === null) {
      // A comment, to the end of its line.
      loose();
      const j = text.indexOf('\n', i);
      if (j < 0) break;
      i = j - 1;
      continue;
    }
    if (c === '=' && cur === null) loose();   // zsh reads `=name` as that command's path
    if (c === '*' || c === '?' || c === '[' || c === ']') { add(c, { glob: true }); continue; }
    add(c);
  }
  endCommand();
  if (needs || waiting.length > 0 || par !== 0) { whole = false; rest = false; }
  return out();
}
