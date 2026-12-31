// What a push says when the lead's message has answer buttons (single-pane build 102; docs/next/2026-12-29-the-lock-screen-says-he-asks.md):
// "Asks you: three choices wait in Chat" in place of "New message". One of five fixed lines by how many
// choices there are, and nothing of the message: no word of it, no letter, no step it names. When the message is
// the list of builds that are ready to land, the push says that instead (lib/landing-push.mjs).
//
// The words follow what the page would draw under the thread as the push is made (web/src/lib/orbit/chat-choices.js,
// choicesUnder): the newest thing said is the lead's, no routine's, it lists choices by the one rule for that
// (choice-rule.mjs), and the buttons are on in Switches. Anything else, a doubt or a fault among them, is null,
// and the push says "New message". An open approval card counts for nothing here: the buttons come back once it
// is answered, and the choices wait meanwhile.
//
// THE WAY BACK: ASKS_ON = false, and restart the server. Every chat push then says "New message", at most one a minute
// (but for a landing list's, which has a switch of its own).
import { newestSaid } from './chat-choices.mjs';
import { choicesOf } from './choice-rule.mjs';
import { landingPush } from './landing-push.mjs';

export const ASKS_ON = true;
const COUNTS = ['two', 'three', 'four', 'five', 'six'];
export const ASK_BODIES = Object.freeze(COUNTS.map(n => `Asks you: ${n} choices wait in Chat`));

// Whether a body is one of the five; nothing else passes it (chat-push.mjs, payloadFor).
export const isAskPush = body => typeof body === 'string' && ASK_BODIES.includes(body);

// The line for the thread as it stands now, what a landing list's push needs (landingPush), or null.
// `buttons()`: whether the row in Switches is on; a landing list has no buttons, so it doesn't ask that.
export function askLine({ store, buttons = () => true, on = ASKS_ON }) {
  try {
    const m = newestSaid(store);
    if (m?.from !== 'jarvis' || (m.meta?.routine ?? null) !== null) return null;
    const list = landingPush(m);
    if (list !== null) return list;
    if (!on || buttons() !== true) return null;
    return ASK_BODIES[choicesOf(m.text).length - 2] ?? null;
  } catch { return null; }
}
