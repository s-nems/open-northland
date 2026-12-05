import { type BuildingFootprint, footprintCellMaxAbsDx, type MapAiTask } from '@open-northland/data';
import { Building, type MapAiTaskRecord, playerPlacementTribes } from '../../components/index.js';
import type { PlayerCommand } from '../../core/commands/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { World } from '../../ecs/world.js';
import { type HalfCellNode, nodeManhattan } from '../../nav/halfcell.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import { spotAcceptor } from '../ai-shared/building-spot.js';
import { enemyFire } from '../ai-shared/military/defence/threat.js';
import { anchorNodeOf, firstRingNode } from '../ai-shared/node-geometry.js';
import { ownedBuildings } from '../ai-shared/seat-roster.js';
import type { SystemContext } from '../context.js';
import { houseBuildEnabled } from '../progression/availability.js';
import { houseLookOf, placingHouse } from '../readviews/index.js';
import { type BuildArea, insideBuildArea, lineOf } from './rebuild.js';

type BuildHouse = Extract<MapAiTask, { kind: 'buildHouse' }>;

/** How far from its area's centre a build task looks for a spot, in map points (authored, a cost bound:
 *  a search walks at most the nodes of a ring this wide). */
const BUILD_SEARCH_RADIUS_POINTS = 40;

/** The author picked the area, so a site under a rival's tower is ordered as any other. */
const NO_FIRE = enemyFire([]);

/**
 * The sites the seat's holding `buildHouse` tasks order: for each, as many as its count lacks of
 * buildings of its house type's upgrade line the seat owns, standing or going up, anchored inside its
 * area. A site goes on the free spot nearest the area's centre within
 * {@link BUILD_SEARCH_RADIUS_POINTS}, by the seat's own placement rule (its reach, the ground, a rival's
 * fighters on contested ground), each kept clear of the ones ordered before it, and is built and paid
 * for by the seat's builders as any of its sites. A site stands as the look the seat's first nation builds
 * the type as. A task waits while its house type is not one the seat may build, has no construction cost,
 * the seat declares no nation or that nation builds no look of the type, and while no spot fits. A
 * remembered building of the line anchored inside the area is the task's to keep: the seat's rebuild
 * pass leaves it (`keptByBuildTask`), so the two never raise the line there twice. Costs the
 * seat's buildings per holding task, and one spot search per task short of its count.
 */
export function buildOrders(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  seat: number,
  defs: readonly MapAiTask[],
  records: readonly MapAiTaskRecord[],
): PlayerCommand[] {
  const commands: PlayerCommand[] = [];
  defs.forEach((def, i) => {
    if (def.kind === 'buildHouse' && (records[i]?.priority ?? 0) !== 0)
      commands.push(...orderedSites(world, ctx, terrain, seat, def));
  });
  return commands;
}

function orderedSites(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  seat: number,
  def: BuildHouse,
): PlayerCommand[] {
  const index = contentIndex(ctx.content);
  const type = index.buildings.get(def.houseType);
  // The computer player's own nation for its builds: the first it declares.
  const tribe = playerPlacementTribes(world, seat)?.[0];
  if (type === undefined || tribe === undefined || type.construction.length === 0) return [];
  const house = placingHouse(ctx.content, def.houseType, tribe);
  const look = houseLookOf(ctx.content, house);
  if (look === undefined || !houseBuildEnabled(world, ctx, seat, look.nation, def.houseType)) return [];
  const centre = { hx: def.x, hy: def.y };
  const line = lineOf(index, def.houseType);
  const area: BuildArea = { line, hx: def.x, hy: def.y, range: def.range };
  const inside = (at: HalfCellNode): boolean => insideBuildArea(area, at);
  let standing = 0;
  for (const e of ownedBuildings(world, seat)) {
    if (lineOf(index, world.get(e, Building).buildingType) !== line) continue;
    const at = anchorNodeOf(world, e);
    if (at !== null && inside(at)) standing++;
  }
  if (standing >= def.count) return [];
  const radius = Math.min(def.range, BUILD_SEARCH_RADIUS_POINTS);
  const accept = spotAcceptor(world, ctx, terrain, seat, house).around(NO_FIRE, centre, radius);
  const spacing = siteSpacing(look.footprint);
  const ordered: HalfCellNode[] = [];
  const commands: PlayerCommand[] = [];
  for (let n = standing; n < def.count; n++) {
    const spot = firstRingNode(def.x, def.y, radius, (hx, hy) => {
      const at = { hx, hy };
      return inside(at) && ordered.every((site) => nodeManhattan(site, at) > spacing) && accept(hx, hy);
    });
    if (spot === null) break;
    ordered.push(spot);
    commands.push({
      kind: 'placeBuilding',
      look: look.id,
      x: spot.hx,
      y: spot.hy,
      owner: seat,
      underConstruction: true,
    });
  }
  return commands;
}

/** How far apart two sites of one search stand, in Manhattan nodes: twice the farthest the look's zone
 *  reaches from its anchor, so the bodies of two sites ordered together never meet. */
function siteSpacing(footprint: BuildingFootprint | undefined): number {
  let span = 0;
  for (const cell of [...(footprint?.reserved ?? []), ...(footprint?.blocked ?? [])])
    span = Math.max(span, footprintCellMaxAbsDx(cell) + Math.abs(cell.dy));
  return 2 * span;
}
