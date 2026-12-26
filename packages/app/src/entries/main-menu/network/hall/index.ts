import { bcp47Tag, formatMessage, messages } from '@open-northland/i18n';
import { type HallChatLine, MAX_CHAT_LENGTH } from '@open-northland/net-protocol';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { formatAgo } from '../../age.js';
import { node } from '../../dom.js';
import { nameOf } from '../../ranked/player.js';
import { nickWithFlag } from '../flags/catalog.js';
import { button } from '../parts.js';
import { regionName } from '../server/regions.js';
import { formatChatStamp, isOwnLine, type OnlineRow, type OwnNames, onlineRows } from './model.js';
import { hallGames, subhead } from './rooms.js';
import type { HallDeps } from './types.js';

/** Chat lines kept on screen; the relay replays at most as many. */
const CHAT_LOG_LINES = 200;
/** A log scrolled this close to its end follows new lines. */
const FOLLOW_SLACK_PX = 32;
/** How often running clocks and "seen ago" times are rewritten. */
const TICK_MS = 1000;

/**
 * What a connected player sees outside a room: the games, who is there, and the chat; of every region, or of
 * a server of one's own alone.
 * Each part repaints from the client's state when the relay's matching message arrives.
 */
export function networkHall(deps: HallDeps) {
  const copy = messages().network;
  const ranked = messages().networkRanked;
  const games = hallGames(deps);
  let enabled = false;
  let ago: { readonly time: HTMLElement; readonly at: number }[] = [];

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
    // A line said while the link is down would be lost, so it waits in the field.
    if (!enabled || text === '' || !deps.linked()) return;
    deps.client()?.sayInHall(text);
    input.value = '';
  });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing && event.key === 'Enter') event.preventDefault();
  });
  chat.append(chatHead, chatEmpty, log, form);

  /** Whether the reader is at the newest line, where the log follows the chat. */
  const atEnd = (): boolean => log.scrollHeight - log.scrollTop - log.clientHeight < FOLLOW_SLACK_PX;

  const tag = bcp47Tag();
  const chatRow = (line: HallChatLine, now: number, self: OwnNames): HTMLElement => {
    const own = isOwnLine(line, self);
    const row = node('p', own ? 'is-own' : '');
    if (!own && mentions(line.text, self)) row.classList.add('is-mention');
    const time = node('time', 'network-hall__chat-time', formatChatStamp(line.at, now, tag));
    time.setAttribute('datetime', new Date(line.at).toISOString());
    const speaker = nameOf({ name: line.from });
    row.append(
      time,
      nickWithFlag('strong', line.from === null ? 'is-deleted' : '', speaker, line.flag),
      node('span', '', line.text),
    );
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
    games.tick();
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
    const { here } = deps.official();
    const online = onlineRows(client.online, client.rooms, client.remoteRooms, deps.self());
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
        if (here !== null)
          item.append(node('span', 'network-hall__region', regionName(row.relay ?? here.id)));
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

  /** The relay sent its rooms. Whereabouts name them, so they follow the list. */
  const showRooms = (): void => {
    games.show();
    showPresence();
  };
  const stopPings = deps.pings.subscribe(() => void games.repaint());

  return {
    rooms: games.element,
    players,
    chat,
    /** The relay said who it is, or the list of the official ones came: those share one chat. */
    showRelay(): void {
      const shared = deps.client()?.officialRelay != null && deps.official().here !== null;
      chatTitle.textContent = shared ? ranked.chat.title : copy.hallChat;
      chatHint.textContent = shared ? ranked.chat.hint : copy.hallChatHint;
      input.placeholder = shared ? ranked.chat.placeholder : copy.hallChatPlaceholder;
      input.setAttribute('aria-label', input.placeholder);
      log.setAttribute('aria-label', chatTitle.textContent);
    },
    showRooms,
    /** What the list says of its rooms and regions changed. */
    repaintRooms(): void {
      if (games.repaint()) showPresence();
    },
    showPresence,
    /** The relay's whole chat, as it replays it to a player arriving outside a room. Whoever reads an older line
     *  goes on reading there. */
    showChat(): void {
      const client = deps.client();
      if (client === null) return;
      const now = Date.now();
      const lines = client.hallChat.slice(-CHAT_LOG_LINES);
      chatEmpty.hidden = lines.length > 0;
      const self = deps.self();
      const kept = atEnd() ? null : log.scrollTop;
      log.replaceChildren(...lines.map((line) => chatRow(line, now, self)));
      log.scrollTop = kept ?? log.scrollHeight;
    },
    observeChat(line: HallChatLine): void {
      const follows = atEnd();
      chatEmpty.hidden = true;
      const self = deps.self();
      log.append(chatRow(line, Date.now(), self));
      while (log.childElementCount > CHAT_LOG_LINES) log.firstElementChild?.remove();
      if (follows || isOwnLine(line, self)) log.scrollTop = log.scrollHeight;
    },
    enable(on: boolean): void {
      enabled = on;
      input.disabled = !on;
      send.disabled = !on;
      games.enable(on);
    },
    joinRefused: games.joinRefused,
    get asksPassword(): boolean {
      return games.asksPassword;
    },
    closePassword: games.closePassword,
    dispose(): void {
      clearInterval(timer);
      stopPings();
    },
  };
}

function mentions(text: string, { nick, account }: OwnNames): boolean {
  return names(text, nick) || (account !== null && names(text, account));
}

/** Whether `text` names `nick` as a word of its own, in any case. `Ania#2` names another connection than `Ania`. */
function names(text: string, nick: string): boolean {
  const at = text.toLocaleLowerCase().indexOf(nick.toLocaleLowerCase());
  if (at < 0) return false;
  const before = text[at - 1] ?? '';
  return !/[\p{L}\p{N}_]/u.test(before) && !/^(?:[\p{L}\p{N}_]|#\d)/u.test(text.slice(at + nick.length));
}
