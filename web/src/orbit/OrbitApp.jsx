import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDashboard } from '../hooks/useDashboard.js';
import { useClock } from '../hooks/useTick.js';
import { useBoard } from './useBoard.js';
import { parseRoute, routeHash, freshness, headerDate, cardDomId, isDownHash } from '../lib/orbit/page.js';
import { boardTotals } from '../lib/orbit/board.js';
import { defaultDeviceName, permissionView } from '../lib/orbit/chat.js';
import { cardsBehind } from '../lib/orbit/name-sheet.js';
import { askCard, noteAsk } from '../lib/orbit/machine-ask.js';
import { firstPlace } from '../lib/orbit/places.js';
import { Overview } from './Overview.jsx';
import { Desk } from './Desk.jsx';
import { needsOf } from '../lib/orbit/needs.js';
import { useDesk } from './useDesk.js';
import { Stand, StandButton } from './Stand.jsx';
import { HealthChips, HealthDetail } from './Health.jsx';
import { NowChip, NowDetail, WhatsLive } from './Now.jsx';
import { nowFromPayload } from '../lib/orbit/now.js';
import { AlertStrip } from './Acks.jsx';
import { RecoverProvider, RecoverCard } from './Recover.jsx';
import { leadDownAlert } from '../lib/orbit/recover.js';
import { unack } from './ackApi.js';
import { BoardBand, BoardTab } from './Board.jsx';
import { useBoardFilters } from './useBoardFilters.js';
import { ChatTab } from './Chat.jsx';
import { NameSheet } from './IdName.jsx';
import { closeName, useMarksOf, useNamesOf } from './idNames.js';
import { closePaper } from './paperNames.js';
import { PaperSheet } from './PaperSheet.jsx';
import { useChat } from './useChat.js';
import { NoteSign } from './NoteSign.jsx';
import { useWriting } from './voiceDesk.js';
import { FeedTab } from './Feed.jsx';
import { Net, SheetNet, TabNet } from './Net.jsx';
import { ToldOf } from './Told.jsx';
import { SpareCards } from './SpareCards.jsx';
import { tried } from './faults.js';
import { agentFor } from '../lib/orbit/feed.js';
import { DiscordBanner } from './DiscordBanner.jsx';
import { FireDrillBar } from './FireDrill.jsx';
import { useFireDrillWatch } from './useFireDrill.js';
import { ReleaseLine } from './Release.jsx';
import { useReleaseWatch } from './useRelease.js';
import { useFeed } from './useFeed.js';
import { usePapers } from './usePapers.js';
import { useMorningWords } from './useMorningWords.js';
import { useSpeaking } from './useSpeaker.js';
import { morningView, noBriefView, keepWhileReading, fullLink } from '../lib/orbit/morning.js';
import { useHeadsUp } from './useHeadsUp.js';
import { useUnseen, useVisible } from './useUnseen.js';
import { useSince } from './useSince.js';
import { useBeforeBed } from './useBeforeBed.js';
import { bedNight } from '../lib/orbit/before-bed.js';
import { closeRun, startRun } from '../lib/orbit/question-run.js';
import { TodayProvider, useThree } from './useToday.js';
import { pausePicks } from '../lib/orbit/picks.js';
import { okWaits, isSent, SENT_POLL_MS } from '../lib/orbit/live.js';
import { useHomeCard } from './useHomeCard.js';
import { useReviewQueue } from './useReviewQueue.js';
import { useAnswers } from './useAnswers.js';
import { GoThrough } from './GoThrough.jsx';
import { ThroughProvider, useGoThrough } from './useGoThrough.js';
import { useReminders } from './useReminders.js';
import { BellProvider, useTellWhen } from './useTellWhen.js';
import { answersEnding, dueReminders, itemOfRef } from '../lib/orbit/reminders.js';
import { useFindings } from './useFindings.js';
import { useTried } from './useTried.js';
import { useSwipeTabs } from './useSwipeTabs.js';
import { bringOut } from './useUnopened.js';
import { useFind } from './useFind.js';
import { Find, FindButton } from './Find.jsx';
import { navStuck } from '../lib/orbit/nav.js';
import { badgeText, chatTabLabel } from '../lib/orbit/unseen.js';
import { wordsWaiting } from '../lib/orbit/still-open.js';
import { NOT_DRAWN, alertsReset, chipReset } from '../lib/orbit/net.js';

