// The part of a file that a Range header asks for, and no more of it read from the disk: a player asks for a video
// in many parts. Answers { size, range, part }: `range` as lib/byte-range.mjs gives it, `part` the bytes (all of them
// when it is null, none when it is 'unsatisfiable'). Throws when the file can't be read, or ends before the part does.
// The file is closed on every way out. `openFile` is for the tests.
import { open } from 'node:fs/promises';
import { parseRange } from './byte-range.mjs';

export async function readPart(path, header, { openFile = open } = {}) {
  const file = await openFile(path, 'r');
  try {
    const { size } = await file.stat();
    const range = parseRange(header, size);
    if (range === 'unsatisfiable') return { size, range, part: null };
    const from = range?.start ?? 0, part = Buffer.alloc((range?.end ?? size - 1) - from + 1);
    for (let at = 0; at < part.length;) {
      const { bytesRead } = await file.read(part, at, part.length - at, from + at);
      if (bytesRead === 0) throw new Error('the file ends too soon');
      at += bytesRead;
    }
    return { size, range, part };
  } finally { await file.close(); }
}
