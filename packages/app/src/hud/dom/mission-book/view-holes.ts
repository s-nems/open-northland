import type { MapViewTarget } from '@open-northland/render';
import type { ViewSlot } from '@open-northland/world-view/mission-book/markup';
import type { ClientRect } from '../portrait-hole.js';
import { intersect } from '../underlay-cut.js';

/** One world view the open book shows: its box and the part of it inside the page, in client px. */
export interface BookView {
  /** The view's slot in the page's flow (`data-view`). */
  readonly slot: number;
  readonly box: ClientRect;
  readonly clip: ClientRect;
  /** The box's width in design px, which sets the world's scale in it. */
  readonly designW: number;
  readonly target: MapViewTarget;
  /** Where the target lands, design px from the box's top-left. */
  readonly focusX: number;
  readonly focusY: number;
  readonly zoom: number;
  readonly soloFill?: number;
  /** A canvas the renderer copies the drawn view into this frame. */
  readonly still?: HTMLCanvasElement;
}

/**
 * The world views on the shown spread, read off the laid-out page with their visible part. A view
 * outside its page window (another spread's column) is left out. Reads the layout: it runs on a
 * layout change, never per frame.
 */
export function measureViews(
  spread: HTMLElement,
  slots: readonly ViewSlot[],
  k: number,
): readonly BookView[] {
  const views: BookView[] = [];
  for (const lens of spread.querySelectorAll<HTMLElement>('.on-book__lens')) {
    const index = Number(lens.parentElement?.dataset.view);
    const slot = slots[index];
    const win = lens.closest<HTMLElement>('.on-book__window');
    const target = slot?.icon.target ?? null;
    if (slot === undefined || target === null || win === null) continue;
    const outer = lens.getBoundingClientRect();
    const box: ClientRect = {
      left: outer.left + lens.clientLeft * k,
      top: outer.top + lens.clientTop * k,
      width: lens.clientWidth * k,
      height: lens.clientHeight * k,
    };
    const clip = intersect(box, win.getBoundingClientRect());
    if (clip === null) continue;
    const { icon, zoom } = slot;
    const designW = lens.clientWidth;
    const designH = lens.clientHeight;
    views.push({
      slot: index,
      box,
      clip,
      designW,
      target,
      // A map view centres its target; a card keeps the figure's feet where the original's did.
      focusX: icon.soloFill === undefined ? designW / 2 : icon.focusX * zoom,
      focusY: icon.soloFill === undefined ? designH / 2 + (icon.focusY - icon.h / 2) : icon.focusY * zoom,
      zoom,
      ...(icon.soloFill !== undefined ? { soloFill: icon.soloFill } : {}),
    });
  }
  return views;
}
