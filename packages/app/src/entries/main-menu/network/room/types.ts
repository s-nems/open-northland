import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { MapSeatRelation, MapsIndexPlayerSlot } from '@open-northland/data';
import type { enNetworkRoom } from '@open-northland/i18n/catalogs/en-network-room';
import type { SavedSessionMetadata, SessionRules, SessionWorld } from '@open-northland/lockstep';
import type { RelayClientView } from '@open-northland/net-client';
import type { ChatLine, RoomView } from '@open-northland/net-protocol';
import type { MenuConfirmCopy } from '../../confirm.js';

export type NetworkRoomCopy = { readonly [Key in keyof typeof enNetworkRoom]: string };
export type RoomClient = Pick<
  RelayClientView,
  'nick' | 'claimSeat' | 'moveMember' | 'banMember' | 'setSeat' | 'setSettings' | 'setReady' | 'start' | 'say'
>;

/** A room on the screen, an ordinary or a ranked one. */
export interface RoomScreen {
  readonly element: HTMLElement;
  update(room: RoomView, online: boolean): void;
  observeChat(line: ChatLine): void;
  /** The room's whole log as the relay replays it to a member entering or returning. */
  showChat(lines: readonly ChatLine[]): void;
  /** The relay refused the request `of`. */
  rejected(of: string): void;
  /** What leaving costs now, where that is more than the seat; null otherwise. */
  leavePrompt(): MenuConfirmCopy | null;
  notice(text: string): void;
  dispose(): void;
}

/** An ordinary room, whose host picks what it plays. */
export interface HostedRoom extends RoomScreen {
  /** The rules a map change carries on, with every edit the host made; no edit goes out after it until
   *  the room shows the new map or `showMapChange(false)`. */
  handOverRules(): SessionRules | null;
  /** Whether the host's map change is under way: the room cannot start, nor take another, until it ends. */
  showMapChange(under: boolean): void;
  focusMapChange(): void;
  /** Closes what stands open over the room; false when nothing did. */
  closePalette(): boolean;
}

export interface NetworkRoomDeps {
  readonly client: RoomClient;
  readonly copy: NetworkRoomCopy;
  readonly mapPreview?: (world: SessionWorld) => MapSelectItem | null;
  readonly mapSlots?: () => readonly MapsIndexPlayerSlot[] | null;
  /** The verified map's start relations, beside `mapSlots`. */
  readonly mapRelations?: () => readonly MapSeatRelation[] | null;
  readonly savedRoster?: () => SavedSessionMetadata | null;
  /** Over which region the room is played, in the player's words; empty on a server of one's own. */
  readonly regionLine: () => string;
  readonly onLeave: () => void;
  /** The host asks to pick another map or save for the room. */
  readonly onChangeMap: () => void;
  /** The way back into a game that had already started when the player entered the room; null for
   *  a room entered in its lobby, whose start the screen follows on its own. */
  readonly rejoin: (() => void) | null;
  readonly onRetryCompatibility: () => void;
  /** The room's map or scene named in the player's language. */
  readonly worldTitle: (world: SessionWorld) => string;
}
