import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cardDomId as domId } from '../lib/orbit/page.js';
import { waitingView } from '../lib/orbit/waiting.js';
import { tapDone, RESTART_ACTION, RESTART_RELOAD_MS } from '../lib/orbit/loops.js';
import { NOTHING, NOTHING_ON_BOARD, NO_ASKS_HERE } from '../lib/orbit/desks.js';
import { ApprovalLine } from './ApprovalLine.jsx';
import { Avatar } from './Avatar.jsx';
import { AckForm } from './Acks.jsx';
import { isLeadDownAlert } from '../lib/orbit/runbook.js';
import { RunbookLink } from './Runbook.jsx';
import { approveHeal, declineHeal } from './healApi.js';
import { LetInButton } from './LetIn.jsx';
import { Bell } from './Bell.jsx';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { HomeCard } from './HomeCard.jsx';
import { useHeld } from './useLeaving.js';
import { RefusedCards } from './RefusedCards.jsx';
import { ReleaseCard, useReleaseShown } from './Release.jsx';
import { StoryQuestion } from './StoryQuestion.jsx';
import { STORY_IN_CHAT } from '../lib/orbit/story-place.js';
import { tellNeeds } from './needsCount.js';
import { AnswerBox, KeptAnswers } from './AnswerBox.jsx';
import { answerView, keptDrafts, unsentItems } from '../lib/orbit/answers.js';
import { PutOffList } from './PutOff.jsx';
import { RemindMe, RemindDue } from './RemindMe.jsx';
import { answersEnding, lostLine, GONE_LINE } from '../lib/orbit/reminders.js';
import { Outcomes } from './Outcomes.jsx';
import { outcomesView } from '../lib/orbit/outcomes.js';
import { Linked } from './Linked.jsx';
import { Named, Question, useNear } from './IdName.jsx';
import { askTexts } from '../lib/orbit/id-names.js';
import { useNamesHold } from './idNames.js';
import { Finding, LostFindings } from './Finding.jsx';
import { findingView, lostFindings } from '../lib/orbit/findings.js';
import { QuestionRun } from './QuestionRun.jsx';
import { placeFilter, settleStart } from '../lib/orbit/places.js';
import { modeOf, mustOf } from '../lib/orbit/short-needs.js';
import { toWhole, useElseRest, useShortNeeds, useTurnRest } from './useShortNeeds.js';
import { RestLine } from './ShortNeeds.js';
import './short-needs.css';
import { wordLine } from '../lib/orbit/your-word.js';
import { WordLine, WordBody } from './YourWord.jsx';
import { unsureEmpty } from '../lib/orbit/list-age.js';
import { RUN_MIN, runList, runName, runView, startRun, againRun, onlyOf, closeRun, approvalLine } from '../lib/orbit/question-run.js';
import { PicksLine, PicksScreen } from './Picks.jsx';
import { openPicks, pausePicks, picksList, picksView } from '../lib/orbit/picks.js';
import { WAITED_LINE, hasWaited } from '../lib/orbit/waited.js';
import { useWaited } from './useWaited.js';

