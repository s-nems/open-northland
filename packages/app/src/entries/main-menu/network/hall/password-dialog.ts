import { messages } from '@open-northland/i18n';
import { MAX_ROOM_PASSWORD_LENGTH, type RelayReason } from '@open-northland/net-protocol';
import { quietPasswordField } from '@open-northland/ui/parts/text-field';
import { node, textButton } from '../../dom.js';
import { menuDialog } from '../dialog.js';
import type { HallRoom } from './model.js';

interface PasswordDialogDeps {
  readonly anchor: HTMLElement;
  readonly target: HallRoom;
  /** What the room plays. */
  readonly about: string;
  /** Asks to join the room, as it was listed last, with the password. */
  readonly send: (target: HallRoom, password: string) => void;
  readonly closed: () => void;
}

/** Asks for the password of a locked room, and opens at once. It stays until the relay lets the player in. */
export function passwordDialog({ anchor, target, about, send, closed }: PasswordDialogDeps) {
  const copy = messages().network;
  let now = target;
  const { room } = target;
  const dialog = menuDialog({
    anchor,
    title: room.ranked === undefined ? room.name : room.members.join(' - '),
    closed,
  });
  const form = node('form');
  const input = quietPasswordField(node('input', 'network-input'));
  input.maxLength = MAX_ROOM_PASSWORD_LENGTH;
  const refusal = node('span', 'network-bad');
  refusal.setAttribute('role', 'status');
  const field = node('label', 'network-field');
  field.append(node('span', '', copy.joinPassword), input, refusal);
  const join = node('button', 'main-menu__primary is-small', copy.join);
  /** Holds why the player is not in the room yet. */
  const news = node('div', 'network-dialog__news');
  const foot = node('footer', 'menu-panel__foot');
  foot.append(textButton('main-menu__ghost', copy.cancel, dialog.close), join);
  dialog.body.append(node('p', 'network-muted', about), field, news);
  form.append(dialog.body, foot);
  dialog.element.append(form);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const password = input.value.trim();
    if (join.disabled) return;
    if (password === '') input.focus();
    else send(now, password);
  });
  input.addEventListener('keydown', (event) => {
    if (event.isComposing && event.key === 'Enter') event.preventDefault();
  });
  input.addEventListener('input', () => {
    refusal.textContent = '';
    input.removeAttribute('aria-invalid');
  });
  dialog.open();
  return {
    roomId: room.id,
    news,
    /** The list has the room again, maybe from another relay. */
    follow(entry: HallRoom): void {
      if (entry.room.id === room.id) now = entry;
    },
    enable(on: boolean): void {
      join.disabled = !on;
    },
    /** Shows why the relay did not take the password; false for a refusal that is about something else. */
    refused(reason: RelayReason, text: string): boolean {
      if (reason.code !== 'wrongPassword' && reason.code !== 'retryTooSoon') return false;
      refusal.textContent = reason.code === 'wrongPassword' ? messages().account.errors.wrongPassword : text;
      if (reason.code === 'wrongPassword') {
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        input.select();
      }
      return true;
    },
    close: dialog.close,
  };
}
export type PasswordDialog = ReturnType<typeof passwordDialog>;
