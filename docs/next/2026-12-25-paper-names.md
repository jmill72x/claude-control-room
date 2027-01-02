# Papers, where they're named ("single pane" build 58, board f3cc77e0; built 2026-12-25 on top of builds 56, 57, 59 and 63, staged, not committed; needs a web build and a restart of the server, in either order: until the restart a name with a folder's own name before it stays as written)

A plan or a report that a message, a card or a post names is a chip with its title and folder, and a tap opens it over the page. What to say to Jeff: tap the name of a plan and read it right there; Close puts you back where you were. How it works is in [the README's section](../readme/paper-names.md).

**Choices**

- **A folder that is written has to agree, and a longer path is never a name** (the review's one medium: "Delete …/old/garden-plan.md?" read as the listed plan's title). The page never gets a folder's path, so it can compare one folder and no more. The server's list says the last part of each folder's path to a paired device (`last`), since the agents write `designs/x.md` and config may call that folder Plans. A word that could mean two folders, by either name, means neither.
- **Where he decides, file names stay as written.** Which message in Chat asks him is told by a question mark at a word's end or a line that starts with (a): in doubt it asks.
- **After a sheet closes the page takes no tap for 0.6 s,** by listeners on the window and no cover over the page: a cover would count as one with an approval card's buttons (`place.js`) and hold them longer.
- **A list of its own for the names,** not the one Files polls: this one is asked for only when a name is on the page. On the Feed tab that can mean the list is read twice; the server gives both the same answer.
- **Looked for once more after the minute.** The plan had the list kept a minute and no more. A file is mostly named seconds after it was written, so a list from half a minute ago would have left exactly that name as text.
- **The place is put back at Close,** not only left alone. A file takes minutes to read, and a thread at its end runs on when a message comes in.
- **One height for the sheet, whatever is in it.** Close does not move as the text arrives, nor when an approval card's line does; only the text scrolls.
- **The guard against a double tap covers everything in the sheet,** links in the file too, since the text can be there before the second tap.
- **Ask Jarvis is in the sheet,** as in Files.
- **A web address without its scheme** (`x.example/plan.md`) is no name: a folder with a dot in it is none that Files can have.

**A fault of build 51, found and closed here**

An item's number written as code in a link's label became a chip there, against its own rule, and drawing it failed: the whole page said that it could not draw itself, for as long as that message was in the thread. Any eight letters a to f and digits did it, a commit's too. A link now holds no chip of either kind, code or not (`markInline` in `id-names.js`), and both builds' tests have the case.

**Left**

- **`designs/x.md` meant for a folder Files does not list,** where a listed `designs` has a file of that very name: it shows the listed one. No agent's text says which it meant; the sheet has the folder and the name as written.
- **A name with its whole path** (`~/notes/designs/x.md`) stays text, also when it is right: the page can't tell it from another folder of that last name.
- **A card that waits for Face ID while he reads on another tab than Chat** is not in the sheet's line: only Chat's own stream has it.
- **The count needs build 56's server,** which knows the name `paper`; an older one refuses the whole send.
- Names inside a file; a file outside the folders Files lists; search; a line number after a name.
- **No row in Try it once.**
- **In three days:** does the count show `paper`?

**If this has to come out:** `PAPERS_ON = false` in `web/src/lib/orbit/paper-names.js` and a web build. Keep the change to `markInline`.

**Checked,** again after the review's four points, the folder's own name and the merge with builds 57, 59 and 63 (but for the breakages on the page, made before that merge). Web suite: all pass, 26 of them new. Server suite, one test new: the 81 known sandbox failures of the base, by name. Deliberate breakages: 83 of 84 caught in the code (the other changes nothing that can be seen), and 16 of 16 on the page. A real page over the real reader and routes at 390, 820 and 1440 px, light and dark, 348 checks: the new words of an item that asks as written and of one that does not as titles, closed and open (build 59); names as written in a question, on an item that asks and with another folder; two files of one heading; the second tap on Close over a box to type in, on both sheets; a made-up card that waits for Face ID, on both sheets, gone when its time is over; the chips in Chat, on a card and in a post; one request for the list and one for a file; a real copy; the sheet by finger, mouse and keys; an approval card that arrives while a file is read, in every size; the place kept at Close after a new message; a double tap; a file with a key in it, one too long, one that went before the tap; a name written before its file; 21 names in one message; a refused list; a device that is not paired; a tapped notification; contrast of 4.5 or more. The older page checks of Files and of answers pass. The one of items' names fails now and then under load, in one check, on the base as well: with names coming in above, the line being read moves 5 px (the cause was found and mended a day later: [names in the last places](2026-12-26-names-in-the-last-places.md)). The one of answers fails now and then in one timed check, on the base as well: a tap beside the sheet closes it a moment after the box in it grew.
**Not checked:** a real iPhone or iPad: Safari's scrolling inside the sheet and of the page behind it, its copy, a double tap by a finger, VoiceOver.
