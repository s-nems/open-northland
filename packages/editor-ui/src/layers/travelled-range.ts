import { joinedRange, type NodeRange } from './range.js';

/** The nodes an undo or a redo changed, which come into view once it ran. */
export interface TravelledRange {
  /** A change of the model touched `range`. */
  add(range: NodeRange): void;
  /** The nodes every change of the undo or redo that just ran touched; null where it touched none. */
  take(): NodeRange | null;
}

/** An undo or redo makes all its changes at once and its stage takes them right after, so what the
 *  model changed before the page's next turn is forgotten: the author saw their own edit happen. */
export function createTravelledRange(): TravelledRange {
  let box: NodeRange | null = null;
  const forget = (): void => {
    box = null;
  };
  return {
    add(range) {
      if (box === null) queueMicrotask(forget);
      box = joinedRange(box, range);
    },
    take() {
      const taken = box;
      forget();
      return taken;
    },
  };
}
