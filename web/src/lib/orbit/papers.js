// The Feed tab's Files (board 7584596d): what the page makes of GET /api/papers and
// /api/papers/<id> (server/lib/papers.mjs), and a paper's text cut into the parts Papers.jsx
// draws. The answers are checked again here, file by file.
//
// The text is data: some was written by runs that read the web. Nothing here makes HTML; every
// part ends as text nodes, or as the chat's own Markdown (markdown.js), whose only attribute
// is a link it has checked. No image or address in a paper is ever fetched.
//
// A paper needs more than the chat's Markdown has: tables, headings that look like headings,
// rules and quotes. They are cut out here, line by line, and the rest goes to the chat's
// parser, which stays as it is. Linear time: each line is looked at a fixed number of times.
// Checked by web/test/orbit-papers.test.js.
import { dropInvisible, linkTarget, parseInline, MD_MAX_INPUT } from './markdown.js';
import { ago } from './page.js';

export const PAPERS_POLL_MS = 60_000;
// A read with no answer by then counts as failed.
export const PAPERS_TIMEOUT_MS = 15_000;
const ID = /^[0-9a-f]{16}$/;
const STATES = new Set(['ok', 'withheld', 'long']);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const count = v => (Number.isInteger(v) && v > 0 ? v : 0);

// ---- the list ----

const plain = nodes => nodes.map(n => (n.type === 'text' || n.type === 'codespan' ? n.text : plain(n.children))).join('');
// A title without its Markdown markers.
const titleOf = v => plain(parseInline(v)).trim() || v;

const cleanPaper = p => (!isObject(p) || typeof p.id !== 'string' || !ID.test(p.id) || typeof p.title !== 'string' || typeof p.folder !== 'string' || !Number.isFinite(p.at) || !STATES.has(p.state) ? null : {
  id: p.id, folder: p.folder, title: titleOf(p.title), name: typeof p.name === 'string' ? p.name : null, state: p.state, at: p.at
});

// `phase`: loading | ok | off (not set up here) | unpaired | forbidden | error. A failed read
// keeps the last list.
export const NO_PAPERS = Object.freeze({ phase: 'loading', problem: null, folders: [], papers: [] });

export function applyPapers(state, body) {
  if (body?.status === 'off') return { ...NO_PAPERS, phase: 'off' };
  if (body?.status !== 'ok' || !Array.isArray(body.papers) || !Array.isArray(body.folders)) return applyPapersFailure(state, null);
  return {
    phase: 'ok', problem: null,
    folders: body.folders.filter(f => isObject(f) && typeof f.name === 'string').map(f => ({ name: f.name, last: typeof f.last === 'string' && f.last !== '' ? f.last : null, status: String(f.status), unreadable: count(f.unreadable), more: count(f.more) })),
    papers: body.papers.map(cleanPaper).filter(Boolean)
  };
}

// 401 and 403 are this device's; 404 is a server from before the route.
export function applyPapersFailure(state, err) {
  const phase = { 401: 'unpaired', 403: 'forbidden', 404: 'off' }[err?.status];
  if (phase) return { ...NO_PAPERS, phase };
  return { ...state, phase: 'error', problem: err?.status ? `the server answered ${err.status}` : 'the server could not be reached' };
}

// The rows for a folder (or null for all), newest first, the filter buttons, and what isn't
// listed, in words.
export function papersView(state, { folder = null, now }) {
  const picked = state.folders.some(f => f.name === folder) ? folder : null;
  const papers = [...state.papers].sort((a, b) => b.at - a.at);
  const rows = papers.filter(p => picked === null || p.folder === picked).map(p => ({
    ...p, age: ago(now - p.at),
    note: p.state === 'withheld' ? 'Not opened here: it holds text shaped like a key or password' : p.state === 'long' ? 'Too long to open here' : null
  }));
  const filters = [{ key: null, name: 'All', count: papers.length }, ...state.folders.map(f => ({ key: f.name, name: f.name, count: papers.filter(p => p.folder === f.name).length }))];
  const notes = [];
  for (const f of state.folders) {
    if (picked !== null && f.name !== picked) continue;
    if (f.status === 'missing') notes.push(`The ${f.name} folder is not there.`);
    else if (f.status !== 'ok') notes.push(`The ${f.name} folder failed its safety check, so it is not shown. The service log says why.`);
    if (f.unreadable > 0) notes.push(`${plural(f.unreadable, 'file')} in ${f.name} couldn't be read here.`);
    if (f.more > 0) notes.push(`${plural(f.more, 'older file')} in ${f.name} ${f.more === 1 ? 'is' : 'are'} not listed.`);
  }
  return { rows, filters, picked, notes };
}

