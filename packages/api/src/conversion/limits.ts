import { DEFAULT_IMPORT_LIMITS, type ImportLimits } from '@open-northland/map-import';
import { MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';
import { MIB } from '../config.js';

/** The server's byte bounds for an original map's archive stay sized to the catalogue (largest archive
 *  20 MB unpacked, largest entry 5.7 MB), below what a player's own import accepts, since it converts
 *  archives nobody here chose. An editor map's zip is read under its own format's bounds instead. */
export const CATALOGUE_IMPORT_LIMITS: ImportLimits = {
  ...DEFAULT_IMPORT_LIMITS,
  archiveBytes: 64 * MIB,
  unpackedBytes: 128 * MIB,
  entryBytes: 16 * MIB,
};

/** The largest file a catalogue download takes. Whether it is an editor map's zip or an original
 *  archive shows only in its bytes, so the download allows the larger bound and the conversion holds
 *  an original archive to `CATALOGUE_IMPORT_LIMITS` before it unpacks. */
export const MAX_CATALOGUE_DOWNLOAD_BYTES = Math.max(CATALOGUE_IMPORT_LIMITS.archiveBytes, MAX_MAP_ZIP_BYTES);
