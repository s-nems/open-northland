import type { TerrainObjects } from '@open-northland/data';
import type { Command } from '@open-northland/sim';
import type { WorldSetup } from '../../game/world/index.js';
import type { ContentIr } from '../ir/rows.js';
import { playerWallRows, wallLevelHitpoints, wallStrengthScales } from './palisade-rows.js';
import { forEachPlacementOf, type PlacementLists, placementListOnce } from './placements.js';

export interface MapPalisadeSpawn {
  readonly gfxIndex: number;
  readonly hx: number;
  readonly hy: number;
  readonly placement: number;
  readonly owner: number | undefined;
  /** The authored level as hitpoints ({@link wallLevelHitpoints}). */
  readonly hitpoints: number | undefined;
}

/** Map object-name → exact source wall/gate graphics record. */
function palisadeGfxByName(ir: ContentIr): ReadonlyMap<string, number> {
  const walls = playerWallRows(ir);
  const out = new Map<string, number>();
  for (const gfx of ir.landscapeGfx ?? []) {
    if (gfx.editName !== undefined && walls.has(gfx.logicType)) out.set(gfx.editName, gfx.index);
  }
  return out;
}

const palisadeSpawns: PlacementLists<readonly MapPalisadeSpawn[]> = new WeakMap();

/** Source-order authored wall/gate placements on the map's native half-cell lattice. */
export function mapPalisadeSpawns(objects: TerrainObjects, ir: ContentIr): readonly MapPalisadeSpawn[] {
  return placementListOnce(palisadeSpawns, objects, ir, '', () => readPalisadeSpawns(objects, ir));
}

function readPalisadeSpawns(objects: TerrainObjects, ir: ContentIr): MapPalisadeSpawn[] {
  const byName = palisadeGfxByName(ir);
  const scales = wallStrengthScales(ir);
  const out: MapPalisadeSpawn[] = [];
  forEachPlacementOf(
    objects,
    (name) => byName.get(name),
    (gfxIndex, hx, hy, placement) => {
      const level = objects.levels?.[placement];
      out.push({
        gfxIndex,
        hx,
        hy,
        placement,
        owner: objects.owners?.[placement] ?? undefined,
        hitpoints: level === undefined ? undefined : wallLevelHitpoints(level, scales.get(gfxIndex) ?? 1),
      });
    },
  );
  return out;
}

/**
 * Promote authored wall/gate scenery through the setup command seam. Their exact graphics index is
 * retained; the placement-parallel source owner lane becomes the live command owner when present.
 * An absent seat's walls are not placed, yet their placements are still returned so the static
 * layer does not draw them as scenery.
 */
export function spawnMapPalisades(
  sim: WorldSetup,
  objects: TerrainObjects,
  ir: ContentIr,
  tribeForOwner: (owner: number | undefined) => number,
  absentSeats: ReadonlySet<number> = new Set(),
): readonly number[] {
  const placements: number[] = [];
  for (const spawn of mapPalisadeSpawns(objects, ir)) {
    placements.push(spawn.placement);
    if (spawn.owner !== undefined && absentSeats.has(spawn.owner)) continue;
    const command: Command = {
      kind: 'placePalisade',
      gfxIndex: spawn.gfxIndex,
      x: spawn.hx,
      y: spawn.hy,
      tribe: tribeForOwner(spawn.owner),
      ...(spawn.owner !== undefined ? { owner: spawn.owner } : {}),
      ...(spawn.hitpoints !== undefined ? { hitpoints: spawn.hitpoints } : {}),
      landscapeId: spawn.placement,
      underConstruction: false,
      force: true,
    };
    sim.enqueueSetup(command);
  }
  return placements;
}
