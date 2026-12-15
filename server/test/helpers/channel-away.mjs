// Importing the jarvis channel's server.mjs into a test, away from the account
// (Ultron's low on §103, board 52301e7b, 2026-12-15).
//
// The tests import the released channel for its pure functions (messageNotification,
// isoOf, foldLine). That is safe only while its `isMain` guard holds: a channel whose
// guard broke would run main() on import, and main() takes its socket from $HOME
// (makeConfig: ~/.local/state/jarvis-os/channel.sock) or JARVIS_OS_SOCKET. So before the
// import, $HOME becomes a temp folder of its own and every JARVIS_ variable (the socket,
// the test switch, the flags folder, the timings) and XDG_ folder is dropped. A broken
// guard then dials a socket in that temp folder, where nothing listens, and fails loudly
// (the file hangs or errors) instead of reaching the live Control Room.
//
// It stays that way for the rest of the test file's process (node --test runs each file
// in a process of its own): a future channel that reads its config later, after an
// await, still finds the temp folder. Compute any path under the real home before
// calling this. The account's own home (os.userInfo().homedir) is left alone, so the
// channel's isAccountSocket still knows the live socket when a test asks it.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let home = null;

// Points $HOME at the temp folder (made once per process) and drops the variables;
// safe to call again, and it scrubs again. Answers the temp home.
export function awayFromAccount() {
  if (home === null) {
    home = mkdtempSync(join(tmpdir(), 'channel-away-'));
    process.on('exit', () => rmSync(home, { recursive: true, force: true }));
  }
  for (const k of Object.keys(process.env)) if (/^(JARVIS_|XDG_)/.test(k)) delete process.env[k];
  process.env.HOME = home;
  return home;
}

// import(url) after awayFromAccount().
export async function importAway(url) {
  awayFromAccount();
  return import(url);
}
