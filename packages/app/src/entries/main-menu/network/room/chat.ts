import { formatClockTime } from '@open-northland/i18n';
import type { ChatLine, RoomView } from '@open-northland/net-protocol';
import { nickColor, seatColorOf } from '../../../../net/nick-color.js';
import { node } from '../../dom.js';
import { chatPanel } from '../chat-panel.js';
import { nickWithFlag } from '../flags/catalog.js';
import { button } from './controls.js';
import type { NetworkRoomCopy, RoomClient } from './types.js';

/** Chat lines kept on screen. */
const CHAT_LOG_LINES = 80;

interface RoomChatDeps {
  readonly client: Pick<RoomClient, 'nick' | 'say'>;
  readonly copy: NetworkRoomCopy;
  /** The room as shown now, for the seat colours of its speakers. */
  readonly room: () => RoomView | null;
}

/** The chat of a room, with the room's own notes among what its members say. */
export function roomChat({ client, copy, room }: RoomChatDeps) {
  const { root, enable, add, show } = chatPanel<ChatLine>({
    block: 'network-room',
    head: node('h3', '', copy.chat),
    empty: node('p', 'network-room__muted', copy.chatEmpty),
    send: button(copy.send, () => undefined),
    texts: { title: copy.chat, placeholder: copy.chatPlaceholder },
    lines: CHAT_LOG_LINES,
    say(text) {
      client.say(text);
      return true;
    },
    row: (line) => chatRow(line, room()),
  });
  return {
    root,
    enable,
    show,
    /** A line of the room's own. */
    note: (text: string): void => add(noteRow(text), false),
    observe: (line: ChatLine): void => add(chatRow(line, room()), line.from === client.nick),
  };
}

function noteRow(text: string): HTMLElement {
  const row = node('p');
  row.append(clock(Date.now()), node('span', 'network-room__muted', text));
  return row;
}

/** A line with its nick in the colour of the seat the speaker holds in `room` as the line is drawn. */
function chatRow(line: ChatLine, room: RoomView | null): HTMLElement {
  const row = node('p');
  const nick = nickWithFlag('strong', '', `${line.from}: `, line.flag);
  const seat = seatColorOf(room, line.from);
  if (seat !== null) nick.style.color = nickColor(seat, 'dark');
  row.append(clock(line.at), nick, document.createTextNode(line.text));
  return row;
}

function clock(at: number): HTMLElement {
  const time = node('time', 'network-room__chat-time', formatClockTime(at));
  time.setAttribute('datetime', new Date(at).toISOString());
  return time;
}
