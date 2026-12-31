// The two asks of Switches ("before you move them", "before you turn it on"): when one may stand open,
// what a reading that failed does to it, and what a button says meanwhile. Plain functions, checked by
// web/test/orbit-switch-ask.test.js; drawn by orbit/Switches.jsx.
import { DISCORD_ROW } from './switches.js';
import { START_ROW } from './start-switch.js';

// The choice each ask stands before.
const ASKS = new Map([[DISCORD_ROW, 'jarvisos'], [START_ROW, 'on']]);

// The ask that is drawn: the one he opened, while its row, as the server has it now, still offers the
// choice. Null otherwise, and Switches.jsx then forgets it: so it never opens later by itself.
export function openAsk(view, asking) {
  const row = asking === null ? undefined : view?.rows.find(r => r.id === asking);
  return row?.choices.some(c => c.value === ASKS.get(asking)) ? asking : null;
}

// What an ask's row says once a reading he didn't ask for has failed under it.
export const LIST_UNCHECKED = 'The list could not be checked just now, so this was closed. Nothing changed. Tap it again.';
// The ask such a reading closes, or null for none. While something is under way (`busy`) that ends the
// ask itself: a change closes it, and the reading before another ask closes or replaces it.
export const closesAsk = ({ asking, busy }) => (busy === null ? asking : null);

// Whether Face ID is asked for this ask's own change; another row's reading or change only holds its button.
export const asksFaceId = (busy, id) => ASKS.has(id) && busy === `${id}:${ASKS.get(id)}`;

// Whether he is still at a row: a part of it is on the screen, between the bar of tabs and the lower edge.
// One he has scrolled away from, or whose page is hidden (no size), is not pulled back.
export const stillAt = ({ top, bottom }, from, to) => bottom > Math.max(top, from) && top < to;
