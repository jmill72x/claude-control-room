## 141. One ping, not two, once Discord is off (board 30c7d80c, retire Discord's step 1; built 2026-12-21 on top of §140, same branch; changes nothing until `discord-feeds-off` exists)

With the switch on, every `sendAlert` also pushes to every device, so an approval or a limit
warning that had already rung the phone rang it again minutes later. Jeff said on 12-21 to stop
the second one. How it works: README, "One ping, not two" under The Discord switch.

**Where it departs from the plan, and why.**
- **An open card is not enough; its push must have landed on every device.** The plan reused
  `hasCardFor`, which only asks whether a card is open. A card whose push Apple refused would
  then have silenced the one alert that could still reach him.
- **Every ask needs its own card.** `hasCardFor` looks at the oldest ask only.
- **A limit warning is covered when it missed no device,** not when it reached one: the iPad
  taking it at home says nothing about the phone.
- **The approvals notice compares more than the mode.** Rules, hidden characters and the kill
  file are what it says, so a change in any of them pushes.
- **That notice moved after the push service is made.** It went before, when no device could be
  reached, so with the switch on a changed mode would have reached no device at all.

**Known, and left.** The live hooks send no `PermissionRequest`, so every live wait is the
"names no tool" kind, matched by the card it opened with. If a second prompt that never got a
card waits in the same session meanwhile, the one alert for that session stays covered by the
first card; today's single alert says no more. ntfy still gets every covered alert, which
matters only if this server is ever given a topic. A #pepper post the board token's push `kept`
is a new word on its marker: a server from before this reads that marker as not its own and
pushes that removal once more, whole, after a rollback.

**The limit push refused with a 400 (the log, 2026-12-16 08:15Z):** not open. The Topic was
`jos-limit`, 9 characters, and Apple refused every push that carried it. §113 made it
`jos-at-limit` that day; since then a limit warning went to 2 of 2 devices three times on
12-18, and no push has been refused. "The readings have stopped" uses `jos-no-usage`, 12
characters, held to the same length rule by the same test, so it can't hit it.

**Checked (§140 and §141 together).** Server 3125 tests, 81 failing, the same 81 by name as main
40b7431 (3083 tests; the sandbox-only failures); §140 alone 3104. Web 548/548 in local time and in
`TZ=Asia/Tokyo` (40b7431: 534). Mutants: every one that changes behaviour is caught, 85 for §140
and 47 for §141; two that only remove a second check of the same thing survive. **Not checked:**
a real push to a phone, and the whole thing with the switch really on.

**Go-live:** with §140, one restart. No web build of its own. The first start after it pushes the
approvals notice only if the switch is already on. **Next:** retire Discord's step 2, the channel
release.

