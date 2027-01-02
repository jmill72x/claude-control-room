// sendAlert's device leg (notify.mjs; board e5157761, Retire Discord Phase 1, Ultron's
// 12-15 M5): with the Discord switch on, or a post the poster kept in the feed instead of
// sending, the alert's fixed words go to the paired devices (lib/chat-push.mjs,
// alertCopy), so the one channel the server's alerts had for their details is not just
// gone.
//
// What counts as delivered (the spec's M2, Jeff's pick with the planner and Ultron): only
// a push that the push service took for at least one device. A push still going after
// `waitMs` (pending), push off, no device paired, a 429 or any other refusal for every
// device, a send the queue dropped, and a throw are all not delivered, so a caller that
// retries (the notifier, sendAlertOrThrow's callers) tries the alert again. A pending push
// that lands later may then reach the phone twice; that is the price of never counting a
// push nobody saw.
//
// `feed` is the agent whose Feed the poster kept the alert in, when it did: a tap then opens that
// very post where it can be told (`findPost`, lib/feed-post.mjs).
//
// `push()` answers the push service's `alertCopy(ntfyTitle, { priority, post })`, or null while
// the chat or push is off; it is asked at each alert, because the chat starts after the
// alerts can. Answers `{ delivered, push, tried, reached }`, `push` one of 'on' (it
// answered: see `reached`), 'pending', 'off' or 'failed'.
export const DEVICE_LEG_WAIT_MS = 15e3;

export function createAlertDeviceLeg({ push = () => null, findPost = async () => null, waitMs = DEVICE_LEG_WAIT_MS, setTimer = setTimeout, clearTimer = clearTimeout, log = console.error } = {}) {
  const none = how => ({ delivered: false, push: how, tried: 0, reached: 0 });
  return async ({ ntfyTitle = null, priority = 'default', feed = null } = {}) => {
    let send;
    try { send = push(); } catch { send = null; }
    if (typeof send !== 'function') return none('off');
    let timer = null;
    const late = new Promise(resolve => {
      timer = setTimer(() => resolve('late'), waitMs);
      timer?.unref?.();
    });
    const go = async () => {
      const post = feed === null ? null : await findPost(feed).catch(() => null);
      return send(ntfyTitle, { priority, ...(post ? { post } : {}) });
    };
    try {
      const r = await Promise.race([go(), late]);
      if (r === 'late') return none('pending');
      if (r?.off === true) return none('off');
      const tried = Number.isInteger(r?.tried) && r.tried > 0 ? r.tried : 0;
      const reached = Number.isInteger(r?.reached) && r.reached > 0 ? Math.min(r.reached, tried) : 0;
      return { delivered: reached > 0, push: 'on', tried, reached };
    } catch (err) {
      // An errno-style code or a plain error class name, never an error's own text.
      const code = [err?.code, err?.name].find(c => typeof c === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(c)) ?? 'error';
      log(`push: an alert's device copy failed (${code})`);
      return none('failed');
    } finally {
      clearTimer(timer);
    }
  };
}
