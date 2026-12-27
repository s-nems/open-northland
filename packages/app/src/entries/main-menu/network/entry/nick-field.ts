import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import { messages } from '@open-northland/i18n';
import { MAX_NICK_LENGTH } from '@open-northland/net-protocol';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { rememberFlag, rememberNick } from '../../../../net/identity.js';
import { node } from '../../dom.js';
import { flagPicker } from '../flags/picker.js';
import { validNetworkNick } from '../model.js';

let fields = 0;

/** The nick and the flag a player goes by where no account says who they are. */
export function nickField(player: Pick<PlayerAccount, 'name'>) {
  const input = quietTextField(node('input', 'network-input'));
  input.id = `network-nick-${++fields}`;
  input.value = readStoredSettings().netNick ?? player.name ?? '';
  input.maxLength = MAX_NICK_LENGTH;
  input.setAttribute('autocomplete', 'nickname');
  const flag = flagPicker();
  // Only the nick takes the <label>, which would otherwise open the flag list on a click of its caption.
  const caption = node('label', '', messages().network.nick);
  caption.htmlFor = input.id;
  const line = node('div', 'network-nick-line');
  line.append(input, flag.element);
  const element = node('div', 'network-field');
  element.append(caption, line);
  return {
    element,
    /** Keeps what was typed for this server and the next ones; false for a nick that no server takes. */
    take(): boolean {
      const nick = input.value.trim();
      if (!validNetworkNick(nick)) {
        input.focus();
        return false;
      }
      rememberNick(nick);
      rememberFlag(flag.value());
      return true;
    },
    lock(on: boolean): void {
      input.disabled = on;
      flag.setDisabled(on);
    },
    focus: (): void => input.focus(),
  };
}