const EMPTY_ROSTER = { agents: [], tagOwners: {} };

// The tab lives in the address (#overview, #board, #board/<id>, #chat, #feed, #feed/files, #desk/<key>, #stand, #reminder/<ref>; all of
// them in lib/orbit/page.js), so Back works and a link can open the board on one item.
function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    // An alert that the Mac is down changes no tab (downWatch.js): what is being written here stays.
    const onChange = () => { if (!isDownHash(window.location.hash)) setRoute(parseRoute(window.location.hash)); };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  const go = useCallback(next => {
    const hash = routeHash(next);
    if (hash !== window.location.hash) window.location.hash = hash;
  }, []);
  // The chat is at the message its address named, or gave it up: the address is the chat's own
  // again, so a reload later opens the newest messages and nothing jumps there a second time.
  // Back still goes to where he was.
  const atMessage = useCallback(() => {
    if (window.location.hash.startsWith('#chat/')) window.history.replaceState(null, '', '#chat');
    setRoute(was => (was.at || was.newest ? parseRoute('#chat') : was));
  }, []);
  // The same for a reminder's address, once Needs you is at its item.
  const atReminder = useCallback(() => {
    if (window.location.hash.startsWith('#reminder/')) window.history.replaceState(null, '', '#overview');
    setRoute(was => (was.remind ? parseRoute('#overview') : was));
  }, []);
  // And for a post's, once the Feed is at it: the next tap on an alert is then always a new address, for
  // the same post too, and goes there again.
  const atPost = useCallback(() => {
    if (window.location.hash.startsWith('#feed/post/')) window.history.replaceState(null, '', '#feed');
    setRoute(was => (was.post ? parseRoute('#feed') : was));
  }, []);
  return [route, go, atMessage, atReminder, atPost];
}

