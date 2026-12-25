// The papers (board 7584596d): the plans, reports and notes the agents keep as Markdown files
// on this machine, readable in the Feed tab's Files. Config names each folder; without its
// `papers` block there are none. Read-only.
//
// Only the `.md` files at the top of a named folder, never one in a folder inside it. Nothing
// here trusts them: the folder must pass the program check's folder rule, and each file the
// one rule for files other programs write (lib/own-file.mjs). A file that fails is counted,
// never hidden. The text is data: some of it was written by runs that read the web, and some
// describes open weaknesses. It goes to a paired device only (lib/papers-routes.mjs), never
// into /api/dashboard, which any tailnet device can read, and the page draws it with elements
// of its own (web/src/orbit/Papers.jsx), never as HTML.
//
// A paper's id is a hash of its folder's name in config and its file name, so it stays the
// same when the file is edited. A request's id is only ever looked up in the list just made,
// so no request can name a path. A file with text shaped like a credential
// (lib/secret-shape.mjs) is listed under its file name and not opened; one over FILE_MAX too.
import { lstat, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename, isAbsolute, join, normalize } from 'node:path';
import { checkFolder } from './program-check.mjs';
import { readOwnFile } from './own-file.mjs';
import { fileSecretShapes } from './secret-shape.mjs';
import { hiddenIn } from './hidden-chars.mjs';
import { oneLine } from './chat-events.mjs';

