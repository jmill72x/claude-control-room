import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import { useReducedMotion } from './useReducedMotion.js';
import { Avatar } from './Avatar.jsx';
import Markdown from './Markdown.jsx';
import { Named } from './IdName.jsx';
import { keepEnd } from './idNames.js';
import { attachmentUrl } from './chatApi.js';
import { prepareFile } from './photo.js';
import { useVoiceNote, voice as desk } from './voiceDesk.js';
import { noteAbout, noteApart } from '../lib/orbit/note-about.js';
import { AGAIN, canRecord, clockText, warnLine, stopWords, failedLine, noteAgain, noteEmpty, noteLine, notePending, noteForSend, noteStuck, noteWaits, noteWordless, NOTE_STUCK, isAudioType } from '../lib/orbit/voice.js';
import * as push from './pushApi.js';
import { holdReload } from './buildWatch.js';
import { takeBox } from './chatBox.js';
import { draft, useDraft } from './chatDraft.js';
import { AboutLine, AboutStrip, WasStrip } from './AskAbout.jsx';
import { BriefBubble } from './BriefBubble.jsx';
import { Choices } from './Choices.jsx';
import { choiceDesk, useChoiceDesk } from './chatChoices.js';
import { choiceMark, choiceNote, choicesUnder } from '../lib/orbit/chat-choices.js';
import { listLines } from '../lib/orbit/landing-over.js';
import { asksIn } from '../lib/orbit/paper-names.js';
import { SetAside } from './SetAside.jsx';
import { BackupAlerts } from './BackupAlerts.jsx';
import { Switches } from './Switches.jsx';
import { FireDrill } from './FireDrill.jsx';
import { DeviceCheckRow } from './DeviceCheck.jsx';
import { DatesRow } from './DatesRow.jsx';
import { NewHere, NewHereRow } from './NewHere.jsx';
import { AnswerStrip, OkAsk, StoryRow, StorySetting, useRowUp, useStoryRow } from './StoryRow.jsx';
import { boxNow, dropAnswer, putBackUnbegun, sendBox, useAnswer, useStory, writeBox } from './storyBox.js';
import { PART_MAX, PARTS_MAX } from '../lib/orbit/story-question.js';
import { NOTE_GOES, NOTE_STAYS, PASTE_ELSEWHERE, answerBlock, noteKeptLine, sameBox } from '../lib/orbit/story-row.js';
import { isGoAhead } from '../lib/orbit/choice-rule.js';
import { whoseTurn } from '../lib/orbit/chat-turn.js';
import { useCheckBox } from './deviceCheck.js';
import { outBox, useOutBox } from './outBox.js';
import { usePasteKept } from './pasteKeep.js';
import { chipWords, isPaste, KEPT, NOT_KEPT, roomFor, takePaste } from '../lib/orbit/long-paste.js';
import { sentPaste, sizeWords, unsentPaste } from '../lib/orbit/paste-chip.js';
import { PasteChip } from './PasteChip.jsx';
import { canDropRef } from '../lib/orbit/ask-about.js';
import { BACK_LABEL, countsAs, earlier } from '../lib/orbit/chat-draft.js';
import { ChatSearch } from './ChatSearch.jsx';
import { getSpeaker, useCanSpeak, useMiniVoice, useSpeaking, useSpeechLoading, useStopSpeechWhenAway, useVoices } from './useSpeaker.js';
import { langLabel, MINI, SAMPLE_ID } from '../lib/orbit/speech.js';
import { reachProblem, watchJump } from '../lib/orbit/chat-search.js';
import { pushView } from '../lib/orbit/push.js';
import { clock } from '../lib/orbit/page.js';
import { CardLines, LOST_LINES } from './CardLines.jsx';
import { CardLost, CardNet, MessageWritten, Net, useShown } from './Net.jsx';
import { tried } from './faults.js';
import { ASK_LOST, cardReset } from '../lib/orbit/net.js';
import { useHeld, useLeaving } from './useLeaving.js';
import { usePlace } from './usePlace.js';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { cardLines, answerUntilLine } from '../lib/orbit/card-line.js';
import {
  threadRows, lastSeq, tickFor, TICK_MARKS, TICK_WORDS, bannerFor, duringWords, waitsTurn, effectiveStatus, permissionView, cardFields, exactRows, spacesMark, spacesLabel, markerSegments, hasMarker, shownInput, cardWords,sentLine, leavesIn, cardGone, DENY_ONLY_LEAD, NOT_HERE_LABEL, notHereLine, APPROVER_HOW, approverCommand,
  quoted, quoteLine, fileSize, hhmm, MAX_TEXT,
  MAX_FILES, PDF_TYPE, ACCEPT, intake, transferFiles, dragHasFiles, defaultDeviceName, eventLine, quoteWho, NEAR_END_PX, followsEnd,
  isPhotoType, fileLabel, fileWord, viaWords, routineWord, writtenWords, keyLine, keyRows, keyGone, codeState, KEY_IDLE_DAYS, ageLine, expiredLine, refusesLine, restoredLine, staleAskLine,
  deviceRows, revokedToggle, REVOKED_FORGET_HINT, isHeld, heldDeviceLine, revokeAgainStale, tapErrorLine
} from '../lib/orbit/chat.js';
import { RunbookLink } from './Runbook.jsx';
import { RecoverButton, RecoverMenuItem } from './Recover.jsx';
import { noteQueued } from '../lib/orbit/runbook.js';
import { useLandOn } from './useLandOn.js';
import { RefusedHere, useRefusedHere } from './RefusedHere.jsx';
import { ClearCards } from './ClearCards.jsx';
import { useCardsKept } from './useCardsKept.js';
import { StillOpen, useStillOpen } from './StillOpen.jsx';
import { canClear } from '../lib/orbit/refused.js';
import { MachineAskCard } from './MachineAsk.jsx';
import { askCard, askLostWords, noteAsk, pairHow, revokeAsked } from '../lib/orbit/machine-ask.js';
import { answerMark } from '../lib/orbit/answers.js';
import { storyMark } from '../lib/orbit/story-question.js';
import { findingMark } from '../lib/orbit/findings.js';
import { unsentLine } from '../lib/orbit/send-files.js';
import { handPaste, pasteInto, readClip, takeOut, takesCopy } from '../lib/orbit/copy.js';
import { placesStand } from '../lib/orbit/go-there.js';

// The Chat tab (jarvis-os-chat-spec.md, C5): the pairing screen when this device
// holds no cookie, else the thread with the owner on the right and the lead on
// the left, the status banner, the permission cards, the composer and the
// settings sheet. Phone first; on a wide screen the thread sits centred at a
// reading width. Nothing here carries an inline style attribute: the policy has
// no 'unsafe-inline', and the few sizes set at runtime go through the CSSOM.

// `at` is the message the address names ({ seq, id }: a result of Find's), or null; `onAt` is
// told once the thread is there, or can't be. `settingsFirst` opens it on its settings, once (at the
// part it names, when it is a heading's id):
// `onSettingsShown` is told, so the next visit opens on the thread. `tries` and `onTry` are for the
// line about one new thing (NewHere.jsx), `words` and `onWords` for the one about an open question (StillOpen.jsx).
export function ChatTab({ chat, now, lead, nameOf, tries, onTry, at = null, onAt = null, settingsFirst = false, onSettingsShown = null, words = null, onWords = null }) {
  const [settings, setSettings] = useState(settingsFirst);
  // Asked for with Chat open already (Show me, NewHere.jsx), they open too.
  useEffect(() => { if (settingsFirst) { setSettings(settingsFirst); onSettingsShown?.(); } }, [settingsFirst, onSettingsShown]);
  if (chat.phase === 'checking') return <div className="o-wrap o-chat o-chat-note" role="status">Opening the chat…</div>;
  if (chat.phase === 'unpaired') return <Pairing chat={chat} now={now} />;
  if (chat.phase === 'off') return <div className="o-wrap o-chat o-chat-note">The chat isn't switched on on this server yet.</div>;
  if (chat.phase === 'forbidden') return <div className="o-wrap o-chat o-chat-note">The chat is reachable only as the owner, through the tailnet.</div>;
  if (chat.phase === 'error') {
    return (
      <div className="o-wrap o-chat o-chat-note">
        <p>Couldn't open the chat: {chat.problem ?? 'unknown problem'}.</p>
        <button type="button" className="o-cbtn" onClick={chat.reload}>Try again</button>
      </div>
    );
  }
  return (
    <>
      <Thread chat={chat} now={now} lead={lead} nameOf={nameOf} at={at} onAt={onAt} onSettings={() => setSettings(true)} onGo={setSettings} tries={tries} onTry={onTry} covered={settings !== false} words={words} onWords={onWords} />
      {settings && <SettingsSheet chat={chat} now={now} part={settings} onClose={() => setSettings(false)} />}
    </>
  );
}

// ---- pairing (§2.2) ----

