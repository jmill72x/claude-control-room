// A chat message's Markdown as React elements (the parser is src/lib/orbit/markdown.js).
// Only elements built here reach the page: text goes in as text children, which React
// escapes, and the one attribute taken from a message is a link's href, which the
// parser has already passed through safeHref. No dangerouslySetInnerHTML anywhere.
import { useMemo } from 'react';
import { parseMarkdown } from '../lib/orbit/markdown.js';
import { numbersOf, withNumbers } from '../lib/orbit/id-names.js';
import { withPapers } from '../lib/orbit/paper-names.js';
import { withPlaces } from '../lib/orbit/go-there.js';
import { CodeBlock } from './CodeBlock.jsx';
import { GoThere } from './GoThere.jsx';
import { IdName } from './IdName.jsx';
import { Net, Written } from './Net.jsx';
import { PaperName } from './PaperName.jsx';
import { strands } from './useHand.js';

// `all`: every item number of the text, where they are shown by name (IdName.jsx). `onGo` opens a place (GoThere.jsx).
// `flat`: an item's name has nothing to tap.
export function Inline({ nodes, all, onGo, flat = false }) {
  return nodes.map((n, i) => {
    switch (n.type) {
      case 'text': return n.text;
      case 'strong': return <strong key={i}><Inline nodes={n.children} all={all} onGo={onGo} flat={flat} /></strong>;
      case 'em': return <em key={i}><Inline nodes={n.children} all={all} onGo={onGo} flat={flat} /></em>;
      case 'id': return <IdName key={i} short={n.text} all={all} flat={flat} />;
      case 'paper': return <PaperName key={i} path={n.text} />;
      case 'go': return <GoThere key={i} text={n.text} onGo={onGo} />;
      case 'codespan': return <code key={i} className="o-md-code">{n.text}</code>;
      // The destination's host follows a written label, muted, so the label can't
      // pass for another place ("the board (evil.example)"). One to this page's own address
      // is only text where it might take the page away (lib/orbit/sent-file.js, ownLink).
      case 'link': {
        const words = <><Inline nodes={n.children} />{n.host && <span className="o-md-host"> ({n.host})</span>}</>;
        return strands(n.href) ? <span key={i}>{words}</span> : <a key={i} href={n.href} target="_blank" rel="noopener noreferrer">{words}</a>;
      }
      default: return null;
    }
  });
}

// `tools` is given for the lead's own words alone: his code blocks then wrap and have Copy
// (CodeBlock.jsx). Everything else that is drawn here (a file, a post, a routine's message, the
// owner's own) is given none, and its code is only code. `tools.onGo`, in Chat alone, makes a place's
// word a button (lib/orbit/go-there.js).
function Blocks({ blocks, tools, all, flat }) {
  return blocks.map((b, i) => {
    switch (b.type) {
      case 'p': return <p key={i} className="o-md-p"><Inline nodes={b.children} all={all} onGo={tools?.onGo} flat={flat} /></p>;
      case 'h': return <p key={i} className="o-md-p o-md-h"><strong><Inline nodes={b.children} all={all} onGo={tools?.onGo} flat={flat} /></strong></p>;
      case 'code': return tools ? <CodeBlock key={i} block={b} tools={tools} /> : <pre key={i} className="o-md-pre"><code>{b.text}</code></pre>;
      case 'ul': return <ul key={i} className="o-md-list">{b.items.map((item, k) => <li key={k}><Blocks blocks={item} tools={tools} all={all} flat={flat} /></li>)}</ul>;
      case 'ol': return <ol key={i} className="o-md-list" start={b.start}>{b.items.map((item, k) => <li key={k} value={b.numbers?.[k]}><Blocks blocks={item} tools={tools} all={all} flat={flat} /></li>)}</ol>;
      default: return null;
    }
  });
}

// `names`: a board item's number shows as the item's name (lib/orbit/id-names.js), and the name of a
// listed file as the file's title (paper-names.js): in Chat, in a Feed post and on a card.
// 'items': the items' names alone, in a text he decides from and in a file (Papers.jsx): a file's name stays as
// it is written there. `all` when the text is a part of a longer one: the numbers of all of it. `flat` as above.
// A text that can't be drawn shows as it was written, all of it (Net.jsx).
export default function Markdown(props) {
  return <Net reset={props.text} fallback={<Written text={props.text} className={props.className} />}><Drawn {...props} /></Net>;
}
function Drawn({ text, className, tools = null, names = false, all: given = null, flat = false }) {
  const goes = Boolean(tools?.onGo);
  const tree = useMemo(() => {
    const read = goes ? withPlaces(parseMarkdown(text)) : parseMarkdown(text);
    return names === 'items' ? withNumbers(read) : names ? withPapers(withNumbers(read)) : read;
  }, [text, names, goes]);
  const own = useMemo(() => (names ? numbersOf(tree) : null), [tree, names]);
  const all = given ?? own;
  return <div className={className}><Blocks blocks={tree.children} tools={tools} all={all} flat={flat} /></div>;
}
