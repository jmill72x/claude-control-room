// "Take me there" (docs/next/2026-12-25-take-me-there.md): when Jarvis asks for something that is done in
// Chat's settings, his message has a button that opens them at that very row or part. He writes a short
// word, `open:drill`, and the page draws the button where it stands, in the page's own words. Plain
// functions, no React and no DOM; checked by web/test/orbit-go-there.test.js. Drawn by orbit/GoThere.jsx,
// and orbit/useLandOn.js goes to the place.
//
// What holds:
// - The places are a list on this page: every row of Switches, five parts of the settings, and the owner's
//   open questions one at a time, by where they are answered (go-through.js). A word that is not on it
//   stays as it was written, and a message can name no other place, nor say what a button reads.
// - The tap opens a place. It changes nothing and asks for nothing: the real button is there, with Face ID
//   where it has one.
// - Only in what the lead himself wrote in the chat, and not in a message that lists choices: where the owner
//   decides, nothing else stands (placesStand).
import { countTitle } from './backup-alerts.js';
import { takesCopy } from './copy.js';
import { withMarks } from './id-names.js';
import { START_VIEW, SWITCH_VIEW } from './switches.js';

// The switches: false, and every word stays as it is written; THROUGH_ON for the four of the questions alone.
export const GO_ON = true;
export const THROUGH_ON = true;
export const PLACES_MAX = 2;

// ---- the places ----

export const rowDomId = id => `o-switch-${id}`;
// `part` is the element the settings open at, and `near` the one that stands in for it until it is drawn:
// some rows come in with the server's answer, and one that never comes leaves him there.
const row = r => ({ word: r.id, name: r.name, part: rowDomId(r.id), near: 'o-switches-title' });
export const PLACES = Object.freeze([
  ...SWITCH_VIEW.map(row),
  row(START_VIEW),
  { word: 'drill', name: 'Fire drill', part: 'o-drill-title', near: null },
  { word: 'backup', name: 'Backup alerts', part: 'o-backup-title', near: null },
  { word: 'count', name: 'Count this iPhone', part: 'o-count-title', near: 'o-backup-title' },
  { word: 'check', name: 'Check this device', part: 'o-check-title', near: null },
  { word: 'calendar', name: 'Your dates in Calendar', part: 'o-dates-title', near: null },
  // `run`: the place (places.js) whose questions it goes through. The button's words are go-through.js's.
  ...(THROUGH_ON ? [{ word: 'questions', run: 'here' }, { word: 'mini', run: 'mini' }, { word: 'web', run: 'web' }, { word: 'pi', run: 'pi' }] : [])
].map(p => Object.freeze(p)));
const BY_WORD = new Map(PLACES.map(p => [`open:${p.word}`, p]));
export const placeOf = text => BY_WORD.get(text) ?? null;

// The button's words. `device` is this one's kind ("iPhone"): two parts have another heading on another device.
const BY_DEVICE = { check: device => `Check this ${device}`, count: device => countTitle({ device: { iphone: device === 'iPhone' } }) };
export const goLabel = (place, device) => `Open: ${BY_DEVICE[place.word]?.(device) ?? place.name}`;

// ---- where a word stands ----

// By itself: after a space or an opening mark, and before one, a closing mark or a sentence's end. Never a
// part of something longer (an address, a path, a command's argument).
const WORD = /(?<![^\s([{<>"'\u201c\u2018*,;\u2013\u2014])open:[a-z]+(?=$|[\s)\]}<>"'\u201d\u2019*,;\u2013\u2014\u2026!?]|[.:]+(?:$|[^\p{L}\p{N}_/.:]))/gu;

export function placesIn(text) {
  const out = [];
  if (!text.includes('open:')) return out;
  for (const run of text.matchAll(/\S+/gu)) {
    if (run[0].includes('://')) continue;
    for (const m of run[0].matchAll(WORD)) if (placeOf(m[0]) !== null) out.push({ at: run.index + m.index, text: m[0] });
  }
  return out;
}

// The Markdown tree with { type: 'go', text } where a word names a place, by the rule of an item's number
// (id-names.js): inline code is one when the word is all of it; a link and a code block hold none. Those
// past PLACES_MAX are put back as they were.
export function withPlaces(tree) {
  if (!GO_ON) return tree;
  let left = PLACES_MAX;
  const cap = nodes => nodes.map(n => {
    if (n.type === 'go') { left -= 1; return left >= 0 ? { type: 'go', text: n.text } : n.was ?? { type: 'text', text: n.text }; }
    return n.children === undefined ? n : { ...n, children: cap(n.children) };
  });
  const block = b => (b.items ? { ...b, items: b.items.map(item => item.map(block)) } : b.children === undefined ? b : { ...b, children: cap(b.children) });
  const marked = withMarks(tree, placesIn, 'go', n => ({ type: 'go', text: n.text, was: n }));
  return { ...marked, children: marked.children.map(block) };
}

// ---- which messages ----

// A line that starts as a choice does (choice-rule.js). Any such line will do, also in a message whose
// choices got no buttons: he decides from that one too.
const CHOICE_LINE = /^ {0,3}(?:[-*+] {1,4})?(?:\*\*|__)?\([a-z]\)/imu;
// A quoted line, in a list too and however far in: words from elsewhere, which the page's Markdown draws like any other.
const QUOTED_LINE = /^[^\S\r\n]*(?:(?:[-*+]|\d{1,9}[.)])[^\S\r\n]+)*>/mu;
// The lead's own words that have arrived: not the owner's, a routine's message, an event or a notice.
export const placesStand = m => takesCopy(m) && !CHOICE_LINE.test(m.text ?? '') && !QUOTED_LINE.test(m.text ?? '');
