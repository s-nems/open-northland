import {
  type BodyLights,
  bodyLights,
  type NightLightLookup,
  type VehicleLanternLookup,
} from '@open-northland/render';
import { bmdAtlasBase, bobSetOf } from './ir/joins.js';
import type { ContentIr } from './ir/rows.js';
import { frameListsByFacing } from './settler-gfx/index.js';

/** Where a drawn body shines at night, whatever palette it wears; a body nobody marked an opening on has
 *  no entry. An absent layer is `defaultAtlas`. */
export function nightLightLookup(ir: ContentIr | null, defaultAtlas: string): NightLightLookup {
  const byBody = new Map<string, BodyLights>();
  for (const { bmd, bobId, openings } of ir?.nightLights ?? []) {
    if (openings.length > 0) byBody.set(`${bmdAtlasBase(bmd)}:${bobId}`, bodyLights(openings));
  }
  return (layer, bob) => byBody.get(`${bobSetOf(layer ?? defaultAtlas)}:${bob}`);
}

/** Where each vehicle type carries its lantern, by the facing it is drawn in. */
export function vehicleLanternLookup(ir: ContentIr | null): VehicleLanternLookup {
  const byType = new Map(
    (ir?.vehicleLanterns ?? []).map((row) => [row.vehicleType, frameListsByFacing(row.places)]),
  );
  return (vehicleType, facing) => byType.get(vehicleType)?.[facing];
}
