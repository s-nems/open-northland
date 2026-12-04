import type { Seat } from '@open-northland/data';
import type { PlanCard } from '@open-northland/editor/rules';
import { ConditionRef } from '@open-northland/map-format';
import { takeOff } from '../card-layer.js';
import type { FlowGrid, FlowLevel, ScrollBox, VisibleRange } from '../layout.js';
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
import { type PlanSpot, spotKey, taskKey } from './search.js';

/** How the cards stand apart from their lighting: the plan the pane holds, at the line that opened it,
 *  the spot the search stepped to, and the keys of what the search found, null while none is typed. */
export interface PlanMarks {
  readonly open: PlanSpot | null;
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
  /** Lay the band out beside `rules`, the rule columns at `level`; the grid grown to hold it. */
  place(rules: FlowGrid, level: FlowLevel): FlowGrid;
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
  /** The field of its plan the pane opens `spot` on: its task, else its row's condition; null for the
   *  plan's start. */
  pathOf(spot: PlanSpot): readonly (string | number)[] | null;
  /** The mounted card of `seat`. */
  mounted(seat: Seat): HTMLElement | undefined;
}

function current(node: HTMLElement, held: boolean): void {
  if (held) node.setAttribute('aria-current', 'true');
  else node.removeAttribute('aria-current');
}

/** The plan cards of `source` on `canvas`; `home` takes the keyboard of a card taken away. */
export function createPlanLayer(source: PlanCardSource, canvas: HTMLElement, home: HTMLElement): PlanLayer {
  let cards: readonly PlanCard[] = [];
  let bySeat = new Map<Seat, PlanCard>();
  let band: PlanBand | null = null;
  let filed: PlanLinkColumns = [];
  let level: FlowLevel = 'full';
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
    if (card === undefined || band === null) return null;
    const node = planCardView(
      source,
      card,
      place,
      band.metrics,
      level === 'compact',
      unfolded.has(place.seat),
    );
    built.set(place.seat, node);
    return node;
  }
  const dress = (seat: Seat, node: HTMLElement): void => {
    const { matched, found, open } = marks;
    const foundKey = found === null ? null : spotKey(found);
    const openKey = open?.seat === seat ? spotKey(open) : null;
    let lineFound = false;
    /** Mark `line`, keyed `key`, as the search and the pane hold it. */
    const markLine = (line: HTMLElement, key: string): void => {
      line.classList.toggle('is-dim', matched !== null && !matched.has(key));
      line.classList.toggle('is-found', key === foundKey);
      lineFound ||= key === foundKey;
      current(line, key === openKey);
    };
    for (const row of node.querySelectorAll<HTMLElement>('.editor-flow__plan-row')) {
      const ref = ConditionRef.safeParse(row.dataset.condition);
      if (!ref.success) continue;
      const key = rowKey(seat, ref.data);
      row.classList.toggle('is-lit', lit?.rows.has(key) === true);
      markLine(row, key);
    }
    for (const task of node.querySelectorAll<HTMLElement>('.editor-flow__plan-task'))
      markLine(task, taskKey(seat, Number(task.dataset.task)));
    // „+N” opens the first task it hides, as its own.
    for (const more of node.querySelectorAll<HTMLElement>('.editor-flow__plan-more'))
      current(more, taskKey(seat, Number(more.dataset.task)) === openKey);
    node.classList.toggle('is-lit', lit?.seats.has(seat) === true);
    node.classList.toggle('is-dim', matched !== null && !matched.has(String(seat)));
    // A line the card does not list, folded, behind „+N” or at the compact level, is found on its card.
    node.classList.toggle('is-found', found?.seat === seat && !lineFound);
    current(node, open?.seat === seat);
  };
  const forget = (): void => {
    built.clear();
    for (const node of mounted.values()) takeOff(node, home);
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
      level = next;
      band = planBand(rules, cards, unfolded);
      return withBand(rules, band);
    },
    file(grid) {
      filed = planLinkColumns(grid, planLinks(cards).all);
    },
    mount(grid, now) {
      const wanted = band === null || level === 'overview' ? [] : placesIn(band, now, grid.metrics.margin);
      const seats = new Set(wanted.map((place) => place.seat));
      for (const [seat, node] of mounted)
        if (!seats.has(seat)) {
          takeOff(node, home);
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
    pathOf({ seat, ref, task }) {
      if (task !== null) return ['tasks', task];
      const condition =
        ref === null ? undefined : bySeat.get(seat)?.rows.find((row) => row.ref === ref)?.condition;
      return condition === undefined || condition === null ? null : ['conditions', condition];
    },
    mounted: (seat) => mounted.get(seat),
  };
}
