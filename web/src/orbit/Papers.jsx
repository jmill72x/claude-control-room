// The Feed tab's Files (board 7584596d): the agents' plans, reports and notes, newest first,
// each opened in the page with one tap and closed with one back to the same place in the list.
// A paper's text is data: headings, tables and quotes are drawn here from text (papers.js),
// the rest by the chat's Markdown component. Nothing here sets HTML, and nothing a paper names
// is fetched. A board item's number in it shows as the item's name (IdName.jsx): in its words, headings and
// tables, as in Chat, and in its title with nothing to tap.
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import Markdown, { Inline } from './Markdown.jsx';
import { Named } from './IdName.jsx';
import { numbersIn, withNumbers } from '../lib/orbit/id-names.js';
import { parseInline } from '../lib/orbit/markdown.js';
import { ago } from '../lib/orbit/page.js';
import { papersView, bodyParts, closedWords, hiddenWords } from '../lib/orbit/papers.js';
import { usePaper } from './usePapers.js';
import { askFile } from '../lib/orbit/ask-about.js';
import { AskButton } from './AskAbout.jsx';

// Posts | Files, at the top of the tab: only where there are files to show.
export function FeedSwitch({ files, papers }) {
  if (!files && (papers.phase === 'off' || (papers.phase !== 'ok' && papers.papers.length === 0))) return null;
  return (
    <nav className="o-feed-switch" aria-label="Posts or files">
      <a href="#feed" aria-current={files ? undefined : 'page'}>Posts</a>
      <a href="#feed/files" aria-current={files ? 'page' : undefined}>Files</a>
    </nav>
  );
}

// The open file's numbers, all of them once, so that the server is asked about the first few of a file and
// not of each paragraph (id-names.js, LOOKS_MAX); and whether its names have nothing to tap. `read` is how a
// cell is read, where it isn't as any line (Feed.jsx).
export const Names = createContext({ all: [], flat: false });
function Words({ text }) {
  const { all, flat, read = parseInline } = useContext(Names);
  return <Inline nodes={withNumbers({ children: [{ type: 'p', children: read(text) }] }).children[0].children} all={all} flat={flat} />;
}
function Prose({ text }) {
  const { all, flat } = useContext(Names);
  return <Markdown text={text} className="o-md o-paper-md" names="items" all={all} flat={flat} />;
}

