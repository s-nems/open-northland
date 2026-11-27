import { MapImportError } from '@open-northland/map-import/input';
import { messages } from '../../i18n/index.js';
import { MapStorageFullError } from '../map-source/installed.js';
import { LocalImportError } from './client.js';
import { LocalPickError } from './picker.js';

/** The text of a store with no room left, which every refusal of a map for want of space shows; null
 *  for any other failure. */
export function fullStoreText(error: unknown): string | null {
  return error instanceof MapStorageFullError ? messages().mapCatalogue.localImport.full : null;
}

export function localImportMessage(error: unknown): { text: string; full: boolean } {
  const text = messages().mapCatalogue.localImport;
  const full = fullStoreText(error);
  if (full !== null) return { text: full, full: true };
  if (error instanceof LocalImportError || error instanceof MapImportError) {
    const failure = error instanceof LocalImportError ? error.failure : error.kind;
    const lines = {
      'no-map': text.noMap,
      'decode-failed': text.decode,
      'unsupported-archive': text.unsupported,
      'too-large': text.tooLarge,
      'read-failed': text.readFailed,
      'worker-failed': text.workerFailed,
    };
    return { text: lines[failure], full: false };
  }
  return { text: error instanceof LocalPickError ? text.oneInput : text.storageFailed, full: false };
}
