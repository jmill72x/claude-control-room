// How the lead's lines about an update of this server reach him, for lib/heal-restart.mjs (`tell`).
//
// `made` means one thing: the line is in the chat's store. That is enough for every line but one.
// "The server goes down now", for an update that nobody tapped for, is what his own watch over the
// return starts from, and the next server never sends one from the process before it
// (lib/events.mjs, deliverable). So for that line alone the answer also says `taken`: his channel
// acknowledged the very line, which it does once it has passed it on to his session. `told` on the
// stored event is that proof, when it went as a line of its own (`ownLineTaken`): a channel that came
// back in those seconds gets what waited as one summary, which may leave this one's words out. The
// delivery cursor is no proof: it also moves past lines that were never sent (lib/chat-socket.mjs,
// sentSeq). Taken is not read: whether he acts on it is his own.
//
// A tapped one is as it was: stored, a second of grace, and it goes down whatever became of it.
//
// A channel that is connected and takes nothing would cost two of his day's lines at each try, so
// after one that was not taken no other is made (`untaken`) until the channel has acknowledged
// that line or a later one, or RETRY_MS have passed. After a second in a row only the time counts: a
// channel that acknowledges each line too late, or a mark that can't be written, would pass that every
// ten minutes.

// How long his channel has to take the line. It is on this machine and answers in milliseconds.
export const TAKEN_WAIT_MS = 5e3;
export const TAKEN_LOOK_MS = 100;
export const RETRY_MS = 60 * 60e3;

// Whether a stored event (lib/chat-store.mjs, noteTold) was acknowledged under its own id and alone.
export const ownLineTaken = m => typeof m?.id === 'string' && m.told?.as === m.id && m.told.n === 1;

export function createRestartTell({
  make,                       // (line) => { status, id?, seq? }: lib/events.mjs, restart
  told,                       // (id) => whether his channel acknowledged that event
  cursor,                     // () => how far his channel has acknowledged
  graceMs,
  now = () => performance.now(), // it only measures waits, so a clock set back can't stretch one
  sleep = ms => new Promise(ok => { setTimeout(ok, ms); })
}) {
  let untaken = null; // the last one that was not taken: { seq, at, n }, `n` how many in a row
  return async line => {
    if (line?.kind !== 'going') return make(line);
    if (line.timed !== true) {
      const r = await make(line);
      if (r?.status === 'made') await sleep(graceMs);
      return r;
    }
    if (untaken !== null && now() - untaken.at < RETRY_MS && (untaken.n > 1 || !(cursor() >= untaken.seq))) return { status: 'untaken' };
    const r = await make(line);
    if (r?.status !== 'made') return r;
    const until = now() + TAKEN_WAIT_MS;
    for (;;) {
      if (told(r.id) === true) {
        untaken = null;
        return { ...r, taken: true };
      }
      if (now() >= until) break;
      await sleep(TAKEN_LOOK_MS);
    }
    untaken = { seq: r.seq, at: now(), n: (untaken?.n ?? 0) + 1 };
    return { ...r, taken: false };
  };
}