// On a phone a wide table's rows become cards (orbit.css), each cell with its column's name.
// The roles are said again because a table that is not displayed as one loses them.
export function Table({ part }) {
  const { head, rows, sides, wide } = part;
  return (
    <div className="o-tblbox" tabIndex={0} role="group" aria-label="Table">
      <table className={`o-tbl${wide ? ' o-tbl-wide' : ''}`} role="table">
        <thead role="rowgroup"><tr role="row">{head.map((c, k) => <th key={k} role="columnheader" scope="col" className={`o-tbl-${sides[k]}`}><Words text={c} /></th>)}</tr></thead>
        <tbody role="rowgroup">
          {rows.map((r, i) => (
            <tr key={i} role="row">
              {r.map((c, k) => (
                <td key={k} role="cell" className={`o-tbl-${sides[k]}${c === '' ? ' o-tbl-none' : ''}`}>
                  {wide && k > 0 && head[k] !== '' && <span className="o-tbl-name" aria-hidden="true"><Words text={head[k]} /></span>}
                  <span className="o-tbl-cell"><Words text={c} /></span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Parts({ parts }) {
  return parts.map((p, i) => {
    switch (p.type) {
      case 'h': { const H = `h${Math.min(p.level + 1, 6)}`; return <H key={i} className={`o-paper-h o-paper-h${Math.min(p.level, 4)}`}><Words text={p.text} /></H>; }
      case 'table': return <Table key={i} part={p} />;
      case 'rule': return <hr key={i} className="o-paper-rule" />;
      case 'quote': return <blockquote key={i} className="o-paper-quote"><Parts parts={p.parts} /></blockquote>;
      case 'code': return <pre key={i} className="o-md-pre o-paper-front"><code>{p.text}</code></pre>;
      case 'plain': return <pre key={i} className="o-paper-plain">{p.text}</pre>;
      default: return <Prose key={i} text={p.text} />;
    }
  });
}

// The page's clock ticks every few seconds; a long paper is drawn once.
const Body = memo(function Body({ paper, flat }) {
  const parts = useMemo(() => bodyParts(paper), [paper]);
  const all = useMemo(() => [...new Set(numbersIn(paper.text).map(n => n.short))], [paper]);
  const said = useMemo(() => ({ all, flat }), [all, flat]);
  if (parts.length === 0) return <p className="o-feed-empty">This file is empty.</p>;
  return <Names.Provider value={said}><Parts parts={parts} /></Names.Provider>;
});

// A file's title, its name and its text, or why there is none: here, and in the sheet a name opens
// (PaperSheet.jsx). `paper`, `problem` and `retry` are usePaper's, `known` is the list's word on it
// (or null) until the file is here, and `title` is a ref to its heading. `written` is its name as the
// text he tapped it in has it, where that is another (or null). `flat`: its names have nothing to tap, in
// the sheet, which lies over the page itself.
export function PaperText({ known, paper, problem, retry, title, titleId, written = null, flat = false }) {
  const p = paper ?? known;
  return (
    <>
      <h2 className="o-paper-title" id={titleId} tabIndex={-1} ref={title}><Named text={p?.title ?? 'File'} flat files={false} /></h2>
      {p?.name && <p className="o-paper-name">{p.name}</p>}
      {written !== null && <p className="o-paper-name">Written as {written}</p>}
      {hiddenWords(paper) && <p className="o-paper-hidden">{hiddenWords(paper)}</p>}
      {paper?.note && <p className="o-paper-hidden">{paper.note}</p>}
      {problem !== null && (
        <div className="o-paper-problem" role="alert">
          <p>Couldn't open it. {problem}</p>
          <button type="button" className="o-cbtn" onClick={retry}>Try again</button>
        </div>
      )}
      {problem === null && !paper && <p className="o-feed-empty" role="status">Opening…</p>}
      {paper && (paper.text === null ? <p className="o-feed-empty">{closedWords(paper.state)}</p> : <Body paper={paper} flat={flat} />)}
      {/* Again where what is shown ends: it is not the file's end. */}
      {paper?.note && <p className="o-paper-hidden o-paper-cut">{paper.note}</p>}
    </>
  );
}

function Paper({ id, known, now, onBack, onResults }) {
  const { paper, problem, retry } = usePaper(id);
  const top = useRef(null);
  const title = useRef(null);
  // Opens at its top, under the pinned tabs, with the title read out.
  useLayoutEffect(() => { top.current?.scrollIntoView({ block: 'start' }); title.current?.focus({ preventScroll: true }); }, [id]);
  const p = paper ?? known;
  // Ask Jarvis (AskAbout.jsx): only on a file whose text is here, so never on a withheld one.
  const ask = paper ? askFile(paper) : null;
  return (
    <article className="o-feed-wrap o-paper" ref={top} aria-label={p?.title ?? 'File'}>
      <div className="o-paper-bar">
        {/* A file Find opened goes back to Find's results. */}
        <button type="button" className="o-cbtn o-cbtn-small" onClick={onResults ?? onBack}><span aria-hidden="true">‹</span> {onResults ? 'Results' : 'Files'}</button>
        {p && <span className="o-chat-sub">{p.folder} · {ago(now - p.at)}</span>}
        {ask && <AskButton about={ask} className="o-cbtn o-cbtn-small" />}
      </div>
      <PaperText known={known} paper={paper} problem={problem} retry={retry} title={title} />
      {/* Again at the end: a long file is read down to here. */}
      {ask && <AskButton about={ask} className="o-cbtn o-cbtn-small o-ask-end" />}
    </article>
  );
}

function List({ papers, now, folder, setFolder, onOpen }) {
  const view = papersView(papers, { folder, now });
  return (
    <div className="o-feed-wrap">
      <div className="o-feed-bar">
        <h2 className="o-chat-h2">Files</h2>
        <span className="o-chat-sub" role="status">{papers.phase === 'error' ? `Not updated: ${papers.problem}` : ''}</span>
        <FeedSwitch files papers={papers} />
      </div>
      {view.filters.length > 2 && (
        <div className="o-feed-filters" role="group" aria-label="Show files from">
          {view.filters.map(f => (
            <button key={f.key ?? '*'} type="button" className="o-feed-filter" aria-pressed={view.picked === f.key} onClick={() => setFolder(f.key)}>
              {f.name} <span className="o-feed-count">{f.count}</span>
            </button>
          ))}
        </div>
      )}
      {view.rows.length === 0 && <p className="o-feed-empty">No files to show.</p>}
      {view.rows.length > 0 && (
        <ol className="o-feed-list o-paper-list" aria-label="Files, newest first">
          {view.rows.map(r => (
            <li key={r.id}>
              {r.note
                ? <div className="o-paper-row o-paper-shut"><RowWords r={r} /></div>
                : <a className="o-paper-row" id={`o-paper-${r.id}`} href={`#feed/files/${r.id}`} onClick={() => onOpen(r.id)}><RowWords r={r} /></a>}
            </li>
          ))}
        </ol>
      )}
      {view.notes.map(n => <p key={n} className="o-chat-sub">{n}</p>)}
    </div>
  );
}
// (Names of what is on the board alone: a list of many files asks the server about none.)
const NONE = [];
const RowWords = ({ r }) => (
  <>
    <span className="o-paper-row-title"><Named text={r.title} flat files={false} all={NONE} /></span>
    <span className="o-paper-row-sub">{r.folder} · {r.age}</span>
    {r.note && <span className="o-paper-row-note">{r.note}</span>}
  </>
);

// `id` is the open paper's, from the address, or null for the list. `folder` is the picked one,
// kept by the page so it lasts across the tabs.
export function Papers({ papers, id, now, folder, setFolder, onResults = null }) {
  // Where the list was when a paper was opened from it, and which.
  const from = useRef(null);
  const listing = id === null;
  useLayoutEffect(() => {
    if (!listing || !from.current) return;
    const { y, row } = from.current;
    from.current = null;
    document.getElementById(`o-paper-${row}`)?.focus({ preventScroll: true });
    window.scrollTo(0, y);
  }, [listing]);
  useEffect(() => { if (id !== null) document.title = 'File · JarvisOS'; return () => { document.title = 'Feed · JarvisOS'; }; }, [id]);

  if (id !== null) {
    const back = () => {
      // Opened from the list: back through the history, so the system's own Back agrees.
      if (from.current) window.history.back();
      else window.location.hash = '#feed/files';
    };
    return <div className="o-chat o-feed"><Paper key={id} id={id} known={papers.papers.find(p => p.id === id) ?? null} now={now} onBack={back} onResults={onResults} /></div>;
  }
  if (papers.phase === 'loading') return <div className="o-wrap o-chat o-chat-note" role="status">Loading the files…</div>;
  if (papers.phase === 'unpaired') {
    return (
      <div className="o-wrap o-chat o-chat-note">
        <p>The files open on a paired device. Pair this one in the Chat tab, then come back.</p>
        <a className="o-cbtn" href="#chat">Go to Chat</a>
      </div>
    );
  }
  if (papers.phase === 'forbidden') return <div className="o-wrap o-chat o-chat-note">The files are readable only as the owner, through the tailnet.</div>;
  if (papers.phase === 'off') {
    return (
      <div className="o-wrap o-chat o-chat-note">
        <p>No folders are set up to show here.</p>
        <a className="o-cbtn" href="#feed">Go to Posts</a>
      </div>
    );
  }
  if (papers.phase === 'error' && papers.papers.length === 0) {
    return (
      <div className="o-wrap o-chat o-chat-note">
        <p>Couldn't load the files: {papers.problem}.</p>
        <button type="button" className="o-cbtn" onClick={papers.reload}>Try again</button>
      </div>
    );
  }
  return <div className="o-chat o-feed"><List papers={papers} now={now} folder={folder} setFolder={setFolder} onOpen={row => { from.current = { y: window.scrollY, row }; }} /></div>;
}