// The tabs stay in reach: once their place in the header scrolls away, the same
// nav is pinned to the top of the screen. Fixed, so nothing below it moves: its
// empty slot keeps the nav's height (CSS) and width (measured here as it leaves),
// or on a phone the title row would close up and the page jump.
function useStuckNav() {
  const slotRef = useRef(null);
  const [stuck, setStuck] = useState(null); // null, or the slot's width when it emptied
  useEffect(() => {
    const el = slotRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(entries => {
      const e = entries[entries.length - 1];
      const now = navStuck({ isIntersecting: e.isIntersecting, top: e.boundingClientRect.top });
      setStuck(was => (!now ? null : was ?? { width: e.boundingClientRect.width }));
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [slotRef, stuck];
}

// Brings a place into sight, with the focus on it.
function showPlace(el, block) {
  if (!el) return;
  el.scrollIntoView({ block });
  if (el.tagName !== 'BUTTON') el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

export function OrbitApp() {
  const { payload, error, receivedAt, readAt, refresh } = useDashboard();
  const board = useBoard();
  useNamesOf(board);
  const filters = useBoardFilters();
  const [route, go, atMessage, atReminder, atPost] = useRoute();
  // Every second for the countdown on the Overview; on the Board, every 10 s is
  // enough for "Updated", and typing stays smooth (the design pauses it there);
  // the Feed's ages are by the minute, so 10 s there too.
  // The Chat's ages and its pairing countdown move by the second too.
  const { now, since } = useClock(route.tab === 'board' || route.tab === 'feed' ? 10_000 : 1000);
  // Back from a sleep: read both again now. The browser's own timers stood still with it, so
  // the next poll could be a minute away.
  const firstSince = useRef(since);
  const reloadBoard = board.reload;
  useEffect(() => {
    if (since === firstSince.current) return;
    refresh();
    reloadBoard();
  }, [since, refresh, reloadBoard]);
  // The chat's state lives only while its tab is open: the stream closes with it.
  const chat = useChat({ active: route.tab === 'chat' });
  // The badge on the Chat tab: the lead's messages this device hasn't shown yet.
  const unseen = useUnseen({ onChat: route.tab === 'chat', messages: chat.messages });
  // The Feed reads while its tab is open; its filter is kept here across tab changes. The
  // Overview reads it now and then, for This morning.
  const feed = useFeed({ active: route.tab === 'feed', glance: route.tab === 'overview' });
  const [feedFilter, setFeedFilter] = useState(null);
  // This morning on the Overview: today's brief, read again only for a new answer or a new day.
  const today = new Date(now).setHours(0, 0, 0, 0);
  const brief = useMemo(() => (route.tab === 'overview' ? tried('brief', () => morningView({ feed: feed.feed, phase: feed.phase }, today), null) : null), [route.tab, feed.feed, feed.phase, today]);
  // What its Listen button reads; on a day with no brief, the card is that button.
  const morningWords = useMorningWords({ active: route.tab === 'overview' });
  const speaking = useSpeaking();
  const morning = route.tab === 'overview' ? keepWhileReading(brief ?? noBriefView({ feed: feed.feed, phase: feed.phase }, morningWords, now), speaking) : null;
  // The Feed's Files: the list, and the folder picked there.
  const papers = usePapers({ active: route.tab === 'feed', listing: route.files === true && route.item === null, wanted: morning?.name ?? null });
  const [papersFolder, setPapersFolder] = useState(null);
  useSwipeTabs({ tab: route.tab, go });
  const [navSlot, stuckNav] = useStuckNav();
  const navIsStuck = stuckNav !== null;
  // Why the board was opened on an item: just added on this page, or from
  // Waiting on you. A link from anywhere else is a "Linked item".
  const [focusFrom, setFocusFrom] = useState(null);
  // Find (Find.jsx): its words and results stay here while its sheet is closed.
  const find = useFind();
  // Waiting on you's picked tile, opened card and "Show all", kept here so Back
  // from the board finds the panel as it was. `start` is the place this device starts on
  // until he picks (places.js), in the page's memory like the rest.
  const [waiting, setWaiting] = useState(() => ({ filter: null, open: null, all: false, start: firstPlace(defaultDeviceName(window.navigator)) }));
  // The Agents card's tab (Now, Today, Recent), kept here for the same reason; a new
  // load opens on Now, where the Stop buttons are.
  const [agentsTab, setAgentsTab] = useState('now');
  // The health chip whose details are open, if any. Escape closes them.
  const [chip, setChip] = useState(null);
  useEffect(() => {
    if (!chip) return undefined;
    const onKey = e => { if (e.key === 'Escape') setChip(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chip]);

  const config = payload?.config?.data ?? null;
  const roster = config?.roster ?? EMPTY_ROSTER;
  const lead = roster.agents[0] ?? null;
  const nameOf = key => agentFor(key, roster).name;
  const fresh = freshness({ serverTime: payload?.serverTime, receivedAt, error, now });
  const totals = boardTotals(board.todos);
  const isBoard = route.tab === 'board';
  const isChat = route.tab === 'chat';
  const isFeed = route.tab === 'feed';
  const isOverview = !isBoard && !isChat && !isFeed;
  // The badge's count is in the link's name too ("Chat, 3 unread messages").
  const showBadge = !isChat && unseen.count > 0;
  const writing = useWriting() && !isChat; // a voice note he left there
  const alerts = Array.isArray(payload?.alerts) ? payload.alerts : [];
  // The lead down (the strip's alert for it), for Restart Jarvis (Recover.jsx).
  const services = payload?.health?.data?.services ?? null;
  const down = leadDownAlert(alerts, services, lead?.name ?? null);
  // The Now chip (Now.jsx), rebuilt each tick: its ages move by the second.
  const nowMade = isOverview ? tried('strip', () => nowFromPayload({ payload, roster, now }), false) : null; // false: it failed
  const nowChip = nowMade || null;
  // Heads up on the Overview (the proactive check): read while the Overview shows.
  const headsUp = useHeadsUp({ active: isOverview });
  // The chat's open approval card, answered in Needs you: read while the Overview shows,
  // never through the chat's stream (lib/orbit/home-card.js).
  const home = useHomeCard({ active: isOverview, waits: payload?.approvalWaits ?? null, onAnswered: refresh });
  // The dashboard is read each 30 s, on any tab. A card answered on the Chat tab, or on another
  // device while this one was asleep, was still said to wait until the next read (board
  // 383b8656): so it is read again as the Overview comes into view, and every few seconds while
  // an answer is on its way.
  const overviewShown = useVisible() && isOverview;
  // Since he was last here (useSince.js): he is here on any tab; the strip is the Overview's.
  const away = useSince({ serverTime: payload?.serverTime ?? null, receivedAt });
  // Before bed (useBeforeBed.js), in the evening hours. The chat opens on its settings from there.
  const bed = bedNight(now);
  const bedState = useBeforeBed({ active: isOverview, night: bed?.night ?? null });
  const [chatSettings, setChatSettings] = useState(false);
  const readBefore = receivedAt !== null;
  useEffect(() => { if (overviewShown && readBefore) refresh(); }, [overviewShown]); // not on readBefore: the first read is the hook's own
  const onItsWay = overviewShown && okWaits(payload).some(isSent);
  useEffect(() => {
    if (!onItsWay) return undefined;
    const id = setTimeout(refresh, SENT_POLL_MS);
    return () => clearTimeout(id);
  }, [onItsWay, receivedAt, refresh]);
  // The post drafts that wait on the review page, for Needs you: read while the Overview shows.
  const posts = useReviewQueue({ active: isOverview });
  // The page's one answer desk (useAnswers.js): Needs you, the Board's open card, a name's sheet and the
  // brief's things for today draw from it, so it reads on every tab, and again on the way from one to
  // the other (`at`), so that what another device answered shows at once; the words typed and not
  // sent are kept here across tab changes.
  const answers = useAnswers({ active: true, at: route.tab, items: board.todos, onChanged: board.reload });
  // The reminders he set on the board's items (useReminders.js), for the Board and Needs you. A
  // tapped notification (route.remind) is looked up in a fresh read, once the board is here too:
  // Needs you then opens at its item, or says that the reminder is done with. A read that failed
  // leaves him at Needs you, which says nothing it does not know.
  const reminders = useReminders({ active: isOverview || isBoard || isChat, at: route.tab });
  // The desk as the Board and the sheet have it: as on a card in Needs you, Not now ends a reminder that has come.
  const onItem = answersEnding(answers, dueReminders(reminders.state, now), reminders);
  useMarksOf(board, answers);
  // The bells of "Tell me when it's done" (useTellWhen.js), for the running rows, the Board and the update card.
  const bells = useTellWhen({ active: isOverview || isBoard, at: route.tab });
  const [reminderRead, setReminderRead] = useState(null);
  const [reminderGone, setReminderGone] = useState(false);
  const [landing, setLanding] = useState(null);
  const wanted = route.remind ?? null;
  const loadReminders = reminders.load;
  useEffect(() => {
    if (wanted === null) return undefined;
    let on = true;
    loadReminders().then(ok => { if (on) setReminderRead({ ref: wanted, ok }); });
    return () => { on = false; setReminderRead(null); };
  }, [wanted, loadReminders]);
  const known = reminders.state;
  useEffect(() => {
    if (wanted === null || reminderRead?.ref !== wanted || !board.loaded) return;
    const id = itemOfRef(known, wanted);
    const card = id !== null && board.todos.some(t => t.id === id && t.lane !== 'done') ? `item:${id}` : null;
    setReminderGone(card === null && reminderRead.ok && known.can === true);
    setWaiting(s => ({ ...s, start: null, filter: null, open: card, all: false, run: closeRun(s.run), picks: pausePicks(s.picks) }));
    setLanding({ to: card === null ? 'o-wait' : `${cardDomId(card)}-head` });
    atReminder();
  }, [wanted, reminderRead, board.loaded, board.todos, known, atReminder]);
  // After the draw that opened the card.
  useEffect(() => { if (landing !== null) showPlace(document.getElementById(landing.to) ?? document.getElementById('o-wait'), 'center'); }, [landing]);
  // What Jarvis found about each failure, and what is typed on its card (useFindings.js).
  const findings = useFindings({ active: isOverview, onChanged: refresh });
  // The new things to try once (useTried.js), on the Overview and, one a day, in Chat (NewHere.jsx), and
  // Show me on one: its place opens, nothing is done there.
  const tries = useTried({ active: isOverview || isChat, at: route.tab });
  // The fire drill (useFireDrill.js): asked at the start, and often while one is planned or dark.
  useFireDrillWatch();
  // A release started from the page (useRelease.js): asked seldom while that is off.
  useReleaseWatch();
  // Chat's settings, at one of their parts (`part`, a heading's id; useLandOn.js).
  const goSettings = part => { setChatSettings(part); go({ tab: 'chat' }); };
  const goTry = to => {
    if (to === 'find') { find.start('new'); return; }
    if (to === 'settings') { setChatSettings(true); go({ tab: 'chat' }); return; }
    if (to === 'board') { go({ tab: 'board' }); return; }
    if (to === 'stand') { window.location.hash = '#stand'; return; }
    if (to === 'now') { setAgentsTab('now'); bringOut('agents'); }
    setTryAt(to);
    go({ tab: 'overview' });
  };
  // To what waits on his own word (StillOpen.jsx): its line is at the top of the whole list.
  const goWords = () => { setWaiting(s => ({ ...s, start: null, filter: null, open: null, all: false, run: closeRun(s.run), picks: pausePicks(s.picks) })); goTry('needs'); };
  // After the draw that has the place: from Chat, the Overview is not on the page before.
  const [tryAt, setTryAt] = useState(null);
  const onHome = isOverview && (route.desk ?? null) === null && route.stand !== true;
  useEffect(() => {
    if (tryAt === null || !onHome) return;
    setTryAt(null);
    const [sel, block] = { needs: ['#o-wait', 'center'], morning: ['.o-morning, .o-morning-read', 'center'], out: ['#o-out', 'center'], now: ['#o-agents', 'start'], desks: ['.o-desks', 'center'] }[tryAt];
    showPlace(document.querySelector(sel), block);
  }, [tryAt, onHome]);

  useEffect(() => {
    document.title = isBoard ? 'Board · JarvisOS' : isChat ? 'Chat · JarvisOS' : isFeed ? 'Feed · JarvisOS' : 'JarvisOS';
  }, [isBoard, isChat, isFeed]);

  const openItem = (id, why) => {
    setFocusFrom(why === 'added' || why === 'waiting' || why === 'back' || why === 'archived' || why === 'named' ? { id, why } : null);
    go({ tab: 'board', item: id, archived: why === 'archived' });
  };
  // What waits on him, worked out once: Needs you, the row of desks and a desk's page all draw from it.
  const needs = isOverview ? tried('overview', () => needsOf({ board, payload, payloadAt: readAt, since, roster, now, home, posts, answers, reminders }), null) : null;
  // The desk that is open (Desk.jsx): what is open and picked on it, and the way back to its chip.
  const desk = useDesk({ at: isOverview ? route.desk ?? null : null, home: isOverview, go, showPlace,
    clear: () => setWaiting(s => ({ ...s, start: null, filter: null, open: null, all: false, run: closeRun(s.run), picks: pausePicks(s.picks) })) });
  // The things for today, under the brief in Chat and on This morning (useToday.js). The button opens
  // Answer one at a time on the Overview with the ones he saw; it answers nothing.
  const three = useThree({ on: isOverview || isChat, board, answers: answers.state, reminders: reminders.state, roster, since, now, onAnswer: ({ open, ids }) => {
    setWaiting(s => ({ ...s, start: null, filter: null, open: null, all: false, run: startRun(s.run, open, ids), picks: pausePicks(s.picks) }));
    go({ tab: 'overview' });
  } });
  // "Go through them": the open questions one at a time over the Chat, from a button in a message.
  const through = useGoThrough({ on: isChat, messages: chat.messages, board, answers: answers.state, reminders: reminders.state, roster, since, now, onNeeds: filter => {
    if (filter !== null) setWaiting(s => ({ ...s, start: null, filter, open: null, all: false, run: closeRun(s.run), picks: pausePicks(s.picks) }));
    goTry('needs');
  } });
  // The approval cards that wait behind a name's sheet (IdName.jsx), and Show it: the Chat tab when it has
  // the card, or else Needs you.
  // What waits there for his Face ID (MachineAsk.jsx) is one of them, for as long as Chat draws it. Its
  // time left counts from when this page got the status, as there.
  const faceAsk = useRef(null);
  faceAsk.current = noteAsk(faceAsk.current, chat.status?.machineAsk ?? null, now);
  const faceIdCard = faceAsk.current !== null && tried('ask', () => askCard(faceAsk.current.ask, { elapsed: now - faceAsk.current.at }) !== null, true);
  const inChat = isChat && chat.stream === 'open' ? [...chat.permissions.values()].filter(p => permissionView(p, now)?.view === 'open').length + (faceIdCard ? 1 : 0) : null;
  const behind = cardsBehind({ waits: okWaits(payload), inChat });
  const [cardAt, setCardAt] = useState(null);
  const toCard = () => {
    if (behind.to === 'overview') setWaiting(s => ({ ...s, start: null, filter: null, open: null, all: false, run: closeRun(s.run), picks: pausePicks(s.picks) }));
    setCardAt({ tab: behind.to });
    go({ tab: behind.to });
  };
  useEffect(() => {
    if (cardAt === null || route.tab !== cardAt.tab) return;
    setCardAt(null);
    showPlace(cardAt.tab === 'chat' ? document.querySelector('.o-chat-card') : document.getElementById('o-wait'), cardAt.tab === 'chat' ? 'nearest' : 'start');
  }, [cardAt, route.tab]);
  // A part of the strip opens the place that shows it:set as it needs to be, then in sight.
  const goSince = to => {
    if (to === 'runs') setAgentsTab('recent');
    if (to === 'runs') bringOut('agents');
    if (to === 'alerts' || to === 'asks') setWaiting(s => ({ ...s, start: null, filter: to === 'alerts' ? 'alerts' : null, open: null, all: to === 'asks', run: closeRun(s.run), picks: pausePicks(s.picks) }));
    const id = { runs: 'o-agents', live: 'o-whatslive', alerts: 'o-wait', asks: 'o-wait', usage: 'o-limits' }[to];
    requestAnimationFrame(() => showPlace(document.getElementById(id), 'start'));
  };
  // The same for Before bed's rows. An approval card with no card on this page is among the alerts.
  const goBed = ({ place, id }) => {
    if (place === 'push') { setChatSettings(true); go({ tab: 'chat' }); return; }
    if (place === 'down') { showPlace(document.getElementById('o-recover-title') ?? document.getElementById('o-wait'), 'center'); return; }
    const approval = () => document.querySelector('.o-wait-ok');
    if (place === 'usage' || (place === 'card' && !approval())) { goSince(place === 'usage' ? 'usage' : 'alerts'); return; }
    const card = place === 'item' ? `item:${id}` : null;
    setWaiting(s => ({ ...s, start: null, filter: place === 'due' ? 'due' : null, open: card, all: card !== null, run: closeRun(s.run), picks: pausePicks(s.picks) }));
    requestAnimationFrame(() => showPlace(place === 'card' ? approval() : document.getElementById(card ? `${cardDomId(card)}-head` : 'o-wait'), place === 'due' ? 'start' : 'center'));
  };
  // On the desk (Stand.jsx): the Overview's own reads, over the whole screen. A tap there opens the
  // page at what was tapped, in the stand's own place in the history, so Back does not return to it.
  const onStand = route.stand === true;
  const [offStand, setOffStand] = useState(null);
  const leaveStand = place => { setOffStand({ place }); window.location.replace('#overview'); };
  const goPlace = useRef(null);
  goPlace.current = place => {
    if (place === 'needs') { goSince('asks'); return; }
    if (place === 'session') { goSince('usage'); return; }
    if (place === 'now') setAgentsTab('now');
    bringOut({ now: 'agents', next: 'schedule' }[place]);
    requestAnimationFrame(() => showPlace(document.getElementById({ now: 'o-agents', next: 'o-schedule' }[place] ?? 'o-stand-open'), place === 'page' ? 'nearest' : 'start'));
  };
  useEffect(() => {
    if (onStand || offStand === null) return;
    setOffStand(null);
    goPlace.current(offStand.place);
  }, [onStand, offStand]);
  const focusWhy = route.item !== null && route.item === focusFrom?.id ? focusFrom.why : 'link';
  // A result of Find's, opened by its address. One he is on already needs no move: the sheet's
  // own history entry goes, and that is all.
  const openFound = hash => {
    const to = parseRoute(hash);
    setFocusFrom(to.tab === 'board' ? { id: to.item, why: 'find' } : null);
    if (hash === window.location.hash) window.history.back();
    else window.location.hash = hash;
  };
  // The place that is open, for the net under it (Net.jsx): what fails in one leaves the tabs, the others
  // and the approval cards.
  const place = onStand ? 'stand' : desk.at !== null ? 'desk' : route.tab;
  const spare = <SpareCards chat={isChat ? chat : null} home={isOverview ? home : null} now={now} askSeen={faceAsk.current} />;
  // On an address Find opened: the way back to its results, beside the item's own Close.
  const toResults = find.opened !== null && window.location.hash === find.opened ? () => find.start('back') : null;

  return (
    <RecoverProvider down={down}>
    <TodayProvider value={three}>
    <ThroughProvider value={through}>
    <BellProvider value={bells}>
    <div className={`o-page${isChat ? ' o-page-chat' : ''}${isFeed ? ' o-page-feed' : ''}${navIsStuck ? ' o-page-stuck' : ''}${onStand ? ' o-page-stand' : ''}`}>
      <header className={`o-band${isBoard ? ' o-band-board' : ''}`}>
        <div className="o-wrap o-band-inner">
          <div className="o-titlebar">
            <div className="o-title">
              <h1>JarvisOS</h1>
              <span className="o-mono o-date">{lead ? `${lead.name} · ` : ''}{headerDate(now)}</span>
            </div>
            <div className="o-tabs-slot" ref={navSlot} style={navIsStuck ? { minWidth: `min(${stuckNav.width}px, 100%)` } : undefined}>
              <nav aria-label="Views" className={`o-tabs${navIsStuck ? ' o-tabs-stuck' : ''}`}>
                <a className="o-tab" href="#overview" aria-current={isOverview ? 'page' : undefined}>Overview</a>
                <a className="o-tab" href="#board" aria-current={isBoard ? 'page' : undefined}>
                  Board<span className="o-tab-dot"> · </span>{board.loaded ? totals.open : '—'}
                </a>
                <a className="o-tab" href="#chat" aria-current={isChat ? 'page' : undefined}
                  aria-label={showBadge || writing ? chatTabLabel(showBadge ? unseen.count : 0, unseen.more, writing) : undefined}>
                  {writing && <NoteSign />}Chat{showBadge && <span className="o-tab-badge" aria-hidden="true">{badgeText(unseen.count, unseen.more)}</span>}
                </a>
                <a className="o-tab" href="#feed" aria-current={isFeed ? 'page' : undefined}>Feed</a>
                <FindButton find={find} />
              </nav>
            </div>
          </div>
          <div className="o-statusrow" role="group" aria-label="System health">
            <HealthChips env={payload?.health} fresh={fresh} open={chip} detailId="o-health-detail"
              onToggle={key => setChip(open => (open === key ? null : key))} />
            {isOverview && <StandButton />}
            <span className={`o-mono o-updated o-updated-${fresh.tone}`} role="status">
              <span className="o-dot" aria-hidden="true" />{fresh.label}
            </span>
          </div>
          {chip && chip !== 'now' && <HealthDetail env={payload?.health} fresh={fresh} open={chip} now={now} id="o-health-detail"
            leadName={lead?.name ?? null} onUnack={async key => { await unack(key); await refresh(); }} />}
          <Net kind="strip" reset={chipReset(nowChip)} fallback={<span className="o-net-line">{NOT_DRAWN}<ToldOf kind="strip" /></span>}>
          {nowMade === false && <span className="o-net-line">{NOT_DRAWN}<ToldOf kind="strip" /></span>}
          {nowChip && (
            <div className="o-nowrow">
              <NowChip chip={nowChip} open={chip === 'now'} detailId="o-now-detail" onToggle={() => setChip(open => (open === 'now' ? null : 'now'))} />
            </div>
          )}
          {chip === 'now' && nowChip && <NowDetail chip={nowChip} now={now} id="o-now-detail" onRuns={() => { setChip(null); goTry('now'); }} />}
          {nowChip && <WhatsLive payload={payload} roster={roster} fresh={fresh} now={now} />}
          </Net>
          <ReleaseLine />
          {isBoard && <BoardBand board={board} roster={roster} totals={totals} filters={filters} />}
        </div>
      </header>

      <Net kind="strip" reset={alertsReset(alerts)} fallback={<p className="o-wrap o-net-line o-net-top" role="alert">{NOT_DRAWN}<ToldOf kind="strip" /></p>}>
      <AlertStrip alerts={alerts} now={now} onChanged={refresh} services={services} leadName={lead?.name ?? null} />
      </Net>
      <RecoverCard now={now} />
      <FireDrillBar now={now} />
      {(isOverview || isFeed) && <DiscordBanner sw={payload?.discordSwitch ?? null} now={now} onFeed={isFeed} />}

      <SheetNet onClose={() => { find.close(); closeName(); closePaper(); through.close(); }}>
      <GoThrough through={through} answers={onItem} reminders={reminders} now={now} approvals={behind.text} onApprovals={toCard} />
      {find.open !== null && <Find find={find} onOpen={openFound} />}
      <NameSheet board={board} answers={onItem} now={now} approvals={behind.text} onApprovals={toCard} onOpen={(id, archived) => openItem(id, archived ? 'archived' : 'named')} />
      <PaperSheet now={now} approvals={behind.text} onApprovals={toCard} />
      </SheetNet>

      <TabNet key={place} kind={place} reset={desk.at} cards={spare} broken={isOverview && needs === null}>
      {isChat && <ChatTab chat={chat} now={now} lead={lead} nameOf={nameOf} tries={tries} onTry={goTry} at={route.at ?? null} newest={route.newest === true} onAt={atMessage} settingsFirst={chatSettings} onSettingsShown={() => setChatSettings(false)} words={tried('words', () => wordsWaiting({ ...board, since, now }), null)} onWords={goWords} />}
      {isFeed && <FeedTab feed={feed} at={route.post ?? null} onAt={atPost} now={now} roster={roster} filter={feedFilter} setFilter={setFeedFilter}
            files={route.files === true} paper={route.item} papers={papers} folder={papersFolder} setFolder={setPapersFolder} onResults={toResults} />}
      {isBoard && <BoardTab board={board} roster={roster} filters={filters} focus={route.item} focusWhy={focusWhy} archived={route.archived === true} focusFrom={focusFrom} onResults={toResults}
            onOpen={openItem} onCloseFocus={() => go({ tab: 'board' })} reminders={reminders} answers={onItem} now={now} />}
      {onStand && <Stand needs={needs} chip={nowChip} roster={roster} payload={payload} answer={headsUp} fresh={fresh} home={home} now={now} onLeave={leaveStand} />}
      {desk.at !== null && <Desk key={desk.at} desk={desk} needs={needs} payload={payload} payloadAt={readAt} since={since} now={now} roster={roster} board={board} filters={filters}
            onOpenItem={id => openItem(id, 'waiting')} onOpenLinked={id => openItem(id, 'link')} onChanged={refresh} reminders={reminders} findings={findings} answers={answers} home={home} posts={posts} />}
      {isOverview && desk.at === null && !onStand && <Overview payload={payload} payloadAt={readAt} since={since} now={now} needs={needs} roster={roster} board={board} waiting={waiting} setWaiting={setWaiting}
            onOpenItem={id => openItem(id, 'waiting')} onOpenArchived={id => openItem(id, 'archived')} onChanged={refresh} agentsTab={agentsTab} setAgentsTab={setAgentsTab}
            away={away} onGo={goSince} down={down} bed={bed} bedState={bedState} onBed={goBed} tries={tries} onTry={goTry} onSettings={goSettings}
            headsUp={headsUp} onOpenLinked={id => openItem(id, 'link')} morning={morning} morningWords={morningWords} morningHref={fullLink(morning?.name ?? null, papers.papers)} reminders={reminders} reminderGone={reminderGone} onReminderGone={() => setReminderGone(false)} findings={findings} answers={answers} home={home} posts={posts} />}
      </TabNet>
    </div>
    </BellProvider>
    </ThroughProvider>
    </TodayProvider>
    </RecoverProvider>
  );
}
