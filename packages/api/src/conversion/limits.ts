import { DEFAULT_IMPORT_LIMITS, type ImportLimits } from '@open-northland/map-import';
import { MIB } from '../config.js';

/** The server's byte bounds stay sized to the catalogue (largest archive 20 MB unpacked, largest entry
 *  5.7 MB), below what a player's own import accepts, since it converts archives nobody here chose. */
export const CATALOGUE_IMPORT_LIMITS: ImportLimits = {
  ...DEFAULT_IMPORT_LIMITS,
  archiveBytes: 64 * MIB,
  unpackedBytes: 128 * MIB,
  entryBytes: 16 * MIB,
};
