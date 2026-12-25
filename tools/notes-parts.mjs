#!/usr/bin/env node
// Moves the long sections of README.md and NEXT.md into files of their own, byte for byte.
//
//   node tools/notes-parts.mjs [folder]                     move them (folder: a checkout,
//                                                           else the one this file is in)
//   node tools/notes-parts.mjs --check <old README.md> <old NEXT.md> [folder]
//                                                           read only: are the files here what
//                                                           those two give, and do they still
//                                                           add up to them, byte for byte?
//
// Why: the machine's git guard refuses a file over 1 MiB, both files grew by about 100 KB a
// day, and every build wrote in both, so two builds always met there (2026-12-25).
//
// What moves:
//   README.md   to docs/readme/: every "###" section under the chapters in CHAPTERS, and any
//               other section over LONG bytes that has no "###" of its own; not the ones in
//               STAYS, which programs outside this repo look for in README.md itself
//   NEXT.md     to docs/next/: every "## <number>. " section, whatever is in it
// What stays is the rest, and one paragraph (POINTER) that says where the others are. One
// sentence in each head (SENTENCES) said that NEXT.md holds the open items; it says now where
// they are.
//
// The same two files always give the same parts. A part is its section's bytes, with one
// exception: a Markdown link that would lead nowhere from its new place gets the path in front
// (like the two sentences, it is listed, and undone before the bytes are compared). Nothing is
// written unless the parts, put back in their places, are the old files byte for byte; what was
// written is read back and compared again. A part that is there already with other bytes, or a
// folder of the parts that is a link, stops it before any write. Run on its own result it finds
// nothing to move and writes nothing; a section that a build staged earlier still brings into
// one of the two files moves by running it again.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { headings, PARTS } from './notes-whole.mjs';

export const CHAPTERS = Object.freeze(['Architecture', 'Push notifications']);
export const LONG = 20_000;
// A test of the lead's repo and one of the owner's settings repo read this section's table out
// of README.md. Once they look in docs/readme/ too, empty the list and run this again.
export const STAYS = Object.freeze(['Usage by agent from OpenTelemetry']);

// One paragraph each. No list of the parts: the folder is the list.
export const POINTER = Object.freeze({
  'README.md': `**Where the rest is.** The long sections of this README are files of their own in
[docs/readme/](docs/readme/), with their headings and text unchanged, so README, "Some
heading", here, in the code or in the notes, is the section with that heading, wherever it
stands: \`grep -rn 'Some heading' README.md docs/readme/\` finds it. "Above", "below" and "the
next section" in them still speak of the old order. A new feature's section is a new file
there, named by a few words. Where a build writes its notes, and how to find a "NEXT §n", is
at the top of [NEXT.md](NEXT.md).
`,
  'NEXT.md': `**§101 and later are in [docs/next/](docs/next/)**, a file a section, with their text and
numbers unchanged. To find a section by its number, any number:
\`grep -rn '^## 207\\. ' docs/\`. **A new build writes its notes in one new file there,
named by its date and a few words** (\`docs/next/2026-12-26-garden-gate.md\`), and adds no
number, no list and no line here, so two builds never meet in one file; name it by that file
name. The old numbers stay, because the code and the tests name them. Keep long numbers out of
file names, the date aside: the landing check may refuse them. A section that still arrives
here with a number, from a build staged earlier, moves with \`node tools/notes-parts.mjs\`.
`
});
// Untrue once the sections are gone: what each head says of the open items, and what it says now.
export const SENTENCES = Object.freeze({
  'README.md': ['**The open items are in `NEXT.md`.** Its §1–§100 moved to',
    '**What is still open is in each build\'s notes in `docs/next/`, and on the board.** The\n§1–§100 of `NEXT.md` moved to'],
  'NEXT.md': ['What\'s unfinished on this dashboard, written so a fresh session can pick it up cold.\nThe README covers setup and architecture; this file is only the open items.',
    'How a fresh session picks this dashboard up cold: the README covers setup and architecture,\nand what is still open is in each build\'s notes in `docs/next/`, and on the board.']
});
const pointed = (name, text) => text.includes(`](${PARTS[name]}/)`);

// Bytes are kept as latin1 text throughout, one character a byte, and read as UTF-8 only to
// name a file or an anchor.
const utf8 = s => Buffer.from(s, 'latin1').toString('utf8');
const bytes = s => Buffer.from(s, 'latin1');
const sha = s => createHash('sha256').update(bytes(s)).digest('hex');

