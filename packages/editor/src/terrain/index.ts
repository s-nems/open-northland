export { blankMap, blankScope, type GroundPlan, plannedMap } from './blank-map.js';
export { BRUSH_SIZE, type Brush, type BrushShape, brushFootprint, steppedBrushSize } from './brush.js';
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
  FILL_BAND_CELLS,
  type FillRefusal,
  type FillRun,
  fillCount,
  fillRefusal,
  groundCounts,
  type SelectionFill,
  strandedUnits,
} from './fill.js';
export { type GroundRules, groundRules } from './ground-rules.js';
export {
  HEIGHT_RANGE,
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
  stretchedPlan,
  UNRECOGNISED,
} from './picture-plan.js';
export { pictureMap, pictureRelief } from './picture-relief.js';
export {
  backgroundLift,
  type RegionBackground,
  regionBackground,
  withoutBackground,
} from './region/background.js';
export {
  type ClipboardEntry,
  copiedEntry,
  createRegionClipboard,
  isResampled,
  type RegionClipboard,
  type RegionSource,
  type RegionTurn,
  turnedEntry,
  withoutKeptTurn,
} from './region/clipboard.js';
export { copyRegion } from './region/copy.js';
export {
  type FragmentMaker,
  fragmentCells,
  fragmentMap,
  fragmentRegion,
  fragmentTexts,
} from './region/fragment.js';
export {
  commitRegionEdit,
  planRegionEdit,
  type RegionEdit,
  type RegionRefusal,
  type RegionRequest,
  regionLoses,
  type SeatsLacking,
  seatsLacking,
} from './region/plan.js';
export {
  commitResize,
  losesAnything,
  planResize,
  previewResize,
  type ResizeLosses,
  type ResizePreview,
  type ResizeRefusal,
  type ResizeStrays,
} from './resize/plan.js';
export { beginRoadStroke, ROAD_WIDTH, type RoadMode, type RoadStroke, roadFootprint } from './road-stroke.js';
export { type RoughnessException, roughnessExceptionAt } from './roughness-exception.js';
export { shadeReachOfElevation, shadeReachOfGround } from './terrain-upkeep.js';
export {
  BARE_LAYER,
  LAYERS_PER_CELL,
  ruledLayer,
  ruledLayers,
  TRIANGLES,
  type TransitionRecord,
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
