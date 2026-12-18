// The Discord switch (Retire Discord, Phase 1; board e5157761; spec
// ~/.local/state/jarvis/designs/2026-12-15-retire-discord-phase1-spec.md). One file,
// `discord-feeds-off` in the JarvisOS state folder (Ultron's 12-15 H1: that folder, not
// ~/.local/state/jarvis, because the agent fence guards it whole and it is outside the
// agents' sandbox write roots; Jeff flips it by hand only). While it is on, the lead's
// discord-post keeps each post in the feed log (the Feed tab) and sends nothing to
// Discord, and the Control Room's alerts get a device push in its place (notify.mjs,
// sendAlert's device leg).
//
// One read rule, the same in the lead's Python and here (Ultron's M6), with one table of
// cases both suites run (test/fixtures/discord-switch-cases.json):
//   - on: lstat works and the path is a regular file owned by this process's user;
//   - off: no such file (the normal state, said nowhere);
//   - off, and said loudly: a link (even to a good file), a folder, a FIFO, a socket or
//     any other kind of file, a file of another user's, or an lstat that fails for any
//     other reason (EACCES, ENOTDIR, ELOOP, ...).
// This is the opposite of lib/kill-file.mjs's killSwitch, where a file that can't be read
// reads as on (what it stops stays stopped), and killSwitch is not reused on purpose: here
// "on" silences a channel, so it takes a file that is plainly there and plainly the
// owner's, and anything in doubt keeps Discord posting. A link is refused even when it
// points at a good file: a same-user process could aim one at a file it does not own the
// meaning of, and the rule must read the same in both languages without following it.
import { lstatSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DISCORD_SWITCH_NAME = 'discord-feeds-off';
export const DISCORD_SWITCH_PATH = join(homedir(), '.local', 'state', 'jarvis-os', DISCORD_SWITCH_NAME);

// An error's code as the log may say it: an errno-style name, else 'error'.
const CODE = /^[A-Z][A-Z0-9_]{0,31}$/;
const codeOf = err => (typeof err?.code === 'string' && CODE.test(err.code) ? err.code : 'error');

// The words for each odd answer, for the log line (never the path).
export const SWITCH_WHY_WORDS = Object.freeze({
  link: 'it is a symbolic link',
  folder: 'it is a folder',
  fifo: 'it is a FIFO',
  'not-a-file': 'it is not a regular file',
  'not-mine': 'it belongs to another user'
});

// What one read found: `{ on, why }`. `why` is 'file' (on), 'missing' (off, the normal
// state), one of SWITCH_WHY_WORDS's keys, or the code of the lstat error (off).
// `lstat` and `uid` are for tests.
export function readDiscordSwitch(path, { lstat = lstatSync, uid = process.getuid() } = {}) {
  let st;
  try {
    st = lstat(path);
  } catch (err) {
    if (err?.code === 'ENOENT') return { on: false, why: 'missing' };
    return { on: false, why: codeOf(err) };
  }
  if (st.isSymbolicLink()) return { on: false, why: 'link' };
  if (st.isDirectory()) return { on: false, why: 'folder' };
  if (st.isFIFO()) return { on: false, why: 'fifo' };
  if (!st.isFile()) return { on: false, why: 'not-a-file' };
  if (st.uid !== uid) return { on: false, why: 'not-mine' };
  return { on: true, why: 'file' };
}

// Whether an answer is one the log must say: anything but a plain "on" or "not there".
export const isOddSwitch = r => r.why !== 'file' && r.why !== 'missing';

// The switch as the server reads it: `discordSwitch(path, opts)` is a function that reads
// the file at each call and answers whether Discord is switched off; `.read()` answers
// readDiscordSwitch's `{ on, why }` from the same kind of read. A read that is off only
// because the file is odd starts a spell: one log line when it starts (what it is, never
// the path), one when it ends. The lines are loud on purpose: someone made a switch-shaped
// thing that does not count, so Discord stays on while they may think it is off.
export function discordSwitch(path, { name = DISCORD_SWITCH_NAME, log = console.error, lstat = lstatSync, uid = process.getuid() } = {}) {
  let spell = null;
  const read = () => {
    const r = readDiscordSwitch(path, { lstat, uid });
    if (isOddSwitch(r)) {
      if (spell !== r.why) {
        spell = r.why;
        log(`discord switch ${name}: there is something at its path, but ${SWITCH_WHY_WORDS[r.why] ?? `it could not be read (${r.why})`}, so it reads as off and Discord keeps posting; only a plain file of this user's turns it on`);
      }
    } else if (spell !== null) {
      spell = null;
      log(`discord switch ${name}: it reads plainly again (${r.on ? 'on: Discord is switched off' : 'off: it is not there'})`);
    }
    return r;
  };
  const sw = () => read().on;
  sw.read = read;
  return sw;
}
