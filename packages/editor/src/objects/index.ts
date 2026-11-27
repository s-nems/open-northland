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
  eraserNodes,
} from './erase.js';
export { placeShoal, SHOAL_FISH, type ShoalRefusal, shoalRefusal } from './fish.js';
export {
  type AnimalStands,
  HERD_SIZE,
  type HerdRefusal,
  herdNodes,
  herdRefusal,
  placeHerd,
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
export type { LatticeNode } from './nodes.js';
