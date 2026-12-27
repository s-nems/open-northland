import { formatMessage, messages } from '@open-northland/i18n';
import type { RoomView } from '@open-northland/net-protocol';
import { compatibilityIssueText } from '../../../../net/relay-reason.js';
import { node } from '../../dom.js';
import { createMapDetailsCard } from '../../map-select/card.js';
import { roomChat } from './chat.js';
import { button } from './controls.js';
import { roomMapCard } from './map-card.js';
import { roomMapItem, roomMapTitle, roomPermissions } from './model.js';
import { roomObservers } from './observers.js';
import { roomSeats } from './seats.js';
import { roomSettings } from './settings.js';
import type { HostedRoom, NetworkRoomDeps } from './types.js';

export type { NetworkRoomDeps } from './types.js';

import type { MapSelectItem } from '@open-northland/content/map-source/listing';

export function mountNetworkRoom(deps: NetworkRoomDeps): HostedRoom {
  const { client, copy } = deps;
  let current: RoomView | null = null;
  let connected = false;
  let changingMap = false;
  const element = node('section', 'network-room');
  const heading = node('header', 'network-room__heading');
  const title = node('h1', '', copy.title);
  const identity = node('p', 'network-room__muted');
  const titleGroup = node('div');
  const titleLine = node('div', 'network-room__title-line');
  const compatible = node('p', 'network-room__compatible', copy.compatible);
  compatible.setAttribute('role', 'status');
  compatible.hidden = true;
  const locked = node('span', 'network-room__badge', messages().network.lockedRoom);
  locked.hidden = true;
  titleLine.append(title, locked, compatible);
  titleGroup.append(titleLine, identity);
  heading.append(titleGroup, button(copy.leave, deps.onLeave));
  const noticeLine = node('p', 'network-room__notice');
  noticeLine.setAttribute('role', 'status');
  noticeLine.hidden = true;
  const linkLine = node('p', 'network-room__notice', copy.reconnecting);
  linkLine.hidden = true;
  const seats = roomSeats(deps);
  const settings = roomSettings(deps);
  const body = node('div', 'network-room__body');
  const setup = node('div', 'network-room__setup');
  const preview = createMapDetailsCard();
  preview.root.classList.add('network-room__map-card');
  let previewItem: MapSelectItem | null = null;
  const roster = node('section', 'network-room__card network-room__roster');
  const observers = roomObservers(deps);
  roster.append(node('h3', '', copy.players), seats.root, observers.root);
  const checks = node('section', 'network-room__card network-room__checks');
  const issues = node('div', 'network-room__issues');
  issues.setAttribute('role', 'status');
  const retry = button(copy.retry, deps.onRetryCompatibility);
  checks.append(node('h3', '', copy.compatibility), issues, retry);
  const mapCard = roomMapCard(deps);
  const side = node('div', 'network-room__side');
  const chat = roomChat({ client, copy, room: () => current });
  side.append(mapCard.root, chat.root);
  body.append(roster, side);
  setup.append(settings.root, preview.root);
  const footer = node('footer', 'network-room__actions');
  const guidance = node('div', 'network-room__guidance');
  const mySeat = node('strong');
  const hint = node('p', 'network-room__muted', copy.waiting);
  guidance.append(mySeat, hint);
  const release = button(copy.releaseSeat, () => client.claimSeat(null));
  const ready = button(copy.becomeReady, () => {
    if (current !== null && !ready.disabled)
      client.setReady(!roomPermissions(current, client.nick, connected).ready);
  });
  const start = button(copy.start, () => {
    if (!start.disabled) client.start();
  });
  start.classList.add('network-room__button--primary');
  const rejoin = deps.rejoin === null ? null : button(copy.rejoin, deps.rejoin);
  rejoin?.classList.add('network-room__button--primary');
  footer.append(guidance, release, ready, start, ...(rejoin === null ? [] : [rejoin]));
  element.append(heading, noticeLine, linkLine, checks, body, setup, footer);
  const notice = (text: string): void => {
    noticeLine.textContent = text;
    noticeLine.hidden = text === '';
  };
  const view: HostedRoom = {
    element,
    update(room: RoomView, online: boolean): void {
      if (current !== null && current.mapRevision !== room.mapRevision) {
        // What stood there was about the map before, and the same map may come back in another version.
        notice('');
        previewItem = null;
        chat.note(room.settings.initialSave === undefined ? copy.mapChanged : copy.saveChosen);
      }
      current = room;
      connected = online;
      const permissions = roomPermissions(room, client.nick, connected);
      title.textContent = room.settings.name;
      locked.hidden = !room.locked;
      const mapTitle = roomMapTitle(deps.worldTitle(room.settings.world), room.settings.mapVersion);
      identity.textContent = [copy.title, deps.regionLine(), room.id, mapTitle, client.nick]
        .filter((part) => part !== '')
        .join(' · ');
      linkLine.hidden = connected;
      // Whatever is changed on the map's seats now would be gone with them.
      seats.update(room, connected && !changingMap);
      settings.update(room, permissions.creator);
      mapCard.update(room, permissions.interactive, changingMap);
      const map = deps.mapPreview?.(room.settings.world) ?? null;
      setup.classList.toggle('has-preview', map !== null);
      if (map !== previewItem) {
        previewItem = map;
        if (map === null) preview.hide();
        else preview.show(roomMapItem(map, room.settings.mapVersion));
      }
      observers.update(room, connected && !changingMap);
      issues.replaceChildren(
        ...permissions.issues.map((issue) => node('p', '', compatibilityIssueText(issue))),
      );
      compatible.hidden = permissions.issues.length !== 0;
      checks.hidden = permissions.issues.length === 0;
      retry.disabled = !permissions.interactive;
      chat.enable(permissions.interactive);
      const rejoinable = rejoin !== null;
      release.hidden = rejoinable || permissions.self?.seat == null;
      mySeat.textContent =
        permissions.self?.seat == null
          ? messages().mainMenu.lobby.observerTaken
          : formatMessage(copy.yourSeat, { seat: permissions.self.seat + 1 });
      release.disabled = !permissions.interactive || changingMap || permissions.self?.seat == null;
      ready.hidden = rejoinable || permissions.self?.seat == null;
      ready.disabled = !permissions.canReady;
      ready.textContent = permissions.ready ? copy.withdrawReady : copy.becomeReady;
      ready.setAttribute('aria-pressed', String(permissions.ready));
      start.hidden = rejoinable || room.creator !== client.nick;
      start.disabled = !permissions.canStart || changingMap;
      if (rejoin !== null) rejoin.disabled = !permissions.canRejoin;
      ready.classList.toggle('network-room__button--primary', !permissions.ready);
      hint.textContent = rejoinable
        ? copy.inProgress
        : !connected
          ? copy.reconnecting
          : changingMap
            ? copy.changingMap
            : permissions.self?.seat == null
              ? messages().mainMenu.lobby.observerDetail
              : permissions.issues.length > 0
                ? copy.checkFiles
                : !permissions.ready
                  ? copy.readyHint
                  : permissions.canStart
                    ? copy.hostHint
                    : permissions.creator
                      ? copy.waiting
                      : copy.guestHint;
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
    focusMapChange: mapCard.focus,
    closePalette: seats.closePalette,
    leavePrompt: () => null,
    notice,
    dispose(): void {
      settings.dispose();
      connected = false;
      current = null;
      element.remove();
    },
  };
  return view;
}
