// A file's name where a text has it (docs/next/2026-12-25-paper-names.md): the chip. The rules are
// lib/orbit/paper-names.js, the sheet a tap opens is PaperSheet.jsx. It is an item's chip in every
// way (IdName.jsx, id-name.css): the name as it was written is its only text, so all that a copy has,
// and the title and the folder, which are outside text, are the stylesheet's to draw.
import { spokenPaper } from '../lib/orbit/paper-names.js';
import { Net } from './Net.jsx';
import { openPaper, usePaperName } from './paperNames.js';
import './id-name.css';

// `flat`: inside a button of its own (a closed card), so nothing to tap.
// One that can't be drawn is the name as it was written (Net.jsx).
export const PaperName = props => <Net kind="name" reset={props.path} fallback={props.path}><Chip {...props} /></Net>;
function Chip({ path, flat = false }) {
  const view = usePaperName(path);
  if (view === null) return path;
  const written = <span className="o-idname-n" aria-hidden="true">{path}</span>;
  if (flat) return <span className="o-idname" data-name={view.title} data-lane={view.folder}>{written}</span>;
  return (
    <span className="o-idname o-idname-tap" data-name={view.title} data-lane={view.folder} role="button" tabIndex={0} aria-haspopup="dialog" aria-label={spokenPaper(view)}
      onClick={e => { if (window.getSelection()?.isCollapsed !== false) openPaper(view, path, e.currentTarget); }}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPaper(view, path, e.currentTarget); } }}>
      {written}
    </span>
  );
}
