import { BUILDING_KIND, type ContentSet } from '@open-northland/data';
import { Building, Position, UnderConstruction } from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { heldCells } from './held-cells.js';

/** Whether `e` is a building site builders and haulers serve: a vehicle house's hidden site is crewed only
 *  by the workshop worker raising it. */
export function isServedConstructionSite(world: World, content: ContentSet, e: Entity): boolean {
  const building = world.tryGet(e, Building);
  return (
    building !== undefined &&
    world.has(e, UnderConstruction) &&
    world.has(e, Position) &&
    contentIndex(content).buildings.get(building.buildingType)?.kind !== BUILDING_KIND.vehicle
  );
}

/**
 * The served construction sites' cell index. A site never moves, and its door changes only with a
 * `Building` write, so the membership journals and the `Building` value journal name every site whose key
 * changed.
 */
export const constructionSiteCells = heldCells({
  name: 'constructionSiteCells',
  components: [UnderConstruction, Building, Position],
  inputs: { membership: [UnderConstruction, Building, Position], values: [Building] },
  holds: isServedConstructionSite,
});
