import type { ConnectionEvent, NetworkConnection } from '../../../net/connection.js';
import { relayMapRequest } from '../../../net/map-request.js';
import type { roomAssets } from './assets.js';
import type { ScreenNotice } from './notice.js';
import { rankedSetup } from './ranked/setup.js';
import { relayLink } from './server/link.js';
import type { MeasuredRegions, RelayRegion } from './server/region-pings.js';

interface RelayVisitDeps {
  /** The relay knows the player by their account, not by a nick. */
  readonly byAccount: boolean;
  readonly assets: typeof roomAssets;
  readonly notice: ScreenNotice;
  readonly regions: MeasuredRegions;
  readonly observe: (event: ConnectionEvent) => void;
  /** More is known of the room's files. */
  readonly onAssets: () => void;
  /** The room's map is there, which may be new to the player's lists. */
  readonly onMap: () => void;
}

/** The screen's connection to a relay with what goes along with it: its link, and the files of its room. */
export function relayVisit(connection: NetworkConnection, deps: RelayVisitDeps) {
  const { byAccount, notice, regions } = deps;
  const { client } = connection;
  const mapRequest = relayMapRequest(client);
  const setup = rankedSetup({ client, onFailed: notice.failure });
  const services = { verifyNotice: notice.verifying };
  const assets = deps.assets(client, notice.failure, services, deps.onAssets, () => {
    deps.onMap();
    showSetup();
  });
  const stop = connection.subscribe(deps.observe);
  /** Has the relay told how the map of a ranked room is set up, once it is drawn and here. */
  function showSetup(): void {
    setup.update(client.room, assets.verifiedMap());
  }
  const region = (): RelayRegion | null => regions.at(connection.url);
  return {
    connection,
    client,
    byAccount,
    /** The region of the relay, null on a server of one's own. */
    get region(): RelayRegion | null {
      return region();
    },
    link: relayLink(connection, () => region() !== null),
    assets,
    /** Asks the relay for a started room's map this browser no longer has. */
    mapRequest,
    showSetup,
    /** The screen shows no room any more. */
    dropSetup: (): void => setup.update(null, null),
    /** Hears no more of the connection, which stays open. */
    release(): void {
      mapRequest.cancel();
      stop();
      assets.dispose();
    },
  };
}
export type RelayVisit = ReturnType<typeof relayVisit>;
