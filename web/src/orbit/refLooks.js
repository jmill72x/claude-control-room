import { createLooks } from '../lib/orbit/ref-looks.js';

// What the server says of each thing a message was about, now (lib/orbit/ref-looks.js): asked
// once for all the bubbles about it, and let go with the pairing (useChat.js). The key is
// "<type>/<id>", both of a shape checked first (ask-about.js, refOn).
export const looks = createLooks(async key => {
  const res = await fetch(`/api/refs/${key}`, { cache: 'no-store' });
  return res.ok ? res.json() : null;
});
