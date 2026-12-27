import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { bcp47Tag, formatMessage } from '@open-northland/i18n';
import type { RoomView } from '@open-northland/net-protocol';
import { compatibilityIssueText } from '../../../../net/relay-reason.js';
import { node, textButton } from '../../dom.js';
import { listLine, paintMapThumb } from '../../map-select/card.js';
import { placeQuestion } from '../leave-question.js';
import { roomChat } from './chat.js';
import { roomFrame } from './frame.js';
import { roomMapTitle, roomPermissions } from './model.js';
import { roomObservers } from './observers.js';
import { roomSeats } from './seats.js';
import { roomSettings } from './settings.js';
import type { HostedRoom, NetworkRoomDeps } from './types.js';

export type { NetworkRoomDeps } from './types.js';

/** What the room waits for, and whether that is something gone wrong. */
interface RoomSaying {
  readonly text: string;
  readonly tone?: 'ok' | 'warn';
}

export function mountNetworkRoom(deps: NetworkRoomDeps): HostedRoom {
  const { client, copy } = deps;
  let current: RoomView | null = null;
  let connected = false;
  let changingMap = false;
  /** News from outside the room, over what it waits for. */
  let said = '';
  /** The host's change of the map that took the player's readiness, until they are ready again. */
  let changed = '';

  const chat = roomChat({ client, copy, room: () => current });
  const frame = roomFrame({
    region: deps.region,
    chat: chat.root,
    leave: deps.onLeave,
  });
  const seats = roomSeats(deps);
  const observers = roomObservers(deps);
  const bar = node('header', 'network-bar-line');
  bar.append(node('h2', '', copy.players), seats.everyVacant);
  const roster = node('div', 'network-room__roster');
  roster.append(seats.root, observers.root);
  frame.main.append(bar, roster);

  const picture = node('div', 'network-room__picture');
  const thumb = node('div', 'main-menu__map-thumb');
  const change = textButton('main-menu__ghost', copy.changeMap, deps.onChangeMap);
  picture.append(thumb, change);
  const mapName = node('h2');
  const mapAbout = node('p', 'network-muted');
  const map = node('div');
  map.append(mapName, mapAbout);
  const settings = roomSettings(deps);
  frame.side.prepend(picture);
  frame.scroll.append(map, settings.root);
  /** The map drawn, so a room view that keeps it loads no picture again; undefined where it is to be drawn anew. */
  let drawn: MapSelectItem | null | undefined;

  const news = node('p', 'network-warn');
  const saying = node('p', 'network-room__say');
  const words = node('div', 'network-bar__words');
  words.setAttribute('role', 'status');
  words.append(news, saying);
  const retry = textButton('main-menu__ghost', copy.retry, () => {
    said = '';
    if (current !== null) paintFoot(current);
    deps.onRetryCompatibility();
  });
  const ready = textButton('', copy.ready, () => {
    if (current !== null) client.setReady(!roomPermissions(current, client.nick, connected).ready);
  });
  // The host is as ready as the press on the button says.
  const start = textButton('', copy.start, () => {
    if (current === null) return;
    const { self, ready } = roomPermissions(current, client.nick, connected);
    if (self?.seat != null && !ready) client.setReady(true);
    client.start();
  });
  const rejoin = deps.rejoin === null ? null : textButton('main-menu__primary', copy.rejoin, deps.rejoin);
  frame.foot.append(words, retry, ready, start, ...(rejoin === null ? [] : [rejoin]));

  const nameList = (names: readonly string[]): string =>
    new Intl.ListFormat(bcp47Tag(), { type: 'unit' }).format(names);
  /** What the room waits for now. */
  function sayingOf(room: RoomView): RoomSaying {
    const { issues, self, ready, awaited } = roomPermissions(room, client.nick, connected);
    if (!connected) return { text: copy.reconnecting, tone: 'warn' };
    if (rejoin !== null) return { text: copy.inProgress };
    if (changingMap) return { text: copy.changingMap };
    const faults = issues.filter(({ kind }) => kind !== 'report');
    if (faults.length > 0)
      return { text: faults.map((issue) => compatibilityIssueText(issue)).join('\n'), tone: 'warn' };
    if (issues.length > 0) return { text: copy.checkFiles };
    if (room.creator === client.nick) {
      if (room.members.length === 1) return { text: copy.waitingPlayers };
      return awaited.length === 0
        ? { text: copy.everyoneReady, tone: 'ok' }
        : { text: formatMessage(copy.awaiting, { nicks: nameList(awaited) }) };
    }
    if (self?.seat == null) return { text: copy.watching };
    if (!ready) return { text: changed, tone: 'warn' };
    changed = '';
    return { text: formatMessage(copy.guestHint, { nick: room.creator }) };
  }
  function paintMap(room: RoomView): void {
    const item = deps.mapPreview?.(room.settings.world) ?? null;
    if (item !== drawn) {
      drawn = item;
      if (item === null) thumb.replaceChildren();
      else paintMapThumb(thumb, item);
    }
    mapName.textContent = roomMapTitle(deps.worldTitle(room.settings.world), room.settings.mapVersion);
    mapAbout.textContent = [
      ...(room.settings.initialSave === undefined ? [] : [copy.savedGame]),
      ...(item === null ? [] : [listLine(item)]),
    ].join(' · ');
    change.hidden = room.creator !== client.nick || room.state !== 'lobby';
    change.disabled = !connected || changingMap;
    change.setAttribute('aria-busy', String(changingMap));
  }
  function paintFoot(room: RoomView): void {
    const permissions = roomPermissions(room, client.nick, connected);
    const now = sayingOf(room);
    // Set only when they change, for a screen reader would say them again.
    if (saying.textContent !== now.text) saying.textContent = now.text;
    const heard = said === now.text ? '' : said;
    if (news.textContent !== heard) news.textContent = heard;
    saying.className = `network-room__say${now.tone === undefined ? '' : ` network-${now.tone}`}`;
    const host = room.creator === client.nick;
    retry.hidden = !permissions.issues.some(({ kind }) => kind !== 'report');
    retry.disabled = !permissions.interactive;
    ready.hidden = rejoin !== null || host || permissions.self?.seat == null;
    ready.disabled = !permissions.canReady || changingMap;
    ready.textContent = permissions.ready ? copy.withdrawReady : copy.ready;
    ready.setAttribute('aria-pressed', String(permissions.ready));
    ready.className = permissions.ready ? 'main-menu__ghost is-large' : 'main-menu__primary';
    start.hidden = rejoin !== null || !host;
    start.disabled = !permissions.canStart || changingMap;
    // Alone against the computer the game may start, though the room still waits for others.
    start.className = room.members.length === 1 ? 'main-menu__ghost is-large' : 'main-menu__primary';
    if (rejoin !== null) rejoin.disabled = !permissions.canRejoin;
  }
  const view: HostedRoom = {
    element: frame.element,
    update(room: RoomView, online: boolean): void {
      const before = current;
      if (before !== null && before.mapRevision !== room.mapRevision) {
        // What stood there was about the map before, and the same map may come back in another version.
        said = '';
        drawn = undefined;
        changed =
          room.settings.initialSave !== undefined
            ? formatMessage(copy.saveChosen, { nick: room.creator })
            : formatMessage(copy.mapChanged, {
                nick: room.creator,
                map: deps.worldTitle(room.settings.world),
              });
        chat.note(changed);
      }
      if (before !== null) {
        const inside = (of: RoomView, nick: string): boolean =>
          of.members.some((member) => member.nick === nick);
        for (const { nick } of room.members)
          if (!inside(before, nick)) chat.note(formatMessage(copy.joins, { nick }));
        for (const { nick } of before.members)
          if (!inside(room, nick)) chat.note(formatMessage(copy.leaves, { nick }));
      }
      current = room;
      connected = online;
      const permissions = roomPermissions(room, client.nick, connected);
      frame.update(room.settings.name, room.locked);
      // Whatever is changed on the map's seats now would be gone with them.
      seats.update(room, connected && !changingMap);
      observers.update(room, connected && !changingMap);
      settings.update(room, permissions.creator);
      paintMap(room);
      paintFoot(room);
      chat.enable(permissions.interactive);
    },
    observeChat: chat.observe,
    showChat: chat.show,
    rejected(of: string): void {
      if (of === 'setSettings') settings.rejected();
    },
    handOverRules: settings.handOverRules,
    showMapChange(under: boolean): void {
      changingMap = under;
      if (!under) settings.keptMap();
      if (current !== null) view.update(current, connected);
    },
    focusMapChange: () => change.focus(),
    closePalette: seats.closePalette,
    leavePrompt: () =>
      current !== null && (current.members.length > 1 || current.state !== 'lobby') ? placeQuestion() : null,
    notice(text: string): void {
      said = text;
      if (current !== null) paintFoot(current);
    },
    dispose(): void {
      settings.dispose();
      seats.dispose();
      observers.dispose();
      connected = false;
      current = null;
      frame.element.remove();
    },
  };
  return view;
}
