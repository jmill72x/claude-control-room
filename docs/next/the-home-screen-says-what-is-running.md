## 129. The home screen says what is running: builds and reviews in the Now chip and on the Now tab (board 4a8037e0, JarvisOS 1, the home screen; built 2026-12-17 on `pepper/home-next`, off main 21bbfea; merged as main 56b42cf, web built 2026-12-18, live)

**Why this slice.** The design's phases are all on main: 1a acks, 1b the home layout (Now
chip, Needs you, Today's routines, the manifest), the 11-to-5 home merge (800b70a),
Phase 2 the Feed tab and Phase 3 approvals as buttons (§10). What Jeff sees first is the
band's Now chip, and on 12-17 his standing rule became "2 builds at all times" (board
1defcada, §128). The chip said who had made a request in the last 5 minutes, not whether
anything was being built, and a review looked the same as a build. §128 gives each live
run a `kind`; this puts it where Jeff looks.

**What it does (page only, `web/`).**
- The Now chip, right after the lead: "2 builds, 1 review", "1 build", "no builds, 1
  review" or "no builds". An `other` run (a helper, a routine's run, the lead's own type)
  is left out of the chip.
- The chip's details open on a Running row: "building: Quill, Forge · reviewing: Judge"
  (each agent once, newest start first), or "no build or review is running"; green while a
  build runs, grey otherwise.
- The Now tab: a "Build" or "Review" mark beside the agent's name (the P2 chip's colours,
  which hold in dark mode), and the card's line "4 running: 2 builds, 1 review, 1 other ·
  each minute".
- `src/lib/orbit/live.js`: `RUN_KINDS`, `runKind`, `KIND_MARKS`, `runKinds`, `kindLine`,
  `liveRows`' `kind`, `liveSummary(live, roster)`; `src/lib/orbit/now.js`: `nowChip`'s
  `live`, `runningRow`; `Live.jsx`, `Agents.jsx`, `orbit.css` (`.o-live-kind`).

**Works without §128.** The page never works a kind out itself (which agents review is
config's `roster.reviewers`, never on the page). Until §128 is live every row lacks
`kind`, so the chip, the tab and the details read exactly as on main. A list cut at 20
(`more`) is also "not known", never a smaller count. One case shows on main's server
too: with no live run at all there is no row to say whether the server sends kinds, so
the chip reads "no builds" on any server. That is true on either one, so it was kept. No
file overlaps §128's branch except NEXT.md, where both sections append at the end (a
conflict whose fix is to keep both, §128 first).

**Checked.** Web 482/482 in local time and in `TZ=Asia/Tokyo` (main 21bbfea: 472/472;
the 10 new tests are in `orbit-live.test.js` and `orbit-now.test.js`); server suite
2856/2928 in the agent sandbox, the same 72 sandbox-only failures (sips, chat-pair, the
feed folder's owner checks) as main 21bbfea run the same way, and no server file
changed; 28/28 mutants caught (two no-op baselines pass) over the helpers, the JSX
wiring and the CSS rule; oxlint clean; `vite build` to a scratch `--outDir`, the live
`web/dist` untouched. **Not checked:** a headless look (the agent fence refused the
check's time-limit wrapper, so the browser check never ran), Safari, real devices.

**Go-live:** C&P, then a web build. It is safe before or after §128 (above). After both:
the chip should read "N builds" with the lead's runs going, and Ultron's reviews should
show as "Review" on the Now tab, once Jarvis has put `roster.reviewers` in config.

**Open:** whether the chip should say the rule's target ("1 of 2 builds") belongs with
Jeff and Jarvis: the 2 is the lead's style, not anything the page or the server reads.

**Next slice:** built 2026-12-21, §137 (a build or review stopped on a card says so in
the chip).

