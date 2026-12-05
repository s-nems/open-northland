/** Design px from a list's top or bottom edge within which a drag scrolls it, and the most it scrolls
 *  a frame at the very edge. Editor design values. */
const EDGE_PX = 36;
const EDGE_SCROLL_PX = 14;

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

/** Scroll `scroller` the least that brings its lines from `top` down to `bottom` wholly into view. */
export function revealRange(scroller: HTMLElement, top: number, bottom: number): void {
  if (top < scroller.scrollTop) scroller.scrollTop = top;
  else if (bottom > scroller.scrollTop + scroller.clientHeight)
    scroller.scrollTop = bottom - scroller.clientHeight;
}

/** Scroll the scrolled boxes from `item` out to `box`, not past it, the least that shows `item` whole:
 *  a list in a popover shows its entry without moving the column the popover stands in. */
export function revealWithin(item: HTMLElement, box: HTMLElement): void {
  for (let scroller = item.parentElement; scroller !== null; scroller = scroller.parentElement) {
    if (scroller.scrollHeight > scroller.clientHeight) {
      const by = planeScale(scroller);
      const at = item.getBoundingClientRect();
      const top = scroller.scrollTop + (at.top - scroller.getBoundingClientRect().top) / by;
      revealRange(scroller, top, top + at.height / by);
    }
    if (scroller === box) return;
  }
}
