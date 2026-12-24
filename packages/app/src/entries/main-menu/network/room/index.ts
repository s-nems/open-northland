import { formatClockTime, formatMessage, messages } from '@open-northland/i18n';
import { type ChatLine, MAX_CHAT_LENGTH, type RoomView } from '@open-northland/net-protocol';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { nickColor, seatColorOf } from '../../../../net/nick-color.js';
import { compatibilityIssueText } from '../../../../net/relay-reason.js';
import { node } from '../../dom.js';
import { createMapDetailsCard } from '../../map-select/card.js';
import { nickWithFlag } from '../flags/catalog.js';
import { button } from './controls.js';
import { roomMapCard } from './map-card.js';
import { roomMapItem, roomMapTitle, roomPermissions } from './model.js';
import { roomObservers } from './observers.js';
import { roomSeats } from './seats.js';
import { roomSettings } from './settings.js';
import type { NetworkRoomDeps } from './types.js';

export type { NetworkRoomDeps } from './types.js';

import type { MapSelectItem } from '@open-northland/content/map-source/listing';

/** Chat lines kept on screen; older ones scroll away for good. */
const CHAT_LOG_LINES = 80;
/** How far from its end, in CSS pixels, the chat still follows a new line. */
const CHAT_END_SLACK_PX = 32;

export function mountNetworkRoom(deps: NetworkRoomDeps) {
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
  const chat = node('section', 'network-room__card network-room__chat');
  const log = node('div', 'network-room__chat-log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-label', copy.chat);
  log.tabIndex = 0;
  const chatEmpty = node('p', 'network-room__muted', copy.chatEmpty);
  const form = node('form', 'network-room__chat-form');
  const input = node('input');
  input.type = 'text';
  quietTextField(input);
  input.maxLength = MAX_CHAT_LENGTH;
  input.placeholder = copy.chatPlaceholder;
  input.setAttribute('aria-label', copy.chatPlaceholder);
  const send = button(copy.send, () => undefined);
  send.type = 'submit';
  form.append(input, send);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!connected || text === '') return;
    client.say(text);
    input.value = '';
  });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing && event.key === 'Enter') event.preventDefault();
  });
  chat.append(node('h3', '', copy.chat), chatEmpty, log, form);
  side.append(mapCard.root, chat);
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
  function addToLog(row: HTMLElement, own: boolean): void {
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < CHAT_END_SLACK_PX;
    chatEmpty.hidden = true;
    log.append(row);
    while (log.childElementCount > CHAT_LOG_LINES) log.firstElementChild?.remove();
    if (atEnd || own) log.scrollTop = log.scrollHeight;
  }
  const notice = (text: string): void => {
    noticeLine.textContent = text;
    noticeLine.hidden = text === '';
  };
  const view = {
    element,
    update(room: RoomView, online: boolean): void {
      if (current !== null && current.mapRevision !== room.mapRevision) {
        // What stood there was about the map before, and the same map may come back in another version.
        notice('');
        previewItem = null;
        addToLog(noteRow(room.settings.initialSave === undefined ? copy.mapChanged : copy.saveChosen), false);
      }
      current = room;
      connected = online;
      const permissions = roomPermissions(room, client.nick, connected);
      title.textContent = room.settings.name;
      locked.hidden = !room.locked;
      const mapTitle = roomMapTitle(deps.worldTitle(room.settings.world), room.settings.mapVersion);
      identity.textContent = `${copy.title} · ${room.id} · ${mapTitle} · ${client.nick}`;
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
      input.disabled = !permissions.interactive;
      send.disabled = !permissions.interactive;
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
    observeChat(line: ChatLine): void {
      addToLog(chatRow(line, current), line.from === client.nick);
    },
    /** The room's whole log as the relay replays it to a member entering or returning. */
    showChat(lines: readonly ChatLine[]): void {
      chatEmpty.hidden = lines.length > 0;
      log.replaceChildren(...lines.slice(-CHAT_LOG_LINES).map((line) => chatRow(line, current)));
      log.scrollTop = log.scrollHeight;
    },
    rejected(of: string): void {
      if (of === 'setSettings') settings.rejected();
    },
    /** The rules a map change carries on, with every edit the host made; no edit goes out after it until
     *  the room shows the new map or `showMapChange(false)`. */
    handOverRules: settings.handOverRules,
    /** Whether the host's map change is under way: the room cannot start, nor take another, until it ends. */
    showMapChange(under: boolean): void {
      changingMap = under;
      if (!under) settings.keptMap();
      if (current !== null) view.update(current, connected);
    },
    focusMapChange: mapCard.focus,
    closePalette: seats.closePalette,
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

/** A line of the room's own among what the members say. */
function noteRow(text: string): HTMLElement {
  const row = node('p');
  const now = Date.now();
  const time = node('time', 'network-room__chat-time', formatClockTime(now));
  time.setAttribute('datetime', new Date(now).toISOString());
  row.append(time, node('span', 'network-room__muted', text));
  return row;
}

/** A line with its nick in the colour of the seat the speaker holds in `room` as the line is drawn. */
function chatRow(line: ChatLine, room: RoomView | null): HTMLElement {
  const row = node('p');
  const time = node('time', 'network-room__chat-time', formatClockTime(line.at));
  time.setAttribute('datetime', new Date(line.at).toISOString());
  const nick = nickWithFlag('strong', '', `${line.from}: `, line.flag);
  const seat = seatColorOf(room, line.from);
  if (seat !== null) nick.style.color = nickColor(seat, 'dark');
  row.append(time, nick, document.createTextNode(line.text));
  return row;
}
