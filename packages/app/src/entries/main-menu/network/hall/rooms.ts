import { bcp47Tag, formatMessage, messages, pluralForm } from '@open-northland/i18n';
import {
  MAX_ROOM_PASSWORD_LENGTH,
  type RankedRoomSummary,
  type RelayReason,
  type RoomSummary,
} from '@open-northland/net-protocol';
import { quietPasswordField } from '@open-northland/ui/parts/text-field';
import { node } from '../../dom.js';
import { formatPoints } from '../../ranked/format.js';
import { button } from '../parts.js';
import { type PingQuality, type RegionPing, regionMark, steadyQuality } from '../server/region-mark.js';
import type { RelayRegion } from '../server/region-pings.js';
import { regionName } from '../server/regions.js';
import { formatPlayed, type HallRoom, hallRooms, officialRooms } from './model.js';
import type { HallClient, HallDeps } from './types.js';

/** The padlock beside a room that asks a password. */
const LOCK_GLYPH =
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 15v2"/></svg>';

/** The hall's list of games: the rooms to join and the games that run, each with its region where there are
 *  several. */
export function hallGames(deps: HallDeps) {
  const copy = messages().network;
  const ranked = messages().networkRanked;
  const tag = bcp47Tag();
  /** Whose list is shown. The next relay's client has none until its first `rooms` message. */
  let listed: HallClient | null = null;
  let enabled = false;
  /** The rows on the screen by region and room. One whose room is as it was stays in place, so neither a message
   *  about another room nor a lobby that comes from another relay now takes the button from under the pointer or
   *  the keyboard. */
  let rows: ReadonlyMap<string, RoomRow> = new Map();
  let roomsAt = performance.now();
  /** The list `roomsAt` dates; the client holds a new array per `rooms` message. */
  let roomsShown: readonly RoomSummary[] | null = null;
  /** The room the last join asked for. */
  let joining: string | null = null;
  /** The open password field of a locked room's Join, kept by room id: it moves into the new row of a room
   *  that changed, with its text. */
  let asking: PasswordAsk | null = null;

  const openList = node('div', 'network-menu__rooms');
  const runningList = node('div', 'network-menu__rooms');
  const openCount = node('span', 'network-hall__count');
  const runningCount = node('span', 'network-hall__count');
  const element = node('section', 'network-menu__room-list network-hall__games');
  element.tabIndex = -1;
  const head = node('header', 'network-menu__section-head');
  head.append(node('h2', '', copy.rooms));
  element.append(
    head,
    subhead(copy.openRooms, openCount),
    openList,
    subhead(copy.runningGames, runningCount),
    runningList,
  );
  openList.append(node('p', 'network-menu__muted', copy.loadingRooms));
  const noOpen = node('div', 'network-menu__empty');
  noOpen.append(node('h3', '', copy.emptyTitle), node('p', '', copy.empty));
  const noRunning = node('p', 'network-hall__none', copy.noRunningGames);

  const join = (target: HallRoom, password?: string): void => {
    joining = target.room.id;
    deps.join(target, password);
  };
  const closePassword = (focus: HTMLElement | null): void => {
    const closing = asking;
    if (closing === null) return;
    asking = null;
    closing.form.remove();
    closing.join?.setAttribute('aria-expanded', 'false');
    focus?.focus();
  };
  const askPassword = (target: HallRoom): PasswordAsk => {
    const roomId = target.room.id;
    const form = node('form', 'network-hall__password');
    const input = quietPasswordField(node('input'));
    input.maxLength = MAX_ROOM_PASSWORD_LENGTH;
    input.placeholder = copy.joinPassword;
    input.setAttribute('aria-label', copy.joinPassword);
    const confirm = button(copy.joinConfirm, () => undefined);
    confirm.type = 'submit';
    confirm.disabled = !enabled;
    const refusal = node('p', 'network-hall__password-refusal');
    refusal.setAttribute('role', 'status');
    refusal.hidden = true;
    form.append(input, confirm, refusal);
    const ask: PasswordAsk = { roomId, form, input, confirm, refusal, target, join: null };
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const password = input.value.trim();
      if (!enabled) return;
      if (password === '') input.focus();
      else join(ask.target, password);
    });
    input.addEventListener('keydown', (event) => {
      if (event.isComposing) {
        if (event.key === 'Enter') event.preventDefault();
        return;
      }
      if (event.key !== 'Escape') return;
      // Escape here closes the field only, never the screen or the menu behind it.
      event.preventDefault();
      event.stopPropagation();
      closePassword(ask.join);
    });
    input.addEventListener('input', () => {
      refusal.hidden = true;
      input.removeAttribute('aria-invalid');
    });
    return ask;
  };

  /** What an ordinary room plays and who is in it. */
  const ordinaryFacts = (room: RoomSummary, title: string): readonly HTMLElement[] => {
    const members = formatMessage(pluralForm(room.members.length, copy.members, tag), {
      count: room.members.length,
    });
    const capacity = formatMessage(copy.roomCapacity, { members, seats: room.seats });
    const nicks = node('ul', 'network-hall__nicks');
    nicks.append(...room.members.map((nick) => node('li', '', nick)));
    return [node('p', 'network-hall__room-meta', `${title} · ${capacity}`), nicks];
  };
  /** Whom a ranked room is against, on which map and how fast. */
  const rankedFacts = (
    room: RoomSummary,
    { rating, speed }: RankedRoomSummary,
    title: string,
  ): readonly HTMLElement[] => {
    const meta = node('p', 'network-hall__room-meta');
    const [creator, ...others] = room.members;
    meta.append(node('bdi', 'network-hall__creator', creator));
    meta.append(` · ${formatMessage(ranked.points, { points: formatPoints(rating) })}`);
    for (const nick of others) meta.append(' · ', node('bdi', '', nick));
    meta.append(` · ${title} · ${formatMessage(ranked.speed, { speed })}`);
    return [meta];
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

  const roomRow = (entry: HallRoom, shown: string, title: string): RoomRow => {
    const { room } = entry;
    const element = node('div', 'network-menu__room-row network-hall__room');
    const main = node('div', 'network-hall__room-main');
    const name = node('strong', 'network-hall__room-name');
    if (room.ranked !== undefined) name.append(node('span', 'network-badge', ranked.badge));
    name.append(node('bdi', '', room.name));
    if (room.locked) {
      const lock = node('span', 'network-hall__lock');
      lock.innerHTML = LOCK_GLYPH;
      lock.setAttribute('role', 'img');
      lock.setAttribute('aria-label', copy.lockedRoom);
      lock.title = copy.lockedRoom;
      name.append(lock);
    }
    main.append(name, ...(room.ranked ? rankedFacts(room, room.ranked, title) : ordinaryFacts(room, title)));
    element.append(main);
    const region = regionOf(entry);
    const mark = region === null ? null : regionMark(regionName(region.id));
    if (mark !== null) element.append(mark.element);
    const row: RoomRow = { element, shown, entry, mark, join: null, clock: null };
    // A ranked room has no place to watch from, so a full one is not to be joined.
    if (room.state === 'lobby' && room.ranked !== undefined && room.members.length >= room.seats) {
      element.append(node('span', 'network-hall__badge', ranked.full));
    } else if (room.state === 'lobby') {
      const press = button(copy.join, () => {
        if (!enabled) return;
        if (!room.locked) {
          join(row.entry);
          return;
        }
        if (asking?.roomId !== room.id) {
          closePassword(null);
          asking = askPassword(row.entry);
          asking.join = press;
          press.setAttribute('aria-expanded', 'true');
          element.append(asking.form);
        }
        asking.input.focus();
      });
      press.disabled = !enabled;
      row.join = press;
      element.append(press);
      if (room.locked) press.setAttribute('aria-expanded', String(asking?.roomId === room.id));
      if (asking?.roomId === room.id) {
        asking.join = press;
        element.append(asking.form);
      }
    } else if (room.playedMs === null) {
      element.append(node('span', 'network-hall__badge', copy.gameLoading));
    } else {
      const clock = node('div', 'network-hall__clock');
      row.clock = node('time');
      clock.append(node('span', '', copy.playedFor), row.clock);
      element.append(clock);
    }
    return row;
  };

  const tick = (): void => {
    const sinceRooms = performance.now() - roomsAt;
    for (const { clock, entry } of rows.values())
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
    const { open, running } = hallRooms(own, remote, qualityOf);
    if (client.rooms !== roomsShown) {
      roomsShown = client.rooms;
      roomsAt = performance.now();
    }
    openCount.textContent = String(open.length);
    runningCount.textContent = String(running.length);
    // Detaching the field drops its focus and caret, which the new row then gets back.
    const field = asking?.input;
    const typing =
      field !== undefined && document.activeElement === field
        ? { start: field.selectionStart, end: field.selectionEnd }
        : null;
    if (asking !== null && !open.some(({ room }) => room.id === asking?.roomId))
      closePassword(typing === null ? null : element);
    const held = [...rows].find(([, { join }]) => join !== null && join === document.activeElement);
    const next = new Map<string, RoomRow>();
    const rowOf = (entry: HallRoom): HTMLElement => {
      const key = `${regionOf(entry)?.id ?? ''} ${entry.room.id}`;
      if (asking?.roomId === entry.room.id) asking.target = entry;
      const title = deps.worldTitle(entry.room.world);
      const shown = JSON.stringify([
        { ...entry.room, playedMs: entry.room.playedMs === null },
        regionOf(entry),
        title,
      ]);
      const before = rows.get(key);
      const row = before?.shown === shown ? before : roomRow(entry, shown, title);
      row.entry = entry;
      row.mark?.show(pingOf(entry));
      next.set(key, row);
      return row.element;
    };
    place(openList, open.length === 0 ? [noOpen] : open.map(rowOf));
    place(runningList, running.length === 0 ? [noRunning] : running.map(rowOf));
    rows = next;
    tick();
    if (typing !== null && asking !== null && document.activeElement !== asking.input) {
      asking.input.focus();
      asking.input.setSelectionRange(typing.start, typing.end);
    }
    const holds = held === undefined ? null : (rows.get(held[0])?.join ?? element);
    if (holds !== document.activeElement) holds?.focus();
  }

  return {
    element,
    show,
    tick,
    /** The names, regions or pings of the list changed. False while this relay has sent none. */
    repaint(): boolean {
      if (listed === null || deps.client() !== listed) return false;
      show();
      return true;
    },
    enable(on: boolean): void {
      enabled = on;
      for (const { join } of rows.values()) if (join !== null) join.disabled = !on;
      if (asking !== null) asking.confirm.disabled = !on;
    },
    /** The relay refused the last join; true when the open password field shows why. Only a password
     *  refusal stays there: any other closes the field, whose row may leave the list on the next
     *  repaint and take the text with it. */
    joinRefused(reason: RelayReason, text: string): boolean {
      if (asking === null || asking.roomId !== joining) return false;
      if (reason.code !== 'wrongPassword' && reason.code !== 'retryTooSoon') {
        closePassword(element);
        return false;
      }
      asking.refusal.textContent = text;
      asking.refusal.hidden = false;
      if (reason.code === 'wrongPassword') {
        asking.input.setAttribute('aria-invalid', 'true');
        asking.input.focus();
        asking.input.select();
      }
      return true;
    },
    /** The password field of a locked room is open. */
    get asksPassword(): boolean {
      return asking !== null;
    },
    /** Closes the password field, as entering a room or leaving the server does. */
    closePassword(): void {
      closePassword(null);
    },
  };
}

