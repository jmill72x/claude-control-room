import { Component, createContext, use, useLayoutEffect, useMemo } from 'react';
import { AS_WRITTEN, AS_WRITTEN_SHORT, CARD_LOST, CARD_UNSHOWN, CARD_WRITTEN, cardWritten, lostLine, lostTap, mayWait, messageWritten, NOT_DRAWN, NOT_SENT, postWritten, SHEET_LOST, TABS, written } from '../lib/orbit/net.js';
import { noted } from './faults.js';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { ToldOf } from './Told.jsx';
import { useHeld } from './useLeaving.js';
import './net.css';

// The nets under the parts of the page (docs/readme/when-a-part-cant-be-drawn.md; board 7b0e4167): a
// part that throws, while it is drawn or in an effect after it, falls back to something plain, and
// everything around it works on. What is said and shown is lib/orbit/net.js.

// The nearest net around it: its kind, for a text that does not know what it is part of, and who
// hears that something fell.
const Around = createContext({ kind: 'words', n: null, onFall: null });

//   kind      what it holds (KINDS); without one, the kind of the net around it
//   n         a message's number, for the report (lib/orbit/broke.js); without one, the net's around it
//   tab       it holds a whole tab: what is inside is not told as the tab
//   reset     a value: another one, and the part is drawn anew
//   fallback  what stands there instead, or a function that is given `again`, which tries once more
//   onFall    hears that this one fell, or one inside it that has none of its own
export class Net extends Component {
  static contextType = Around;

  constructor(props) {
    super(props);
    this.state = { reset: props.reset, fell: false };
    this.again = () => this.setState({ fell: false });
  }

  static getDerivedStateFromError() {
    return { fell: true };
  }

  static getDerivedStateFromProps(props, state) {
    return Object.is(props.reset, state.reset) ? null : { reset: props.reset, fell: false };
  }

  componentDidCatch(error) {
    noted(this.kind(), error, this.number());
    this.fallen()?.();
  }

  kind() { return this.props.kind ?? this.context.kind; }

  number() { return this.props.n ?? this.context.n; }

  fallen() { return this.props.onFall ?? this.context.onFall; }

  render() {
    const { fallback = null, reset, tab, last = false, children } = this.props;
    if (!this.state.fell) return <Inside kind={tab ? 'words' : this.kind()} n={this.number()} onFall={this.fallen()}>{children}</Inside>;
    const there = typeof fallback === 'function' ? fallback(this.again) : fallback;
    // What stands there may fail as well: a net of its own, which has one fixed line and no more.
    return last ? there : <Net last kind={this.kind()} n={this.number()} reset={reset} fallback={<span className="o-net-line">{NOT_DRAWN}</span>}>{there}</Net>;
  }
}

function Inside({ kind, n, onFall, children }) {
  return <Around value={useMemo(() => ({ kind, n, onFall }), [kind, n, onFall])}>{children}</Around>;
}

// React's own word on an error that a net caught holds the error's message, which may quote a text,
// and the net has told it in fixed words. While developing, both.
export const onCaughtError = (error, info) => { if (import.meta.env.DEV || !(info?.errorBoundary instanceof Net)) console.error(error); };

// ---- what stands there instead ----

// What stands there comes at once where something else was, so its buttons take no tap for a moment, as
// an approval card's do. By the time alone: what watches a card's place on the screen (usePlace.js) may
// be what failed.
function Late({ onClick, ...rest }) {
  const held = useHeld('', SETTLE_MS);
  return <button type="button" {...rest} disabled={held} onClick={() => { if (!held) onClick(); }} />;
}

// It stands in the net of what fell, so it knows of what it says that Jarvis has been told (Told.jsx).
function Line() {
  const { kind, n } = use(Around);
  return <p className="o-net-line">{AS_WRITTEN}<ToldOf kind={kind} n={n} /></p>;
}

// A text on its own, and one in a line of others.
export function Written({ text, className = '' }) {
  return <div className={`o-net${className ? ` ${className}` : ''}`}><p className="o-net-text" dir="auto">{written(text)}</p><Line /></div>;
}
export const WrittenInline = ({ text }) => <>{written(text)} <span className="o-net-line">{AS_WRITTEN_SHORT}</span></>;

// A whole message, where more than its words failed: no buttons, no time. A notice is no bubble.
export function MessageWritten({ m }) {
  const { who, notice, mine, text, files, marks, unsent } = messageWritten(m);
  const id = typeof m?.id === 'string' ? m.id : undefined;
  const said = (
    <>
      <b>{who}</b>
      {text !== '' && <p className="o-net-text" dir="auto">{text}</p>}
      {files.map((name, i) => <p key={i} className="o-net-text">File: {name}</p>)}
      {marks.length > 0 && <p className="o-net-text">{marks.join(' · ')}</p>}
      {unsent && <b role="alert">{NOT_SENT}</b>}
      <Line />
    </>
  );
  if (notice) return <li data-mid={id} className="o-chat-notice">{said}</li>;
  return <li data-mid={id} className={`o-chat-row ${mine ? 'o-chat-mine' : 'o-chat-theirs'}`}><div className="o-chat-bubble">{said}</div></li>;
}

