import { edgeScrollStep } from '../controls/edge-scroll.js';

/** The class of the grip a line is dragged by. */
export const GRIP_CLASS = 'editor-rule__grip';
/** The type of a dragged line's data, by which another list tells a line apart from a rule's row or
 *  a file. */
export const LINE_DRAG_TYPE = 'application/x-open-northland-line';

export interface LineDragDeps {
  /** The lines of the list, in order. */
  readonly items: () => readonly HTMLElement[];
  /** Whether line `from` may land at place `to`, counted without it; a place it may not shows no
   *  insertion line and drops nothing. */
  readonly fits: (from: number, to: number) => boolean;
  readonly drop: (from: number, to: number) => void;
  /** Hears of line `from` a drag carries, which a drop outside the list may take, and of null once
   *  the drag ended. */
  readonly carry?: (from: number | null) => void;
}

const SCROLLING = new Set(['auto', 'scroll']);

/** The nearest box around `node` that scrolls up and down, which a drag near its edges scrolls. */
function scrollerOf(node: HTMLElement): HTMLElement | null {
  for (let at = node.parentElement; at !== null; at = at.parentElement)
    if (SCROLLING.has(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight) return at;
  return null;
}

/**
 * The drag of a line of `list` by its grip: the line shows as dragged, an insertion line shows where
 * a release drops it, and `drop` hears of the line's place among the items and the place it lands
 * at, counted without the line itself. Near the top or bottom edge of the box the list scrolls in,
 * the drag scrolls it.
 */
export function followLineDrag(list: HTMLElement, deps: LineDragDeps): void {
  const { items } = deps;
  let dragged: HTMLElement | null = null;
  /** The pointer's height while a drag is over the window; null off it. */
  let pointerY: number | null = null;
  let scroller: HTMLElement | null = null;
  let scrollFrame: number | null = null;
  let watching: AbortController | null = null;

  /** The place among the lines the pointer at `y` stands before: past each line's middle, one more. */
  const placeAt = (y: number): number =>
    items().filter((item) => {
      const box = item.getBoundingClientRect();
      return y > box.top + box.height / 2;
    }).length;
  /** The place a release at `y` lands at, counted without the dragged line; null where it may not. */
  const landing = (
    y: number,
  ): { readonly from: number; readonly to: number; readonly place: number } | null => {
    const from = dragged === null ? -1 : items().indexOf(dragged);
    if (from < 0) return null;
    const place = placeAt(y);
    // The places after the line count it; the place it lands at does not.
    const to = place > from ? place - 1 : place;
    return to !== from && deps.fits(from, to) ? { from, to, place } : null;
  };
  const showDrop = (place: number | null): void => {
    const drawn = items();
    for (const [at, item] of drawn.entries()) {
      const edge = place === at ? 'before' : place === drawn.length && at === place - 1 ? 'after' : null;
      if (edge === null) delete item.dataset.drop;
      else item.dataset.drop = edge;
    }
  };
  const edgeScroll = (): void => {
    scrollFrame = null;
    if (scroller === null || pointerY === null) return;
    const step = edgeScrollStep(scroller, pointerY);
    if (step === 0) return;
    scroller.scrollTop += step;
    scrollFrame = requestAnimationFrame(edgeScroll);
  };
  const end = (): void => {
    if (dragged !== null) {
      delete dragged.dataset.dragged;
      deps.carry?.(null);
    }
    dragged = null;
    pointerY = null;
    watching?.abort();
    watching = null;
    if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
    scrollFrame = null;
    showDrop(null);
  };
  /**
   * The pointer over the whole window while a drag lasts: the edges of the box the list scrolls in
   * scroll it, a pointer off the list shows no insertion line, and a drop anywhere ends the drag. A
   * drop another list takes may draw this list anew, so the dragged line's own end never comes; the
   * document hears the drop after that list did.
   */
  const watch = (): void => {
    watching?.abort();
    watching = new AbortController();
    const { signal } = watching;
    document.addEventListener(
      'dragover',
      (event) => {
        if (!(event.target instanceof Node && list.contains(event.target))) showDrop(null);
        // Only a pointer over the box scrolls it: one over the rule list beside it scrolls that list.
        const box = scroller?.getBoundingClientRect();
        const over = box !== undefined && event.clientX >= box.left && event.clientX <= box.right;
        pointerY = over ? event.clientY : null;
        if (over && scrollFrame === null) scrollFrame = requestAnimationFrame(edgeScroll);
      },
      { signal },
    );
    document.addEventListener('drop', end, { signal });
    document.addEventListener(
      'dragleave',
      (event) => {
        if (event.relatedTarget === null) pointerY = null;
      },
      { signal },
    );
  };
  list.addEventListener('dragstart', (event) => {
    const { target, dataTransfer } = event;
    if (!(target instanceof Element) || !target.matches(`.${GRIP_CLASS}`) || dataTransfer === null) return;
    const item = items().find((each) => each.contains(target));
    if (item === undefined) return;
    dragged = item;
    item.dataset.dragged = '';
    dataTransfer.setData(LINE_DRAG_TYPE, '');
    dataTransfer.effectAllowed = 'move';
    dataTransfer.setDragImage(item, 0, 0);
    deps.carry?.(items().indexOf(item));
    scroller = scrollerOf(list);
    watch();
  });
  list.addEventListener('dragover', (event) => {
    if (dragged === null) return;
    const landed = landing(event.clientY);
    // A place the line may not land at takes no drop.
    if (landed !== null) event.preventDefault();
    showDrop(landed?.place ?? null);
  });
  list.addEventListener('drop', (event) => {
    if (dragged === null) return;
    event.preventDefault();
    const landed = landing(event.clientY);
    end();
    if (landed !== null) deps.drop(landed.from, landed.to);
  });
  list.addEventListener('dragend', end);
}
