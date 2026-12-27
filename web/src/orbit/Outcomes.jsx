import { Named } from './IdName.jsx';
import Markdown from './Markdown.jsx';
import { weekHasAnswers } from '../lib/orbit/week.js';
import { useWeek } from './useWeek.js';
import './outcomes.css';

// What Jarvis replied to an answer (src/lib/orbit/reply.js; board 0e9c1b7d), under it on its
// card and in the list below. His words may quote anything from outside, so they are drawn by
// the chat's own Markdown: no HTML, no image is fetched, and a link says where it goes. There is
// no button here but the way to the message in Chat and Copy on a code block (CodeBlock.jsx),
// whatever the words propose: a Go ahead belongs to a failure's card (Finding.jsx), which has
// the checks for it. Of a long reply only the start is here, so its last block may be half a
// command: that one has no Copy. It stands where he answers, or answers again, so a file's name in it
// stays as it is written.
const WHOLE = { cut: false }, CUT = { cut: true };
export function JarvisReply({ reply }) {
  if (!reply) return null;
  return (
    <section className="o-reply" aria-label="Jarvis's reply">
      <h3 className="o-mono o-wcard-h">{reply.title}</h3>
      {reply.text !== null && <div className="o-answer-words o-reply-words" dir="auto"><Markdown text={reply.text} className="o-md" tools={reply.cut ? CUT : WHOLE} names="items" /></div>}
      {reply.more && <p className="o-answer-note">{reply.more}</p>}
      <a className="o-btn o-answer-plain o-reply-chat" href={reply.href}>Open it in Chat</a>
    </section>
  );
}

const Turn = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
);

// "Your answers · 6 this week", last under the cards: each answer with where its question
// stands (src/lib/orbit/outcomes.js). A tap on one opens what he answered and what Jarvis
// replied, right here. `past` is null while the list is folded, else { row }, the open one's id.
// While the week's card counts the answers, the line has no number.
export function Outcomes({ view, now, past, setPast, onOpenItem, onOpenArchived }) {
  const counted = weekHasAnswers(useWeek(), now);
  if (!view) return null;
  return (
    <div className="o-past">
      <button type="button" className="o-btn o-btn-quiet o-past-open" aria-expanded={past !== null} onClick={() => setPast(past === null ? { row: null } : null)}>
        {counted ? view.bare : view.line}<Turn />
      </button>
      {past !== null && (
        <>
          <ul className="o-past-list">
            {view.rows.map(r => {
              const open = past.row === r.id;
              return (
                <li key={r.id}>
                  <button type="button" className="o-past-head" aria-expanded={open} onClick={() => setPast({ row: open ? null : r.id })}>
                    <span className="o-past-top">
                      <b dir="auto"><Named text={r.title} flat files={false} /></b>
                      <Turn />
                    </span>
                    <span className="o-past-line"><span className={`o-past-word o-past-${r.status}`}>{r.word}</span>{!open && r.said && <span className="o-past-said">You: <bdi>{r.said}</bdi></span>}</span>
                  </button>
                  {open && (
                    <div className="o-past-body">
                      <div className="o-answer-said">
                        <span className="o-answer-note">{r.when}</span>
                        {r.tap && <span className="o-mono o-answer-tap">You tapped {r.tap}</span>}
                        {r.words && <div className="o-answer-words" dir="auto">{r.words}</div>}
                      </div>
                      <JarvisReply reply={r.reply} />
                      <p className="o-answer-note">{r.note}</p>
                      {r.open && <button type="button" className="o-btn o-answer-plain" onClick={() => onOpenItem(r.item)}>Open on the board</button>}
                      {r.archived && <button type="button" className="o-btn o-answer-plain" onClick={() => onOpenArchived(r.item)}>Open in the archive</button>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {view.more && <p className="o-note">{view.more}</p>}
        </>
      )}
    </div>
  );
}
