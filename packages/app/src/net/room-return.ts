import { formatSearch, menuSearch } from '@open-northland/platform/url-params';
import { swapToEntry } from '../launch.js';
import type { NetworkConnection } from './connection.js';

/** How long the relay may take to let a player out of a room. A design value. */
const LEAVE_WAIT_MS = 2000;

let returning: NetworkConnection | null = null;

/**
 * Leaves a game for the multiplayer screen, which shows the room the connection is in: a rematch's, or the
 * one of the match just decided. The link stays up, since dropping it would leave an open room. `teardown`
 * takes the game down once the menu is loaded and leaves the connection alone; when the menu does not load,
 * this rejects and the game keeps both.
 */
export async function returnToRoom(connection: NetworkConnection, teardown: () => void): Promise<void> {
  if (returning !== null) return;
  returning = connection;
  try {
    await swapToEntry(multiplayerSearch(), () => {
      teardown();
      connection.releaseWorld();
    });
  } catch (error) {
    returning = null;
    throw error;
  }
}

/**
 * Leaves a ranked game for the hall of its relay, its room given up. `teardown` is told whether the link
 * goes on with the multiplayer screen or ends here, as one that is down does.
 */
export async function returnToHall(
  connection: NetworkConnection,
  teardown: (link: 'keep' | 'leave') => void,
): Promise<void> {
  await leftRoom(connection);
  if (connection.connected && connection.client.room === null)
    await returnToRoom(connection, () => teardown('keep'));
  else await swapToEntry(multiplayerSearch(), () => teardown('leave'));
}

/** Leaves the connection's room and settles once the relay let the player out, or does not say so. */
async function leftRoom(connection: NetworkConnection): Promise<void> {
  const { client } = connection;
  if (!connection.connected || client.room === null) return;
  await new Promise<void>((resolve) => {
    const done = (): void => {
      clearTimeout(limit);
      unsubscribe();
      resolve();
    };
    const limit = setTimeout(done, LEAVE_WAIT_MS);
    const unsubscribe = connection.subscribe(() => {
      if (client.room === null || !connection.connected) done();
    });
    client.leaveRoom();
  });
}

const multiplayerSearch = (): string => {
  const params = new URLSearchParams(menuSearch());
  params.set('menu', 'multiplayer');
  return formatSearch(params);
};

/** The connection a game left for the multiplayer screen to go on with; null after the first call. */
export function takeRoomReturn(): NetworkConnection | null {
  const connection = returning;
  returning = null;
  return connection;
}