interface RoomRow {
  readonly element: HTMLElement;
  /** All the row says but its clock and its ping. */
  readonly shown: string;
  /** As last listed. */
  entry: HallRoom;
  readonly mark: ReturnType<typeof regionMark> | null;
  join: HTMLButtonElement | null;
  clock: HTMLElement | null;
}

interface PasswordAsk {
  readonly roomId: string;
  readonly form: HTMLFormElement;
  readonly input: HTMLInputElement;
  readonly confirm: HTMLButtonElement;
  readonly refusal: HTMLElement;
  /** The room as last listed: whether it is one of the player's own relay changes with that relay. */
  target: HallRoom;
  /** The room row's Join button, a new one whenever the room changes. */
  join: HTMLButtonElement | null;
}

export function subhead(text: string, count: HTMLElement): HTMLElement {
  const head = node('h3', 'network-hall__subhead', text);
  head.append(count);
  return head;
}

/** Makes `children` the content of `list`, moving none that already stands where it should. */
function place(list: HTMLElement, children: readonly HTMLElement[]): void {
  const wanted = new Set<Element>(children);
  for (const child of [...list.children]) if (!wanted.has(child)) child.remove();
  let at = list.firstElementChild;
  for (const child of children) {
    if (child === at) at = at.nextElementSibling;
    else list.insertBefore(child, at);
  }
}
