# Who asked for a card, from its first second (built 2026-12-25, moved onto main 2026-12-30, staged, not committed; needs a restart, no web build)

An approval card names its asker (the lead, or which agent) in well under a second (0.15 s in the joined check below; not timed on a running server). Before, the sessions pass found it in the transcripts, up to a minute later, so a card tapped sooner had none. How it works: [What this card is](../readme/what-this-card-is.md), under For. Code: `server/lib/card-asker.mjs`.

**No hook and no setting changed.** The plan was to have a `PermissionRequest` hook in `~/.claude/settings.json` post `agent_id`. It turned out that Jarvis's own prompt-wait hook, in his launch line, already hears every prompt of every tool and writes the asker to a file. The server only has to read it. `deploy/add-needs-you-matching.py` is for the waits ("Which tool use ends a permission wait"), not for a card's lines, and `agent_id` in the exact-command entry would cover Bash alone.

**The name is a label and proves nothing.** It decides nothing: not what a card asks, who may answer, or when it closes.

**What the figures said.** Over some days of real cards each had exactly one asker in the hook's file, written within 0.2 s of the card. Where the transcripts had named one too, the two agreed but once, and there the transcripts were wrong: they had matched the card by tool and time. The rule is still that the transcripts win.

**Choices**

- The hook's word ends for good once a pass found the card's threads, also when that pass can't tell which; with no such pass it ends after three minutes.
- Two names near one card: none is said.
- The first notification waits for both the exact text and the name, half a second for the name. It is one notification a card, also for a landing card, and for a night card that gets the ordinary time while its notification waits.

**What the move changed** (2026-12-30)

- What a look saw stays seen. Before, each look judged the file afresh, so a file that the hook had just started again took the name off until the pass.
- Only the last 200 lines of the file are parsed, so a file of broken lines costs the server little.
- A subagent whose type the hook does not know is written as "a subagent" since the hook's own fix: the card then says a subagent asks, with no name.
- The first build had `add-needs-you-matching.py` warn that the jarvis repo's review prompts did not list its three entries. They do now, so the warning is gone.

**Open**

- When the transcripts' word is by tool and time alone, the hook's is the better one. Letting it win there is a change of the rule above.

**Closed since:** the day's count took the hook's word alone for a card answered before the first pass. It takes only what the transcripts said now ([2026-12-30-needs-you-opens-on-three.md](2026-12-30-needs-you-opens-on-three.md)).

**Checked:** both suites (names of the failures compared with the commit it stands on), breakages of each rule, and the real hook program writing to a scratch folder that the asker reads. **Not checked:** the real `server.mjs` running, a real card, a phone.
