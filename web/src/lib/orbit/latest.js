// Only the newest of several reads of one thing applies (Ultron's 12-11 low on the Chat
// tab's refreshDevice, board 06223c6d): the page reads its own device record whenever an
// ask ends and whenever its stream opens, and two reads in flight can answer out of
// order, so an older record (no approver mark yet) could land after a newer one (the
// mark given) and take Allow away again until the next read.
//
// `take()` starts a read and answers its ticket; `latest(ticket)` says whether no read
// started since (a `take()` with nothing done with its ticket is how a reset, such as an
// unpaired page, makes every read in flight stale). `run(read, apply)` does both around
// one read: `apply(answer)` only for the newest, and a read that fails applies nothing.
export function latestReads() {
  let n = 0;
  const take = () => ++n;
  const latest = ticket => ticket === n;
  const run = (read, apply) => {
    const ticket = take();
    return Promise.resolve().then(read).then(answer => { if (latest(ticket)) apply(answer); }, () => {});
  };
  return { take, latest, run };
}
