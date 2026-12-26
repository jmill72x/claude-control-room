// "Go through them" (lib/orbit/go-through.js): "Answer one at a time" over the Chat, opened by a button
// in one of Jarvis's messages (GoThere.jsx). The screen, its box and its rules are QuestionRun.jsx's.
import { unsureEmpty } from '../lib/orbit/list-age.js';
import { freshLine } from '../lib/orbit/go-through.js';
import { againRun, runView, startRun } from '../lib/orbit/question-run.js';
import { QuestionRun } from './QuestionRun.jsx';
import './go-through.css';

// `approvals` says that an approval card waits behind it (null: none), and `onApprovals` goes there.
export function GoThrough({ through, answers, reminders, now, approvals, onApprovals }) {
  const { at, needs, setAt, close } = through;
  if (at === null) return null;
  const list = through.listNow();
  const view = runView(at.run, needs.cards, { ...list, answers: answers.state, now, unsure: unsureEmpty(needs.age, 'decide') });
  const setRun = next => setAt(a => (a === null ? a : { ...a, run: next === 'again' ? againRun(a.run, list.open) : next(a.run) }));
  // The page's dark colours are .o-main's; the wrapper itself takes no room (go-through.css).
  return (
    <div className="o-main o-through">
      <QuestionRun view={view} open={list.open} setRun={setRun} answers={answers} reminders={reminders.state} now={now} approvals={approvals} fresh={freshLine(through.messages, at.since)} leave="Back to Chat"
        onPlace={to => setAt(a => (a === null ? a : { ...a, place: to.id, run: startRun(a.run, to.open) }))}
        onClose={close} onApprovals={() => { close(); onApprovals(); }} />
    </div>
  );
}
