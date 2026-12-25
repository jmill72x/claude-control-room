## 124. Ultron's 12-17 lows B1-B5 on §122: a spent marker is told anew, exit 44 needs a keychain file, the topic lookup has a limit (board 95bd0117; built 2026-12-17 on `pepper/token-lows-b`, off main f358166; merged as main d41f5a0; a restart takes it live, no web build; Ultron's 12-17 lows on it are §125, which changes the spent line and the carried half's words below)

**B1 (a spent marker silenced the removal).** A start that found a marker whose every half
was done or out of tries took it back (`resume` true), told nothing, and logged at once
that the removal "was pushed", though the last tries may never have landed. Now `resume`
turns such a record down, so the start tells `token-off-down` and the removal is pushed
whole. My addition, to keep §122's crash-loop bound: that renewed spell is marked
`"again": true` in the marker, and a start that finds a spent `again` record tells the
removal but does not push it (`board: a removal of the write token was not pushed again:
its tries were used up before a restart, twice`; `note` answers `spent`), and the marker
goes. Without it, a crash loop whose restarts land mid-try would push a fresh spell every
sixth start, for ever. So the bound is now five tries per half, or ten when restarts land
between the last tries and the marker's removal. Also: a half carried with its tries used
(others still owed) now says `not sent` / `devices failed`, not `settled before a
restart`. The renewal is taken by the next removal word only (a change doesn't take it),
and it counts against the day's six like any new spell.
**B2.** `security` exits 44 for a missing or unreadable keychain too. `keychainReadable`
(lib/vapid-store.mjs) opens the named keychain file read-only and non-blocking and
answers whether it is a regular file; it never reads it. Exit 44 is "none" only when that
holds, else `lookupTopic` throws ETOPIC and `keyExists` / `readStoredKey` throw (`exit 44:
the keychain file is missing or can't be read`), so `bin/vapid-keygen` makes no key over
a Keychain it can't see. The check runs only after an exit 44, so a found topic or key
never waits on it. `getTopic` still reads every failure as none.
**B3.** `readTopic` runs `security` with `timeout: 20000, killSignal: 'SIGKILL'`
(`TOPIC_TIMEOUT_MS`); a lookup past it throws ETOPIC.
**B4, B5.** One sentence each in the README ("Across a restart"; the timeout sentence)
and in the code comments (board-token-push.mjs header; notify.mjs at NTFY_TIMEOUT_MS).

**Tests:** server suite 2909 tests (f358166: 2903), the same 72 sandbox failures by name,
in local TZ and Tokyo; web 472/472, both trees. New: B1 unit (spent records not taken,
renewal once then `spent`, `again` kept across a resume, a change doesn't take it, day
cap), B1 over a real temp marker (told anew and pushed whole, then told without a push,
then nothing), B2 (real temp file and missing file, folder, FIFO, mode 000, the check only
after 44, the ntfy half retried), B3 (options, source pins, `/bin/sleep 30` ended at
200 ms). Updated: tests that fed exit 44 now fake the file check or use a real temp
keychain stand-in (vapid-store, chat-push, lookupTopic). Mutation: 29 single changes plus
5 baselines, all caught (kit: my scratchpad `pepper-1217-tokenlows-b/`).

**Not verified:** that the live server (launchd, not sandboxed) can open
`~/Library/Keychains/login.keychain-db`: my sandbox can't read that folder. It matters only
on an exit 44; were it unreadable, a missing topic would read as a failed lookup (the
token push retries ntfy five times and logs `ntfy not sent`), and a missing VAPID key as
"the Keychain could not be read". After the restart, a found topic and key are untouched.

