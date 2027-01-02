// Which post of the Feed an alert is about, so that a tap on its notification opens that very
// post (docs/readme/a-tap-opens-the-post.md). The alert's sender keeps the post first and then
// asks for the push, and says only whose it is. So it is the one post of that agent which was
// kept just now and which no alert was given yet. With none, or with two that could be it, the
// answer is null and the tap opens the Feed, as it always did: never a guess at another post.
//
// Only the post's id leaves here (lib/feed.mjs makes it, a hash), never a word of the post, and
// nothing is logged. An alert never waits longer than WAIT_MS for it, and never fails by it.
export const POST_ID = /^[0-9a-f]{16}(?:-[1-9]\d{0,3})?$/;
// How long before the alert a post may have been kept.
export const JUST_NOW_MS = 30e3;
export const WAIT_MS = 1500;

// The address in the push: the Feed at the post, or the Feed.
export const feedAt = id => (typeof id === 'string' && POST_ID.test(id) ? `#feed/post/${id}` : '#feed');

// `feed()` answers the reader (lib/feed.mjs), or null while there is none.
export function createPostFinder({ feed = () => null, now = Date.now, waitMs = WAIT_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const given = new Map(); // a post's id -> its time, for as long as it could be found again
  return async function find(agent) {
    const at = now();
    const recent = when => at - when <= JUST_NOW_MS;
    let timer = null;
    try {
      const late = new Promise(resolve => { timer = setTimer(() => resolve(null), waitMs); timer?.unref?.(); });
      const view = await Promise.race([feed()?.read({ fresh: true }), late]);
      for (const [id, when] of given) if (!recent(when)) given.delete(id);
      const mine = (view?.posts ?? []).filter(p => p.agent === agent && p.at <= at && recent(p.at) && !given.has(p.id));
      if (mine.length !== 1 || !POST_ID.test(mine[0].id)) return null;
      given.set(mine[0].id, mine[0].at);
      return mine[0].id;
    } catch {
      return null;
    } finally {
      clearTimer(timer);
    }
  };
}
