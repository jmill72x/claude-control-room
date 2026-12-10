#!/usr/bin/env node
// What the next start would conclude from the two pairing files (lib/pair-files.mjs,
// board 087549a9): pairing open, or closed and why. It reads devices.json, passkeys.json
// and the note of which files were ever there, with the stores' own checks, and writes
// nothing. For before a restart (a go-live, a restore from a backup, an edit by hand):
// a file the start can't read closes pairing for the whole run, and with devices.json
// at fault no paired device is known until it is put right.
//
//   node server/pair-files-check.mjs [--data <folder>] [--state <folder>]
//
// `--data` is the folder that holds the two files (default: data/chat beside this
// script); `--state` the folder that holds the note (default: ~/.local/state/jarvis-os).
// It prints each file's state and the verdict: never a device, a name, a count or a
// file's contents. Exit 0 when the start would be open, 1 when closed, 2 on a usage
// error.
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeviceRow } from './lib/chat-devices.mjs';
import { isPasskeyRow } from './lib/stepup.mjs';
import { readRows, readSeen, judgePairFiles, problemWords, DEVICES_FILE, PASSKEYS_FILE, PAIR_FILES, SEEN_FILE, README_SECTION } from './lib/pair-files.mjs';

const args = process.argv.slice(2);
const folders = { '--data': join(dirname(fileURLToPath(import.meta.url)), 'data', 'chat'), '--state': join(homedir(), '.local', 'state', 'jarvis-os') };
for (let i = 0; i < args.length; i += 2) {
  if (!Object.hasOwn(folders, args[i]) || typeof args[i + 1] !== 'string' || !args[i + 1]) {
    console.error('usage: node server/pair-files-check.mjs [--data <folder>] [--state <folder>]');
    process.exit(2);
  }
  folders[args[i]] = args[i + 1];
}

const files = {
  [DEVICES_FILE]: await readRows(join(folders['--data'], DEVICES_FILE), isDeviceRow, { empty: false }),
  [PASSKEYS_FILE]: await readRows(join(folders['--data'], PASSKEYS_FILE), isPasskeyRow)
};
const note = await readSeen(join(folders['--state'], SEEN_FILE));
const stateWords = f => (f.state === 'read' ? 'read' : f.state === 'absent' ? 'not there' : f.why === 'unreadable' ? `there, and could not be read (${f.code})` : 'there, and not the list this server writes');
for (const file of PAIR_FILES) console.log(`${file}: ${stateWords(files[file])}`);
const notedFiles = PAIR_FILES.filter(file => note.seen[file]);
console.log(`${SEEN_FILE}: ${note.state === 'broken' ? `there, and could not be read (${note.code})` : note.state === 'absent' ? 'not there (nothing is noted as having been there)' : notedFiles.length ? `notes ${notedFiles.join(' and ')}` : 'notes neither file'}`);
const verdict = judgePairFiles(files, note);
if (!verdict.closed) {
  console.log('the next start: pairing open');
  process.exit(0);
}
console.log(`the next start: pairing CLOSED: ${verdict.problems.map(problemWords).join('; ')} (README: "${README_SECTION}")`);
process.exit(1);