// A heading's anchor, as GitHub makes it. `seen` counts the ones before it in the same file.
export function anchorOf(title, seen = new Map()) {
  const base = title.toLowerCase().replace(/[^\p{L}\p{N}\p{M}\p{Pc} -]/gu, '').replace(/ /g, '-');
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  return n ? `${base}-${n}` : base;
}

// A part's name from its heading: the words before the first bracket, and before a colon where
// those are three or more; nine words and 60 characters at most. No "§" and no long number:
// the landing check may refuse them.
export function fileWords(title) {
  let t = title.replace(/^\d+\. /, '').replace(/['\u2019`]/g, '').split(' (')[0];
  const words = s => s.toLowerCase().split(/[^a-z0-9§]+/).filter(Boolean);
  const dropped = w => w.includes('§') || /\d{3}/.test(w);
  const head = words(t.split(/[:;] /)[0]);
  if (head.length >= 3 && !head.some(dropped)) t = t.split(/[:;] /)[0];
  let name = '';
  for (const w of words(t).filter(x => !dropped(x)).slice(0, 9)) {
    if (name.length + 1 + w.length > 60) break;
    name += (name ? '-' : '') + w;
  }
  return name || 'section';
}

// The file cut into pieces, in order: { text, title } and, for one that moves, `move`.
function pieces(name, text) {
  const all = headings(text).filter(h => h.level === 2 || (name === 'README.md' && h.level === 3));
  const out = [{ text: text.slice(0, all[0]?.at ?? text.length), title: null }];
  let chapter = '';
  all.forEach((h, i) => {
    const part = { text: text.slice(h.at, all[i + 1]?.at ?? text.length), title: utf8(h.title) };
    if (h.level === 2) chapter = part.title;
    if (name === 'NEXT.md') part.move = /^\d+\. /.test(part.title);
    else if (STAYS.some(s => part.title.startsWith(s))) part.move = false;
    else if (h.level === 3) part.move = CHAPTERS.includes(chapter) || part.text.length > LONG;
    else part.move = part.text.length > LONG && all[i + 1]?.level !== 3;
    out.push(part);
  });
  return out;
}

// The Markdown links of a text outside code: where the target starts, and the target.
export function linksOf(text) {
  const blank = s => s.replace(/[^\n]/g, ' ');
  let fence = null;
  const prose = text.split('\n').map(line => {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    const inside = fence !== null || mark;
    if (mark && fence === null) fence = mark[1];
    else if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
    return inside ? blank(line) : line;
  }).join('\n').replace(/(?<!`)(`+)(?!`)((?:(?!\n\s*\n)[^])*?[^`])\1(?!`)/g, blank);
  return [...prose.matchAll(/\]\(([^()\s]+)\)/g)].map(m => ({ at: m.index + 2, to: m[1] }));
}

const undo = (text, edits) => edits.toReversed().reduce((s, e) => s.slice(0, e.at) + e.to + s.slice(e.at + e.now.length), text);

// What would be written, from the two files' texts (latin1). `exists` says whether a path of
// the checkout is there, `parts` gives the parts there already, path to text.
export function plan(old, { exists = () => false, parts = new Map() } = {}) {
  const files = Object.keys(PARTS).filter(name => old[name] !== undefined).map(name => ({ name, pieces: pieces(name, old[name]) }));
  const taken = new Set();
  for (const f of files) {
    for (const p of f.pieces.filter(x => x.move)) {
      const words = `${PARTS[f.name]}/${fileWords(p.title)}`;
      let path = `${words}.md`;
      for (let n = 2; taken.has(path); n++) path = `${words}-${n}.md`;
      taken.add(p.path = path);
    }
  }
  // Where each anchor of README.md leads now: to a part, or to what stays.
  for (const f of files) {
    const seen = new Map(), home = new Map(), own = new Map();
    for (const [path, text] of parts) if (path.startsWith(`${PARTS[f.name]}/`)) for (const h of headings(text)) home.set(anchorOf(utf8(h.title)), path);
    for (const p of f.pieces) {
      for (const h of headings(p.text)) {
        const a = anchorOf(utf8(h.title), seen);
        home.set(a, p.path ?? f.name);
        // In a part of its own a heading's count starts again.
        if (p.move) own.set(a, anchorOf(utf8(h.title), p.seen ??= new Map()));
      }
    }
    for (const p of f.pieces) {
      p.edits = [];
      p.now = '';
      let from = 0;
      const said = p === f.pieces[0] && f.pieces.some(x => x.move) ? SENTENCES[f.name].map(bytesOf) : [];
      const at = said.length ? p.text.indexOf(said[0]) : -1;
      const spots = [...linksOf(p.text), ...(at < 0 ? [] : [{ at, to: said[0], say: said[1] }])].sort((a, b) => a.at - b.at);
      for (const link of spots) {
        const [target, frag] = link.to.split('#');
        const here = p.path ?? f.name;
        let now = link.say ?? link.to;
        if (link.say) { /* one of SENTENCES */ } else if (!target && frag && home.has(utf8(frag))) {
          const there = home.get(utf8(frag));
          const anchor = there === f.name ? frag : bytesOf(own.get(utf8(frag))) ?? frag;
          if (there !== here) now = `${p.move ? (there === f.name ? `../../${there}` : there.split('/').pop()) : there}#${anchor}`;
        } else if (p.move && target && !/^([a-z][a-z0-9+.-]*:|\/)/i.test(target) && exists(utf8(target))) now = `../../${link.to}`;
        if (now === link.to) continue;
        p.now += p.text.slice(from, link.at);
        p.edits.push({ at: p.now.length, to: link.to, now });
        p.now += now;
        from = link.at + link.to.length;
      }
      p.now += p.text.slice(from);
    }
    // What stays, with the pointer before its first heading of level 2 (or where it was).
    const stay = f.pieces.filter(p => !p.move);
    f.moved = f.pieces.filter(p => p.move);
    f.pointer = f.moved.length && !pointed(f.name, old[f.name]) ? `${bytesOf(POINTER[f.name])}\n` : '';
    f.after = stay[0].now.length;
    f.text = stay[0].now + f.pointer + stay.slice(1).map(p => p.now).join('');
  }
  return files;
}
const bytesOf = s => (s === undefined ? undefined : Buffer.from(s, 'utf8').toString('latin1'));

