# A Cloudflare tunnel's secrets are recognised (built 2026-12-31, staged, not committed; needs a restart, no web build)

`server/lib/secret-shape.mjs` is the only such list in this repo. It has two: a short one for the chat, routine posts, local alerts, approval cards and the restart line, and a longer one for the files the page opens.

**In both lists**

- "a Cloudflare token": the five kinds with a prefix (`cfut_`, `cfat_`, `cfk_`, `cfoat_`, `cfast_`).
- "a Cloudflare tunnel secret": a connector's one-line token by its fixed start, wherever it stands; the secret after its own name; the credentials file and `cert.pem` in base64; `cert.pem` itself.

**In the files' list only**

- "an old Cloudflare key": the older tokens and keys are bare runs of letters and digits, so they count only after their own name. In the chat a false alarm refuses a reply, so it doesn't look for them.
- Any long `eyJ` run after TUNNEL_TOKEN or "service install", should Cloudflare change how a connector's token starts.

**Different from the lead's own scan, on purpose**

- A value after a name must hold a digit and a letter past f. So a git id, a long name in code and most paths are none. The scan before a commit stops them; there a false alarm costs a reworded line, here it hides a whole file.
- `cert.pem`'s first line alone is none, because notes quote it.

**Known and left:** a value on the line after its name, a long path with a digit and no dot or dash in it after the secret's name (a false alarm), a connector's token wrapped into short pieces, an old token in an `Authorization: Bearer` line is called "a bearer token". A message the owner writes himself is not checked, as before.

**Checked:** made-up values of each form, honest texts that look alike, lines of 1 MB, and a count over the repo's own files and the plans and reports kept on the machine: no text is newly hidden. **Not checked:** the stored chat, a real token.

**Open:** the lead's chat channel checks a reply by its own list first, and that one doesn't know a tunnel's secrets yet. With this server up, he is told that the reply was refused. A reply kept while the server was down is refused later and dropped with a line in the channel's log only, so the channel's list should learn the same shapes.
