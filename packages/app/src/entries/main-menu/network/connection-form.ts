import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { pageApi } from '@open-northland/client-shell/api/page';
import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { messages } from '@open-northland/i18n';
import { MAX_NICK_LENGTH } from '@open-northland/net-protocol';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { node } from '../dom.js';
import { flagPicker } from './flags/picker.js';
import { relayAddress } from './model.js';
import { button, field } from './parts.js';
import { regionPicker } from './server/picker.js';
import { pingRelay, type RelayPing } from './server/ping.js';
import { DEFAULT_RELAY_REGION, relayRegionAt } from './server/regions.js';

const NICK_INPUT_ID = 'network-menu-nick';

export function connectionForm(
  initialAddress: string | null,
  onDisconnect: () => void,
  ping: RelayPing = pingRelay,
  player: Pick<PlayerAccount, 'name' | 'subscribe'> = pageApi().account,
) {
  const copy = messages().network;
  const address = node('input');
  address.type = 'text';
  quietTextField(address);
  const storedCustom = readStoredSettings().netCustomRelayUrl;
  address.value = initialAddress ?? storedCustom ?? DEFAULT_RELAY_REGION.url;
  /** Entry follows the fastest region until the player names a server: a click, an edit, a URL. */
  let followFastest = initialAddress === null && storedCustom === null;
  const rememberAddress = (): void => {
    if (relayAddress(address.value) === null) return;
    patchStoredSettings({
      netCustomRelayUrl: relayRegionAt(address.value) === undefined ? address.value.trim() : null,
    });
  };
  const serverName = node('p', 'network-menu__eyebrow');
  const describeServer = (): void => {
    serverName.textContent = relayRegionAt(address.value) ? copy.officialServer : copy.customServer;
    picker.select(relayRegionAt(address.value)?.id);
  };
  const useRegion = (url: string): void => {
    address.value = url;
    describeServer();
    rememberAddress();
  };
  const picker = regionPicker(
    ping,
    (region) => {
      followFastest = false;
      useRegion(region.url);
    },
    (fastest) => {
      if (followFastest && fastest !== undefined && !address.disabled) address.value = fastest.url;
      describeServer();
    },
  );
  address.addEventListener('change', rememberAddress);
  address.addEventListener('input', () => {
    followFastest = false;
    describeServer();
  });
  const nick = quietTextField(node('input'));
  nick.value = readStoredSettings().netNick ?? '';
  nick.maxLength = MAX_NICK_LENGTH;
  nick.required = true;
  nick.setAttribute('autocomplete', 'nickname');
  let nameGiven = '';
  /** Fills in the name of the account, where the player goes by no other nick. */
  const nameNick = (): void => {
    if (nick.value !== '' && nick.value !== nameGiven) return;
    nameGiven = player.name ?? '';
    nick.value = nameGiven;
  };
  nameNick();
  const stopNaming = player.subscribe(nameNick);
  const flag = flagPicker();
  const form = node('form', 'network-menu__connection');
  describeServer();
  const intro = node('div', 'network-menu__intro');
  intro.append(node('h2', '', copy.welcome), serverName);
  const advanced = node('details', 'network-menu__advanced');
  advanced.open = relayRegionAt(address.value) === undefined;
  const resetServer = button(copy.resetServer, () =>
    useRegion((picker.fastest() ?? DEFAULT_RELAY_REGION).url),
  );
  advanced.append(
    node('summary', '', copy.advanced),
    node('p', 'network-menu__muted', copy.serverHint),
    field(copy.server, address),
    resetServer,
  );
  const account = node('div', 'network-menu__account');
  const accountName = node('strong');
  accountName.setAttribute('role', 'status');
  const connect = node('button', 'main-menu__primary', copy.connect);
  connect.type = 'submit';
  const disconnect = button(copy.disconnect, onDisconnect);
  // Not a <label>: a label around the region buttons would click the first one.
  const region = node('div', 'network-menu__field');
  region.append(node('span', '', copy.serverRegion), picker.element);
  // The flag sits after the nick on its line. Only the nick takes the <label>, which would otherwise
  // open the flag list on a click of its caption.
  nick.id = NICK_INPUT_ID;
  const nickField = node('div', 'network-menu__field');
  const nickCaption = node('label', '', copy.nick);
  nickCaption.htmlFor = NICK_INPUT_ID;
  const nickLine = node('div', 'network-menu__nick-line');
  nickLine.append(nick, flag.element);
  nickField.append(nickCaption, nickLine);
  form.append(intro, region, nickField, connect, advanced);
  const server = node('span', 'network-menu__server');
  account.append(accountName, server, disconnect);
  return {
    form,
    account,
    accountName,
    server,
    address,
    nick,
    flag,
    advanced,
    resetServer,
    connect,
    disconnect,
    rememberAddress,
    /** Shows the server the screen went to by itself, which the player did not choose for good. */
    showAddress(url: string): void {
      followFastest = false;
      address.value = url;
      describeServer();
    },
    fastest: picker.fastest,
    lockServer(locked: boolean): void {
      address.disabled = locked;
      resetServer.disabled = locked;
      picker.setDisabled(locked);
    },
    dispose(): void {
      stopNaming();
      picker.dispose();
    },
  };
}
