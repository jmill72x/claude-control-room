import { useCallback, useEffect, useRef, useState } from 'react';
import * as api from './chatApi.js';
import { holdReload } from './buildWatch.js';
import { hasUnsent } from '../lib/orbit/build.js';
import { isOldSend, isStaleRefusal, sendFailure, mergeMessages, mergeFresh, applyEdit, applyState, lastSeq, oldestId, newClientId, upsertPermission, changedCard, redrawChanged, withStatus, phaseFor, afterStreamRefusal, sha256Hex, keepCard, rememberDismissed, forgetDismissed, goneMarks, readDismissed, packDismissed, DISMISSED_KEY, overStream, noteFailed, failedTap, pendingTap, tapAnswer, tapWait, endPending, stillWaits, intake, PAGE } from '../lib/orbit/chat.js';
import { canClear, lineAnswered, withoutAnswered } from '../lib/orbit/refused.js';
import { reachFrom, reachStep, singleFlight, REACH_PAGE, REACH_PAGES_MAX } from '../lib/orbit/chat-search.js';
import { askId, askEnded } from '../lib/orbit/machine-ask.js';
import { latestReads } from '../lib/orbit/latest.js';
import { sendWithFiles, shownFiles, withPicked } from '../lib/orbit/send-files.js';
import { boxFull, hasDraft } from '../lib/orbit/chat-draft.js';
import { REF_OLD, canDropRef, refTaken } from '../lib/orbit/ask-about.js';
import { draft, takeBack, useDraft } from './chatDraft.js';
import { outBox } from './outBox.js';
import { looks } from './refLooks.js';
import { names } from './idNames.js';
import { paperNames } from './paperNames.js';
import { desk as plainDesk } from './plainWords.js';
import { choiceDesk, useChoiceDesk } from './chatChoices.js';
import { choiceHolds, lineHoldsUntil, LINE_HOLD_MS } from '../lib/orbit/chat-choices.js';
import { story } from './storyDesk.js';
import { voice as voiceNote } from './voiceDesk.js';
import { proven } from './proven.js';
import { cardEnded } from './cardNotices.js';
import { saysOut } from '../lib/orbit/stepping-out.js';
import { POLL_MS, POLL_MAX_MS } from '../lib/orbit/voice.js';
import { prepareFile } from './photo.js';
import { bringBack, pasteKeep } from './pasteKeep.js';
import { takenOff } from './takenOff.js';
import { pairingState } from '../lib/orbit/taken-off.js';
import { inThread } from '../lib/orbit/paste-keep.js';

// The Chat tab's state (jarvis-os-chat-spec.md, C5): whether this device is
// paired, the thread, the open permission requests, the status, and the stream.
//
// The stream is an EventSource on /api/chat/stream. On its own reconnects the
// browser sends Last-Event-ID (each message event's id is its seq) and the server
// replays after it. iOS suspends a background tab's connections without an error,
// so when the page becomes visible again the stream is closed and opened anew
// from the highest seq the page holds (`?after=`), which replays whatever was
// missed. A stream the server ends (a revoke sends one last `revoked` event, and
// a later open gets 401) sends the page back to the pairing screen.
//
// A send is optimistic: the bubble appears at once with a `clientId`, the server
// dedups on that id, so a retry after a lost answer never doubles the message.
// Nothing here sends again by itself: a second attempt is always a tap (Retry or
// Send now). The send says when the message was written, and the server holds a
// first attempt that arrives too late (lib/orbit/chat.js, unsentWords).
const REOPEN_MS = 3000;
const PAIR_POLL_MS = 2000;

// The cards that have gone, in this device's storage (lib/orbit/chat.js, readDismissed); with
// none to write to, the page's own list is all there is.
const goneList = {
  read() { try { return readDismissed(window.localStorage.getItem(DISMISSED_KEY), Date.now()); } catch { return new Map(); } },
  write(list) { try { window.localStorage.setItem(DISMISSED_KEY, packDismissed(list)); } catch { /* memory only */ } }
};

const cardKey = p => `${p.requestId}:${p.relayedAt ?? p.openedAt}`;

