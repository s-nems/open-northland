import type { Seat } from '@open-northland/data';
import type { Rect } from '../../../../../hud/geometry.js';
import type { ScrollOffsets } from '../board-place.js';
import { type FlowGrid, revealScroll, type ScrollBox } from '../layout.js';
import type { PlanCardSource } from './card.js';
import type { PlanLayer, PlanMarks } from './layer.js';
import { findPlans, type PlanFinds, type PlanSpot } from './search.js';

/** The plan band as the window's head and pane reach it. */
export interface FlowPlans {
  /** Whether a plan card shows. */
  any(): boolean;
  find(search: string): PlanFinds;
  /** Dim the cards and rows whose keys `found` lacks; null dims none. */
  match(found: ReadonlySet<string> | null): void;
  /** Mark `spot` as the find stepped to, scrolled into view. */
  markFound(spot: PlanSpot | null): void;
  /** Mark `seat`'s card as the plan the pane holds, scrolled into view with `reveal`. */
  markOpen(seat: Seat | null, reveal: boolean): void;
  /** Scroll the band into view at the view's right edge, the rules that reach it beside it. */
  revealBand(): void;
}

export interface BandViewDeps {
  readonly layer: PlanLayer;
  readonly source: PlanCardSource;
  readonly grid: () => FlowGrid | null;
  readonly box: () => ScrollBox;
  /** Lay the band out anew over the rule columns. */
  readonly placeBand: () => void;
  /** Build every card shown anew. */
  readonly rebuild: () => void;
  /** Run `change`, which lays the board out anew, the author's place on it kept. */
  readonly keepPlace: (change: () => void) => void;
  /** Scroll the board to `offsets`, or leave it for null. */
  readonly scrollTo: (offsets: ScrollOffsets | null) => void;
  /** The pane holds `seat`'s plan now, or no plan for null. */
  readonly opened: (seat: Seat | null) => void;
}

export interface BandView extends FlowPlans {
  /** Fold or open the rows of `seat`'s card, the keyboard kept on its fold. */
  toggleFold(seat: Seat): void;
}

export function createBandView(deps: BandViewDeps): BandView {
  const { layer, scrollTo } = deps;
  let marks: PlanMarks = { open: null, found: null, matched: null };
  const mark = (next: Partial<PlanMarks>): void => {
    marks = { ...marks, ...next };
    layer.mark(marks);
  };
  /** Where `spot` stands: its row's line on a card that lists it, else its card. */
  function spotRect(spot: PlanSpot): Rect | null {
    const band = layer.band();
    const place = band?.bySeat.get(spot.seat);
    if (band === null || place === undefined) return null;
    const y = spot.ref === null || place.listed === 0 ? undefined : place.rowY.get(spot.ref);
    const { line } = band.metrics;
    return y === undefined ? place.rect : { x: place.rect.x, y: y - line / 2, w: place.rect.w, h: line };
  }
  const reveal = (spot: PlanSpot): void => {
    const rect = spotRect(spot);
    if (rect !== null) scrollTo(revealScroll(rect, deps.box()));
  };

  return {
    any: () => layer.any(),
    find: (search) => findPlans(deps.source, layer.cards(), search),
    match: (matched) => mark({ matched }),
    markFound(found) {
      mark({ found });
      if (found !== null) reveal(found);
    },
    markOpen(open, revealIt) {
      mark({ open });
      deps.opened(open);
      if (open !== null && revealIt) reveal({ seat: open, ref: null });
    },
    revealBand() {
      const band = layer.band();
      const grid = deps.grid();
      if (band === null || grid === null) return;
      const { pad } = grid.metrics;
      const box = deps.box();
      scrollTo({ left: Math.max(0, band.rect.x + band.rect.w + pad - box.width), top: 0 });
    },
    toggleFold(seat) {
      deps.keepPlace(() => {
        layer.fold(seat);
        deps.placeBand();
        deps.rebuild();
      });
    },
  };
}
