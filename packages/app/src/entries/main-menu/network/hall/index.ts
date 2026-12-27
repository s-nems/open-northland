import { bcp47Tag, formatClockTime, messages } from '@open-northland/i18n';
import type { HallChatLine } from '@open-northland/net-protocol';
import { node, textButton } from '../../dom.js';
import { nameOf } from '../../ranking/player.js';
import { chatPanel, chatRow } from '../chat-panel.js';
import { nickWithFlag } from '../flags/catalog.js';
import { hallCards } from './cards.js';
import './hall.css';
import { chatDay, isOwnLine, type OwnNames } from './model.js';
import { ownStrip } from './own-strip.js';
import { hallPeople } from './people.js';
import type { HallDeps } from './types.js';

/** Chat lines kept on screen; the relay replays at most as many. */
const CHAT_LOG_LINES = 200;
/** How often running clocks and "seen ago" times are rewritten. */
const TICK_MS = 1000;

/** What the lobby has to show: the relay's own word, nothing yet, or that no server is there. */
export type HallState = 'on' | 'connecting' | 'offline';

/**
 * What a player sees outside a room: where they stand, the games, who is there, and the chat; of every region, or
 * of a server of one's own alone.
 * Each part repaints from the client's state when the relay's matching message arrives.
 */
export function networkHall(deps: HallDeps) {
  const copy = messages().network;
  const element = node('div', 'network-view network-hall');
  element.tabIndex = -1;
  const cards = hallCards(deps);
  const own = ownStrip({
    ...deps,
    rival: cards.rival,
    enter: cards.enter,
    flagOf: (nick) => deps.client()?.online.find((player) => player.nick === nick)?.flag,
  });
  const people = hallPeople(deps);
  const tag = bcp47Tag();
  const chat = chatPanel<HallChatLine>({
    title: copy.hallChat,
    placeholder: copy.hallChatPlaceholder,
    empty: copy.hallChatEmpty,
    lines: CHAT_LOG_LINES,
    say(text) {
      // A line said while the link is down would be lost.
      if (!deps.linked()) return false;
      deps.client()?.sayInHall(text);
      return true;
    },
    day: (line) => chatDay(line.at, Date.now(), tag),
    row(line) {
      const self = deps.self();
      const time = node('time', '', formatClockTime(line.at));
      time.dateTime = new Date(line.at).toISOString();
      const speaker = nickWithFlag(
        'strong',
        line.from === null ? 'is-deleted' : '',
        nameOf({ name: line.from }),
        line.flag,
      );
      const row = chatRow(time, speaker, line.text);
      if (isOwnLine(line, self)) row.classList.add('is-own');
      else if (mentions(line.text, self)) row.classList.add('is-mention');
      return row;
    },
  });

  const main = node('div', 'network-column');
  main.append(own.element, cards.element);
  const side = node('section', 'menu-panel network-hall__side');
  side.append(people.element, chat.root);
  const split = node('div', 'network-split');
  split.append(main, side);
  const retry = textButton('main-menu__primary', messages().networkRelay.retry, deps.retry);
  /** Holds why there is no server, where that is known. */
  const why = node('div', 'network-hall__why');
  const offline = node('div', 'network-none');
  offline.append(node('strong', '', copy.noServer), why, retry);
  element.append(split, offline);

  let state: HallState | null = null;
  let today = new Date().getDate();
  const timer = setInterval(() => {
    cards.tick();
    people.tick();
    const now = new Date().getDate();
    if (now === today) return;
    // The days over the lines are told from today.
    today = now;
    if (state === 'on') showChat();
  }, TICK_MS);
  /** The relay's whole chat, as it replays it to a player arriving outside a room. */
  const showChat = (): void => {
    const client = deps.client();
    if (client !== null) chat.show(client.hallChat);
  };
  const focus = (): void => (state === 'offline' ? retry : element).focus();
  /** The relay sent its rooms. Whereabouts name them, so they follow the list. */
  const showRooms = (): void => {
    cards.show();
    own.update();
    people.show();
  };
  const stopPings = deps.pings.subscribe(() => void cards.repaint());

  return {
    element,
    why,
    /** Whether the lobby has the relay's word to show. */
    setState(next: HallState): void {
      if (next === state) return;
      const { activeElement } = document;
      const held = element.contains(activeElement);
      state = next;
      split.hidden = next === 'offline';
      offline.hidden = next !== 'offline';
      if (next === 'connecting') {
        cards.wait();
        people.wait();
        chat.show([]);
      }
      if (held && document.activeElement !== activeElement) focus();
    },
    /** Puts the keyboard on the one thing to press where no server is there, else on the lobby. */
    focus,
    showRooms,
    /** What the lobby says of its rooms and regions, or of ranked games, changed. */
    repaint(): void {
      if (cards.repaint()) people.show();
      own.update();
    },
    showPresence: people.show,
    showChat,
    observeChat: (line: HallChatLine): void => chat.add(line, isOwnLine(line, deps.self())),
    enable(on: boolean): void {
      chat.enable(on);
      cards.enable(on);
      own.enable(on);
    },
    joinRefused: cards.joinRefused,
    get passwordNews(): HTMLElement | null {
      return cards.passwordNews;
    },
    closePassword: cards.closePassword,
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
