import { type SaveGameHeader, savedOnOtherMapRules } from '@open-northland/sim';

/** A save held to its map as the game lists it now, which has changed since the save was taken. */
export class MapChangedSinceSave extends Error {
  constructor(world: string | null) {
    super(`The map of ${JSON.stringify(world)} has changed since the save`);
  }
}

/** Whether the game lists the save's map with other rules than the save was taken on, from the map's
 *  `listed` rules fingerprint; a map the game lists none of is left to the load, which says it is
 *  missing. */
export function listedMapChanged(
  header: Pick<SaveGameHeader, 'mapRulesFingerprint'>,
  listed: string | null,
): boolean {
  return listed !== null && savedOnOtherMapRules(header, listed);
}
