import {
  RANKED_SETTINGS_MAX_BYTES,
  type RankedSettingsFile,
  type Validated,
  validateRankedSettings,
} from '@open-northland/data';
import { parseOfficialSettings } from '@open-northland/net-protocol';
import { errorMessage, type Log } from '../log.js';
import { parseJsonFile, WatchedFile } from '../watched-file.js';
import { officialSettings } from './link/official-settings.js';

/** Where the settings live, beside the database. */
export const RANKED_SETTINGS_NAME = 'ranked.json';

export function parseRankedSettings(bytes: Uint8Array): Validated<RankedSettingsFile> {
  return parseJsonFile(bytes, RANKED_SETTINGS_MAX_BYTES, readableByRelays);
}

/** The relays bound seats, nations and map ids themselves; settings one of them refuses would close ranked
 *  play without a word, so they are refused here. */
function readableByRelays(raw: unknown): Validated<RankedSettingsFile> {
  const settings = validateRankedSettings(raw);
  if (!settings.ok) return settings;
  try {
    parseOfficialSettings(officialSettings(settings.value), 'for relays');
    return settings;
  } catch (error) {
    return { ok: false, reason: errorMessage(error) };
  }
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
