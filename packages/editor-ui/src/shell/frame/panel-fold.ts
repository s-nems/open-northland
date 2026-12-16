import type { Tile } from '@open-northland/world-view/picking';
import { LEFT_BUTTON } from '../../controls/pointer-buttons.js';

export interface FoldedClickDeps {
  readonly canvas: HTMLCanvasElement;
  readonly nodeAt: (clientX: number, clientY: number) => Tile | null;
  /** Whether a click of the map now may ask for the folded panel. */
  readonly watching: () => boolean;
  /** Whether the click left something selected, whose properties the panel shows. */
  readonly selected: () => boolean;
  readonly show: () => void;
}

/**
 * A left click of the map, released on the node it pressed, that leaves a selection shows the folded
 * panel with its properties. Heard after the tools, which select on the release.
 */
export function watchFoldedClick(deps: FoldedClickDeps, signal: AbortSignal): void {
  let pressed: Tile | null = null;
  deps.canvas.addEventListener(
    'pointerdown',
    (event) => {
      pressed =
        event.button === LEFT_BUTTON && deps.watching() ? deps.nodeAt(event.clientX, event.clientY) : null;
    },
    { signal },
  );
  window.addEventListener(
    'pointerup',
    (event) => {
      const from = pressed;
      pressed = null;
      if (from === null || event.button !== LEFT_BUTTON || !deps.watching()) return;
      const at = deps.nodeAt(event.clientX, event.clientY);
      if (at?.col === from.col && at.row === from.row && deps.selected()) deps.show();
    },
    { signal },
  );
}
