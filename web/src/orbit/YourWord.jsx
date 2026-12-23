import { SAY_IT } from '../lib/orbit/your-word.js';
import { hiddenWords } from '../lib/orbit/answers.js';
import { openForWord } from './chatDraft.js';
import './your-word.css';

// The line at the top of Needs you (lib/orbit/your-word.js; board c7492856): what waits on the
// owner's own word. A tap goes to the first one; with nothing to go to it is text.
export function WordLine({ line, onGo }) {
  if (!line.to) return <p className={`o-wordline${line.none ? ' o-wordline-none' : ''}`}>{line.text}</p>;
  return (
    <button type="button" className="o-wordline" onClick={() => onGo(line.to)}>
      <span>{line.text}</span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
  );
}

// The end of such an ask's open card: where the OK is given, and the one button. `hidden` is how
// many characters of its words show as nothing (the server's count).
export function WordBody({ hidden }) {
  const odd = hiddenWords(hidden ?? 0);
  return (
    <div className="o-word-body">
      {odd && <p className="o-answer-note o-answer-note-bad">{odd}</p>}
      <p className="o-answer-note">{SAY_IT}</p>
      <a className="o-btn o-btn-accent" href="#chat" onClick={openForWord}>Open Chat</a>
    </div>
  );
}
