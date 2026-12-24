import {
  RANKED_SETTINGS_MAX_BYTES,
  type RankedSettingsFile,
  type Validated,
  validateRankedSettings,
} from '@open-northland/data';
import type { Log } from '../log.js';
import { parseJsonFile, WatchedFile } from '../watched-file.js';

/** Where the settings live, beside the database. */
export const RANKED_SETTINGS_NAME = 'ranked.json';

export function parseRankedSettings(bytes: Uint8Array): Validated<RankedSettingsFile> {
  return parseJsonFile(bytes, RANKED_SETTINGS_MAX_BYTES, validateRankedSettings);
}

/** The operator's settings of ranked play; without a file there is no ranked play. */
export class RankedSettingsSource extends WatchedFile<RankedSettingsFile | null> {
  constructor(path: string, log: Log) {
    super({
      path,
      log,
      maxBytes: RANKED_SETTINGS_MAX_BYTES,
      parse: parseRankedSettings,
      missing: null,
      refused: 'ranked settings refused',
    });
  }
}
