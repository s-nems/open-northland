import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { messages } from '@open-northland/i18n';
import { linkButton } from '../../account/form.js';
import { openAccount } from '../../account/manage.js';
import { accountPanel } from '../../account/panel.js';
import { signInSteps } from '../../account/sign-in.js';
import { node } from '../../dom.js';
import type { OwnRanking } from '../ranked/play.js';
import { type ComesAs, entryForm } from './form.js';

/** What the way onto a server asks for: a sign-in, or the button that leads there by the account or by a nick.
 *  `waiting` is for a server not known yet to be official or not. */
export type EntryView = 'waiting' | 'signIn' | ComesAs;

export interface EntrySituation {
  /** Undefined for an address nobody has told of yet whether an official relay is there. */
  readonly official: boolean | undefined;
  /** Whether the accounts server has accounts, as it said last; undefined until it did. */
  readonly accounts: boolean | undefined;
  readonly signedIn: boolean;
}

export function entryView({ official, accounts, signedIn }: EntrySituation): EntryView {
  if (official === false || accounts === false) return 'nick';
  if (official === undefined) return 'waiting';
  return signedIn ? 'account' : 'signIn';
}

export interface NetworkEntryDeps {
  readonly initialAddress: string | null;
  readonly player: PlayerAccount;
  /** Whether an official relay is at the address, undefined while nobody told yet. */
  readonly isOfficial: (address: string) => boolean | undefined;
  readonly ranking: () => OwnRanking | null | undefined;
  /** The way in by an account, which the player had before them, is now one by a nick. */
  readonly accountsGone: () => void;
  readonly enter: () => void;
  readonly giveUp: () => void;
}

/** The first screen of multiplayer. */
export function networkEntry(deps: NetworkEntryDeps) {
  const { player, isOfficial } = deps;
  const copy = messages();
  const element = node('div');
  const form = entryForm({
    ...deps,
    openAccount: () => openAccount(element, player),
    serverChanged: () => update(),
  });
  const foot = node('p', 'account-window__foot', `${copy.network.entry.ownAddress} `);
  foot.append(linkButton(copy.network.entry.withoutAccount, () => form.nameServer()));
  const panelNotice = node('div', 'network-entry__notice');
  const panel = accountPanel({ notice: panelNotice, foot, closed: () => update() });
  const waiting = node('section', 'network-menu__connection network-entry');
  const waitingText = node('p', 'account-window__waiting', copy.account.connecting);
  waitingText.setAttribute('role', 'status');
  waiting.append(node('h2', 'network-entry__title', copy.network.welcome), waitingText);

  let on = false;
  let view: EntryView | null = null;
  /** How the player goes to the server a connection is being made to. */
  let going: ComesAs | null = null;
  let told: HTMLElement | null = null;
  const learnAccounts = async (): Promise<void> => {
    if ((await player.features()).ok) update();
  };
  const showNotice = (): void => {
    const slot = view === 'signIn' ? panelNotice : form.notice;
    if (told !== null && told.parentElement !== slot) slot.append(told);
  };

  /** Null is the official lobby. */
  const isOfficialServer = (address: string | null): boolean | undefined =>
    address === null || isOfficial(address);
  function update(): void {
    const accounts = player.offered;
    if (accounts === undefined) void learnAccounts();
    form.showStanding(deps.ranking());
    const official = isOfficialServer(form.server());
    const next = on ? (going ?? entryView({ official, accounts, signedIn: player.name !== null })) : null;
    if (next === view) return;
    const before = view;
    view = next;
    if (before === 'signIn') panel.dispose();
    switch (next) {
      case null:
        element.replaceChildren();
        return;
      case 'waiting':
        element.replaceChildren(waiting);
        return;
      case 'signIn':
        showNotice();
        element.replaceChildren(panel.element);
        signInSteps(panel, player, { title: copy.network.welcome, why: copy.network.entry.why });
        return;
      default:
        showNotice();
        form.come(next);
        element.replaceChildren(form.element);
        if (before !== null && before !== 'waiting') form.focus();
        if (next === 'nick' && official === true && (before === 'signIn' || before === 'account'))
          deps.accountsGone();
    }
  }
  const stop = player.subscribe(update);

  return {
    element,
    form,
    update,
    /** The entry is what the player sees, or it is not. */
    show(shown: boolean): void {
      on = shown;
      if (!shown) told = null;
      update();
    },
    /** A connection is being made, by a player who comes as `as`; null for none. */
    hold(as: ComesAs | null): void {
      going = as;
      form.lock(as !== null);
      update();
    },
    /** Holds what is to be told as long as the entry is shown. */
    placeNotice(notice: HTMLElement): void {
      told = notice;
      showNotice();
    },
    /** Whether the player goes to the server at `address`, null for the official lobby, by their account. */
    needsAccount: (address: string | null): boolean =>
      isOfficialServer(address) === true && player.offered !== false,
    stepBack: (): boolean => view === 'signIn' && panel.stepBack(),
    focus(): void {
      if (view === 'signIn') panel.focus();
      else if (view === 'account' || view === 'nick') form.focus();
    },
    dispose(): void {
      stop();
      on = false;
      panel.dispose();
      form.dispose();
    },
  };
}
