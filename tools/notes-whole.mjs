// The notes, read whole. README.md and NEXT.md keep their heads; their sections are files of
// their own in docs/readme/ and docs/next/ (tools/notes-parts.mjs moved them, NEXT.md says how
// a new build writes). What needs a word wherever it stands reads it through here: the tests
// (server/test/helpers/notes.mjs), bin/exact-hook-check.mjs and tools/notes-links.mjs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const PARTS = Object.freeze({ 'README.md': 'docs/readme', 'NEXT.md': 'docs/next' });

// Every heading outside a code block: where its line starts, its level and its text.
export function headings(text) {
  const out = [];
  let at = 0, fence = null;
  for (const line of text.split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (mark && fence === null) fence = mark[1];
    else if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
    else if (fence === null) {
      const h = /^(#{1,6}) +(.*)$/.exec(line);
      if (h) out.push({ at, level: h[1].length, title: h[2].trim() });
    }
    at += line.length + 1;
  }
  return out;
}

// `name` ('README.md' or 'NEXT.md') and its parts: the file itself first, then the folder's by
// name, so not in the order they once stood in. [{ path, text }], paths from the repo's folder.
export function notesFiles(root, name) {
  const dir = PARTS[name];
  const parts = existsSync(join(root, dir)) ? readdirSync(join(root, dir)).filter(f => f.endsWith('.md')).sort() : [];
  return [name, ...parts.map(f => `${dir}/${f}`)].map(path => ({ path, text: readFileSync(join(root, path), 'utf8') }));
}

// All of it as one text. Every file starts on a line of its own.
export const notesWhole = (root, name) => notesFiles(root, name).map(f => (f.text.endsWith('\n') ? f.text : `${f.text}\n`)).join('');

// One section: from the heading line that starts with `start` ('### Approvals as buttons') to
// the next heading of its level or above. Never what happens to stand after it.
export function sectionOf(text, start) {
  const all = headings(text);
  const i = all.findIndex(h => text.startsWith(start, h.at));
  if (i < 0) throw new Error(`no section starts with "${start}"`);
  const next = all.slice(i + 1).find(h => h.level <= all[i].level);
  return text.slice(all[i].at, next ? next.at : undefined);
}
