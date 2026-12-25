import type { RankedRelay } from '@open-northland/data';
import { bcp47Tag, formatMessage, messages, pluralForm } from '@open-northland/i18n';
import type { SessionWorld } from '@open-northland/lockstep';
import type { RelayClientView } from '@open-northland/net-client';
import {
  type HallChatLine,
  MAX_CHAT_LENGTH,
  MAX_ROOM_PASSWORD_LENGTH,
  type RankedRoomSummary,
  type RelayReason,
  type RoomSummary,
} from '@open-northland/net-protocol';
import { quietPasswordField, quietTextField } from '@open-northland/ui/parts/text-field';
import { node } from '../../dom.js';
import { formatPoints } from '../../ranked/format.js';
import { nameOf } from '../../ranked/player.js';
import { nickWithFlag } from '../flags/catalog.js';
import { button } from '../parts.js';
import type { RelayPing } from '../server/ping.js';
import { regionName } from '../server/regions.js';
import { relayPings } from '../server/relay-pings.js';
import {
  formatAgo,
  formatChatStamp,
  formatPlayed,
  type HallRoom,
  hallRooms,
  isOwnLine,
  type OnlineRow,
  officialRooms,
  onlineRows,
} from './model.js';

/** Chat lines kept on screen; the relay replays at most as many. */
const CHAT_LOG_LINES = 200;
/** A log scrolled this close to its end follows new lines. */
const FOLLOW_SLACK_PX = 32;
/** How often running clocks and "seen ago" times are rewritten. */
const TICK_MS = 1000;
/** The padlock beside a room that asks a password. */
const LOCK_GLYPH =
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 15v2"/></svg>';

export type HallClient = Pick<
  RelayClientView,
  'nick' | 'rooms' | 'remoteRooms' | 'officialRelay' | 'online' | 'recent' | 'hallChat' | 'sayInHall'
>;

export interface HallDeps {
  /** The connected client, null while there is none. */
  readonly client: () => HallClient | null;
  /** The relays ranked games are played on, and whether this one is no such relay. */
  readonly official: () => { readonly relays: readonly RankedRelay[]; readonly notHere: boolean };
  readonly worldTitle: (world: SessionWorld) => string;
  readonly join: (row: HallRoom, password?: string) => void;
  readonly ping: RelayPing;
}

/**
 * What a connected player sees outside a room: the games on the server, who is on it, and its chat.
 * Each part repaints from the client's state when the relay's matching message arrives.
 */
