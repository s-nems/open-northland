import { messages } from '@open-northland/i18n';
import { node, textButton } from '../../dom.js';
import { ICON } from '../icons.js';
import { type RegionPing, regionMark } from '../server/region-mark.js';
import './room.css';

/** Over which region a room is played, by its name, with the player's ping to it. */
export interface RoomRegion {
  readonly name: string;
  readonly ping: RegionPing;
}

interface RoomFrameDeps {
  readonly className?: string;
  readonly region: () => RoomRegion | null;
  readonly chat: HTMLElement;
  readonly leave: () => void;
}

/** What a room of either kind stands in: a head with the way out, and under it the players' part, the chat, and a
 *  panel with what is played and the one thing to do next. */
export function roomFrame({ className = '', region, chat, leave }: RoomFrameDeps) {
  const element = node('section', `network-view network-room ${className}`.trimEnd());
  const head = node('header', 'main-menu__screen-head');
  const title = node('h1', 'main-menu__screen-title');
  const locked = node('span', 'network-room__lock');
  locked.innerHTML = ICON.lock;
  locked.setAttribute('role', 'img');
  locked.setAttribute('aria-label', messages().network.lockedRoom);
  locked.title = messages().network.lockedRoom;
  const played = region();
  const mark = played === null ? null : regionMark(played.name);
  const end = node('div', 'network-head__end');
  if (mark !== null) end.append(mark.element);
  head.append(textButton('main-menu__back', `← ${messages().networkRoom.leave}`, leave), title, locked, end);
  const main = node('div', 'network-column network-room__main');
  const talk = node('section', 'menu-panel network-room__chat');
  talk.append(chat);
  const side = node('aside', 'menu-panel network-room__side');
  const scroll = node('div', 'menu-panel__scroll');
  const foot = node('footer', 'menu-panel__foot');
  side.append(scroll, foot);
  const body = node('div', 'network-room__body');
  body.append(main, talk, side);
  element.append(head, body);
  return {
    element,
    main,
    side,
    scroll,
    foot,
    update(name: string, isLocked: boolean): void {
      if (title.textContent !== name) title.textContent = name;
      title.title = name;
      locked.hidden = !isLocked;
      mark?.show(region()?.ping);
    },
  };
}
