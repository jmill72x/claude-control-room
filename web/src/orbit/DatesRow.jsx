import { useCallback, useEffect, useRef, useState } from 'react';
import { ABOUT, CARE, COPIED, DATES_PATH, datesView, NOT_COPIED, SEEN, TITLE } from '../lib/orbit/dates.js';
import { writeClip } from '../lib/orbit/copy.js';
import { kind } from './deviceCheck.js';
import './dates-row.css';

// "Your dates in Calendar", in Chat's settings (lib/orbit/dates.js; docs/readme/your-dates-in-calendar.md):
// the address of his dates, to copy into the Calendar app. The page asks the address first, so
// that he is never handed one that a server from before it does not have. Nothing here changes a setting,
// and whether the calendar was added is not known.
const TIMEOUT_MS = 10_000;

export function DatesRow() {
  const [status, setStatus] = useState(null);
  const [said, setSaid] = useState(null);
  const address = useRef(null);
  const look = useCallback(() => fetch(DATES_PATH, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) }).then(r => { r.body?.cancel().catch(() => {}); return r.status; }, () => 0).then(setStatus), []);
  useEffect(() => { look(); }, [look]);

  const view = datesView({ status, kind, origin: window.location.origin });
  const copy = async () => {
    const ok = await writeClip(window.navigator, view.address);
    if (!ok && address.current) window.getSelection()?.selectAllChildren(address.current);
    setSaid(ok ? COPIED : NOT_COPIED);
  };
  return (
    <section className="o-dates" aria-labelledby="o-dates-title">
      <h3 id="o-dates-title" className="o-chat-label">{TITLE}</h3>
      <p className="o-chat-sub">{ABOUT}</p>
      {view.state === 'asking' && <p className="o-chat-sub">Checking…</p>}
      {view.state === 'none' && (
        <>
          <p className="o-dates-line" role="status">{view.line}</p>
          {view.again && <div className="o-dates-row"><button type="button" className="o-cbtn" onClick={() => { setStatus(null); look(); }}>Look again</button></div>}
        </>
      )}
      {view.state === 'ready' && (
        <>
          <code ref={address} className="o-mono o-dates-address" translate="no">{view.address}</code>
          <div className="o-dates-row">
            <button type="button" className="o-cbtn o-cbtn-primary" onClick={copy}>Copy the address</button>
            <span className="o-chat-sub" role="status">{said}</span>
          </div>
          <p className="o-dates-line">{view.how}</p>
          <p className="o-dates-line">{SEEN}</p>
          <p className="o-chat-sub">{CARE}</p>
        </>
      )}
    </section>
  );
}
