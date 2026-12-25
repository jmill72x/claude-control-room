// The page says when it broke (docs/readme/the-page-says-when-it-broke.md): what a page may report
// of a part it could not draw, and what the lead is told of it. Every value a report can hold is on
// a list here, or is a number or a build's id of one exact shape, and a report with anything else
// in it is refused whole. So no text, address, title, error message or stack can come in, and
// nothing a page could write as an instruction.
//
// The parts and the classes are the page's own (web/src/lib/orbit/net.js, KINDS and CLASSES),
// written here a second time as the device check's lists are: a test holds them equal
// (test/page-broke.test.mjs), so a part added there is added here.
import { DEVICES } from './tried-text.mjs';

export const PARTS = Object.freeze({
  message: 'a message in Chat', post: 'a post in the Feed', brief: 'a brief', card: 'a board card\'s words', words: 'a text', name: 'a name in a text', choices: 'the choices under a message',
  // Every way an approval card can fail is this one: a report says nothing of what a card asks.
  approvalcard: 'an approval card', ask: 'a Face ID request',
  story: 'the question of the day', storybox: 'the question over the message box', newthing: 'the line about a new thing',
  sheet: 'a sheet over the page', strip: 'a line at the top of the page', today: 'the things for today',
  chat: 'the Chat tab', feed: 'the Feed tab', board: 'the Board tab', overview: 'the Overview', desk: 'a desk', stand: 'the desk screen',
  page: 'the whole page', script: 'a script of the page'
});
export const HOWS = Object.freeze(['drawing', 'error', 'promise']);
export const CLASSES = Object.freeze(['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'DOMException', 'Error']);
// The parts that are a message of the thread, whose number may go along.
export const NUMBERED = Object.freeze(['message', 'brief', 'choices']);
// Of these a report says that it could not be drawn and nothing more.
export const UNSAID = Object.freeze(['approvalcard', 'ask']);
export const NUMBER_MAX = 9_999_999;
// How many of them are kept and said for one part and build: what two devices can report in an hour.
export const NUMS_MAX = 12;
// A page's own kind (lib/proven.mjs, kindOf), or `other` where it does not say.
export const ON = Object.freeze({ ...DEVICES, other: 'device' });

// When a build was made, from its id (web/vite.config.js, buildId: the time in base 36, a dash and
// eight hex digits), or null for anything that is not one: no other shape, no time to come and none
// from before this was built. The random half is kept, to tell two builds apart, and never said.
const FIRST_BUILD = Date.UTC(2026, 11, 1);
const AHEAD_MS = 10 * 60e3;
export function builtAt(id, now) {
  const m = typeof id === 'string' ? /^([0-9a-z]{8})-[0-9a-f]{8}$/.exec(id) : null;
  const at = m === null ? NaN : parseInt(m[1], 36);
  return at >= FIRST_BUILD && at <= now + AHEAD_MS ? at : null;
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// A report as the page may make it, { part, how, build, error } and for a message `n`; or null.
export function checkBroke(body, now) {
  if (!isObject(body)) return null;
  const numbered = Object.hasOwn(body, 'n');
  if (Object.keys(body).sort().join() !== (numbered ? 'build,error,how,n,part' : 'build,error,how,part')) return null;
  const { part, how, build, error, n = null } = body;
  if (typeof part !== 'string' || !Object.hasOwn(PARTS, part) || !HOWS.includes(how) || !CLASSES.includes(error)) return null;
  if ((part === 'script') !== (how !== 'drawing')) return null;
  if (UNSAID.includes(part) && error !== 'Error') return null;
  if (numbered && !(NUMBERED.includes(part) && Number.isInteger(n) && n >= 1 && n <= NUMBER_MAX)) return null;
  return builtAt(build, now) === null ? null : { part, how, build, error, n };
}

// ---- the lead's line ----

const pad = n => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const when = at => { const d = new Date(at); return `${MONTHS[d.getMonth()]} ${d.getDate()} at ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const list = parts => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
const keysOf = (v, known) => (isObject(v) && Object.keys(v).length > 0 && Object.entries(v).every(([k, c]) => Object.hasOwn(known, k) && Number.isSafeInteger(c) && c > 0) ? Object.keys(known).filter(k => Object.hasOwn(v, k)) : null);
const asKeys = names => Object.fromEntries(names.map(n => [n, n]));
export const isTally = (v, names) => keysOf(v, asKeys(names)) !== null;

// One part of one build, as lib/page-broke.mjs keeps it. Null for anything not of the lists.
export function brokeText(e, now) {
  const built = builtAt(e?.build, now);
  const on = keysOf(e?.on, ON), how = keysOf(e?.how, asKeys(HOWS)), as = keysOf(e?.as, asKeys(CLASSES));
  if (built === null || on === null || how === null || as === null || typeof e.part !== 'string' || !Object.hasOwn(PARTS, e.part)) return null;
  if (!Number.isSafeInteger(e.n) || e.n < 1 || !Number.isFinite(e.first) || !Array.isArray(e.nums) || !e.nums.every(n => Number.isInteger(n) && n >= 1 && n <= NUMBER_MAX)) return null;
  const what = e.part === 'script' ? `${PARTS.script} failed` : `${PARTS[e.part]} couldn't be drawn`;
  const kinds = [...(e.part === 'script' ? how.map(h => (h === 'promise' ? 'a promise nobody caught' : 'an error nobody caught')) : []), ...(UNSAID.includes(e.part) ? [] : [as.join(', ')])];
  const nums = e.nums.length === 0 ? '' : ` In the chat's store ${e.nums.length >= NUMS_MAX ? 'the last of them are messages' : e.nums.length === 1 ? 'it is message' : 'they are messages'} ${list(e.nums.map(String))}.`;
  return `The page broke: ${what} on the owner's ${list(on.map(k => ON[k]))}, ${e.n === 1 ? 'once' : `${e.n} times`} since ${when(e.first)}, in the page built ${when(built)}${kinds.length === 0 ? '' : ` (${kinds.join('; ')})`}.${nums} `
    + 'The page reported it by itself, in names of fixed lists: no words of his, and no message of his. It approves nothing.';
}