export function useChat({ active }) {
  const [phase, setPhase] = useState('checking'); // checking | unpaired | paired | off | forbidden | error
  const [device, setDevice] = useState(null);
  // Whether the server has Shortcut keys on (the status answer says so).
  const [shortcutsOn, setShortcutsOn] = useState(false);
  const [status, setStatus] = useState(null);
  const [messages, setMessages] = useState([]);
  const [permissions, setPermissions] = useState(() => new Map());
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [stream, setStream] = useState('closed'); // closed | open
  const [caught, setCaught] = useState(false); // this stream's first page is in: the thread has what came meanwhile
  const [problem, setProblem] = useState(null);
  const [pairing, setPairing] = useState(null); // { name, code, expiresAt, state }
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  // A new build's reload waits while a message is still on its way (or failed
  // and not yet retried or discarded): its files live only in this page.
  const unsent = hasUnsent(messages);
  useEffect(() => {
    holdReload('chat-unsent', unsent);
    return () => holdReload('chat-unsent', false);
  }, [unsent]);
  // So does a tap on a choice while it waits, and for an hour the line that says it did not go.
  const choice = useChoiceDesk();
  const choosing = choiceHolds(choice);
  useEffect(() => {
    holdReload('chat-choice', choosing);
    return () => holdReload('chat-choice', false);
  }, [choosing]);
  const lineUntil = lineHoldsUntil({ state: choice, messages });
  useEffect(() => {
    // The line's time may be the server's clock: never longer than the hour from here.
    const left = lineUntil === null ? 0 : Math.min(lineUntil - Date.now(), LINE_HOLD_MS);
    if (left <= 0) return undefined;
    holdReload('chat-choice-line', true, { unsent: false });
    const timer = setTimeout(() => holdReload('chat-choice-line', false), left);
    return () => { clearTimeout(timer); holdReload('chat-choice-line', false); };
  }, [lineUntil]);
  // So does a message still being written, on any tab: it is only in this page (chatDraft.js).
  const drafted = hasDraft(useDraft());
  useEffect(() => {
    holdReload('chat-draft', drafted);
    return () => holdReload('chat-draft', false);
  }, [drafted]);
  const esRef = useRef(null);
  // The cards that have gone (dismissed, or by themselves once answered), kept across streams
  // and reloads: the server replays a request that timed out here for an hour, and one that has
  // gone must not come back. Kept two hours, at most DISMISSED_MAX of them (rememberDismissed).
  const dismissedRef = useRef(null);
  dismissedRef.current ??= goneList.read();
  // The cards that refused themselves and whose line was answered (lib/orbit/refused.js), here or on another
  // device: the last status on this stream says which. Each status follows the word of a new refusal, so
  // only a status takes one away, and a later word on one that went brings back none but a call still open.
  const lastStatusRef = useRef(null);
  const answeredRef = useRef(new Set());
  const reopenRef = useRef(null);
  const aliveRef = useRef(true);
  const reachGateRef = useRef(null); // one jump to a search result at a time
  if (reachGateRef.current === null) reachGateRef.current = singleFlight();
  const pairingRef = useRef(null); // the pairing poll's timer
  const pollRef = useRef(null);    // the poll itself, for a pairing resumed after a reload
  // This device's own record is read from several places (load, stream open, an ask's
  // end): an answer applies only when it is newer than the one shown (lib/orbit/latest.js;
  // Ultron's 12-11 lows).
  const deviceReadsRef = useRef(null);
  deviceReadsRef.current ??= latestReads();

  const closeStream = useCallback(() => {
    clearTimeout(reopenRef.current);
    reopenRef.current = null;
    if (esRef.current) { esRef.current.close(); esRef.current = null; }
    setStream('closed');
    setCaught(false);
  }, []);

  // A refusal that means "this device is not paired" ends the session here, and
  // nothing of it stays behind: a later pairing starts from an empty thread.
  const unpaired = useCallback(() => {
    closeStream();
    // A read still in flight must not put the device back.
    deviceReadsRef.current.reset();
    setDevice(null);
    pasteKeep.hide(); // before the box is emptied: what it has stored stays (lib/orbit/paste-keep.js)
    setMessages([]);
    setPermissions(new Map());
    answeredRef.current = new Set();
    dismissedRef.current = new Map();
    goneList.write(dismissedRef.current);
    setStatus(null);
    setHasOlder(false);
    voiceNote.forget();
    paperNames.clear();
    choiceDesk.clear();
    names.clear();
    plainDesk.clear();
    story.hide();
    outBox.forget();
    draft.clear();
    looks.clear();
    setPhase('unpaired');
    // Taken off the list while this page was not in view? Then what it has stored goes too.
    takenOff.look();
  }, [closeStream]);
  // Heard on another tab: the open page lets go of the thread and the box as well. (Unpaired already, it has,
  // and doing it again would ask again, without end.)
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  useEffect(() => takenOff.tell(() => { if (phaseRef.current !== 'unpaired') unpaired(); }), [unpaired]);

  // This device's own record (its name and approver mark) as the status route has it
  // now. Read at load, and again whenever the stream opens (back from the background)
  // and when an ask ends, since an ask's end may have changed the mark (board 880d0333).
  // A failed read changes nothing, and an answer older than one already applied is
  // dropped: two reads can answer out of order. An older good answer still applies when
  // the newer read failed (Ultron's 12-11 lows, boards 06223c6d and 0fa88ee3).
  const refreshDevice = useCallback(() => {
    deviceReadsRef.current.run(() => api.chatStatus(), s => { if (aliveRef.current && s?.device) setDevice(s.device); });
  }, []);

  // A status (an event or /api/chat/status's answer) also clears the open cards
  // the server no longer counts.
  const askSeenRef = useRef(null);
  const applyStatus = useCallback(s => {
    setStatus(s);
    choiceDesk.heard(s?.choice);
    lastStatusRef.current = s;
    for (const p of permissionsRef.current.values()) if (lineAnswered(p, s)) answeredRef.current.add(cardKey(p));
    setPermissions(map => withoutAnswered(withStatus(map, s), s));
    const ended = askEnded(askSeenRef.current, s);
    askSeenRef.current = askId(s);
    if (ended) refreshDevice();
  }, [refreshDevice]);

  const openStream = useCallback(() => {
    if (!aliveRef.current) return;
    closeStream();
    const es = new EventSource(api.streamUrl(lastSeq(messagesRef.current)));
    esRef.current = es;
    // The server replays every open request on connect, so the cards start over
    // with each stream: one answered while the page was away doesn't linger. (But for one his
    // own tap failed on: it says so until the server sends it again, or he has read it.)
    setPermissions(overStream);
    const parse = e => { try { return JSON.parse(e.data); } catch { return null; } };
    // On every open, the browser's own reconnects included: the latest page again. A
    // resumed stream replays only newer messages and no state changes, so a message the
    // channel took meanwhile would read `queued` here, and the banner call it stuck
    // (lib/orbit/chat.js, mergeFresh; Ultron 2026-11-19). A failed fetch changes nothing.
    es.addEventListener('open', () => {
      setStream('open');
      refreshDevice();
      api.latestMessages(PAGE).then(page => {
        if (!aliveRef.current || esRef.current !== es) return;
        setMessages(list => mergeFresh(list, page?.messages));
        setCaught(true);
      }).catch(() => { if (aliveRef.current && esRef.current === es) setCaught(true); });
    });
    es.addEventListener('status', e => { const s = parse(e); if (s) applyStatus(s); });
    es.addEventListener('message', e => { const m = parse(e); if (m) setMessages(list => mergeMessages(list, m)); });
    es.addEventListener('edit', e => { const m = parse(e); if (m) setMessages(list => applyEdit(list, m)); });
    es.addEventListener('state', e => { const s = parse(e); if (s) setMessages(list => applyState(list, s)); });
    es.addEventListener('permission', e => {
      const p = parse(e);
      if (!p || !keepCard(p, dismissedRef.current)) return;
      // (A refused one comes this way only as the stream opens, after its status.)
      if (lineAnswered(p, lastStatusRef.current)) { answeredRef.current.add(cardKey(p)); return; }
      if (stillWaits(p)) {
        const left = forgetDismissed(dismissedRef.current, p.requestId);
        if (left !== dismissedRef.current) { dismissedRef.current = left; goneList.write(left); }
      }
      setPermissions(map => upsertPermission(map, p));
    });
    es.addEventListener('permission-closed', e => { const p = parse(e); if (p) cardEnded(); if (p && keepCard(p, dismissedRef.current) && !(canClear(p) && answeredRef.current.has(cardKey(p)))) setPermissions(map => upsertPermission(map, p)); });
    es.addEventListener('revoked', () => { story.forget(); pasteKeep.forget(); unpaired(); });
    es.addEventListener('error', () => {
      // The browser retries by itself while the connection merely dropped; once it
      // gives up (an HTTP error, such as 401 after a revoke), ask the status route
      // why, and open again in 3 s unless the answer is a refusal that stays
      // (not paired, not the owner, or the chat turned off).
      if (es.readyState !== EventSource.CLOSED) { setStream('closed'); return; }
      if (esRef.current !== es) return;
      esRef.current = null;
      setStream('closed');
      api.chatStatus().then(s => {
        if (!aliveRef.current) return;
        applyStatus(s);
        reopenRef.current = setTimeout(openStream, REOPEN_MS);
      }).catch(err => {
        if (!aliveRef.current) return;
        const next = afterStreamRefusal(err);
        if (next.reopen) { reopenRef.current = setTimeout(openStream, REOPEN_MS); return; }
        if (next.phase === 'unpaired') { unpaired(); return; }
        setPhase(next.phase);
        setProblem(String(err?.message ?? err));
      });
    });
  }, [closeStream, unpaired, applyStatus, refreshDevice]);

  // The thread's first load: the status (which also says whether this device is
  // paired), the latest page, then the stream.
  const load = useCallback(async () => {
    setProblem(null);
    try {
      // /api/pair/status answers 200 to any device: paired (its own name), or
      // none, pending or expired, so an unpaired device never takes a 401 here.
      const p = await api.pairStatus();
      if (!aliveRef.current) return;
      if (p.state !== 'paired') {
        if (p.state === 'pending') {
          // A pairing started before a reload: its cookie lives on, so keep polling.
          setPairing(prev => prev ?? { name: null, code: null, expiresAt: p.expiresAt ?? null, state: 'pending', error: null });
          clearTimeout(pairingRef.current);
          pairingRef.current = setTimeout(() => pollRef.current?.(), PAIR_POLL_MS);
        }
        unpaired();
        return;
      }
      const ticket = deviceReadsRef.current.take();
      const s = await api.chatStatus();
      if (!aliveRef.current) return;
      // The record first: a read the status then starts (an ask's end) is newer, and wins.
      if (deviceReadsRef.current.claim(ticket)) setDevice(s.device ?? null);
      applyStatus(s);
      setShortcutsOn(s.shortcutKeys === true);
      const page = await api.latestMessages(PAGE);
      if (!aliveRef.current) return;
      setMessages(list => mergeMessages(list, page.messages));
      setHasOlder(page.messages.length >= PAGE);
      setPhase('paired');
      openStream();
      // A message with a paste that a page before this one still had: back in the box, or as a bubble that
      // did not go. One the thread has already had only lost the server's answer.
      pasteKeep.open({
        bring: bringBack,
        back: m => {
          if (inThread(m, page.messages)) { pasteKeep.done(m.clientId); return; }
          setMessages(list => (list.some(x => x.clientId === m.clientId) ? list : [...list, m]));
        }
      }).catch(() => {});
    } catch (err) {
      if (!aliveRef.current) return;
      const next = phaseFor(err);
      setPhase(next);
      if (next === 'unpaired') unpaired();
      else setProblem(String(err?.message ?? err));
    }
  }, [openStream, unpaired, applyStatus]);

  useEffect(() => {
    aliveRef.current = true;
    if (!active) return undefined;
    load();
    return () => { aliveRef.current = false; closeStream(); };
  }, [active, load, closeStream]);

  // Back from the background: open the stream anew from where the page is.
  useEffect(() => {
    if (!active) return undefined;
    // Away (another app, the lock screen, another tab): the stream closes at once,
    // so the server knows this device is not looking and may push to it after
    // 10 s (server/lib/chat-push.mjs). iOS would only freeze it, and a frozen
    // stream still counts as open on the server.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') { closeStream(); return; }
      if (phase === 'paired') openStream();
      // The icon's badge (a notification's, or the page's own count) is cleared by
      // useUnseen.js whenever the Chat tab is in view.
    };
    const onHide = () => closeStream();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    window.addEventListener('pageshow', onVisible);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
      window.removeEventListener('pageshow', onVisible);
      window.removeEventListener('pagehide', onHide);
    };
  }, [active, phase, openStream, closeStream]);

  // ---- older history (scroll-up) ----
  // Skipped while a jump (reach) loads the same history: two loaders would race on
  // the thread and on `hasOlder`.
  const loadOlder = useCallback(async () => {
    const before = oldestId(messagesRef.current);
    if (!before || loadingOlder || reachGateRef.current.busy()) return 0;
    setLoadingOlder(true);
    try {
      const page = await api.messagesBefore(before, PAGE);
      if (!aliveRef.current) return 0;
      setMessages(list => mergeMessages(list, page.messages));
      setHasOlder(page.messages.length >= PAGE);
      return page.messages.length;
    } catch (err) {
      if (err?.status === 401) unpaired();
      return 0;
    } finally {
      if (aliveRef.current) setLoadingOlder(false);
    }
  }, [loadingOlder, unpaired]);

  // ---- reaching a message (a search result) ----
  // Loads older history, 100 at a time and 20 pages at most, until the message with
  // `target.id` is in the thread. The outcome is 'found', 'passed' or 'start' (the
  // store no longer holds it), 'too-far', 'newer' (past what the thread holds: the
  // stream has not brought it yet) or 'error'; lib/orbit/chat-search.js words each one.
  // One jump at a time: a second while one loads answers 'busy' and loads nothing.
  // `givenUp()` true ends it before its next page, or before that page moves the thread.
  const reach = useCallback((target, givenUp = () => false) => reachGateRef.current.run(async () => {
    const have = messagesRef.current;
    if (have.some(m => m.id === target.id)) return 'found';
    // From the nearest message after it, not from the oldest: a thread left open while more
    // than a page of messages came has a gap, and what the target sits in may be the gap.
    let before = reachFrom(have, target);
    if (before === null) return 'newer';
    for (let i = 0; i < REACH_PAGES_MAX; i++) {
      let page;
      try {
        page = await api.messagesBefore(before, REACH_PAGE);
      } catch (err) {
        if (err?.status === 401) unpaired();
        return 'error';
      }
      if (!aliveRef.current || givenUp()) return 'error';
      const list = Array.isArray(page?.messages) ? page.messages : [];
      setMessages(cur => mergeMessages(cur, list));
      // A page inside a gap says nothing about what is older than the thread.
      if (list.length < REACH_PAGE || !have.some(m => Number.isInteger(m.seq) && m.seq < list[0].seq)) setHasOlder(list.length >= REACH_PAGE);
      const step = reachStep(list, target, REACH_PAGE);
      if (step !== 'more') return step;
      before = list[0].id;
    }
    return 'too-far';
  }, 'busy', givenUp), [unpaired]);

  // ---- sending ----
  const setPending = (clientId, patch) => setMessages(list => list.map(m => (m.clientId === clientId && !Number.isInteger(m.seq) ? { ...m, ...patch } : m)));

  // Whether a voice note uploaded again is heard: its transcript, asked for each second.
  const heard = useCallback(async id => {
    for (let waited = 0; waited < POLL_MAX_MS && aliveRef.current; waited += POLL_MS) {
      await new Promise(ok => setTimeout(ok, POLL_MS));
      const v = await api.voiceStatus(id).catch(err => (err?.status ? { state: 'failed' } : null));
      if (v?.state === 'done') return Boolean(v.text);
      if (v?.state === 'failed') return false;
    }
    return false;
  }, []);

  // `files` are { name, blob } already resized by the composer; each is uploaded first, and
  // again when the server no longer holds it (lib/orbit/send-files.js).
  // `confirmed`: this attempt is the owner's tap, so the server sends it whatever its age.
  // One attempt at a time for a message: the second of two quick taps does nothing.
  const sendingRef = useRef(new Set());
  const statusRef = useRef(status);
  statusRef.current = status;
  const deliver = useCallback(async (pending, { confirmed = false } = {}) => {
    const { clientId } = pending;
    if (sendingRef.current.has(clientId)) return;
    sendingRef.current.add(clientId);
    setPending(clientId, { failed: false, stale: false, error: null, lost: [], picked: false, refGone: false, refOld: false, ref: pending.ref ?? null });
    try {
      // Never passed on without what it is about.
      if (pending.ref && !refTaken(statusRef.current)) { setPending(clientId, { failed: true, error: REF_OLD, refOld: true }); return; }
      const r = await sendWithFiles(pending, {
        confirmed, upload: api.uploadAttachment, send: api.sendMessage, heard,
        patch: p => { pasteKeep.patch(clientId, p); setPending(clientId, { ...p, attachments: shownFiles(pending.files, p.attachmentIds) }); }
      });
      if (saysOut(pending.text)) proven('out');
      pasteKeep.done(clientId);
      // Also when he has left the Chat tab meanwhile: the bubble must not say Sending for good.
      setMessages(list => {
        // The live event may have come first: then the bubble just goes.
        if (list.some(m => m.id === r.id && Number.isInteger(m.seq))) return list.filter(m => !(m.clientId === clientId && !Number.isInteger(m.seq)));
        return list.map(m => (m.clientId === clientId && !Number.isInteger(m.seq) ? { ...m, id: r.id } : m));
      });
    } catch (err) {
      if (err?.status === 401) { unpaired(); return; }
      // Written too long ago and not stored: the bubble asks for Send now.
      if (isStaleRefusal(err)) { setPending(clientId, { failed: true, stale: true, error: null }); return; }
      // A file this page no longer has, or that the server won't take: it is picked again.
      if (err?.lost) { setPending(clientId, { failed: true, error: err.words, lost: err.lost }); return; }
      setPending(clientId, { failed: true, error: sendFailure(err, navigator.onLine), refGone: err?.body?.refGone === true });
    } finally {
      sendingRef.current.delete(clientId);
    }
  }, [unpaired, heard]);

  // `voice` (lib/orbit/voice.js noteForSend): a voice note already uploaded, first among
  // the files and so never uploaded again; flagged as a voice note when `transcribed`.
  // `written`: when its words were written, if that was before this tap. Long before, the tap is his
  // word that they go all the same, and the server marks them late for the lead (chat-late.mjs).
  const send = useCallback(({ text, replyTo = null, files = [], voice = null, ref = null, written = null }) => {
    const clientId = newClientId();
    const all = voice ? [{ name: voice.name, blob: voice.blob, kind: 'audio' }, ...files] : files;
    const pending = {
      clientId, id: null, seq: null, at: Date.now(), from: 'jeff', kind: 'chat', text, replyTo,
      device: device?.name ?? null, attachments: shownFiles(all, voice ? [voice.id] : []),
      editedAt: null, state: null, failed: false, error: null, files: all, attachmentIds: voice ? [voice.id] : [],
      voice: voice?.transcribed ? { id: voice.id } : null, ref, written
    };
    pasteKeep.sending(pending); // before the box lets go of it
    setMessages(list => [...list, pending]);
    deliver(pending, { confirmed: isOldSend(pending) });
    return clientId;
  }, [device, deliver]);

  const retry = useCallback(clientId => {
    const pending = messagesRef.current.find(m => m.clientId === clientId && !Number.isInteger(m.seq));
    if (pending) deliver(pending, { confirmed: true });
  }, [deliver]);

  // One whose thing is gone (ask-about.js, canDropRef) goes back to the message box without it,
  // and he sends it himself (chat-draft.js, backInBox). Nothing is sent here. Answers why not,
  // or null.
  const withoutRef = useCallback(clientId => {
    const pending = messagesRef.current.find(m => m.clientId === clientId && !Number.isInteger(m.seq));
    if (!canDropRef(pending)) return null;
    if (!takeBack(pending)) return boxFull(draft.get(), outBox.get().noting);
    pasteKeep.done(clientId);
    setMessages(list => list.filter(m => !(m.clientId === clientId && !Number.isInteger(m.seq))));
    return null;
  }, []);

  // Files picked again for a bubble that lost some: made ready as in the composer and put in
  // their places. Nothing is sent: that is his next tap. Answers what was left out, or null.
  const addAgain = useCallback(async (clientId, list) => {
    const find = () => messagesRef.current.find(m => m.clientId === clientId && !Number.isInteger(m.seq) && m.failed);
    const m = find();
    if (!m) return null;
    const { take, note } = intake(list, m.files.length - (m.lost?.length ?? 0));
    const ready = [];
    let unread = null;
    for (const { file, kind } of take) {
      try { ready.push(await prepareFile(file, kind)); } catch (err) { unread = `Couldn't read ${file.name}: ${err?.message ?? err}`; }
    }
    const still = find();
    if (ready.length > 0 && still) { const p = withPicked(still, ready); pasteKeep.sending({ ...still, ...p }); setPending(clientId, p); }
    return unread ?? note;
  }, []);

  const discard = useCallback(clientId => { pasteKeep.done(clientId); setMessages(list => list.filter(m => !(m.clientId === clientId && !Number.isInteger(m.seq)))); }, []);

  // ---- verdicts ----
  // The verdict carries the hash of the card the tap was made on (`shown`, its
  // shownInput, from the card as it was drawn at the tap), never the
  // latest copy, so a tap on a card that changed since (the request changed under the
  // same id, or the gate redrew it) is refused (Ultron's L2, 11-13).
  const permissionsRef = useRef(permissions);
  permissionsRef.current = permissions;
  const verdict = useCallback(async (requestId, behavior, copy) => {
    const held = permissionsRef.current.get(requestId);
    let sent = false;
    try {
      if (!held) return { ok: false, error: 'this request is no longer on the page' };
      if (typeof copy !== 'string') return { ok: false, error: 'this card cannot say what it showed; reload' };
      setPermissions(map => noteFailed(map, requestId, pendingTap(behavior)));
      const shown = await sha256Hex(copy);
      sent = true;
      const r = tapAnswer(await api.answerPermission(requestId, behavior, shown));
      setPermissions(map => { const p = map.get(requestId); return p && p.state !== 'refused' ? upsertPermission(map, { ...p, state: r.state, answeredBy: device?.name ?? p.answeredBy ?? null, answeredAt: r.answeredAt ?? Date.now(), failed: null }) : endPending(map, requestId, null); });
      return { ok: true };
    } catch (err) {
      if (err?.status === 401) unpaired();
      // 409 "changed": the card changed under the tap (an exact command was disputed
      // after the page drew it). The answer carries the card as it is now: draw it, and
      // ask for a fresh look before another tap.
      const fresh = changedCard(err, requestId);
      if (fresh) {
        // Only over a copy that is still open: a close that came meanwhile is newer (N1).
        if (keepCard(fresh, dismissedRef.current)) setPermissions(map => { const next = redrawChanged(map, fresh); return endPending(next, requestId, next === map ? { tap: behavior, unsure: false } : null); });
        return { ok: false, error: 'this request changed while it was on screen; read the card again before answering' };
      }
      // Any other 409: already answered (in Discord, or on another device); the
      // server's own event tells the card what happened. The tap that failed is kept on the
      // card, so that it does not go by itself before he has read that (leavesIn).
      const failed = sent ? failedTap(behavior, err) : { tap: behavior, unsure: false };
      if (err?.status !== 401) setPermissions(map => noteFailed(map, requestId, failed, dismissedRef.current.has(requestId) ? null : held));
      return { ok: false, error: String(err?.message ?? err), ...tapWait(err) };
    }
  }, [unpaired, device]);
  const dismissPermission = useCallback(requestId => {
    // (Dismiss, and a card that goes by itself: useLeaving.js.) What another tab of this device
    // wrote meanwhile stays on the list.
    for (const id of goneMarks(permissionsRef.current.get(requestId) ?? { requestId })) {
      dismissedRef.current = rememberDismissed(new Map([...goneList.read(), ...dismissedRef.current]), id, Date.now());
    }
    goneList.write(dismissedRef.current);
    setPermissions(map => { const next = new Map(map); next.delete(requestId); return next; });
  }, []);

  // ---- pairing (§2.2) ----
  useEffect(() => () => clearTimeout(pairingRef.current), []);
  const pollPairing = useCallback(async () => {
    try {
      const r = await api.pairStatus();
      if (!aliveRef.current) return;
      if (r.state === 'paired') { setPairing(null); load(); return; }
      setPairing(p => (p ? { ...p, state: pairingState(r.state) } : p));
      if (r.state === 'pending') pairingRef.current = setTimeout(pollPairing, PAIR_POLL_MS);
    } catch (err) {
      if (!aliveRef.current) return;
      setPairing(p => (p ? { ...p, state: 'error', error: String(err?.message ?? err) } : p));
    }
  }, [load]);
  pollRef.current = pollPairing;
  const startPairing = useCallback(async name => {
    clearTimeout(pairingRef.current);
    setPairing({ name, code: null, expiresAt: null, state: 'starting', error: null });
    try {
      const r = await api.pairStart(name);
      if (!aliveRef.current) return;
      // `first`: nothing was paired when the code was made, so the Mac mini approves it.
      setPairing({ name, code: r.code, expiresAt: r.expiresAt, state: 'pending', error: null, first: typeof r.first === 'boolean' ? r.first : null });
      pairingRef.current = setTimeout(pollPairing, PAIR_POLL_MS);
    } catch (err) {
      if (!aliveRef.current) return;
      setPairing({ name, code: null, expiresAt: null, state: 'error', error: String(err?.message ?? err) });
    }
  }, [pollPairing]);
  const cancelPairing = useCallback(() => { clearTimeout(pairingRef.current); setPairing(null); }, []);

  // ---- devices ----
  const devices = useCallback(() => api.listDevices().then(r => r.devices), []);
  // Answers the server's answer: `pending: true` when the revoke was only asked for (the
  // last device with Face ID is revoked with its own Face ID, on the card in its Chat
  // tab), and then nothing is revoked yet, this device included.
  // `opts.again`: Revoke again (lib/orbit/chat.js, revokePath).
  const revoke = useCallback(async (id, opts) => {
    const r = await api.revokeDevice(id, opts);
    if (r?.pending === true) return r;
    if (device && id === device.id) { story.forget(); pasteKeep.forget(); unpaired(); } // the stream may close before its `revoked`
    return r;
  }, [device, unpaired]);
  const approve = useCallback(code => api.pairApprove(code), []);
  // Shortcut keys: null when the server has them off (404), so the sheet shows nothing.
  const shortcutKeys = useCallback(() => api.listShortcutKeys().catch(err => { if (err?.status === 404) return null; throw err; }), []);
  const newShortcutCode = useCallback(name => api.newShortcutCode(name), []);
  const revokeShortcutKey = useCallback((id, opts) => api.revokeShortcutKey(id, opts), []);

  return {
    phase, problem, device, status, messages, permissions, hasOlder, loadingOlder, stream, caught,
    reload: load, loadOlder, reach, send, retry, withoutRef, addAgain, discard, verdict, dismissPermission,
    pairing, startPairing, cancelPairing, pollPairing, devices, revoke, approve,
    shortcutsOn, shortcutKeys, newShortcutCode, revokeShortcutKey
  };
}
