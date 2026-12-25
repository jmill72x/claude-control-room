import { LINES_LOST } from '../lib/orbit/net.js';
import './card-line.css';

// What an approval card is, in three short lines above its command (NEXT §187;
// src/lib/orbit/card-line.js makes them): who asks and what for, whether it only reads,
// and what happens if it is left. A mark only: the buttons below are what they were.
// The asker's words are a text node, in quotes, so they read as a claim.
// `LOST_LINES` are the lines of a card whose own could not be made: that is said, not left out.
export const LOST_LINES = Object.freeze({ lost: true });
export function CardLines({ lines }) {
  if (!lines) return null;
  if (lines.lost) return <p className="o-chat-card-hidden">{LINES_LOST}</p>;
  return (
    <dl className="o-cline" aria-label="What this card is">
      <div className="o-cline-row">
        <dt>For</dt>
        <dd>{lines.for.who}{lines.for.text !== null ? <>: <span className="o-cline-said">"{lines.for.text}"</span></> : ', with no words for it'}</dd>
      </div>
      <div className={`o-cline-row o-cline-${lines.kind.key}`}>
        <dt>Kind</dt>
        <dd className="o-cline-kind">{lines.kind.words}</dd>
      </div>
      <div className="o-cline-row">
        <dt>If you leave it</dt>
        <dd>{lines.leave}</dd>
      </div>
    </dl>
  );
}
