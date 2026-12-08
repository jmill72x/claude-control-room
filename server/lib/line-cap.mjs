// A cap on how many lines one kind of log line may write in an hour (Ultron's 11-11 low on
// the exact-command ingest, board ddb2abf7, folded into a2cf73ec). The exact-command hook
// posts once per Bash permission prompt in the lead's session, and each post was one line
// in the service log; a hook gone wrong (or a loop of prompts) could fill the log. Now the
// first `max` lines of a window are written as they come; past that, each is counted by
// its outcome and not written, and when the window ends one line says how many were left
// out. The next line after that opens a new window. Nothing here reads a line's text:
// the caller passes its fixed words and an outcome name, which must be fixed words too.
// Checked by test/line-cap.test.mjs.

export const LINE_CAP_WINDOW_MS = 60 * 60e3;

const unrefTimer = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; };

// `summary(counts, windowMs)` words the window's end line from { outcome: n }, in the
// order the outcomes were first held.
export function createLineCap({
  log = console.log,
  max = 30,
  windowMs = LINE_CAP_WINDOW_MS,
  clock = () => Date.now(),
  setTimer = unrefTimer,
  summary
} = {}) {
  let window = null; // { start, written, held: Map(outcome -> n) }
  const close = w => {
    if (window !== w) return;
    window = null;
    if (w.held.size > 0) log(summary(Object.fromEntries(w.held), windowMs));
  };
  const line = (text, outcome) => {
    const at = clock();
    if (window && at - window.start >= windowMs) close(window);
    if (!window) {
      const w = { start: at, written: 0, held: new Map() };
      window = w;
      setTimer(() => close(w), windowMs);
    }
    if (window.written < max) {
      window.written++;
      log(text);
      return true;
    }
    window.held.set(outcome, (window.held.get(outcome) ?? 0) + 1);
    return false;
  };
  // For the tests: the timer's job now, and what the open window holds back.
  line.closeNow = () => { if (window) close(window); };
  line.held = () => (window ? Object.fromEntries(window.held) : {});
  return line;
}
