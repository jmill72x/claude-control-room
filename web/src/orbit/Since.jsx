import { sinceView } from '../lib/orbit/since.js';
import { Strip } from './Strip.jsx';

// Since you were last here (board f2de89a1): Close puts it away for good.
export function Since({ state, now, roster, onGo }) {
  const view = state.from === null ? null : sinceView({ ...state, now, roster });
  return view && <Strip label="Since you were last here" view={view} onGo={onGo} onClose={state.close} onAgain={view.unchecked ? state.again : null} />;
}
