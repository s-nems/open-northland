import { clamp01 } from '../../../data/math.js';
import type { DrawItem } from '../../../data/scene/index.js';
import {
  resolveVehicleDraw,
  resolveVehicleYardSiteDraw,
  type VehicleDraw,
} from '../../../data/sprites/index.js';
import type { WindSway } from '../../../data/weather/climate.js';
import { sailWind } from '../../sway/cloth-wind.js';
import { shipSway } from '../../sway/ship.js';
import type { SpriteSheet } from '../../textures/sprite-sheet.js';
import { cartDriveLook, pushCartDriveLayers } from './cart-drive.js';
import { hasLoadedFamily, layeredLayerFor, pushLayeredWithShadow } from './layered.js';
import { LayerBuffer } from './resolved-layer.js';

/** Scratch for {@link pushVehicleLayers}: the `[shadow, body]` before the swell. */
const VEHICLE_BODY = new LayerBuffer();

/**
 * Append a vehicle's `[shadow, body]`; false appends nothing. Every look names its family atlas, so an
 * unloaded one draws the placeholder, never a human frame from the shared body atlas. A ship at sea rolls,
 * heaves and fills its sail; a moored one and a fog ghost lie still. A cart its trader drives from inside
 * draws the driving figure instead (`./cart-drive.ts`).
 */
export function pushVehicleLayers(
  out: LayerBuffer,
  sheet: SpriteSheet,
  item: DrawItem,
  tick: number,
  gaitClock: number,
  seaClock: number,
  wind?: WindSway,
): boolean {
  const driven = cartDriveLook(sheet, item);
  if (driven !== undefined) return pushCartDriveLayers(out, sheet, driven, item, tick, gaitClock);
  const draw = resolveVehicleDraw(sheet.bindings.vehicle, item, tick, gaitClock);
  if (draw === null || !hasLoadedFamily(sheet, draw)) return false;
  VEHICLE_BODY.reset();
  if (!pushLayeredWithShadow(VEHICLE_BODY, sheet, 'vehicle', draw)) return false;
  const still = draw.sway === 'none' || item.ghost === true;
  const underSail = draw.sway === 'sailing';
  const sway = still ? null : shipSway(seaClock, item.x, item.y, underSail);
  const sails =
    !still && draw.indexed && draw.layer !== undefined
      ? sheet.vehiclePalette?.sailRanges?.[draw.layer]
      : undefined;
  const cloth = sails === undefined ? undefined : sailWind(sails, seaClock, item.x, item.y, underSail, wind);
  for (const layer of VEHICLE_BODY.finish()) {
    out.push(
      sway === null || layer.shadow
        ? layer
        : { ...layer, shear: sway.shear, dy: sway.dy, ...(cloth !== undefined ? { cloth } : {}) },
    );
  }
  return true;
}

/** Opacity of the whole vehicle a yard shows behind the part already built. Tuned by eye. */
const SITE_OUTLINE_ALPHA = 0.22;

/**
 * Append a vehicle yard site's vehicle, rising from the bottom with its build progress like a stage
 * without a time sheet; false when `item` is no such site. It stands in for the yard house's own stages,
 * so their stage shadows do not draw either. The whole vehicle also stands translucent behind its built
 * part, so the site shows what is being built from its first tick (our choice). A cart's outline traces
 * the whole cart; a paletted ship binds no outline-only layer, and its outline follows what draws.
 */
export function pushVehicleYardSiteLayers(out: LayerBuffer, sheet: SpriteSheet, item: DrawItem): boolean {
  const draw = vehicleYardSiteDraw(sheet, item);
  if (draw === null) return false;
  const resolved = layeredLayerFor(sheet, 'vehicle', draw);
  if (resolved === null) return false;
  if (draw.indexed !== true) out.push({ ...resolved, alpha: 0, outlineOnly: true, boundsExempt: true });
  out.push({ ...resolved, alpha: SITE_OUTLINE_ALPHA });
  out.push({ ...resolved, reveal: clamp01((item.builtPct ?? 0) / 100) });
  return true;
}

/** The vehicle `item` rises as when it is a vehicle yard site whose atlas loaded, which both its layers
 *  and its pool class go by. */
export function vehicleYardSiteDraw(sheet: SpriteSheet | undefined, item: DrawItem): VehicleDraw | null {
  if (sheet === undefined) return null;
  const building = sheet.bindings.building;
  const tribe =
    typeof building === 'object' && item.look !== undefined ? building.byLook[item.look]?.tribe : undefined;
  const draw = resolveVehicleYardSiteDraw(sheet.bindings.vehicle, item, tribe);
  return draw !== null && hasLoadedFamily(sheet, draw) ? draw : null;
}
