import './note-sign.css';

// On the Chat tab while a voice note he left there is being written out (voiceDesk.js). It lies on the
// tab's edge and takes no room, so nothing on the page moves; the link's own name says it in words.
export const NoteSign = () => (
  <span className="o-tab-note" aria-hidden="true">
    <svg width="12" height="12" viewBox="0 0 24 24"><rect x="8.5" y="2.5" width="7" height="12" rx="3.5" fill="currentColor" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
  </span>
);
