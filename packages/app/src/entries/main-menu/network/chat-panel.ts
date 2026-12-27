import { messages } from '@open-northland/i18n';
import { MAX_CHAT_LENGTH } from '@open-northland/net-protocol';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { node } from '../dom.js';
import { ICON } from './icons.js';

/** How far from its end, in CSS pixels, a log still follows new lines. */
const FOLLOW_SLACK_PX = 32;

interface ChatPanelSpec<Line> {
  /** What the log is called. */
  readonly title: string;
  readonly placeholder: string;
  /** Stands in place of the log as long as nobody has said a thing. */
  readonly empty: string;
  /** Lines kept on screen; older ones scroll away for good. */
  readonly lines: number;
  /** False for words that cannot go out now, which then wait in the field. */
  readonly say: (text: string) => boolean;
  readonly row: (line: Line) => HTMLElement;
  /** The day a line stands under, for a chat that goes over several. */
  readonly day?: (line: Line) => string;
}

/** The chat of the lobby or of a room: the log, and the field that adds to it. */
export function chatPanel<Line>({ title, placeholder, empty, lines, say, row, day }: ChatPanelSpec<Line>) {
  let enabled = false;
  let lastDay = '';
  const root = node('div', 'network-chat');
  const nothing = node('p', 'network-chat__empty', empty);
  const log = node('div', 'network-chat__log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-label', title);
  log.tabIndex = 0;
  const form = node('form', 'network-chat__form');
  const input = quietTextField(node('input', 'network-input'));
  input.type = 'text';
  input.maxLength = MAX_CHAT_LENGTH;
  input.placeholder = placeholder;
  input.setAttribute('aria-label', placeholder);
  const send = node('button', 'main-menu__ghost');
  send.innerHTML = ICON.send;
  send.setAttribute('aria-label', messages().network.send);
  send.title = messages().network.send;
  form.append(input, send);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (enabled && text !== '' && say(text)) input.value = '';
  });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing && event.key === 'Enter') event.preventDefault();
  });
  root.append(nothing, log, form);

  /** Whether the reader is at the newest line, where the log follows the chat. */
  const atEnd = (): boolean => log.scrollHeight - log.scrollTop - log.clientHeight < FOLLOW_SLACK_PX;
  /** The row of `line`, under its day where that is another than the one before. */
  function rowsOf(line: Line): HTMLElement[] {
    const now = day?.(line) ?? '';
    const begins = now !== lastDay;
    lastDay = now;
    return [...(begins ? [node('p', 'network-chat__day', now)] : []), row(line)];
  }
  function append(rows: readonly HTMLElement[], own: boolean): void {
    const follows = own || atEnd();
    nothing.hidden = true;
    log.append(...rows);
    while (log.childElementCount > lines) log.firstElementChild?.remove();
    if (follows) log.scrollTop = log.scrollHeight;
  }
  return {
    root,
    enable(on: boolean): void {
      enabled = on;
      input.disabled = !on;
      send.disabled = !on;
    },
    /** Adds a line; one of the reader's `own` is brought into view. */
    add: (line: Line, own: boolean): void => append(rowsOf(line), own),
    /** Adds a word of the room's own. */
    note: (element: HTMLElement): void => append([element], false),
    /** The whole chat, as the relay replays it to a player arriving or returning. Whoever reads an older line
     *  goes on reading there. */
    show(all: readonly Line[]): void {
      nothing.hidden = all.length > 0;
      const kept = atEnd() ? null : log.scrollTop;
      lastDay = '';
      log.replaceChildren(...all.slice(-lines).flatMap(rowsOf));
      log.scrollTop = kept ?? log.scrollHeight;
    },
  };
}

/** A line of a chat: when it was said, by whom, and the words, which go on under the name. */
export function chatRow(time: HTMLElement, speaker: HTMLElement | null, text: string): HTMLElement {
  const row = node('div', 'network-chat__line');
  const words = node('p');
  if (speaker !== null) words.append(speaker, ' ');
  words.append(text);
  time.classList.add('network-chat__time');
  row.append(time, words);
  return row;
}
