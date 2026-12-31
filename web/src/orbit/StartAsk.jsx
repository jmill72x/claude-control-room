import { BACK_COMMAND, BACK_ON, startAsk } from '../lib/orbit/start-switch.js';
import { CommandLine } from './Recover.jsx';

// Under the row while it is on: the way back without this page, to be copied while there is one.
export function StartBack() {
  return (
    <div className="o-switches-back">
      <p className="o-chat-sub">{BACK_ON}</p>
      <CommandLine command={BACK_COMMAND} />
    </div>
  );
}

// Before "Start Jarvis without Discord" is turned on: what changes, what he can lose, what is not ready,
// and both ways back, the one in a terminal too, since the page may be what is down. All of it before
// Face ID; `onGo` asks for that, with what this showed. `held`: what it shows has just changed.
// `busy`: something is under way in Switches, and `faceId` that it is this change's own Face ID.
export function StartAsk({ start, busy, faceId = false, held = false, onGo, onNot }) {
  const ask = startAsk(start);
  return (
    <div className="o-switches-ask" role="group" aria-label="Before you turn it on">
      <p className="o-switches-line">{ask.changes}</p>
      <p className="o-switches-line o-switches-lose">{ask.lose}</p>
      {ask.notReady.length > 0 && <ul className="o-switches-not">{ask.notReady.map(line => <li key={line}>{line}</li>)}</ul>}
      <p className="o-chat-sub">{ask.ready}</p>
      <p className="o-switches-line">{ask.back}</p>
      <CommandLine command={BACK_COMMAND} />
      <div className="o-switches-row">
        <button type="button" className="o-cbtn o-cbtn-deny" disabled={busy || held} onClick={() => onGo(ask.knowing)}>{faceId ? 'Waiting for Face ID…' : ask.go}</button>
        <button type="button" className="o-cbtn" disabled={busy} onClick={onNot}>Not now</button>
      </div>
    </div>
  );
}
