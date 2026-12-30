// Who asked for a card, from its first second (docs/readme/what-this-card-is.md, "Who asks").
//
// The channel relays a card without saying which thread asked, and the sessions pass finds it in
// the transcripts, up to a minute or more later. The lead's own prompt-wait hook (the jarvis repo,
// jarvis/prompt_wait.py, `ask`; in the launch line of the lead's session, for every tool) hears
// each prompt as it opens and writes a line for it to
//
//     ~/.local/state/jarvis/prompt-wait/<session id>.asks
//     {"at": 1794380000.12, "tool": "Bash", "summary": "...", "by": "ultron"}
//
// `by` is the agent's type when a subagent asked ("a subagent" when it had none), and is left out
// when it was the session's own thread. So no hook changes and nothing is posted: this reads that file as a card opens.
//
// A label, never a guard: a line of the file proves nothing. What it gives goes to the card's For
// row, its first notification and its log line (lib/card-line.mjs) and nowhere else: not to the
// day's count (askOf there takes only what the transcripts said), nor to what a card asks, who may
// answer, when it closes or whose wait it is (those read lib/answered-elsewhere.mjs and
// lib/needs-you.mjs, which never see this). The most a wrong line
// can do is show a wrong name of the roster for a while:
//   - the transcripts' word wins, and ends this one for good, once a pass found the card's thread;
//   - with no such pass, this word ends ALONE_MS after the card came;
//   - the lines near a card must all name one asker, over all the looks together. Two names: none
//     is said. What a look saw stays seen, also when the hook has started its file again since.
// A file that is missing, late, too long, a link or a pipe leaves the card as it was.
// Checked by test/card-asker.test.mjs.
import { join } from 'node:path';
import { readOwnFile } from './own-file.mjs';
import { cardId } from './approval-wait.mjs';

// The hook starts its file again past 32 KB; a line is short.
export const NOTES_MAX_BYTES = 64 * 1024;
// A line is a card's when its hook ran from this long before the card was relayed to this long
// after. (Over some days of real cards each line came within 0.2 s of its card.)
export const NOTE_BEFORE_MS = 300;
export const NOTE_AFTER_MS = 2e3;
// Only the file's end is parsed: a line is added there, and a line that is no JSON is slow to refuse.
export const LINES_MAX = 200;
// When the file is read, from the moment the card opens. A second name that comes later takes the
// first off again; the last look is past the window.
export const LOOKS_MS = Object.freeze([60, 150, 300, 500, 1000, 2200]);
// How long the first notification may wait for the name.
export const PUSH_WAIT_MS = 500;
// How long this word stands with none from the transcripts: three sessions passes.
export const ALONE_MS = 3 * 60e3;
// The lead's sessions read, the last written first.
const SESSIONS_MAX = 3;
const KEPT_MAX = 100;
const SESSION = /^[A-Za-z0-9-]{8,64}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// Who the file's lines name for a card of `tool` relayed at `at`: a Set of agent types, null
// among them for the session's own thread.
export function askersIn(text, tool, at) {
  const out = new Set();
  for (const line of String(text).trimEnd().split('\n').slice(-LINES_MAX)) {
    let v;
    try { v = JSON.parse(line); } catch { continue; }
    if (!isObject(v) || typeof v.at !== 'number' || v.tool !== tool) continue;
    const ms = v.at * 1e3;
    if (!(ms >= at - NOTE_BEFORE_MS && ms <= at + NOTE_AFTER_MS)) continue;
    // (A `by` that is no text is a subagent with no name, never the session's own thread.)
    out.add(Object.hasOwn(v, 'by') ? (typeof v.by === 'string' ? v.by : '') : null);
  }
  return out;
}

// `dir` holds the files, `sessions()` answers the lead's session ids, the last written first,
// `nameOf(type)` a roster name or null, and `onChange()` hears that a card's asker is known, or is
// not after all.
//   look(p)                   a card opened
//   whose(p, refs, found)     whose it is, as lib/card-line.mjs takes it: `found` is the
//                             transcripts' word and `refs` the threads it was made from;
//                             `hook: true` on it says that the hook alone says so
//   pushWait(p)               how long the card's first notification may still wait
export function createCardAsker({ dir, sessions = () => [], nameOf = () => null, onChange = () => {}, read = readOwnFile, now = () => Date.now(), setTimer = setTimeout } = {}) {
  // cardId -> the Set of askers its looks saw (never empty), or OVER once the transcripts spoke.
  const known = new Map();
  const OVER = Symbol('over');
  const keep = (id, v) => {
    known.set(id, v);
    while (known.size > KEPT_MAX) known.delete(known.keys().next().value);
  };

  // The one asker of such a Set, as { by }, else null.
  const only = seen => (seen instanceof Set && seen.size === 1 ? { by: [...seen][0] } : null);

  async function look(p) {
    const id = cardId(p);
    const by = new Set();
    for (const sid of sessions().slice(0, SESSIONS_MAX)) {
      if (typeof sid !== 'string' || !SESSION.test(sid)) continue;
      const file = await read(join(dir, `${sid}.asks`), { max: NOTES_MAX_BYTES });
      if (isObject(file)) for (const b of askersIn(file.raw, p.tool, p.relayedAt)) by.add(b);
    }
    const had = known.get(id);
    if (had === OVER || by.size === 0) return; // (no file, or no line of this card's: what was seen stands)
    const seen = new Set([...(had ?? []), ...by]);
    if (seen.size === had?.size) return;
    keep(id, seen);
    if (seen.size === 1 || had?.size === 1) onChange();
  }

  return {
    look(p) {
      if (typeof p?.requestId !== 'string' || typeof p.tool !== 'string' || !Number.isFinite(p.relayedAt)) return;
      for (const ms of LOOKS_MS) setTimer(() => { look(p).catch(() => { /* the card stays as it was */ }); }, ms)?.unref?.();
    },
    whose(p, refs, found) {
      const id = cardId(p);
      if (Array.isArray(refs) && refs.length > 0) { keep(id, OVER); return found; }
      const v = only(known.get(id));
      if (v === null || !(now() - p.relayedAt < ALONE_MS)) return found;
      return { ...(v.by === null ? { own: true } : { own: false, run: nameOf(v.by) }), hook: true };
    },
    pushWait(p) {
      if (p?.restored === true || !Number.isFinite(p?.relayedAt) || known.has(cardId(p))) return 0;
      return Math.max(0, Math.min(PUSH_WAIT_MS, p.relayedAt + PUSH_WAIT_MS - now()));
    }
  };
}
