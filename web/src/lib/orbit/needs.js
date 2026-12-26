// What Needs you holds, worked out in one place (Desks; NEXT §194): the panel at the top of the
// Overview (orbit/Waiting.jsx), the row of desks under it and a desk's own page all draw from this
// one answer, so no two of them can count differently. The cards are waiting.js's, what is put off
// is taken out before any is made, and the open approval card is counted once (home-card.js).
// Plain, checked by web/test/orbit-desks.test.js and the tests of the modules it calls.
import { localToday } from '../due.js';
import { homeCard, besideCard, stillOpen } from './home-card.js';
import { dueReminders } from './reminders.js';
import { splitAway } from './put-off.js';
import { isDropped, questionText } from './answers.js';
import { waitingCards } from './waiting.js';
import { listAge } from './list-age.js';

// `board`, `payload` and the rest are the page's own reads, as OrbitApp hands them on. The answer:
// `cards` (waitingCards'), `away` the ones put off, `reminded` the reminders that have come, `card`
// and `beside` the open approval card and the list without the wait it stands for, and `age` how
// old it all is (null while the board has not loaded).
export function needsOf({ board, payload, payloadAt = null, since = 0, roster, now, home = null, posts = null, answers = null, reminders = null }) {
  // The open approval card, and the list without the wait it stands for.
  const card = homeCard(home?.state, now);
  const beside = besideCard(payload?.approvalWaits ?? null, card, now, home?.state?.answered);
  const reminded = dueReminders(reminders?.state, now);
  const { here, away } = splitAway(board.todos, answers?.state, questionText, now, reminded);
  const cards = waitingCards({
    items: here, reminded, today: localToday(new Date(now)), roster, toPushEnv: payload?.toPush,
    alerts: payload?.alerts, acked: payload?.acked, needsYou: payload?.needsYou, approvalWaits: beside.waits, openCard: beside.count, stillOpen: stillOpen(home?.state), loops: payload?.loops, posts, now
  });
  // A question he dropped keeps its card until Jarvis takes it off, and is in no count (waiting.js).
  for (const k of ['due', 'decide']) cards[k] = cards[k].map(c => (isDropped(answers?.state, c.answer, now) ? { ...c, dropped: true } : c));
  const loading = !board.loaded;
  // An old list is said to be one, and never reads as an empty one (list-age.js; NEXT §166).
  const age = loading ? null : listAge({ boardAt: board.readAt, dashAt: payloadAt, since, now });
  return { cards, away, reminded, card, beside, age };
}