// Needs you, at the top of the Overview (Orbit plan, Phase 4 as Waiting on you;
// Jarvis OS Phase 1b widened it): the count, four tiles that each show only their
// cards, and cards that open in place. Items come from the board (their `ask`), To
// push from the server's `toPush` panel, and Alerts from its `alerts`, `acked` and
// `needsYou`. `state` lives in OrbitApp, so Back from the board finds the panel as
// it was left. Since loop 2 (self-healing), a fifth tile, Heals, holds the cards for
// runs missed during a restart, and since loop 3 the Restart card, with their buttons,
// while any wait. The chat's open approval card (`home`, useHomeCard.js) sits between the
// tiles and the list, whichever tile is picked and whether or not the board has loaded,
// so it is always in one place, with the Chat tab's Allow and Deny (HomeCard.jsx).
// A sixth tile, Posts, holds the post drafts that wait on the review page (`posts`,
// useReviewQueue.js), each read here in full as plain text and answered only there.
// A board item's card takes its answer in place (`answers`, useAnswers.js; AnswerBox.jsx):
// the closed card says "Answered 10:42 PM, waiting for Jarvis" once it has one, and words
// typed for a card that has since left the list stay above the list until discarded. An answer
// that did not go is said on the closed card too ("Not sent"), and no such card waits behind
// "Show all". A question, or what Jarvis found, that changed while its card was open takes no
// answer until he has tapped "Show the new words" ("Show what changed"); one that changed while
// closed, until the card is opened.
// The card of a failed job or a service that is down says whether Jarvis was told, shows
// what he found, and takes a Go ahead or words (`findings`, useFindings.js; Finding.jsx).
// Once some ask says where it is done, a row of places sits under the tiles (places.js;
// board 44267fad): a tap shows every ask for that place, with what is urgent elsewhere
// above it in short cards. The pick is in `state` with the tiles', in memory only.
// Until he picks, the place is the one this device can clear (`state.start`; board a97c82ef):
// a Mac opens on "At the mini", an iPhone or iPad on "Answer here", with one line that says so
// and Show all. Any pick, or nothing left there, ends that for good, until the page loads anew.
// On an iPhone or iPad that start is three cards and one line under them, "17 more to answer here, 6 at
// the mini. Show more." (short-needs.js); a tap draws the start as it is above, for the day.
// "Answer one at a time" (question-run.js; NEXT §155) shows the listed questions one by one
// over the whole screen; its place is in `state` too (`run`). With a place picked it is that
// place's run, named on the button (NEXT §161).
// A question he put off (Not now, in AnswerBox.jsx; put-off.js) is taken out before any card is
// made, so out of the count, the tiles, the places and the run; the folded line at the end has it.
// Under that one, "Your answers · 6 this week" folds what came of each (Outcomes.jsx; board
// 0e9c1b7d); which of its rows is open is in `state` (`past`), so Back from the chat finds it.
// The first line of all says what waits on his own word (your-word.js; board c7492856): the asks
// the lead recorded as such, the open approval cards and the restart card. A tap goes to the
// first one. Such an ask's card has no answer box and one button, Open Chat (YourWord.jsx).
// When the board or the alerts were last read minutes ago, the panel says as of when, and no
// zero and no "nothing" is drawn from them (list-age.js).
// An item whose reminder has come (`reminders`, useReminders.js; board 54b42be4) leads the list, put
// off or not and with an ask or not, with Clear reminder and Remind me in 1 hour under its head
// (RemindMe.jsx). Not now on it, on the card or in the run, is an answer to the reminder too, so
// that goes with it.
// "21 decisions have a pick from Jarvis" (picks.js; board a72807fe) opens them as one list over the
// whole screen, with a button each. Its state is in `state` too (`picks`), so it is found as it was
// left on the way back from a card he opened from it, which has a button back, and from the chat.

const ICONS = {
  word: <path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5z" />,
  due: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M8 3v4M16 3v4M3 10h18" /></>,
  decide: <><circle cx="6" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="8" r="2.5" /><path d="M6 8.5v7" /><path d="M18 10.5c0 4-6 3.5-11 5.5" /></>,
  push: <><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></>,
  alerts: <><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4" /><path d="M12 17.5v.5" /></>,
  heals: <><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 4v5h-5" /></>,
  posts: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /><path d="M8 13h8M8 17h5" /></>
};

// An alert card's one action: Acknowledge, which opens the same form as the strip.
function AckAction({ alert, now, onChanged, quiet = false }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className={quiet ? 'o-btn o-wcard-board' : 'o-btn o-btn-accent'} onClick={() => setOpen(true)}>Acknowledge</button>;
  return <AckForm alert={alert} now={now} variant="card" onCancel={() => setOpen(false)} onDone={() => { setOpen(false); onChanged?.(); }} />;
}