export const FILE_MAX = 256 * 1024;  // bytes a paper
export const PER_FOLDER = 100;       // papers listed for a folder, its newest; the rest are counted
export const NAMES_MAX = 2000;       // names looked at in a folder, the last by name
export const FOLDERS_MAX = 8;
export const FOLDER_NAME_MAX = 24;   // characters
export const TITLE_MAX = 200;        // code points
export const MIN_READ_MS = 5000;     // lists closer together than this share one answer
export const PAPER_ID = /^[0-9a-f]{16}$/;
const FOLDER_NAME = /^[\p{L}\p{N}][\p{L}\p{N} '&-]*$/u;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// config.json's optional `papers` block: `{ "folders": [{ "name": "Plans", "dir":
// "/absolute/folder" }, …] }`. No block: off, and nothing said. A folder left out of the list
// is not read. A bad entry costs only itself, with a problem line that never quotes it.
export function readPapersConfig(config) {
  const block = config?.papers;
  if (block === undefined || block === null) return { folders: [], problems: [] };
  if (!isObject(block) || !Array.isArray(block.folders)) return { folders: [], problems: ['papers.folders must be a list of { name, dir }; no files in the Feed tab'] };
  const folders = [];
  const problems = [];
  block.folders.forEach((f, i) => {
    const bad = why => problems.push(`papers.folders entry ${i + 1} ${why}; it is left out`);
    if (!isObject(f)) return bad('must be { name, dir }');
    const name = typeof f.name === 'string' ? f.name.trim() : '';
    if (!FOLDER_NAME.test(name) || name.length > FOLDER_NAME_MAX) return bad(`needs a name of 1 to ${FOLDER_NAME_MAX} letters, digits and spaces`);
    if (typeof f.dir !== 'string' || !isAbsolute(f.dir)) return bad('needs an absolute dir');
    const dir = normalize(f.dir);
    if (folders.some(x => x.name.toLowerCase() === name.toLowerCase() || x.dir === dir)) return bad('repeats a name or a dir');
    if (folders.length === FOLDERS_MAX) return bad(`is past the ${FOLDERS_MAX} folders allowed`);
    folders.push({ name, dir });
  });
  return { folders, problems };
}

const clean = v => oneLine(v.toWellFormed().replace(/\s+/g, ' ').trim(), TITLE_MAX);

// A title from a file's name: "2026-05-04-garden-plan.md" is "Garden plan". The routines put the
// day last ("brief-2026-05-04.md"), and then it is all that tells one from the next: "Morning
// brief, Mon May 4". Their two posts to the lead's channel are called what those posts are.
const POST_NAMES = { brief: 'Morning brief', digest: 'Weekly digest' };
export function nameTitle(name) {
  const base = name.replace(/\.md$/, '');
  const [, kind, y, m, d] = /^(.*[^-_ ])[-_ ](\d{4})-(\d\d)-(\d\d)$/.exec(base) ?? [];
  const day = kind === undefined ? null : new Date(Date.UTC(+y, m - 1, +d));
  if (day?.getUTCMonth() === m - 1) { // a day the month has
    return `${Object.hasOwn(POST_NAMES, kind) ? POST_NAMES[kind] : nameTitle(kind)}, ${day.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')}`;
  }
  const words = base.replace(/^\d{4}-\d\d-\d\d(?:[-_ ]|$)/, '').replace(/[-_]+/g, ' ').trim();
  const s = clean(words || base);
  return s === '' ? 'Untitled' : s[0].toUpperCase() + s.slice(1);
}

// The heading a paper opens with (after front matter, if any), its Markdown as written, or
// null. A heading further down names a part, not the paper.
export function headingOf(text) {
  const lines = text.replace(/^\uFEFF/, '').split('\n', 200);
  let i = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, k) => k > 0 && l.trim() === '---');
    if (end > 0) i = end + 1;
  }
  while (i < lines.length && lines[i].trim() === '') i++;
  const line = lines[i]?.trim() ?? '';
  if (!/^#{1,6}[ \t]/.test(line)) return null;
  const title = clean(line.replace(/^#+/, '').replace(/[ \t]#+$/, ''));
  return title === '' ? null : title;
}

const idOf = (folder, name) => createHash('sha256').update(`${folder}\n${name}`).digest('hex').slice(0, 16);

// `check` is the folder rule (checkFolder), `list` lists a folder and `uid` is this user's:
// tests pass their own.
export function createPapers({ folders = [], check = checkFolder, list: listDir = readdir, uid = process.getuid(), now = Date.now, minReadMs = MIN_READ_MS, log = console.error } = {}) {
  const known = new Map();  // path -> { stamp, title, state }: a file read again only when it changed
  const logged = new Map(); // folder name -> the problem last logged, so it is logged once
  let last = null;          // { at, value, byId }

  // What a file's text makes of it: its state ('ok' or 'withheld') and its title.
  const judge = (raw, name) => (fileSecretShapes(raw).length || fileSecretShapes(name).length
    ? { state: 'withheld', title: fileSecretShapes(name).length ? 'A file whose name looks like a key' : nameTitle(name) }
    : { state: 'ok', title: headingOf(raw) ?? nameTitle(name) });

  async function readFolder({ name: folder, dir }, at) {
    // `last` is the folder's own name on this machine and no more of its path: the agents write
    // it before a file's name (web/src/lib/orbit/paper-names.js).
    const own = basename(dir);
    const out = { name: folder, last: own === '' || fileSecretShapes(own).length ? null : clean(own), status: 'ok', unreadable: 0, more: 0 };
    const papers = [];
    const refused = (status, problem) => {
      if (logged.get(folder) !== problem) log(`papers: the ${folder} folder ${problem}; none of its files are listed`);
      logged.set(folder, problem);
      return { folder: { ...out, status }, papers: [] };
    };
    try { await lstat(dir); } catch (err) { if (err?.code === 'ENOENT') return refused('missing', 'is not there'); }
    const { real, problem } = await check(dir, { uid });
    if (problem) return refused('refused', problem);
    let names;
    try { names = (await listDir(real)).filter(n => n.endsWith('.md') && !n.startsWith('.')).sort(); } catch (err) { return refused('refused', `could not be listed (${err?.code ?? 'error'})`); }
    logged.delete(folder);
    out.more = Math.max(0, names.length - NAMES_MAX);
    const files = [];
    for (const name of names.slice(-NAMES_MAX)) {
      const path = join(real, name);
      try { files.push({ name, path, mtime: (await lstat(path)).mtimeMs }); } catch (err) { if (err?.code !== 'ENOENT') out.unreadable++; }
    }
    files.sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? 1 : -1));
    out.more += Math.max(0, files.length - PER_FOLDER);
    for (const { name, path } of files.slice(0, PER_FOLDER)) {
      const st = await stampOf(path);
      if (st === 'missing') continue;
      if (st === null) { out.unreadable++; continue; }
      papers.push({ path, paper: { id: idOf(folder, name), folder, name: fileSecretShapes(name).length ? null : clean(name), title: st.title, state: st.state, at: Math.min(st.at, at), size: st.size } });
    }
    return { folder: out, papers };
  }

  // A file's title and state, from the cache while it is the same file, else read; 'missing',
  // or null for one that is not to be read.
  async function stampOf(path) {
    const name = path.slice(path.lastIndexOf('/') + 1);
    let seen;
    try { seen = await lstat(path); } catch (err) { return err?.code === 'ENOENT' ? 'missing' : null; }
    const stamp = `${seen.dev}:${seen.ino}:${seen.size}:${seen.mtimeMs}:${seen.ctimeMs}`;
    const was = known.get(path);
    if (was?.stamp === stamp) return was;
    const file = await readOwnFile(path, { uid, max: FILE_MAX });
    if (file === 'missing') return 'missing';
    if (file === 'unreadable') return null;
    const got = file === 'long'
      ? { state: 'long', title: fileSecretShapes(name).length ? 'A file whose name looks like a key' : nameTitle(name), at: seen.mtimeMs, size: seen.size }
      : { ...judge(file.raw, name), at: file.st.mtimeMs, size: file.st.size };
    known.set(path, { ...got, stamp });
    return got;
  }

  async function readAll(at) {
    const value = { status: folders.length ? 'ok' : 'off', folders: [], papers: [] };
    const byId = new Map();
    const all = [];
    for (const f of folders) {
      const got = await readFolder(f, at);
      value.folders.push(got.folder);
      all.push(...got.papers);
    }
    all.sort((a, b) => b.paper.at - a.paper.at);
    for (const { path, paper } of all) { value.papers.push(paper); byId.set(paper.id, { path, paper }); }
    const here = new Set(all.map(x => x.path));
    for (const path of known.keys()) if (!here.has(path)) known.delete(path);
    return { at, value, byId };
  }

  // A list already on its way is shared, so a burst of requests costs one.
  let pending = null;
  function current() {
    const at = now();
    if (last && at >= last.at && at - last.at < minReadMs) return Promise.resolve(last);
    pending ??= readAll(at).then(got => { last = got; return got; }).finally(() => { pending = null; });
    return pending;
  }

  // `{ status, folders, papers }`: 'ok' or 'off'; each folder's name, the last part of its path,
  // its status, unreadable files and files not listed; and every paper, newest first, with no text
  // and no path.
  const list = async () => (await current()).value;

  // One paper with its `text`, checked again as it is read, and `hidden`, how many of its
  // characters show as nothing (the text goes out as it is); `text` is null for one that is
  // 'withheld' or 'long'. Null for an id that is not in the list, or a file gone since.
  async function get(id) {
    if (typeof id !== 'string' || !PAPER_ID.test(id)) return null;
    const entry = (await current()).byId.get(id);
    if (!entry) return null;
    const got = await opened(entry);
    return got === null || got.text === null ? got : { ...got, hidden: hiddenIn(got.text) };
  }

  // A listed paper read and judged now, whatever the list said of it.
  async function opened({ path, paper }) {
    const file = await readOwnFile(path, { uid, max: FILE_MAX });
    if (file === 'long') return { ...paper, state: 'long', text: null };
    if (typeof file === 'string') return null;
    const { state, title } = judge(file.raw, path.slice(path.lastIndexOf('/') + 1));
    const text = state === 'ok' ? file.raw.toWellFormed().replace(/^\uFEFF/, '') : null;
    return { ...paper, state, title, at: Math.min(file.st.mtimeMs, now()), size: file.st.size, text };
  }

  // The papers Files would open, newest first, each with its text: what Find searches
  // (lib/find.mjs). Each is read and judged as it is reached, so one that turned secret-shaped
  // or too long since the list was made is left out like the ones the list already closed.
  async function* texts() {
    for (const entry of (await current()).byId.values()) {
      if (entry.paper.state !== 'ok') continue;
      const got = await opened(entry);
      if (got !== null && got.text !== null) yield got;
    }
  }

  return { list, get, texts };
}
