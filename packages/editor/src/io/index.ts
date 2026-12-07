export { type CopyStamp, copyAsEditorMap, copyLeavesOutSiege } from './copy.js';
export { growsPastCap, mapBytes, metaBytes, scopeBytes } from './document-bytes.js';
export { type MapSave, type MapSaveDeps, type SavedMap, saveMap, storedMapOf, storedTexts } from './save.js';
export { type SaveStamp, type StoredMap, saveDocuments } from './save-documents.js';
export {
  FIRST_VERSION_LABEL,
  nextVersionLabel,
  restoredIdentity,
  sameVersionLabel,
  type VersionName,
  versionName,
} from './versions.js';
