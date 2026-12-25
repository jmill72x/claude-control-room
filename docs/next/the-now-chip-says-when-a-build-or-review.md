## 137. The Now chip says when a build or review is stopped on your OK: "1 build, waiting on your OK 40 min", amber (board 4a8037e0, JarvisOS 1, the home screen; built 2026-12-21 off main ffbe55d as a patch; page only, a web build takes it live)

**Why.** §129 put the builds and reviews in the band's Now chip, but a build sitting on an
approval card still read "1 build", green, as on the 12-13 and 12-18 nights. The Now tab
already marked that row "waiting on your OK" (board c096fc21); the band, which Jeff sees
first, did not.

**What it does (page only, `web/`).**
- The chip: "1 build, waiting on your OK 40 min"; "2 builds, both waiting on your OK
  40 min"; "3 builds, 1 review, all waiting …"; "2 builds, 1 review, 1 waiting on your OK
  40 min". The time is the oldest card's among the builds and reviews. The chip's dot turns
  amber (`warn`); a lead that is down still reads red.
- The details' Running row names who is held: "building: Quill (waiting on your OK
  1 h 05 min), Forge · reviewing: Judge", amber dot and amber state words.
- Only builds and reviews count. A card on a helper's run, the lead's own card (no row) or a
  run that left changes nothing here; the Now tab's note and Needs you still show those.
- How: `nowFromPayload` passes `okWaits(payload)` (the Now tab's list) to `nowChip`;
  `runKinds(live, roster, waits)` adds `held` (counts, oldest `since`, per agent) by matching
  a wait's `row` to the run's `id`, as `liveRows` does; `heldWords`, `kindLine(k, now)`,
  `runningRow(chip, now)`; `orbit.css` gets `.o-tone-warn` for the dot and the row's state.

**Works on any server.** A server without `approvalWaits` (or with waits that carry no
`row`) holds nothing, and one without kinds shows no builds piece at all: the band reads
as before. The Now tab's subtitle is unchanged.

**Checked.** Web 501/501 in local time and in `TZ=Asia/Tokyo` (ffbe55d: 495/495; 6 new
tests in `orbit-live.test.js` and `orbit-now.test.js`, two exact-shape asserts widened for
`held`); 30/30 mutants caught (28 + 2 no-op baselines) over the matching, the oldest-card
choice, the words, the tone order, the payload wiring and the CSS; oxlint clean; `vite
build` to a scratch `--outDir`. Server suite 3063 tests, 82 failing, the sandbox-only
count of today's base (no server file changed). **Not checked:** a headless look, Safari,
real devices, and a live build on a card.

**Go-live:** C&P, then a web build (`cd ~/Projects/claude-control-room/web && npm run
build`). No restart.

**Open:** whether the chip should also say the target ("1 of 2 builds") is still Jeff's
and Jarvis's call (§129).

