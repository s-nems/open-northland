import { formatSearch, menuSearch } from '@open-northland/platform/url-params';
import { swapToEntry } from '../launch.js';
import type { NetworkConnection } from './connection.js';

let returning: NetworkConnection | null = null;

/**
 * Leaves a game for the multiplayer screen, which shows the room the connection is in: a rematch's, or the
 * one of the match just decided. The link stays up, since dropping it would leave an open room. `teardown`
 * takes the game down once the menu is loaded and leaves the connection alone; when the menu does not load,
 * this rejects and the game keeps both.
 */
export async function returnToRoom(connection: NetworkConnection, teardown: () => void): Promise<void> {
  if (returning !== null) return;
  const params = new URLSearchParams(menuSearch());
  params.set('menu', 'multiplayer');
  returning = connection;
  try {
    await swapToEntry(formatSearch(params), () => {
      teardown();
      connection.releaseWorld();
    });
  } catch (error) {
    returning = null;
    throw error;
  }
}

/** The connection a game left for the multiplayer screen to go on with; null after the first call. */
export function takeRoomReturn(): NetworkConnection | null {
  const connection = returning;
  returning = null;
  return connection;
}