// A heal card's buttons (server/lib/heal-routes.mjs): its offered actions and Not now.
// One tap at a time; the server's answer, or its refusal, shows under them. After a
// tap that worked, the page reloads its data a moment later (the card then goes, and a
// run shows on the Loops panel), so the answer can be read first; after Update now it waits
// longer, past the seconds the server is gone. Off, with the reason, while heals are off.
const HEAL_RELOAD_MS = 2500;
function HealActions({ heal, onChanged }) {
  const [busy, setBusy] = useState(null);
  const [said, setSaid] = useState(null);
  const tap = async (action, run) => {
    setBusy(action);
    setSaid(null);
    try {
      const answer = await run();
      setSaid({ ok: true, text: tapDone(action, answer, Date.now()) });
      setTimeout(() => onChanged?.(), action === RESTART_ACTION.action ? RESTART_RELOAD_MS : HEAL_RELOAD_MS);
    } catch (err) {
      setSaid({ ok: false, text: `Not done: ${err.message}` });
      // A refusal can mean the card changed under the tap: what it is now, at once.
      if (action === RESTART_ACTION.action) onChanged?.();
    } finally {
      setBusy(null);
    }
  };
  const off = !heal.canAct || busy !== null || said?.ok === true;
  // Not now has its own switch on an update card (a blocked one can still be dismissed);
  // loop 2's cards keep one switch for every button.
  const declineOff = !(heal.canDecline ?? heal.canAct) || busy !== null || said?.ok === true;
  return (
    <div className="o-heal-actions">
      <div className="o-heal-buttons" role="group" aria-label={`Answer the card for ${heal.name}`}>
        {heal.actions.map((a, i) => (
          <button key={a.action} type="button" className={`o-btn ${i === 0 ? 'o-btn-accent' : 'o-btn-solid'}`} disabled={off}
            onClick={() => tap(a.action, () => approveHeal(heal.id, a.action, heal.to))}>
            {busy === a.action ? 'Sending…' : a.label}
          </button>
        ))}
        <button type="button" className="o-btn" disabled={declineOff} onClick={() => tap('not-now', () => declineHeal(heal.id))}>
          {busy === 'not-now' ? 'Sending…' : 'Not now'}
        </button>
      </div>
      {!heal.canAct && <p className="o-heal-note">{heal.going ?? ((heal.canDecline ?? heal.canAct) ? 'Update off' : 'Buttons off')}{': '}{heal.blocked}.</p>}
      {said && <p className={`o-heal-note${said.ok ? '' : ' o-heal-note-bad'}`} role="status">{said.text}</p>}
      {heal.canAct && !said && <p className="o-heal-note">Taps count only from a device marked approver.</p>}
      {heal.letIn && said?.ok !== true && <LetInButton offer={heal.letIn} onChanged={onChanged} />}
      {heal.actions.some(a => a.action === RESTART_ACTION.action) && <Bell kind="update" about="the update" />}
    </div>
  );
}

// A draft in its open card: the facts, then its words, exactly as the file has them (text,
// so markup in them is only characters), then the way to the page that answers it.
function PostBody({ post }) {
  return (
    <div className="o-wpost">
      {post.facts && <p className="o-wpost-facts">{post.facts}</p>}
      {post.text !== null && <div className="o-wpost-text" dir="auto">{post.text}</div>}
      {post.href && (
        <a className="o-btn o-btn-accent" href={post.href} target="_blank" rel="noopener noreferrer">
          Open the review page
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7" /><path d="M8 7h9v9" /></svg>
        </a>
      )}
    </div>
  );
}

