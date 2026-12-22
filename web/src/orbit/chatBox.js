// "Open Chat" on a card that waits for the owner's own words (YourWord.jsx): the Chat tab opens
// with the cursor in its message box. Only that: no words go in. The wish lasts a moment, so
// one made for a tab opened elsewhere moves no cursor later.
const LASTS_MS = 2000;
let wanted = -Infinity;
export const wantBox = (now = performance.now()) => { wanted = now; };
export function takeBox(now = performance.now()) {
  const yes = now - wanted < LASTS_MS;
  wanted = -Infinity;
  return yes;
}
