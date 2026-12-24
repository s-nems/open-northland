import { formatClockTime } from '@open-northland/i18n';
import { type ChatLine, MAX_CHAT_LENGTH, type RoomView } from '@open-northland/net-protocol';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { nickColor, seatColorOf } from '../../../../net/nick-color.js';
import { node } from '../../dom.js';
import { nickWithFlag } from '../flags/catalog.js';
import { button } from './controls.js';
import type { NetworkRoomCopy, RoomClient } from './types.js';

/** Chat lines kept on screen; older ones scroll away for good. */
const CHAT_LOG_LINES = 80;
/** How far from its end, in CSS pixels, the chat still follows a new line. */
const CHAT_END_SLACK_PX = 32;

interface RoomChatDeps {
  readonly client: Pick<RoomClient, 'nick' | 'say'>;
  readonly copy: NetworkRoomCopy;
  /** The room as shown now, for the seat colours of its speakers. */
  readonly room: () => RoomView | null;
}

/** The chat of a room, with the room's own notes among what its members say. */
export function roomChat({ client, copy, room }: RoomChatDeps) {
  let enabled = false;
  const root = node('section', 'network-room__card network-room__chat');
  const log = node('div', 'network-room__chat-log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-label', copy.chat);
  log.tabIndex = 0;
  const empty = node('p', 'network-room__muted', copy.chatEmpty);
  const form = node('form', 'network-room__chat-form');
  const input = quietTextField(node('input'));
  input.type = 'text';
  input.maxLength = MAX_CHAT_LENGTH;
  input.placeholder = copy.chatPlaceholder;
  input.setAttribute('aria-label', copy.chatPlaceholder);
  const send = button(copy.send, () => undefined);
  send.type = 'submit';
  form.append(input, send);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!enabled || text === '') return;
    client.say(text);
    input.value = '';
  });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing && event.key === 'Enter') event.preventDefault();
  });
  root.append(node('h3', '', copy.chat), empty, log, form);

  function add(row: HTMLElement, own: boolean): void {
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < CHAT_END_SLACK_PX;
    empty.hidden = true;
    log.append(row);
    while (log.childElementCount > CHAT_LOG_LINES) log.firstElementChild?.remove();
    if (atEnd || own) log.scrollTop = log.scrollHeight;
  }
  return {
    root,
    enable(on: boolean): void {
      enabled = on;
      input.disabled = !on;
      send.disabled = !on;
    },
    /** A line of the room's own. */
    note: (text: string): void => add(noteRow(text), false),
    observe: (line: ChatLine): void => add(chatRow(line, room()), line.from === client.nick),
    /** The room's whole log as the relay replays it to a member entering or returning. */
    show(lines: readonly ChatLine[]): void {
      empty.hidden = lines.length > 0;
      log.replaceChildren(...lines.slice(-CHAT_LOG_LINES).map((line) => chatRow(line, room())));
      log.scrollTop = log.scrollHeight;
    },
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
