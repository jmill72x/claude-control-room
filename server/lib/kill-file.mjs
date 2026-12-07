// Whether a kill file is there (Ultron's L3, 11-13, for heal-off; board e6477a55, Ultron's
// 11-19 L5, for every other kill switch): by lstat, so a link counts even when what it
// points at is gone, and only "no such file" means it isn't. Any other error (a folder
// that can't be read, a file where a folder should be) counts as there: when a switch
// can't be read, what it stops stays stopped. `existsSync` follows a link, so a dangling
// one read as "not there" and left the thing on.
import { lstatSync } from 'node:fs';

export function killFileThere(path, lstat = lstatSync) {
  try {
    lstat(path);
    return true;
  } catch (err) {
    return err?.code !== 'ENOENT';
  }
}
