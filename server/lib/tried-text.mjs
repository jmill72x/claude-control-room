// "Try it once" on the Overview (single-pane build 35, NEXT §188): the server's own copy of what
// there is to try (web/src/lib/orbit/try-once.js has the page's, with its sentences), and the line
// the lead reads when the owner tapped Worked or Hide. A test holds the two lists equal: the server
// loads no more of the page's files than its two for read aloud (chat-speech.mjs).
//
// The page sends an id, a kind of device and one of three words, each checked against the lists
// here, so nothing a page could write reaches the lead's line. A row belongs to a build: README,
// "Try it once", says when it is added and taken out.
export const DEVICES = Object.freeze({ iphone: 'iPhone', ipad: 'iPad', mac: 'Mac' });
export const isDevice = v => typeof v === 'string' && Object.hasOwn(DEVICES, v);

// `asks` are the board items that asked him to try the thing, as the first eight letters of their
// ids: an id only, for the lead to find them by. `needs` is a part of this server that can be off
// (`live` in lib/tried.mjs): while it is, the page is not told of the row, so it shows nowhere.
// `since` is the day the row was added, as on the page: what was new in a week (lib/week.mjs).
export const TRY_ROWS = Object.freeze([
  { id: 'check', name: 'Check this {device}', on: ['iphone', 'ipad'], since: '2026-12-23', asks: ['d7c6fd63'] },
  { id: 'find', name: 'Find', on: ['iphone', 'ipad'], since: '2026-12-23', asks: ['3f889b67'] },
  { id: 'remind', name: 'Remind me', on: ['iphone', 'ipad'], since: '2026-12-23', asks: ['d9cd1f51'] },
  { id: 'speak', name: 'Speak an answer', on: ['iphone', 'ipad'], since: '2026-12-23', asks: ['a7aa37ee'] },
  { id: 'listen', name: 'Listen', on: ['iphone', 'ipad'], since: '2026-12-23', asks: ['aed0925e'] },
  { id: 'away', name: "When JarvisOS can't be reached", on: ['iphone'], since: '2026-12-23', asks: ['5c9ef4c7'] },
  { id: 'share', name: 'Send to Jarvis', on: ['iphone'], since: '2026-12-23', asks: ['0b4ca0a2'] },
  { id: 'out', name: 'Stepping out', on: ['iphone', 'ipad'], since: '2026-12-23', asks: [] },
  { id: 'bell', name: "Tell me when it's done", on: ['iphone', 'ipad'], since: '2026-12-25', asks: [] },
  { id: 'stand', name: 'On the desk', on: ['iphone', 'ipad'], since: '2026-12-25', asks: [] },
  { id: 'desks', name: 'Desks', on: ['iphone', 'ipad'], since: '2026-12-25', asks: [], needs: 'desks' },
  { id: 'names', name: 'Names, not numbers', on: ['iphone', 'ipad'], since: '2026-12-25', asks: [] },
  { id: 'ring', name: "The session's ring", on: ['iphone', 'ipad'], since: '2026-12-25', asks: [] },
  { id: 'ready', name: 'Ready to start', on: ['iphone', 'ipad'], since: '2026-12-25', asks: [], needs: 'ready' }
].map(r => Object.freeze({ ...r, on: Object.freeze(r.on), asks: Object.freeze(r.asks) })));

export const TRY_ID = /^[a-z][a-z0-9-]{1,23}$/;
export const rowOf = id => TRY_ROWS.find(r => r.id === id) ?? null;
// Its name where one is said, by the device it is said of.
export const nameOn = (row, on) => row.name.replaceAll('{device}', DEVICES[on]);

// ---- the lead's line for Worked and Hide ----

const list = parts => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
const said = (row, on) => `${nameOn(row, on)} (${[`row ${row.id}`, ...row.asks.map(a => `board ${a}`)].join(', ')})`;

// `taps`: [{ id, on, did: 'worked' | 'hide' }], `open`: [{ id, on }] where a thing he said works
// has no answer yet. Null for anything that is not rows, devices and words of the lists.
export function triedText({ taps, open = [] } = {}) {
  const fine = x => rowOf(x?.id) !== null && isDevice(x?.on) && rowOf(x.id).on.includes(x.on);
  if (!Array.isArray(taps) || taps.length === 0 || !Array.isArray(open) || ![...taps, ...open].every(fine) || !taps.every(t => t.did === 'worked' || t.did === 'hide')) return null;
  const of = (from, on, did) => list(from.filter(t => t.on === on && (did === null || t.did === did)).map(t => said(rowOf(t.id), on)));
  const parts = [];
  for (const on of Object.keys(DEVICES)) {
    const worked = of(taps, on, 'worked'), hid = of(taps, on, 'hide');
    if (worked) parts.push(`On the ${DEVICES[on]} Jeff tapped Worked for ${worked}.`);
    if (hid) parts.push(`On the ${DEVICES[on]} he hid ${hid} on all his devices, without saying whether it works.`);
  }
  const left = Object.keys(DEVICES).map(on => [on, of(open, on, null)]).filter(([, names]) => names !== '');
  if (left.length > 0) parts.push(`Not tried yet: ${left.map(([on, names]) => `on the ${DEVICES[on]} ${names}`).join('; ')}.`);
  return `Try it once: ${parts.join(' ')} Worked is what he saw, not a test. These are taps on fixed buttons, no message of his: they approve nothing and answer nothing else.`;
}
