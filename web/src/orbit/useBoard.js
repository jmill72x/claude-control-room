import { useCallback, useEffect, useRef, useState } from 'react';
import { archivedCopies } from '../lib/orbit/board.js';
import { RETRY_MS } from '../lib/orbit/awake.js';

// The board for the Orbit page: read once for both tabs, and saved with the
// protections the first dashboard's board had (its Lanes.jsx, removed with that
// page on 2026-11-18; this is now their only copy on the web side):
//   - every PUT carries the revision it was made from (If-Match), so a tab left
//     open since this morning can't write its copy over newer boards;
//   - saves go out one at a time, each with the revision the last one returned;
//   - a 409 or 428 re-reads the board and says the change was not saved;
//   - the board is re-read when the tab comes back into view, and every minute
//     while it is visible.
// One thing is new: after a save, the page takes the list the server returns,
// since the server may have added a `doneAt`. Not while another save is queued
// behind it, though: that one was made from the list on screen and brings its
// own answer.

const REFRESH_MS = 60 * 1000;
export const STALE_MESSAGE = 'The board changed elsewhere, so that change was not saved. This is the current board; make it again.';

// No answer in this long is none: saves go one at a time, so one that never ended would hold every later
// one back, and the re-read with them, until the page was loaded again. A read's answer has to begin in
// ANSWER_MS. Whatever carries the whole board, a save both ways, has SAVE_MS: on a weak mobile line it is slow.
export const ANSWER_MS = 30 * 1000;
export const SAVE_MS = 90 * 1000;
const late = e => e?.name === 'TimeoutError' || e?.name === 'AbortError';
const wordsOf = e => (late(e) ? 'JarvisOS did not answer in time.' : e.message);
// The Mac may have taken it all the same, so this never says that it was not saved.
export const LATE_MESSAGE = 'JarvisOS did not answer in time, so it isn\'t known whether that change was saved.';
export const LOOK = ' This is the board as it is now: look, and make the change again if it is not there.';
export const NO_LOOK = ' The board could not be read either, and is shown as it was before.';

async function fetchBoard() {
  const at = Date.now();
  const stop = new AbortController();
  const endIn = ms => setTimeout(() => stop.abort(new DOMException('no answer in time', 'TimeoutError')), ms);
  let timer = endIn(ANSWER_MS);
  try {
    const res = await fetch('/api/todos', { cache: 'no-store', signal: stop.signal });
    clearTimeout(timer);
    timer = endIn(SAVE_MS);
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error ?? `HTTP ${res.status}`);
    }
    const body = await res.json();
    if (!Array.isArray(body)) throw new Error('the server did not return a list');
    return { list: body, etag: res.headers.get('ETag'), at };
  } finally { clearTimeout(timer); }
}

// The done-lane archive (board 17924110): a page of it, { days, total, items }, newest
// finished first, read when the Done lane's Show archived is opened and as more is
// asked for, never on the minute timer (it only grows).
// With `id`, the archive's copies of that one item.
export async function fetchArchive({ offset = 0, limit = 20, id = null } = {}) {
  const res = await fetch(`/api/todos/archive?offset=${offset}&limit=${limit}${id === null ? '' : `&id=${encodeURIComponent(id)}`}`, { cache: 'no-store' });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  if (!body || !Array.isArray(body.items)) throw new Error('the server did not return the archive');
  return { days: Number.isInteger(body.days) ? body.days : null, total: Number.isInteger(body.total) ? body.total : body.items.length, items: id === null ? body.items : archivedCopies(body.items, String(id)) };
}