// The old file again, from what `read` gives for the new file and each part.
export function rebuild(file, read) {
  const text = read(file.name);
  if (text.slice(file.after, file.after + file.pointer.length) !== file.pointer) throw new Error(`${file.name}: the paragraph that says where the rest is does not stand where it was put`);
  const rest = text.slice(0, file.after) + text.slice(file.after + file.pointer.length);
  let at = 0;
  const back = file.pieces.map(p => {
    if (p.move) return undo(read(p.path), p.edits);
    const now = rest.slice(at, at + p.now.length);
    at += p.now.length;
    return undo(now, p.edits);
  }).join('');
  return back + rest.slice(at);
}

const size = n => n.toLocaleString('en-US');

function partsIn(root) {
  const out = new Map();
  for (const dir of Object.values(PARTS)) {
    if (!existsSync(join(root, dir))) continue;
    for (const f of readdirSync(join(root, dir)).sort()) if (f.endsWith('.md')) out.set(`${dir}/${f}`, readFileSync(join(root, dir, f), 'latin1'));
  }
  return out;
}

// Moves the sections of the checkout at `root`. Returns the lines to print.
export function split(root, { say = () => {} } = {}) {
  const read = path => readFileSync(join(root, path), 'latin1');
  const old = Object.fromEntries(Object.keys(PARTS).map(name => [name, read(name)]));
  const there = partsIn(root);
  const files = plan(old, { exists: p => existsSync(join(root, p)), parts: there });
  const moved = files.flatMap(f => f.moved);
  if (!moved.length) {
    say(`Nothing to move, and nothing was written: README.md is ${size(old['README.md'].length)} bytes, NEXT.md ${size(old['NEXT.md'].length)}, with ${there.size} files beside them in docs/readme/ and docs/next/.`);
    return { moved: 0, written: [] };
  }
  // The parts are written by path, so a folder that is a link would put them somewhere else.
  const linked = ['docs', ...Object.values(PARTS)].filter(dir => lstatSync(join(root, dir), { throwIfNoEntry: false })?.isSymbolicLink());
  if (linked.length) throw new Error(`nothing was written: ${linked.join(' and ')} is a link, and the parts would go where it leads`);
  const differ = moved.filter(p => there.has(p.path) && there.get(p.path) !== p.now);
  if (differ.length) throw new Error(`nothing was written: ${differ.length} of the files are there already and hold something else: ${differ.map(p => p.path).join(', ')}. If they come from an earlier run on other text, take them away first; if one is another section with the same words, change this heading's words.`);
  const now = new Map([...files.map(f => [f.name, f.text]), ...moved.map(p => [p.path, p.now])]);
  const prove = (get, what) => {
    for (const f of files) if (rebuild(f, get) !== old[f.name]) throw new Error(`${what}: ${f.name} from its parts is not the ${f.name} that was here`);
  };
  prove(path => now.get(path), 'nothing was written');
  // The parts first, never over a file, and each of the two by a rename: a run cut off in the
  // middle leaves both whole, and the next one goes on from there.
  const written = [];
  for (const p of moved) {
    if (there.has(p.path)) continue;
    mkdirSync(join(root, dirname(p.path)), { recursive: true });
    writeFileSync(join(root, p.path), bytes(p.now), { flag: 'wx' });
    written.push(p.path);
  }
  prove(path => (path in old ? now.get(path) : read(path)), 'README.md and NEXT.md are as they were, but the parts on disk are wrong');
  for (const f of files.filter(x => x.text !== old[x.name])) {
    const temp = join(root, `${f.name}.tmp-${process.pid}`);
    writeFileSync(temp, bytes(f.text), { flag: 'wx', mode: statSync(join(root, f.name)).mode & 0o777 });
    renameSync(temp, join(root, f.name));
    written.push(f.name);
  }
  prove(read, 'written, and wrong: put both files back from git');
  for (const f of files) {
    const links = f.pieces.filter(p => p.edits.length);
    say(`${f.name}: ${size(old[f.name].length)} bytes, now ${size(f.text.length)}. ${f.moved.length} sections moved to ${PARTS[f.name]}/${f.name === 'NEXT.md' && f.moved.length ? `, the first ${f.moved[0].title.split('.')[0]} and the last ${f.moved.at(-1).title.split('.')[0]}` : ''}; ${f.pieces.length - 1 - f.moved.length} stay.`);
    for (const p of links) for (const e of p.edits) say(e.to.includes(' ') ? `  a sentence in ${f.name}, on where the open items are` : `  a link in ${p.path ?? f.name}: ${utf8(e.to)} is now ${utf8(e.now)}`);
    say(`  Put back together from what is on disk: the same bytes as before, sha256 ${sha(old[f.name])}.`);
  }
  const big = [...now].map(([path, text]) => [text.length, path]).sort((a, b) => b[0] - a[0]);
  say(`${written.length} files written${moved.length + files.length - written.length ? `, ${moved.length + files.length - written.length} were right already` : ''}. The biggest: ${big.slice(0, 5).map(([n, path]) => `${path} ${size(n)}`).join(', ')}.`);
  say('To stage them: git add README.md NEXT.md docs/readme docs/next');
  return { moved: moved.length, written };
}

