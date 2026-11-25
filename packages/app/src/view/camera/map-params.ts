import type { Camera } from '@open-northland/render';
import { cameraCenteredOnTile } from './frame.js';
import { GAME_ZOOM_RANGE, type ZoomRange } from './pan-zoom.js';

/** `?zoom` pins the opening zoom for reproducible captures, within the view's `range`; otherwise the
 *  view opens at `fallback`. */
export function mapZoomParam(
  params: URLSearchParams,
  fallback: number,
  range: ZoomRange = GAME_ZOOM_RANGE,
): number {
  const zoom = Number(params.get('zoom'));
  return Number.isFinite(zoom) && zoom > 0 ? Math.min(range.max, Math.max(range.min, zoom)) : fallback;
}

/** `?center=x,y` in integer tile coords as the camera centred there; `null` when the value is absent or
 *  malformed. */
export function mapCenterParam(
  params: URLSearchParams,
  width: number,
  height: number,
  zoom: number,
): Camera | null {
  const raw = params.get('center');
  if (raw === null) return null;
  const parts = raw.split(',').map((s) => Number.parseInt(s, 10));
  const [tx, ty] = parts;
  if (parts.length !== 2 || tx === undefined || ty === undefined || Number.isNaN(tx) || Number.isNaN(ty)) {
    return null;
  }
  return cameraCenteredOnTile(tx, ty, zoom, width, height);
}
