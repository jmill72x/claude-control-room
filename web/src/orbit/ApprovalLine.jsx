import './question-run.css';

// "An approval card is waiting. Show it", on a desk that doesn't hold the card (Desk.jsx,
// Waiting.jsx). `text` is approvalLine's, null for none; the look is the line's in Answer one at a time.
export function ApprovalLine({ text, onShow }) {
  if (text === null) return null;
  return (
    <div className="o-run-ok" role="alert">
      <span>{text}</span>
      <button type="button" className="o-btn o-btn-accent" onClick={onShow}>Show it</button>
    </div>
  );
}
