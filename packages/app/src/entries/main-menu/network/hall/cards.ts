import { bcp47Tag, formatMessage, messages, pluralForm } from '@open-northland/i18n';
import type { RelayReason, RoomSummary } from '@open-northland/net-protocol';
import { node, textButton } from '../../dom.js';
import { mapItemLineup } from '../../lineup/model.js';
import { lineupLabel } from '../../lineup/view.js';
import { claimableSeats } from '../../lobby/roster-state.js';
import { paintMapThumb } from '../../map-select/card.js';
import { formatPoints } from '../../ranking/format.js';
import { regionName } from '../../region-name.js';
import { ICON, withIcon } from '../icons.js';
import { type PingQuality, type RegionPing, regionMark, steadyQuality } from '../server/region-mark.js';
import type { RelayRegion } from '../server/region-pings.js';
import { formatPlayed, type HallRoom, hallRooms, officialRooms, waitsForRival } from './model.js';
import { type PasswordDialog, passwordDialog } from './password-dialog.js';
import { place } from './place.js';
import type { HallClient, HallDeps } from './types.js';

/** Cards that stand in for the rooms until the relay has told of them. */
const SKELETON_CARDS = 3;

type CardsDeps = Pick<
  HallDeps,
  | 'client'
  | 'official'
  | 'worldTitle'
  | 'mapItem'
  | 'play'
  | 'join'
  | 'asksPassword'
  | 'takeBack'
  | 'create'
  | 'pings'
>;

