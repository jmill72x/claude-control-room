// A copy with a name chip in it (orbit/IdName.jsx) is plain text alone. The browser would add the
// page's own styles for apps that paste them, and there the number would be as small as it is here.
// `page` is the window. Any other copy is the browser's own: one from a box he types in, whose words
// the page's selection does not hold, and one of nothing, which would empty the clipboard.
export function plainCopy(e, page) {
  if (e.defaultPrevented || !e.clipboardData || e.target?.closest?.('input, textarea')) return;
  const picked = page.getSelection();
  if (!picked || picked.isCollapsed) return;
  if (![...page.document.querySelectorAll('.o-idname')].some(el => picked.containsNode(el, true))) return;
  const text = picked.toString();
  if (text === '') return;
  e.clipboardData.setData('text/plain', text);
  e.preventDefault();
}
