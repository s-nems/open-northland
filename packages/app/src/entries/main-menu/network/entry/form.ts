import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { formatMessage, messages } from '@open-northland/i18n';
import { MAX_NICK_LENGTH } from '@open-northland/net-protocol';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { linkButton } from '../../account/form.js';
import { node } from '../../dom.js';
import { formatPoints } from '../../ranked/format.js';
import { flagPicker } from '../flags/picker.js';
import { relayAddress } from '../model.js';
import { button, field } from '../parts.js';
import type { OwnRanking } from '../ranked/play.js';

const NICK_INPUT_ID = 'network-menu-nick';
const ADDRESS_EXAMPLE = 'wss://';

/** Whom the player comes as: the account, whose name needs no field, or a nick they type. */
export type ComesAs = 'account' | 'nick';

export interface EntryFormDeps {
  /** The server a link opened the game with. */
  readonly initialAddress: string | null;
  /** Whether an official relay is at the address, undefined while nobody told yet. */
  readonly isOfficial: (address: string) => boolean | undefined;
  readonly player: Pick<PlayerAccount, 'name' | 'subscribe'>;
  readonly openAccount: () => void;
  /** The player goes somewhere else now. */
  readonly serverChanged: () => void;
  readonly enter: () => void;
  /** Gives the connection being made up. */
  readonly giveUp: () => void;
}

/** Whom the player goes in as and the button that leads there: into the lobby of the official relays, or onto a
 *  server they name by its address. */
export function entryForm(deps: EntryFormDeps) {
  const { initialAddress, isOfficial, player } = deps;
  const copy = messages().network;
  const storedCustom = readStoredSettings().netCustomRelayUrl;
  const address = quietTextField(node('input'));
  address.type = 'text';
  address.placeholder = ADDRESS_EXAMPLE;
  address.value = initialAddress ?? storedCustom ?? '';
  /** The player names a server; otherwise the button leads into the official lobby. */
  let byAddress = address.value !== '';
  let comesAs: ComesAs = 'nick';

  const rememberServer = (): void => {
    if (byAddress && relayAddress(address.value) === null) return;
    const own = byAddress && isOfficial(address.value) !== true;
    patchStoredSettings({ netCustomRelayUrl: own ? address.value.trim() : null });
  };
  address.addEventListener('change', () => {
    rememberServer();
    deps.serverChanged();
  });

  const nick = quietTextField(node('input'));
  nick.id = NICK_INPUT_ID;
  nick.value = readStoredSettings().netNick ?? '';
  nick.maxLength = MAX_NICK_LENGTH;
  nick.setAttribute('autocomplete', 'nickname');
  let nameGiven = '';
  /** Fills in the name of the account, where the player goes by no other nick. */
  const nameNick = (): void => {
    name.textContent = player.name ?? '';
    if (nick.value !== '' && nick.value !== nameGiven) return;
    nameGiven = player.name ?? '';
    nick.value = nameGiven;
  };
  const flag = flagPicker();

  const name = node('bdi');
  const mark = node('span', 'network-entry__mark', '✓');
  mark.setAttribute('aria-hidden', 'true');
  const nameLine = node('div', 'network-entry__name');
  const as = node('div');
  as.append(node('p', 'network-menu__muted', copy.entry.playAs), nameLine);
  const points = node('strong', 'network-entry__points');
  const place = node('span', 'network-menu__muted');
  const standing = node('div', 'network-entry__standing');
  standing.hidden = true;
  standing.append(points, place);
  const who = node('div', 'network-entry__who');
  who.append(as, standing);

  // Only the nick takes the <label>, which would otherwise open the flag list on a click of its caption.
  const nickField = node('div', 'network-menu__field');
  const nickCaption = node('label', '', copy.nick);
  nickCaption.htmlFor = NICK_INPUT_ID;
  const nickLine = node('div', 'network-menu__nick-line');
  nickField.append(nickCaption, nickLine);

  const addressField = field(copy.server, address);
  const notice = node('div', 'network-entry__notice');
  const connect = node('button', 'main-menu__primary network-entry__enter');
  connect.type = 'submit';
  const giveUp = button(copy.disconnect, deps.giveUp);
  const account = linkButton(copy.entry.account, deps.openAccount);
  const otherServer = linkButton(copy.entry.otherServer, () => nameServer());
  const officialLobby = linkButton(copy.entry.officialLobby, () => {
    byAddress = false;
    rememberServer();
    show();
    deps.serverChanged();
  });
  const links = node('div', 'account-window__links');
  links.append(account, node('span'), otherServer, officialLobby);
  const element = node('form', 'network-menu__connection network-entry');
  element.append(
    node('h2', 'network-entry__title', copy.welcome),
    who,
    addressField,
    nickField,
    notice,
    connect,
    giveUp,
    links,
  );
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    deps.enter();
  });

  function show(): void {
    const ofAccount = comesAs === 'account';
    who.hidden = !ofAccount;
    account.hidden = !ofAccount;
    nickField.hidden = ofAccount;
    // A field nobody sees must not hold the form back.
    nick.required = !ofAccount;
    if (ofAccount) nameLine.replaceChildren(flag.element, name, mark);
    else nickLine.replaceChildren(nick, flag.element);
    addressField.hidden = !byAddress;
    otherServer.hidden = byAddress;
    officialLobby.hidden = !byAddress;
    lock(address.disabled);
  }
  function lock(connecting: boolean): void {
    for (const input of [address, nick, connect, account, otherServer, officialLobby])
      input.disabled = connecting;
    flag.setDisabled(connecting);
    giveUp.hidden = !connecting;
    connect.textContent = connecting
      ? copy.connecting
      : comesAs === 'account'
        ? copy.entry.enter
        : copy.connect;
  }
  /** Asks for an address of the player's own. */
  function nameServer(): void {
    byAddress = true;
    const last = readStoredSettings().netCustomRelayUrl ?? '';
    address.value = isOfficial(last) === true ? '' : last;
    show();
    deps.serverChanged();
    address.focus();
  }
  nameNick();
  const stopNaming = player.subscribe(nameNick);
  show();
  return {
    element,
    address,
    nick,
    flag,
    /** The address the player names, as typed; null for the official lobby. */
    server: (): string | null => (byAddress ? address.value : null),
    /** Holds what is to be told over the button. */
    notice,
    nameServer,
    rememberServer,
    lock,
    come(as: ComesAs): void {
      comesAs = as;
      show();
    },
    /** Where the account stands this season; nothing without a match in it. */
    showStanding(own: OwnRanking | null | undefined): void {
      const now = own?.standing ?? null;
      standing.hidden = now === null;
      if (now === null) return;
      points.textContent = formatPoints(now.rating);
      place.textContent = formatMessage(messages().networkRanked.own.place, { place: now.place });
    },
    /** Shows where the screen went by itself, which the player did not choose for good: to the server at `url`,
     *  null for the official lobby. */
    showServer(url: string | null): void {
      byAddress = url !== null;
      address.value = url ?? '';
      show();
    },
    focus(): void {
      const empty = byAddress && address.value.trim() === '';
      (empty ? address : comesAs === 'account' ? connect : nick).focus();
    },
    dispose: stopNaming,
  };
}
