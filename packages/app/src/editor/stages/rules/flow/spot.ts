import type { Seat } from '@open-northland/data';
import type { RuleId } from '@open-northland/map-format';
import { button, setTip } from '../../../../hud/dom/parts/dom.js';
import type { Rect } from '../../../../hud/geometry.js';
import { cardRect, type FlowGrid, placeAt } from './layout.js';
import type { PlanBand } from './plans/band.js';

/** What the overview's spot stands on: a rule's bar or a seat's plan bar. */
export type SpotTarget =
  | { readonly kind: 'rule'; readonly rule: RuleId }
  | { readonly kind: 'plan'; readonly seat: Seat };

/** The overview's bar under the pointer, a button over it that carries its tip and takes its presses. */
export interface OverviewSpot {
  readonly element: HTMLButtonElement;
  target(): SpotTarget | null;
  /** Move onto the bar under the pointer of `event`, or hide off every bar; the bar it stands on now. */
  follow(event: PointerEvent, grid: FlowGrid, band: PlanBand | null): SpotTarget | null;
  hide(): void;
}

const sameTarget = (a: SpotTarget | null, b: SpotTarget): boolean =>
  a !== null &&
  (a.kind === 'rule' ? b.kind === 'rule' && a.rule === b.rule : b.kind === 'plan' && a.seat === b.seat);

export function createOverviewSpot(scroll: HTMLElement, name: (target: SpotTarget) => string): OverviewSpot {
  const spot = button('editor-flow__spot');
  spot.tabIndex = -1;
  spot.hidden = true;
  let current: SpotTarget | null = null;

  /** The bar under grid point (`x`, `y`) and the room it takes, its rule's row gap under it included. */
  function barAt(
    grid: FlowGrid,
    band: PlanBand | null,
    x: number,
    y: number,
  ): { readonly target: SpotTarget; readonly rect: Rect } | null {
    const place = placeAt(grid, x, y);
    const rule = place === null ? undefined : grid.columns[place.column]?.rules[place.row];
    if (place !== null && rule !== undefined) {
      const bar = cardRect(grid, place);
      return { target: { kind: 'rule', rule }, rect: { ...bar, h: bar.h + grid.metrics.rowGap } };
    }
    const plan = band?.places.find(
      ({ rect }) => x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h,
    );
    return plan === undefined ? null : { target: { kind: 'plan', seat: plan.seat }, rect: plan.rect };
  }

  const hide = (): void => {
    spot.hidden = true;
    current = null;
  };
  return {
    element: spot,
    target: () => current,
    follow(event, grid, band) {
      const rect = scroll.getBoundingClientRect();
      const scale = rect.width / scroll.offsetWidth || 1;
      const x = (event.clientX - rect.left) / scale + scroll.scrollLeft;
      const y = (event.clientY - rect.top) / scale + scroll.scrollTop;
      const found = barAt(grid, band, x, y);
      if (found === null) {
        hide();
        return null;
      }
      if (!sameTarget(current, found.target) || spot.hidden) {
        current = found.target;
        if (found.target.kind === 'rule') spot.dataset.rule = found.target.rule;
        else delete spot.dataset.rule;
        spot.style.left = `${found.rect.x}px`;
        spot.style.top = `${found.rect.y}px`;
        spot.style.width = `${found.rect.w}px`;
        spot.style.height = `${found.rect.h}px`;
        const label = name(found.target);
        setTip(spot, label);
        spot.setAttribute('aria-label', label);
        spot.hidden = false;
      }
      return current;
    },
    hide,
  };
}
