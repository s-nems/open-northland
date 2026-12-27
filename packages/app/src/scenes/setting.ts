import { TERRAIN_IMPASSABLE, TERRAIN_OPEN } from '@open-northland/content/catalog/terrain';
import {
  type CellTerrainMap,
  type Entity,
  type HalfCellNode,
  type MissionScript,
  type Simulation,
  SUCCESSFUL_IF,
  systems,
} from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import {
  assignmentPriority,
  buildingDef,
  PALISADE_WALL_GFX_INDEX,
} from '@open-northland/world/game/sandbox/index';

/** The setting several scenes share: their water, their standing walls, their first posts and where the
 *  view opens. */

/** A cell map of open ground with water on every cell `isWater` names. */
export function groundWithWater(
  width: number,
  height: number,
  isWater: (x: number, y: number) => boolean,
): CellTerrainMap {
  const typeIds = Array.from({ length: width * height }, (_, i) =>
    isWater(i % width, Math.floor(i / width)) ? TERRAIN_IMPASSABLE : TERRAIN_OPEN,
  );
  return { width, height, typeIds };
}

/** A script whose one rule opens the view on `point`. */
export function openingCamera(point: HalfCellNode): MissionScript {
  return {
    missions: [
      {
        active: true,
        visible: false,
        successfullIf: SUCCESSFUL_IF.all,
        goals: [],
        results: [{ opcode: 'SetCameraPosition', point }],
      },
    ],
  };
}

/** A finished wall piece of `owner`'s at a half-cell node, or the gate `gfxIndex` names. */
export function standPalisade(
  sim: Simulation,
  hx: number,
  hy: number,
  owner: number = HUMAN_PLAYER,
  gfxIndex: number = PALISADE_WALL_GFX_INDEX,
): Entity {
  const type = sim.terrain === undefined ? undefined : systems.palisadeType(sim.terrain, gfxIndex);
  if (type === undefined) throw new Error(`the scene's terrain has no wall record ${gfxIndex}`);
  const at = { x: hx, y: hy, tribe: PRIMARY_TRIBE, owner, underConstruction: false };
  const wall = systems.createPalisade(sim.world, type, at);
  if (wall === null) throw new Error(`no wall ${gfxIndex} fits at ${hx},${hy}`);
  return wall;
}

/** Hire `settler` into `building` from the first tick, into the posts and in the order the player's right
 *  click offers them. */
export function hire(sim: Simulation, settler: Entity, building: Entity, buildingType: number): void {
  const jobPriority = assignmentPriority(buildingDef(sim, buildingType)?.workers);
  sim.enqueueSetup({ kind: 'assignWorker', entity: settler, building, jobPriority });
}
