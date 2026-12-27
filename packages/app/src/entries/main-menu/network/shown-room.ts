import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { messages } from '@open-northland/i18n';
import type { RoomView } from '@open-northland/net-protocol';
import { node } from '../dom.js';
import { openProfile } from '../ranking/index.js';
import { regionName } from '../region-name.js';
import { hostMap } from './host-map.js';
import { leaveQuestion } from './leave-question.js';
import type { ScreenNotice } from './notice.js';
import type { OwnMaps } from './own-maps.js';
import type { RankedPlay } from './ranked/play.js';
import { mountRankedRoom } from './ranked/room/index.js';
import type { RoomRegion } from './room/frame.js';
import { mountNetworkRoom } from './room/index.js';
import type { HostedRoom, RoomScreen } from './room/types.js';
import type { RegionPings } from './server/region-pings.js';
import type { RelayVisit } from './visit.js';

interface ShownRoomDeps {
  /** The multiplayer screen, and the part of it a room takes the place of. */
  readonly screen: HTMLElement;
  readonly covered: HTMLElement;
  readonly maps: OwnMaps;
  readonly play: Pick<RankedPlay, 'peaceMinutes' | 'news' | 'desk'>;
  readonly pings: RegionPings;
  readonly notice: ScreenNotice;
  readonly params: URLSearchParams;
  /** Calls a player who may be elsewhere, waiting for the game. */
  readonly ring: () => void;
  readonly leave: () => void;
  /** Back into the game of a started room. */
  readonly rejoin: () => void;
}

interface Shown {
  /** The connection whose room it is. */
  readonly visit: RelayVisit;
  readonly screen: RoomScreen;
  /** The same screen of an ordinary room, null for a ranked one. */
  readonly hosted: HostedRoom | null;
  /** Its game was under way when it came on the screen, so the player goes back into it or leaves on purpose. */
  readonly startedBefore: boolean;
  /** As the relay last told of it. */
  view: RoomView;
}