export function PostWritten({ post }) {
  const { who, title, text, cut } = postWritten(post);
  return (
    <article id={typeof post?.id === 'string' ? `o-post-${post.id}` : undefined} className="o-feed-card">
      {who !== '' && <b>{who}</b>}
      {title !== '' && <h3 className="o-feed-title">{title}</h3>}
      <p className="o-net-text" dir="auto">{text}</p>
      {cut !== null && <p className="o-chat-sub">{cut}</p>}
      <Line />
    </article>
  );
}

// ---- an approval card ----

// On the page, and so to be read: the card offers Allow only while this holds (`onShown`). Told in
// the draw itself, before it is painted, and taken back the same way.
export function useShown(onShown, as) {
  useLayoutEffect(() => {
    if (!onShown) return undefined;
    onShown(as);
    return () => onShown(null);
  }, [onShown, as]);
}

function CardWritten({ p, onShown = null }) {
  const { rows, notes } = cardWritten(p);
  useShown(onShown, 'written');
  return (
    <div className="o-net-card">
      <p className="o-chat-card-hidden">{CARD_WRITTEN}</p>
      {rows.map(r => (
        <div key={r.label} className="o-chat-card-field">
          <span className="o-chat-card-key">{r.label}</span>
          <pre className="o-mono o-chat-card-input" tabIndex={0} aria-label={r.label}>{r.text}</pre>
        </div>
      ))}
      {notes.map(n => <p key={n} className="o-chat-card-hidden">{n}</p>)}
    </div>
  );
}

// What the card asks (`children`, which tell `onShown` themselves), else all of it as it was sent, else
// a line that says it can't be shown. In the last case nobody has told `onShown`, and there is no Allow.
export function CardNet({ p, reset, onShown, children }) {
  return (
    <Net kind="approval" reset={reset} fallback={(
      <Net kind="approvaltext" fallback={<p className="o-chat-card-hidden" role="alert">{CARD_UNSHOWN}</p>}><CardWritten p={p} onShown={onShown} /></Net>
    )}>
      {children}
    </Net>
  );
}

// The card as a whole failed, its buttons' guards with it: what it asks while it may still wait, what
// became of a tap already sent, and no button that answers.
export function CardLost({ p, chat }) {
  const tap = lostTap(p);
  return (
    <section className="o-chat-card" tabIndex={-1} aria-label="A permission request">
      <p className="o-chat-card-hidden" role="alert">{lostLine(p)}</p>
      {tap !== null && <p className="o-chat-card-hidden" role="status">{tap}</p>}
      {mayWait(p) && <Net kind="approvaltext" fallback={null}><CardWritten p={p} /></Net>}
      <div className="o-net-acts">
        <Late className="o-cbtn" onClick={() => window.location.reload()}>Reload</Late>
        {p?.view !== 'open' && !p?.failed?.pending && <Late className="o-cbtn" onClick={() => chat.dismissPermission(p.requestId)}>Dismiss</Late>}
      </div>
    </section>
  );
}

// ---- a tab, a sheet ----

// `cards` are the approval cards that this tab would have had, drawn here by themselves. `broken`: what
// the tab is made of could not be worked out, which is tried again with every draw of the page.
export function TabNet({ kind, reset, cards = null, broken = false, children }) {
  const lost = again => (
    <main className={`o-wrap o-main${kind === 'stand' ? ' o-stand o-net-stand' : ''}`}>
      <Net kind="approvalcard" fallback={<p className="o-net-line" role="alert">{CARD_LOST}</p>}>{cards}</Net>
      <section className="o-panel o-crash" role="alert">
        <h2 className="o-h2 o-h2-accent">{TABS[kind]} couldn't be drawn</h2>
        <p className="o-note">Something on it is not what this page expects. The rest of JarvisOS works on.<ToldOf kind={kind} /></p>
        <div className="o-net-acts">
          {again !== null && <Late className="o-btn o-btn-solid" onClick={again}>Try again</Late>}
          <Late className="o-btn o-btn-quiet" onClick={() => window.location.reload()}>Reload the page</Late>
          {(kind === 'stand' || kind === 'desk') && <a className="o-btn o-btn-quiet" href="#overview">Go to the Overview</a>}
        </div>
      </section>
    </main>
  );
  return broken ? lost(null) : <Net tab kind={kind} reset={reset} fallback={lost}>{children}</Net>;
}

// `onClose` closes whatever was open, so that the next one starts anew.
export function SheetNet({ onClose, children }) {
  return (
    <Net kind="sheet" fallback={again => (
      <div className="o-chat o-net-sheet" role="alert">
        <span>{SHEET_LOST}<ToldOf kind="sheet" /></span>
        <Late className="o-cbtn" onClick={() => { onClose(); again(); }}>Close</Late>
      </div>
    )}>
      {children}
    </Net>
  );
}
