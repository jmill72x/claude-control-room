import { beforeBedView } from '../lib/orbit/before-bed.js';
import { Strip } from './Strip.jsx';

// Before bed (lib/orbit/before-bed.js): Close puts it away for the night on this device, unless
// another approval card comes. `state` is useBeforeBed's, `since` when the page last came back.
export function BeforeBed({ bed, state, since, onGo, ...page }) {
  const view = beforeBedView({ ...page, bed, back: Math.max(since, state.openedAt), mine: state.mine, mark: state.mark });
  return view && <Strip label="Before bed" view={view} onGo={onGo} onClose={() => state.close(view.cards)} />;
}
