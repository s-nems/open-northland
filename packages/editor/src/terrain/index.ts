export {
  type BlankMapMaker,
  type BlankScopePlace,
  blankMap,
  blankScope,
  type GroundPlan,
  plannedMap,
} from './blank-map.js';
export { BRUSH_SIZE, type Brush, type BrushShape, brushFootprint } from './brush.js';
export { type BrushStroke, type BrushTool, beginBrushStroke, type Stroke } from './brush-stroke.js';
export {
  beginShadeStroke,
  type Cell,
  type CellFix,
  type CellLook,
  cellFixAt,
  pickTransition,
  restoreAutomatic,
  restoreLook,
  SHADE_RANGE,
  sameLayers,
  type TransitionVariant,
} from './cell-fix.js';
export { groundFits } from './dictionary-room.js';
export {
  beginFill,
  type FillRefusal,
  type FillRun,
  fillCount,
  fillRefusal,
  groundCounts,
  type SelectionFill,
  strandedUnits,
} from './fill.js';
export { type GroundMaterial, type GroundRules, type GroundTool, groundRules } from './ground-rules.js';
export { type GroundPaint, type GroundStroke, groundStroke } from './ground-stroke.js';
export {
  HEIGHT_RANGE,
  NOISE_REROLL_MS,
  SMOOTH_TARGETS,
  type SmoothTarget,
  STRENGTHS,
  type Strength,
} from './height-stroke.js';
export { TILING_BLOCKS } from './pattern-tile.js';
export {
  groundPlanOf,
  PICTURE_LEGEND,
  type PictureColour,
  type PicturePixels,
  type PicturePlan,
  type PictureRefusal,
  pictureLegend,
  planPicture,
  type StrangeColour,
  UNRECOGNISED,
} from './picture-plan.js';
export { copyRegion } from './region/copy.js';
export {
  commitRegionEdit,
  planRegionEdit,
  type RegionEdit,
  type RegionLosses,
  type RegionRefusal,
  type RegionRequest,
  regionLoses,
  type SeatsLacking,
  seatsLacking,
} from './region/plan.js';
export type { PlaceLoss, ScriptLosses, SiegeLoss } from './resize/documents.js';
export {
  commitResize,
  losesAnything,
  type MapResize,
  planResize,
  previewResize,
  type ResizeLosses,
  type ResizePreview,
  type ResizeStrays,
} from './resize/plan.js';
export { beginRoadStroke, ROAD_WIDTH, type RoadMode, type RoadStroke, roadFootprint } from './road-stroke.js';
export { type RoughnessException, roughnessExceptionAt } from './roughness-exception.js';
export {
  shadeReachOfElevation,
  shadeReachOfGround,
  type TerrainUpkeep,
  terrainUpkeep,
  type UpkeepOptions,
} from './terrain-upkeep.js';
export { NO_TINT } from './tint-stroke.js';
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
export {
  commitWeather,
  DENSITY_STEP,
  WEATHER_DENSITY,
  type WeatherArea,
  withoutWeatherArea,
  withWeatherArea,
  withWeatherAreaAt,
} from './weather.js';
