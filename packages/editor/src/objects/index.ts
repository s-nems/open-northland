export {
  type CensusKind,
  createObjectCounts,
  type FindTarget,
  findHits,
  type ObjectCensus,
  type ObjectCounts,
} from './census.js';
export {
  type ErasedObjects,
  type EraserFilter,
  type EraserMarks,
  erasedGroups,
  eraseObjects,
  eraserMarks,
} from './erase.js';
export { placeShoal, SHOAL_FISH, type ShoalRefusal, shoalRefusal } from './fish.js';
export { type BuildingAt, type FreeNodes, freeNodes, type NodeTaker } from './free.js';
export {
  type AnimalStands,
  HERD_SIZE,
  type HerdRefusal,
  herdNodes,
  herdRefusal,
  type PlacedAnimal,
  placeAnimals,
  unitNodes,
} from './herd.js';
export {
  type LandscapeGround,
  type LandscapeKind,
  type LandscapePlacement,
  type LandscapeRefusal,
  type LandscapeRows,
  landscapeKinds,
  landscapeRefusal,
  OBJECT_CATEGORIES,
  type ObjectCategory,
  placeLandscapeObject,
} from './landscape.js';
export { brushNodes, type LatticeNode } from './nodes.js';
export {
  DENSITY,
  DENSITY_FACTORS,
  GROUND_NAMES,
  type GroundName,
  type HerdPreset,
  type LandscapePart,
  type LandscapePreset,
  type PartWord,
  PRESET_IDS,
  type PresetId,
  SCATTER_PRESETS,
  type ScatterPreset,
  type ShoalPreset,
} from './presets.js';
export {
  beginScatter,
  type Random,
  type ScatterContent,
  type ScatterOptions,
  type ScatterRefusal,
  type ScatterStroke,
  type ScatterWriteRefusal,
  type Sown,
  scatterEstimate,
  writeScatter,
} from './scatter.js';
