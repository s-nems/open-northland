import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { SessionWorld } from '@open-northland/lockstep';
import type { RelayClientView } from '@open-northland/net-client';
import type { RankedPlay } from '../ranked/play.js';
import type { RegionPings, RelayRegion } from '../server/region-pings.js';
import type { HallRoom, OwnNames } from './model.js';

export type HallClient = Pick<
  RelayClientView,
  'rooms' | 'remoteRooms' | 'officialRelay' | 'online' | 'recent' | 'hallChat' | 'sayInHall'
>;

export interface JoinHow {
  readonly password?: string;
  /** The room was full as the player asked for it, so they come to watch. */
  readonly watch: boolean;
}

export interface HallDeps {
  /** The connected client, null while there is none. */
  readonly client: () => HallClient | null;
  /** Whether what the player says reaches the relay now. */
  readonly linked: () => boolean;
  /** What the player goes by on it. */
  readonly self: () => OwnNames;
  readonly official: () => {
    /** The region of this relay; null on a server of one's own, whose lobby tells of no regions. */
    readonly here: RelayRegion | null;
    /** Whether this relay is none that ranked games are played on. */
    readonly notHere: boolean;
  };
  readonly worldTitle: (world: SessionWorld) => string;
  /** The map as this player's own lists have it, null for one they do not. */
  readonly mapItem: (mapId: string) => MapSelectItem | null;
  readonly play: Pick<RankedPlay, 'status' | 'config' | 'own' | 'placeOf'>;
  readonly join: (row: HallRoom, how: JoinHow) => void;
  /** The password of a room is asked for from now on. */
  readonly asksPassword: () => void;
  /** The player closed what they were asked before a room; gives up a room asked for by then. */
  readonly takeBack: () => void;
  /** Opens the dialog of a new room. */
  readonly create: (ranked: boolean) => void;
  readonly openProfile: (by: { readonly account: string } | { readonly name: string }) => void;
  /** Looks for a relay again after none was there. */
  readonly retry: () => void;
  readonly pings: RegionPings;
}
