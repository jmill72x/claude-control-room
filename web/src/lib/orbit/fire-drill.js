// Fire drill ("single pane" build 33; server/lib/drill.mjs has the rules, drill-gate.mjs the
// dark time, drill-routes.mjs who may start one). What the page says before a drill, while
// JarvisOS is dark and afterwards: plain functions, checked by web/test/orbit-fire-drill.test.js
// and drawn by FireDrill.jsx. The lists here are held equal to the server's by a test
// (server/test/drill.test.mjs).
//
// While JarvisOS is dark the server can't be asked, so the page keeps the plan it was given
// (an id and two times, in localStorage under DRILL_KEY) and says from that what to do. The
// kept "can't be reached" screen (public/offline.js) reads the same key. A server answer
// always decides: the kept plan is only used while there is none.
import { clockWords } from './day-times.js';

export const DRILL_KEY = 'jos-drill';
// No kept plan is believed for longer than the server's own limit, or long after its end.
export const MAX_DARK_MS = 10 * 60e3;
export const LATE_AFTER_MS = 45e3;
export const LOCAL_KEEP_MS = 30 * 60e3;
// How often the page asks while a drill is planned or dark, and while its questions are open.
export const POLL_MS = 5e3;
export const OPEN_POLL_MS = 30e3;
const ID = /^[0-9a-f]{16}$/;

export const QUESTIONS = Object.freeze([
  { id: 'alert', ask: 'Did the backup alert reach your phone?' },
  { id: 'jarvis', ask: 'Did Jarvis answer you in the Claude app?' },
  { id: 'prompt', ask: 'Could you allow a prompt in the Claude app?' }
]);
export const TAIL_ASK = 'With Tailscale off, did the test notification arrive?';
export const READY_ITEMS = Object.freeze(['backup', 'counted', 'discord']);
export const NOT_READY = Object.freeze({
  backup: 'Backup alerts are not tested ("If JarvisOS is down", above).',
  counted: 'No iPhone is counted ("Count this iPhone", above).',
  discord: 'The feeds and alerts still go to Discord too ("Switches", above), so an alert may reach you that way and prove nothing.'
});
export const STEPS = Object.freeze([
  'Wait for the backup alert on your phone. It takes about five minutes.',
  'Open the Claude app and write to Jarvis.',
  'Ask him there for one harmless thing that needs your OK, and allow it in the Claude app.'
]);

export const INTRO = 'JarvisOS goes dark for 8 minutes by itself, comes back, and asks what reached you. It shows whether you still hear of trouble, and can still reach Jarvis, while JarvisOS is down.';
export const NOT_READY_HEAD = 'Not ready yet. A drill now is a practice run, and can\'t count as passed:';
export const READY_ALL = 'Ready: backup alerts are tested, an iPhone is counted, and the feeds are off Discord.';
export const STEPS_HEAD = 'While it is dark, do three things:';
export const NOT_APPROVER = 'Only a device that may approve can start a drill or answer for one.';
export const NO_FACE_ID = 'Starting one takes Face ID on this device, which isn\'t set up yet. In the Chat menu, tap Restart Jarvis: it opens a sheet that sets Face ID up first. Nothing restarts.';
export const NO_ANSWER = 'JarvisOS did not answer. Nothing started that this page knows of. Look again.';
export const SETTLES = 'The result goes to the Feed and to Jarvis two minutes after your last answer. Until then you can change one.';
export const TAIL_OFFER = 'One more, if you like: tap below, then turn Tailscale off on this phone within 30 seconds. A notification that says "A test." is sent 30 seconds after the tap. Turn Tailscale on again and say whether it came.';
export const TAIL_WAIT = 'The test notification is sent 30 seconds after your tap. Turn Tailscale off now, and on again once it came or a minute has passed.';
export const TAIL_FAILED = 'The test notification could not be sent from the Mac mini, so this one says nothing. Answer No, or leave it.';

