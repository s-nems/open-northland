export type { NodeBox } from '@open-northland/data';
export type { AssetFiles } from './asset-files.js';
export { type Bounds, cellBoxOf, emptyBounds, include, isEmpty, nodeBoxOf } from './bounds.js';
export { type CellShift, type ModelChange, touchesScope } from './changes.js';
export {
  defaultEditorDocument,
  EDITOR_FORMAT,
  EDITOR_FORMAT_STEPS,
  EditorDocument,
  type EditorDocumentDrop,
  type EditorFormatStep,
  FIRST_EDITOR_FORMAT,
  type IntendedMark,
  MAP_KINDS,
  RELEASED_EDITOR_FORMAT,
  RELEASED_EDITOR_FORMATS,
  type ReadEditorDocument,
  readEditorDocument,
  writeEditorDocument,
} from './editor-document.js';
export { HEAP_BYTES_PER_TEXT_CHAR, textChars } from './heap.js';
export { freeId, freeIds, freeLabel, type IdRefusal } from './ids.js';
export { type LanePatch, lanePatchOf, writeLanePatch } from './lane-patch.js';
export {
  type DocumentRef,
  type EditableMeta,
  type EditedDocument,
  editableMeta,
  type MapContent,
  type MapModel,
  type MapScopeModel,
  openMapModel,
  type ScopeDocuments,
  scopeOf,
  scopeOfDocument,
} from './map-model.js';
export type { CatalogueText } from './message.js';
export type { ModelPart } from './parts.js';
export {
  changed,
  changesOf,
  editedRefs,
  type LaneBoxes,
  type PostedChange,
  postedMap,
  type TakenBoxes,
  trackLaneBoxes,
} from './posted.js';
export {
  COLUMN_STEP,
  cellsBetween,
  edgeEnds,
  emptyRegionLanes,
  fitsSomewhere,
  forEachRegionNode,
  halfTurnedRegion,
  holdsNode,
  interiorTriangle,
  type LinePieces,
  linePieces,
  mirroredRegion,
  placedBox,
  placedCell,
  placedNode,
  placeFits,
  placeNear,
  placeOfCells,
  type Region,
  type RegionPlace,
  type RegionShape,
  ROW_SHIFT,
  ROW_STEP,
  regionNode,
  regionSteps,
  regionTriangleRank,
  regionVertex,
  shapeOfCells,
  stepsOfNode,
  TRIANGLE_CORNERS,
  VERTEX_NEIGHBOURS,
  vertexIndexAt,
} from './region.js';
export { quarterTurnedRegion } from './region-turn.js';
export {
  type CellSize,
  MAP_SIDE,
  movedCell,
  movedTerrain,
  type NodeShift,
  nodeShift,
  overlapOf,
  RESIZE_ANCHORS,
  type ReadSide,
  type ResizeAnchor,
  type ResizeFrame,
  type ResizeRequest,
  readSide,
  resizeFrame,
  type SideRefusal,
  sideRefusal,
  type TerrainLosses,
  terrainLosses,
} from './resize.js';
export { STAGES, type StageId } from './stages.js';
export { cellOfNode, standsOnLand } from './standing.js';
export { patchStrings, type StringsPatch, stringsPatchOf, type TextRecord } from './strings-patch.js';
export {
  type CellLane,
  DICTIONARY_PARTS,
  decodedGroundOf,
  decodedObjectsOf,
  decodedTerrainOf,
  type EditorTerrain,
  editorTerrainOf,
  type FishShoal,
  type GroundSets,
  IN_SET,
  NO_CHEST,
  NO_OBJECT,
  NO_OWNER,
  NO_ROAD_KIND,
  NO_ROUGHNESS_EXCEPTION,
  NO_SHADE_EXCEPTION,
  OUT_OF_SET,
  redecodedGroundOf,
  redecodedTerrainOf,
  TERRAIN_LANES,
  type TerrainChanges,
  type TerrainDictionary,
  type TerrainLane,
  type TerrainLanes,
  type TerrainNames,
} from './terrain.js';
export { type EditStep, MOST_NAMES, type TerrainEdit } from './terrain-edit.js';
export { utf8Bytes } from './utf8.js';
