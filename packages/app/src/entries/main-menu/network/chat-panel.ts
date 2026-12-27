import { MAX_CHAT_LENGTH } from '@open-northland/net-protocol';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { node } from '../dom.js';

/** How far from its end, in CSS pixels, a log still follows new lines. */
const FOLLOW_SLACK_PX = 32;

interface ChatPanelSpec<Line> {
  /** The block of the style sheet that lays the panel out. */
  readonly block: 'network-hall' | 'network-room';
  readonly head: HTMLElement;
  /** Stands in place of the log as long as nobody has said a thing. */
  readonly empty: HTMLElement;
  readonly send: HTMLButtonElement;
  readonly texts: { readonly title: string; readonly placeholder: string };
  /** Lines kept on screen; older ones scroll away for good. */
  readonly lines: number;
  /** False for words that cannot go out now, which then wait in the field. */
  readonly say: (text: string) => boolean;
  readonly row: (line: Line) => HTMLElement;
}

/** The chat of the hall or of a room: the log, and the field that adds to it. */
export function chatPanel<Line>({ block, head, empty, send, texts, lines, say, row }: ChatPanelSpec<Line>) {
  let enabled = false;
  const root = node('section', `${block}__card ${block}__chat`);
  const log = node('div', `${block}__chat-log`);
  log.setAttribute('role', 'log');
  log.tabIndex = 0;
  const form = node('form', `${block}__chat-form`);
  const input = quietTextField(node('input'));
  input.type = 'text';
  input.maxLength = MAX_CHAT_LENGTH;
  send.type = 'submit';
  form.append(input, send);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (enabled && text !== '' && say(text)) input.value = '';
  });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing && event.key === 'Enter') event.preventDefault();
  });
  root.append(head, empty, log, form);

  /** Whether the reader is at the newest line, where the log follows the chat. */
  const atEnd = (): boolean => log.scrollHeight - log.scrollTop - log.clientHeight < FOLLOW_SLACK_PX;
  const name = ({ title, placeholder }: typeof texts): void => {
    log.setAttribute('aria-label', title);
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
  };
  name(texts);

  /** Adds a row; one of the reader's `own` is brought into view. */
  function add(element: HTMLElement, own: boolean): void {
    const follows = own || atEnd();
    empty.hidden = true;
    log.append(element);
    while (log.childElementCount > lines) log.firstElementChild?.remove();
    if (follows) log.scrollTop = log.scrollHeight;
  }
  return {
    root,
    name,
    enable(on: boolean): void {
      enabled = on;
      input.disabled = !on;
      send.disabled = !on;
    },
    add,
    /** The whole chat, as the relay replays it to a player arriving or returning. Whoever reads an older line
     *  goes on reading there. */
    show(all: readonly Line[]): void {
      empty.hidden = all.length > 0;
      const kept = atEnd() ? null : log.scrollTop;
      log.replaceChildren(...all.slice(-lines).map(row));
      log.scrollTop = kept ?? log.scrollHeight;
    },
  };
}
