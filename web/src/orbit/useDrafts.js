import { useState } from 'react';

// The Edit text forms that are open on the Board (EditText.jsx), by the item's id. The tab holds them and
// not the card: one that moves to another lane, or is filtered away, is drawn anew, and what he typed stays.
export function useDrafts() {
  const [drafts, setDrafts] = useState(() => new Map());
  const set = (id, to) => setDrafts(was => {
    const next = new Map(was), had = was.get(String(id)) ?? null;
    const draft = typeof to === 'function' ? to(had) : to;
    if (draft === null) next.delete(String(id)); else next.set(String(id), draft);
    return next;
  });
  return { drafts, of: id => ({ draft: drafts.get(String(id)) ?? null, setDraft: to => set(id, to) }), set };
}
