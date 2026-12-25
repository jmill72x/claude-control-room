#!/usr/bin/env node
// Does everything that points into the notes still lead somewhere? Read only.
//
//   node tools/notes-links.mjs [folder]     (a checkout, else the one this file is in)
//
// Four kinds, in the repo's docs, code comments and tests:
//   links     a Markdown link to a file of the repo, and to a heading in it
//   numbers   "NEXT §207", "NEXT.md section 28", and a bare "§101" or later: a section has it
//   names     README, "Some heading": those words stand in the README, a part of it, or the
//             file the sentence is about
//   paths     a file under docs/ written out, outside the tests: it is there
// It prints the counts, then each one that leads nowhere, and exits 1 if a link or a number is
// among them (server/test/notes-parts.test.mjs holds those two at none). A name or a path can
// be another repo's, or an invented one in a test, so those are for a person to look at.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { headings, notesWhole } from './notes-whole.mjs';
import { anchorOf, linksOf } from './notes-parts.mjs';

const TEXT = /\.(md|mjs|js|jsx|ts|tsx|css|html|py|sh|swift|example)$/;
const SKIP = new Set(['node_modules', 'dist', 'build', 'data', 'todos-history', '.git', '.claude']);

// The repo's own text files. No .json, so the board and the settings in a checkout are never
// read, and no folder that git ignores.
export function sources(root) {
  const out = [];
  const walk = dir => {
    for (const e of readdirSync(join(root, dir), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(path); }
      else if (e.isFile() && (TEXT.test(e.name) || dir === 'bin')) out.push(path);
    }
  };
  walk('.');
  return out;
}

const lineOf = (text, at) => text.slice(0, at).split('\n').length;
// Words as they read: no line breaks, comment marks, backticks, bold or escaped quotes.
const flat = s => s.replace(/\n\s*(\/\/|#|\*|>)?\s*/g, ' ').replace(/\\(['"])/g, '$1').replace(/[`*\u201c\u201d]/g, m => (m === '`' || m === '*' ? '' : '"')).replace(/\s+/g, ' ').toLowerCase();

export function findLinks(root) {
  const found = { links: [], numbers: [], names: [], paths: [] };
  const all = new Map(sources(root).map(path => [path, readFileSync(join(root, path), 'utf8')]));
  const numbered = new Set();
  for (const [path, text] of all) {
    if (path === 'NEXT.md' || /^docs\/(next\/|NEXT-archive)/.test(path)) for (const h of headings(text)) if (h.level === 2 && /^\d+\. /.test(h.title)) numbered.add(Number(h.title.split('.')[0]));
  }
  const anchors = new Map();
  const anchorsOf = path => {
    if (!anchors.has(path)) {
      const seen = new Map();
      anchors.set(path, new Set(headings(all.get(path) ?? readFileSync(join(root, path), 'utf8')).map(h => anchorOf(h.title, seen))));
    }
    return anchors.get(path);
  };
  const readme = flat(notesWhole(root, 'README.md')), modReadme = flat(all.get('mod/README.md') ?? '');
  for (const [path, text] of all) {
    const add = (kind, at, what, ok) => found[kind].push({ path, line: lineOf(text, at), what, ok });
    if (path.endsWith('.md')) {
      for (const { at, to } of linksOf(text)) {
        if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(to)) continue;
        const [target, frag] = decodeURI(to).split('#');
        const file = target ? normalize(join(dirname(path), target)) : path;
        const there = existsSync(join(root, file));
        add('links', at, to, there && (!frag || statSync(join(root, file)).isDirectory() || anchorsOf(file).has(frag)));
      }
    }
    for (const m of text.matchAll(/\bNEXT(?:\.md)?(?:'s)?[,:]?\s+(?:(?:\/\/|#|\*)\s*)?(?:§+|sections?\s+)?\s?(\d{1,3})\b(?!-| of|,\d)|§§?(1\d\d|2\d\d)\b/g)) {
      const n = Number(m[1] ?? m[2]);
      add('numbers', m.index, `§${n}`, numbered.has(n));
    }
    for (const m of text.matchAll(/\bREADME(?:\.md)?(?:'s)?,?\s+\(?(?:(?:\/\/|#|\*|under|section)\s+)*((?:\\?["\u201c][^"\u201c\u201d]{3,140}["\u201d](?:,?\s+(?:and\s+)?(?:(?:\/\/|#|\*)\s+)?)?)+)/g)) {
      for (const q of m[1].matchAll(/["\u201c]([^"\u201c\u201d]{3,140})["\u201d]/g)) {
        const words = flat(q[1].replace(/\\$/, '')).replace(/[.,;:]+$/, '').trim();
        add('names', m.index, q[1].replace(/\s+/g, ' '), readme.includes(words) || modReadme.includes(words));
      }
    }
    // The tests write invented ones.
    if (!/(^|\/)test\//.test(path)) for (const m of text.matchAll(/(?<![\w./~-])(docs\/[\w./-]*\w\.md)\b/g)) add('paths', m.index, m[1], existsSync(join(root, m[1])));
  }
  return found;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
  const found = findLinks(root);
  for (const [kind, list] of Object.entries(found)) console.log(`${kind}: ${list.length} in ${new Set(list.map(l => l.path)).size} files, ${list.filter(l => !l.ok).length} lead nowhere`);
  const bad = Object.entries(found).flatMap(([kind, list]) => list.filter(l => !l.ok).map(l => ({ kind, ...l })));
  for (const l of bad) console.log(`  ${l.kind}: ${relative('.', l.path)}:${l.line} ${l.what}`);
  if (bad.some(l => l.kind === 'links' || l.kind === 'numbers')) process.exitCode = 1;
}
