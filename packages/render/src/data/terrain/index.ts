/** The Pixi-free half of drawing the ground, so the vertex, UV, and shading math is unit-tested
 *  headlessly. */

export { type BrightnessField, makeBrightnessField, scaleColour } from './brightness.js';
export { type CellBox, growBox } from './cell-box.js';
export { appendedNames } from './dictionary.js';
export {
  type EditableElevationField,
  type ElevationField,
  elevationLiftPerUnit,
  makeElevationField,
  projectNode,
  projectTile,
  terrainLiftAt,
  terrainLiftAtNode,
} from './elevation.js';
export { composeShadingBox, composeShadingLane } from './hillshade.js';
export {
  type Barycentric,
  cellsNearNode,
  type HalfTriangle,
  halfTrianglesA,
  halfTrianglesB,
  ROAD_GROUND_PATTERN,
  roadPaintOf,
  roadTransitionsOf,
  roadVariant,
  triangleRoadNodes,
} from './road-overlay.js';
export {
  cellNode,
  type NodeXY,
  nodeCell,
  nodeLaneUV,
  nodeLift,
  TRIANGLE_A_CORNERS,
  TRIANGLE_B_CORNERS,
  triangleANodes,
  triangleBNodes,
} from './tessellation.js';
export { type CellTexture, patternSrcRect, rectTriangleUVs, texturePageKey, triangleUVs } from './uv.js';
export {
  landWaterCode,
  NO_WATER,
  paintsWater,
  SHORE_VALUES,
  WATER_CODE,
  type WaterCellFractions,
  type WaterField,
  WaterGrid,
  waterCellFractions,
  waterCode,
  waterSurfaceAt,
} from './water.js';
export { WaterClock } from './water-clock.js';