// randomUUID exists only in a secure context, and the tailnet serves this page
// over plain HTTP, so there is a fallback: an id that is unique on this board,
// which is all the server asks of one.
export const newId = () =>
  globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function useBoard() {
  const [todos, setTodos] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  // The list as of the last change, optimistic ones included, for the next save
  // to build on even before React re-renders.
  const latest = useRef([]);
  const etag = useRef(null);
  const epoch = useRef(0);
  const chain = useRef(Promise.resolve());
  const inFlight = useRef(0);

  // When the server last said that this is the board: the time that read, or that save, began.
  // A re-read that fails leaves it as it was, so its age is what tells an old list.
  const [readAt, setReadAt] = useState(null);
  const lastRead = useRef(null);
  const retry = useRef(null);

  const show = list => { latest.current = list; setTodos(list); };
  const good = at => { lastRead.current = at; setReadAt(at); };
  const adopt = ({ list, etag: tag, at }) => {
    etag.current = tag;
    epoch.current += 1;
    show(list);
    setLoaded(true);
    good(at);
  };

  const refresh = async () => {
    if (inFlight.current > 0) return;
    clearTimeout(retry.current);
    try {
      const board = await fetchBoard();
      if (inFlight.current > 0) return;
      // One that began before the last good read or save, and came after it, is older news.
      if (lastRead.current !== null && board.at < lastRead.current && lastRead.current <= Date.now()) return;
      if (board.etag && board.etag === etag.current) { good(board.at); return; }
      adopt(board);
      setError(e => (e?.startsWith('Could not load') ? null : e));
    } catch {
      // A failed background re-read leaves the list as it is, and `readAt` with it. It is tried
      // again soon; the next save or the first load says what is wrong.
      clearTimeout(retry.current);
      retry.current = setTimeout(() => { if (document.visibilityState === 'visible') refreshRef.current(); }, RETRY_MS);
    }
  };
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const board = await fetchBoard();
        if (!cancelled) { adopt(board); setError(null); }
      } catch (e) {
        if (!cancelled) setError(`Could not load the board: ${wordsOf(e)}`);
      }
    })();
    const onShow = () => { if (document.visibilityState === 'visible') refreshRef.current(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    window.addEventListener('pageshow', onShow);
    const timer = setInterval(onShow, REFRESH_MS);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
      window.removeEventListener('pageshow', onShow);
      clearInterval(timer);
      clearTimeout(retry.current);
    };
  }, []);

  const send = async (next, previous, madeAt) => {
    // The list this save was made from was replaced since (an earlier save was
    // refused and the board re-read, or a Bring back took the server's board), so it
    // is not sent, and the page says so (Ultron L7: after a Bring back nothing else
    // would have).
    if (epoch.current !== madeAt) {
      setError(STALE_MESSAGE);
      return false;
    }
    const at = Date.now();
    try {
      const res = await fetch('/api/todos', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': etag.current ?? '*' },
        body: JSON.stringify(next),
        signal: AbortSignal.timeout(SAVE_MS)
      });
      if (res.status === 409 || res.status === 428) {
        try { adopt(await fetchBoard()); } catch { show(previous); }
        setError(STALE_MESSAGE);
        return false;
      }
      const body = await res.json().catch(e => { if (late(e)) throw e; return null; });
      if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
      etag.current = res.headers.get('ETag') ?? etag.current;
      if (inFlight.current === 1 && Array.isArray(body)) show(body);
      good(at);
      setError(null);
      return true;
    } catch (e) {
      // Ask the server what is true rather than rewinding: only when it can't
      // be reached at all did no write land, and the list before is right.
      let read = true;
      try { adopt(await fetchBoard()); } catch { read = false; show(previous); }
      setError(late(e) ? `${LATE_MESSAGE}${read ? LOOK : NO_LOOK}` : `Not saved: ${e.message}`);
      return late(e) ? null : false;
    }
  };

  // `change` takes the current list and returns the next one (or null for no
  // change). Resolves true when the server took it, null when that isn't known.
  const save = useCallback(change => {
    const previous = latest.current;
    const next = change(previous);
    if (!Array.isArray(next) || next === previous) return Promise.resolve(false);
    const madeAt = epoch.current;
    show(next);
    inFlight.current += 1;
    const run = chain.current.then(() => send(next, previous, madeAt));
    chain.current = run.catch(() => {});
    return run.finally(() => { inFlight.current -= 1; });
  }, []);

  // Bring archived items back (POST /api/todos/archive/restore). Queued behind any
  // save, like one, and the server's answer is the board as written with its new
  // ETag, which the page takes. Resolves true when the server took it; a refusal
  // keeps the board as it is and says why.
  const bringBack = useCallback(ids => {
    inFlight.current += 1;
    const run = chain.current.then(async () => {
      const at = Date.now();
      try {
        const res = await fetch('/api/todos/archive/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids }),
          signal: AbortSignal.timeout(SAVE_MS)
        });
        const body = await res.json().catch(e => { if (late(e)) throw e; return null; });
        if (!res.ok || !Array.isArray(body)) throw new Error(body?.error ?? `HTTP ${res.status}`);
        adopt({ list: body, etag: res.headers.get('ETag'), at });
        setError(null);
        return true;
      } catch (e) {
        if (late(e)) {
          let read = true;
          try { adopt(await fetchBoard()); } catch { read = false; }
          setError(`${LATE_MESSAGE}${read ? LOOK : NO_LOOK}`);
        } else setError(`Not brought back: ${e.message}`);
        return false;
      }
    });
    chain.current = run.catch(() => {});
    return run.finally(() => { inFlight.current -= 1; });
  }, []);

  const clearError = useCallback(() => setError(null), []);
  // Read the board again now (a card's answer was refused because its question changed:
  // useAnswers.js). The same background re-read as the minute timer's.
  const reload = useCallback(() => refreshRef.current(), []);
  return { todos, loaded, error, readAt, save, bringBack, clearError, reload };
}
