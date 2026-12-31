// A device that Jeff took off the list keeps nothing he wrote or pasted (paste-keep.js, story-question.js).
// Its stream says so while the page is in view. Otherwise the page hears it here, the next time it asks
// whether it is paired: the server answers `revoked`, and only for a cookie it knows as one of a device that
// was taken off (server/lib/chat-devices.mjs, status). `none` is no such word: a damaged list says it too,
// and then the device keeps what it has until it is paired again.
// Checked by web/test/orbit-taken-off.test.js.

// `ask` reads /api/pair/status, `forget` lets go of what the device keeps, and `tell(fn)` calls fn then: the
// chat, which has the thread and the box in the page's memory on every tab. Answers how to stop.
export function createTakenOff({ ask, forget }) {
  const told = new Set();
  const heard = answer => { if (answer?.state !== 'revoked') return; forget(); for (const fn of told) fn(); };
  return { heard, tell: fn => { told.add(fn); return () => told.delete(fn); }, look: () => ask().then(heard).catch(() => { /* offline: the next opening asks again */ }) };
}
// The same answer to the pairing screen, which waits for a code there: that pairing is no more.
export const pairingState = state => (state === 'revoked' ? 'none' : state);
