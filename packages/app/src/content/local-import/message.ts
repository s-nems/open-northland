import { messages } from '@open-northland/i18n';
import { MapImportError } from '@open-northland/map-import/input';
import { MapStorageFullError } from '../map-source/installed.js';
import { LocalImportError } from './client.js';
import { LocalPickError } from './picker.js';
import type { LocalWorkerFailure } from './protocol.js';

/** The text of a store with no room left, which every refusal of a map for want of space shows; null
 *  for any other failure. */
export function fullStoreText(error: unknown): string | null {
  return error instanceof MapStorageFullError ? messages().mapCatalogue.localImport.full : null;
}

/** The import failure `error` names; null for a failure of another kind. */
export function importFailureOf(error: unknown): LocalWorkerFailure | null {
  if (error instanceof LocalImportError) return error.failure;
  return error instanceof MapImportError ? error.kind : null;
}

export function localImportMessage(error: unknown): { text: string; full: boolean } {
  const text = messages().mapCatalogue.localImport;
  const full = fullStoreText(error);
  if (full !== null) return { text: full, full: true };
  const failure = importFailureOf(error);
  if (failure !== null) {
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
