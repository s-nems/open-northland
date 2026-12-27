import type { UiCue } from '@open-northland/audio';
import type { UiString } from '@open-northland/content/gui/gfx';
import {
  type ActionCommand,
  type ActionCommandId,
  type ActionOrderId,
  type ActionRingLayout,
  hitTestActionRing,
} from '../../../hud/action-ring/index.js';
import { actionLabel } from '../../../hud/action-ring/labels.js';
import type { MenuMode } from './types.js';

/**
 * The controller owns no state: every getter reads the mount's live closure, and the order and mode
 * callbacks are the mount's seams.
 */
export interface ActionRingInputContext {
  readonly uiString: UiString;
  /** The button's name beside the cursor, at a client point. */
  readonly showTip: (text: string, clientX: number, clientY: number) => void;
  readonly hideTip: () => void;
  /** Client (CSS) point to canvas px, the space the layout and every hit-test work in. */
  readonly toCanvas: (clientX: number, clientY: number) => { x: number; y: number };
  readonly getMode: () => MenuMode;
  /** True for the ring face, false for the DOM list. */
  readonly isRingVisible: () => boolean;
  readonly getLayout: () => ActionRingLayout;
  readonly getTargets: () => readonly number[];
  /** Why the ring shows `id` greyed out, or undefined while the order is offered. */
  readonly withheldReason: (id: ActionCommandId) => string | undefined;
  readonly onCommand: (id: ActionOrderId, targets: readonly number[], queued: boolean) => boolean;
  /** The GUI click of the button that opens the professions, and the one of an order. */
  readonly cue: (cue: UiCue) => void;
  readonly orderCue: (cue: UiCue) => void;
  readonly openJobWindow: () => void;
  /** Close both faces, list and ring. */
  readonly closeMenu: () => void;
}

export interface ActionRingInput {
  /** True when a client point is over a visible menu button; the input router asks before world picking. */
  claimsPointer(clientX: number, clientY: number): boolean;
  /** A left press on a ring button. */
  press(
    command: ActionCommand,
    event: Pick<MouseEvent, 'preventDefault' | 'stopPropagation' | 'shiftKey'>,
  ): void;
  /** The cursor over a ring button (its event) or off every one (null): the button's name beside it. */
  hover(command: ActionCommand | null, event: Pick<MouseEvent, 'clientX' | 'clientY'> | null): void;
}

export const createActionRingInput = (ctx: ActionRingInputContext): ActionRingInput => {
  const { toCanvas } = ctx;

  return {
    claimsPointer: (clientX, clientY) => {
      if (ctx.getMode() === 'closed' || !ctx.isRingVisible()) return false;
      const { x, y } = toCanvas(clientX, clientY);
      // Only button squares are claimed, so a click in the gap between them still reaches world picking
      // and the settler stays selectable through the open menu.
      return hitTestActionRing(ctx.getLayout(), x, y) !== null;
    },
    press(command, event): void {
      if (ctx.getMode() !== 'menu' || !ctx.isRingVisible()) return;
      // The press is the ring's, never the world's or the panel's under it.
      event.preventDefault();
      event.stopPropagation();
      // A greyed-out order sends nothing and leaves the ring open; its tip says why.
      if (ctx.withheldReason(command.id) !== undefined) {
        ctx.cue('fail');
        return;
      }
      if (command.id === 'changeProfession') {
        ctx.cue('confirm');
        ctx.openJobWindow();
        return;
      }
      // The targets are read before closing: closing is what ends the session they belong to.
      const targets = ctx.getTargets();
      ctx.closeMenu();
      ctx.orderCue(ctx.onCommand(command.id, targets, event.shiftKey) === false ? 'fail' : 'confirm');
    },
    hover(command, event): void {
      if (command === null || event === null || ctx.getMode() === 'closed') {
        ctx.hideTip();
        return;
      }
      const label = actionLabel(command.id, ctx.uiString);
      const reason = ctx.withheldReason(command.id);
      ctx.showTip(reason === undefined ? label : `${label} - ${reason}`, event.clientX, event.clientY);
    },
  };
};
