import type { TerrainEntities, TerrainMapFile } from '@open-northland/data';
import type { SpriteSheet } from '@open-northland/render';
import type { WorldSnapshot } from '@open-northland/sim';
import { authoredBuildingSheet, rebindableBuildingSheet } from '../../../content/building-gfx/authored.js';
import type { ContentIr } from '../../../content/ir/rows.js';
import type { GoodRef } from '../../../content/settler-gfx/index.js';
import {
  type GrowingSpriteSheet,
  resolveGrowingSpriteSheet,
  resolveSpriteSheet,
} from '../../../content/sprite-sheet/index.js';
import { diag } from '../../../diag/index.js';
import { resolveAuthoredPlacements } from '../../../game/world/authored-placements.js';
import type { WorldTribes } from '../../../game/world-tribes.js';
import type { PresentationPack } from '../../../presentation/pack.js';
import { nodeBounds } from '../../picking.js';

/**
 * The sheet a world draws its people, buildings, animals and vehicles with: the presentation pack's,
 * else the original art of the tribes the world fields. `characterTribes` need settler looks only.
 */
export function loadWorldSpriteSheet(
  pack: PresentationPack | null,
  ir: ContentIr | null,
  goods: readonly GoodRef[],
  params: URLSearchParams,
  tribes?: WorldTribes,
  characterTribes?: readonly number[],
): Promise<SpriteSheet> {
  return pack !== null
    ? pack.spriteSheet(ir, goods, params)
    : resolveSpriteSheet(goods, tribes, characterTribes);
}

/** {@link loadWorldSpriteSheet} a civilization can join while it draws, for a view whose map gains
 *  peoples after it opened. A presentation pack draws its own art, so its sheet takes none. */
export async function loadGrowingWorldSpriteSheet(
  pack: PresentationPack | null,
  ir: ContentIr | null,
  goods: readonly GoodRef[],
  params: URLSearchParams,
  tribes: WorldTribes,
): Promise<GrowingSpriteSheet> {
  return pack !== null
    ? { sheet: await pack.spriteSheet(ir, goods, params), grow: async () => {} }
    : resolveGrowingSpriteSheet(goods, tribes);
}

/**
 * `sheet` with the buildings of the map's authored `entities` in the bodies the map gave them, joined by
 * anchor to the world's buildings in `snapshot`. A presentation pack draws its own buildings, so its
 * sheet stays.
 */
export function withAuthoredBuildingBodies(
  sheet: SpriteSheet,
  pack: PresentationPack | null,
  map: TerrainMapFile | null,
  entities: TerrainEntities | undefined,
  ir: ContentIr | null,
  snapshot: WorldSnapshot,
): SpriteSheet {
  if (pack !== null || map === null || entities === undefined || ir === null) return sheet;
  const { placements } = resolveAuthoredPlacements(entities, ir, nodeBounds(map));
  const authored = authoredBuildingSheet(sheet, placements, snapshot, ir);
  warnOfMissingBodies(authored.skipped);
  return authored.sheet;
}

function warnOfMissingBodies(skipped: number): void {
  if (skipped > 0) {
    diag.warn('content', 'authored building bodies unavailable - falling back', { count: skipped });
  }
}

/** A world sheet whose authored building bodies follow each world the view is given. */
export interface WorldBodySheet {
  readonly sheet: SpriteSheet;
  /** Join the bodies the map's authored `entities` give to the buildings of `snapshot`. */
  bind(entities: TerrainEntities | undefined, snapshot: WorldSnapshot): void;
}

/**
 * `sheet` for a view that draws one world of a map after another, as {@link withAuthoredBuildingBodies}
 * dresses it for one: `mapSize` is the map's size in cells.
 */
export function worldBodySheet(
  sheet: SpriteSheet,
  pack: PresentationPack | null,
  mapSize: { readonly width: number; readonly height: number },
  ir: ContentIr,
): WorldBodySheet {
  if (pack !== null) return { sheet, bind: () => undefined };
  const bodies = rebindableBuildingSheet(sheet, ir);
  return {
    sheet: bodies.sheet,
    bind(entities, snapshot) {
      const placements =
        entities === undefined ? [] : resolveAuthoredPlacements(entities, ir, nodeBounds(mapSize)).placements;
      warnOfMissingBodies(bodies.bind(placements, snapshot));
    },
  };
}
