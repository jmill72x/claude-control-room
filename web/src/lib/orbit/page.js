// Page-wide helpers for the Orbit page: times, token figures, the tab in the
// address, the "Updated" line and the agents' colours. Checked by
// web/test/orbit-page.test.js.
import { STORY_IN_CHAT } from './story-place.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = n => String(n).padStart(2, '0');

// 9:05 AM. With `short`, a time on the hour drops its minutes: 8 PM.
export function clock(ts, { short = false } = {}) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const h = d.getHours() % 12 === 0 ? 12 : d.getHours() % 12;
  const ampm = d.getHours() < 12 ? 'AM' : 'PM';
  return short && d.getMinutes() === 0 ? `${h} ${ampm}` : `${h}:${pad(d.getMinutes())} ${ampm}`;
}

// The header's date line: Tue 10-21 · 9:05 AM
export const headerDate = now => {
  const d = new Date(now);
  return `${WEEKDAYS[d.getDay()]} ${pad(d.getMonth() + 1)}-${pad(d.getDate())} · ${clock(now)}`;
};

// Token figures to two or three significant digits: 950, 1.2K, 58K, 445M, 4.2B.
export function compactTokens(n) {
  if (!Number.isFinite(n)) return '—';
  const units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [size, unit] of units) {
    if (Math.abs(n) >= size) {
      const x = n / size;
      return `${x < 10 ? Number(x.toFixed(1)) : Math.round(x)}${unit}`;
    }
  }
  return String(Math.round(n));
}

// ---- the tab in the address: #overview, #board, #board/<id>, #chat, #feed, and the Feed's
// Files, #feed/files and #feed/files/<a paper's id> (lib/orbit/papers.js). Find's results
// (lib/orbit/find.js) add two: #board/archived/<id>, the archive's copy whatever the board
// holds under that id (an id's own slash is written %2F, so the two never meet), and
// #chat/<seq>/<message id>, the chat opened at that message. A chat message's line about a post
// adds #feed/post/<its id>, the Feed opened at it. ----

const ARCHIVED = 'archived/';

