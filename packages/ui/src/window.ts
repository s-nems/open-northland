import { GLYPH } from './icons.js';
import type { Rect } from './layout/geometry.js';
import { minimapReserve } from './layout/minimap-reserve.js';
import type { ScreenSize } from './layout/nav-beam.js';
import { onPlaneResize, planeSize } from './layout/plane-size.js';
import { centralWindowBox } from './layout/regions.js';
import { WINDOW_ORNAMENTS } from './symbols.js';

export interface HudWindowSpec {
  readonly title: string;
  /** Small-caps line above the title (the selection panel's "ZAZNACZENIE"). */
  readonly kicker?: string;
  readonly subtitle?: string;
  /** Markup placed left of the title, such as a painted icon. */
  readonly art?: string;
  readonly closeLabel: string;
  /** Design px; the height follows the body. */
  readonly width: number;
  readonly compact?: boolean;
  /** No head at all: the title only names the window for assistive tech, and the close medallion sits
   *  on the frame's top-right corner, so the body starts at the top rail. */
  readonly headless?: boolean;
}

/** A framed window on the DOM plane: wood rails, knot ornaments, a head with a close medallion and a
 *  body the owner fills. Placement is the owner's: `place` takes design px. */
export interface HudWindow {
  readonly element: HTMLElement;
  readonly body: HTMLElement;
  isOpen(): boolean;
  open(): void;
  close(): void;
  /** Close as the medallion does, telling the dismiss listeners. */
  dismiss(): void;
  place(x: number, y: number): void;
  /** Runs when the close medallion closed the window, so the owner can return focus; a close the
   *  owner made itself (another window replacing this one) stays silent. */
  onDismiss(listener: () => void): void;
  dispose(): void;
}

export function createHudWindow(plane: HTMLElement, spec: HudWindowSpec): HudWindow {
  const element = document.createElement('section');
  element.className = 'on-window on-panel';
  element.hidden = true;
  element.style.width = `${spec.width}px`;
  element.setAttribute('aria-label', spec.title);
  const compact = spec.compact === true;
  const closeMarkup = `<button type="button" class="on-medallion on-window__close">${GLYPH.close}</button>`;
  const head =
    spec.headless === true
      ? closeMarkup
      : `<header class="on-window__head${compact ? ' on-window__head--compact' : ''}"><div class="on-window__heading">${spec.art ?? ''}<div>${
          spec.kicker === undefined ? '' : `<p class="on-window__kicker"></p>`
        }<h2 class="on-window__title${compact ? ' on-window__title--compact' : ''}"></h2>${
          spec.subtitle === undefined ? '' : `<p class="on-window__subtitle"></p>`
        }</div></div>${closeMarkup}</header>`;
  if (spec.headless === true) element.classList.add('on-window--headless');
  element.innerHTML = `${WINDOW_ORNAMENTS}${head}<div class="on-window__body"></div>`;
  const text = (selector: string, value: string | undefined): void => {
    const node = element.querySelector(selector);
    if (node !== null && value !== undefined) node.textContent = value;
  };
  text('.on-window__title', spec.title);
  text('.on-window__kicker', spec.kicker);
  text('.on-window__subtitle', spec.subtitle);
  const closeButton = element.querySelector('.on-window__close');
  if (!(closeButton instanceof HTMLButtonElement)) throw new Error('hud window: close button missing');
  closeButton.setAttribute('aria-label', spec.closeLabel);
  const body = element.querySelector('.on-window__body');
  if (!(body instanceof HTMLElement)) throw new Error('hud window: body missing');
  const listeners: (() => void)[] = [];
  const close = (): void => {
    element.hidden = true;
  };
  const dismiss = (): void => {
    close();
    for (const listener of listeners) listener();
  };
  closeButton.addEventListener('click', dismiss);
  plane.append(element);
  return {
    element,
    body,
    isOpen: () => !element.hidden,
    open: () => {
      element.hidden = false;
    },
    close,
    dismiss,
    place: (x, y) => {
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
    },
    onDismiss: (listener) => {
      listeners.push(listener);
    },
    dispose: () => element.remove(),
  };
}

/** A central window's design-px width: fixed, or chosen per screen and the minimap it must clear. */
export type CentralWindowWidth = number | ((screen: ScreenSize, overlay: Rect | null) => number);

export interface CentralPlacement {
  /** Centred vertically in the region, clear of nothing: a dialog rather than a tool window. */
  readonly centred?: boolean;
  /** Design px: the left edge stays where a window this wide opens, so a wider width grows to the
   *  right instead of shifting the content under the cursor; it never leaves the screen to do so. */
  readonly leftEdgeWidth?: number;
  /** Design px: a fixed height, cut to the region's, instead of following the body. */
  readonly height?: number;
  /** Design px: the window's top, above the region's, for a tall window that needs the room. */
  readonly top?: number;
}

/**
 * The one placement every central window uses, applied only when the box moved. The caller runs it
 * per frame and on open; it answers whether the window moved since the last ask, for an owner that
 * repaints against the new box. A change of the plane's size places the window from the plane's
 * observer, before the frame that resized the plane paints. A width chosen per screen is written onto
 * the element with the box.
 */
export function centralWindowPlacer(
  window: HudWindow,
  plane: HTMLElement,
  width: CentralWindowWidth,
  { centred = false, leftEdgeWidth, height, top }: CentralPlacement = {},
): () => boolean {
  let placed = '';
  /** Placed by the observer since the owner last asked. */
  let moved = false;
  const place = (): boolean => {
    if (!window.isOpen()) return false;
    const screen = planeSize(plane);
    const overlay = centred ? null : minimapReserve(plane);
    const drawn = typeof width === 'number' ? width : width(screen, overlay);
    const region = centralWindowBox(screen, 1, leftEdgeWidth ?? drawn, overlay);
    const y = top === undefined ? region.y : Math.min(region.y, top);
    const box = { x: region.x, y, maxHeight: region.maxHeight + region.y - y };
    const x = leftEdgeWidth === undefined ? box.x : Math.max(0, Math.min(box.x, screen.width - drawn));
    const key = `${drawn},${x},${box.y},${box.maxHeight}`;
    if (key === placed) return false;
    placed = key;
    if (typeof width !== 'number') window.element.style.width = `${drawn}px`;
    window.element.style.maxHeight = `${box.maxHeight}px`;
    if (height !== undefined) window.element.style.height = `${Math.min(height, box.maxHeight)}px`;
    const spare = centred ? Math.max(0, box.maxHeight - window.element.offsetHeight) : 0;
    window.place(x, box.y + Math.round(spare / 2));
    return true;
  };
  const stop = onPlaneResize(plane, () => {
    // A window taken off the plane stops listening.
    if (!window.element.isConnected) stop();
    else if (place()) moved = true;
  });
  return () => {
    const now = place() || moved;
    moved = false;
    return now;
  };
}
