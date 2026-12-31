// Only an answer newer than what is shown applies, of several reads of one thing
// (Ultron's 12-11 lows on the Chat tab's refreshDevice, boards 06223c6d and 0fa88ee3):
// the page reads its own device record whenever an ask ends and whenever its stream
// opens, and two reads in flight can answer out of order, so an older record (no
// approver mark yet) could land after a newer one (the mark given) and take Allow away
// again until the next read.
//
// Each read takes a ticket, in the order the reads start. An answer applies when its
// ticket is above both the highest ticket applied so far and the floor: so an older
// answer never undoes a newer one, and an older good answer still applies when the
// newer read failed (a network blip must not leave the page on its old record, Deny-
// only, until the next read; L2 of 0fa88ee3). `reset()` raises the floor to every
// ticket taken so far, which makes every read in flight stale (the page unpaired).
//
// `take()` starts a read by hand and answers its ticket; `claim(ticket)` says whether
// its answer applies now, and if so counts it as applied. `run(read, apply)` does both
// around one read: `apply(answer)` only when it may, and a read that fails applies
// nothing and moves nothing. `past(ticket)` says whether a read is overtaken, by a newer
// answer or by a reset, so that its failure means nothing any more. It moves nothing either.
export function latestReads() {
  let taken = 0;
  let applied = 0;
  let floor = 0;
  const take = () => ++taken;
  const claim = ticket => {
    if (!(Number.isInteger(ticket) && ticket > applied && ticket > floor && ticket <= taken)) return false;
    applied = ticket;
    return true;
  };
  const reset = () => { floor = taken; };
  const past = ticket => ticket <= applied || ticket <= floor;
  const run = (read, apply) => {
    const ticket = take();
    return Promise.resolve().then(read).then(answer => { if (claim(ticket)) apply(answer); }, () => {});
  };
  return { take, claim, reset, past, run };
}