export function networkHall(deps: HallDeps) {
  const copy = messages().network;
  const ranked = messages().networkRanked;
  const pings = relayPings(deps.ping, () => repaintRooms());
  /** Whose list is shown. The next relay's client has none until its first `rooms` message. */
  let listed: HallClient | null = null;
  let enabled = false;
  const joins: HTMLButtonElement[] = [];
  /** Running rooms' clocks, extrapolated from the summary since it arrived. */
  let clocks: { readonly time: HTMLElement; readonly playedMs: number }[] = [];
  let roomsAt = performance.now();
  /** The list `roomsAt` dates; the client holds a new array per `rooms` message. */
  let roomsShown: readonly RoomSummary[] | null = null;
  let ago: { readonly time: HTMLElement; readonly at: number }[] = [];
  /** The room the last join asked for. */
  let joining: string | null = null;
  /** The open password field of a locked room's Join, kept by room id: the list is rebuilt on every
   *  `rooms` message, and the field moves into the new row with its text. */
  let asking: PasswordAsk | null = null;

  const openList = node('div', 'network-menu__rooms');
  const runningList = node('div', 'network-menu__rooms');
  const openCount = node('span', 'network-hall__count');
  const runningCount = node('span', 'network-hall__count');
  const rooms = node('section', 'network-menu__room-list network-hall__games');
  rooms.tabIndex = -1;
  const roomsHead = node('header', 'network-menu__section-head');
  roomsHead.append(node('h2', '', copy.rooms));
  rooms.append(
    roomsHead,
    subhead(copy.openRooms, openCount),
    openList,
    subhead(copy.runningGames, runningCount),
    runningList,
  );
  openList.append(node('p', 'network-menu__muted', copy.loadingRooms));

  const onlineCount = node('span', 'network-hall__count');
  const recentCount = node('span', 'network-hall__count');
  const onlineList = node('ul', 'network-hall__people');
  const recentList = node('ul', 'network-hall__people network-hall__people--recent');
  const recentHead = subhead(copy.recentPlayers, recentCount);
  const players = node('section', 'network-hall__card network-hall__players');
  players.append(
    node('h2', '', copy.players),
    subhead(copy.onlinePlayers, onlineCount),
    onlineList,
    recentHead,
    recentList,
  );

  const chat = node('section', 'network-hall__card network-hall__chat');
  const chatHead = node('header', 'network-hall__chat-head');
  const chatTitle = node('h2', '', copy.hallChat);
  const chatHint = node('p', 'network-menu__muted', copy.hallChatHint);
  chatHead.append(chatTitle, chatHint);
  const log = node('div', 'network-hall__chat-log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-label', copy.hallChat);
  log.tabIndex = 0;
  const chatEmpty = node('p', 'network-hall__chat-empty', copy.hallChatEmpty);
  const form = node('form', 'network-hall__chat-form');
  const input = quietTextField(node('input'));
  input.type = 'text';
  input.maxLength = MAX_CHAT_LENGTH;
  input.placeholder = copy.hallChatPlaceholder;
  input.setAttribute('aria-label', copy.hallChatPlaceholder);
  const send = button(copy.send, () => undefined);
  send.type = 'submit';
  form.append(input, send);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!enabled || text === '') return;
    deps.client()?.sayInHall(text);
    input.value = '';
  });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing && event.key === 'Enter') event.preventDefault();
  });
  chat.append(chatHead, chatEmpty, log, form);

  const tag = bcp47Tag();
  const chatRow = (line: HallChatLine, now: number, nick: string): HTMLElement => {
    const own = isOwnLine(line, nick);
    const row = node('p', own ? 'is-own' : '');
    if (!own && mentions(line.text, nick)) row.classList.add('is-mention');
    const time = node('time', 'network-hall__chat-time', formatChatStamp(line.at, now, tag));
    time.setAttribute('datetime', new Date(line.at).toISOString());
    const speaker = nameOf({ name: line.from });
    row.append(time, nickWithFlag('strong', line.from === null ? 'is-deleted' : '', speaker, line.flag));
    if (line.relay !== undefined) {
      const region = regionName(line.relay);
      const from = node('small', 'network-hall__region', region);
      from.title = formatMessage(ranked.chat.saidOn, { region });
      row.append(from);
    }
    row.append(node('span', '', line.text));
    return row;
  };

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
  const ordinaryFacts = (room: RoomSummary): readonly HTMLElement[] => {
    const members = formatMessage(pluralForm(room.members.length, copy.members, tag), {
      count: room.members.length,
    });
    const capacity = formatMessage(copy.roomCapacity, { members, seats: room.seats });
    const nicks = node('ul', 'network-hall__nicks');
    nicks.append(...room.members.map((nick) => node('li', '', nick)));
    return [node('p', 'network-hall__room-meta', `${deps.worldTitle(room.world)} · ${capacity}`), nicks];
  };
  /** Whom a ranked room is against, on which map and how fast, and where it would be played. */
  const rankedFacts = (
    { room, on }: HallRoom,
    { rating, speed }: RankedRoomSummary,
  ): readonly HTMLElement[] => {
    const meta = node('p', 'network-hall__room-meta');
    const [creator, ...others] = room.members;
    meta.append(node('bdi', 'network-hall__creator', creator));
    const points = formatMessage(ranked.points, { points: formatPoints(rating) });
    meta.append(` · ${points}`);
    for (const nick of others) meta.append(' · ', node('bdi', '', nick));
    meta.append(` · ${deps.worldTitle(room.world)} · ${formatMessage(ranked.speed, { speed })}`);
    if (on === null) return [meta];
    const where = formatMessage(ranked.playsOn, { region: regionName(on.relay) });
    const ms = pings.of(on.url);
    const ping = ms === null ? '' : ` · ${formatMessage(copy.pingMs, { ms })}`;
    return [meta, node('p', 'network-hall__room-meta', `${where}${ping}`)];
  };

  const roomRow = (entry: HallRoom): HTMLElement => {
    const { room } = entry;
    const row = node('div', 'network-menu__room-row network-hall__room');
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
    main.append(name, ...(room.ranked ? rankedFacts(entry, room.ranked) : ordinaryFacts(room)));
    row.append(main);
    // A ranked room has no place to watch from, so a full one is not to be joined.
    if (room.state === 'lobby' && room.ranked !== undefined && room.members.length >= room.seats) {
      row.append(node('span', 'network-hall__badge', ranked.full));
    } else if (room.state === 'lobby') {
      const press = button(copy.join, () => {
        if (!enabled) return;
        if (!room.locked) {
          join(entry);
          return;
        }
        if (asking?.roomId !== room.id) {
          closePassword(null);
          asking = askPassword(entry);
          asking.join = press;
          press.setAttribute('aria-expanded', 'true');
          row.append(asking.form);
        }
        asking.input.focus();
      });
      press.disabled = !enabled;
      joins.push(press);
      row.append(press);
      if (room.locked) press.setAttribute('aria-expanded', String(asking?.roomId === room.id));
      if (asking?.roomId === room.id) {
        asking.target = entry;
        asking.join = press;
        row.append(asking.form);
      }
    } else if (room.playedMs === null) {
      row.append(node('span', 'network-hall__badge', copy.gameLoading));
    } else {
      const clock = node('div', 'network-hall__clock');
      const time = node('time', '', formatPlayed(room.playedMs + performance.now() - roomsAt));
      clock.append(node('span', '', copy.playedFor), time);
      clocks.push({ time, playedMs: room.playedMs });
      row.append(clock);
    }
    return row;
  };

  const whereText = (row: OnlineRow): string => {
    switch (row.where.kind) {
      case 'hall':
        return copy.lookingForGame;
      case 'lobby':
        return formatMessage(copy.inRoom, { room: row.where.room });
      case 'playing':
        return formatMessage(copy.playingIn, { room: row.where.room });
    }
  };

  const tick = (): void => {
    const sinceRooms = performance.now() - roomsAt;
    for (const clock of clocks) clock.time.textContent = formatPlayed(clock.playedMs + sinceRooms);
    const now = Date.now();
    for (const entry of ago) {
      const text = formatAgo(entry.at, now, tag) ?? copy.justNow;
      if (entry.time.textContent !== text) entry.time.textContent = text;
    }
  };
  const timer = setInterval(tick, TICK_MS);

  const showPresence = (): void => {
    const client = deps.client();
    if (client === null) return;
    const now = Date.now();
    const online = onlineRows(client.online, client.rooms, client.nick);
    onlineCount.textContent = String(online.length);
    onlineList.replaceChildren(
      ...online.map((row) => {
        const item = node('li', `is-online is-${row.where.kind}${row.self ? ' is-self' : ''}`);
        const name = nickWithFlag('span', 'network-hall__nick', row.nick, row.flag);
        if (row.self) name.append(node('em', '', copy.you));
        item.append(
          node('i', 'network-hall__dot'),
          name,
          node('span', 'network-hall__where', whereText(row)),
        );
        return item;
      }),
    );
    ago = [];
    recentCount.textContent = String(client.recent.length);
    recentList.replaceChildren(
      ...client.recent.map((player) => {
        const item = node('li', 'is-away');
        const time = node('time', 'network-hall__where', formatAgo(player.at, now, tag) ?? copy.justNow);
        time.setAttribute('datetime', new Date(player.at).toISOString());
        ago.push({ time, at: player.at });
        item.append(node('i', 'network-hall__dot'), node('span', 'network-hall__nick', player.nick), time);
        return item;
      }),
    );
    if (client.recent.length === 0) recentList.append(node('li', 'network-hall__none', copy.noRecentPlayers));
  };

  /** The names or pings of the list changed. */
  function repaintRooms(): void {
    if (listed !== null && deps.client() === listed) showRooms();
  }

  /** The relay sent its rooms. */
  function showRooms(): void {
    const client = deps.client();
    if (client === null) return;
    listed = client;
    const { relays, notHere } = deps.official();
    const own = notHere ? client.rooms.filter(({ ranked }) => ranked === undefined) : client.rooms;
    const { open, running } = hallRooms(own, officialRooms(client.remoteRooms, relays));
    pings.measure(open.flatMap(({ on }) => (on === null ? [] : [on.url])));
    if (client.rooms !== roomsShown) {
      roomsShown = client.rooms;
      roomsAt = performance.now();
    }
    clocks = [];
    joins.length = 0;
    openCount.textContent = String(open.length);
    runningCount.textContent = String(running.length);
    // Detaching the field drops its focus and caret, which the new row then gets back.
    const field = asking?.input;
    const typing =
      field !== undefined && document.activeElement === field
        ? { start: field.selectionStart, end: field.selectionEnd }
        : null;
    if (asking !== null && !open.some(({ room }) => room.id === asking?.roomId))
      closePassword(typing === null ? null : rooms);
    openList.replaceChildren(...open.map(roomRow));
    if (typing !== null && asking !== null) {
      asking.input.focus();
      asking.input.setSelectionRange(typing.start, typing.end);
    }
    if (open.length === 0) {
      const empty = node('div', 'network-menu__empty');
      empty.append(node('h3', '', copy.emptyTitle), node('p', '', copy.empty));
      openList.append(empty);
    }
    runningList.replaceChildren(...running.map(roomRow));
    if (running.length === 0) runningList.append(node('p', 'network-hall__none', copy.noRunningGames));
    // Whereabouts name rooms, so they follow the list.
    showPresence();
  }

  return {
    rooms,
    players,
    chat,
    /** The relay said who it is, or the list of the official ones came: those share one chat. */
    showRelay(): void {
      const shared = deps.client()?.officialRelay != null && !deps.official().notHere;
      chatTitle.textContent = shared ? ranked.chat.title : copy.hallChat;
      chatHint.textContent = shared ? ranked.chat.hint : copy.hallChatHint;
      input.placeholder = shared ? ranked.chat.placeholder : copy.hallChatPlaceholder;
      input.setAttribute('aria-label', input.placeholder);
      log.setAttribute('aria-label', chatTitle.textContent);
    },
    showRooms,
    repaintRooms,
    showPresence,
    /** The relay's whole chat, as it replays it to a player arriving outside a room. */
    showChat(): void {
      const client = deps.client();
      if (client === null) return;
      const now = Date.now();
      const lines = client.hallChat.slice(-CHAT_LOG_LINES);
      chatEmpty.hidden = lines.length > 0;
      log.replaceChildren(...lines.map((line) => chatRow(line, now, client.nick)));
      log.scrollTop = log.scrollHeight;
    },
    observeChat(line: HallChatLine): void {
      const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < FOLLOW_SLACK_PX;
      chatEmpty.hidden = true;
      const nick = deps.client()?.nick ?? '';
      log.append(chatRow(line, Date.now(), nick));
      while (log.childElementCount > CHAT_LOG_LINES) log.firstElementChild?.remove();
      if (atEnd || isOwnLine(line, nick)) log.scrollTop = log.scrollHeight;
    },
    enable(on: boolean): void {
      enabled = on;
      input.disabled = !on;
      send.disabled = !on;
      for (const join of joins) join.disabled = !on;
      if (asking !== null) asking.confirm.disabled = !on;
    },
    /** The relay refused the last join; true when the open password field shows why. Only a password
     *  refusal stays there: any other closes the field, whose row may leave the list on the next
     *  repaint and take the text with it. */
    joinRefused(reason: RelayReason, text: string): boolean {
      if (asking === null || asking.roomId !== joining) return false;
      if (reason.code !== 'wrongPassword' && reason.code !== 'retryTooSoon') {
        closePassword(rooms);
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
    /** Closes the password field, as entering a room or leaving the server does. */
    closePassword(): void {
      closePassword(null);
    },
    dispose(): void {
      clearInterval(timer);
      pings.dispose();
    },
  };
}

interface PasswordAsk {
  readonly roomId: string;
  readonly form: HTMLFormElement;
  readonly input: HTMLInputElement;
  readonly confirm: HTMLButtonElement;
  readonly refusal: HTMLElement;
  /** The room as last listed: after a move to its own relay it is one of the relay's. */
  target: HallRoom;
  /** The room row's Join button, replaced with the row on every repaint. */
  join: HTMLButtonElement | null;
}

function subhead(text: string, count: HTMLElement): HTMLElement {
  const head = node('h3', 'network-hall__subhead', text);
  head.append(count);
  return head;
}

/** Whether `text` names `nick` as a word of its own, in any case. */
function mentions(text: string, nick: string): boolean {
  const at = text.toLocaleLowerCase().indexOf(nick.toLocaleLowerCase());
  if (at < 0) return false;
  const word = /[\p{L}\p{N}_]/u;
  const before = text[at - 1];
  const after = text[at + nick.length];
  return (before === undefined || !word.test(before)) && (after === undefined || !word.test(after));
}
