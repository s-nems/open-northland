import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { formatMessage, messages } from '@open-northland/i18n';
import { MAX_NICK_LENGTH } from '@open-northland/net-protocol';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { node, textButton } from '../../dom.js';
import { menuDialog } from '../dialog.js';
import { relayAddress } from '../model.js';
import { nickField } from './nick-field.js';

const ADDRESS_EXAMPLE = 'wss://';

interface ServerDialogDeps {
  readonly anchor: HTMLElement;
  readonly player: Pick<PlayerAccount, 'name'>;
  readonly address: string;
  readonly tell: (text: string) => void;
  /** Goes to the server the player named. */
  readonly connect: (url: string) => void;
  readonly closed: () => void;
}

/** Asks for the address of a server of the player's own, and whom they go there as. It stays until the player is on
 *  the server. */
export function serverDialog({ anchor, player, address: known, tell, connect, closed }: ServerDialogDeps) {
  const copy = messages().network;
  const dialog = menuDialog({ anchor, title: copy.entry.ownServer, className: 'network-server', closed });
  const form = node('form');
  const address = quietTextField(node('input', 'network-input'));
  address.type = 'text';
  address.placeholder = ADDRESS_EXAMPLE;
  address.value = known;
  const addressField = node('label', 'network-field');
  addressField.append(node('span', '', copy.server), address);
  const who = nickField(player);
  /** Holds what the player has to know of the connection. */
  const news = node('div', 'network-dialog__news');
  const go = node('button', 'main-menu__primary is-small');
  const foot = node('footer', 'menu-panel__foot');
  foot.append(textButton('main-menu__ghost', copy.cancel, dialog.close), go);
  dialog.body.append(addressField, who.element, news);
  form.append(dialog.body, foot);
  dialog.element.append(form);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const url = relayAddress(address.value);
    if (url === null) {
      address.focus();
      tell(copy.invalidServer);
    } else if (who.take()) connect(url);
    else tell(formatMessage(copy.invalidNick, { max: MAX_NICK_LENGTH }));
  });
  function hold(on: boolean): void {
    const failed = address.disabled && !on;
    address.disabled = on;
    who.lock(on);
    go.disabled = on;
    go.textContent = on ? copy.connecting : copy.connect;
    if (failed) address.focus();
  }
  hold(false);
  dialog.open();
  if (known !== '') who.focus();
  return {
    news,
    /** The connection is being made, or is not. */
    hold,
    close: dialog.close,
  };
}
export type ServerDialog = ReturnType<typeof serverDialog>;
