import type { SessionWorld } from '@open-northland/lockstep';
import type { RelayClientView } from '@open-northland/net-client';
import type { RegionPings, RelayRegion } from '../server/region-pings.js';
import type { HallRoom } from './model.js';

export type HallClient = Pick<
  RelayClientView,
  'nick' | 'rooms' | 'remoteRooms' | 'officialRelay' | 'online' | 'recent' | 'hallChat' | 'sayInHall'
>;

export interface HallDeps {
  /** The connected client, null while there is none. */
  readonly client: () => HallClient | null;
  readonly official: () => {
    /** The region of this relay; null on a server of one's own, whose hall tells of no regions. */
    readonly here: RelayRegion | null;
    /** Whether this relay is none that ranked games are played on. */
    readonly notHere: boolean;
  };
  readonly worldTitle: (world: SessionWorld) => string;
  readonly join: (row: HallRoom, password?: string) => void;
  readonly pings: RegionPings;
}
