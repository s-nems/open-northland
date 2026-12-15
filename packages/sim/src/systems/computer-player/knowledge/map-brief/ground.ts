import type { ContentSet } from '@open-northland/data';
import { landscapeEditState } from '../../../../components/landscape.js';
import type { World } from '../../../../ecs/world.js';
import { NO_COMPONENT, type NodeId, TERRAIN_FLAG, type TerrainGraph } from '../../../../nav/terrain/index.js';
import { placementBlockerGrid } from '../../../footprint/placement/blocker-grid.js';
import { resourceBlockedLayer } from '../../../footprint/resource-blocked-cache.js';
import { landscapeBlocks } from '../../../landscape/view.js';

/** The zone grid over a map: zones are `zoneNodes`-square blocks of half-cell nodes, the last row and
 *  column cut short by the map edge. */
export interface ZoneGrid {
  readonly width: number;
  readonly height: number;
  readonly zoneNodes: number;
  readonly zonesWide: number;
  readonly zonesHigh: number;
}

export function zoneGridOf(terrain: TerrainGraph, zoneNodes: number): ZoneGrid {
  return {
    width: terrain.width,
    height: terrain.height,
    zoneNodes,
    zonesWide: Math.ceil(terrain.width / zoneNodes),
    zonesHigh: Math.ceil(terrain.height / zoneNodes),
  };
}

/** The zone holding node `(hx, hy)`, which must lie on the map. */
export function zoneOfNode(grid: ZoneGrid, hx: number, hy: number): number {
  return Math.floor(hy / grid.zoneNodes) * grid.zonesWide + Math.floor(hx / grid.zoneNodes);
}

export interface GroundLayers {
  readonly land: number[];
  readonly water: number[];
  readonly free: number[];
  readonly clearable: number[];
  readonly blocked: number[];
  readonly plantable: number[];
  readonly dominantLand: number[];
  /** Walkable land nodes per land component over the whole map. */
  readonly componentNodes: ReadonlyMap<number, number>;
}

/** What stood on a buildable node at the scan. */
type GroundUse = 'free' | 'clearable' | 'blocked' | 'occupied';

/** What the ground scan reads of the terrain alone, which never changes. */
interface StaticGround {
  readonly zoneNodes: number;
  readonly land: readonly number[];
  readonly water: readonly number[];
  readonly dominantLand: readonly number[];
  readonly componentNodes: ReadonlyMap<number, number>;
  /** The buildable nodes zone by zone, zone `z` owning `[zoneStarts[z], zoneStarts[z + 1])`. */
  readonly buildable: Int32Array;
  readonly zoneStarts: Int32Array;
}

/** Per terrain graph, the scan of its static ground, as every world on the graph scans it alike. */
const staticGrounds = new WeakMap<TerrainGraph, StaticGround>();

/** The zone tallies of `terrain`'s ground: its land, water and dominant land component per zone, and
 *  its buildable nodes. A zone's dominant component is the one holding most of its walkable land, the
 *  lower label on a tie. */