// Read only: what the two old files give, against what is on disk.
export function check(root, readmePath, nextPath, { say = () => {} } = {}) {
  const old = { 'README.md': readFileSync(readmePath, 'latin1'), 'NEXT.md': readFileSync(nextPath, 'latin1') };
  const there = partsIn(root);
  const files = plan(old, { exists: p => existsSync(join(root, p)) });
  const read = path => readFileSync(join(root, path), 'latin1');
  const wrong = [];
  for (const f of files) {
    for (const [path, want] of [[f.name, f.text], ...f.moved.map(p => [p.path, p.now])]) {
      if (!existsSync(join(root, path))) wrong.push(`${path} is missing`);
      else if (read(path) !== want) wrong.push(`${path} is not what the old file gives`);
    }
    if (wrong.length) continue;
    if (rebuild(f, read) !== old[f.name]) wrong.push(`${f.name} from its parts is not the old one`);
    else say(`${f.name}: ${f.moved.length} parts and what stays give the old file's ${size(old[f.name].length)} bytes, sha256 ${sha(old[f.name])}.`);
  }
  const made = new Set(files.flatMap(f => f.moved.map(p => p.path)));
  const others = [...there.keys()].filter(p => !made.has(p));
  if (others.length) say(`Not from the old files: ${others.join(', ')}.`);
  if (wrong.length) throw new Error(wrong.join('\n'));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const own = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const say = line => console.log(line);
  try {
    if (args[0] === '--check' && (args.length === 3 || args.length === 4)) check(resolve(args[3] ?? own), args[1], args[2], { say });
    else if (args.length <= 1 && !args[0]?.startsWith('-')) split(resolve(args[0] ?? own), { say });
    else {
      console.error('usage: node tools/notes-parts.mjs [folder]\n       node tools/notes-parts.mjs --check <old README.md> <old NEXT.md> [folder]');
      process.exitCode = 2;
    }
  } catch (err) {
    console.error(`notes-parts: ${err.message}`);
    process.exitCode = 1;
  }
}
