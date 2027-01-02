### A video in Chat (built 2027-01-02; page and server)

A short MP4 on a message of Jarvis's plays in the thread, where a picture would stand.

- **Only from Jarvis.** `POST /v1/reply` takes `{ name, type: "video/mp4", data }` among its files (four a message, as before). Both must hold: the type says
  `video/mp4`, and the bytes begin with a whole `ftyp` box of an MP4 video brand (isom, iso2, iso4, iso5, iso6, avc1, mp41, mp42, M4V). A .mov and an .m4a are
  refused (415). What the page and a Shortcut may send is unchanged: no video.
- **10 MB at most,** the cap of every file here (413 above it). The reply's body limit and the channel are made for four files of that size. A few seconds at 1080p are about 2 to 5 MB.
- **Kept and given as a picture is:** under a random id, 90 days, to paired devices alone, `no-store`, `nosniff`, and a sandbox policy, so it is never a page of this origin.
- **Opened by its address alone** it is a download under its name, as a PDF is. A `<video>` takes no notice of that header.
- **Byte ranges,** as for voice notes (`lib/file-part.mjs`, which reads only the part asked for from the disk), since Safari plays nothing without them: 206 with the part, 416 for one that starts past the end. Several ranges at
  once, or one that runs backwards, get the whole file, as HTTP allows. Pictures and documents have no ranges, as before.
- **In the thread:** the system's own controls, muted at first, in place. One of up to 10 seconds plays by itself and repeats while at least half of it is on the screen. It doesn't with Reduce
  Motion on, and the page never starts one he turned the sound on for. A longer one waits for his tap.
- **One square box for every video,** 300 px at most. Its own shape is known only once it has loaded, and the thread would jump then. A wide one has a plain band above and below.
- **Under it stands the chip of any file,** with its name and size. A tap shares it in the Home Screen app and downloads it in a browser, by a link ([a file in Chat](a-file-in-chat.md)). In the Home Screen app no link to the video is drawn.
- **One that did not play** says so in the same box, and a tap there tries again: a lost connection, such as a restart of the server, is enough to stop a good one. The page never tries again by itself. The chip stays.
- **Nothing keeps it:** the service worker answers only page openings and its own two files. The page's policy needed no change: `default-src 'self'` covers a video of this server, and no other.
- **A page from before** shows the chip alone, "Tap to share" or "Tap to download". A server from before refuses the reply with a 415, so the server goes live before the channel sends one.

Code: `sniffVideo` and `putAttachment` in `server/lib/chat-store.mjs`, `web/src/lib/orbit/video.js`, `web/src/orbit/VideoFile.jsx`, `video-file.css`.
Tests: `server/test/chat-video.test.mjs`, `web/test/orbit-video.test.js`.
