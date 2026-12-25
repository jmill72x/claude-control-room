// What gets opened ("single pane" build 42's rider for build 40; NEXT §201; server/lib/used.mjs
// has the rules), the page's half: which screen is open and which panel was tapped, as a fixed
// name and a number. Plain functions; checked by web/test/orbit-used.test.js and tied to the page
// by orbit/used.js.
//
// What holds:
// - A count is a name from USED_NAMES and a number. Nothing here reads a word on the page: a
//   screen is named by the address's own tab, a panel by a fixed mark of its section, and a tap
//   says only which panel it was in, never what was tapped.
// - A "look" is one screen until he goes to another or comes back to the page. A screen counts
//   once a look, and so does each panel he taps in it, however often.
// - Counts are sent now and then, and once more as the page is put away. A send that fails is
//   kept for the next; one the server refuses (a device that is not paired, a server without
//   the route) ends the counting for this page.
// - While "Check this iPhone" runs nothing counts: the check walks the screens itself.
import { parseRoute } from './page.js';

// The server's list (server/lib/used.mjs, USED_NAMES): the test holds the two together.
export const SCREENS = Object.freeze(['overview', 'chat', 'feed', 'files', 'board', 'desk']);
// A panel and the mark its section carries. Marks are fixed in the components; one that is
// renamed stops counting, and web/test/orbit-used.test.js reads each from its component.
export const PANEL_MARKS = Object.freeze([
  ['needs', 'section[aria-labelledby="o-wait"]'],
  ['desks', 'nav.o-desks'],
  ['morning', 'section[aria-labelledby="o-morning"]'],
  ['agents', 'section[aria-labelledby="o-agents"]'],
  ['usage', 'section[aria-labelledby="o-limits"]'],
  ['schedule', 'section[aria-labelledby="o-schedule"]'],
  ['loops', 'section[aria-labelledby="o-loops"]'],
  ['headsup', 'section[aria-labelledby="o-heads"]'],
  ['tryonce', 'section.o-try'],
  ['switches', 'section[aria-labelledby="o-switches-title"]']
].map(Object.freeze));
// The things inside a screen or a panel that the count above can't tell (2026-12-25). A tap in one is
// counted for it and, as before, for the panel around it.
export const PART_MARKS = Object.freeze([
  ['boardanswer', '.o-card-body .o-answer'],
  ['sheetanswer', '.o-idsheet .o-answer'],
  ['story', 'section.o-qrow, section.o-story'],
  ['find', 'dialog[aria-label="Find"]'],
  ['picks', 'dialog.o-picks'],
  ['onebyone', 'dialog.o-run:not(.o-picks)'],
  ['listen', 'button.o-listen'],
  ['bell', 'div.o-bell']
].map(Object.freeze));
// Names the server takes already and no mark stands for: `paper` is planned and not on the page yet,
// and `moved` is counted by its own button, Show them on the Board (orbit/BoardMoved.jsx).
export const LATER_NAMES = Object.freeze(['paper', 'moved']);
const namesOf = marks => marks.map(([name]) => name);
const selectorOf = marks => marks.map(([, mark]) => mark).join(', ');
export const USED_NAMES = Object.freeze([...SCREENS, ...namesOf(PANEL_MARKS), ...namesOf(PART_MARKS), ...LATER_NAMES]);
export const PANEL_SELECTOR = selectorOf(PANEL_MARKS);
// The most one name is sent with (the server's SEND_MAX): past it a look is not counted.
export const SEND_MAX = 500;
export const SEND_EVERY_MS = 60 * 60e3;
// The server's refusals that end the counting: not paired, not the owner, no such route.
const ENDS = [401, 403, 404];

// The screen an address opens, by the page's own reading of it (page.js, parseRoute), or null
// for a tab this list does not have yet: one unknown name would have the server refuse a send.
export function screenOf(hash, parse = parseRoute) {
  const route = parse(hash);
  const name = route.tab === 'overview' ? (route.desk === undefined ? 'overview' : 'desk') : route.tab === 'feed' ? (route.files === true ? 'files' : 'feed') : route.tab;
  return SCREENS.includes(name) ? name : null;
}

// The panel a tapped element is in, or null. Only the element's place is asked, never its text.
const nameIn = (el, marks) => {
  const part = typeof el?.closest === 'function' ? el.closest(selectorOf(marks)) : null;
  return part ? marks.find(([, mark]) => part.matches(mark))?.[0] ?? null : null;
};
export const panelOf = el => nameIn(el, PANEL_MARKS);
export const partOf = el => nameIn(el, PART_MARKS);

// `send({ counts }, { last })` posts one tally and throws with `status` on a refusal; `last` is
// the one that goes as the page is put away. `quiet()`: nothing counts now.
export function createTally({ send, quiet = () => false }) {
  const counts = new Map();
  let look = { screen: null, panels: new Set() };
  let busy = false, over = false;
  const bump = (name, n = 1) => counts.set(name, Math.min(SEND_MAX, (counts.get(name) ?? 0) + n));

  // The address as it is now. `again`: he came (back) to the page, which is a new look at the
  // same screen; without it the same screen is the same look (a card's address on the board).
  function open(hash, { again = false } = {}) {
    if (over || quiet()) return;
    const name = screenOf(hash);
    if (name === null || (!again && name === look.screen)) return;
    look = { screen: name, panels: new Set() };
    bump(name);
  }

  // A tap in a panel (panelOf's answer).
  function tapped(name) {
    if (over || quiet() || !USED_NAMES.includes(name) || SCREENS.includes(name) || look.panels.has(name)) return;
    look.panels.add(name);
    bump(name);
  }

  // Sends what was counted since the last send. Resolves to whether one went.
  async function flush({ last = false } = {}) {
    if (busy || counts.size === 0 || quiet()) return false;
    const sent = new Map(counts);
    counts.clear();
    busy = true;
    try {
      await send({ counts: Object.fromEntries(sent) }, { last });
      return true;
    } catch (err) {
      if (ENDS.includes(err?.status)) { over = true; counts.clear(); } else for (const [name, n] of sent) bump(name, n);
      return false;
    } finally {
      busy = false;
    }
  }

  return { open, tapped, flush, pending: () => Object.fromEntries(counts), over: () => over };
}
