# An idle lead is no question (built 2027-01-02, staged, not committed; needs a restart and a web build)

The devices got "1 session is waiting on you" five to ten minutes after the lead finished a turn, by day and at night, though nothing was asked. Claude Code's
`idle_prompt` comes a minute after every finished turn, and a wait of any kind became an alert once it was five minutes old. How it works now:
[A session waiting on you](../readme/a-session-waiting-on-you.md).

- **Decided in one place,** the view of `server/lib/needs-you.mjs` (`rest`), which the alerts, the cards in Needs you and the morning's words read. The list itself is unchanged,
  and so is what the idle wake-up reads (the approval waits).
- **The trap:** an idle notification replaces a permission wait of the same session in the list. A subagent's prompt that opens within a minute of the lead's last turn was so told only
  as "idle", and would have gone silent with it. Such a wait has `hides: true` and alerts as before.
- **Needs you had the same false entry,** "… is waiting on an idle prompt", for up to 30 minutes after each turn. It is gone there too; that one line is the web build.

**Left:** while `hides` is set the page says "an idle prompt" and not which prompt it is, as before. Keeping the permission wait in the list instead would be better, but it changes what holds the
idle wake-up.
