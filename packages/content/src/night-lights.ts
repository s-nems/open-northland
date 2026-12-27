import {
  type BodyLights,
  bodyLights,
  type NightLightLookup,
  type VehicleLanternLookup,
} from '@open-northland/render';
import { bmdAtlasBase, bobSetOf } from './ir/joins.js';
import type { ContentIr } from './ir/rows.js';
import { frameListsByFacing } from './settler-gfx/index.js';

/** `[x, y]` by facing. */
type Lanterns = ReturnType<typeof frameListsByFacing>;

/** Where a drawn body shines at night, whatever palette it wears; a body nobody marked an opening on has
 *  no entry. An absent layer is `defaultAtlas`. */
export function nightLightLookup(ir: ContentIr | null, defaultAtlas: string): NightLightLookup {
  const byBody = new Map<string, BodyLights>();
  for (const { bmd, bobId, openings } of ir?.nightLights ?? []) {
    if (openings.length > 0) byBody.set(`${bmdAtlasBase(bmd)}:${bobId}`, bodyLights(openings));
  }
  return (layer, bob) => byBody.get(`${bobSetOf(layer ?? defaultAtlas)}:${bob}`);
}

/** Where each vehicle type carries its lantern, by the facing it is drawn in: on a tribe's own body, or on the
 *  one the other tribes share. A tribe without graphics of the type draws `baseTribe`'s. */
export function vehicleLanternLookup(ir: ContentIr | null, baseTribe: number): VehicleLanternLookup {
  const shared = new Map<number, Lanterns>();
  const own = new Map<string, Lanterns>();
  for (const { vehicleType, tribes, places } of ir?.vehicleLanterns ?? []) {
    const byFacing = frameListsByFacing(places);
    if (tribes === undefined) shared.set(vehicleType, byFacing);
    for (const tribe of tribes ?? []) own.set(`${vehicleType}:${tribe}`, byFacing);
  }
  const drawn = new Set((ir?.vehicleGraphics ?? []).map((row) => `${row.vehicleType}:${row.tribe}`));
  return (vehicleType, tribe, facing) => {
    const drawnAs = drawn.has(`${vehicleType}:${tribe}`) ? tribe : baseTribe;
    return (own.get(`${vehicleType}:${drawnAs}`) ?? shared.get(vehicleType))?.[facing];
  };
}
