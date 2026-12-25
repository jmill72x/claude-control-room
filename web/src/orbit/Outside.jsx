// "Outside the setup" ("single pane" build 53): a project's own words, under its chip in the row of
// desks (ChipSays) and in full on its desk (OutsidePart). They are another program's: text alone,
// never a link, never markup, so each one is a plain child of its paragraph. What they say and
// which button a line has is lib/orbit/outside.js.
import { useState } from 'react';
import { chipWords, lineButton } from '../lib/orbit/outside.js';
import { wantBox } from './chatBox.js';
import { outBox } from './chatDraft.js';
import { proven } from './proven.js';
import './outside.css';

export function ChipSays({ groups }) {
  const says = chipWords(groups);
  if (says === null) return null;
  return (
    <div className="o-says">
      <p className={says.silent ? 'o-says-old' : undefined} dir="auto">{says.text}</p>
      {says.note && <p className="o-says-old">{says.note}</p>}
    </div>
  );
}

// "Tell Fern": the message box with the start of a message in it. It sends nothing, and a box with
// words of his own in it is left as it is.
function Tell({ words, put }) {
  const [full, setFull] = useState(false);
  const toChat = () => { wantBox(); window.location.hash = '#chat'; };
  return (
    <>
      <button type="button" className="o-btn" onClick={() => { if (outBox.put(put)) { proven('outside'); toChat(); } else setFull(true); }}>{words}</button>
      {full && (
        <div className="o-desk-full" role="alert">
          <p>The message box has words of yours in it, so nothing was put there.</p>
          <button type="button" className="o-btn o-btn-quiet" onClick={toChat}>Open Chat</button>
        </div>
      )}
    </>
  );
}

export function OutsidePart({ groups, owner, posts, roster }) {
  if (groups.length === 0) return null;
  return (
    <section className="o-panel o-desk-part" aria-labelledby="o-desk-says">
      <h3 id="o-desk-says" className="o-h2 o-h2-day">In its own words</h3>
      {groups.map(g => (
        <div key={g.key} className="o-says-group">
          {groups.length > 1 && !g.silent && <h4 dir="auto">{g.area}</h4>}
          {g.lines.map((line, i) => {
            const button = lineButton(line, { area: g.area, owner, posts, roster });
            return (
              <div key={i} className="o-says-line">
                <p className={g.silent ? 'o-says-old' : undefined} dir="auto">{line.text}</p>
                {button?.kind === 'link' && <a className="o-btn" href={button.href} target="_blank" rel="noopener noreferrer" onClick={() => proven('outside')}>{button.words}<span aria-hidden="true"> ↗</span></a>}
                {button?.kind === 'chat' && <Tell words={button.words} put={button.put} />}
              </div>
            );
          })}
          {g.note && <p className="o-says-old">{g.note}</p>}
        </div>
      ))}
    </section>
  );
}
