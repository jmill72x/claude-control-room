import { useCallback, useEffect, useMemo, useState } from 'react';
import { pairStatus } from './chatApi.js';
import * as push from './pushApi.js';
import { useVisible } from './useUnseen.js';
import { defaultDeviceName } from '../lib/orbit/chat.js';
import { BED_KEY, parseBed, closeBed } from '../lib/orbit/before-bed.js';
import { BACK_MS, RETRY_MS } from '../lib/orbit/awake.js';

// What Before bed (lib/orbit/before-bed.js) needs that the page doesn't have: whether this device
// is paired, whether notifications reach it, and whether he closed the line for the night. Read
// only in the evening hours (`night`, bedNight's day, else null) with the Overview in view; again
// on every return to it, and each minute while the notifications are off or could not be read. It
// asks for no permission and changes no subscription. The mark is in this browser's storage alone;
// where storage fails, in memory for the visit.
export const AGAIN_MS = 60e3;
const READ_MS = 10e3;
const REFUSED = [401, 403, 404]; // not paired, not him, no chat here
let memory = null;
function readMark() {
  try { return parseBed(window.localStorage.getItem(BED_KEY)); } catch { return memory; }
}
function writeMark(mark) {
  memory = mark;
  try { window.localStorage.setItem(BED_KEY, JSON.stringify(mark)); } catch { /* memory only */ }
}

const deviceName = () => { const name = defaultDeviceName(window.navigator); return name === 'This device' ? 'device' : name; };
const within = ask => Promise.race([ask, new Promise((_, no) => { setTimeout(() => no(new Error('no answer')), READ_MS); })]);

async function readPush() {
  if (deviceName() === 'Mac') return 'skip'; // before-bed.js says why
  const support = push.support();
  if (support !== 'ok') return support;
  if (push.permission() === 'denied') return 'blocked';
  try {
    // On only when the server has this device's subscription and the browser still holds it.
    const { subscribed } = await within(push.pushKey());
    return subscribed === true && push.permission() === 'granted' && await within(push.currentSubscription()) ? 'on' : 'off';
  } catch (err) { return err?.status === 503 ? 'server-off' : 'unread'; }
}
async function readMine() {
  try {
    if ((await within(pairStatus()))?.state !== 'paired') return { pair: 'no', push: null };
  } catch (err) { return { pair: REFUSED.includes(err?.status) ? 'no' : 'unread', push: null }; }
  return { pair: 'yes', push: await readPush() };
}

// What this device knows of itself, while `wanted` and in view: { openedAt, mine }. Stepping out
// (SteppingOut.jsx) asks for it too, while its sheet is open.
export function useMine(wanted) {
  const visible = useVisible();
  const on = wanted && visible;
  // Known in the same render that turns it on, so nothing is called unread before it was asked.
  const openedAt = useMemo(() => (on ? Date.now() : 0), [on]);
  const [mine, setMine] = useState({ pair: null, push: null });

  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    let timer = null;
    const load = async () => {
      const got = await readMine();
      if (!alive) return;
      setMine(got);
      const unread = got.pair === 'unread' || got.push === 'unread';
      if (got.pair !== 'no' && got.push !== 'on' && got.push !== 'skip') timer = setTimeout(load, unread && Date.now() - openedAt < BACK_MS ? RETRY_MS : AGAIN_MS);
    };
    load();
    return () => { alive = false; clearTimeout(timer); };
  }, [on, openedAt]);

  return { openedAt, mine: useMemo(() => ({ ...mine, device: deviceName() }), [mine]) };
}

export function useBeforeBed({ active, night }) {
  const self = useMine(active && night !== null);
  const [mark, setMark] = useState(readMark);

  useEffect(() => {
    const onStorage = e => { if (e.key === BED_KEY || e.key === null) setMark(readMark()); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const close = useCallback(cards => {
    const next = closeBed(readMark(), night, cards, Date.now());
    writeMark(next);
    setMark(next);
  }, [night]);

  return { ...self, mark, close };
}
