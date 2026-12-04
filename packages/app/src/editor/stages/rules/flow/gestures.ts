import type { Seat } from '@open-northland/data';
import type { RuleId } from '@open-northland/map-format';
import { LEFT_BUTTON } from '../../../controls/pointer-buttons.js';
import type { ScrollOffsets } from './board-place.js';
import { cardRect, centreScroll, type FlowGrid, type FlowZoom, type ScrollBox } from './layout.js';
import { planTargetAt } from './lighting.js';
import type { PlanBand } from './plans/band.js';
import type { PlanSpot } from './plans/search.js';
import { NATURAL_SCALE } from './scale.js';
import type { OverviewSpot } from './spot.js';

export interface FlowGestureDeps {
  readonly canvas: HTMLElement;
  readonly spot: OverviewSpot;
  readonly zoom: () => FlowZoom;
  readonly grid: () => FlowGrid | null;
  readonly band: () => PlanBand | null;
  readonly box: () => ScrollBox;
  /** The rule whose card or overview bar holds `target`. */
  readonly cardAt: (target: EventTarget | null) => RuleId | undefined;
  /** Zoom the board to `scale` (`scale.ts`). */
  readonly zoomTo: (scale: number) => void;
  /** Show rule `id`'s neighbourhood alone. */
  readonly focus: (id: RuleId) => void;
  /** Open rule `id` from its card, `clicked` for a click on it. */
  readonly openCard: (id: RuleId, clicked?: boolean) => void;
  /** Open rule `id` as a click on its row in the list does. */
  readonly open: (id: RuleId) => void;
  readonly toggleFold: (seat: Seat) => void;
  /** Open a plan at the line `spot` names, or at its start for a spot on the card alone. */
  readonly openPlanAt: (spot: PlanSpot) => void;
  /** A double click on rule `id`'s card showed its neighbourhood. */
  readonly doubled: (id: RuleId) => void;
  /** Scroll the board to `offsets`. */
  readonly scrollTo: (offsets: ScrollOffsets) => void;
}

/** A press that makes a field of the pane commit as it blurs redraws the flow under the pointer, and
 *  the browser makes no click once the pressed node is gone: the release makes it on the node standing
 *  there now, which takes the keyboard as the pressed one would have. */
function replayLostClicks(canvas: HTMLElement): void {
  let pressed: Element | null = null;
  /** A click was made up for this release, so one the browser may still make is not heard twice. */
  let replayed = false;
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      pressed = event.button === LEFT_BUTTON && event.target instanceof Element ? event.target : null;
    },
    { capture: true },
  );
  canvas.addEventListener('pointerup', (event) => {
    const from = pressed;
    pressed = null;
    const at = event.target;
    if (from === null || from.isConnected || !(at instanceof Element) || event.button !== LEFT_BUTTON) return;
    const focusable = at.closest('button, [tabindex]');
    if (focusable instanceof HTMLElement || focusable instanceof SVGElement)
      focusable.focus({ preventScroll: true });
    replayed = true;
    setTimeout(() => {
      replayed = false;
    });
    const { clientX, clientY, screenX, screenY, ctrlKey, shiftKey, altKey, metaKey } = event;
    const init = { clientX, clientY, screenX, screenY, ctrlKey, shiftKey, altKey, metaKey };
    at.dispatchEvent(new MouseEvent('click', { ...init, bubbles: true, cancelable: true, detail: 1 }));
  });
  canvas.addEventListener(
    'click',
    (event) => {
      if (replayed && event.isTrusted) event.stopImmediatePropagation();
    },
    { capture: true },
  );
}

/** A click, a double click and Enter on the flow's cards, plan rows and the overview's bars. */
export function watchFlowGestures(deps: FlowGestureDeps): void {
  const { canvas, spot } = deps;
  replayLostClicks(canvas);

  /** From the overview, the rows at their natural size centred on rule `id`'s card or on `seat`'s plan
   *  card. */
  function zoomInOn(target: { readonly rule: RuleId } | { readonly seat: Seat }): void {
    deps.zoomTo(NATURAL_SCALE);
    const grid = deps.grid();
    const rect =
      'rule' in target
        ? (() => {
            const place = grid?.places.get(target.rule);
            return grid === null || place === undefined ? undefined : cardRect(grid, place);
          })()
        : deps.band()?.bySeat.get(target.seat)?.rect;
    if (rect === undefined) return;
    deps.scrollTo(centreScroll(rect, deps.box()));
  }

  /** The click a double click begins was on the overview, which zoomed in under the second. */
  let doubleFromOverview = false;
  canvas.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const zoom = deps.zoom();
    if (event.detail < 2) doubleFromOverview = zoom === 'overview';
    const fold = event.target.closest('.editor-flow__plan-fold');
    const plan = planTargetAt(event.target);
    const spotted = event.target.closest('.editor-flow__spot') === null ? null : spot.target();
    if (fold !== null && plan !== null) deps.toggleFold(plan.seat);
    else if (plan !== null)
      deps.openPlanAt(zoom === 'compact' ? { seat: plan.seat, ref: null, task: null } : plan);
    else if (spotted?.kind === 'plan') zoomInOn({ seat: spotted.seat });
    else if (spotted?.kind === 'rule') {
      deps.open(spotted.rule);
      zoomInOn({ rule: spotted.rule });
    } else {
      const id = deps.cardAt(event.target);
      // The second click of a double click is the double click's.
      if (id !== undefined && event.detail < 2) deps.openCard(id, true);
    }
  });
  canvas.addEventListener('dblclick', (event) => {
    const id = deps.cardAt(event.target);
    if (id === undefined || doubleFromOverview) return;
    deps.focus(id);
    deps.doubled(id);
  });
  canvas.addEventListener('keydown', (event) => {
    const id = deps.cardAt(event.target);
    if (event.key !== 'Enter' || id === undefined || event.defaultPrevented) return;
    // Enter does what a double click does: the rule opens and its neighbourhood shows.
    event.preventDefault();
    deps.openCard(id);
    deps.focus(id);
  });
}