// `services` and `leadName` pick out "<lead> is not running", whose card also offers
// "Bring Jarvis Back" (lib/orbit/runbook.js).
function WaitCard({ card, open, onToggle, onOpenItem, now, onChanged, services, leadName, answers = null, findings = null, placed = null, reminders = null, onReminded, onPicks = null, waited = null }) {
  const bodyId = domId(card.key);
  const tone = card.look === 'hot' ? 'night' : 'day';
  // Answered from this card or another device's: said on the closed card too.
  const answered = card.answer ? answerView(answers?.state, card.answer, now) : null;
  const found = card.alert ? findingView(findings?.state, card.alert, now) : null;
  const head = useRef(null);
  const question = useRef(null);
  const finding = useRef(null);
  // Opened by him just now, not drawn open again on the way back from another tab, where he
  // may be anywhere on it: its head is brought into sight, so its new words are before him.
  const wasOpen = useRef(open);
  const rewordedItem = answered?.mode === 'ask' && answered.reworded !== null ? card.answer.item : null;
  const rewordedKey = found?.reworded ? card.alert.key : null;
  const holdItem = answers?.hold;
  const holdKey = findings?.hold;
  useLayoutEffect(() => {
    const opened = open && !wasOpen.current;
    wasOpen.current = open;
    if (!opened || (rewordedItem === null && rewordedKey === null)) return;
    if (rewordedItem !== null) holdItem(rewordedItem);
    if (rewordedKey !== null) holdKey(rewordedKey);
    head.current.scrollIntoView({ block: 'nearest' });
  }, [open, rewordedItem, rewordedKey, holdItem, holdKey]);
  // A name in the question that comes in late moves the buttons under it (idNames.js).
  const texts = card.itemId === null ? [] : askTexts(card.title, card);
  const near = useNear();
  useNamesHold(card.itemId === null ? '' : [...texts, ...near].join('\n'), () => holdItem(card.answer.item), open && answered?.mode === 'ask' && answered.reworded === null);
  const showWords = part => {
    head.current.scrollIntoView({ block: 'start' });
    part.current.focus({ preventScroll: true });
  };
  return (
    <Question texts={texts}><div className={`o-wcard o-wcard-${card.look}${open ? ' o-wcard-open' : ''}`} data-approval={card.approval === true ? '' : undefined}>
      <button type="button" ref={head} id={`${bodyId}-head`} className="o-wcard-head" aria-expanded={open} aria-controls={open ? bodyId : undefined} onClick={onToggle}>
        <span className="o-wcard-top">
          <span className="o-mono o-wchip">{card.chip}</span>
          <span className="o-wcard-icons">
            <Avatar agent={card.owner} fallback={card.fallback} size={26} tone={tone} />
            <svg className="o-wcard-turn" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </span>
        </span>
        <span className="o-wcard-title">{card.itemId !== null ? <Named text={card.title} flat files={false} /> : card.title}</span>
        {card.sub && <span className="o-wcard-sub">{card.sub}</span>}
        {hasWaited(waited, card) && answered?.mode !== 'answered' && <span className="o-wcard-sub o-wcard-waited">{WAITED_LINE}</span>}
        {card.placeLine && card.place !== placed && <span className="o-wcard-sub o-wcard-place">{card.placeLine}</span>}
        {answered?.mode === 'answered' && <span className="o-wcard-sub o-wcard-answered">{answered.line}</span>}
        {!open && answered?.mode === 'ask' && answered.reply && <span className="o-wcard-sub o-wcard-answered">{answered.reply.line}</span>}
        {!open && (answered?.unsent || found?.unsent) && <span className="o-wcard-sub o-wcard-answered">Not sent</span>}
        {found && <span className="o-wcard-sub o-wcard-answered">{found.line}</span>}
      </button>
      {card.reminder && <RemindDue id={card.itemId} entry={card.reminder} reminders={reminders} now={now} plain="o-answer-plain" onDone={onReminded} />}
      {open && (
        <div className="o-wcard-body" id={bodyId}>
          {found && <Finding view={found} alertKey={card.alert.key} title={card.title} findings={findings} top={finding} onShowWords={() => showWords(finding)} />}
          <div className="o-wcard-cols" ref={question} tabIndex={-1}>
            <div className="o-wcard-col">
              <h3 className="o-mono o-wcard-h">{card.word ? "What you'd be approving" : card.noAsk ? 'On the board' : 'What you do'}</h3>
              <p className={card.preLine ? 'o-wcard-pre' : undefined}>{card.itemId !== null ? <Linked text={card.what} links={card.links} /> : card.what}{card.noAsk && card.what === null ? 'It has only its title.' : null}</p>
            </div>
            {card.why && (
              <div className="o-wcard-col">
                <h3 className="o-mono o-wcard-h">{card.word ? 'What happens next' : 'Why it matters'}</h3>
                <p>{card.itemId !== null ? <Linked text={card.why} links={card.links} /> : card.why}</p>
              </div>
            )}
          </div>
          {card.post && <PostBody post={card.post} />}
          {card.heal && <HealActions heal={card.heal} onChanged={onChanged} />}
          {card.word && <WordBody hidden={answers?.state?.hidden?.[card.itemId]} />}
          {card.answer && answers && <AnswerBox card={card} answers={answers} now={now} onShowWords={() => showWords(question)} />}
          {card.itemId !== null && !card.word && !card.reminder && <RemindMe item={{ id: card.itemId }} reminders={reminders} now={now} plain="o-answer-plain" />}
          <div className="o-wcard-foot">
            <span className="o-wcard-who">
              <Avatar agent={card.owner} fallback={card.fallback} size={22} tone={tone} />
              <b>{card.owner?.name ?? (card.group === 'alerts' || card.group === 'heals' || card.group === 'posts' ? 'JarvisOS' : 'No owner')}</b>
              <span>{card.meta}</span>
            </span>
            {card.alert && isLeadDownAlert(card.alert, services, leadName) && <RunbookLink className="o-btn o-btn-accent o-runbook-btn" />}
            {card.alert && <AckAction alert={card.alert} now={now} onChanged={onChanged} quiet={found?.box === true} />}
            {card.chatHref && (
              <a className="o-btn o-wcard-board" href={card.chatHref}>
                Open the Chat tab
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>
              </a>
            )}
            {onPicks && <button type="button" className="o-btn o-wcard-board" onClick={onPicks}>Back to Jarvis&apos;s picks</button>}
            {card.itemId !== null && !card.word && (
              <button type="button" className="o-btn o-wcard-board" onClick={() => onOpenItem(card.itemId)}>
                Open on the board
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>
              </button>
            )}
          </div>
        </div>
      )}
    </div></Question>
  );
}

