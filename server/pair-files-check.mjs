#!/usr/bin/env node
// What the next start would conclude from the two pairing files (lib/pair-files.mjs,
// board 087549a9): pairing open, or closed and why. It reads devices.json, passkeys.json
// and the note of which files were ever there, with the stores' own checks, and writes
// nothing. For before a restart (a go-live, a restore from a backup, an edit by hand):
// a file the start can't read closes pairing for the whole run, and with devices.json
// at fault no paired device is known until it is put right.
//
//   node server/pair-files-check.mjs [--data <folder>] [--state <folder>] [--new-install]
//
// `--data` is the folder that holds the two files (default: data/chat beside this
// script); `--state` the folder that holds the note (default: ~/.local/state/jarvis-os).
// It prints the two folders it read, each file's state and the verdict: never a device,
// a name, a number or a file's contents.
//
// A folder with neither file, and nothing noted, is a new install: the next start would
// know no device, and the admin socket would approve the first pairing code. That is
// also what the wrong folder looks like (a worktree's own empty data folder, a path
// mistyped), so it is said in capitals and is no pass unless `--new-install` says a new
// install is what is expected (Ultron's 12-10 low, board 66782e2b).
//
// A list with no active row (every device in it revoked) is said too (`NO DEVICE PAIRED`): the socket
// would then approve the first pairing code, as on a new install. That is a state the
// server can reach by itself (every device revoked from a page), so it is no failure.
//
// Exit 0 when the start would be open, 1 when closed, 2 on a usage error, 3 for a new
// install that `--new-install` did not announce.
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeviceRow, isPairedApprover } from './lib/chat-devices.mjs';
import { isPasskeyRow } from './lib/stepup.mjs';
import { readRows, readSeen, judgePairFiles, problemWords, DEVICES_FILE, PASSKEYS_FILE, PAIR_FILES, SEEN_FILE, HELD_MARK, README_SECTION } from './lib/pair-files.mjs';

const USAGE = 'usage: node server/pair-files-check.mjs [--data <folder>] [--state <folder>] [--new-install]';
const args = process.argv.slice(2);
const folders = { '--data': join(dirname(fileURLToPath(import.meta.url)), 'data', 'chat'), '--state': join(homedir(), '.local', 'state', 'jarvis-os') };
let newInstallExpected = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--new-install') { newInstallExpected = true; continue; }
  if (!Object.hasOwn(folders, args[i]) || typeof args[i + 1] !== 'string' || !args[i + 1] || args[i + 1].startsWith('--')) {
    console.error(USAGE);
    process.exit(2);
  }
  folders[args[i]] = args[++i];
}
const dataDir = resolve(folders['--data']), stateDir = resolve(folders['--state']);
console.log(`data folder: ${dataDir}`);
console.log(`state folder: ${stateDir}`);

// A file that can't be read is tried again, as the start does; said here, not on stderr.
const log = line => console.log(line);
const devices = await readRows(join(dataDir, DEVICES_FILE), isDeviceRow, { empty: false, log });
const passkeys = await readRows(join(dataDir, PASSKEYS_FILE), isPasskeyRow, { log });
// How many passkeys would count: a row counts only for a paired approver in a device
// list that was read (lib/stepup.mjs, load). Only "none" or "some" is ever said.
const count = devices.state === 'read' ? passkeys.rows.filter(c => isPairedApprover(devices.rows, c.deviceId)).length : 0;
const files = { [DEVICES_FILE]: devices, [PASSKEYS_FILE]: { ...passkeys, count } };
const note = await readSeen(join(stateDir, SEEN_FILE), undefined, { log });
const stateWords = f => (f.state === 'read' ? 'read' : f.state === 'absent' ? 'not there' : f.why === 'unreadable' ? `there, and could not be read (${f.code})` : 'there, and not the list this server writes');
const noneCount = devices.state === 'read' && passkeys.state === 'read' && count === 0;
console.log(`${DEVICES_FILE}: ${stateWords(devices)}`);
console.log(`${PASSKEYS_FILE}: ${stateWords(passkeys)}${noneCount ? ', and no passkey in it counts for a paired approver' : ''}`);
const notedFiles = PAIR_FILES.filter(file => note.seen[file]);
const heldWords = note.seen[HELD_MARK] ? ', and that a passkey counts' : '';
console.log(`${SEEN_FILE}: ${note.state === 'broken' ? `there, and could not be read (${note.code})` : note.state === 'absent' ? 'not there (nothing is noted as having been there)' : notedFiles.length ? `notes ${notedFiles.join(' and ')}${heldWords}` : `notes neither file${heldWords}`}`);
// A passkey counts and the note does not say so: a mark the server could not write (it
// pages that, and tries again), or an install from before the mark. Said, since a start
// that then finds passkeys.json emptied would take it for "no Face ID yet" (Ultron's
// 12-10 low on the note's writes).
if (count > 0 && note.state !== 'broken' && !note.seen[HELD_MARK]) console.log(`${SEEN_FILE}: does not say that a passkey counts, though one does; the next start that counts one writes it`);
const verdict = judgePairFiles(files, note);
if (verdict.closed) {
  console.log(`the next start: pairing CLOSED: ${verdict.problems.map(problemWords).join('; ')} (README: "${README_SECTION}")`);
  process.exit(1);
}
if (devices.state === 'absent') {
  const socket = 'no device would be known, and the admin socket would approve the first pairing code';
  if (newInstallExpected) {
    console.log(`the next start: pairing open, as a NEW INSTALL (--new-install): ${socket}`);
    process.exit(0);
  }
  console.log(`NEW INSTALL: ${DEVICES_FILE} and ${PASSKEYS_FILE} are not in ${dataDir}, and nothing says they ever were. At the next start ${socket}.`);
  console.log('If a new install is what you expect, run this again with --new-install. If devices are paired, this is the wrong folder: run it in the checkout the service runs from, or pass --data.');
  process.exit(3);
}
// Every device revoked: as on a new install, the socket would approve the first pairing
// code (Ultron's 12-10 low: the check said nothing of it).
const paired = devices.rows.filter(d => !d.revokedAt).length;
// "No active row", not "every row is revoked": said of a list with no rows, too (Ultron's 12-11 low).
if (paired === 0) console.log(`NO DEVICE PAIRED: ${DEVICES_FILE} holds no active row, so at the next start the admin socket would approve the first pairing code, from whoever asks first.`);
console.log(`the next start: pairing open${paired === 0 ? ', with no device paired' : ''}${count === 0 ? '; no Face ID passkey counts, so the admin socket sets the approver mark and confirms the first passkey' : ''}`);
process.exit(0);
