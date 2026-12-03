/** Public surface of the `ini/` modules: importers use this specifier. */

export type {
  BmdPaletteBinding,
  JobBaseGraphicsBinding,
  PaletteAlias,
  RawFrameAtomic,
  RawFrameGait,
  VehicleGraphicsBinding,
} from './ini/bindings/index.js';
export {
  type DrawnBobs,
  extractBobSequences,
  extractGfxAnimAtomics,
  extractGfxInHousePrograms,
  extractGfxWalkAtomics,
  extractGraphicsBindings,
  extractJobBaseGraphics,
  extractJobChangeGraphics,
  extractLandscapeDrawnBobs,
  extractLandscapeGraphics,
  extractPaletteIndex,
  extractRawFrameAtomics,
  extractRawFrameGaits,
  extractVehicleGraphicsBindings,
  paletteAliasMap,
  type RampAlias,
  rampAliasMap,
} from './ini/bindings/index.js';
export {
  type ByTribe,
  extractBuildingBobs,
  extractBuildingChimneyPoints,
  extractBuildingDoors,
  extractBuildingFlagPoints,
  extractBuildingFootprints,
  extractBuildingGraphics,
  extractBuildingHolyFirePoints,
  extractBuildingLandscapeOverlays,
  extractBuildingOverlays,
  extractBuildingSoldierFlagPoints,
  extractConstructionCosts,
  extractConstructionLayers,
  extractHouseDrawnBobs,
  extractHouseHitpoints,
  extractHouseRecordLevels,
  extractRecordFootprints,
  extractUpgradeTargets,
  gfxHouseRecords,
  type HouseRecordLevels,
  type RecordFootprint,
  upgradeChains,
  widenFootprint,
  widenRecordFootprints,
} from './ini/buildings-gfx/index.js';
export type { RuleSection } from './ini/grammar.js';
export {
  cifBytesToSections,
  cifLinesToSections,
  decodeIni,
  iniBytesToSections,
  parseIniSections,
} from './ini/grammar.js';
export { makeSource, normalizeAssetPath, type SourceRef, slug } from './ini/ir-fields.js';
export { extractMusicType } from './ini/map-music.js';
export { extractMapScript } from './ini/map-script.js';
export { extractMapTypes, type MapTypeHeader } from './ini/map-type.js';
export { extractMapInfo } from './ini/maps.js';
export { extractAnimalCalls, extractHumanVoices, extractSounds } from './ini/sounds.js';
export { extractStaticObjects, type MapStaticObjects } from './ini/static-objects.js';
export {
  decodeCifStringTable,
  decodeDisplayText,
  extractStringnNames,
  extractStringTable,
  type StringnNames,
} from './ini/string-tables.js';
export { extractPatternPointTypes, extractPatterns, extractPatternTransitions } from './ini/terrain.js';
export {
  extractAnimals,
  extractArmor,
  extractAtomicAnimations,
  extractVehicles,
  extractWeapons,
} from './ini/types/actors.js';
export { extractBuildings } from './ini/types/buildings.js';
export { extractGoods } from './ini/types/goods.js';
export {
  extractJobExperience,
  extractJobs,
  extractTribes,
} from './ini/types/jobs.js';
export {
  extractLandscape,
  extractLandscapeGfx,
  extractLandscapeGroups,
  extractTrianglePatternTypes,
} from './ini/types/landscape.js';
export { extractParticleGraphics, extractParticles } from './ini/types/particles.js';
export {
  VEHICLE_JOB_ID_OFFSET,
  VEHICLE_TYPE_CODES,
  vehicleHouseByGood,
} from './ini/vehicle-type-codes.js';
