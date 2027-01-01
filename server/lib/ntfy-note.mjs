// What ntfy may say (board 704e981b, 2026-11-21). Anyone who knows the ntfy topic can
// publish to it, so the rule for the phone is: an ntfy alert that tells you to run
// something, or has a link or a button, is forged. For that to hold, no ntfy push from
// this server carries any text of the alert's own: not a command, a path, a URL, a
// label from a feed or config, a count, or an instruction. Each push is one of the fixed
// titles below, then fixed words, and nothing else (notify.mjs, publish, is the only
// code that posts to ntfy, and it builds the body from `ntfyNote` alone). The details
// stay where they already are: #pepper, the page, and the service log.
//
// A title is a plain name for what happened, never an instruction: it never starts with
// a verb telling the reader to do something, and holds no path, no link. A title that is
// not in this list (a typo, a new caller that forgot to add one) is sent as NTFY_FALLBACK,
// so the failure mode of a mistake is a vaguer push, never free text.
// test/ntfy-note.test.mjs sweeps every title.
export const NTFY = Object.freeze({
  limit: 'Claude usage limit',
  limitFull: 'Jarvis at a usage limit',
  credits: 'Claude credits',
  board: 'Board nearly full',
  leadDown: 'Jarvis down',
  jobs: 'Job failure',
  services: 'Service down',
  waiting: 'Waiting on you',
  other: 'Needs attention',
  missedRuns: 'Missed runs',
  missedRunPage: 'Missed-run heal needs a look',
  restartCard: 'JarvisOS update ready',
  restartPage: 'JarvisOS update needs a look',
  restartNot: 'JarvisOS not updated',
  // Updates by day (lib/heal-restart.mjs): one has waited an hour to go in by itself; and the
  // standing yes ended by something other than the owner's tap or an update's trouble.
  updateWaits: 'JarvisOS update waiting',
  updatesByDayOff: 'JarvisOS updates by day off',
  ingestOff: 'Ingest socket off',
  ingestRefused: 'Ingest post refused',
  tunnel: 'Proxied request on the local port',
  cardWatch: 'Approval cards closing slowly',
  chat: 'Chat security event',
  // A pairing file that a start found broken or gone (lib/pair-files.mjs, board 087549a9):
  // pairing is closed until it is put right. One title for each file.
  pairDevices: 'Paired-device list lost or unreadable',
  pairPasskeys: 'Face ID passkeys lost or unreadable',
  // The note beside them (which files were there, whether a passkey counts) could not be
  // written, after its tries (lib/pair-files.mjs; Ultron's 12-10 low, board 66782e2b).
  pairNote: 'Pairing note not written',
  // A copy of the two pairing files could not be kept (lib/pair-copies.mjs, board b623495a).
  pairCopies: 'Pairing backup not written',
  // An alert switch (local-alerts-off, events-off) that reads as on only because its file
  // can't be read (lib/kill-file.mjs, killSwitch; Ultron's 12-07 L5).
  killSwitch: 'Alert switch unreadable',
  // The board's write token file removed (lib/board-token-push.mjs; board a56680f6): its
  // writes are open again. Either the owner's own rollback or an alarm.
  boardTokenOff: 'Board write token removed',
  // Its file replaced or written (board 53607d86, Ultron's 12-17 L6): whoever wrote it can
  // write the board. The owner's own rotation or an alarm.
  boardTokenChanged: 'Board write token changed',
  // The Discord switch (lib/discord-switch-watch.mjs; board e5157761): turned on (Discord
  // off, alerts to the devices) or off again. Either the owner's own flip or an alarm.
  discordOff: 'Discord switched off',
  discordOn: 'Discord switched back on',
  // A release started from the page (lib/release-run.mjs): how it ended, or that it is stuck.
  release: 'News of a release',
  // A file at the keep-building switch's place that this server did not write was ended
  // (lib/keep-building.mjs): nobody turned the switch on with Face ID.
  keepForeign: 'Keep-building file ended',
  // The same file could be neither ended nor removed and still reads as on: the usage card
  // stays silenced until it goes (lib/keep-building.mjs, stillThere).
  keepStuck: 'Keep-building file still on',
  // The test the owner asks for on the page (lib/backup-topic.mjs), to the lead's own topic.
  backupTest: 'Backup alert test',
  ack: 'Alert acknowledged',
  renew: 'Acknowledgement renewed',
  ackPaused: 'Ack notices paused until tomorrow',
  // The day's last verdict push to ntfy (lib/chat-events.mjs; board a0c129c9): #pepper keeps
  // every verdict, ntfy none more until the day ends.
  verdictPaused: 'Verdict pushes paused until tomorrow'
});
export const NTFY_FALLBACK = 'JarvisOS alert';
const KNOWN = new Set(Object.values(NTFY));
export const NTFY_WORDS_AFTER = 'details are in JarvisOS.';

// The one title ntfy shows for every push (its Title header). Fixed, like the body.
export const NTFY_HEADER_TITLE = 'JarvisOS';

// A Set's own match: only the very string, so an object that prints as a title is not one.
export const isNtfyTitle = title => KNOWN.has(title);
export const ntfyNote = title => `${isNtfyTitle(title) ? title : NTFY_FALLBACK}: ${NTFY_WORDS_AFTER}`;
