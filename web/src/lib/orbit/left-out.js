// The line under the message box on what could not be added ("Couldn't read IMG_1.heic: …"). The photo it is
// about is gone, so the line is all that tells him. It is kept in the tab's own storage: a page that loads itself
// again for a new build (build.js) says it still, until he closes it, picks a file again or sends (out-box.js).
// The file itself is never kept, and the line goes when the device is no longer paired, or with the tab.
// Checked by web/test/orbit-left-out.test.js.
export const LEFT_OUT_KEY = 'jos.left-out';
const MOST = 1000; // characters

// `store()` answers the storage; one that is refused leaves the line in the page alone, as before.
export function createLeftOut({ store }) {
  return {
    read() {
      try {
        const words = store().getItem(LEFT_OUT_KEY);
        return typeof words === 'string' && words.trim() !== '' ? words.slice(0, MOST) : null;
      } catch { return null; }
    },
    write(words) {
      try {
        if (words === null) store().removeItem(LEFT_OUT_KEY);
        else store().setItem(LEFT_OUT_KEY, words.slice(0, MOST));
      } catch { /* this page only */ }
    }
  };
}