function Pairing({ chat, now }) {
  const [name, setName] = useState(() => defaultDeviceName(window.navigator));
  const p = chat.pairing;
  const submit = e => {
    e.preventDefault();
    if (name.trim()) chat.startPairing(name.trim());
  };
  const left = p?.expiresAt ? Math.max(0, Math.ceil((p.expiresAt - now) / 1000)) : null;
  // Who approves: the Mac mini for the first device only, a paired device after that
  // (lib/orbit/machine-ask.js, pairHow; the answer that carried the code said which).
  const how = pairHow(p?.first ?? null);
  return (
    <div className="o-wrap o-chat">
      <div className="o-chat-pair" role="region" aria-label="Pair this device">
        <h2 className="o-chat-h2">Pair this device</h2>
        {!p && (
          <form className="o-chat-pair-form" onSubmit={submit}>
            <p className="o-chat-p">Messages with Jarvis stay on the tailnet. Give this device a name, then approve the code it shows.</p>
            <label className="o-field">
              <span className="o-chat-label">Device name</span>
              <input className="o-input o-chat-input" value={name} maxLength={40} autoComplete="off" placeholder="iPhone" onChange={e => setName(e.target.value)} />
            </label>
            <button type="submit" className="o-cbtn o-cbtn-primary" disabled={!name.trim()}>Get a code</button>
          </form>
        )}
        {p && p.state === 'starting' && <p className="o-chat-p" role="status">Asking for a code…</p>}
        {p && p.code && (p.state === 'pending' || p.state === 'error') && (
          <div className="o-chat-pair-code" role="status">
            <span className="o-chat-label">Code for {p.name}</span>
            <span className="o-mono o-chat-code" aria-label={`Pairing code ${p.code.split('').join(' ')}`}>{p.code}</span>
            <p className="o-chat-p">
              {how.text}{how.command && <> <code className="o-mono o-chat-cmd">bin/chat-pair {p.code}</code>.</>}
              {left !== null && <> The code lasts {left > 60 ? `${Math.floor(left / 60)} more minutes` : `${left} s`}.</>}
            </p>
            <p className="o-chat-sub">{p.state === 'error' ? `Couldn't check: ${p.error}` : 'Waiting for the approval…'}</p>
            <button type="button" className="o-cbtn" onClick={chat.cancelPairing}>Start over</button>
          </div>
        )}
        {p && !p.code && p.state === 'pending' && (
          <div className="o-chat-pair-code" role="status">
            <p className="o-chat-p">A pairing from this device is waiting for its approval (the code was shown before this page reloaded). {how.text}{how.command && <> <code className="o-mono o-chat-cmd">bin/chat-pair &lt;CODE&gt;</code>.</>}</p>
            <button type="button" className="o-cbtn" onClick={chat.cancelPairing}>Start over</button>
          </div>
        )}
        {p && !p.code && p.state === 'error' && (
          <div className="o-chat-pair-code" role="alert">
            <p className="o-chat-p">Couldn't start the pairing: {p.error}.</p>
            <button type="button" className="o-cbtn" onClick={chat.cancelPairing}>Try again</button>
          </div>
        )}
        {p && (p.state === 'expired' || p.state === 'none') && (
          <div className="o-chat-pair-code" role="alert">
            <p className="o-chat-p">That code has expired. Start again for a new one.</p>
            <button type="button" className="o-cbtn" onClick={chat.cancelPairing}>Start over</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ---- the thread ----

const scroller = () => document.scrollingElement ?? document.documentElement;
const distanceFromBottom = () => { const s = scroller(); return s.scrollHeight - s.scrollTop - window.innerHeight; };

function Thread({ chat, now, lead, nameOf, at, onAt, onSettings, onGo, tries, onTry, covered, words, onWords }) {
  const reduced = useReducedMotion();
  const coarse = useMediaQuery('(pointer: coarse)');
  // What is being written is kept in the page, not here (chatDraft.js), the reply with it.
  const { replyTo } = useDraft();
  const { held } = useOutBox(); // the box was filled this moment, and the cards may have moved
  const [viewing, setViewing] = useState(null);
  // The ⋮ menu (search, settings), the search sheet with its last query, and a jump
  // to a search result: `target` waits for the message's row to render, `found` marks
  // it for a moment, `jump` says the page is loading history or why it couldn't.
  const [menu, setMenu] = useState(false);
  const [searching, setSearching] = useState(false);
  const [lastQuery, setLastQuery] = useState('');
  const [target, setTarget] = useState(null);
  const [found, setFound] = useState(null);
  const [jump, setJump] = useState(null); // { busy: true } | { problem }
  const whole = useRef(null); // the message a question is shown in (StillOpen.jsx): what it asks is at its end
  const menuBtnRef = useRef(null);
  const speaking = useSpeaking();
  const speechLoading = useSpeechLoading();
  const canSpeak = useCanSpeak();
  // The Mac's own voice, where the server offers it (the status's `speech`).
  useMiniVoice(chat.status?.speech ?? null);
  useStopSpeechWhenAway();
  const { messages, hasOlder, loadingOlder } = chat;
  const topRef = useRef(null);
  const keep = useRef(null);        // scrollHeight before an older page, to hold the view
  const lastSeqRef = useRef(null);
  const firstRef = useRef(true);
  const addRef = useRef(null);      // the composer's way in for a dropped file
  const pasteRef = useRef(null);    // and for the result of a command (CodeBlock.jsx)
  const onResult = useCallback((id, command) => pasteRef.current?.(id, command), []);
  const [slot, setSlot] = useState(null); // above the cards, for what the composer has to say
  const [dragging, setDragging] = useState(0);
  const rows = threadRows(messages, now);

  // A file dropped anywhere on the thread or the composer joins the message, as
  // if picked. Only a drag that carries files is taken; dragged text is left to
  // the box. The counter rides out the enter/leave pairs of the children.
  const onDragEnter = e => { if (!dragHasFiles(e.dataTransfer)) return; e.preventDefault(); setDragging(n => n + 1); };
  const onDragOver = e => { if (!dragHasFiles(e.dataTransfer)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; };
  const onDragLeave = e => { if (!dragHasFiles(e.dataTransfer)) return; setDragging(n => Math.max(0, n - 1)); };
  const onDrop = e => {
    if (!dragHasFiles(e.dataTransfer)) return;
    e.preventDefault();
    setDragging(0);
    addRef.current?.(transferFiles(e.dataTransfer));
  };

  // Keep the view where it was when older history lands above it.
  useLayoutEffect(() => {
    if (keep.current === null) return;
    const s = scroller();
    s.scrollTop += s.scrollHeight - keep.current;
    keep.current = null;
  }, [messages]);

  // At the end, or on the way there: what grows under the last message (`onGrow`: the words and
  // buttons of one that failed) is then brought over the message box, which would cover it.
  const following = useRef(true);
  const lastTop = useRef(0);
  useEffect(() => {
    const onScroll = () => {
      const top = scroller().scrollTop;
      following.current = followsEnd(following.current, { distance: distanceFromBottom(), up: top < lastTop.current });
      lastTop.current = top;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const toEnd = useCallback(behavior => {
    following.current = true;
    window.scrollTo({ top: scroller().scrollHeight, behavior });
  }, []);
  const onGrow = useCallback(() => { if (!firstRef.current && following.current) toEnd(reduced ? 'auto' : 'smooth'); }, [toEnd, reduced]);
  // The names of the items come in after the messages do, and make them longer (idNames.js).
  useEffect(() => keepEnd(() => { if (firstRef.current || !following.current) return false; toEnd('auto'); return true; }), [toEnd]);

  // Follow the thread: on first load jump to the end; afterwards only when the
  // viewer was near the end, or sent the newest message themselves.
  useEffect(() => {
    const last = messages[messages.length - 1] ?? null;
    const key = last ? `${last.seq}:${last.clientId ?? ''}` : null;
    if (key === lastSeqRef.current) return;
    const wasFirst = firstRef.current;
    const mine = last?.from === 'jeff' && !Number.isInteger(last?.seq);
    lastSeqRef.current = key;
    if (!last) return;
    if (wasFirst || mine || distanceFromBottom() < NEAR_END_PX) {
      firstRef.current = false;
      toEnd(wasFirst || reduced ? 'auto' : 'smooth');
    }
  }, [messages, reduced, toEnd]);

  // Older history when the top comes into view.
  useEffect(() => {
    const el = topRef.current;
    if (!el || !hasOlder || loadingOlder || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      keep.current = scroller().scrollHeight;
      chat.loadOlder().then(n => { if (!n) keep.current = null; });
    }, { rootMargin: '200px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [chat, hasOlder, loadingOlder, messages.length]);

  // A search result picked: load older history until its message is on the page,
  // then bring it into view.
  const pick = async (r, watch = null) => {
    setSearching(false);
    setJump({ busy: true });
    const outcome = await chat.reach({ id: r.id, seq: r.seq }, () => watch?.off === true);
    // Given up meanwhile (below), and said there; or this thread is gone.
    if (watch?.off) return;
    // Refused: an earlier jump is still loading, and its own outcome lands.
    if (outcome === 'busy') return;
    const problem = reachProblem(outcome);
    if (problem) { setJump({ problem }); return; }
    setJump(null);
    setTarget(r.id);
  };
  // The address names a message: go there once the thread reaches as far as it (the thread may
  // be from an hour ago, and what came since is still on its way). Each address is followed
  // once, and given up when he does something himself first, or after ten seconds
  // (lib/orbit/chat-search.js, watchJump).
  const followed = useRef(null);
  const waiting = useRef(null);
  useEffect(() => {
    if (at === null) return undefined;
    const watch = watchJump({ target: window, ended: why => { setJump(why === 'late' ? { problem: reachProblem('late') } : null); onAt?.(); } });
    waiting.current = watch;
    // Its "Loading earlier messages" goes with it: the address can change with no touch here.
    return () => { watch.stop(); setJump(j => (j?.busy ? null : j)); };
  }, [at, onAt]);
  const ready = at !== null && messages.length > 0 && at.seq <= lastSeq(messages);
  useEffect(() => {
    const watch = waiting.current;
    if (!ready || watch.over || followed.current === at) return;
    followed.current = at;
    pick(at, watch).then(() => { if (!watch.off) onAt?.(); });
  });
  useEffect(() => {
    if (!target) return;
    const sel = `[data-mid="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(target) : target}"]`;
    const el = document.querySelector(sel);
    if (!el) return; // the render that holds it comes with `messages`
    // Smooth only over a short way: a long glide (thousands of rows) takes seconds and
    // shows nothing, and the mark would fade before it landed.
    const far = Math.abs(el.getBoundingClientRect().top - window.innerHeight / 2) > 2 * window.innerHeight;
    // Of a question taller than its place on the screen the end is shown, where it asks, and not the middle; so
    // is that of a list that is over, where it says so.
    const foot = () => bottom.current.getBoundingClientRect().top - 12;
    const tall = (whole.current === target || el.querySelector('.o-chat-listover') !== null) && el.offsetHeight > foot() - document.querySelector('.o-chat-banner').getBoundingClientRect().bottom;
    // He is reading there now: a message that grows at the end must not take him back to it.
    // (The jump's own scroll says so only when it goes up, and only once it has moved.)
    following.current = false;
    el.scrollIntoView({ block: 'center', behavior: reduced || far || tall ? 'auto' : 'smooth' });
    if (tall) window.scrollBy({ top: el.getBoundingClientRect().bottom - foot(), behavior: 'auto' });
    whole.current = null;
    // A screen reader goes on from the message, not from the top of the page.
    el.tabIndex = -1;
    el.focus({ preventScroll: true });
    setFound(target);
    setTarget(null);
  }, [target, messages, reduced]);
  useEffect(() => {
    if (!found) return undefined;
    const t = setTimeout(() => setFound(null), 2600);
    return () => clearTimeout(t);
  }, [found]);

  // When this page first saw each of the owner's messages queued, on this device's
  // clock, while the stream is open and the channel connected (lib/orbit/runbook.js,
  // noteQueued); the stuck banner measures from there, never from the server's `at`. One the server
  // itself keeps back until Jarvis's turn ends is not stuck.
  const queuedRef = useRef(null);
  const watching = chat.stream === 'open' && chat.status?.channelConnected === true && chat.status?.state !== 'offline';
  queuedRef.current = noteQueued(queuedRef.current, messages.filter(m => !waitsTurn(m, chat.status)), now, watching);
  const banner = bannerFor(effectiveStatus(chat.status, chat.permissions, now), now, messages, queuedRef.current);
  // Every card but a closed one past its time (lib/orbit/chat.js, cardGone): an
  // answered card says what was sent, and goes by itself (PermissionCard).
  const approvalContext = { approver: chat.device?.approver === true, approvals: chat.status?.approvals ?? null };
  const cards = [...chat.permissions.values()].map(p => permissionView(p, now, approvalContext))
    .filter(p => p && !cardGone(p, now));
  // What waits for an approver's Face ID (MachineAsk.jsx): every status carries it.
  // Its time left counts from when this page got the status, on this device's clock alone.
  const machineAsk = chat.status?.machineAsk ?? null;
  const askSeenRef = useRef(null);
  askSeenRef.current = noteAsk(askSeenRef.current, machineAsk, now);
  const askElapsed = askSeenRef.current ? now - askSeenRef.current.at : 0;
  const askShown = askCard(machineAsk, { elapsed: askElapsed, approver: approvalContext.approver }) !== null;
  // An answer this page sent that came after its card had ended (MachineAsk.jsx, onLost):
  // said here once that card is off the page, until dismissed.
  const [askLost, setAskLost] = useState(null);
  const askLostText = askLostWords(askLost, askShown ? machineAsk.id : null);
  const cardsUp = cards.length > 0 || askShown || Boolean(askLostText);
  // The buttons under Jarvis's newest message when it lists choices, and what became of a tap that
  // did not go (lib/orbit/chat-choices.js).
  const choiceState = useChoiceDesk();
  // (Read out of a message's words: one that can't be read has no buttons, and the thread stays.)
  const choices = tried('choices', () => choicesUnder({ state: choiceState, messages, now, cardsUp }), null);
  const choiceLost = tried('choices', () => choiceNote({ state: choiceState, messages, now }), null);
  // The line under a list of builds that is over (lib/orbit/landing-over.js), by the message's id.
  const listOver = tried('message', () => listLines(messages, now), null);
  // A card that came, ended or went has moved the others: no button of theirs takes a tap for a second.
  const moved = useHeld(`${cards.map(p => `${p.requestId}:${p.view}:${canClear(p)}`).join(' ')} ${askShown} ${Boolean(askLostText)}`, SETTLE_MS);
  const cardsList = useCardsKept(`${cards.map(p => `${p.requestId}:${p.view}:${canClear(p)}`).join(' ')} ${askShown}`);
  const bottom = useRef(null);
  // The question of the day at the end of the thread (StoryRow.jsx) and the line about a new thing
  // (NewHere.jsx): one of them at the most, and neither before what waits for him (chat-turn.js).
  const tale = useStoryRow({ messages, now });
  const refused = useRefusedHere(chat.status);
  const open = useStillOpen({ messages, now });
  const turn = tried('story', () => whoseTurn({ cardsUp, banner, choices, lost: choiceLost, messages, now, refused: refused.up, open: open.up, story: tale.view }), 'reading');
  const here = chat.stream === 'open' && Boolean(chat.status) && messages.length > 0;
  const storyUp = useRowUp(turn === 'story' && !tale.waits, here && jump === null && at === null);

  return (
    <div className={`o-chat o-chat-thread-page${dragging > 0 ? ' o-chat-dropping' : ''}`} onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      {dragging > 0 && <div className="o-chat-dropzone" aria-hidden="true"><span>Drop to attach (photos and PDFs)</span></div>}
      <div className="o-chat-wrap">
        <div className={`o-chat-banner o-chat-banner-${banner.tone}`} role="status">
          <span className="o-chat-banner-dot" aria-hidden="true" />
          <span className="o-chat-banner-text">
            {banner.text}
            {/* "Bring Jarvis Back" (lib/orbit/runbook.js): a button under the words when
                the channel is gone or stuck, a quiet link after them when he is silent. */}
            {/* Restart Jarvis first (Recover.jsx), on a device that may restart. */}
            {banner.runbook === 'loud' && (
              <span className="o-chat-loudrow">
                <RecoverButton className="o-chat-runbook o-chat-runbook-loud o-chat-recover" />
                <RunbookLink className="o-chat-runbook o-chat-runbook-loud" />
              </span>
            )}
            {banner.runbook === 'quiet' && <> · Silent too long? <RunbookLink className="o-chat-runbook" /></>}
          </span>
          {chat.stream !== 'open' && <span className="o-chat-banner-sub">reconnecting…</span>}
          <span className="o-chat-menuwrap">
            <button ref={menuBtnRef} type="button" className="o-chat-iconbtn o-chat-menubtn" aria-label="Chat menu" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(v => !v)}>
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="2.2" /><circle cx="10" cy="4" r="1.6" /><circle cx="10" cy="16" r="1.6" /></svg>
            </button>
            {menu && <ChatMenu anchorRef={menuBtnRef} onClose={() => setMenu(false)}
              onSearch={() => { setMenu(false); setJump(null); setSearching(true); }}
              onSettings={() => { setMenu(false); onSettings(); }} />}
          </span>
        </div>
        <NewHere desk={tries} ready={here && turn !== 'reading'} end={distanceFromBottom} onShow={onTry} rest={() => bottom.current}
          about={{ cardsUp: turn !== 'new' && turn !== 'reading', choices, lost: choiceLost, jump, away: at !== null || menu || searching || viewing !== null || covered, banner, messages }} />
        <ol className="o-chat-list" aria-label="Messages">
          <li ref={topRef} className="o-chat-top" aria-hidden="true">
            {loadingOlder ? 'Loading earlier messages…' : hasOlder ? '' : messages.length ? 'The start of the conversation' : ''}
          </li>
          {messages.length === 0 && <li className="o-chat-empty">No messages yet. Say hello.</li>}
          {rows.map(row => (row.type === 'day'
            ? <li key={row.key} className="o-chat-day"><span>{row.label}</span></li>
            : <Row key={row.key} m={row.message} list={messages} lead={lead} chat={chat} nameOf={nameOf} onReply={draft.setReplyTo} onView={setViewing} speaking={speaking} speechLoading={speechLoading} canSpeak={canSpeak} found={found === row.message.id} during={duringWords(row.message, tickFor(row.message, messages, waitsTurn(row.message, chat.status)), chat.status, now)} choices={choices !== null && choices.message === row.message.id ? choices : null} over={listOver?.get(row.message.id) ?? null} onGo={onGo} onResult={onResult} onGrow={onGrow} />))}
        </ol>
        <RefusedHere line={refused} now={now} onGrow={onGrow} rest={() => bottom.current} />
        {storyUp && <StoryRow view={tale.view} stale={tale.stale} spoke={tale.spoke} onGrow={onGrow} rest={() => bottom.current} />}
        <div className="o-chat-bottom" ref={bottom} tabIndex={-1} role="group" aria-label="Write to Jarvis">
          {/* In view wherever the thread stands, and above the cards: the block grows upwards, so no button on a card moves. */}
          {jump && (
            <div className={`o-chat-jumpnote${jump.problem ? ' o-chat-jumpnote-problem' : ''}`} role="status">
              <span>{jump.busy ? 'Loading earlier messages to reach it…' : jump.problem}</span>
              {jump.problem && <button type="button" className="o-chat-iconbtn" aria-label="Dismiss" onClick={() => setJump(null)}>×</button>}
            </div>
          )}
          {choiceLost && (
            <div key={choiceLost.key} className="o-chat-jumpnote o-chat-jumpnote-problem" role="alert">
              <span>{choiceLost.text}</span>
              <button type="button" className="o-chat-iconbtn" aria-label="Dismiss" onClick={() => choiceDesk.close(choiceLost.key)}>×</button>
            </div>
          )}
          {open.on(turn) && Boolean(chat.status) && jump === null && at === null && <StillOpen line={open} words={words} now={now} onShow={id => { whole.current = id; setTarget(id); }} onWords={onWords} onGrow={onGrow} rest={() => bottom.current} />}
          <ClearCards cards={cards.filter(canClear)} hold={held || moved} onClear={chat.dismissPermission} rest={() => bottom.current} />
          {cardsUp && <div ref={setSlot} className="o-chat-above" />}
          {cardsUp && (
            <div className="o-chat-cards" role="region" aria-label="Requests waiting for you" ref={cardsList}>
              {askLostText && (
                <section className="o-chat-card o-chat-card-expired" aria-label="An answer that came too late">
                  <div className="o-chat-card-expired-note">
                    <span role="alert">{askLostText}</span>
                    <button type="button" className="o-cbtn o-cbtn-small" onClick={() => setAskLost(null)}>Dismiss</button>
                  </div>
                </section>
              )}
              {/* Keyed by the ask: a new ask is a new card, with none of the last one's state (MachineAsk.jsx). */}
              {askShown && <Net key={machineAsk.id} kind="ask" fallback={<p className="o-chat-card o-chat-card-hidden" role="alert">{ASK_LOST}</p>}><MachineAskCard key={machineAsk.id} ask={machineAsk} approver={approvalContext.approver} deviceId={chat.device?.id ?? null} elapsed={askElapsed} onLost={setAskLost} hold={held || moved} /></Net>}
              {cards.map(p => <PermissionCard key={p.requestId} p={p} chat={chat} now={now} hold={held || moved} rest={() => bottom.current} />)}
            </div>
          )}
          <Composer chat={chat} coarse={coarse} replyTo={quoted(messages, replyTo)} onReply={draft.setReplyTo} onClearReply={() => draft.setReplyTo(null)} addRef={addRef} pasteRef={pasteRef} cardsUp={cardsUp} above={cardsUp ? slot : null} />
        </div>
      </div>
      {viewing && <ImageViewer attachment={viewing} onClose={() => setViewing(null)} />}
      {searching && <ChatSearch initial={lastQuery} onQuery={setLastQuery} onPick={pick} onClose={() => { setSearching(false); menuBtnRef.current?.focus(); }} />}
    </div>
  );
}

// The ⋮ menu: its items (Restart Jarvis only on a device that may restart). Arrow keys move between them, Escape or a tap outside closes
// it and gives the focus back to the button.
function ChatMenu({ anchorRef, onSearch, onSettings, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const items = () => [...(ref.current?.querySelectorAll('[role="menuitem"]') ?? [])];
    items()[0]?.focus();
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); anchorRef.current?.focus(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const list = items();
      const i = list.indexOf(document.activeElement);
      e.preventDefault();
      list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus();
    };
    const onDown = e => { if (!ref.current?.contains(e.target) && !anchorRef.current?.contains(e.target)) onClose(); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [anchorRef, onClose]);
  return (
    <div ref={ref} className="o-chat-menu" role="menu" aria-label="Chat menu">
      <button type="button" role="menuitem" className="o-chat-menuitem" onClick={onSearch}>Search messages</button>
      <button type="button" role="menuitem" className="o-chat-menuitem" onClick={onSettings}>Chat settings</button>
      <RecoverMenuItem onClose={onClose} />
      <RunbookLink className="o-chat-menuitem o-chat-menulink" role="menuitem" onClick={onClose} />
    </div>
  );
}

// Read aloud on one of the lead's bubbles (src/lib/orbit/speech.js). Shown only where
// there is a voice to read in: the Mac's, or an on-device one of the browser's
// (`canSpeak`). The tap itself starts the speech or the audio (mobile Safari does
// either from a user gesture only). While the Mac's audio is on its way the button
// pulses (`loading`); a tap then stops it like any other.
function SpeakButton({ m, speaking, loading, canSpeak }) {
  const sp = getSpeaker();
  if (!canSpeak) return null;
  const on = speaking === m.id;
  const busy = on && loading === m.id;
  return (
    <button type="button" className={`o-chat-speakbtn${on ? ' o-chat-speaking' : ''}${busy ? ' o-chat-speakloading' : ''}`} aria-label={busy ? 'Read aloud, loading' : 'Read aloud'} aria-pressed={on} aria-busy={busy || undefined} onClick={() => sp.toggle(m.id, m.text)}>
      {on
        ? <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="1.5" /></svg>
        : <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7.5h3l4-3.5v12l-4-3.5H3Z" /><path d="M13 7a4 4 0 0 1 0 6M15.2 5a7 7 0 0 1 0 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>}
    </button>
  );
}

// Under a message that didn't go: what happened, and the way on. An old one says when it was
// written and asks for Send now; one that lost a file asks for it again, and has no Send now
// until it is there (lib/orbit/send-files.js). `onGrow` hears that it came up, or has more to
// say, so the thread can keep it in sight.
function Unsent({ m, chat, onGrow }) {
  const pickRef = useRef(null);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const said = unsentLine(m);
  useEffect(() => { onGrow(); }, [said.line, note, onGrow]);
  const pick = async e => {
    const picked = [...(e.target.files ?? [])];
    e.target.value = '';
    if (picked.length === 0) return;
    setBusy(true);
    setNote(await chat.addAgain(m.clientId, picked));
    setBusy(false);
  };
  return (
    <div className="o-chat-retry" role="alert">
      <span>{said.line}</span>
      {note && <span>{note}</span>}
      {said.pick && <input ref={pickRef} type="file" accept={ACCEPT} multiple className="o-chat-filepick" onChange={pick} aria-label="Choose the files again" tabIndex={-1} />}
      <button type="button" className="o-cbtn o-cbtn-small" disabled={busy} onClick={() => (said.pick ? pickRef.current.click() : chat.retry(m.clientId))}>{busy ? 'Preparing…' : said.action}</button>
      {canDropRef(m) && <button type="button" className="o-cbtn o-cbtn-small" onClick={() => setNote(chat.withoutRef(m.clientId))}>{BACK_LABEL}</button>}
      <button type="button" className="o-cbtn o-cbtn-small" onClick={() => chat.discard(m.clientId)}>Discard</button>
    </div>
  );
}

// A message whose words can't be drawn shows them as they were written (Markdown.jsx); one that can't be
// drawn at all does so in a bubble of its own (Net.jsx). Either is a change of its height.
const Row = props => <Net kind="message" n={props.m.seq} reset={props.m.text} onFall={props.onGrow} fallback={<MessageWritten m={props.m} />}><Message {...props} /></Net>;
function Message({ m, list, lead, nameOf, chat, onReply, onView, speaking, speechLoading, canSpeak, found, onGo, onResult, onGrow, during = null, choices = null, over = null }) {
  // Copy and Paste the result on his code blocks (lib/orbit/copy.js); null on anyone else's. A word for
  // a place in the settings is a button there (lib/orbit/go-there.js).
  const copies = takesCopy(m);
  const goes = placesStand(m);
  const tools = useMemo(() => (copies ? { onResult: command => onResult(m.id, command), onGo: goes ? onGo : null } : null), [copies, goes, m.id, onResult, onGo]);
  // The line under his message, or under a list that is over, makes it taller, so the thread keeps its end in view.
  useEffect(() => { if (during !== null || over !== null) onGrow(); }, [during, over, onGrow]);
  // A notice carries its own time in its words ("… restarted 08:06").
  const mid = m.id ?? undefined;
  const foundClass = found ? ' o-chat-found' : '';
  if (m.kind === 'notice') return <li data-mid={mid} className={`o-chat-notice${foundClass}`}><span><Named text={m.text} files={false} /></span></li>;
  // An event (server lib/events.mjs): a notice line, its words as plain text.
  if (m.kind === 'event') {
    const ev = eventLine(m);
    return <li data-mid={mid} className={`o-chat-notice o-chat-event${foundClass}`}><span><Named text={ev.text} files={false} /></span>{ev.note && <span>{ev.note}</span>}<time className="o-mono">{hhmm(m.at)}</time></li>;
  }
  if (m.kind === 'permission') {
    return <li data-mid={mid} className={`o-chat-notice${foundClass}`}><span>Jarvis asked for a permission{m.meta?.tool ? ` (${m.meta.tool})` : ''}: {m.text}</span><time className="o-mono">{hhmm(m.at)}</time>{eventLine(m).note && <span className="o-chat-ended">{eventLine(m).note}</span>}</li>;
  }
  // A stop asked from the war room (server lib/agent-stop.mjs): fixed words; Jarvis answers in the thread.
  if (m.kind === 'stop') {
    return <li data-mid={mid} className={`o-chat-notice${foundClass}`}><span>{m.text}{m.device ? ` (from ${m.device})` : ''}{m.state === 'undelivered' ? '. Not delivered: Jarvis\'s channel did not take it in time' : ''}</span><time className="o-mono">{hhmm(m.at)}</time></li>;
  }
  if (m.kind === 'verdict') {
    const word = m.meta?.behavior === 'allow' || m.text === 'allow' ? 'Allowed' : 'Denied';
    return <li data-mid={mid} className={`o-chat-notice${foundClass}`}><span>{word}{m.device ? ` from ${m.device}` : ''}</span><time className="o-mono">{hhmm(m.at)}</time></li>;
  }
  const mine = m.from === 'jeff';
  const tick = tickFor(m, list, waitsTurn(m, chat.status));
  const quote = m.replyTo ? quoted(list, m.replyTo) : null;
  const pending = !Number.isInteger(m.seq);
  // A message that arrived late says when it was written (lib/orbit/chat.js).
  const written = writtenWords(m);
  // An answer sent from a Needs you card (lib/orbit/answers.js): a tap that carried no
  // words shows as its button's word, from the server's token, never from any text.
  const onCard = answerMark(m) ?? findingMark(m);
  return (
    <li data-mid={pending ? undefined : mid} className={`o-chat-row ${mine ? 'o-chat-mine' : 'o-chat-theirs'}${m.failed ? ' o-chat-failed' : ''}${pending ? ' o-chat-pending' : ''}${foundClass}`}>
      {!mine && <span className="o-chat-avatar"><Avatar agent={lead} fallback="J" size={28} tone="day" /></span>}
      <div className="o-chat-bubble">
        {mine && <AboutLine m={m} nameOf={nameOf} />}
        {(m.replyTo || quote) && <blockquote className="o-chat-quote"><span className="o-chat-quote-who">{quoteWho(quote)}</span><span><Named text={quoteLine(quote)} files={!asksIn(quote?.text)} /></span></blockquote>}
        {m.attachments?.length > 0 && (
          <div className="o-chat-photos">
            {m.attachments.map((a, i) => (a.id && !pending
              ? isAudioType(a.type)
                // A voice note plays here, from the server in byte ranges (Safari asks so).
                ? <audio key={a.id} className="o-chat-audio" controls preload="none" src={attachmentUrl(a.id)} aria-label={`Voice note, ${fileSize(a.bytes)}`} />
                : (sentPaste(m, a)
                // A long paste of his: a tap copies it, and Download stands beside it.
                ? <PasteChip key={a.id} words={sizeWords(a, false)} file={a} download={`Download ${fileLabel(a)}, ${fileWord(a.type)}, ${fileSize(a.bytes)}`} />
                : !isPhotoType(a.type)
                // A PDF or a text file is a chip that downloads (the server sends
                // it as an attachment), never rendered in the page.
                ? <a key={a.id} className="o-chat-file o-chat-pdf" href={attachmentUrl(a.id)} download={a.name} aria-label={`Download ${fileLabel(a)}, ${fileWord(a.type)}, ${fileSize(a.bytes)}`}>{a.type === PDF_TYPE && <PdfIcon />}<span className="o-chat-pdf-name">{fileLabel(a)}</span><span className="o-chat-pdf-size">{fileSize(a.bytes)}</span></a>
                : <button key={a.id} type="button" className="o-chat-photo" onClick={() => onView(a)} aria-label={`Open ${a.name}`}><img src={attachmentUrl(a.id)} alt={a.name} loading="lazy" /></button>)
              : unsentPaste(m, i) !== null
              ? <PasteChip key={`paste-${i}`} words={sizeWords(a, !m.failed)} text={unsentPaste(m, i)} />
              : <span key={a.id ?? i} className="o-chat-file">{a.type === PDF_TYPE && <PdfIcon />}{fileLabel(a)} · {fileSize(a.bytes)}{pending && !m.failed ? ' · uploading…' : ''}</span>))}
          </div>
        )}
        {m.text && (routineWord(m) ? <BriefBubble m={m} list={list} found={found} onGrow={onGrow} /> : <Markdown text={m.text} className="o-chat-text o-md" tools={tools} names={!mine && asksIn(m.text) ? 'items' : true} />)}
        {over && <p className="o-chat-listover">{over}</p>}
        {!m.text && onCard?.tap && <div className="o-chat-text">{onCard.tap}</div>}
        <div className="o-chat-meta">
          {!mine && !pending && m.kind === 'chat' && m.text && <SpeakButton m={m} speaking={speaking} loading={speechLoading} canSpeak={canSpeak} />}
          <time className="o-mono" dateTime={new Date(m.at).toISOString()}>{clock(m.at)}</time>
          {m.editedAt && <span className="o-chat-edited">edited</span>}
          {written && <span className="o-chat-via o-chat-written">{written}</span>}
          {m.meta?.voice && <span className="o-chat-via o-chat-voicemark">voice note{m.meta.voice.edited === true ? ', edited' : ''}</span>}
          {onCard && <span className="o-chat-via o-chat-oncard">{onCard.asked ? 'asked from a card' : onCard.again ? 'answered a card again' : 'answered a card'}{m.text && onCard.tap ? `: ${onCard.tap}` : ''}</span>}
          {mine && storyMark(m) && <span className="o-chat-via">{storyMark(m)}</span>}
          {mine && choiceMark(m) && <span className="o-chat-via">{choiceMark(m)}</span>}
          {mine && viaWords(m) && <span className="o-chat-via">via {viaWords(m)}</span>}
          {routineWord(m) && <span className="o-chat-via o-chat-routine">{routineWord(m)}</span>}
          {tick && <span className={`o-chat-tick o-chat-tick-${tick}`} role="img" aria-label={TICK_WORDS[tick]}>{TICK_MARKS[tick]}</span>}
        </div>
        {during && <p className="o-chat-during">{during}</p>}
        {m.failed && <Unsent m={m} chat={chat} onGrow={onGrow} />}
        {choices && <Net kind="choices" reset={`${choices.mode} ${choices.text}`} fallback={null}><Choices view={choices} onGrow={onGrow} /></Net>}
      </div>
      {!pending && <button type="button" className="o-chat-replybtn" aria-label="Reply to this message" onClick={() => onReply(m.id)}>
        <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5 3 10l5 5v-3.2c4 0 7 1 9 4-.6-4.2-3.4-7.8-9-8.3Z" /></svg>
      </button>}
    </li>
  );
}

// ---- permission cards (approvals design §5.3) ----

// One field of the preview, as text: what Claude Code marked as hidden is set
// apart (never rendered as anything but text).
function FieldText({ text }) {
  return markerSegments(text).map((seg, i) => (seg.marker
    ? <mark key={i} className="o-chat-card-marker">{seg.text}</mark>
    : <span key={i}>{seg.text}</span>));
}

// Drawn on the Overview too (HomeCard.jsx), with the same checks: `chat` is then
// useHomeCard's `verdict`, `dismissPermission` and `device`. `hold` keeps both buttons
// off while a card that has just come up there settles in its place, and here for a second after
// Stepping out filled the box (outBox.js), or any card came, went or ended, which may have moved
// the cards under a finger. Once its answer is taken, here or elsewhere, a card says so and goes
// by itself (leavesIn; NEXT §195). `rest` gives the element the focus goes to when none is left.
//
// What it asks has a net under it (Net.jsx, CardNet): words that can't be laid out are shown as they were
// sent, all of them, over the same two buttons. `asShown` is what has been drawn of them, told by the words
// themselves ('asks' or 'written'), and null when nothing was: then there is no Allow. A card that fails
// as a whole, its buttons' guards with it, shows what it asks and has no button that answers.
export function PermissionCard({ p, chat, now, hold = false, rest = null }) {
  return <Net kind="approvalcard" reset={cardReset(p)} fallback={<CardLost p={p} chat={chat} />}><AskedCard p={p} chat={chat} now={now} hold={hold} rest={rest} /></Net>;
}
function AskedCard({ p, chat, now, hold, rest }) {
  const goes = leavesIn(p);
  const { card, said, mark, tapped } = useLeaving({ ms: goes, leave: () => chat.dismissPermission(p.requestId), line: p.view === 'closed', rest });
  const [busy, setBusy] = useState(null);
  const [refused, setRefused] = useState(null); // { error, wait }: what became of the last tap, if it was not taken
  // The card as this render shows it: what a verdict hashes, so an answer is only ever to the
  // copy the tap was made on (Ultron's L2, 11-13).
  const shown = shownInput(p);
  // One tap answers (Jeff, 12-23), so neither button takes one in the first second a card is up,
  // nor in the second after its words change (cardWords): a tap meant for what was there before,
  // or for a card that read otherwise, answers nothing. Nor as its words fall back to how they were sent.
  const words = cardWords(p);
  const [asShown, setAsShown] = useState(null);
  const fresh = useHeld(`${asShown} ${words}`, SETTLE_MS);
  // The tap on its way, here or before this card was drawn anew (`failed.pending`, chat.js).
  const sending = busy ?? (p.failed?.pending ? p.failed.tap : null);
  // Nor in the second after the buttons moved, whatever moved them (usePlace.js; Ultron's M1).
  const place = usePlace(SETTLE_MS);
  const off = hold || fresh || place.held || sending !== null;
  const age = Math.max(0, Math.floor((now - (p.relayedAt ?? p.openedAt)) / 1000));
  const answer = async (behavior, copy) => {
    if (!place.free()) return;
    tapped();
    setBusy(behavior);
    setRefused(null);
    const r = await chat.verdict(p.requestId, behavior, copy);
    setBusy(null);
    if (!r.ok) setRefused(r);
  };
  // Enter never answers a card: only a tap (or Space) does.
  const noEnter = e => { if (e.key === 'Enter') e.preventDefault(); };
  const lines = tried('approvalline', () => cardLines(p, now), LOST_LINES);
  const problem = tapErrorLine(p, refused?.error, refused?.wait, now);
  const label = p.state === 'elsewhere' ? 'Answered elsewhere' : p.state === 'refused' ? 'Refused itself' : p.state === 'unsure' ? 'No longer listed' : ({ open: 'Jarvis asks', expired: 'Too late to answer here', terminal: NOT_HERE_LABEL[p.state], closed: 'Answered here' }[p.view] ?? 'Jarvis asks');
  return (
    <section ref={card} tabIndex={-1} {...mark} data-waits={p.view === 'open' ? p.requestId : undefined} className={`o-chat-card${p.view !== 'open' ? ' o-chat-card-expired' : ''}${canClear(p) ? ' o-chat-card-over' : ''}`} aria-label={`Permission request: ${p.tool}`} onKeyDown={noEnter}>
      <div className="o-chat-card-head">
        <span className="o-chat-label">{label}</span>
        <span className="o-chat-sub">{ageLine(age)}</span>
      </div>
      <h3 className="o-chat-card-tool o-mono">{p.tool}</h3>
      {/* What it is, before the command itself: a mark, never a gate (NEXT §187). */}
      <Net kind="approvalline" reset={words} fallback={<CardLines lines={LOST_LINES} />}><CardLines lines={lines} /></Net>
      <CardNet p={p} reset={words} onShown={setAsShown}><Asks p={p} onShown={setAsShown} /></CardNet>
      {/* Always here, so that a screen reader says the line as it comes in. */}
      <div role="status" className={p.view === 'closed' ? 'o-chat-card-expired-note' : undefined}>
        {p.view === 'closed' && <span ref={said} tabIndex={-1}>{sentLine(p)}</span>}
        {p.view === 'closed' && goes === null && (p.state === 'refused' || sending === null) && <button type="button" className="o-cbtn o-cbtn-small" onClick={() => chat.dismissPermission(p.requestId)}>Dismiss</button>}
      </div>
      {p.view === 'expired' && (
        <div className="o-chat-card-expired-note">
          <span>{expiredLine(p, now)}</span>
          <button type="button" className="o-cbtn o-cbtn-small" onClick={() => chat.dismissPermission(p.requestId)}>Dismiss</button>
        </div>
      )}
      {p.view === 'terminal' && (
        <div className="o-chat-card-expired-note">
          <span>{notHereLine(p, now)}</span>
          <button type="button" className="o-cbtn o-cbtn-small" onClick={() => chat.dismissPermission(p.requestId)}>Dismiss</button>
        </div>
      )}
      {p.view === 'open' && (
        <>
          {!p.canAllow && (
            <div className="o-chat-card-denyonly">
              <span>{DENY_ONLY_LEAD}</span>
              {p.denyOnly?.length > 0 && <><span className="o-chat-card-key">Why</span><ul>{p.denyOnly.map(r => <li key={r}>{r}</li>)}</ul></>}
              {p.notApprover && <ApproverHow id={chat.device?.id} />}
            </div>
          )}
          {/* The time a card refuses itself is in "If you leave it" above when that line is drawn. */}
          {lines?.timed
            ? <>{answerUntilLine(p, now) && <p className="o-chat-sub o-chat-card-refuses">{answerUntilLine(p, now)}</p>}</>
            : <>{refusesLine(p, now) && <p className="o-chat-sub o-chat-card-refuses">{refusesLine(p, now)}</p>}</>}
          {staleAskLine(age) && <p className="o-chat-sub o-chat-card-stale">{staleAskLine(age)}</p>}
          <div className="o-chat-card-actions" ref={place.row}>
            <button type="button" className="o-cbtn o-cbtn-deny" disabled={off} onClick={() => answer('deny', shown)}>{sending === 'deny' ? 'Denying…' : 'Deny'}</button>
            {p.canAllow && asShown !== null && (
              <button type="button" className="o-cbtn o-cbtn-allow" disabled={off} onClick={() => answer('allow', shown)}>
                {sending === 'allow' ? 'Allowing…' : 'Allow once'}
              </button>
            )}
          </div>
        </>
      )}
      {/* (Once the card is over its own line says what became of the tap.) */}
      {problem && <p className="o-chat-card-error" role="alert">{problem}</p>}
    </section>
  );
}

// What the card asks, and nothing else: no button is in here, and what fails in here takes none along.
function Asks({ p, onShown }) {
  const fields = cardFields(p);
  const exact = exactRows(p.exact);
  useShown(onShown, 'asks');
  return (
    <>
      {p.why && <p className="o-chat-card-why">{p.why}</p>}
      {exact.length > 0 && (
        // The command's exact text, from Claude Code's hook: one row per line, each
        // line break and tab drawn, so two lines never read as one, and runs of spaces
        // marked with their count. Text nodes only.
        <div className="o-chat-card-field">
          <span className="o-chat-card-key">Exact command, {exact.length === 1 ? 'one line' : `${exact.length} lines`}</span>
          <div className="o-mono o-chat-card-input o-chat-card-exact" role="group" tabIndex={0} aria-label={`The exact command, ${exact.length === 1 ? 'one line' : `${exact.length} lines`}`}>
            {exact.map((row, i) => (
              <div key={i} className="o-chat-card-line">
                {row.parts.map((part, j) => (part.tab
                  ? <span key={j} className="o-chat-card-break" role="img" aria-label="tab">⇥</span>
                  : part.spaces
                    ? <span key={j} className="o-chat-card-break" role="img" aria-label={spacesLabel(part.spaces)}>{spacesMark(part.spaces)}</span>
                    : <span key={j}>{part.text}</span>))}
                {row.end && <span className="o-chat-card-break" role="img" aria-label="line break">↵</span>}
              </div>
            ))}
          </div>
        </div>
      )}
      {fields.length
        ? fields.map(([k, v]) => (
          <div key={k} className="o-chat-card-field">
            <span className="o-chat-card-key o-mono">{k === 'command' && exact.length > 0 ? 'command, as relayed (spacing may differ)' : k}</span>
            <pre className="o-mono o-chat-card-input" tabIndex={0} aria-label={`The ${k}`}><FieldText text={v} /></pre>
          </div>
        ))
        : <p className="o-chat-sub">No input preview.</p>}
      {/* Parity: two different exact copies of this command were reported, so the card
          shows the relayed preview and says so (a mark, never a gate). */}
      {p.exactNote && <p className="o-chat-card-hidden">{p.exactNote}</p>}
      {/* Put back after a restart of the Control Room: marked, never gated. */}
      {restoredLine(p) && <p className="o-chat-card-hidden">{restoredLine(p)}</p>}
      {hasMarker(p) && <p className="o-chat-card-hidden">{p.view === 'open' && p.canAllow
        ? 'Part of this request is hidden, masked or cut short: this card does not show all of it.'
        : 'Part of this request is hidden or cut short, so it can only be denied here.'}</p>}
      {p.description && (
        <div className="o-chat-card-summary">
          <span className="o-chat-card-key">Jarvis's own summary</span>
          <p className="o-chat-card-desc">{p.description}</p>
        </div>
      )}
    </>
  );
}

// What a device with no approver mark does to get Allow (lib/orbit/chat.js, APPROVER_HOW;
// board 880d0333). Folded, so the card's buttons stay in view on a phone.
function ApproverHow({ id }) {
  const command = approverCommand(id);
  return (
    <details className="o-chat-card-how">
      <summary>{APPROVER_HOW.summary}</summary>
      <p>{APPROVER_HOW.mac}</p>
      <code className="o-mono">{command ?? APPROVER_HOW.fallback}</code>
      <p>{APPROVER_HOW.names}</p>
      <p>{APPROVER_HOW.confirm}</p>
    </details>
  );
}

const PdfIcon = () => (
  <svg className="o-chat-pdf-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2.8h8l4.2 4.2V20a1.2 1.2 0 0 1-1.2 1.2H6A1.2 1.2 0 0 1 4.8 20V4A1.2 1.2 0 0 1 6 2.8Z M14 2.8V7h4.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /><path d="M8 13h8M8 16.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
);

// ---- the composer ----

const { setFiles, setRef } = draft;
const setText = writeBox; // the draft's words, or his answer's while a question stands over the box (storyBox.js)

// `cardsUp`: a request waits over the box. What the composer has to say (the message it replies
// to, a paste, the room left) then goes into `above`, over the cards, and a pasted result
// leaves the box as tall as it was: a tap in the thread must not move an Allow or a Deny.
function Composer({ chat, coarse, replyTo, onReply, onClearReply, addRef, pasteRef, cardsUp, above }) {
  const { text: plain, files, ref, was, written } = useDraft();
  const answer = useAnswer(ref); // while he answers the question of the day: its words, and how it stands
  const text = answer ? answer.text : plain;
  const { adding: preparing, unread: fileNote } = useOutBox(); // the page's, so they are counted on after he left this tab
  const pasteKept = usePasteKept();
  const areaRef = useRef(null);
  const fileRef = useRef(null);
  const checking = useCheckBox();
  const offline = chat.status?.state === 'offline';
  // A voice note (lib/orbit/voice.js): the microphone shows where the server can
  // transcribe (the status's `voice`) and this browser can record MP4 audio.
  const [recordable] = useState(() => canRecord(typeof window === 'undefined' ? null : window));
  const { note, kept: noteKept } = useVoiceNote(); // the page's (lib/orbit/voice-desk.js), as the draft is
  const storyNow = useStory();
  const { stop: stopNote, cancel: clearNote } = desk;
  const voiceOn = chat.status?.voice === true && recordable;
  // What the note was begun for: the question of the day then over the box, or null for the message.
  // `strayed`: something else stands there by now, so the note is no part of what Send sends.
  const noteFor = note.for;
  const beginNote = () => { desk.start(boxNow(), replyTo && quoteLine(replyTo)); };
  const box = { text: plain, files, ref, replyTo: replyTo?.id ?? null };
  const strayed = note.phase !== 'idle' && (!sameBox(noteFor, ref) || noteApart(note, box));
  const begunWith = noteAbout(note, box, { files: files.length + preparing, messages: chat.messages });
  const failedNote = !strayed && noteAgain(note);
  const noteHeld = !strayed && (failedNote || (Boolean(note.id) && (note.phase === 'ready' || note.phase === 'failed' || note.phase === 'transcribing')));
  // He comes to Chat again, or the page back into view: a question he wrote nothing for goes back, and
  // who an OK is for is asked anew at his next Send.
  const [okFor, setOkFor] = useState(null);
  const returned = useRef(null);
  returned.current = () => { setOkFor(null); if (!notePending(note) && !noteHeld) putBackUnbegun(); };
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') returned.current(); };
    const kept = e => { if (e.persisted) back(); }; // the first load's comes late, maybe after a tap
    back();
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', kept);
    return () => { document.removeEventListener('visibilitychange', back); window.removeEventListener('pageshow', kept); };
  }, []);

  // The box grows with its lines, up to a third of the screen (a CSSOM size).
  const still = useRef(false);
  const cardsRef = useRef(false);
  cardsRef.current = cardsUp;
  const [folded, setFolded] = useState(false); // the same, for the words
  // Opened from a card that waits on his own words: the cursor in the box, and nothing in it. A
  // message back from its bubble (held, and not Stepping out's) leaves the cards where they are.
  useEffect(() => {
    if (!takeBox()) return;
    if (outBox.get().held && outBox.get().made === null && cardsRef.current) { still.current = true; setFolded(true); }
    areaRef.current?.focus({ preventScroll: true });
    // Go on with an answer: after what he has.
    if (answer) areaRef.current?.setSelectionRange(text.length, text.length);
  }, [text, files, ref]);
  // A voice note's words come by themselves: under a card the box keeps its height, as for a paste.
  useLayoutEffect(() => { if (note.merged && cardsRef.current) { still.current = true; setFolded(true); } }, [note.id, note.merged]);
  const fit = useCallback(() => {
    const el = areaRef.current;
    if (!el || still.current) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight / 3))}px`;
  }, []);
  useEffect(fit, [text, fit]);
  // Stepping out's hold (lib/orbit/out-box.js) is counted from when the box is first drawn.
  useEffect(() => { outBox.drawn(); });
  // His own hand in the box, or the last card gone: it grows again.
  const loosen = useCallback(() => { if (!still.current) return; still.current = false; setFolded(false); fit(); }, [fit]);
  useEffect(() => { if (!cardsUp) loosen(); }, [cardsUp, loosen]);

  // Paste the result (lib/orbit/copy.js): what the clipboard holds goes under the draft, as a
  // reply to the command's message. He sends it. Of two taps only the last one's answer counts.
  const [pasted, setPasted] = useState(null); // { note, added }: what was said, and what went in
  const textRef = useRef('');
  textRef.current = text;
  const reads = useRef(0);
  const movedAt = useRef(-Infinity);
  const pasteResult = async (id, command) => {
    if (answer) { setPasted({ note: PASTE_ELSEWHERE, added: null }); return; }
    reads.current += 1;
    const mine = reads.current;
    const clip = await readClip(window.navigator);
    if (reads.current !== mine || !areaRef.current) return;
    if (boxNow() !== null) { setPasted({ note: PASTE_ELSEWHERE, added: null }); return; } // he tapped Answer meanwhile
    const r = pasteInto({ draft: textRef.current, clip, command, max: room });
    onReply(id);
    if (r.over !== undefined && asFile(r.over)) return;
    if (r.text !== null) { still.current = cardsRef.current; setFolded(still.current); setText(r.text); }
    setPasted({ note: r.note, added: r.added, tapped: true });
  };
  useEffect(() => { pasteRef.current = pasteResult; return () => { pasteRef.current = null; }; });
  useEffect(() => {
    const el = areaRef.current;
    if (!pasted?.tapped || !el) return; // a paste by hand leaves his cursor alone
    movedAt.current = performance.now();
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
    // One line tall, the box shows the result's last line, not the two after it.
    el.scrollTop = el.scrollHeight - el.clientHeight - (still.current ? 2 * parseFloat(getComputedStyle(el).lineHeight) : 0);
  }, [pasted]);
  const undo = pasted !== null && pasted.added !== null ? takeOut(text, pasted.added) : null;
  const said = pasted !== null && (pasted.added === null || undo !== null) ? `${pasted.note}${folded ? ' Tap the box to see all of it.' : ''}` : null;
  // A box that kept its height may hide some of what was put back in it.
  const [hides, setHides] = useState(false);
  useLayoutEffect(() => { const el = areaRef.current; setHides(folded && el !== null && el.scrollHeight > el.clientHeight + 1); }, [folded, text]);
  // A new build's reload (buildWatch.js) waits while anything here is unsent.
  const unsent = text !== '' || files.length > 0 || preparing > 0 || note.phase !== 'idle';
  useEffect(() => {
    holdReload('composer', unsent);
    return () => holdReload('composer', false);
  }, [unsent]);

  const noteSend = strayed ? null : noteForSend(note, text);
  const saidAt = earlier(noteSend?.written, answer?.edited); // an answer's words: the older of its own time and a failed note's
  const since = earlier(written, noteSend?.written); // the same for the message
  const counts = answer || was ? null : countsAs({ box: written, files: files.length > 0, note: noteSend?.written }, Date.now());
  const room = answer ? PART_MAX * PARTS_MAX : roomFor({ ref, files });
  const blocked = answer ? answerBlock({ files: files.length, preparing, replyTo: replyTo !== null, failed: failedNote, audio: !strayed && noteWordless(note) && text.trim() === '' }) : null;
  const canSend = answer
    ? answer.canSend && blocked === null && !noteWaits(note)
    : (text.trim().length > 0 || files.length > 0 || noteSend !== null) && preparing === 0 && !noteWaits(note) && text.length <= room;
  // A whole answer that is an OK and nothing else ("C&P", "Yes"): which of the two it is, he says first.
  const okAsked = answer !== null && okFor !== null && okFor.id === ref.id && okFor.text === text && canSend;
  const sendAnswer = asStory => {
    if (!canSend || outBox.get().held) return;
    // The box empties when the server has the words, not at the tap: with a card up it keeps its height.
    if (cardsRef.current) { still.current = true; setFolded(true); }
    if (asStory) sendBox();
    // To Jarvis with the time they were written: an OK from last night must not reach him as a new one.
    else { chat.send({ text: text.trim(), voice: noteSend, written: saidAt }); dropAnswer(); }
    setOkFor(null);
    setPasted(null);
    desk.told();
    if (!strayed) clearNote();
    areaRef.current?.focus();
  };
  const send = () => {
    if (!canSend || outBox.get().held) return; // the tap that filled the box, or its double, sends nothing
    // An answer goes as the card's did (story-question.js): the words alone, and they leave the box
    // once the server has them. A voice note's words are in the box; its recording does not go.
    if (answer) { if (answer.tried || !isGoAhead(text)) sendAnswer(true); else setOkFor({ id: ref.id, text }); return; }
    chat.send({ text: text.trim(), replyTo: replyTo?.id ?? null, files, voice: noteSend, ref, written: since });
    still.current = false;
    setFolded(false);
    setText('');
    setPasted(null);
    setFiles([]);
    outBox.leftOut(null);
    desk.told();
    // One that is not on the Mac did not go with this: it stays, and is still his to try again.
    if (!strayed && !(failedNote && noteSend === null)) clearNote();
    onClearReply();
    setRef(null);
    areaRef.current?.focus();
  };
  // A note's recording takes one of the four, also while it is made or on its way.
  const held = files.length + preparing + (!strayed && (notePending(note) || (noteHeld && note.id)) ? 1 : 0);
  const onKey = e => {
    // The second Enter of a quick pair on the button that filled the box: no Send, and no new line either.
    if (e.key === 'Enter' && outBox.get().held) { e.preventDefault(); return; }
    // Enter sends where there is a keyboard; on a phone the button does, and
    // Enter makes a new line. Shift+Enter is a new line everywhere.
    if (e.key === 'Enter' && !e.shiftKey && !coarse && !e.nativeEvent?.isComposing) {
      e.preventDefault();
      // Not the Enter that tapped Paste the result, held down or pressed twice: the focus came
      // here from under it.
      if (!e.repeat && performance.now() - movedAt.current > 1000) send();
    }
  };
  // Picked, pasted or dropped, a file goes the same way: photos are resized to a
  // JPEG, PDFs go as they are, four at most across both (those still being
  // prepared count too), and what was left out is said.
  const heldRef = useRef(0);
  heldRef.current = held;
  const addFiles = useCallback(async list => {
    const { take, note: left } = intake(list, heldRef.current);
    outBox.leftOut(left);
    if (take.length === 0) return;
    heldRef.current += take.length;
    const pairing = outBox.pairing();
    outBox.adding(take.length);
    for (const { file, kind } of take) {
      try {
        const ready = await prepareFile(file, kind);
        if (outBox.pairing() === pairing) setFiles(have => (have.length < MAX_FILES ? [...have, ready] : have));
      } catch (err) {
        outBox.leftOut(`Couldn't read ${file.name}: ${err?.message ?? err}`, pairing);
      } finally {
        outBox.adding(-1, pairing);
      }
    }
  }, []);
  useEffect(() => {
    if (!addRef) return undefined;
    addRef.current = addFiles;
    return () => { addRef.current = null; };
  }, [addRef, addFiles]);
  const pick = e => {
    const picked = [...(e.target.files ?? [])];
    e.target.value = '';
    if (picked.length > 0) addFiles(picked);
  };
  // Text that does not fit goes with the message as a file, whole (lib/orbit/long-paste.js). Answers
  // whether that was so, or said why it can't be; false from a server that takes none.
  const asFile = clip => {
    const r = takePaste({ clip, files: draft.get().files, held: heldRef.current, most: chat.status?.paste });
    if (r === null) return false;
    if (r.file !== null) { heldRef.current += 1; setFiles(have => [...have, r.file]); }
    setPasted({ note: r.note, added: null });
    return true;
  };
  // Whether `clip` was too long for the box, and so is not to go into it. The box would keep its start and
  // say nothing: so it goes as a file, or nothing goes in and the words say why.
  const tooLong = (clip, start, end) => {
    const over = handPaste({ text, start, end, clip, max: room });
    if (over === null) return false;
    if (!asFile(clip)) setPasted({ note: over, added: null });
    return true;
  };
  // A paste that holds a file (a screenshot, a copied photo or PDF) attaches it; a text paste goes into
  // the box as ever. Some programs put a picture of the text beside it: text too long for the box is then
  // not lost behind that picture.
  const onPaste = e => {
    const files = transferFiles(e.clipboardData);
    const clip = e.clipboardData?.getData('text') ?? '';
    const { selectionStart: start, selectionEnd: end } = e.target;
    if (files.length > 0) { e.preventDefault(); if (answer || !tooLong(clip, start, end)) addFiles(files); return; }
    if (answer) return; // no paste is cut: the box takes it all, and says when it is too long to go
    if (tooLong(clip, start, end)) e.preventDefault();
  };
  // Text dragged onto the box, as on an iPad with two apps side by side. (His own words, dragged to
  // another place in the box, are no paste.)
  const onTextDrop = e => {
    if (answer || dragHasFiles(e.dataTransfer)) return;
    const clip = e.dataTransfer?.getData('text') ?? '';
    if (!text.includes(clip) && tooLong(clip, text.length, text.length)) e.preventDefault();
  };

  // Never under the row: Send stays where it is.
  const head = (
    <>
      <SetAside busy={preparing > 0 || note.phase !== 'idle'} messages={chat.messages} onBack={() => { still.current = cardsRef.current; setFolded(still.current); }} />
      {answer && <AnswerStrip about={ref} box={answer} blocked={blocked} voice={noteHeld} mic={voiceOn} tight={cardsUp} busy={notePending(note)} onBack={() => { setPasted(null); areaRef.current?.focus({ preventScroll: true }); }} />}
      {okAsked && <OkAsk edited={saidAt} voice={noteSend} onStory={() => sendAnswer(true)} onJarvis={() => sendAnswer(false)} />}
      {ref && !answer && <AboutStrip about={ref} onDrop={() => { setRef(null); areaRef.current?.focus({ preventScroll: true }); }} />}
      {strayed && noteFor !== null && (notePending(note) || note.id || noteAgain(note)) && <p className="o-chat-sub" role="status">{notePending(note) ? NOTE_GOES : NOTE_STAYS}</p>}
      {noteKept && !answer && <p className="o-chat-sub" role="status">{noteKeptLine(storyNow)}</p>}
      {was && <WasStrip was={was} now={Date.now()} />}
      {counts && <p className="o-chat-sub" role="status">{counts}</p>}
      {replyTo && (
        <div className="o-chat-replying">
          <span className="o-chat-quote-who">Replying to {replyTo.from === 'jeff' ? 'yourself' : 'Jarvis'}</span>
          <span className="o-chat-replying-text">{quoteLine(replyTo)}</span>
          <button type="button" className="o-chat-iconbtn" aria-label="Cancel the reply" onClick={onClearReply}>×</button>
        </div>
      )}
      {said !== null && (
        <div className="o-chat-pasted">
          <span>{said}</span>
          {undo !== null && <button type="button" className="o-cbtn o-cbtn-small" aria-label="Take the pasted result out of the box" onClick={() => { setText(undo); setPasted(null); areaRef.current?.focus({ preventScroll: true }); }}>Take it out</button>}
        </div>
      )}
      {hides && said === null && <p className="o-chat-sub">Tap the box to see all of it.</p>}
      {text.length > room - 500 && <p className="o-chat-sub">{text.length > room ? `${text.length - room} characters too long` : `${room - text.length} characters left`}</p>}
    </>
  );

  return (
    <div className="o-chat-composer">
      <span className="o-chat-pastesaid" role="status">{said ?? ''}</span>
      {above ? createPortal(head, above) : head}
      {(files.length > 0 || preparing > 0) && (
        <ul className="o-chat-files" aria-label="Files to send">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="o-chat-file">
              {isPaste(f)
                ? <PasteChip words={chipWords(f)} text={f.text} />
                : <span>{f.kind === 'pdf' && <PdfIcon />}{f.name} · {fileSize(f.blob?.size ?? f.bytes)}{f.width ? ` · ${f.width}×${f.height}` : ''}</span>}
              <button type="button" className="o-chat-iconbtn" aria-label={isPaste(f) ? 'Take the pasted text out' : `Remove ${f.name}`} onClick={() => { setFiles(list => list.filter((_, j) => j !== i)); if (pasted?.added === null) setPasted(null); }}>×</button>
            </li>
          ))}
          {preparing > 0 && <li className="o-chat-file o-chat-sub">Preparing {preparing} file{preparing > 1 ? 's' : ''}…</li>}
        </ul>
      )}
      {files.some(isPaste) && <p className="o-chat-sub" role="status">{pasteKept ? KEPT : NOT_KEPT}</p>}
      {fileNote && (
        <div className="o-chat-leftout">
          <p className="o-chat-sub" role="alert">{fileNote}</p>
          <button type="button" className="o-chat-iconbtn" aria-label="Close this line" onClick={() => outBox.leftOut(null)}>×</button>
        </div>
      )}
      {note.phase === 'recording' && (
        <div className="o-chat-rec" role="status" aria-live="polite">
          <span className="o-chat-rec-dot" aria-hidden="true" />
          <span className="o-mono o-chat-rec-time" aria-label={`Recording, ${clockText(note.ms)}`}>{clockText(note.ms)}</span>
          {warnLine(note.ms) && <span className="o-chat-rec-warn">{warnLine(note.ms)}</span>}
          <span className="o-chat-rec-gap" />
          <button type="button" className="o-cbtn o-cbtn-small" onClick={clearNote}>Cancel</button>
          <button type="button" className="o-cbtn o-cbtn-small o-cbtn-primary" onClick={() => stopNote('stop')}>Stop</button>
        </div>
      )}
      {note.phase !== 'idle' && note.phase !== 'recording' && (
        <div className={`o-chat-voice${note.phase === 'failed' ? ' o-chat-voice-failed' : ''}`} role="status" aria-live="polite">
          <div className="o-chat-voice-head">
            <span>{noteLine(note)}</span>
            {noteAgain(note) && <button type="button" className="o-cbtn o-cbtn-small" aria-label="Try the voice note again" disabled={begunWith?.waits === true} onClick={() => desk.again(begunWith?.lost === true)}>{AGAIN}</button>}
            {note.phase !== 'asking' && <button type="button" className="o-chat-iconbtn" aria-label="Remove the voice note" onClick={clearNote}>×</button>}
          </div>
          {stopWords(note.why, note.ms) && <p className="o-chat-sub">{stopWords(note.why, note.ms)}</p>}
          {note.phase === 'failed' && <p className="o-chat-sub">{failedLine(note, noteFor !== null || strayed)}</p>}
          {begunWith && <p className="o-chat-sub">{begunWith.line}</p>}
          {noteStuck(note) && <p className="o-chat-sub">{NOTE_STUCK} <bdi className="o-chat-voice-words">{note.text}</bdi></p>}
          {note.id && <audio className="o-chat-audio" controls preload="none" src={attachmentUrl(note.id)} aria-label="Play the voice note" />}
        </div>
      )}
      <div className="o-chat-composer-row">
        <input ref={fileRef} type="file" accept={ACCEPT} multiple className="o-chat-filepick" onChange={pick} aria-label="Choose photos or PDFs" tabIndex={-1} />
        <button type="button" className="o-chat-iconbtn o-chat-attach" aria-label="Attach a photo or PDF" disabled={held >= MAX_FILES || answer !== null} onClick={() => fileRef.current?.click()}>
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.2 12.3 19.4a5 5 0 0 1-7.1-7.1l8.5-8.5a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.8 1.8 0 0 1-2.5-2.5l7.8-7.8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        {voiceOn && (note.phase === 'idle' || noteEmpty(note)) && (
          <button type="button" className="o-chat-iconbtn o-chat-mic" aria-label="Record a voice note" disabled={held >= MAX_FILES || answer?.sending === true} onClick={beginNote}>
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
          </button>
        )}
        {/* The device check's own box, in this one's place while he types a letter for it: nothing
            typed there is the draft, and Send has nothing to send. */}
        {checking && <textarea className="o-input o-chat-area o-check-box" rows={1} maxLength={20} autoComplete="off" placeholder="Any letter" aria-label="One letter for the check" />}
        {!checking && <textarea ref={areaRef} className="o-input o-chat-area" rows={1} value={text} maxLength={answer ? undefined : MAX_TEXT} readOnly={answer?.sending === true} placeholder={answer ? 'Your answer' : offline ? 'Message (waits for Jarvis)' : 'Message'}
          aria-label={answer ? 'Your answer' : 'Message'} enterKeyHint={coarse ? 'enter' : 'send'} onPointerDown={loosen}
          onChange={e => { loosen(); setText(e.target.value); if (pasted?.added === null) setPasted(null); }} onKeyDown={onKey} onPaste={onPaste} onDrop={onTextDrop} />}
        <button type="button" className="o-cbtn o-cbtn-primary o-chat-send" disabled={!canSend || checking || okAsked} onClick={send} aria-label="Send">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 10 17 3l-3.2 14-4.3-5.2Zm7 1.8L13 15l2-9.4-9.6 4.6Z" /></svg>
          <span>Send</span>
        </button>
      </div>
    </div>
  );
}

