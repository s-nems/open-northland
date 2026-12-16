import type { Rect } from './geometry.js';
import { navBeamRect, type ScreenSize } from './nav-beam.js';

/**
 * The frozen HUD regions in design px, resolved to screen px at a HUD scale.
 */

/** The selection panel column in HUD design px. */
export const SELECTION_PANEL_W = 318;

export const NOTICE_COLUMN = { left: 10, top: 18, width: 173 } as const;
/** The top-right bar's height: the `.on-panel` 1 px border and the `.on-bar` 6 px padding around its
 *  tallest child, the 34 px menu medallion. */
export const TOP_BAR_HEIGHT = 48;
/** Goal slip geometry in HUD design px. */
export const GOAL_SLIP = { width: 264, right: 14 } as const;
/** Top of the central window region, under the top bar. */
export const WINDOW_REGION_TOP = 96;
/** Breathing room between the central region's floor and the navigation beam. */
const REGION_GAP = 8;
/** Room a film window's first place keeps from the HUD parts and the screen's centre around it. */
const FILM_ROOM_MARGIN = 16;

/** The region a central window opens in: the screen's width, from under the top bar down to the
 *  navigation beam. */
export function centralRegion(screen: ScreenSize, scale: number): Rect {
  const top = WINDOW_REGION_TOP * scale;
  const bottom = navBeamRect(screen, scale).y - REGION_GAP * scale;
  return { x: 0, y: top, w: screen.width, h: Math.max(0, bottom - top) };
}

/** Where a central window `width` screen px wide opens: on the screen's vertical axis, the beam's,
 *  at the region's top. */
export function centralWindowOrigin(
  screen: ScreenSize,
  scale: number,
  width: number,
): { readonly x: number; readonly y: number } {
  const region = centralRegion(screen, scale);
  return { x: Math.round(Math.max(0, (screen.width - width) / 2)), y: Math.round(region.y) };
}

/**
 * Where a central window `width` design px wide opens and how tall it may grow: on the screen's
 * vertical axis, at the region's top, its foot above the navigation beam. A window whose span would
 * cross `overlay` (the minimap) slides right until it clears it, because the DOM plane takes every
 * press inside whatever it covers and the corner below is the minimap's; it never leaves the screen
 * to do so.
 */
export function centralWindowBox(
  screen: ScreenSize,
  scale: number,
  width: number,
  overlay: Rect | null,
): { readonly x: number; readonly y: number; readonly maxHeight: number } {
  const region = centralRegion(screen, scale);
  const floor = region.y + region.h;
  const drawn = width * scale;
  const centred = centralWindowOrigin(screen, scale, drawn).x;
  const clear =
    overlay !== null && overlay.y < floor ? Math.max(centred, Math.ceil(overlay.x + overlay.w)) : centred;
  const y = Math.round(region.y);
  return {
    x: Math.round(Math.min(clear, Math.max(0, screen.width - drawn))),
    y,
    maxHeight: Math.max(0, floor - y),
  };
}

/** The widest 16:9 picture a room holds, which ranks the rooms a film window may open in. */
const FILM_SHAPE = 16 / 9;
const pictureWidthIn = (room: Rect): number => Math.min(room.w, room.h * FILM_SHAPE);

/**
 * Where a film window that plays on beside the game first stands, in design px: under the central
 * region's top and above the navigation beam, beside the screen's centre, where the fight usually is.
 * Left of it the room ends at the notice column and above `minimap`, the minimap's footprint where it
 * stands; right of it at the goal slip. Of the two, the one that holds the larger picture.
 */
export function filmWindowRoom(screen: ScreenSize, minimap: Rect | null): Rect {
  const centre = screen.width / 2;
  const beamFloor = navBeamRect(screen, 1).y - FILM_ROOM_MARGIN;
  const room = (x: number, right: number, floor: number): Rect => ({
    x,
    y: WINDOW_REGION_TOP,
    w: Math.max(0, right - x),
    h: Math.max(0, floor - WINDOW_REGION_TOP),
  });
  const leftX = NOTICE_COLUMN.left + NOTICE_COLUMN.width + FILM_ROOM_MARGIN;
  const leftRight = centre - FILM_ROOM_MARGIN;
  const overMinimap = minimap !== null && minimap.x < leftRight && minimap.x + minimap.w > leftX;
  const left = room(
    leftX,
    leftRight,
    overMinimap ? Math.min(beamFloor, minimap.y - FILM_ROOM_MARGIN) : beamFloor,
  );
  const right = room(
    centre + FILM_ROOM_MARGIN,
    screen.width - GOAL_SLIP.right - GOAL_SLIP.width - FILM_ROOM_MARGIN,
    beamFloor,
  );
  return pictureWidthIn(right) > pictureWidthIn(left) ? right : left;
}
