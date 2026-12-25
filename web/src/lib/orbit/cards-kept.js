// How far the list of cards over Chat's message box has to scroll after its cards changed, so that no
// waiting card moves under his finger or out of his sight (orbit/useCardsKept.js). Pure functions, checked
// by web/test/orbit-refused.test.js.
//
// `was` and `is`: the waiting cards in order, before and after: { id, top, bottom, height }, where top and
// bottom count from the list's foot (it stands still: the list grows upwards) and height is the list's own.
const seen = c => c.bottom > -c.height && c.top < 0;
export function keptScroll(was, is) {
  for (const before of was) {
    const now = is.find(c => c.id === before.id);
    if (now && seen(before)) return now.top - before.top;
  }
  if (is.length === 0 || is.some(c => seen(c) && c.bottom <= 1)) return 0;
  return is[0].top + is[0].height;
}
