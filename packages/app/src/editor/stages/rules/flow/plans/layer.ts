import type { Seat } from '@open-northland/data';
import type { PlanCard } from '@open-northland/editor/rules';
import { ConditionRef } from '@open-northland/map-format';
import type { FlowGrid, FlowZoom, ScrollBox, VisibleRange } from '../layout.js';
import type { Lit } from '../lighting.js';
import type { OverviewPlans } from '../overview.js';
import {
  type PlanBand,
  type PlanLinkColumns,
  type PlanPlace,
  placesIn,
  planBand,
  planLinkColumns,
  planLinksIn,
  withBand,
} from './band.js';
import { type PlanCardSource, planCardView } from './card.js';
import { type PlanLinks, planLinks, rowKey } from './links.js';
import { type PlanSpot, spotKey } from './search.js';

/** How the cards stand apart from their lighting: the seat whose plan the pane holds, the spot the
 *  search stepped to, and the keys of what the search found, null while none is typed. */
export interface PlanMarks {
  readonly open: Seat | null;
  readonly found: PlanSpot | null;
  readonly matched: ReadonlySet<string> | null;
}

/** The plan band of a flow view: its cards beside the rule columns, built only while scrolled into
 *  view, and the lines into their rows. */
export interface PlanLayer {
  /** Show `cards`; whether they differ from those shown. */
  show(cards: readonly PlanCard[]): boolean;
  cards(): readonly PlanCard[];
  links(): PlanLinks;
  /** Whether a plan card shows. */
  any(): boolean;
  band(): PlanBand | null;
  /** Lay the band out beside `rules`, the rule columns at `zoom`; the grid grown to hold it. */
  place(rules: FlowGrid, zoom: FlowZoom): FlowGrid;
  /** File the lines into the band over `grid`, which `place` gave. */
  file(grid: FlowGrid): void;
  /** Mount the cards `now` shows on `grid` and take away the rest; what tells one view's cards from
   *  another's. */
  mount(grid: FlowGrid, now: ScrollBox): string;
  lines(grid: FlowGrid, range: VisibleRange, now: ScrollBox): ReturnType<typeof planLinksIn>;
  /** The band as the overview draws it, `fill` giving a seat's colour and `dim` a dimmed bar's opacity. */
  overview(
    grid: FlowGrid,
    range: VisibleRange,
    now: ScrollBox,
    lit: Lit | null,
    fill: (seat: Seat) => string,
    dim: number,
  ): OverviewPlans;
  /** Light the cards and rows `lit` holds. */
  dress(lit: Lit | null): void;
  /** Mark the cards and rows as `marks` holds. */
  mark(marks: PlanMarks): void;
  /** Forget every card built, which the next `mount` builds anew. */
  forget(): void;
  /** Fold or open the rows of `seat`'s card. */
  fold(seat: Seat): void;
  /** The place in its plan's list of the condition of row `ref` of `seat`'s plan; null for none. */
  conditionOf(seat: Seat, ref: ConditionRef | null): number | null;
  /** The mounted card of `seat`. */
  mounted(seat: Seat): HTMLElement | undefined;
}

export function createPlanLayer(source: PlanCardSource, canvas: HTMLElement): PlanLayer {
  let cards: readonly PlanCard[] = [];
  let bySeat = new Map<Seat, PlanCard>();
  let band: PlanBand | null = null;
  let filed: PlanLinkColumns = [];
  let zoom: FlowZoom = 'full';
  let lit: Lit | null = null;
  let marks: PlanMarks = { open: null, found: null, matched: null };
  /** The seats whose cards list every row. */
  const unfolded = new Set<Seat>();
  const built = new Map<Seat, HTMLElement>();
  const mounted = new Map<Seat, HTMLElement>();

  function cardOf(place: PlanPlace): HTMLElement | null {
    const known = built.get(place.seat);
    if (known !== undefined) return known;
    const card = bySeat.get(place.seat);
    if (card === undefined) return null;
    const node = planCardView(source, card, place, zoom === 'compact', unfolded.has(place.seat));
    built.set(place.seat, node);
    return node;
  }
  const dress = (seat: Seat, node: HTMLElement): void => {
    const { matched, found } = marks;
    const foundKey = found === null ? null : spotKey(found);
    let rowFound = false;
    for (const row of node.querySelectorAll<HTMLElement>('[data-condition]')) {
      const ref = ConditionRef.safeParse(row.dataset.condition);
      if (!ref.success) continue;
      const key = rowKey(seat, ref.data);
      row.classList.toggle('is-lit', lit?.rows.has(key) === true);
      row.classList.toggle('is-dim', matched !== null && !matched.has(key));
      row.classList.toggle('is-found', key === foundKey);
      rowFound ||= key === foundKey;
    }
    node.classList.toggle('is-lit', lit?.seats.has(seat) === true);
    node.classList.toggle('is-dim', matched !== null && !matched.has(String(seat)));
    // A row the card does not list, folded or at the compact level, is found on its card.
    node.classList.toggle('is-found', found?.seat === seat && !rowFound);
    if (marks.open === seat) node.setAttribute('aria-current', 'true');
    else node.removeAttribute('aria-current');
  };
  const forget = (): void => {
    built.clear();
    for (const node of mounted.values()) node.remove();
    mounted.clear();
  };

  return {
    show(next) {
      if (next === cards) return false;
      cards = next;
      bySeat = new Map(next.map((card) => [card.seat, card]));
      return true;
    },
    cards: () => cards,
    links: () => planLinks(cards),
    any: () => cards.length > 0,
    band: () => band,
    place(rules, next) {
      zoom = next;
      band = planBand(rules, cards, unfolded);
      return withBand(rules, band);
    },
    file(grid) {
      filed = planLinkColumns(grid, planLinks(cards).all);
    },
    mount(grid, now) {
      const wanted = band === null || zoom === 'overview' ? [] : placesIn(band, now, grid.metrics.margin);
      const seats = new Set(wanted.map((place) => place.seat));
      for (const [seat, node] of mounted)
        if (!seats.has(seat)) {
          node.remove();
          mounted.delete(seat);
        }
      for (const place of wanted) {
        if (mounted.has(place.seat)) continue;
        const node = cardOf(place);
        if (node === null) continue;
        dress(place.seat, node);
        canvas.append(node);
        mounted.set(place.seat, node);
      }
      return [...seats].join(' ');
    },
    lines: (grid, range, now) => (band === null ? [] : planLinksIn(grid, band, filed, range, now)),
    overview(grid, range, now, shownLit, fill, dim) {
      if (band === null) return { bars: [], lines: [] };
      return {
        bars: placesIn(band, now, grid.metrics.margin).map(({ seat, rect }) => ({
          rect,
          fill: fill(seat),
          alpha: shownLit !== null && !shownLit.seats.has(seat) ? dim : 1,
        })),
        lines: planLinksIn(grid, band, filed, range, now),
      };
    },
    dress(next) {
      lit = next;
      for (const [seat, node] of mounted) dress(seat, node);
    },
    mark(next) {
      marks = next;
      for (const [seat, node] of mounted) dress(seat, node);
    },
    forget,
    fold(seat) {
      if (unfolded.has(seat)) unfolded.delete(seat);
      else unfolded.add(seat);
    },
    conditionOf(seat, ref) {
      if (ref === null) return null;
      return bySeat.get(seat)?.rows.find((row) => row.ref === ref)?.condition ?? null;
    },
    mounted: (seat) => mounted.get(seat),
  };
}
