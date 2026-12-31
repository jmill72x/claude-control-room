# The server's suite in an agent's sandbox (built 2026-12-31; tests only, no restart and no web build)

81 of the server's tests failed in the agents' sandbox on every tree, main too, so each build had to compare the names of what failed with an untouched base. Now one fails there, always the same one, and three are skipped with their reason. How to read a run, and the rules for a skip: [Tests of an exact tree](../readme/tests-of-an-exact-tree.md#in-an-agents-sandbox).

| Cause | Before | Fixed | Skipped | Left |
|---|---|---|---|---|
| `/tmp` written out in the test, where the sandbox refuses it | 48 | 48 | | |
| A folder the server must find closed to others, made under `/tmp`, where everybody may write (`TMPDIR` is there in the sandbox) | 28 | 28 | | |
| `ps` is refused | 2 | 1 | 1 | |
| `sips` writes in the account's own temp folder, which is refused | 2 | | 2 | |
| `say` finds no AAC encoder | 1 | | | 1 |

**Choices**

- **`helpers/temp.mjs` gives `os.tmpdir()` wherever it will do**, so outside the sandbox nothing moved but the tests that had `/tmp` written out. Those now use the account's temp folder there, which is longer: their sockets still fit in 104 bytes.
- **The Feed's tests keep the real folder rule.** They were not given a looser one: their folder is made in `server/node_modules/.tests/`, which git ignores, when the temp folder is not closed to others.
- **One `ps` was not needed:** the restart script's test asks for its own process group with a signal that does nothing, which is as strict.
- **`say` is left failing.** The sandbox refuses the lookup of every audio service, and the encoder is then unknown to `say`. That refusal comes as launchd's "Permission denied" (1100), not as EPERM or EACCES, and a missing service gets the same answer there, so it does not show that this service is what `say` lacked. By the rule for a skip that is a guess.

**Open:** whether launchd's refusal may count as well, for that one test.

**Not checked:** a run outside the sandbox. `bin/test-tree.mjs` does it before the landing, and there nothing may fail or be skipped.
