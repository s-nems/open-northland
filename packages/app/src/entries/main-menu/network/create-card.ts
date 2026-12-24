import { errorText } from '@open-northland/client-shell/diag/error-text';
import { formatMessage, messages } from '@open-northland/i18n';
import { MAX_ROOM_NAME_LENGTH, MAX_ROOM_PASSWORD_LENGTH } from '@open-northland/net-protocol';
import { quietPasswordField, quietTextField } from '@open-northland/ui/parts/text-field';
import { node } from '../dom.js';
import { field } from './parts.js';

/** `password`, trimmed, locks the room; it is left out for an open one. */
export interface NewRoom {
  readonly name: string;
  readonly password?: string;
}

/** The card that makes a room by its name and password alone: what it plays is chosen inside. */
export function createRoomCard(create: (room: NewRoom) => Promise<void>) {
  const copy = messages().network;
  const element = node('form', 'network-menu__create');
  const name = quietTextField(node('input'));
  name.maxLength = MAX_ROOM_NAME_LENGTH;
  name.required = true;
  name.value = copy.defaultRoomName;
  const password = quietPasswordField(node('input'));
  password.maxLength = MAX_ROOM_PASSWORD_LENGTH;
  const status = node('p', 'network-menu__notice');
  status.setAttribute('role', 'status');
  const submit = node('button', 'main-menu__primary', copy.create);
  submit.type = 'submit';
  let disposed = false;
  let enabled = true;
  let busy = false;
  const sync = (): void => {
    for (const control of [name, password, submit]) control.disabled = !enabled || busy;
  };
  const run = async (): Promise<void> => {
    if (!enabled || busy || disposed || !element.reportValidity()) return;
    busy = true;
    sync();
    status.textContent = copy.preparing;
    const locked = password.value.trim();
    try {
      await create({ name: name.value.trim(), ...(locked === '' ? {} : { password: locked }) });
      if (!disposed) status.textContent = '';
    } catch (error) {
      if (!disposed) status.textContent = formatMessage(copy.failed, { reason: errorText(error) });
    } finally {
      busy = false;
      if (!disposed) sync();
    }
  };
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    void run();
  });
  element.append(
    node('h2', '', copy.create),
    field(copy.roomName, name),
    field(copy.roomPassword, password),
    node('p', 'network-menu__muted', copy.createHint),
    submit,
    status,
  );
  return {
    element,
    enable(value: boolean) {
      enabled = value;
      sync();
    },
    dispose() {
      disposed = true;
    },
  };
}
