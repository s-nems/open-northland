import type { RuleId } from '@open-northland/map-format';
import type { Rect } from '@open-northland/ui/layout/geometry';
import type { ScrollOffsets } from './board-place.js';
import { cardRect, type FlowGrid, revealScroll, type ScrollBox } from './layout.js';

/** How long a card an edit moved or made stays flashed, in ms: an editor design value. */
export const FLASH_MS = 1200;

/** The least rect holding every one of `rects`, at least one. */
function rectAround(rects: readonly [Rect, ...Rect[]]): Rect {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.w));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

export interface CardSpotlightDeps {
  /** The scrolled view, which takes the keyboard where the card is not built. */
  readonly scroll: HTMLElement;
  readonly grid: () => FlowGrid | null;
  readonly box: () => ScrollBox;
  /** The mounted card of rule `id`. */
  readonly card: (id: RuleId) => HTMLElement | undefined;
  /** Dress the mounted cards of `ids` again. */
  readonly dress: (ids: readonly RuleId[]) => void;
  /** Scroll the board to `offsets`, or leave it for null. */
  readonly scrollTo: (offsets: ScrollOffsets | null) => void;
}

/** Bringing cards into view after an edit and flashing them. */
export interface CardSpotlight {
  /** Rule `ids[0]`'s card scrolled into view, with the rest of `ids` when all fit, and each flashed. */
  spotlight(ids: readonly RuleId[]): void;
  /** How long rule `id`'s card has flashed, in ms, or null while it does not. */
  flashing(id: RuleId): number | null;
  /** The keyboard on rule `id`'s card, while it was in the view. */
  keyboardTo(id: RuleId, wasInside: boolean): void;
}

export function createCardSpotlight(deps: CardSpotlightDeps): CardSpotlight {
  /** When each flashing card's flash began, by `performance.now()`. */
  const flashes = new Map<RuleId, number>();

  /** Flash rule `id`'s card once, built again or not. */
  function flash(id: RuleId): void {
    const start = performance.now();
    flashes.set(id, start);
    const card = deps.card(id);
    card?.classList.remove('is-flashed');
    // Read the layout, so the flash starts again on a card still flashed.
    void card?.offsetWidth;
    deps.dress([id]);
    setTimeout(() => {
      if (flashes.get(id) !== start) return;
      flashes.delete(id);
      deps.dress([id]);
    }, FLASH_MS);
  }

  return {
    spotlight(ids) {
      const placed = deps.grid();
      if (placed === null) return;
      const rects = ids.flatMap((id) => {
        const place = placed.places.get(id);
        return place === undefined ? [] : [cardRect(placed, place)];
      });
      const [first, ...rest] = rects;
      if (first === undefined) return;
      const now = deps.box();
      const all = rectAround([first, ...rest]);
      deps.scrollTo(revealScroll(all.w <= now.width && all.h <= now.height ? all : first, now));
      for (const id of ids) flash(id);
    },
    flashing(id) {
      const since = flashes.get(id);
      return since === undefined ? null : performance.now() - since;
    },
    keyboardTo(id, wasInside) {
      if (wasInside) (deps.card(id) ?? deps.scroll).focus({ preventScroll: true });
    },
  };
}