// One opened paper, or null for an answer that isn't one.
export function cleanOpened(body) {
  const p = cleanPaper(body);
  if (!p) return null;
  return { ...p, text: p.state === 'ok' && typeof body.text === 'string' ? body.text : null, hidden: count(body.hidden) };
}
// Said under the title of a paper that has any: they are in the text, and nothing on the page
// shows them.
export const hiddenWords = paper => (paper?.hidden > 0 ? `has ${plural(paper.hidden, 'hidden character')}` : null);

// What to say when a paper can't be shown.
export function paperProblem(err) {
  if (err?.status === 404) return 'This file is gone, or is not listed any more.';
  if (err?.status === 401) return 'This device is not paired. Pair it in the Chat tab.';
  if (err?.status === 403) return 'Files are readable only as the owner, through the tailnet.';
  return err?.status ? `The server answered ${err.status}.` : 'The server could not be reached.';
}
export const closedWords = state => (state === 'withheld'
  ? 'This file holds text shaped like a key or password, so it is not opened here. Read it on the Mac.'
  : 'This file is too long to open here. Read it on the Mac.');

// ---- a paper's parts ----

const isBlank = line => line.trim() === '';
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;
const RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const QUOTE = /^ {0,3}>/;
const ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;
const FENCE = /^\s*(?:(?:[-*+]|\d{1,9}[.)])\s+)?(`{3,}|~{3,})(.*)$/;
// A heading without the hashes that may close it. (No pattern with a run of spaces before the
// line's end: on a long run that takes the square of its length.)
function headingWords(s) {
  if (!s.endsWith('#')) return s;
  let j = s.length;
  while (j > 0 && s[j - 1] === '#') j--;
  return j === 0 ? '' : s[j - 1] === ' ' || s[j - 1] === '\t' ? s.slice(0, j).trimEnd() : s;
}
const MAX_QUOTES = 4;
// A line at least this long that goes on in the next was wrapped by an editor, so the two are
// one sentence; a shorter one was ended on purpose ("Owner: x" over "Date: y").
const WRAPPED = 60;

// A table row's cells: split at every `|` but an escaped one, as GitHub does.
export function cellsOf(line) {
  const s = line.trim();
  const cells = [];
  let cell = '';
  for (let i = s[0] === '|' ? 1 : 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cell += '|'; i++; continue; }
    if (s[i] === '|') { cells.push(cell.trim()); cell = ''; continue; }
    cell += s[i];
  }
  if (cell.trim() !== '' || !s.endsWith('|')) cells.push(cell.trim());
  return cells;
}

// The columns' sides from a table's second line (`|:--|--:|`), or null for any other line.
function sidesOf(line) {
  if (!line.includes('|') || !/^[\s|:-]+$/.test(line)) return null;
  const cells = cellsOf(line);
  if (!cells.length || !cells.every(c => /^:?-+:?$/.test(c))) return null;
  return cells.map(c => (c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : 'left'));
}

// Whether a table is too wide for a phone, so that there each row is a small card instead.
const NARROW = 40; // characters across, about what a 390 px phone shows
const shown = cell => parseInline(cell).reduce((n, x) => n + plain([x]).length + (x.host ? x.host.length + 3 : 0), 0); // a link shows its host
function tooWide(rows, cols) {
  let across = 0;
  for (let c = 0; c < cols; c++) across += rows.reduce((n, r) => Math.max(n, shown(r[c])), 3) + 3;
  return across > NARROW;
}

// Every short row is padded to the header's width, and in a phone's cards every row says the
// header again, so a few KB of text can ask for a million cells and freeze the page. A table past
// any of these is shown as its own text instead (Ultron, 2026-12-21). The last two count over the
// whole paper, or a file of small tables would do what one big one can't.
export const TABLE_COLS = 40;
export const TABLE_CELLS = 5000;
export const PAPER_CELLS = 20_000;
export const PAPER_NAME_CHARS = 200_000; // the headers' characters, once for each row

function tableAt(lines, i, left) {
  if (!lines[i].includes('|') || i + 1 >= lines.length) return null;
  const sides = sidesOf(lines[i + 1]);
  if (!sides) return null;
  const head = cellsOf(lines[i]);
  if (head.length !== sides.length) return null;
  let j = i + 2;
  while (j < lines.length && !isBlank(lines[j]) && lines[j].includes('|')) j++;
  // Counted from the lines alone, before a row is built.
  const count = head.length * (j - i - 1), names = lines[i].length * (j - i - 2);
  if (head.length > TABLE_COLS || count > TABLE_CELLS || count > left.cells || names > left.names) {
    return { part: { type: 'code', text: lines.slice(i, j).join('\n') }, end: j };
  }
  left.cells -= count;
  left.names -= names;
  const rows = lines.slice(i + 2, j).map(line => {
    const cells = cellsOf(line);
    // Nothing is dropped: cells past the last column stay in it.
    return cells.length > head.length ? [...cells.slice(0, head.length - 1), cells.slice(head.length - 1).join(' | ')] : [...cells, ...Array(head.length - cells.length).fill('')];
  });
  return { part: { type: 'table', head, rows, sides, wide: tooWide([head, ...rows], head.length) }, end: j };
}

// The parts of a paper, in order: { type: 'h', level, text }, { type: 'table', head, rows,
// sides, wide }, { type: 'rule' }, { type: 'quote', parts }, { type: 'code', text } (front
// matter, or a table too big to draw) and { type: 'md', text } for everything else.
export function paperParts(text, depth = 0, left = { cells: PAPER_CELLS, names: PAPER_NAME_CHARS }) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const parts = [];
  let buf = [], size = 0;
  const flush = () => {
    if (buf.some(l => !isBlank(l))) parts.push({ type: 'md', text: buf.join('\n').replace(/^\n+/, '').trimEnd() });
    buf = []; size = 0;
  };
  const add = line => { buf.push(line); size += line.length + 1; };
  let i = 0;
  if (depth === 0 && lines[0].trim() === '---') {
    const end = lines.findIndex((l, k) => k > 0 && l.trim() === '---');
    if (end > 1 && end <= 60 && lines.slice(1, end).every(l => /^(?:[\w-]+:|\s|#|-|$)/.test(l))) { parts.push({ type: 'code', text: lines.slice(1, end).join('\n') }); i = end + 1; }
  }
  let fence = null; // the open code block's marker
  let joins = false; // whether the line before runs on into this one
  while (i < lines.length) {
    const line = lines[i];
    const f = FENCE.exec(line);
    if (fence) {
      add(line);
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === '') fence = null;
      i++;
      continue;
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) { fence = f[1]; joins = false; add(line); i++; continue; }
    if (isBlank(line)) {
      // A long text goes to the chat's parser in pieces it takes, cut only where a new block
      // starts at the margin.
      if (size > MD_MAX_INPUT / 2 && i + 1 < lines.length && !/^\s|^$/.test(lines[i + 1]) && !ITEM.test(lines[i + 1])) flush();
      else add(line);
      joins = false; i++;
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      flush();
      const words = headingWords(line.slice(h[0].length).trim());
      if (words !== '') parts.push({ type: 'h', level: h[1].length, text: words });
      joins = false; i++;
      continue;
    }
    if (RULE.test(line)) { flush(); parts.push({ type: 'rule' }); joins = false; i++; continue; }
    const table = tableAt(lines, i, left);
    if (table) { flush(); parts.push(table.part); i = table.end; joins = false; continue; }
    if (QUOTE.test(line) && depth < MAX_QUOTES) {
      flush();
      const inner = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) inner.push(lines[i].replace(/^ {0,3}> ?/, ''));
      parts.push({ type: 'quote', parts: paperParts(inner.join('\n'), depth + 1, left) });
      joins = false;
      continue;
    }
    if (joins && !ITEM.test(line)) {
      const more = line.trimStart();
      buf[buf.length - 1] += ` ${more}`; size += more.length + 1;
    } else add(line);
    // Two spaces or a backslash at the end is a break the writer asked for.
    joins = line.trim().length >= WRAPPED && !/(?: {2}|\\)$/.test(line);
    i++;
  }
  flush();
  return parts;
}

// A Feed post's text in parts: its tables (as above), and everything between them as it was written, for
// the chat's Markdown. A post without one is one part. Nothing in a block of code is a table.
// The Feed draws all its posts at once, folded ones too, so a post may ask for far less than a paper.
export const POST_CELLS = 2000;
export const POST_NAME_CHARS = 20_000;
export function postParts(text) {
  const lines = String(text ?? '').split('\n');
  const left = { cells: POST_CELLS, names: POST_NAME_CHARS };
  const parts = [];
  let buf = [], fence = null;
  const flush = () => { if (buf.some(l => !isBlank(l))) parts.push({ type: 'md', text: buf.join('\n') }); buf = []; };
  for (let i = 0; i < lines.length;) {
    const f = FENCE.exec(lines[i]);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === '') fence = null; }
    else if (f && !(f[1][0] === '`' && f[2].includes('`'))) fence = f[1];
    const table = fence || f ? null : tableAt(lines, i, left);
    if (!table) { buf.push(lines[i++]); continue; }
    flush();
    if (table.part.type === 'table') {
      const rows = [table.part.head, ...table.part.rows].map(r => r.map(c => cellNodes(c)));
      parts.push({ ...table.part, wide: postWide(rows, table.part.head.length) });
    } else parts.push(table.part);
    i = table.end;
  }
  flush();
  return parts;
}

// A cell of a post's table. An address written out in full would be wider than the phone, so it shows its
// host alone (less a "www."), which is still where it goes. Only where it stands free, with the cell's edge or a plain
// space on either side: words stuck to a host could make it read as another one. "Name (address)", which is how a
// masked link reaches the Feed, is the name as the link with the host after it, and no hidden character in the name.
export function cellNodes(cell) {
  const nodes = parseInline(cell);
  const hostOf = n => linkTarget(n.href)?.host.replace(/^www\.(?=[^.]+\.)/, '') ?? null;
  const [name, link, end] = nodes;
  if (nodes.length === 3 && name.type === 'text' && name.text.endsWith(' (') && link.type === 'link' && !link.host && end.type === 'text' && end.text === ')') {
    const words = dropInvisible(name.text.slice(0, -2)).trim(), host = hostOf(link);
    if (words !== '' && host !== null) return [{ type: 'link', href: link.href, host, children: [{ type: 'text', text: words }] }];
  }
  const free = (n, edge) => n === undefined || (n.type === 'text' && n.text.at(edge) === ' ');
  return nodes.map((n, i) => {
    const host = n.type === 'link' ? hostOf(n) : null;
    if (host === null) return n;
    if (n.host) return { ...n, host };
    return free(nodes[i - 1], -1) && free(nodes[i + 1], 0) ? { ...n, children: [{ type: 'text', text: host }] } : n;
  });
}

// Whether a post's table is too wide for a phone, where its cells may take two lines: by the longest word
// of each column and not by its longest cell.
const POST_NARROW = 38;
const longest = nodes => Math.max(0, ...plain(nodes).split(/\s+/).map(w => w.length), ...nodes.map(n => (n.host ? n.host.length + 2 : 0)));
function postWide(rows, cols) {
  let across = 0;
  for (let c = 0; c < cols; c++) across += Math.max(3, ...rows.map(r => longest(r[c]))) + 2;
  return across > POST_NARROW;
}

// An opened paper's parts, without the heading its page already shows as the title. One that is no
// Markdown (sent-file.js, sentPaper) is one part, as it is.
export function bodyParts(paper) {
  if (paper.plain) return paper.text.trim() === '' ? [] : [{ type: 'plain', text: paper.text }];
  const parts = paperParts(paper.text);
  const at = parts.findIndex(p => p.type !== 'code');
  if (parts[at]?.type === 'h' && titleOf(parts[at].text) === paper.title) parts.splice(at, 1);
  return parts;
}
