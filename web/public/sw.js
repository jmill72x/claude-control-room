// The Control Room's service worker: Web Push for the chat, nothing else
// (jarvis-os-chat-spec.md, §3). No fetch handler and no caching, on purpose: a
// cached page is how an old board tab once saved over a newer board, so every
// request keeps going to the server.
//
// The server sends Declarative Web Push JSON ({web_push: 8030, notification:
// {title, body, navigate, app_badge}}), with generic text only. iOS 18.4 and later
// can show that without this file; before 18.4, and in other browsers, this push
// handler shows it, and it must always show something (userVisibleOnly), so a
// payload it can't read still becomes a plain "Jarvis" notification.
const FALLBACK = { title: 'Jarvis', body: 'New message', navigate: '/#chat', app_badge: 1 };

function readPayload(data) {
  try {
    const n = data?.json()?.notification;
    if (n && typeof n === 'object') return { ...FALLBACK, ...n };
  } catch { /* not JSON: the fallback */ }
  return FALLBACK;
}

// The notification's tag: a local script's alert (its title starts "Local alert",
// server/lib/chat-push.mjs) has its own, so it never takes the approval's place or
// the chat's; a project's alert brings one of its own, in a fixed shape, so no alert takes
// another's place (server/lib/project-alerts.mjs); an approval is the server's own line under the title "Jarvis", and so is
// an approval reminder (server/lib/approval-wait.mjs: its body ends with REMINDER_TAIL).
const REMINDER_TAIL = ' on an approval card.';
const PROJECT_TAG = /^jos-project-[0-9a-f]{16}$/;
function tagFor(n) {
  if (typeof n.tag === 'string' && PROJECT_TAG.test(n.tag)) return n.tag;
  const title = String(n.title || '');
  if (title === 'Local alert' || title.startsWith('Local alert: ')) return 'jos-local';
  const body = String(n.body || '');
  return title === 'Jarvis' && (body === 'Jarvis needs an approval' || body.includes(REMINDER_TAIL)) ? 'jos-approval' : 'jos-chat';
}

// Only this site's own #chat, or its #feed for a project's alert, whatever a payload says.
function urlFor(tag) {
  return new URL(PROJECT_TAG.test(String(tag)) ? '/#feed' : '/#chat', self.location.origin).href;
}

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', event => { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', event => {
  const n = readPayload(event.data);
  const tag = tagFor(n);
  const shown = self.registration.showNotification(String(n.title || 'Jarvis'), {
    body: String(n.body || ''),
    tag,
    // An approval or its reminder that takes an older one's place still sounds (board
    // e7427be1): a second card 18 s after the first must not land silently. So does a
    // project's alert that comes round again after its ten minutes.
    ...(tag === 'jos-approval' || PROJECT_TAG.test(tag) ? { renotify: true } : {}),
    data: { url: urlFor(tag) }
  });
  const badge = typeof self.navigator?.setAppBadge === 'function' ? self.navigator.setAppBadge(Number(n.app_badge) || 1).catch(() => {}) : Promise.resolve();
  event.waitUntil(Promise.all([shown, badge]));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = urlFor(event.notification.tag);
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      // An open page: bring it forward and let it switch to the Chat or Feed tab.
      client.postMessage({ type: url.endsWith('#feed') ? 'open-feed' : 'open-chat' });
      if ('focus' in client) return client.focus();
      return undefined;
    }
    return self.clients.openWindow(url);
  })());
});
