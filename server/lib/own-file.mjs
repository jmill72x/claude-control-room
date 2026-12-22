// The one rule for a file another program on this machine writes and this server shows: the
// Feed's (lib/feed.mjs), the review queue's (lib/review-queue.mjs) and the papers'
// (lib/papers.mjs). It is opened without following a symlink and without blocking (a FIFO
// would otherwise hang the read), and read only if it is a regular file of this user's, with
// one hard link, that nobody else can write. The folder has its own rule (program-check.mjs,
// checkFolder). Every check is on the open file, so nothing can be swapped in between.
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';

const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

// `{ fh, st }`, open and passed (the caller closes it), or 'missing' or 'unreadable'.
export async function openOwnFile(path, { uid = process.getuid() } = {}) {
  let fh;
  try { fh = await open(path, OPEN_FLAGS); } catch (err) { return err?.code === 'ENOENT' ? 'missing' : 'unreadable'; }
  let st = null;
  try {
    st = await fh.stat();
    if (st.isFile() && st.uid === uid && st.nlink === 1 && !(st.mode & 0o022)) return { fh, st };
  } catch { /* closed below */ }
  await fh.close().catch(() => {});
  return 'unreadable';
}

// The whole of a file of at most `max` bytes, as `{ raw, st }`; or 'missing', 'unreadable'
// or 'long'. A file that grows past `max` while it is read is long too.
export async function readOwnFile(path, { uid = process.getuid(), max }) {
  const file = await openOwnFile(path, { uid });
  if (typeof file === 'string') return file;
  const { fh, st } = file;
  try {
    if (st.size > max) return 'long';
    const buf = Buffer.alloc(max + 1);
    let got = 0;
    while (got < buf.length) {
      const { bytesRead } = await fh.read(buf, got, buf.length - got, got);
      if (bytesRead === 0) break;
      got += bytesRead;
    }
    return got > max ? 'long' : { raw: buf.toString('utf8', 0, got), st };
  } catch {
    return 'unreadable';
  } finally {
    await fh.close().catch(() => {});
  }
}
