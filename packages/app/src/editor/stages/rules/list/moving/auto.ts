// What a drag does by itself: it scrolls a list at its edges and unfolds a folded folder it rests on.

/** Design px from a list's top or bottom edge within which a drag scrolls it, and the most it scrolls
 *  a frame at the very edge. Editor design values. */
const EDGE_PX = 36;
const EDGE_SCROLL_PX = 14;
/** How long a drag rests on a folded folder's heading before the folder unfolds. Editor design value. */
export const UNFOLD_AFTER_MS = 650;

/** Client px per design px of `view`: the editor's plane is scaled. */
export function planeScale(view: HTMLElement): number {
  const height = view.offsetHeight;
  return height > 0 ? view.getBoundingClientRect().height / height : 1;
}

/** The design px a drag at `clientY` scrolls `view` this frame: up near its top, down near its bottom,
 *  the faster the nearer the edge, none elsewhere. */
export function edgeScrollStep(view: HTMLElement, clientY: number): number {
  const box = view.getBoundingClientRect();
  const by = planeScale(view);
  const fromTop = Math.max(0, (clientY - box.top) / by);
  const fromBottom = Math.max(0, (box.bottom - clientY) / by);
  if (fromTop < EDGE_PX) return -EDGE_SCROLL_PX * (1 - fromTop / EDGE_PX);
  if (fromBottom < EDGE_PX) return EDGE_SCROLL_PX * (1 - fromBottom / EDGE_PX);
  return 0;
}
