// Ask Jarvis on a board item, a Feed post or a file (build 19, NEXT §173): the button, what the
// message box says it is about, and the line on the message's bubble. The words and the
// addresses are lib/orbit/ask-about.js. Every title here is outside text, drawn as text.
import { useEffect, useSyncExternalStore } from 'react';
import { askAbout } from './chatDraft.js';
import { looks } from './refLooks.js';
import { cleanLook, refKey, refLine, refNote, refOn } from '../lib/orbit/ask-about.js';
import { askedAt } from '../lib/orbit/your-word.js';
import './ask-about.css';

const Bubble = () => (
  <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.4 3.5h11.2a1.9 1.9 0 0 1 1.9 1.9v6.2a1.9 1.9 0 0 1-1.9 1.9H9.2l-3.7 3v-3H4.4a1.9 1.9 0 0 1-1.9-1.9V5.4a1.9 1.9 0 0 1 1.9-1.9Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
);

// `about` is made at the tap, from what is on the screen then. `short` is the one on a Feed
// post, which has a line of its own things already.
export function AskButton({ about, className, short = false, name = 'Ask Jarvis' }) {
  return (
    <button type="button" className={`${className} o-askjarvis`} aria-label={short ? name : undefined} onClick={() => askAbout(about)}>
      <Bubble />{short ? 'Ask' : 'Ask Jarvis'}
    </button>
  );
}

// Over the message box, with a cross to drop it.
export function AboutStrip({ about, onDrop }) {
  return (
    <div className="o-ask-strip" role="group" aria-label="What this message is about">
      <span className="o-ask-strip-words">
        <span className="o-ask-strip-top"><span className="o-chat-quote-who">About</span> <bdi className="o-ask-title">{about.title}</bdi></span>
        <span className="o-ask-note">{refNote(about)}</span>
      </span>
      <button type="button" className="o-chat-iconbtn" aria-label="Send it without this" onClick={onDrop}>×</button>
    </div>
  );
}

// Over the message box, for a message that came back without its thing (chat-draft.js, backInBox).
export function WasStrip({ was, now }) {
  return (
    <div className="o-ask-strip o-ask-was" role="group" aria-label="What this message was about">
      <span className="o-ask-strip-words">
        <span className="o-ask-strip-top"><span className="o-chat-quote-who">Was about</span> <bdi className="o-ask-title">{was.title || 'something'}</bdi></span>
        <span className="o-ask-note">{Number.isFinite(was.at) ? `Written ${askedAt(new Date(was.at).toISOString(), now)}. ` : ''}Jarvis won&apos;t be told what it was about.</span>
      </span>
    </div>
  );
}

// On the bubble, over the words: what it was about, and a tap opens it again while it is there.
export function AboutLine({ m, nameOf }) {
  const r = refOn(m);
  const key = r === null ? null : refKey(r);
  const body = useSyncExternalStore(looks.subscribe, () => looks.get(key), () => null);
  // Before that the bubble knows its title from the tap. A thing to try has it from the page's list.
  const stored = Number.isInteger(m.seq) && r?.type !== 'try';
  useEffect(() => { if (key !== null && stored) looks.ask(key); }, [key, stored]);
  if (r === null) return null;
  const line = refLine(r, cleanLook(body, r), nameOf);
  const words = (
    <>
      <span className="o-chat-quote-who">{line.label}</span>
      {line.title !== null ? <bdi className="o-ask-title">{line.title}</bdi> : <span className="o-ask-title">{line.say}</span>}
    </>
  );
  return line.hash === null ? <span className="o-ask-line">{words}</span> : <a className="o-ask-line o-ask-line-link" href={line.hash}>{words}</a>;
}
