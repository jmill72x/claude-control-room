// Under the live runs on the Now tab: the builds running, why no other starts, where the
// session is heading, and what comes next (board 93133dbf; the logic is in src/lib/orbit/up-next.js). A title opens its
// board item. Nothing here starts, stops or reorders anything. Over it all, the line that a tap is
// coming (Coming.jsx), when one is.
import { upNextView } from '../lib/orbit/up-next.js';
import { Coming } from './Coming.jsx';
import { SessionRing, ringOf } from './Filled.jsx';
import './up-next.css';

export function UpNext({ payload, answer, board, roster, now, onOpenItem }) {
  const v = upNextView({ payload, answer, board, roster, now });
  const coming = <Coming payload={payload} now={now} />;
  // The session's ring, with where it is heading beside it. A limit that can't be read is said above.
  const read = ringOf({ payload, answer, now });
  const ring = read?.state === 'unread' && v.why ? null : read;
  if (!v.count && !v.why && !v.heading && !ring && !v.none && v.items.length === 0) return coming;
  return (
    <div className="o-upnext">
      {coming}
      {(v.count || v.why) && <p className="o-upnext-now">{v.count && <b>{v.count}</b>}{v.count && v.why && ' '}{v.why && <span className={v.tone === 'warn' ? 'o-upnext-stop' : undefined}>{v.why}</span>}</p>}
      {ring ? <SessionRing ring={ring}>{v.heading}</SessionRing> : v.heading && <p className="o-upnext-now">{v.heading}</p>}
      {v.limits && <p className="o-upnext-sub">{v.limits}</p>}
      {v.items.length > 0 && (
        <>
          <h3 className="o-upnext-h">Next</h3>
          <ol className="o-upnext-list">
            {v.items.map(i => (
              <li key={i.id}>
                <button type="button" className="o-upnext-open" onClick={() => onOpenItem(i.id)}>
                  <span className="o-upnext-name">{i.name}</span>
                  {i.waits && <span className="o-upnext-waits">waits on you</span>}
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      {v.none && <p className="o-upnext-sub">{v.none}</p>}
      {v.note && <p className="o-upnext-sub">{v.note}</p>}
    </div>
  );
}