export function parseRoute(hash) {
  const raw = String(hash ?? '').replace(/^#/, '');
  if (raw === 'board') return { tab: 'board', item: null };
  if (raw === 'chat') return { tab: 'chat', item: null };
  // A tapped alert about a message of Jarvis's (server lib/chat-push.mjs): the Chat at the newest one.
  if (raw === 'chat/new') return { tab: 'chat', item: null, newest: true };
  const message = /^chat\/(\d{1,15})\/(m_[a-z0-9]{6,24})$/.exec(raw);
  if (message) return { tab: 'chat', item: null, at: { seq: Number(message[1]), id: message[2] } };
  if (raw === 'feed') return { tab: 'feed', item: null };
  // One post of the Feed's: what a chat message was about (ask-about.js, refHash).
  const post = /^feed\/post\/([0-9a-f]{16}(?:-[1-9]\d{0,3})?)$/.exec(raw);
  if (post) return { tab: 'feed', item: null, post: post[1] };
  // Anything after files/ that isn't an id is the list.
  if (raw === 'feed/files' || raw.startsWith('feed/files/')) return { tab: 'feed', item: /^feed\/files\/([0-9a-f]{16})$/.exec(raw)?.[1] ?? null, files: true };
  if (raw.startsWith('board/')) {
    const rest = raw.slice('board/'.length);
    const archived = rest.startsWith(ARCHIVED);
    let item = null;
    try { item = decodeURIComponent(archived ? rest.slice(ARCHIVED.length) : rest) || null; } catch { item = null; }
    return { tab: 'board', item, ...(archived && item !== null ? { archived } : {}) };
  }
  // A reminder's notification (server lib/chat-push.mjs, remind): Needs you, at its item.
  const remind = /^reminder\/([0-9a-f]{16})$/.exec(raw);
  if (remind) return { tab: 'overview', item: null, remind: remind[1] };
  // One project's desk (lib/orbit/desks.js), a page of the Overview's; '' for an address that is none's.
  const desk = /^desk(?:\/(.*))?$/.exec(raw);
  if (desk) return { tab: 'overview', item: null, desk: DESK_KEY.test(desk[1] ?? '') ? desk[1] : '' };
  // On the desk (lib/orbit/stand.js): the Overview's counts, filling the screen.
  if (raw === 'stand') return { tab: 'overview', item: null, stand: true };
  // A test notification of the device check's (chat-push.mjs, checkPush). The check itself takes
  // it from here (orbit/deviceCheck.js); under it is the Chat, whose settings it started in.
  if (checkRef(raw) !== null) return { tab: 'chat', item: null };
  // The question of the day's notification, one from before it moved to the Chat (story-place.js).
  if (raw === 'question' && STORY_IN_CHAT) return { tab: 'chat', item: null };
  return { tab: 'overview', item: null };
}
// The last desk, of what is nobody's: no agent's key can be this, since theirs begin with a letter
// or a digit (server/lib/roster.mjs, AGENT_KEY).
export const REST = '_rest';
const DESK_KEY = /^(?:_rest|[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?)$/;
export const deskHash = key => `#desk/${key}`;
export const checkRef = hash => /^#?check\/([0-9a-f]{16})$/.exec(String(hash ?? ''))?.[1] ?? null;
export const checkHash = ref => (/^[0-9a-f]{16}$/.test(String(ref ?? '')) ? `#check/${ref}` : null);
export const reminderHash = ref => (/^[0-9a-f]{16}$/.test(String(ref ?? '')) ? `#reminder/${ref}` : null);

// The address a tapped "Tell me when it's done" notification opens (public/sw.js, bellAt).
export const bellHash = at => (/^#(?:overview|board\/[0-9a-z-]{8,40})$/.test(String(at ?? '')) ? at : null);

// The address a tapped alert opens that the Mac or JarvisOS is down (public/sw.js, downAt): which one is for
// the kept screen to say (public/offline.js). On this page it only starts a look (orbit/downWatch.js).
export const downHash = at => (/^#down\/[a-z]{1,12}$/.test(String(at ?? '')) ? at : null);
export const isDownHash = hash => String(hash ?? '').startsWith('#down/');

// The address a tapped alert opens that the Feed has (public/sw.js, feedAt): the Feed at that post.
export const postHash = at => (/^#feed\/post\/[0-9a-f]{16}(?:-[1-9]\d{0,3})?$/.test(String(at ?? '')) ? at : null);

// The address a tapped landing list's notification opens (public/sw.js, messageAt): the Chat at that message.
export const messageHash = at => (/^#chat\/\d{1,15}\/m_[a-z0-9]{6,24}$/.test(String(at ?? '')) ? at : null);

export function routeHash({ tab, item = null, archived = false }) {
  if (tab === 'chat') return '#chat';
  if (tab === 'feed') return '#feed';
  if (tab !== 'board') return '#overview';
  return item === null || item === undefined || item === '' ? '#board' : `#board/${archived ? ARCHIVED : ''}${encodeURIComponent(String(item))}`;
}

// The id of a Needs you card's body on the page; its head's ends in "-head".
export const cardDomId = key => `o-wait-${String(key).replace(/[^A-Za-z0-9_-]/g, '_')}`;

// ---- "Updated N s ago" ----

// Past this, the figures on the page are not current, and the line turns amber.
export const STALE_AFTER_MS = 3 * 60 * 1000;

// An age as the page says it: just now, 40 s ago, 5 min ago, 3 h ago, 2 d ago.
export const ago = ms => {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
};

// How fresh the page is: the worse of the server's own time and when the answer
// arrived, so neither a slept tab nor a cached answer passes as live. Red when
// the last poll failed, amber past 3 minutes.
export function freshness({ serverTime = null, receivedAt = null, error = null, now }) {
  const stamps = [serverTime, receivedAt].filter(Number.isFinite);
  if (stamps.length === 0) {
    return error ? { tone: 'down', label: "Can't reach the server" } : { tone: 'waiting', label: 'Loading…' };
  }
  const age = Math.max(...stamps.map(t => now - t));
  if (error) return { tone: 'down', label: `Can't reach the server · last update ${ago(age)}` };
  if (age > STALE_AFTER_MS) return { tone: 'stale', label: `Updated ${ago(age)} · not current` };
  return { tone: 'ok', label: `Updated ${ago(age)}` };
}

// ---- what a panel says in place of figures ----

export const unavailable = env => `Unavailable: ${env?.error ?? 'no reading yet'}.`;
export const PARTIAL = 'Some transcripts could not be read, so these figures are low.';

// ---- the agents' colours ----

// By place in config's roster: the design's eight, in the order it drew its
// agents. `night` is for the navy header and for the paper panels in dark mode,
// `day` for the paper panels in light. An agent the roster doesn't know is grey.
const NIGHT = ['#5EDCF0', '#B5E86A', '#F59AC8', '#F5C860', '#B9A6FB', '#FF9F6E', '#FF8F8F', '#F8F7F3'];
const DAY = ['#0E7490', '#4D7C0F', '#BE185D', '#A16207', '#6D28D9', '#C2410C', '#B91C1C', '#3D4F7A'];
export function agentColors(index) {
  if (!Number.isInteger(index) || index < 0) return { night: '#A9B4CB', day: '#4E5872' };
  return { night: NIGHT[index % NIGHT.length], day: DAY[index % DAY.length] };
}

// The accent as a mark's colour: a limit's reset, your own ask.
export const ACCENT_COLORS = { day: '#C2410C', night: '#FF7A45' };

// A mark's colours for both themes, as the custom properties orbit.css's .o-duo
// picks between by the device's setting (light takes --o-day, dark --o-night).
export const duoStyle = ({ day, night }) => ({ '--o-day': day, '--o-night': night });

// The neutral stand-in for an avatar: the first letter of the name or key.
export const initialOf = name => (Array.from(String(name ?? '').trim())[0] ?? '?').toUpperCase();
