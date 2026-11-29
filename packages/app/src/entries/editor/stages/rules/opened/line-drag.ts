/** The class of the grip a line is dragged by. */
export const GRIP_CLASS = 'editor-rule__grip';

/**
 * The drag of a line of `list` by its grip: the line shows as dragged, an insertion line shows where a
 * release drops it, and `drop` hears of the line's place among `items` and the place it lands at,
 * counted without the line itself.
 */
export function followLineDrag(
  list: HTMLElement,
  items: () => readonly HTMLElement[],
  drop: (from: number, to: number) => void,
): void {
  let dragged: HTMLElement | null = null;
  /** The place among the lines the pointer at `y` stands before: past each line's middle, one more. */
  const placeAt = (y: number): number =>
    items().filter((item) => {
      const box = item.getBoundingClientRect();
      return y > box.top + box.height / 2;
    }).length;
  const showDrop = (place: number | null): void => {
    const drawn = items();
    for (const [at, item] of drawn.entries()) {
      const edge = place === at ? 'before' : place === drawn.length && at === place - 1 ? 'after' : null;
      if (edge === null) delete item.dataset.drop;
      else item.dataset.drop = edge;
    }
  };
  const end = (): void => {
    if (dragged !== null) delete dragged.dataset.dragged;
    dragged = null;
    showDrop(null);
  };
  list.addEventListener('dragstart', (event) => {
    const { target, dataTransfer } = event;
    if (!(target instanceof Element) || !target.matches(`.${GRIP_CLASS}`) || dataTransfer === null) return;
    const item = items().find((each) => each.contains(target));
    if (item === undefined) return;
    dragged = item;
    item.dataset.dragged = '';
    dataTransfer.setData('text/plain', '');
    dataTransfer.effectAllowed = 'move';
    dataTransfer.setDragImage(item, 0, 0);
  });
  list.addEventListener('dragover', (event) => {
    if (dragged === null) return;
    event.preventDefault();
    showDrop(placeAt(event.clientY));
  });
  list.addEventListener('drop', (event) => {
    if (dragged === null) return;
    event.preventDefault();
    const from = items().indexOf(dragged);
    const place = placeAt(event.clientY);
    end();
    // The places after the line count it; the place it lands at does not.
    const to = place > from ? place - 1 : place;
    if (from >= 0 && to !== from) drop(from, to);
  });
  list.addEventListener('dragend', end);
}
