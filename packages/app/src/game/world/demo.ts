import { HARVEST_ATOMIC } from '@open-northland/content/catalog/atomics';
import { GRASS } from '@open-northland/content/catalog/buildings';
import {
  BUILDING_HEADQUARTERS,
  BUILDING_JOINERY,
  GOOD_WOOD,
} from '@open-northland/content/catalog/ids/index';
import { JOB_CARRIER, JOB_COLLECTOR } from '@open-northland/content/catalog/jobs';
import type { ContentSet, TerrainMapFile } from '@open-northland/data';
import { type SceneTerrain, terrainMapToScene } from '@open-northland/render/data';
import {
  type CellTerrainMap,
  halfCellMapFromCells,
  type Simulation,
  systems,
  type TerrainMap,
} from '@open-northland/sim';
import { PRIMARY_TRIBE } from '../rules.js';
import { resolveWorldContent, type WorldContentOptions } from '../sandbox/index.js';
import { enqueuePlacements, type MapScriptWorld, newWorldSim } from './build.js';

/**
 * The demo world: a 6×1 grass strip carrying HQ, joinery, a wood gatherer, a carrier and two wood nodes.
 * It is what a checkout with no decodable map plays, over the shared sandbox content fixture.
 */

const WIDTH = 6;
const HEIGHT = 1;

/** Each strip cell's anchor node, in placement order: HQ, joinery, gatherer, carrier, tree, tree. */
const STRIP_CELLS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 10, y: 0 },
  { x: 8, y: 0 },
  { x: 0, y: 0 },
  { x: 2, y: 0 },
  { x: 4, y: 0 },
  { x: 6, y: 0 },
];

/** The strip in its authored cell shape (the render fallback projects this directly). */
function grassCells(): CellTerrainMap {
  return { width: WIDTH, height: HEIGHT, typeIds: new Array(WIDTH * HEIGHT).fill(GRASS) };
}

/**
 * The projected terrain grid of a map, or of the grass strip without one, so tests never depend on the
 * gitignored `content/`.
 */
export function terrainSceneFor(map?: TerrainMapFile): SceneTerrain {
  return terrainMapToScene(map ?? grassCells());
}

export interface DemoWorldOptions extends WorldContentOptions {
  /** Tags the demo entities to a player so they are selectable; omitted leaves them neutral. */
  readonly owner?: number;
  /** The session's custom rules, set before the strip's placements. */
  readonly customRules?: MapScriptWorld['customRules'];
}

/** The strip's content and terrain. The restore path resolves the same base without running the
 *  placements. */
export function demoWorldBase(options: DemoWorldOptions): { content: ContentSet; terrain: TerrainMap } {
  return { content: resolveWorldContent(undefined, options), terrain: halfCellMapFromCells(grassCells()) };
}

/** Build the demo simulation and run it `ticks` ticks; the returned sim sits at a tick boundary. */
export function runDemoWorld(seed: number, ticks: number, options: DemoWorldOptions = {}): Simulation {
  const { content, terrain } = demoWorldBase(options);
  const sim = newWorldSim(
    seed,
    terrain,
    content,
    options.customRules === undefined ? {} : { customRules: options.customRules },
  );
  const cellAt = (i: number): { x: number; y: number } => {
    const c = STRIP_CELLS[i];
    if (c === undefined) throw new Error(`the strip has no placement cell ${i}`);
    return c;
  };
  const own = options.owner !== undefined ? { owner: options.owner } : {};
  const house = (typeId: number) =>
    ({
      kind: 'building',
      ...systems.placingHouse(sim.content, typeId, PRIMARY_TRIBE),
      stage: 0,
      typeId,
      tribe: PRIMARY_TRIBE,
    }) as const;
  enqueuePlacements(sim, [
    { ...house(BUILDING_HEADQUARTERS), ...cellAt(0), ...own },
    { ...house(BUILDING_JOINERY), ...cellAt(1), ...own },
    { kind: 'human', jobType: JOB_COLLECTOR, tribe: PRIMARY_TRIBE, ...cellAt(2), ...own },
    { kind: 'human', jobType: JOB_CARRIER, tribe: PRIMARY_TRIBE, ...cellAt(3), ...own },
  ]);
  // Pluck-whole wood nodes: no felling counter, so the collector gathers them unit by unit.
  for (const cell of [cellAt(4), cellAt(5)]) {
    const spec = { good: GOOD_WOOD, x: cell.x, y: cell.y, remaining: 4, harvestAtomic: HARVEST_ATOMIC };
    if (systems.createResourceNode(sim.world, sim.content, spec) === null) {
      throw new Error('demo world: missing resource footprint for wood');
    }
  }
  sim.run(ticks);
  return sim;
}
