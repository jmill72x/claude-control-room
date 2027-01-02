### A session waiting on you

`POST /api/ingest/needs-you` takes the JSON a Claude Code hook receives on stdin and
records that the session it names waits for a person, or has moved on. It reads
`hook_event_name` (`Notification` opens a wait; `PermissionRequest` names the tool a
prompt asks about; `PostToolUse`, `PostToolUseFailure`, `UserPromptSubmit`, `Stop`,
`SubagentStop` and `SessionEnd` end one; anything else is 400), `session_id` (kept, in
memory only, to match the clear), for a Notification its `notification_type`
(`permission_prompt`, `idle_prompt` and `elicitation_dialog` open a wait; any other type,
such as `auth_success`, ends one), `at`, when the hook ran (whole milliseconds since 1970;
optional), and, each optional: `agent_id` (set when a subagent's hook fires; kept only as
a short hash; null is the session's own thread, and no key at all says nothing), `tool_name` and `duration_ms` (how long the tool ran, leaving out the
prompt). An odd value in any of those three is read as absent, never a 400, so the post
still counts and falls back to clearing as before (a tool name may run to 200 characters,
for long MCP names; any non-empty agent id is hashed). The message text, the tool's input
and response, the transcript path and the working directory are never read, and the hook entry below filters them out before
sending (a body of exactly those seven fields, with null for the ones an event has none
of, is the normal case).

