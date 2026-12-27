import { errorText } from '@open-northland/client-shell/diag/error-text';
import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import { requireServedContent } from '@open-northland/content/map/loader';
import { messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import { playableMaps } from '../map-select/items.js';
import { type PreparedRoomGame, prepareRoomGame } from './creation.js';
import { openingMaps } from './map-pick.js';

/** The game a new room opens on: the map its creator last hosted, else the first one listed whose files
 *  prove playable, since the room is there to pick another. */
export async function prepareOpeningGame(params: URLSearchParams): Promise<PreparedRoomGame> {
  // What no map can do without fails once here, not for each map.
  await requireServedContent();
  const maps = await playableMaps();
  let failure: unknown = new Error(messages().network.noMaps);
  for (const mapId of openingMaps(maps, readStoredSettings().netHostedMap)) {
    try {
      return await prepareRoomGame({ kind: 'map', mapId }, params);
    } catch (error) {
      diag.warn('net', 'a new room cannot open on a map', { mapId, error: errorText(error) });
      failure = error;
    }
  }
  throw failure;
}