function staticGroundOf(terrain: TerrainGraph, grid: ZoneGrid): StaticGround {
  const held = staticGrounds.get(terrain);
  if (held !== undefined && held.zoneNodes === grid.zoneNodes) return held;
  const zones = grid.zonesWide * grid.zonesHigh;
  const land = new Array<number>(zones).fill(0);
  const water = new Array<number>(zones).fill(0);
  const dominantLand = new Array<number>(zones).fill(NO_COMPONENT);
  const buildable: number[] = [];
  const zoneStarts = new Int32Array(zones + 1);
  const componentNodes = new Map<number, number>();
  const zoneTally = new Map<number, number>();
  const flags = terrain.flagLane();
  const waters = terrain.waterNodeLane();
  const components = terrain.componentLane();
  for (let zy = 0; zy < grid.zonesHigh; zy++) {
    for (let zx = 0; zx < grid.zonesWide; zx++) {
      const zone = zy * grid.zonesWide + zx;
      zoneTally.clear();
      zoneStarts[zone] = buildable.length;
      const maxY = Math.min(grid.height, (zy + 1) * grid.zoneNodes);
      const maxX = Math.min(grid.width, (zx + 1) * grid.zoneNodes);
      let zoneLand = 0;
      let zoneWater = 0;
      // A run of land nodes of one component is tallied once: neighbours mostly share a component.
      let runComponent = NO_COMPONENT;
      let run = 0;
      for (let y = zy * grid.zoneNodes; y < maxY; y++) {
        const end = y * grid.width + maxX;
        for (let node = y * grid.width + zx * grid.zoneNodes; node < end; node++) {
          const nodeFlags = flags[node] ?? 0;
          if ((waters[node] ?? 0) !== 0) zoneWater++;
          else if ((nodeFlags & TERRAIN_FLAG.walkable) !== 0) {
            zoneLand++;
            const component = components[node] ?? NO_COMPONENT;
            if (component !== runComponent) {
              if (run > 0) zoneTally.set(runComponent, (zoneTally.get(runComponent) ?? 0) + run);
              runComponent = component;
              run = 0;
              // Entered at its first node, so the tally keeps first-seen order.
              if (component !== NO_COMPONENT && !zoneTally.has(component)) zoneTally.set(component, 0);
            }
            if (component !== NO_COMPONENT) run++;
          }
          if ((nodeFlags & TERRAIN_FLAG.buildable) !== 0) buildable.push(node);
        }
      }
      if (run > 0) zoneTally.set(runComponent, (zoneTally.get(runComponent) ?? 0) + run);
      land[zone] = zoneLand;
      water[zone] = zoneWater;
      let dominant = NO_COMPONENT;
      let most = 0;
      for (const [component, count] of zoneTally) {
        componentNodes.set(component, (componentNodes.get(component) ?? 0) + count);
        if (count > most || (count === most && component < dominant)) {
          dominant = component;
          most = count;
        }
      }
      dominantLand[zone] = dominant;
    }
  }
  zoneStarts[zones] = buildable.length;
  const scanned: StaticGround = {
    zoneNodes: grid.zoneNodes,
    land,
    water,
    dominantLand,
    componentNodes,
    buildable: Int32Array.from(buildable),
    zoneStarts,
  };
  staticGrounds.set(terrain, scanned);
  return scanned;
}

/**
 * The per-zone ground counts. A buildable node is free with no blocker count on it, blocked under the
 * static landscape layer (the non-resource placements no player removes) or a script's closed node,
 * clearable when the resource layer accounts for every obstacle on it (trees, rocks and other
 * harvestable nodes), and occupied otherwise (buildings, walls, signposts, vehicles).
 */
export function scanGround(
  world: World,
  content: ContentSet,
  terrain: TerrainGraph,
  grid: ZoneGrid,
): GroundLayers {
  const zones = grid.zonesWide * grid.zonesHigh;
  const ground = staticGroundOf(terrain, grid);
  const free = new Array<number>(zones).fill(0);
  const clearable = new Array<number>(zones).fill(0);
  const blocked = new Array<number>(zones).fill(0);
  const plantable = new Array<number>(zones).fill(0);
  const placement = placementBlockerGrid(world, content, terrain);
  const resourceCounts = resourceBlockedLayer(world, terrain).counts;
  const landscape = landscapeBlocks(world, terrain);
  const forbidden = landscapeEditState(world).forbidden;
  const useOf = (node: NodeId): GroundUse => {
    const obstacle = placement.obstacle[node] ?? 0;
    const exclusion = placement.exclusion[node] ?? 0;
    const structure = (placement.buildingZone[node] ?? 0) + (placement.palisadeBody[node] ?? 0);
    if (obstacle + exclusion + structure === 0) return 'free';
    if ((landscape.walkCounts[node] ?? 0) > 0 || landscape.build.has(node) || forbidden.has(node)) {
      return 'blocked';
    }
    // Without a landscape build cell on the node, its exclusion count is resource build margins alone.
    return structure === 0 && obstacle === (resourceCounts[node] ?? 0) ? 'clearable' : 'occupied';
  };
  for (let zone = 0; zone < zones; zone++) {
    const end = ground.zoneStarts[zone + 1] ?? 0;
    for (let at = ground.zoneStarts[zone] ?? 0; at < end; at++) {
      const node = (ground.buildable[at] ?? 0) as NodeId;
      const use = useOf(node);
      if (use === 'free') {
        free[zone] = (free[zone] ?? 0) + 1;
        if (terrain.isPlantable(node)) plantable[zone] = (plantable[zone] ?? 0) + 1;
      } else if (use === 'clearable') clearable[zone] = (clearable[zone] ?? 0) + 1;
      else if (use === 'blocked') blocked[zone] = (blocked[zone] ?? 0) + 1;
    }
  }
  return {
    land: ground.land.slice(),
    water: ground.water.slice(),
    free,
    clearable,
    blocked,
    plantable,
    dominantLand: ground.dominantLand.slice(),
    componentNodes: new Map(ground.componentNodes),
  };
}
