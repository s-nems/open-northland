import { homeQualityView, type WorldSnapshot } from '@open-northland/sim';
import { ONE } from '../projection/index.js';
import { readNumField } from '../snapshot/index.js';
import type { InHouseOverlay } from './in-house.js';
import { type BuildingArtOf, readBuildingArt } from './snapshot-readers/index.js';
import { readTempleBlessing } from './temple-glow.js';

export interface HolyFireBinding {
  readonly name: string;
  readonly points: readonly { readonly x: number; readonly y: number }[];
  /** The fire of a prayer site: it burns from the day the building stands, with no oil delivered to it,
   *  a temple's only while it blesses. */
  readonly perpetual: boolean;
}

/** Source-authored holy-fire points for one tribe, building type, and zero-based home level, of the house
 *  record a building stands as when it names one. */
export type HolyFireLookup = (
  tribe: number,
  buildingType: number,
  level: number,
  entity?: number,
  record?: string,
) => HolyFireBinding | undefined;

/** The looping flames a visible finished home or prayer site stages this frame. A home's fire needs oil
 * already delivered; a temple's burns while it blesses, and the headquarters' always. */
export function holyFireOverlays(
  snapshot: WorldSnapshot,
  building: number,
  components: Readonly<Record<string, unknown>>,
  lookup: HolyFireLookup | undefined,
  buildingArt: BuildingArtOf | undefined,
): InHouseOverlay[] {
  if (lookup === undefined || 'UnderConstruction' in components) return [];
  const buildingType = readNumField(components, 'Building', 'buildingType');
  const art = readBuildingArt(components, buildingArt);
  const level = readNumField(components, 'Building', 'level');
  const built = readNumField(components, 'Building', 'built');
  const player = readNumField(components, 'Owner', 'player');
  if (
    buildingType === undefined ||
    art === undefined ||
    level === undefined ||
    built === undefined ||
    built < ONE ||
    player === undefined
  ) {
    return [];
  }
  const binding = lookup(art.tribe, buildingType, level, building, art.record);
  if (binding === undefined || binding.points.length === 0) return [];
  if (
    binding.perpetual
      ? readTempleBlessing(components) === false
      : (homeQualityView(snapshot, building)?.piety ?? 0) <= 0
  )
    return [];
  return binding.points.map((point) => ({ name: binding.name, dx: point.x, dy: point.y }));
}
