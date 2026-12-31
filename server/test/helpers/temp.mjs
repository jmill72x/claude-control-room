// Where a test may make its folders when os.tmpdir() alone won't do. Both give os.tmpdir() wherever it
// will: a sandbox (an agent's, say) sets TMPDIR to the one temp folder it lets a test write in, and
// refuses /tmp.
import { mkdirSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// For a socket: its whole path has to fit in 104 bytes, so the temp folder must be short.
export const shortTmp = () => (tmpdir().length <= 60 ? tmpdir() : '/tmp');

// Whether nobody but this user and root can change the folder or one above it: what lib/program-check.mjs
// asks of a real folder, worked out here by itself so that the code under test never picks its own ground.
export function isClosed(path) {
  for (let dir = realpathSync(path); ; dir = dirname(dir)) {
    const s = statSync(dir);
    if ((s.uid !== process.getuid() && s.uid !== 0) || s.mode & 0o022) return false;
    if (dirname(dir) === dir) return true;
  }
}

// For a folder the server must accept as closed to others. The account's own temp folder is; a TMPDIR
// under /tmp never is, since everybody may write in /tmp. Then: a folder git ignores in this checkout.
export function closedTmp({ tmp = tmpdir(), other = fileURLToPath(new URL('../../node_modules/.tests/', import.meta.url)) } = {}) {
  if (isClosed(tmp)) return tmp;
  mkdirSync(other, { recursive: true, mode: 0o700 });
  if (!isClosed(other)) throw new Error('no folder here is closed to other users: neither the temp folder nor this checkout');
  return other;
}
