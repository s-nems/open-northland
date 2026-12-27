import { formatClockTime } from '@open-northland/i18n';
import type { ChatLine, RoomView } from '@open-northland/net-protocol';
import { nickColor, seatColorOf } from '../../../../net/nick-color.js';
import { node } from '../../dom.js';
import { chatPanel, chatRow } from '../chat-panel.js';
import { nickWithFlag } from '../flags/catalog.js';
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
  const { root, enable, add, note, show } = chatPanel<ChatLine>({
    title: copy.chat,
    placeholder: copy.chatPlaceholder,
    empty: copy.chatEmpty,
    lines: CHAT_LOG_LINES,
    say(text) {
      client.say(text);
      return true;
    },
    row: (line) => lineRow(line, room()),
  });
  return {
    root,
    enable,
    show,
    /** A line of the room's own. */
    note(text: string): void {
      const row = chatRow(clock(Date.now()), null, text);
      row.classList.add('is-note');
      note(row);
    },
    observe: (line: ChatLine): void => add(line, line.from === client.nick),
  };
}

/** A line with its nick in the colour of the seat the speaker holds in `room` as the line is drawn. */
function lineRow(line: ChatLine, room: RoomView | null): HTMLElement {
  const nick = nickWithFlag('strong', '', line.from, line.flag);
  const seat = seatColorOf(room, line.from);
  if (seat !== null) nick.style.color = nickColor(seat, 'dark');
  return chatRow(clock(line.at), nick, line.text);
}

function clock(at: number): HTMLElement {
  const time = node('time', '', formatClockTime(at));
  time.setAttribute('datetime', new Date(at).toISOString());
  return time;
}
