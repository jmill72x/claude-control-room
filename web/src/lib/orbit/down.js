// An alert that the Mac or JarvisOS is down was tapped while this page is open: its address, #down/ and a word,
// came to this page (docs/readme/when-jarvisos-is-down.md). The kept screen has the words for it
// (public/offline.js), and it comes when the page loads again, so the page does that, but only
// - once the server has left a small file unanswered: an alert may be tapped long after all is well;
// - with the kept screen there, or the browser's own error would stand in its place;
// - with nothing unsent and nothing being typed here, which a load would throw away.
// Else the page stays as it is, and its header says that the server can't be reached.
// The browser's side is orbit/downWatch.js; this is the order of it, checked by web/test/orbit-down.test.js.
import { isDownHash } from './page.js';

export const ASK_MS = 3_000;

// `hash` reads the address, `clear` puts the one from before there, `answers` asks the server and is true for
// an answer of its own, `kept` and `unsent` say what they are named for, and `reload` loads the page again.
export function createDown({ hash, clear, answers, kept, unsent, reload }) {
  let asking = null;
  async function look() {
    const at = hash();
    if (!isDownHash(at)) { asking = null; return; }
    if (asking === at) return;
    asking = at;
    const up = await answers(ASK_MS).catch(() => false);
    const go = !up && await kept().catch(() => false);
    if (asking !== at || hash() !== at) return; // he went elsewhere, or another alert was tapped
    asking = null;
    // Asked last, in the same moment as the load: he may have begun to type meanwhile.
    if (go && !unsent()) reload();
    else clear();
  }
  return { look };
}
