import { beforeBedView } from '../lib/orbit/before-bed.js';
import { Strip } from './Strip.jsx';

// Before bed (lib/orbit/before-bed.js): Close puts it away for the night on this device, unless
// another approval card comes. `state` is useBeforeBed's, `since` when the page last came back.
export const bedLine = ({ bed, state, since, ...page }) => beforeBedView({ ...page, bed, back: Math.max(since, state.openedAt), mine: state.mine, mark: state.mark });
export function BeforeBed({ onGo, ...page }) {
  const { state } = page;
  const view = bedLine(page);
  // The day's cards by kind stand under the rows, where the strip has its closing line (`at`).
  return view && <Strip label="Before bed" view={{ ...view, at: [view.count, view.night].filter(Boolean).join(' ') || null }} onGo={onGo} onClose={() => state.close(view.cards)} />;
}
