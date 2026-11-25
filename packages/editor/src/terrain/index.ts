export { type GroundMaterial, type GroundRules, type GroundTool, groundRules } from './ground-rules.js';
export { type GroundPaint, type GroundStroke, groundStroke } from './ground-stroke.js';
export { TILING_BLOCKS } from './pattern-tile.js';
export {
  shadeReachOfElevation,
  shadeReachOfGround,
  type TerrainUpkeep,
  terrainUpkeep,
  type UpkeepOptions,
} from './terrain-upkeep.js';
export {
  BARE_LAYER,
  LAYERS_PER_CELL,
  ruledLayer,
  ruledLayers,
  type TransitionRecord,
  type TransitionRules,
  triangleKinds,
  VOID_KIND,
} from './transition-rule.js';
export { triangleRankA, triangleRankB } from './triangles.js';
