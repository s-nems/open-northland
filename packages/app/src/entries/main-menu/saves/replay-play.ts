import { targetSearch } from '@open-northland/client-shell/target-search';
import { loadMapSources } from '@open-northland/content/map-source/index';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { CLIENT_BUILD, GAME_VERSION } from '@open-northland/platform/build-version';
import type { ReplayBuild, ReplayDocument } from '@open-northland/world/session/save-files/replay';

/** What it takes to play a replay on the map entry, wherever its bytes came from. */

export const THIS_BUILD: ReplayBuild = {
  irVersion: IR_VERSION,
  clientBuild: CLIENT_BUILD,
  gameVersion: GAME_VERSION,
};

/** Whether the game holds no map the replay plays on: its author may have removed it since, and a member
 *  of a network room never installs the map the room sent. A shipped list that did not load settles
 *  nothing: the boot finds out then. */
export async function lacksReplayMap({ descriptor }: Pick<ReplayDocument, 'descriptor'>): Promise<boolean> {
  const { world } = descriptor;
  if (world.kind !== 'map') return false;
  const sources = await loadMapSources();
  const shippedListed = sources.some(({ catalog, local }) => catalog === undefined && local === undefined);
  const wanted = world.mapId.toLowerCase();
  return shippedListed && !sources.some(({ entry }) => entry.id.toLowerCase() === wanted);
}

/** The launch search of the entry that takes a staged replay of `mapId`; empty for one without a map. It leads
 *  back to `screen` of the menu, or to its first. */
export function replaySearch(mapId: string, screen?: string): string {
  const entry = new URLSearchParams({ map: mapId, ...(screen === undefined ? {} : { menu: screen }) });
  return targetSearch(entry.toString());
}
