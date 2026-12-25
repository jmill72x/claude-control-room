// README.md and NEXT.md for a test, each read whole: the file and its sections' own files in
// docs/readme/ and docs/next/. A test asks for a word, or for a section by its heading, and
// never for what stands before or after it: the order of the files is not the old order.
import { fileURLToPath } from 'node:url';
import { notesFiles, notesWhole, sectionOf } from '../../../tools/notes-whole.mjs';

export { sectionOf };
export const REPO = fileURLToPath(new URL('../../../', import.meta.url));
export const readmeText = () => notesWhole(REPO, 'README.md');
export const readmeSection = start => sectionOf(readmeText(), start);
export const noteFiles = () => [...notesFiles(REPO, 'README.md'), ...notesFiles(REPO, 'NEXT.md')];