// What stands in the way of a start, by the server's names (server/lib/drill.mjs, DRILL_WORDS).
export const HOLD_WORDS = Object.freeze({
  planned: 'A fire drill is already about to start.',
  today: 'One fire drill a day. The next can start tomorrow.',
  often: 'That is a lot of starts for one hour. Try again later.',
  young: 'JarvisOS has only just started. Try again in two minutes.',
  launchd: 'This server was not started by the Mac itself, so nothing would bring it back. No drill from here.',
  release: "A release is running, or the Mac can't tell whether one is. Try again once that is over.",
  restart: 'JarvisOS is updating. Try again once it is done.',
  update: 'An update is waiting. Put it in first.',
  unread: "Whether an update is waiting can't be told right now. Try again in a minute.",
  card: 'An approval card or a prompt is waiting. Answer it first: nothing can be answered here while JarvisOS is dark.',
  channel: "Jarvis is not connected to JarvisOS now, so he can't be told. Try again when he is."
});
// Why a drill was called off before it went dark (server/lib/drill-text.mjs, OFF_WHY).
export const OFF_WORDS = Object.freeze({
  card: 'Called off: an approval card or a prompt opened in the minute before. Nothing stopped. Answer it, then start again.',
  sending: 'Called off: something was still being sent or saved. Nothing stopped. Start again in a moment.',
  channel: 'Called off: Jarvis was not connected to JarvisOS at that moment. Nothing stopped.',
  untold: 'Called off: the notice had not reached Jarvis. Nothing stopped.',
  release: 'Called off: a release was running. Nothing stopped.',
  restart: 'Called off: JarvisOS was updating. Nothing stopped.',
  update: 'Called off: an update is waiting. Put it in first. Nothing stopped.',
  unread: "Called off: whether an update is waiting couldn't be told. Nothing stopped.",
  unsaved: 'Called off: the Mac mini could not save the drill (its disk may be full). Nothing stopped.',
  owner: 'You called it off. Nothing stopped.',
  stopped: 'It did not go dark: JarvisOS restarted in the minute before. Nothing was tested.'
});

const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
const plural = (n, one, many) => (n === 1 ? one : many);

// The plan as it is kept on the device: the text for DRILL_KEY, and back. null for anything
// that is not a plan, is longer than the server would ever be dark, or ended long ago.
export const localText = plan => JSON.stringify({ id: plan.id, darkAt: plan.darkAt, until: plan.until });
export function localOf(raw, now) {
  let v = null;
  try { v = typeof raw === 'string' && raw.length <= 200 ? JSON.parse(raw) : null; } catch { return null; }
  if (v === null || typeof v !== 'object' || typeof v.id !== 'string' || !ID.test(v.id)) return null;
  if (!Number.isFinite(v.darkAt) || !Number.isFinite(v.until) || !(v.until > v.darkAt) || v.until - v.darkAt > MAX_DARK_MS) return null;
  if (now >= v.until + LOCAL_KEEP_MS || v.darkAt - now > 5 * 60e3) return null;
  return { id: v.id, darkAt: v.darkAt, until: v.until };
}
// What to keep after a server answer: its plan, or nothing.
export function planOf(status) {
  const p = status?.plan;
  return p && typeof p.id === 'string' && ID.test(p.id) && Number.isFinite(p.darkAt) && Number.isFinite(p.until) && p.until > p.darkAt && p.until - p.darkAt <= MAX_DARK_MS ? { id: p.id, darkAt: p.darkAt, until: p.until } : null;
}

// Where a drill stands for this page.
//   none       nothing known (no answer, and no kept plan)
//   idle       the server answered: nothing planned, no questions open
//   planned    one starts within the minute
//   dark       its dark time, by the kept plan: the server does not answer
//   late       past its end, and the server still does not answer
//   questions  back, and its questions are open
// `fresh`: the last request was answered. A kept plan counts only while it was not.
export function drillPhase({ status, fresh, local, now }) {
  if (fresh && status) return planOf(status) ? 'planned' : status.last?.open === true ? 'questions' : 'idle';
  if (local) return now < local.darkAt ? 'planned' : now < local.until + LATE_AFTER_MS ? 'dark' : 'late';
  return 'none';
}

const runsLine = n => (!Number.isSafeInteger(n) || n < 0 ? null
  : n === 0 ? 'No agent run is live now.'
    : `${n} agent ${plural(n, 'run is', 'runs are')} live now. They go on. A prompt of theirs waits in the terminal and the Claude app until JarvisOS is back.`);
const minutes = ms => Math.round(ms / 60e3);
const lastLine = last => (last && typeof last.result?.words === 'string' ? last.result.words : null);

