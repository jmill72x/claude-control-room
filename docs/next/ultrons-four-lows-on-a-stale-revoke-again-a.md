## 101. Ultron's four lows on §100: a stale Revoke again, a failed try again alerted on every tap, the landed alert's name, the Face ID path's kind (board 55d78cd7; merged as main 44e76e5, seen 2026-12-15; built on `pepper/devlows3-lows`; live with the next restart and web build)

1. **Revoke again on a list loaded before a restart revoked an active device or key in one
   tap.** A restart reads the files, where a held revoke never was, so the device (or key)
   is active again and the server's `unwritten` is empty; the page's stale Revoke again
   sent the plain DELETE, which revoked it with no Confirm. Revoke again now sends
   `?again=1` (`revokePath` in `web/src/lib/orbit/chat.js`, through `chatApi.js` and
   `useChat.js`), and both stores take `revoke(id, by, { again: true })` as "try a held
   revoke's write, nothing else": not held, a 409 that says why
   (`REVOKE_AGAIN_WORDS` / `KEY_REVOKE_AGAIN_WORDS`: "nothing was revoked: the revoke
   this list showed no longer holds (the server restarted since), so the device is paired
   again; revoke it from the list, with Confirm", or "nothing to try again: that revoke is
   on file already"), an id that is no row a 404. The device route never opens a Face ID
   ask for `again` (a held device is revoked, so it holds no passkey; the store decides).
   The sheet's 409 or 404 on a Revoke again loads its list again, so the row shows its
   plain Revoke. A first revoke (Confirm) and `chat-pair shortcut-revoke` send no mark and
   are as they were. **Found on the way:** the sheet loads its lists again on most
   re-renders of the Chat tab (its `load` depends on the hook's `chat` object, a new one
   each render), so a reopened stream after a restart usually refreshes a stale list
   first; the window was a tap before that, or a refresh that failed. The server-side
   mark closes it whatever the page does.
2. **A try again that failed as well pushed an alert on every tap.** The stores now mark
   such an event `repeat: true` (a held id whose write fails again; for keys, in
   `writeRevokes`, by name at the Mac too), and the chat's event handler
   (`server/lib/chat-events.mjs`, `isRepeat`) logs it and pushes nothing. Its line ends
   "tried again and still not written (alerted at the first failure only)", with who
   tried for a device. Per id, the first failure alerts, the rest are logged.
3. **The landed alert named the last one who tried again.** A held revoke keeps who made
   it: `unwritten` is set only at the first failure. The `retried` event still names who
   tried again (it is that try's own).
4. **The Face ID path's done-on-507 matched the answer's shape only.** `handle` in
   `server/lib/machine-asks.mjs` now also requires `a.kind === 'revoke'`; any other kind
   whose run answers that shape ends **failed** (409 "Face ID passed, but it could not be
   done: …"), status 507 in its outcome.

**Files.** `server/lib/chat-devices.mjs`, `server/lib/shortcut-keys.mjs`,
`server/lib/chat-routes.mjs`, `server/lib/shortcut-routes.mjs`,
`server/lib/chat-events.mjs`, `server/lib/machine-asks.mjs`, `web/src/lib/orbit/chat.js`,
`web/src/orbit/chatApi.js`, `web/src/orbit/useChat.js`, `web/src/orbit/Chat.jsx`,
`README.md` (the devices route, "Shortcut keys"), this section. Tests:
`server/test/revoke-unwritten.test.mjs` (2 new; 2 changed for `repeat`; a `restart`
helper), `server/test/passkey-asks.test.mjs` (1 new: `?again=1` on the last holder opens no
ask), `server/test/machine-asks.test.mjs` (1 new), `web/test/orbit-devices.test.js` (1
new), `web/test/orbit-machine-ask.test.js` (the hook's pinned line).

**Checked (2026-12-14).** Server 2,568 of 2,568 in local time, under `TZ=Asia/Tokyo` and
under umask 077 (2,564 before: four new tests); web 464 of 464 in both zones (463 before);
`oxlint` on the touched page files: clean. 26 mutants plus two no-change baselines in a
scratch copy, all 26 caught (each store's and route's `again`, both 409 words, the 404,
the route's no-ask rule, the page's path, both Revoke again buttons, the API's options,
the stale test; the handler's `isRepeat`, both stores' `repeat`, its words; the first
`by` in both stores; the ask's kind). A scratch build (the live `web/dist` untouched)
served by a scratch server with a held device and key, in headless Chrome at 390 px: the
server restarted (files read again) while the sheet kept its old lists, Revoke again on
each showed the 409's words, revoked nothing, told nothing, and the lists came back with
a plain Revoke; both DELETEs carried `?again=1`; no sideways scroll, no page errors.
**Not checked:** Safari/WebKit (none on the mini), a real restart of the live service with
a held revoke, a real alert post.

**Go-live (after C&P).** One Control Room restart with no agent runs going, and one web
build. Either order is safe: the old page sends no mark, so on the new server it behaves
as today (the stale-tab hole stays open until the build); the new page's `?again=1` on the
old server is ignored, as today. The alert cap and the landed name need only the restart.
To go back: revert, restart and build.

