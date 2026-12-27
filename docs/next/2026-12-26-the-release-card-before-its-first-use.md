# The release card before its first use (built 2026-12-26; needs a restart and a web build)

A review read the card of [Release from the phone](../readme/release-from-the-phone.md) as the owner would on a bad day. Four of its sentences promised too much or left him without a next step.

**What changed**

- **"Its tests failed" is gone.** The script gives `tests` for four ends: a test that fails, the limit of an hour, tests that never ran, and files that changed around them. Its record does not say which, so the page and the lead's event name all four.
- **The time is the last release's, and said to be.** Before the start and while the tests run. The end after 60 minutes is said beside it, but not once the run counts as stuck.
- **What is new before the restart.** Only the lead himself waits for it: the hooks, the timed jobs and the agents' files come from the release folder at once.
- **One command, with Copy,** where the card sends him to the mini or says that the test start failed. It only looks. No way back is on the page.

**Next**

- The script could say which of the four it was: a code of its own for the time limit (`tests-slow`, say) in `release.py`, from the words `release_pin.py` logs. The page needs the new code in both lists (`CODES`, `CODE_WORDS`); until then an unknown code shows no reason at all, so the page's half goes first.
- The notification at the end says no more than before. It has no room for the command.

**Checked:** the suites by name against the tree below; the card with every ending in headless Chrome at iPhone and iPad widths, light and dark. **Not checked:** the real script, a real Face ID, and the command itself, which agents may not run.