/** The room the player is in, on the screen in place of the lobby, with what stands over it. */
export function shownRoom({
  screen,
  covered,
  maps,
  play,
  pings,
  notice,
  params,
  ring,
  leave,
  rejoin,
}: ShownRoomDeps) {
  const copy = messages().network;
  const element = node('div', 'network-view');
  element.hidden = true;
  let shown: Shown | null = null;
  let profile: ReturnType<typeof openProfile> | null = null;
  /** What the next `left` says instead of `copy.left`: the relay explains a removal just before it. */
  let whyLeft: string | null = null;

  const mapPick = hostMap({
    screen,
    covered: element,
    connection: () => shown?.visit.connection ?? null,
    room: () => shown?.hosted ?? null,
    notice,
    params,
    send(game, settings, seats) {
      shown?.visit.assets.prepare(game.initial, game.handle);
      shown?.visit.client.changeMap(settings, seats);
    },
  });
  const question = leaveQuestion({
    anchor: screen,
    room: () => shown?.screen ?? null,
    view: () => shown?.visit.client.room ?? null,
    leave,
  });
  function closeProfile(): void {
    profile?.close();
    profile = null;
  }
  function showProfile(account: string): void {
    closeProfile();
    // A match opened from here would lead out of the room.
    profile = openProfile({ account }, screen, null);
  }

  const regionOf = ({ region }: RelayVisit): RoomRegion | null =>
    region === null ? null : { name: regionName(region.id), ping: pings.of(region.url) };
  /** The card of a map: from this player's own lists, else from the copy the room delivered. */
  const mapItem = ({ assets }: RelayVisit, mapId: string): MapSelectItem | null =>
    maps.card(mapId) ?? (assets.verifiedMap()?.mapId === mapId ? assets.mapListing() : null);

  function rankedRoom(visit: RelayVisit, startedBefore: boolean): RoomScreen {
    return mountRankedRoom({
      client: visit.client,
      region: () => regionOf(visit),
      mapItem: (mapId) => mapItem(visit, mapId),
      mapTitle: (mapId) => maps.title({ kind: 'map', mapId }),
      peaceMinutes: play.peaceMinutes,
      news: play.news,
      desk: play.desk,
      openProfile: showProfile,
      onLeave: () => void question.ask(false),
      onReturn: startedBefore ? rejoin : null,
      onRetryCompatibility: visit.assets.retry,
      onAttention: ring,
    });
  }
  function ordinaryRoom(visit: RelayVisit, startedBefore: boolean): HostedRoom {
    const { client, assets } = visit;
    return mountNetworkRoom({
      client,
      copy: messages().networkRoom,
      savedRoster: assets.savedRoster,
      mapSlots: assets.mapSlots,
      mapRelations: assets.mapRelations,
      mapPreview: (world) => (world.kind === 'map' ? mapItem(visit, world.mapId) : null),
      region: () => regionOf(visit),
      onLeave: () => void question.ask(false),
      onChangeMap: mapPick.pick,
      rejoin: startedBefore ? rejoin : null,
      onRetryCompatibility: assets.retry,
      worldTitle: (world) => maps.title(world, assets.verifiedMap()),
    });
  }

  function mount(visit: RelayVisit, view: RoomView): void {
    question.drop();
    shown?.screen.dispose();
    whyLeft = null;
    const startedBefore = view.state !== 'lobby';
    const hosted = view.ranked === undefined ? ordinaryRoom(visit, startedBefore) : null;
    const room = hosted ?? rankedRoom(visit, startedBefore);
    shown = { visit, screen: room, hosted, startedBefore, view };
    element.replaceChildren(room.element);
    element.hidden = false;
    room.element.tabIndex = -1;
    room.element.focus();
    covered.hidden = true;
    notice.element.textContent = '';
    // The files first, so no seat reads the roster of the map before; then the room, so the replayed
    // lines take their speakers' seat colours.
    visit.assets.observe(view);
    room.update(view, visit.connection.connected);
    room.showChat(visit.client.chat);
    visit.showSetup();
  }
  function close(): void {
    question.drop();
    mapPick.observe(null);
    closeProfile();
    whyLeft = null;
    shown?.screen.dispose();
    shown?.visit.dropSetup();
    shown = null;
    element.replaceChildren();
    element.hidden = true;
    covered.hidden = false;
  }

  return {
    element,
    /** Null while the player is in the lobby or at the entry. */
    get screen(): RoomScreen | null {
      return shown?.screen ?? null;
    },
    get isRanked(): boolean {
      return shown?.view.ranked !== undefined;
    },
    get startedBefore(): boolean {
      return shown?.startedBefore === true;
    },
    /** The relay of `visit` told of the player's room. */
    show(visit: RelayVisit, view: RoomView): void {
      if (shown === null) {
        mount(visit, view);
        return;
      }
      question.observe();
      const mapChanged = view.mapRevision !== shown.view.mapRevision;
      shown.view = view;
      visit.assets.observe(view);
      shown.screen.update(view, visit.connection.connected);
      // After the room, which drops the edits of the map before instead of sending them on.
      mapPick.observe(view);
      // A guest has to get ready again.
      if (mapChanged && shown.hosted !== null && view.creator !== visit.client.nick) ring();
      visit.showSetup();
    },
    /** Mounts the room afresh as it is by now, a started one with the way back into its game. */
    remount(): void {
      const view = shown?.visit.client.room;
      if (shown != null && view != null) mount(shown.visit, view);
    },
    /** What the room says beside the relay's word changed: its files, the lists of maps, the link. */
    refresh(): void {
      const view = shown?.visit.client.room;
      if (shown != null && view != null) shown.screen.update(view, shown.visit.connection.connected);
    },
    close,
    /** The relay is about to put the player out of the room, for the reason `why`. */
    expectLeft(why: string): void {
      whyLeft = why;
    },
    /** The player is out of the room by the word of the relay, or by a broken link. */
    left({ connection, assets }: RelayVisit): void {
      const why = whyLeft ?? copy.left;
      assets.observe(null);
      close();
      // Where the link broke nobody left: the relay keeps no place in an open room for the way back.
      if (connection.connected) notice.tell(why);
      else {
        notice.tell(copy.placeLost);
        ring();
      }
    },
    /** The relay refused the host's change of the map. */
    mapRefused: mapPick.refused,
    /** A change of the map that is still under way comes to nothing. */
    dropMapChange: (): void => mapPick.observe(null),
    dropQuestion: question.drop,
    closeProfile,
    /** One step back in what the room shows, at last the question whether to leave it. False while no room is
     *  shown. */
    stepBack(): boolean {
      if (mapPick.stepBack()) return true;
      if (shown === null) return false;
      if (shown.hosted?.closePalette()) return true;
      // A stray Esc must not give the seat up; the Leave button stays one click.
      void question.ask(true);
      return true;
    },
    dispose(): void {
      question.drop();
      closeProfile();
      mapPick.dispose();
      shown?.screen.dispose();
    },
  };
}
