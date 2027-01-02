// Web Push in the browser (jarvis-os-chat-spec.md, §3): the service worker's
// registration, this device's subscription, and the three /api/push routes. The
// pure parts are in ../lib/orbit/push.js.
import { keyBytes, sameKey, pushSupport } from '../lib/orbit/push.js';
import { bellHash, checkHash, downHash, messageHash, postHash, reminderHash } from '../lib/orbit/page.js';
import { ChatError } from './chatApi.js';

const answer = async res => {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChatError(res.status, body?.error ?? `HTTP ${res.status}`);
  return body;
};
export const pushKey = () => fetch('/api/push/key', { cache: 'no-store' }).then(answer);
const saveSubscription = sub => fetch('/api/push/subscription', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) }).then(answer);
const dropSubscription = () => fetch('/api/push/subscription', { method: 'DELETE' }).then(answer);

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

export function support() {
  return pushSupport({
    hasWorker: 'serviceWorker' in navigator,
    hasPush: 'PushManager' in window,
    hasNotification: 'Notification' in window,
    standalone: isStandalone(),
    ios: isIos()
  });
}
export const permission = () => ('Notification' in window ? Notification.permission : 'default');

// Register the worker (every load: the browser checks /sw.js for changes itself),
// and switch to the Chat tab (the Feed's, for a project's alert) when a notification is
// tapped while the page is open. A reminder's opens Needs you at its item, the
// question of the day's at its card, and a landing list's the Chat at the list. An alert that
// the Feed has comes with its post's address (`at`), which a page from before it reads as the Feed.
// So does one about a message, with #chat/new: the Chat at the newest, from wherever he stands in it.
export function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => {
    const hash = (e.data?.type === 'open-feed' ? postHash(e.data.at) : e.data?.type === 'open-chat' && e.data.at === '#chat/new' ? e.data.at : null) ?? { 'open-chat': '#chat', 'open-feed': '#feed' }[e.data?.type] ?? (e.data?.type === 'open-question' ? '#question' : e.data?.type === 'open-reminder' ? reminderHash(e.data.ref) : e.data?.type === 'open-check' ? checkHash(e.data.ref) : e.data?.type === 'open-bell' ? bellHash(e.data.at) : e.data?.type === 'open-down' ? downHash(e.data.at) : e.data?.type === 'open-message' ? messageHash(e.data.at) : null);
    if (hash && window.location.hash !== hash) window.location.hash = hash;
  });
}

const registration = () => navigator.serviceWorker.ready;
export const currentSubscription = async () => (await registration()).pushManager.getSubscription();

// From a tap: ask for permission first, at once (iOS wants it straight from the
// gesture), then subscribe with the server's key and send the subscription.
// `key` is fetched before the tap, so nothing waits on the network in between.
export async function turnOn(key) {
  const asked = await Notification.requestPermission();
  if (asked !== 'granted') return { permission: asked, subscribed: false };
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  await saveSubscription(sub);
  return { permission: 'granted', subscribed: true };
}

export async function turnOff() {
  const sub = await currentSubscription().catch(() => null);
  if (sub) await sub.unsubscribe().catch(() => {});
  await dropSubscription();
  return { subscribed: false };
}

// On each launch, with permission already given: send the browser's subscription
// again (the server may have dropped it on a 410, or a new key replaced it), and
// make a new one when the key changed or the browser lost it. Quiet on failure.
export async function resync() {
  try {
    if (support() !== 'ok' || permission() !== 'granted') return;
    const { key } = await pushKey();
    const reg = await registration();
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options?.applicationServerKey, key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
    await saveSubscription(sub);
  } catch { /* not paired, push off on the server, or the browser said no: the sheet shows it */ }
}
