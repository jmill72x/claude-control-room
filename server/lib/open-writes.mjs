// Whether something is being written on the page's port, so a restart of this server can wait
// for it (lib/heal-restart.mjs, `sending`): a message or a file being sent, an answer to a card,
// a save of the board. A restart ends this process at once, and one it cuts short is his to
// send again.
//
// A request counts from its first byte until its answer is out or its connection is gone, and a
// second longer: a photo goes in one request and its message in the next. Reads never count: the
// page's live stream is a GET that stays open. The sockets the lead and his programs use are not
// here: they hold or repeat what they send across a restart.
const READS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const GAP_MS = 1000;

export function createOpenWrites({ now = () => Date.now() } = {}) {
  const open = new Set();
  let lastEnd = -Infinity;
  return {
    watch(server) {
      // First, so a request is counted before anything answers it.
      server.prependListener('request', (req, res) => {
        if (READS.has(req.method)) return;
        open.add(res);
        res.once('close', () => { open.delete(res); lastEnd = now(); });
      });
    },
    // How many are open; one that ended under GAP_MS ago counts as one.
    count: () => (open.size > 0 ? open.size : now() - lastEnd < GAP_MS ? 1 : 0)
  };
}
