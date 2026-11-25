import type { TerrainEntities, TerrainMapFile } from '@open-northland/data';
import type { SpriteSheet } from '@open-northland/render';
import type { WorldSnapshot } from '@open-northland/sim';
import { authoredBuildingSheet } from '../../content/building-gfx/authored.js';
import type { ContentIr } from '../../content/ir/rows.js';
import type { GoodRef } from '../../content/settler-gfx/index.js';
import { resolveSpriteSheet } from '../../content/sprite-sheet/index.js';
import { diag } from '../../diag/index.js';
import { resolveAuthoredPlacements } from '../../game/world/authored-placements.js';
import type { WorldTribes } from '../../game/world-tribes.js';
import type { PresentationPack } from '../../presentation/pack.js';
import { nodeBounds } from '../picking.js';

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
  if (authored.skipped > 0) {
    diag.warn('content', 'authored building bodies unavailable - falling back', { count: authored.skipped });
  }
  return authored.sheet;
}
