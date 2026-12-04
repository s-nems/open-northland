import type { Seat } from '@open-northland/data';
import type { AiTask } from '@open-northland/map-format';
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
  /** Whether `seat`'s plan card shows. */
  has(seat: Seat): boolean;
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
  /** A click on a card's line at `spot` opens its plan: the line shows as open while the pane holds the
   *  plan. The field of the plan the pane opens on, null for its start. */
  openAt(spot: PlanSpot): readonly (string | number)[] | null;
  /** The plan cards were read anew: a task line stays open only while its plan's tasks are those it
   *  was clicked on, as a task is known by its place alone; else its card does. */
  reread(): void;
}

export function createBandView(deps: BandViewDeps): BandView {
  const { layer, scrollTo } = deps;
  let marks: PlanMarks = { open: null, found: null, matched: null };
  /** The line a click opened its plan at last, and its plan's tasks then. */
  let clicked: PlanSpot | null = null;
  let clickedTasks: readonly AiTask[] | undefined;
  const mark = (next: Partial<PlanMarks>): void => {
    marks = { ...marks, ...next };
    layer.mark(marks);
  };
  /** Where `spot` stands: its row's line on a card that lists it, else its card. */
  function spotRect(spot: PlanSpot): Rect | null {
    const band = layer.band();
    const place = band?.bySeat.get(spot.seat);
    if (band === null || place === undefined) return null;
    const y =
      spot.task !== null
        ? place.taskY.get(spot.task)
        : spot.ref === null || place.listed === 0
          ? undefined
          : place.rowY.get(spot.ref);
    const { line } = band.metrics;
    return y === undefined ? place.rect : { x: place.rect.x, y: y - line / 2, w: place.rect.w, h: line };
  }
  const reveal = (spot: PlanSpot): void => {
    const rect = spotRect(spot);
    if (rect !== null) scrollTo(revealScroll(rect, deps.box()));
  };

  return {
    any: () => layer.any(),
    has: (seat) => layer.cards().some((card) => card.seat === seat),
    find: (search) => findPlans(deps.source, layer.cards(), search),
    match: (matched) => mark({ matched }),
    markFound(found) {
      mark({ found });
      if (found !== null) reveal(found);
    },
    markOpen(open, revealIt) {
      if (clicked?.seat !== open) clicked = null;
      mark({ open: open === null ? null : (clicked ?? { seat: open, ref: null, task: null }) });
      deps.opened(open);
      if (open !== null && revealIt) reveal({ seat: open, ref: null, task: null });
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
    openAt(spot) {
      clicked = spot;
      clickedTasks = deps.source.tasks(spot.seat);
      // The pane may hold the plan already, so no new open marks the line.
      if (marks.open?.seat === spot.seat) mark({ open: spot });
      return layer.pathOf(spot);
    },
    reread() {
      if (clicked === null || clicked.task === null || deps.source.tasks(clicked.seat) === clickedTasks)
        return;
      clicked = { seat: clicked.seat, ref: null, task: null };
      if (marks.open?.seat === clicked.seat) mark({ open: clicked });
    },
  };
}
