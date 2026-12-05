/**
 * The `place*` helpers build nodes directly in `sim.world`, the sanctioned exception for scene setup
 * before tick 0, where the command log is empty. A mid-run placement must go through the command seam
 * (`placeBuilding`, `spawnSettler`, `resourceCommand`) instead, to stay replay-faithful.
 */
export { spawnAnimalHerdDirect } from './animals.js';
export {
  buildingDef,
  buildingDoorNode,
  placeBuiltSandboxBuilding,
  placeBuiltSandboxBuildingAtNode,
  placeSandboxBuilding,
  placeSandboxSite,
  spawnWorkersAtDoor,
  staffableCrewFor,
  staffBuildingFully,
} from './buildings.js';
export { gatherMasteryExperience } from './mastery.js';
export {
  BUSH_FRUITS_GFX,
  dropSandboxGood,
  GATHERER_WORK_RADIUS,
  placeFlag,
  placeResourceNode,
  placeSandboxBerryBush,
  resourceCommand,
  resourceSpecFor,
  spawnBoundGatherer,
} from './resources.js';
export {
  ARMED,
  armedSoldierFields,
  CIVILIAN,
  type CivilianSpawn,
  heldWeapon,
  isPlayedAs,
  keptWeapon,
  monsterFields,
  playedJobAs,
  type SandboxPerson,
  type SoldierSpawn,
  soldierWith,
  spawnFieldsOf,
  spawnIdleSettler,
  spawnSandboxSettler,
  spawnSandboxSettlerDirect,
  spawnSettlerAtNode,
  spawnSettlerDirect,
} from './settlers.js';
export { spawnVehicleDirect } from './vehicles.js';