**Which tool use ends a permission wait** (board 9fb32c4d). Subagents post their hooks
under their session's id, so "any PostToolUse ends the wait" let a background helper's
tool call clear the lead's prompt 0.3 s after it opened (2026-11-12, a 17-minute wait
that never alerted). The exact match would be the tool use's id, but no hook that sees a
prompt carries one (Claude Code 2.1.330: `Notification` names only the session,
`PermissionRequest` the tool and, from a subagent, `agent_id`). So the server matches as
closely as the hooks allow. A `PermissionRequest` notes an ask: this thread (the subagent
by `agent_id`, or the session's own) asked for this tool, at `at`. A `PostToolUse` or
`PostToolUseFailure` answers the oldest ask of the same thread for the same tool whose
call started (`at` less `duration_ms`) no earlier than the ask; a call of the same thread
that started 10 s or more after an ask ends it too (a denied prompt writes no
PostToolUse, so the thread's next call says it moved on). `Stop` and `UserPromptSubmit`
end the session's own thread's asks made before them, `SubagentStop` that subagent's, and
`SessionEnd` all. A subagent stopped from outside (TaskStop, as Jarvis's Stop button
does) sends no `SubagentStop` in 2.1.330: the aborted run skips its stop hooks. So each
minute the sessions pass also ends a subagent's asks made before its transcript's final
answer or its interruption mark (`[Request interrupted by user`), matched by the agent id
in the transcript's file name; a run stopped without the mark keeps its ask until the
30 minutes lapse. A permission wait ends with the session's last ask, answered or ended. With no ask known
(the entries from before 2026-11-21, which send no tool, or a restart between the ask and
its Notification, which Claude Code sends a few seconds after the prompt shows), any of
the clearing events ends it, as before. An idle or question wait is the session's own,
so a subagent's tool call leaves it alone. What this can't tell apart: two calls of the
same tool in the same thread at once, one asked and one not, when the one not asked
started after the ask (its permission check took longer). The hooks run
async, so their posts can land out of order: a "waiting" post arriving after the clear
that followed it would leave a stale card. So the server keeps the newest `at` it has
taken for each session (in memory, for 30 minutes, at most 200 sessions) and ignores an
event older than that, answering `{ ok: true, open, stale: true }` and logging it
(`needs-you: Notification (permission), older than the last event seen, ignored, 0 open`).
An event with no `at` can't be ordered, so it is always taken, as before. A subagent's
event is checked against that time but never moves it (its thread runs beside the
session's, so its newer posts say nothing about the order of the session's own prompt
and turn), an ask is never stale, and an old post whose call answers the session's last
ask still ends the wait (the times were compared on the ask). At most 20 waits
are kept, each dropped on its clear or after 30 minutes. A restart forgets them all but the
permission waits (below, "Permission waits survive a restart").

**A permission wait still held outlives the 30 minutes** (board e7427be1, 2026-11-26: the
lead's own Bash prompt waited 18:31 to 20:02, and its wait lapsed at 19:01). Each minute
the sessions pass reads each permission wait's thread in its transcript: the session's
own transcript for the lead's thread (and for a wait with no ask known), the subagent's
file (`agent-<id>.jsonl`, matched by the id's hash) for a subagent's. A request that thread
wrote after the ask (or, with no ask, after the wait opened) means the prompt was answered
somewhere and the thread went on: the ask, or the wait, ends (log: `needs-you: the
transcripts show 1 ask answered and 0 permission waits over (a request written after it),
1 open`). No newer request marks the wait held; a held wait lives on past the 30 minutes
while a pass in the last 3 minutes saw it held, for 12 hours at most, and its asks and
order time live with it. A wait whose thread's transcript is not read (a session outside
the transcripts' folders, an unreadable file) lapses at 30 minutes as before.

**Permission waits survive a restart of this server** (board cf9b6496, 2026-11-26). Before,
a card opened before a restart was unknown until its session's next hook event, and a lead
blocked on a prompt sends none: Needs you stayed blank, the reminder never went and the
idle wake-up was not held. The chat's cards can't rebuild one (they are in memory too, the
message log never says which were answered in the terminal or Discord, and no card names
its thread), nor can the transcripts alone (a thread stopped at a prompt and one running a
long tool both end in a tool use with no result). So the store writes what it knows of its
permission waits to `server/data/needs-you.json` (0600, through a temp file and a rename, on
each change and each sessions pass): `{ version: 1, at, waits: [{ sessionId, since, hint }],
asks: { <session id>: [{ agent, tool, at, vied? }] } }`, the session id, the wait's start, the tool
hint, and that session's asks (the thread's hash, the tool's name, when), never a tool's
input. An ask under three minutes old is kept before its wait opens too, and comes back beside newer ones. At start the file is read before anything can write it, and the first sessions pass
puts back the waits of a file written at most 3 minutes before this start (a longer gap
means hook events may have been lost while the server was down), each marked held, for a
session with no wait of its own yet; the same pass's transcript check then judges each as
it does every minute, so a prompt answered while the server was down ends at once and one
still held lives on (log: `needs-you: 1 permission wait put back from before the restart (1
ask), checked against the transcripts now`). Idle and question waits are not kept. This
reads the hooks the same with the 2026-11-12 entries (no asks: a put-back wait is judged on
the session's own thread from its start, and any tool use in the session still clears it)
and with section 28's entries in NEXT.md (its ask comes back, so only its own thread's tool
use clears it). Not covered: a wait opened and answered while the server was down, and a
second thread's ask in a session whose wait is listed once (the file keeps the session's
asks, but a wait whose oldest ask is answered still ends with the session's last ask).

`/api/dashboard` sends them as `needsYou: [{ who, kind, since, key }]`: `who` is the
roster name of the agent whose session it is (the lead's session by its `agent-name`, a
`--agent` run by its `agent-setting`), or null for a session nobody on the roster owns;
`kind` is `permission`, `idle` or `question`; `key` is a short hash of the session id. A
`permission` wait also carries `tool` (a fixed label: `Bash`, `Read`, `Edit`, `Write`,
`Glob`, `Grep`, `NotebookEdit`, `WebFetch`, `WebSearch`, `Agent`, `Task`, else `an MCP
tool` or `a tool`; null when unknown) and `run` (the roster name of the subagent that
asked, `a subagent` for one not on the roster, null for the session's own thread): from
the oldest ask, or, for a lead's wait whose hooks name no tool, from the chat's newest
open card relayed in the two minutes before it opened. Needs you shows such a wait as an
approval card ("Jarvis is waiting on an approval card (Bash)"). The Agents card's Now tab
reads the merged approval waits instead, the chat's cards included (`approvalWaits`; see
"Approval cards left waiting", below). A prompt answered in JarvisOS leaves the wait once the
answer has arrived, though the call may run on ("Once a card is answered here", below).
A wait older than 5 minutes is an alert of kind `needs-you` ("Jarvis is waiting on a
permission"), pushed as a count ("1 session is waiting on you"), never with a name. **The
lead's own idle wait is none:** Claude Code says `idle_prompt` after every finished turn, so
it asks nothing, and the lead's questions come as chat messages with their own push. Such a
wait has `rest: true` in `needsYou`, and no alert, no card in Needs you and no morning line
(only for a session known by its name to be the lead's). An idle wait that took the place of
a prompt still open in its session has `hides: true` and alerts like a prompt. Another
session's idle wait alerts by day as before, and from 23:00 to 07:00 without a sound (its
priority is `low` then); permission prompts and questions sound at any hour. The
service log gets one line per event (`needs-you: Notification (permission), 1 open`;
`needs-you: PostToolUse (Bash, a subagent), 1 open`), never with an id.

The hook is global in `~/.claude/settings.json`, so every Claude Code session on the
machine posts, which is why the server matches the session rather than trusting a name.
Only the owner adds it (the dashboard never writes that file). The entry posts to the
ingest socket (see "What the ingest endpoints require"); `$HOME` is expanded by the shell
that runs the hook. Its `PermissionRequest` list is shown whole, as it stands merged: the
first item is the exact-command hook's synchronous Bash entry ("Approvals as buttons",
below), kept first and unchanged, and the second is this section's. Pasting the key by
hand with only the second item would drop the first, so on a machine that has the
2026-11-12 entries, `deploy/add-needs-you-matching.py` makes the change instead (a dry run
by default, printing only the change to `hooks`; `--apply` writes, after a backup): it
swaps the filter in the five needs-you commands, appends the three new entries, and
refuses unless the Bash entry is there, synchronous, and unchanged in its place after.
It reads the file without following a symlink, and leaves it alone when it changed between
the read and the rename (a session saved settings meanwhile: run it again). `--apply`
prints the backup's name (`settings.json.bak-` and the time); to undo, copy that backup
back, in a terminal, with that name for the stamp:

    cp -p ~/.claude/settings.json.bak-YYYYMMDD-HHMMSS ~/.claude/settings.json

The script is not needed for the name of who asked on a card: that comes from Jarvis's own
prompt-wait hook ("What this card is", For).

Tested on fixture copies (`server/test/add-needs-you-matching.test.mjs`), never on the
real file:

```json
{
  "hooks": {
    "Notification": [{ "matcher": "permission_prompt|idle_prompt|elicitation_dialog", "hooks": [{ "type": "command", "async": true, "command": "/usr/bin/jq -c '{hook_event_name,session_id,notification_type,agent_id,tool_name,duration_ms,at:(now*1000|floor)}' | /usr/bin/curl -q -s -m 3 --noproxy '*' --unix-socket \"$HOME/.local/state/jarvis-os/ingest.sock\" -X POST http://localhost/api/ingest/needs-you -H 'Content-Type: application/json' -d @- >/dev/null || true" }] }],
    "PermissionRequest": [{ "matcher": "Bash", "hooks": [{ "type": "command", "timeout": 3, "command": "/usr/bin/jq -c '{hook_event_name,session_id,tool_name,command:.tool_input.command}' 2>/dev/null | /usr/bin/curl -q -s -m 2 --noproxy '*' --unix-socket \"$HOME/.local/state/jarvis-os/ingest.sock\" -X POST http://localhost/api/ingest/exact-command -H 'Content-Type: application/json' --data-binary @- >/dev/null 2>&1 || true" }] }, { "hooks": [{ "type": "command", "async": true, "command": "/usr/bin/jq -c '{hook_event_name,session_id,notification_type,agent_id,tool_name,duration_ms,at:(now*1000|floor)}' | /usr/bin/curl -q -s -m 3 --noproxy '*' --unix-socket \"$HOME/.local/state/jarvis-os/ingest.sock\" -X POST http://localhost/api/ingest/needs-you -H 'Content-Type: application/json' -d @- >/dev/null || true" }] }],
    "PostToolUse": [{ "hooks": [{ "type": "command", "async": true, "command": "/usr/bin/jq -c '{hook_event_name,session_id,notification_type,agent_id,tool_name,duration_ms,at:(now*1000|floor)}' | /usr/bin/curl -q -s -m 3 --noproxy '*' --unix-socket \"$HOME/.local/state/jarvis-os/ingest.sock\" -X POST http://localhost/api/ingest/needs-you -H 'Content-Type: application/json' -d @- >/dev/null || true" }] }],
    "PostToolUseFailure": [{ "hooks": [{ "type": "command", "async": true, "command": "/usr/bin/jq -c '{hook_event_name,session_id,notification_type,agent_id,tool_name,duration_ms,at:(now*1000|floor)}' | /usr/bin/curl -q -s -m 3 --noproxy '*' --unix-socket \"$HOME/.local/state/jarvis-os/ingest.sock\" -X POST http://localhost/api/ingest/needs-you -H 'Content-Type: application/json' -d @- >/dev/null || true" }] }],
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "async": true, "command": "/usr/bin/jq -c '{hook_event_name,session_id,notification_type,agent_id,tool_name,duration_ms,at:(now*1000|floor)}' | /usr/bin/curl -q -s -m 3 --noproxy '*' --unix-socket \"$HOME/.local/state/jarvis-os/ingest.sock\" -X POST http://localhost/api/ingest/needs-you -H 'Content-Type: application/json' -d @- >/dev/null || true" }] }],
    "Stop": [{ "hooks": [{ "type": "command", "async": true, "command": "/usr/bin/jq -c '{hook_event_name,session_id,notification_type,agent_id,tool_name,duration_ms,at:(now*1000|floor)}' | /usr/bin/curl -q -s -m 3 --noproxy '*' --unix-socket \"$HOME/.local/state/jarvis-os/ingest.sock\" -X POST http://localhost/api/ingest/needs-you -H 'Content-Type: application/json' -d @- >/dev/null || true" }] }],
    "SubagentStop": [{ "hooks": [{ "type": "command", "async": true, "command": "/usr/bin/jq -c '{hook_event_name,session_id,notification_type,agent_id,tool_name,duration_ms,at:(now*1000|floor)}' | /usr/bin/curl -q -s -m 3 --noproxy '*' --unix-socket \"$HOME/.local/state/jarvis-os/ingest.sock\" -X POST http://localhost/api/ingest/needs-you -H 'Content-Type: application/json' -d @- >/dev/null || true" }] }],
    "SessionEnd": [{ "hooks": [{ "type": "command", "command": "/usr/bin/jq -c '{hook_event_name,session_id,notification_type,agent_id,tool_name,duration_ms,at:(now*1000|floor)}' | /usr/bin/curl -q -s -m 1 --noproxy '*' --unix-socket \"$HOME/.local/state/jarvis-os/ingest.sock\" -X POST http://localhost/api/ingest/needs-you -H 'Content-Type: application/json' -d @- >/dev/null || true" }] }]
  }
}
```

Each hook filters before it sends: `jq` keeps the six fields the server reads and adds
`at` (jq's `now` is in seconds, hence `now*1000|floor`), so the message text, the tool's
input and response and the transcript path never leave the session (the server drops
anything else anyway). One filter serves every event: a field an event lacks comes out
null. The path is spelled out because a hook runs with a
short PATH: macOS ships `/usr/bin/jq` (checked on the Serve host); a Homebrew jq would be
`/opt/homebrew/bin/jq`, and there isn't one on that machine. curl is `/usr/bin/curl` for
the same reason, with `-q` first (no `~/.curlrc` is read) and `--noproxy '*'` (no proxy
setting in the environment applies). `"async": true` runs the hook
in the background so the session never waits on the post (the installed CLI, 2.1.321,
supports it: its hook schema has `async`, "runs in background without blocking", and the
hooks reference documents it); `SessionEnd` stays synchronous with a 1 s limit, since that
hook runs as the process leaves and shares a 1.5 s budget. The `Notification` matcher
names the three types that open a wait, so a sign-in or a plugin notice posts nothing. The
`PermissionRequest` entry here is async and prints nothing, so it decides nothing: it sits
beside the exact-command hook's synchronous `PermissionRequest` entry ("Approvals as
buttons"), as a second item of the same list. It opens no wait by itself (the
`Notification` does, as before), so a prompt answered within its first seconds never shows
on the page. Each command ends in
`|| true`, so the hook always exits 0 and the session goes on: without it, a curl that
can't reach the server exits 7 (curl's `-s` only silences curl's own messages), and the
pipe's status is curl's alone, so a jq failure was never seen either way. A post that
fails (no server, or jq's empty output, which the server answers with a 400) records
nothing; it leaves no trace in the session, only a missing line in the service log.

