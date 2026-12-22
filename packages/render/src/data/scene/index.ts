/** The pure scene-building layer: no Pixi, no canvas, no GPU. */

export { SceneItemMemo } from './build/item-memo.js';
export {
  buildSpriteScene,
  collectSpriteScene,
  IncrementalScene,
  isStaticItem,
  type LiveRefs,
  type SpriteScene,
} from './build/sprite-scene.js';
export type { ChimneyLookup, ChimneyPoint } from './chimney-smoke.js';
export {
  drawPassDepth,
  drawPassOf,
  paintsUnderSortedPass,
  rowOfDepth,
  SHADOW_DEPTH_EPS,
  SIGN_DEPTH_EPS,
  screenDepth,
} from './depth.js';
export type {
  DrawItem,
  PalisadePostDraw,
  SpriteDrawItem,
  SpriteKind,
  SpriteState,
  VehicleDrawTask,
} from './draw-item.js';
export { type HolyFireBinding, type HolyFireLookup, holyFireOverlays } from './holy-fire.js';
export type { InHouseProgramLookup } from './in-house.js';
export { palisadeLayoutOf } from './palisades/connections.js';
export { palisadeColumnShiftX } from './palisades/stagger.js';
export {
  BOW_LAUNCH_HEIGHT_PX,
  COVER_LAUNCH_HEIGHT_PX,
  PROJECTILE_ARC_PEAK_FRACTION,
  SHOT_STRIKE_HEIGHT_PX,
} from './projectiles/arc.js';
export {
  type FiringPost,
  type FiringPostLookup,
  type ShotShape,
  type ShotShapeLookup,
  shooterShotShape,
} from './projectiles/launch.js';
export {
  type ShotPath,
  type SiegeShot,
  shotGroundLift,
  shotPath,
  shotPoseAt,
} from './projectiles/shot-flight.js';
export { type RoadChanges, RoadShardTracker } from './road-shards.js';
export { indoorHouseOf, isIndoorSettler, siegeShotsOf } from './snapshot-index.js';
export {
  depositVisualLevel,
  type PersonJobOf,
  type PlayedJobOf,
  vehicleDrawTile,
} from './snapshot-readers/index.js';
export type { HouseBodyOf } from './temple-glow.js';
export {
  type SceneGround,
  type SceneRoadKinds,
  type SceneTerrain,
  terrainMapToScene,
} from './terrain-scene.js';