/** The lobby's games: a card for each room to join, and a line for each that runs. */
export function hallCards(deps: CardsDeps) {
  const copy = messages().network;
  const ranked = messages().networkRanked;
  const tag = bcp47Tag();
  /** Whose list is shown. The next relay's client has none until its first `rooms` message. */
  let listed: HallClient | null = null;
  let enabled = false;
  /** Rooms by region and id. An unchanged one keeps its element, so its button stays under the pointer. */
  let shown: ReadonlyMap<string, RoomElement> = new Map();
  let rival: HallRoom | null = null;
  let roomsAt = performance.now();
  /** The list `roomsAt` dates; the client holds a new array per `rooms` message. */
  let roomsShown: readonly RoomSummary[] | null = null;
  /** The room the last join asked for. */
  let joining: string | null = null;
  let asking: PasswordDialog | null = null;

  const element = node('div', 'network-column network-games');
  const count = node('span', 'network-count');
  const create = withIcon(
    textButton('main-menu__primary is-small', copy.newRoom, () => deps.create(false)),
    'plus',
  );
  const actions = node('div', 'is-end');
  actions.append(create);
  const head = node('header', 'network-bar-line');
  head.append(node('h2', '', copy.openGames), count, actions);
  const cards = node('div', 'network-cards');
  const none = node('div', 'network-none');
  const noneHint = node('p', 'network-muted', copy.empty);
  const createFirst = withIcon(
    textButton('main-menu__primary', copy.newRoom, () => deps.create(false)),
    'plus',
  );
  none.append(node('strong', '', copy.emptyTitle), noneHint, createFirst);
  const running = node('section', 'network-running');
  const runningList = node('div');
  running.append(node('h3', 'network-caption', copy.running), runningList);
  element.append(head, cards, none, running);
  const skeleton = Array.from({ length: SKELETON_CARDS }, () => node('div', 'network-card is-skeleton'));

  const join = (target: HallRoom, password?: string): void => {
    const { room } = target;
    joining = room.id;
    deps.join(target, {
      watch: room.ranked === undefined && isFull(room),
      ...(password === undefined ? {} : { password }),
    });
  };
  /** Joins the room, or asks for its password first. */
  const enter = (target: HallRoom): void => {
    if (!enabled) return;
    if (!target.room.locked) {
      join(target);
      return;
    }
    asking = passwordDialog({
      anchor: element,
      target,
      about: aboutOf(target.room),
      send: (now, password) => join(now, password),
      closed: () => {
        asking = null;
        deps.takeBack();
      },
    });
    asking.enable(enabled);
    deps.asksPassword();
  };

  /** The region a room is played over; null on a server of one's own, which is nobody's region. */
  const regionOf = ({ on }: HallRoom): RelayRegion | null => {
    const { here } = deps.official();
    return here === null || on === null ? here : { id: on.relay, url: on.url };
  };
  const pingOf = (entry: HallRoom): RegionPing => {
    const region = regionOf(entry);
    return region === null ? undefined : deps.pings.of(region.url);
  };
  /** How near each region stands in the list, by its id. */
  const qualities = new Map<string, PingQuality>();
  const qualityOf = (entry: HallRoom): PingQuality => qualities.get(regionOf(entry)?.id ?? '') ?? 'unknown';

  /** What a room plays: the map with who is against whom, or how a ranked game stands. */
  function aboutOf(room: RoomSummary): string {
    if (room.ranked !== undefined) {
      const place = deps.play.placeOf(room.ranked.account);
      return [
        formatMessage(ranked.points, { points: formatPoints(room.ranked.rating) }),
        ...(place === null ? [] : [formatMessage(ranked.own.place, { place })]),
        `×${room.ranked.speed}`,
      ].join(' · ');
    }
    const item = room.world.kind === 'map' ? deps.mapItem(room.world.mapId) : null;
    const lineup = item === null ? null : mapItemLineup(item);
    const title = deps.worldTitle(room.world);
    return lineup === null ? title : `${title} · ${lineupLabel(lineup)}`;
  }
  /** The picture of the room's map; of a ranked one still to be drawn the whole pool. */
  function pictureOf(room: RoomSummary): HTMLElement {
    const picture = node('div', 'network-card__picture');
    const own = room.world.kind === 'map' ? deps.mapItem(room.world.mapId) : null;
    const pool = deps.play.config?.settings?.pool ?? [];
    const items =
      own !== null
        ? [own]
        : room.ranked === undefined
          ? []
          : pool.flatMap(({ map }) => deps.mapItem(map) ?? []);
    picture.classList.toggle('is-mosaic', items.length > 1);
    picture.append(
      ...items.map((item) => {
        const thumb = node('div', 'main-menu__map-thumb');
        paintMapThumb(thumb, item);
        return thumb;
      }),
    );
    return picture;
  }
  const titleOf = (room: RoomSummary): readonly HTMLElement[] =>
    room.ranked === undefined
      ? [node('bdi', '', room.name)]
      : [node('span', 'network-badge', ranked.badge), node('bdi', '', room.members.join(' - '))];

  /** The seats people can take. The relay counts those of the map's own sides too, for the maps not known here. */
  const seatsOf = (room: RoomSummary): number => {
    const item = room.world.kind === 'map' ? deps.mapItem(room.world.mapId) : null;
    return room.ranked !== undefined || item === null ? room.seats : claimableSeats(item.players);
  };
  const isFull = (room: RoomSummary): boolean => room.members.length >= seatsOf(room);

  function card(entry: HallRoom, key: string): RoomElement {
    const { room } = entry;
    const seats = seatsOf(room);
    const full = isFull(room);
    // A ranked room has no place to watch from, so a full one is not to be joined.
    const closed = room.ranked !== undefined && full;
    const element = node('article', `network-card${closed ? ' is-closed' : ''}`);
    const picture = pictureOf(room);
    const region = regionOf(entry);
    const mark = region === null ? null : regionMark(regionName(region.id));
    if (mark !== null) picture.append(mark.element);
    if (room.locked) {
      const lock = node('span', 'network-card__lock');
      lock.innerHTML = ICON.lock;
      lock.setAttribute('role', 'img');
      lock.setAttribute('aria-label', copy.lockedRoom);
      lock.title = copy.lockedRoom;
      picture.append(lock);
    }
    const title = node('h3', 'network-card__title');
    title.append(...titleOf(room));
    const names = room.ranked === undefined ? room.members.join(', ') : deps.worldTitle(room.world);
    const heads = withIcon(node('span', 'network-heads'), 'person');
    heads.append(node('strong', '', `${room.members.length}/${seats}`));
    heads.title = formatMessage(pluralForm(room.members.length, copy.members, tag), {
      count: room.members.length,
    });
    const label = closed
      ? ranked.full
      : room.ranked !== undefined
        ? copy.play
        : full
          ? copy.watch
          : copy.join;
    // The press on the button comes to the card as any other on it does.
    const press = node('button', 'main-menu__ghost', label);
    press.type = 'button';
    press.disabled = closed || !enabled;
    const foot = node('footer', 'network-card__foot');
    foot.append(heads, press);
    const body = node('div', 'network-card__body');
    body.append(
      title,
      node('p', 'network-card__line network-muted', aboutOf(room)),
      node('p', 'network-card__line', names),
      foot,
    );
    element.append(picture, body);
    const made: RoomElement = { element, key, entry, mark, press: closed ? null : press, clock: null };
    if (!closed) element.addEventListener('click', () => enter(made.entry));
    return made;
  }
  function line(entry: HallRoom, key: string): RoomElement {
    const { room } = entry;
    const element = node('div', 'network-running__line');
    const what = node('span', 'network-running__what');
    const [first, ...rest] = titleOf(room);
    if (first !== undefined) what.append(first, ...rest.flatMap((each) => [' ', each]));
    what.append(` · ${deps.worldTitle(room.world)}`);
    const players = formatMessage(pluralForm(room.members.length, copy.members, tag), {
      count: room.members.length,
    });
    const clock = node('time', 'network-running__clock', copy.gameLoading);
    element.append(what, node('span', '', players), clock);
    const counting = room.playedMs === null ? null : clock;
    return { element, key, entry, mark: null, press: null, clock: counting };
  }

  const tick = (): void => {
    const sinceRooms = performance.now() - roomsAt;
    for (const { clock, entry } of shown.values())
      if (clock !== null) clock.textContent = formatPlayed((entry.room.playedMs ?? 0) + sinceRooms);
  };

  /** The relay sent its rooms, or what the list says of them changed. */
  function show(): void {
    const client = deps.client();
    if (client === null) return;
    listed = client;
    const { here, notHere } = deps.official();
    const own = notHere ? client.rooms.filter(({ ranked }) => ranked === undefined) : client.rooms;
    const remote = here === null ? [] : officialRooms(client.remoteRooms, deps.pings.regions);
    for (const { id, url } of deps.pings.regions)
      qualities.set(id, steadyQuality(qualities.get(id), deps.pings.of(url)));
    const rooms = hallRooms(own, remote, qualityOf);
    rival = rooms.open.find(waitsForRival) ?? null;
    if (client.rooms !== roomsShown) {
      roomsShown = client.rooms;
      roomsAt = performance.now();
    }
    const held = [...shown].find(([, { press }]) => press !== null && press === document.activeElement);
    const next = new Map<string, RoomElement>();
    const elementOf =
      (make: (entry: HallRoom, key: string) => RoomElement) =>
      (entry: HallRoom): HTMLElement => {
        const id = `${regionOf(entry)?.id ?? ''} ${entry.room.id}`;
        asking?.follow(entry);
        const { world } = entry.room;
        const key = JSON.stringify([
          { ...entry.room, playedMs: entry.room.playedMs === null },
          regionOf(entry),
          deps.worldTitle(world),
          aboutOf(entry.room),
          world.kind === 'map' && deps.mapItem(world.mapId) !== null,
          entry.room.ranked === undefined || deps.play.config !== null,
        ]);
        const before = shown.get(id);
        const made = before?.key === key ? before : make(entry, key);
        made.entry = entry;
        made.mark?.show(pingOf(entry));
        next.set(id, made);
        return made.element;
      };
    place(cards, rooms.open.map(elementOf(card)));
    place(runningList, rooms.running.map(elementOf(line)));
    shown = next;
    count.textContent = rooms.open.length === 0 ? '' : String(rooms.open.length);
    noneHint.hidden = here === null;
    showParts(rooms.open.length === 0, rooms.running.length > 0);
    tick();
    // The room whose password was to be typed is gone or runs by now. One already asked for ends by the answer.
    if (enabled && asking !== null && !rooms.open.some(({ room }) => room.id === asking?.roomId))
      asking.close();
    const holds = held === undefined ? null : shown.get(held[0])?.press;
    if (holds !== document.activeElement) holds?.focus();
  }
  function showParts(empty: boolean, runs: boolean): void {
    cards.hidden = empty;
    none.hidden = !empty;
    create.hidden = empty;
    running.hidden = !runs;
  }

  return {
    element,
    show,
    tick,
    /** The player who waits for a ranked game, null while nobody does. */
    rival: (): HallRoom | null => rival,
    enter,
    /** Nothing is known of the rooms yet. */
    wait(): void {
      listed = null;
      shown = new Map();
      rival = null;
      count.textContent = '';
      cards.replaceChildren(...skeleton);
      showParts(false, false);
    },
    /** The names, regions or pings of the list changed. False while this relay has sent none. */
    repaint(): boolean {
      if (listed === null || deps.client() !== listed) return false;
      show();
      return true;
    },
    enable(on: boolean): void {
      enabled = on;
      create.disabled = !on;
      createFirst.disabled = !on;
      for (const { press } of shown.values()) if (press !== null) press.disabled = !on;
      asking?.enable(on);
    },
    /** The relay refused the last join; true when the open password dialog shows why. Any refusal but that of
     *  the password closes it. */
    joinRefused(reason: RelayReason, text: string): boolean {
      if (asking === null || asking.roomId !== joining) return false;
      if (asking.refused(reason, text)) return true;
      asking.close();
      return false;
    },
    /** Where the dialog that asks for a password says what the player has to know; null while there is none. */
    get passwordNews(): HTMLElement | null {
      return asking?.news ?? null;
    },
    /** Closes the password dialog, as entering a room or leaving the server does. */
    closePassword: (): void => asking?.close(),
  };
}

interface RoomElement {
  readonly element: HTMLElement;
  /** All it says but its clock and its ping. */
  readonly key: string;
  /** As last listed: whether it is one of the player's own relay changes with that relay. */
  entry: HallRoom;
  readonly mark: ReturnType<typeof regionMark> | null;
  readonly press: HTMLButtonElement | null;
  readonly clock: HTMLElement | null;
}