// ---- the settings sheet ----

function SettingsSheet({ chat, now, part = null, onClose }) {
  useLandOn(part);
  const [devices, setDevices] = useState(null);
  const [error, setError] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [code, setCode] = useState('');
  const [approved, setApproved] = useState(null);
  // A revoke the server only asked for: the last device with Face ID (machine-ask.js, revokeAsked).
  const [asked, setAsked] = useState(null);
  // Revoked rows are left out until asked for (board f590c8c1).
  const [showRevoked, setShowRevoked] = useState(false);
  const listed = deviceRows(devices, showRevoked);
  const load = useCallback(() => chat.devices().then(setDevices).catch(err => setError(String(err?.message ?? err))), [chat]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // `again`: Revoke again on a held row, which the server takes only while that revoke
  // holds (board 55d78cd7); its 409 or 404 (a restart since this list was loaded) reloads it.
  const revoke = async (id, again = false) => {
    setError(null);
    setAsked(null);
    try {
      const r = await chat.revoke(id, { again });
      setConfirm(null);
      // Not revoked yet: it waits for that device's own Face ID, on the card in its Chat tab.
      const waits = revokeAsked(r);
      if (waits) { setAsked(waits); return; }
      // Revoking this device ends the session: the pairing screen replaces the
      // sheet, and the list would only answer 401 now.
      if (id !== chat.device?.id) load();
    } catch (err) {
      setError(String(err?.message ?? err));
      // A 507 is revoked for this run only: the list shows the row so, with Revoke again (board 70cb9658).
      if (err?.status === 507 || (again && revokeAgainStale(err))) { setConfirm(null); if (id !== chat.device?.id) chat.devices().then(setDevices).catch(() => {}); }
    }
  };
  const approve = async e => {
    e.preventDefault();
    setError(null);
    setApproved(null);
    try { const r = await chat.approve(code.trim().toUpperCase()); setApproved(r.name); setCode(''); } catch (err) { setError(String(err?.message ?? err)); }
  };
  const when = at => (at ? `${hhmm(at)} ${new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'never');
  void now;
  return (
    <div className="o-chat o-chat-sheet-back" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="o-chat-sheet" role="dialog" aria-modal="true" aria-label="Chat settings">
        <div className="o-chat-sheet-head">
          <h2 className="o-chat-h2">Chat settings</h2>
          <button type="button" className="o-chat-iconbtn" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <h3 className="o-chat-label">Paired devices</h3>
        {!devices && !error && <p className="o-chat-sub">Loading…</p>}
        {devices && (
          <ul className="o-chat-devices" id="o-chat-device-list">
            {listed.rows.map(d => (
              <li key={d.id} className={`o-chat-device${d.revokedAt ? ' o-chat-device-revoked' : ''}`}>
                <div className="o-chat-device-main">
                  <span className="o-chat-device-name">{d.name}{chat.device?.id === d.id && <span className="o-chat-this">this device</span>}{!d.revokedAt && d.push && <span className="o-chat-this">notifications</span>}</span>
                  <span className="o-chat-sub">{isHeld(d) ? heldDeviceLine(d, when) : d.revokedAt ? `revoked ${when(d.revokedAt)}` : `paired ${when(d.createdAt)} · seen ${when(d.lastSeenAt)}`}</span>
                </div>
                {/* A revoke that holds for this run only: its write is tried again (board 70cb9658). */}
                {isHeld(d) && <button type="button" className="o-cbtn o-cbtn-small" aria-label={`Revoke ${d.name} again`} onClick={() => revoke(d.id, true)}>Revoke again</button>}
                {!d.revokedAt && (confirm === d.id
                  ? <span className="o-chat-device-actions"><button type="button" className="o-cbtn o-cbtn-deny o-cbtn-small" onClick={() => revoke(d.id)}>Confirm revoke</button><button type="button" className="o-cbtn o-cbtn-small" onClick={() => setConfirm(null)}>Keep</button></span>
                  : <button type="button" className="o-cbtn o-cbtn-small" onClick={() => setConfirm(d.id)}>Revoke</button>)}
              </li>
            ))}
            {listed.rows.length === 0 && <li className="o-chat-sub">{devices.length === 0 ? 'No devices.' : 'No active devices.'}</li>}
          </ul>
        )}
        {devices && listed.revoked > 0 && (
          <div className="o-chat-revoked-toggle">
            <button type="button" className="o-cbtn o-cbtn-small" aria-expanded={showRevoked} aria-controls="o-chat-device-list" onClick={() => setShowRevoked(v => !v)}>{revokedToggle(listed.revoked, showRevoked)}</button>
            {showRevoked && <p className="o-chat-sub">{REVOKED_FORGET_HINT}</p>}
          </div>
        )}
        {asked && (
          <p className="o-chat-sub" role="status">{asked.text}{asked.check && <> <span className="o-mono" aria-label={`Check word ${asked.check.split('').join(' ')}`}>{asked.check}</span></>}</p>
        )}
        <Notifications onChange={load} />
        <BackupAlerts />
        <Switches />
        <DeviceCheckRow />
        <FireDrill now={now} />
        <NewHereRow />
        <DatesRow />
        <StorySetting />
        <VoicePicker />
        {chat.shortcutsOn && <ShortcutKeys chat={chat} when={when} />}
        <h3 className="o-chat-label">Approve another device</h3>
        <form className="o-chat-approve" onSubmit={approve}>
          <input className="o-input o-chat-input o-mono" value={code} maxLength={6} autoComplete="off" autoCapitalize="characters" placeholder="6-letter code" aria-label="Pairing code" onChange={e => setCode(e.target.value)} />
          <button type="submit" className="o-cbtn o-cbtn-primary" disabled={code.trim().length !== 6}>Approve</button>
        </form>
        {approved && <p className="o-chat-sub" role="status">Approved: {approved} can finish pairing now.</p>}
        {error && <p className="o-chat-card-error" role="alert">{error}</p>}
      </div>
    </div>
  );
}

// ---- Shortcut keys: what an iPhone Shortcut holds to send into the chat ----

// Shown only when the server has Shortcut keys on. The page makes a one-time code
// for a new key; the Setup Shortcut asks for it and gets the key itself, which never
// passes through this page.
function ShortcutKeys({ chat, when }) {
  const [data, setData] = useState(undefined); // undefined: loading; null: off on the server
  const [error, setError] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [name, setName] = useState('iPhone');
  const [made, setMade] = useState(null); // { code, name, expiresAt, before: the key ids then }
  const load = useCallback(() => chat.shortcutKeys().then(setData).catch(err => setError(String(err?.message ?? err))), [chat]);
  useEffect(() => { load(); }, [load]);
  // While a code is showing, look every 3 s for the key it becomes.
  const state = codeState(made, data);
  useEffect(() => {
    if (state !== 'waiting') return undefined;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [state, load]);
  if (data === undefined || data === null) return null;
  const make = async e => {
    e.preventDefault();
    setError(null);
    setMade(null);
    try {
      const before = (data.keys ?? []).map(k => k.id);
      const r = await chat.newShortcutCode(name.trim());
      // The list first, so the code never shows against a list that lacks it.
      await load();
      setMade({ ...r, before });
    } catch (err) { setError(String(err?.message ?? err)); }
  };
  // `again`: Revoke again on a held key (board 55d78cd7), as on the device list.
  const revoke = async (id, again = false) => {
    setError(null);
    try { await chat.revokeShortcutKey(id, { again }); setConfirm(null); setMade(null); load(); } catch (err) {
      setError(String(err?.message ?? err));
      // A 507 is revoked for this run only: the list shows the key so, with Revoke again (board 70cb9658).
      if (err?.status === 507 || (again && revokeAgainStale(err))) { setConfirm(null); chat.shortcutKeys().then(setData).catch(() => {}); }
    }
  };
  const rows = keyRows(data.keys);
  return (
    <div className="o-chat-keys" role="region" aria-label="Shortcut keys">
      <h3 className="o-chat-label">Shortcut keys</h3>
      <p className="o-chat-sub">A key lets an iPhone Shortcut send Jarvis a message from you, or say you arrived home. It can&apos;t read the chat or answer an approval. Revoking a device revokes the keys made from it. A key not used for {KEY_IDLE_DAYS} days stops working.{data.off ? ' They are switched off on the server now.' : ''}</p>
      <ul className="o-chat-devices">
        {rows.map(k => (
          <li key={k.id} className={`o-chat-device${keyGone(k) ? ' o-chat-device-revoked' : ''}`}>
            <div className="o-chat-device-main">
              <span className="o-chat-device-name">{k.name}</span>
              <span className="o-chat-sub">{keyLine(k, when)}</span>
            </div>
            {isHeld(k) && <button type="button" className="o-cbtn o-cbtn-small" aria-label={`Revoke the Shortcut key ${k.name} again`} onClick={() => revoke(k.id, true)}>Revoke again</button>}
            {!k.revokedAt && (confirm === k.id
              ? <span className="o-chat-device-actions"><button type="button" className="o-cbtn o-cbtn-deny o-cbtn-small" onClick={() => revoke(k.id)}>Confirm revoke</button><button type="button" className="o-cbtn o-cbtn-small" onClick={() => setConfirm(null)}>Keep</button></span>
              : <button type="button" className="o-cbtn o-cbtn-small" aria-label={`Revoke the Shortcut key ${k.name}`} onClick={() => setConfirm(k.id)}>Revoke</button>)}
          </li>
        ))}
        {rows.length === 0 && <li className="o-chat-sub">No keys yet.</li>}
      </ul>
      <form className="o-chat-approve o-chat-newkey" onSubmit={make}>
        <input className="o-input o-chat-input" value={name} maxLength={22} autoComplete="off" placeholder="Name (plain letters)" aria-label="A name for the new Shortcut key, plain letters and digits" onChange={e => setName(e.target.value)} />
        <button type="submit" className="o-cbtn o-cbtn-primary" aria-label="Make a code for a new Shortcut key" disabled={name.trim() === '' || data.off}>New key</button>
      </form>
      {state === 'waiting' && (
        <p className="o-chat-keycode" role="status">
          <span className="o-mono o-chat-keycode-code">{made.code}</span>
          <span className="o-chat-sub">Run the Jarvis Setup Shortcut and enter this code before {when(made.expiresAt)}. It works once.</span>
        </p>
      )}
      {state === 'paired' && <p className="o-chat-sub" role="status">Paired: the Shortcut key {made.name} is ready.</p>}
      {state === 'gone' && <p className="o-chat-sub" role="status">That code is no longer waiting (wrong tries, or its 10 minutes ran out). Make a new one.</p>}
      {!made && data.waiting && <p className="o-chat-sub" role="status">A code for {data.waiting.name} is waiting for its Shortcut until {when(data.waiting.expiresAt)}. A new one replaces it.</p>}
      {error && <p className="o-chat-card-error" role="alert">{error}</p>}
    </div>
  );
}

// ---- notifications (Web Push) for this device ----

function Notifications({ onChange }) {
  const [support] = useState(() => push.support());
  const [permission, setPermission] = useState(() => push.permission());
  const [server, setServer] = useState('checking'); // checking | on | off | error
  const [key, setKey] = useState(null);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (support !== 'ok') return undefined;
    let alive = true;
    // The key and the browser's subscription are read before any tap, so the tap
    // goes straight to the permission prompt with nothing to wait for.
    push.pushKey().then(async r => {
      const sub = await push.currentSubscription().catch(() => null);
      if (!alive) return;
      setKey(r.key);
      setSubscribed(Boolean(r.subscribed && sub));
      setServer('on');
    }).catch(err => { if (alive) { setServer(err?.status === 503 ? 'off' : 'error'); if (err?.status !== 503) setError(String(err?.message ?? err)); } });
    return () => { alive = false; };
  }, [support]);
  const view = pushView({ support, permission, subscribed, server: server === 'checking' ? 'on' : server });
  const act = async () => {
    setBusy(true);
    setError(null);
    try {
      if (view.action === 'on') {
        const r = await push.turnOn(key);
        setPermission(r.permission);
        setSubscribed(r.subscribed);
      } else {
        await push.turnOff();
        setSubscribed(false);
      }
      onChange?.();
    } catch (err) {
      setError(String(err?.message ?? err));
      setPermission(push.permission());
    } finally { setBusy(false); }
  };
  return (
    <>
      <h3 className="o-chat-label">Notifications</h3>
      <p className="o-chat-sub o-chat-push-text" role="status">{server === 'checking' && support === 'ok' ? 'Checking…' : view.text}</p>
      {view.action && server === 'on' && (
        <button type="button" className={`o-cbtn${view.action === 'on' ? ' o-cbtn-primary' : ''}`} disabled={busy || !key} onClick={act}>
          {view.action === 'on' ? 'Turn on notifications' : 'Turn off notifications'}
        </button>
      )}
      {error && <p className="o-chat-card-error" role="alert">{error}</p>}
    </>
  );
}

// ---- the read-aloud voice for this device ----

// The browser's names for languages ("English (United States)"), or null where it has none.
function languageNames() {
  try { return new Intl.DisplayNames(navigator.languages?.length ? [...navigator.languages] : undefined, { type: 'language', languageDisplay: 'standard' }); } catch { return null; }
}

// Which voice reads replies aloud here (src/lib/orbit/speech.js). On top, where the
// server offers it, the Mac's own voice: the words are spoken on the Mac and played
// here, and it is what a device uses until it chooses otherwise. Then the browser's
// own on-device voices, this device's language first, with Automatic above them; the
// one picked there also reads whenever the Mac can't. The pick is kept in this browser
// only. The sample plays from its own tap (mobile Safari plays from a user gesture
// only) and stops with the sheet.
function VoicePicker() {
  const sp = getSpeaker();
  const view = useVoices();
  const sampling = useSpeaking() === SAMPLE_ID;
  const sampleLoading = useSpeechLoading() === SAMPLE_ID;
  const mini = view.mini;
  const onMini = view.engine === 'mini';
  const names = useMemo(languageNames, []);
  useEffect(() => () => { if (sp.current() === SAMPLE_ID) sp.stop(); }, [sp]);
  const option = c => <option key={c.uri} value={c.uri}>{c.name}{c.lang ? ` · ${langLabel(c.lang, names)}` : ''}</option>;
  const mine = view.choices.filter(c => c.mine);
  const others = view.choices.filter(c => !c.mine);
  // The on-device voice that reads when the Mac can't: the one picked here, else Automatic's.
  const fallbackName = view.choices.find(c => c.uri === view.picked)?.name ?? view.auto;
  return (
    <div className="o-chat-voice" role="group" aria-labelledby="o-chat-voice-label">
      <h3 className="o-chat-label" id="o-chat-voice-label">Read-aloud voice</h3>
      {view.auto === null && mini === null
        ? <p className="o-chat-sub">This browser offers no on-device voice, so read aloud is off here.</p>
        : (
          <>
            <div className="o-chat-voice-row">
              <select className="o-input o-chat-input o-chat-voice-select" aria-labelledby="o-chat-voice-label" value={onMini ? MINI : view.picked ?? ''} onChange={e => sp.setVoice(e.target.value)}>
                {mini !== null && <option value={MINI}>Mac mini voice ({mini.short})</option>}
                {view.auto !== null && <option value="">{mini !== null ? `This device, automatic (${view.auto})` : `Automatic (${view.auto})`}</option>}
                {mine.length > 0 && others.length > 0
                  ? <><optgroup label="Your language">{mine.map(option)}</optgroup><optgroup label="Other languages">{others.map(option)}</optgroup></>
                  : view.choices.map(option)}
              </select>
              <button type="button" className="o-cbtn o-chat-voice-sample" aria-pressed={sampling} aria-busy={sampleLoading || undefined} onClick={() => sp.sample()}>{sampling ? 'Stop' : 'Play a sample'}</button>
            </div>
            {onMini && (
              <p className="o-chat-sub o-chat-voice-mini" role="status">
                {mini.exact
                  ? `Replies are read in ${mini.voice}, spoken on the Mac mini and played here.`
                  : `${mini.wanted} is not installed on the Mac mini yet, so it reads in ${mini.short} for now.`}
                {view.auto !== null ? ` If the mini can't be reached, this device reads in ${fallbackName}.` : ' This browser has no voice of its own to read when the mini can\'t be reached.'}
              </p>
            )}
            {view.saved !== null && view.picked === null && <p className="o-chat-sub" role="status">The voice chosen here before is not on this device now, so Automatic is used.</p>}
            {mini !== null
              ? <p className="o-chat-sub">On iPhone and iPad, a device&apos;s own list holds only Apple&apos;s built-in voices (no downloaded Enhanced, Premium or Siri voices), which is why the Mac mini reads by default. On the Mac, restart Chrome if a newly downloaded voice is missing.</p>
              : <p className="o-chat-sub">On iPhone and iPad, web apps are offered only Apple&apos;s built-in voices; downloaded Enhanced and Premium voices and Siri voices can&apos;t be used here. On the Mac, restart Chrome if a newly downloaded voice is missing.</p>}
          </>
        )}
    </div>
  );
}

// ---- a photo, full size ----

function ImageViewer({ attachment, onClose }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="o-chat-viewer" role="dialog" aria-modal="true" aria-label={attachment.name} onClick={onClose}>
      <img src={attachmentUrl(attachment.id)} alt={attachment.name} />
      <button type="button" className="o-chat-iconbtn o-chat-viewer-close" aria-label="Close" onClick={onClose}>×</button>
    </div>
  );
}
