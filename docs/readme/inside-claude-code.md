### Inside Claude Code: the mod

`mod/` is a Claude Code mod that shows the same board as a side pane in a
Claude Code session, and prints it as text with `/control-room summary` where no
pane can draw. It reads and writes only through this server's API, the same way
the web page does. See [mod/README.md](../../mod/README.md) for loading it, the
commands, and where it draws.

