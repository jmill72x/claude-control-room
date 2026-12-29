import { useId, useLayoutEffect } from 'react';
import { agentsRed, lineWords, scheduleRed, tryNew } from '../lib/orbit/unopened.js';
import { okWaits } from '../lib/orbit/live.js';
import { comingView } from '../lib/orbit/coming.js';
import { readyView } from '../lib/orbit/ready.js';
import { upNextView } from '../lib/orbit/up-next.js';
import { bringOut } from './useUnopened.js';
import { useComing } from './useComing.js';
import { useReady } from './useReady.js';
import { usePlace } from './usePlace.js';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { Net } from './Net.jsx';
import './unopened.css';

// The panels he has not opened in two weeks (lib/orbit/unopened.js; docs/readme/a-shorter-overview.md): one
// line at the end of the Overview, and under it the panels themselves while it is open on this device.
// While it is folded, a panel with something red or new on it comes out: each watch below draws nothing.

function useOut(key, red) {
  // Before the paint, so that a panel that is red already is never seen to go.
  useLayoutEffect(() => { if (red) bringOut(key); }, [key, red]);
  return null;
}
const TryWatch = ({ trying, since }) => useOut('tryonce', tryNew(trying, since));
const ScheduleWatch = ({ payload, now }) => useOut('schedule', scheduleRed({ crons: payload?.crons, jobs: payload?.config?.data?.jobs ?? {}, loops: payload?.loops, now }));
// The Agents card reads two things of its own, which it can't while it is folded.
function AgentsWatch({ payload, now, roster, board, answer }) {
  const coming = useComing((payload?.approvalWaits ?? []).map(w => w?.key).join(' ')).state;
  const ready = useReady().state;
  return useOut('agents', agentsRed({ sessions: payload?.sessions, waits: okWaits(payload), next: upNextView({ payload, answer, board, roster, now }), coming, comingLine: comingView(coming, now), ready, list: readyView(ready, board, now) }));
}

// A panel that comes out stands above the line and moves it, so the line takes no tap for its first second
// in a new place.
// `fold` is useUnopened's; `panels` each folded panel, drawn; `see` what the watches look at.
export function Unopened({ fold, panels, see }) {
  const id = useId();
  const place = usePlace(SETTLE_MS);
  const { keys, since, open, toggle } = fold;
  if (keys.length === 0) return null;
  const all = keys.map(k => panels[k]);
  return (
    <Net kind="strip" fallback={<>{all}</>}>
      {!open && keys.includes('tryonce') && <TryWatch trying={see.trying} since={since} />}
      {!open && keys.includes('schedule') && <ScheduleWatch {...see} />}
      {!open && keys.includes('agents') && <AgentsWatch {...see} />}
      <button type="button" ref={place.row} className="o-fold-toggle o-unopened" aria-expanded={open} aria-controls={id} aria-disabled={place.held || undefined} onClick={() => { if (place.free()) toggle(); }}>
        <svg className={open ? 'o-turned' : undefined} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        <span>{lineWords({ since, keys }, open)}</span>
      </button>
      <div id={id} hidden={!open} className="o-unopened-panels">{open && all}</div>
    </Net>
  );
}
