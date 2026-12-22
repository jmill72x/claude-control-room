import { useEffect, useMemo, useRef, useState } from 'react';
import { codeView, hyphenRuns, writeClip } from '../lib/orbit/copy.js';
import './code-block.css';

// A code block in one of the lead's own messages (src/lib/orbit/copy.js; board 5f602302), in
// Chat and in his reply on a card: all of it wrapped, with Copy under its last line, so that it
// is read on the way there. The words are text nodes in the order they were sent; the mark at
// the end of a line is drawn by the stylesheet, so a copy by hand has none either.
// `tools.onResult`, in Chat only, adds Paste the result. Nothing here changes its height after
// a tap: a card's answer buttons may stand below it.
const SAID_MS = 2000;
const NOT_SAID_MS = 5000;
const draw = line => hyphenRuns(line).map((p, i) => (p.stay ? <span key={i} className="o-code-stay">{p.text}</span> : p.text));

export function CodeBlock({ block, tools }) {
  const view = useMemo(() => codeView(block, { cut: tools.cut === true }), [block, tools.cut]);
  const words = useMemo(() => (view.pieces
    ? view.pieces.map((p, i) => (p.hidden ? <mark key={i} className="o-code-hidden">{p.text}</mark> : p.text))
    : view.lines.flatMap((line, i) => (i < view.lines.length - 1 ? [<span key={i} className="o-code-line">{draw(line)}</span>, '\n'] : [<span key={i}>{draw(line)}</span>]))), [view]);
  const code = useRef(null);
  // The last tap's outcome, with the text it was about: an edit of the message ends it.
  const [tap, setTap] = useState(null);
  const said = tap !== null && tap.text === view.text ? tap : null;
  useEffect(() => {
    if (tap === null) return undefined;
    const t = setTimeout(() => setTap(null), tap.ok ? SAID_MS : NOT_SAID_MS);
    return () => clearTimeout(t);
  }, [tap]);
  const copy = async () => {
    const { text } = view;
    const ok = await writeClip(window.navigator, text);
    // Refused: the text is selected, for the device's own Copy.
    if (!ok && code.current) window.getSelection()?.selectAllChildren(code.current);
    setTap({ ok, text });
  };
  return (
    <div className="o-code">
      <pre className="o-md-pre o-code-pre"><code ref={code}>{words}</code></pre>
      {(view.why ?? view.hint) && <p className="o-code-note">{view.why ?? view.hint}</p>}
      {view.can && (
        <div className="o-code-bar">
          <button type="button" className="o-code-btn o-code-copy" aria-label={`Copy: ${view.name}`} onClick={copy}>{said === null ? 'Copy' : said.ok ? 'Copied' : 'Not copied'}</button>
          {tools.onResult && <button type="button" className="o-code-btn" aria-label={`Paste the result of: ${view.name}`} onClick={() => tools.onResult(view.text)}>Paste the result</button>}
          <span className="o-code-said" role="status">{said === null ? '' : said.ok ? 'Copied' : 'Not copied. The text is selected, so you can copy it by hand.'}</span>
        </div>
      )}
    </div>
  );
}