// The section in Chat's settings, before a drill: what is not ready comes first.
export function drillSection(status) {
  const notReady = (Array.isArray(status.notReady) ? status.notReady : []).filter(k => own(NOT_READY, k));
  const holds = (Array.isArray(status.holds) ? status.holds : []).filter(k => own(HOLD_WORDS, k));
  const no = status.approver !== true ? NOT_APPROVER : status.passkey !== true ? NO_FACE_ID : null;
  const mins = minutes(Number.isFinite(status.darkMs) ? status.darkMs : 8 * 60e3);
  const last = status.last ?? null;
  return {
    notReady: notReady.map(k => NOT_READY[k]),
    ready: notReady.length === 0 ? READY_ALL : null,
    knowing: notReady,
    when: `It goes dark one minute after you start, for ${mins} minutes, and comes back by itself. Jarvis is told first. This page can't be reached meanwhile; the three steps stay on the screen.`,
    runs: runsLine(status.runs),
    hold: holds.length > 0 ? HOLD_WORDS[holds[0]] : null,
    no,
    can: no === null && holds.length === 0,
    go: notReady.length === 0 ? 'Start the drill' : 'Start a practice run',
    off: status.off && own(OFF_WORDS, status.off.why) ? OFF_WORDS[status.off.why] : null,
    last: last && last.open !== true ? { words: `Last drill: ${lastLine(last) ?? 'no result.'}`, told: last.told === true ? 'It is in the Feed, and Jarvis has it.' : 'It is in the Feed. Jarvis gets it shortly.' } : null
  };
}

// The words while one is planned, dark or late, from the plan (the server's, or the kept one).
export function drillNow({ phase, plan, now }) {
  if (!plan) return null;
  const until = clockWords(plan.until);
  if (phase === 'planned') {
    const left = Math.ceil((plan.darkAt - now) / 1000);
    return {
      title: left > 0 ? `JarvisOS goes dark at ${clockWords(plan.darkAt)}, in ${left} s.` : 'JarvisOS is going dark now.',
      line: `It stays dark until ${until} and comes back by itself. Jarvis has been told. Until it goes dark you can call it off.`,
      steps: true, cancel: left > 0, link: false
    };
  }
  if (phase === 'dark') return { title: `JarvisOS is dark until ${until}.`, line: 'It comes back by itself. Meanwhile:', steps: true, cancel: false, link: false, foot: 'When it is back, this page asks what reached you.' };
  if (phase === 'late') return { title: `JarvisOS should be back since ${until}, and isn't answering.`, line: 'Still trying. If it stays away, treat it as a real outage.', steps: false, cancel: false, link: true };
  return null;
}

// Who may answer: an approver device that holds a passkey, as the server asks too (drill-routes.mjs).
export const mayAnswer = status => status?.approver === true && status.passkey === true;
export const ANSWER_ELSEWHERE = 'Answer on a device that may approve and has Face ID set up here, like the one that started it.';

// The questions afterwards, from the server's `last` (open).
export function drillAsk(last) {
  if (!last || last.open !== true) return null;
  const answers = last.answers ?? {};
  const rows = QUESTIONS.map(q => ({ id: q.id, ask: q.ask, a: answers[q.id] === 'yes' || answers[q.id] === 'no' ? answers[q.id] : null }));
  const all = rows.every(r => r.a !== null);
  const tail = last.tail ?? null;
  return {
    id: last.id,
    title: 'JarvisOS is back. What reached you?',
    line: Number.isFinite(last.darkAt) && Number.isFinite(last.backAt) ? `It was dark from ${clockWords(last.darkAt)} to ${clockWords(last.backAt)}.` : null,
    practice: last.short === true ? 'It was cut short, so it can\'t count, whatever you answer.' : Array.isArray(last.notReady) && last.notReady.length > 0 ? 'A practice run: something was not ready, so it can\'t count as passed.' : null,
    rows, all,
    soFar: lastLine(last),
    settles: all ? SETTLES : 'Answer what you saw. A question you leave out counts as not answered, never as worked.',
    tail: !all ? null
      : tail === null ? { state: 'offer', words: TAIL_OFFER }
        : tail.sent === 'failed' ? { state: 'asked', words: TAIL_FAILED, a: tail.a ?? null }
          : { state: 'asked', words: TAIL_WAIT, a: tail.a === 'yes' || tail.a === 'no' ? tail.a : null }
  };
}

// The band across every tab: null when there is nothing to say.
export function drillBar({ status, fresh, local, now }) {
  const phase = drillPhase({ status, fresh, local, now });
  if (phase === 'planned' || phase === 'dark' || phase === 'late') {
    const plan = (fresh ? planOf(status) : null) ?? local;
    return { phase, now: drillNow({ phase, plan, now }), id: plan?.id ?? null, ask: null, may: status?.approver === true };
  }
  if (phase === 'questions') {
    const ask = drillAsk(status.last);
    // Once all three are answered the band has done its work: the section keeps the rest.
    return ask && !ask.all ? { phase, now: null, id: ask.id, ask, may: mayAnswer(status) } : null;
  }
  return null;
}