// `needs` is the page's one answer to what waits on him (lib/orbit/needs.js). `desk` is a desk's own
// page (Desk.jsx): its half of that answer, over the same cards, buttons and rules as here, without
// the tiles, the places and the lines that are the whole list's. null for Needs you itself.
export function Waiting({ needs, desk = null, board, payload, payloadAt = null, since = 0, roster, now, state, setState, onOpenItem, onOpenArchived, onChanged, home = null, answers = null, findings = null, reminders = null, reminderGone = false, onReminderGone }) {
  const { reminded, beside, age } = needs;
  // Which cards have waited a full day (useWaited.js): one line in the card's head.
  const waited = useWaited();
  const { cards, away } = desk ?? needs;
  // The open approval card is the last desk's.
  const card = desk && !desk.rest ? null : needs.card;
  // The line about an approval card: under the run and the picks, and by itself on a desk that has none
  // of the cards it counts. It refuses itself after a while, so no page may keep quiet about one.
  const approvals = approvalLine(needs.cards);
  const elsewhere = desk !== null && approvals !== null && approvalLine({ ...cards, stillOpen: false }) === null;
  // The card comes, ends and goes by itself, and all that is under it on the page moves then: nothing
  // there takes a tap for that second (orbit.css, data-still), from the paint that moves it on. The
  // same for that line. (The few cards a phone starts on hold only themselves and what is under them.)
  const still = useHeld(card ? `${card.key} ${card.gone} ${card.p.view}` : elsewhere ? 'line' : '', SETTLE_MS, { first: false });
  const loading = !board.loaded;
  const panel = useRef(null);
  const unsent = unsentItems(answers?.state);
  const viewOf = more => waitingView(cards, { filter: state.filter, all: state.all, unsent, age, start: Boolean(state.start), ...more });
  const full = viewOf();
  const phone = !loading && modeOf(state) !== null;
  const theirs = phone ? viewOf({ all: true }).shown : [];
  const short = useShortNeeds({
    loaded: !loading, state, full, list: theirs, every: phone ? viewOf({ filter: null, all: true }).shown : [], panel,
    must: mustOf({ open: state.open, unsent, typed: keptDrafts(answers?.state, []).map(k => k.item) }),
    answered: new Set(theirs.filter(c => c.answer && answerView(answers?.state, c.answer, now)?.mode === 'answered').map(c => c.itemId))
  });
  const view = short.view;
  // One that came or went under "Urgent elsewhere" has moved the list, and the others there.
  const rests = useElseRest(state.filter, loading ? null : view.elsewhere.map(c => c.key).join('\n'));
  // Only Needs you tells the number: a desk's is a part of it.
  const whole = desk === null;
  const number = whole ? view.count : desk.count; // a desk's is its chip's (desks.js, deskCount)
  useEffect(() => { if (whole) tellNeeds(loading ? null : view.sure); });
  const pick = id => setState(s => ({ ...s, start: null, filter: s.filter === id ? null : id, open: null, all: false }));
  // Answer one at a time. While it is on the screen no card behind it is open, and the
  // approval card is taken down, so on the way back that one is held anew for its first
  // second (HomeCard) and no button can be under a finger that was on the run's.
  const list = answers && !loading ? runList(cards, { filter: state.filter, answers: answers.state, now, only: onlyOf(state.run) }) : { open: [] };
  // The run and the picks look a question up in the whole list: one that went to another desk is not gone.
  const run = answers && !loading ? runView(state.run ?? null, needs.cards, { ...list, answers: answers.state, now, unsure: unsureEmpty(age, 'decide') ?? (whole ? null : NO_ASKS_HERE) }) : null;
  const running = run !== null;
  // Jarvis's picks, whatever tile or place is picked. The same holds under it as under the run.
  const picked = answers && !loading ? picksList(cards, { answers: answers.state, reminders: reminders?.state ?? null, now }) : [];
  const picks = answers && !loading ? picksView(state.picks ?? null, needs.cards, { answers: answers.state, reminders: reminders?.state ?? null, now }) : null;
  const covered = running || picks !== null;
  const releaseShown = useReleaseShown() && (whole || desk.rest);
  // Before the first paint with the board, so the whole list never shows for a moment. Not
  // under a run: it is the picked place's, and would become another's. When that takes away the
  // place he was looking at, all that is drawn anew rests, over the list too.
  const [turns, setTurns] = useState(0);
  const turned = useTurnRest(turns);
  useLayoutEffect(() => {
    if (loading || running) return;
    const next = settleStart(state, view.places);
    if (next === state) return;
    if (toWhole(state, next)) setTurns(n => n + 1);
    setState(s => settleStart(s, view.places));
  });
  // "Show all" goes with its line: the focus moves to the one that takes its place.
  const showing = useRef(null);
  const wentAll = useRef(false);
  useEffect(() => {
    if (!wentAll.current || showing.current === null) return;
    wentAll.current = false;
    showing.current.focus({ preventScroll: true });
  });
  const showAll = () => { wentAll.current = true; setState(s => ({ ...s, start: null, filter: null, open: null, all: true })); };
  const setRun = next => setState(s => ({ ...s, open: null, run: next === 'again' ? againRun(s.run, list.open) : next(s.run) }));
  useLayoutEffect(() => {
    const page = panel.current?.closest('main');
    if (!still || !page) return undefined;
    page.setAttribute('data-still', '');
    return () => page.removeAttribute('data-still');
  }, [still]);
  const start = useRef(null);
  const picksLine = useRef(null);
  const was = useRef(running ? 'run' : covered ? 'picks' : null);
  const toApproval = useRef(false);
  useEffect(() => {
    const from = was.current;
    was.current = running ? 'run' : covered ? 'picks' : null;
    if (from === null || covered) return;
    // The focus goes back to the button, or to what he closed it for.
    const el = toApproval.current ? panel.current.querySelector('.o-wait-ok') ?? panel.current.querySelector('.o-wcard-head') : (from === 'picks' ? picksLine.current : start.current) ?? panel.current.querySelector('h2');
    toApproval.current = false;
    if (!el) return;
    if (el.tagName !== 'BUTTON') el.setAttribute('tabindex', '-1');
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
  }, [running, covered]);
  // A card put off from here takes the focus with it: it goes to the folded line, without a scroll.
  const awayLine = useRef(null);
  const wentAway = useRef(false);
  useEffect(() => {
    if (!wentAway.current || awayLine.current === null) return;
    wentAway.current = false;
    if (document.activeElement === document.body) awayLine.current.focus({ preventScroll: true });
  });
  // On the card and in the run alike.
  const asked = answers && answersEnding(answers, reminded, reminders);
  const onCards = asked && { ...asked, notNow: async (...tap) => { const went = await asked.notNow(...tap); if (went) wentAway.current = true; return went; } };
  // The same for Clear reminder and Remind me in 1 hour, which may take the card too: to the panel's name.
  const title = useRef(null);
  const wentReminded = useRef(false);
  useEffect(() => {
    if (!wentReminded.current) return;
    wentReminded.current = false;
    if (document.activeElement === document.body) title.current.focus({ preventScroll: true });
  });
  const onReminded = () => { wentReminded.current = true; };
  // The line at the top: a tap opens the first one it names, whatever is picked, and takes the
  // focus and the screen there.
  const line = wordLine(cards, { loaded: board.loaded, known: Boolean(payload), boardAt: board.readAt, knownAt: payloadAt, error: Boolean(board.error), since, now });
  // State, not a ref: an effect left over from the render before the tap would take a ref's
  // value while the card is still filtered out, and the tap would go nowhere.
  const [goTo, setGoTo] = useState(null);
  useEffect(() => {
    const to = goTo;
    if (to === null) return;
    const el = to.approval ? panel.current.querySelector('.o-wait-ok') : document.getElementById(`${domId(to.key)}-head`);
    if (!el) return;
    if (el.tagName !== 'BUTTON') el.setAttribute('tabindex', '-1');
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
  }, [goTo]);
  const onWord = to => { setGoTo({ ...to }); setState(s => ({ ...s, start: null, filter: null, all: false, open: to.key ?? null })); };
  const toPicks = () => setState(s => ({ ...s, open: null, run: closeRun(s.run), picks: openPicks(s.picks ?? null, picked) }));
  // A row's own card, open in the whole list: its buttons are held, as whenever they come under a finger.
  // One that is another desk's by now opens on the board.
  const toPickCard = id => {
    answers.hold(id);
    if (![...cards.due, ...cards.decide].some(c => c.itemId === id)) { onOpenItem(id); return; }
    setGoTo({ key: `item:${id}` });
    setState(s => ({ ...s, start: null, filter: null, all: true, open: `item:${id}`, picks: { ...pausePicks(s.picks), card: id } }));
  };
  // What To push could not count, and why, shows when its tile is picked, and on a desk always.
  const notes = [...(desk ? desk.pushGaps : state.filter === 'push' ? cards.pushNotes : []), ...view.notes];
  // Words typed for an item whose card is gone (finished, removed, or it asks nothing now). One whose
  // card is on another desk is not gone, so the whole list is asked, and a desk says its own.
  const every = needs.cards;
  const kept = answers && board.loaded ? keptDrafts(answers.state, [...every.due, ...every.decide].filter(c => !c.noAsk).map(c => c.itemId), needs.away.map(a => a.item)).filter(k => whole || desk.mine(k.item)) : [];
  // The same for a failure whose card is gone, a Go ahead that did not go included.
  const lost = findings && payload ? lostFindings(findings.state, every.alerts.filter(c => c.alert).map(c => c.alert.key)).filter(l => whole || desk.mineAlert(l.key)) : [];
  // Where that line goes: to the card, and from a desk that has none to Needs you.
  const onApprovals = close => {
    if (elsewhere) { setState(close); desk.onApprovals(); return; }
    toApproval.current = true;
    setState(s => ({ ...close(s), start: null, filter: null, open: null, all: false }));
  };
  const refused = (whole || desk.rest) && home?.state?.refused?.length > 0;
  const draw = c => (
    <WaitCard key={c.key} card={c} open={state.open === c.key} onOpenItem={onOpenItem} now={now} onChanged={onChanged} answers={onCards} findings={findings}
      services={payload?.health?.data?.services ?? null} leadName={roster?.agents?.[0]?.name ?? null} placed={view.place?.id ?? null} reminders={reminders} onReminded={onReminded} waited={waited} onPicks={c.itemId !== null && state.picks?.open === false && state.picks.card === c.itemId ? toPicks : null}
      onToggle={() => setState(s => ({ ...s, open: s.open === c.key ? null : c.key }))} />
  );

  return (
    <section aria-labelledby="o-wait" className="o-panel o-wait" ref={panel} data-list-still={short.shifted || rests || turned ? '' : undefined} data-else-still={rests ? '' : undefined} data-over-still={short.over || turned ? '' : undefined}>
      {whole && <WordLine line={line} onGo={onWord} />}
      <div className="o-wait-head">
        <div className="o-wait-count">
          <span className="o-wait-big">{loading || number === null ? '—' : number}</span>
          <h2 id="o-wait" ref={title} tabIndex={-1} className="o-h2 o-h2-accent o-wait-title">{whole ? 'Needs' : 'For'}<br />you</h2>
        </div>
        {whole && <div role="group" aria-label="Show only" className="o-wait-tiles">
          {view.tiles.map(t => (
            <button key={t.id} type="button" aria-pressed={state.filter === t.id} className={`o-wtile o-wtile-${t.id}`} onClick={() => pick(t.id)}>
              <span className="o-wtile-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICONS[t.id]}</svg>
              </span>
              <span className="o-wtile-text">
                <span className="o-wtile-n">{loading || t.n === null ? '—' : t.n}</span>
                <span className="o-mono o-wtile-label">{t.label}{t.sub ? <span className="o-wtile-sub"> · {t.sub}</span> : null}</span>
              </span>
            </button>
          ))}
        </div>}
      </div>
      {whole && reminderGone && <div className="o-remind-said" role="status"><p>{GONE_LINE}</p><button type="button" className="o-btn o-btn-quiet" onClick={onReminderGone}>OK</button></div>}
      {whole && reminders && reminders.state.lost !== null && <div className="o-remind-said" role="alert"><p>{lostLine(reminders.state.lost)}</p><button type="button" className="o-btn o-btn-quiet" disabled={reminders.state.lostBusy} onClick={reminders.readLost}>OK</button></div>}
      {running && <QuestionRun view={run} open={list.open} setRun={setRun} answers={asked} reminders={reminders?.state ?? null} now={now} approvals={approvals}
        onPlace={to => setState(s => ({ ...s, start: null, filter: placeFilter(to.id), open: null, all: false, run: startRun(s.run, to.open) }))}
        onClose={() => setRun(closeRun)} onApprovals={() => onApprovals(s => ({ ...s, run: closeRun(s.run) }))} />}
      {picks && <PicksScreen view={picks} picks={state.picks} setPicks={next => setState(s => ({ ...s, picks: next(s.picks ?? null) }))} cards={every} list={picked} items={board.todos} answers={answers} approvals={approvals} onCard={toPickCard}
        onClose={() => setState(s => ({ ...s, picks: null }))} onApprovals={() => onApprovals(s => ({ ...s, picks: pausePicks(s.picks) }))} />}
      {elsewhere && !covered && <ApprovalLine text={approvals} onShow={desk.onApprovals} />}
      {card && !covered && <HomeCard key={card.key} card={card} own={beside.own} home={home} now={now} />}
      {!covered && (whole || desk.rest) && home?.state && <RefusedCards list={home.state.refused} older={home.state.refusedOlder} now={now} onDone={home.readAgain} />}
      {!covered && (whole || desk.rest) && <ReleaseCard />}
      {!STORY_IN_CHAT && !covered && whole && <StoryQuestion now={now} still={state.open !== null} />}
      {loading ? <p className="o-note">{board.error ?? 'Loading the board…'}</p> : (
        <>
          {view.asOf && <p className="o-wait-asof">{view.asOf}</p>}
          <PicksLine n={picked.length} on={state.picks?.open === false} still={[...view.elsewhere, ...view.shown].some(c => c.key === state.open)} line={picksLine} onOpen={toPicks} />
          {whole && view.places.length > 0 && (
            <div role="group" aria-label="Show by place" className="o-wplaces">
              {view.places.map(p => (
                <button key={p.id} type="button" aria-pressed={state.filter === p.filter} className={`o-chip o-wplace${state.filter === p.filter ? ' o-chip-on' : ''}`} onClick={() => pick(p.filter)}>
                  {p.label} <b>{p.n}</b>
                </button>
              ))}
            </div>
          )}
          {list.open.length >= RUN_MIN && (
            <button type="button" ref={start} className="o-btn o-btn-solid o-run-start" onClick={() => setRun('again')}>{runName(list.place)} · {list.open.length}</button>
          )}
          {view.start && (
            <div className="o-wstart">
              <p>{view.start.line}</p>
              {view.start.all && <button type="button" className="o-btn o-btn-quiet" onClick={showAll}>{view.start.all}</button>}
            </div>
          )}
          {whole && view.total > 0 && !view.start && view.rest === undefined && (
            <div className="o-showing">
              <span ref={showing} tabIndex={-1}>{view.showing}</span>
              <span>Tap a card for details. Tap a tile to show only those.</span>
            </div>
          )}
          <KeptAnswers kept={kept} onDiscard={item => answers.discard(item)} />
          <LostFindings lost={lost} onDiscard={key => findings.discard(key)} />
          {/* (A failure's title is no item's: its numbers stand as they are.) */}
          <Question texts={[...view.elsewhere, ...view.shown].filter(c => c.itemId !== null).map(c => c.title)}>
          {view.elsewhere.length > 0 && (
            <>
              <h3 className="o-mono o-wplace-h">Urgent elsewhere · {view.elsewhere.length}</h3>
              <div className="o-wcards o-wcards-else">{view.elsewhere.map(draw)}</div>
              {(!view.rest || view.shown.length > 0) && <h3 className="o-mono o-wplace-h">{view.place.label} · {view.listed}</h3>}
            </>
          )}
          {view.top > 0 && <div className="o-wcards o-wcards-top">{view.shown.slice(0, view.top).map(draw)}</div>}
          <div className="o-wcards">
            {view.shown.slice(view.top ?? 0).map(draw)}
            {view.empty && !refused && !releaseShown && (
              <div className="o-wempty">
                {!view.unsure && !desk?.unread && <svg className="o-wempty-ok" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>}
                <span>{whole || view.unsure ? view.empty : desk.unread ? NOTHING_ON_BOARD : NOTHING}</span>
              </div>
            )}
          </div>
          </Question>
          {view.rest && <RestLine words={view.rest} short={{ ...short, show: view.none ? showAll : short.show, shifted: short.shifted || turned }} />}
          {(view.more > 0 || view.fewer) && (
            <button type="button" className="o-btn o-btn-quiet o-more" onClick={() => setState(s => ({ ...s, all: !s.all, open: null }))}>
              {view.fewer ? 'Show fewer' : `Show all ${view.more}${view.place ? ` ${view.place.showing}` : ''}`}
            </button>
          )}
          {answers && <PutOffList away={away} answers={answers} line={awayLine} />}
          {whole && <Outcomes view={answers ? outcomesView(answers.state, board.todos, away.map(a => a.item), now) : null} past={state.past ?? null}
            now={now} setPast={past => setState(s => ({ ...s, past }))} onOpenItem={onOpenItem} onOpenArchived={onOpenArchived} />}
          {notes.map(n => <p key={n} className="o-note">{n}</p>)}
        </>
      )}
    </section>
  );
}
