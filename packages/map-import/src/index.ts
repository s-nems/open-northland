export { mapAdditionsGame } from './additions.js';
export type { ArchiveFormat } from './archives/entries.js';
export {
  detectArchiveFormat,
  type OpenOptions,
  openArchive,
  openC2m,
  openNsis,
  openRar,
  openZip,
} from './archives/open.js';
export {
  type ConvertedMap,
  type ConvertedSubMap,
  type ConvertOptions,
  type ConvertProgress,
  type ConvertStage,
  convertMapFolder,
  convertMapTree,
  type MapPosition,
  type MapProvenanceKind,
  type MapTreeConversion,
  renamedMap,
  type SkippedMap,
} from './convert.js';
export { MapImportError, type MapImportFailure } from './errors.js';
export { MAP_FILE_SUFFIXES, mapFileNames, mapFiles } from './files.js';
export { DEFAULT_ROOT_NAME } from './folder.js';
export { excludeStringTableCopies, findMapFolders, mapIdFromPath } from './folders.js';
export { HYPERTEXT_GRAPHICS_DIR, isMapTextFile, MAP_CIF_FILE, MAP_DAT_FILE } from './layout.js';
export { DEFAULT_IMPORT_LIMITS, type ImportLimits, NO_IMPORT_LIMITS } from './limits.js';
export type { MapStringTables } from './meta.js';
export {
  type MapLanguageText,
  type MapOverlayOutcome,
  type MapOverlaySource,
  type MapSourceText,
  mapSourceTextDigest,
  readMapSourceText,
  selectMapOverlay,
} from './overlays.js';
export { collectPagePictures, type EncodedPicture, type PagePictures } from './pictures.js';
export {
  type EditedLine,
  type EditedLineScript,
  liftEditedLine,
  type TokenCount,
} from './script/edited-line.js';
export { type LiftedScript, liftScript, type ScriptSource } from './script/lift.js';
export { type ScriptNames, scriptNames } from './script/names.js';
export type {
  ChangeKind,
  DropReason,
  RawLineReason,
  ScriptLiftReport,
  UnparsedReason,
} from './script/report.js';
export {
  type JoinedSubMaps,
  joinSubMaps,
  joinsSubMaps,
  type SubMapJoinRules,
  type SubMapPlace,
} from './sub-maps.js';
export { type ConversionTables, conversionTables } from './tables.js';
export { type MapDatTerrainFile, mapDatToTerrain } from './terrain/index.js';
export { liftTerrain } from './terrain/lift.js';
export { applyMapObjectEdits, sameMapObject } from './terrain/object-edits.js';
export { isMapTreePath, type MapTree, treeFromFolder } from './tree.js';
