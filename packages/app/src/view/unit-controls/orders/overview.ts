import type { UiCue } from '@open-northland/audio';
import { matchesMouseBinding } from '@open-northland/ui/keybindings';
import { type Tile, worldToTile } from '@open-northland/world-view/picking';
import { type PickModeController, pickPressCue } from '../pick-mode.js';
import { dockLandingOf } from '../right-click/context.js';
import type { RightClickController } from '../right-click/controller.js';
import type { UnitOrderController } from './controller.js';

/** `MouseEvent.button` of the right button. */
const RIGHT_BUTTON = 2;

/**
 * Orders named on the map overview rather than the world view: it draws the map flat and its dots are
 * coarser than any sprite, so a press there names ground and never the thing standing on it. The right
 * button sends the selection there as it does over open ground on the world view, its modifiers
 * included; an armed spot-target mode resolves at the spot.
 *
 * Named addition: the original's overview window only scrolls the view.
 */

export interface OverviewOrderDeps {
  readonly pickMode: Pick<PickModeController, 'handleOverviewPress'>;
  readonly rightClick: Pick<RightClickController, 'pressGround'>;
  /** Read at press time; the order controller is built after the pick mode it resolves through. */
  readonly orders: () => Pick<UnitOrderController, 'issueSetWorkFlag'>;
  readonly workFlagBinding: () => string | null;
  /** The GUI click: an order that commanded someone confirms, a called-off pick fails. Absent, silent. */
  readonly cue?: (cue: UiCue) => void;
}

/** True when the press became an order, so the overview must not also scroll the view to it. */
export type OverviewPress = (worldX: number, worldY: number, event: MouseEvent) => boolean;

export function createOverviewOrders(deps: OverviewOrderDeps): OverviewPress {
  const confirmIf = (ordered: boolean): void => {
    if (ordered) deps.cue?.('confirm');
  };
  return (worldX, worldY, event) => {
    // The flat inverse: the overview plots the map without the world view's terrain lift.
    const target: Tile = worldToTile(worldX, worldY);
    const pick = deps.pickMode.handleOverviewPress(
      event.button,
      target,
      event.shiftKey,
      dockLandingOf(event),
    );
    if (pick !== null) {
      const cue = pickPressCue(pick);
      if (cue !== null) deps.cue?.(cue);
      return true;
    }
    const workFlag = matchesMouseBinding(event, deps.workFlagBinding());
    if (event.button !== RIGHT_BUTTON) {
      if (workFlag) confirmIf(deps.orders().issueSetWorkFlag(target));
      return workFlag;
    }
    // The press is the overview's whether or not anyone was free to move; the click follows the order.
    confirmIf(deps.rightClick.pressGround(event, target, workFlag));
    return true;
  };
}
