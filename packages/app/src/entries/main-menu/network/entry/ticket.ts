import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import type { ApiRefusal } from '@open-northland/client-shell/api/client';
import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import type { RankedTicketError } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { problemOf } from '../../account/problems.js';

/** What lets the player onto an official relay under the name of their account, or why nothing does. */
export type EntryTicket =
  | { readonly ok: true; readonly account: string; readonly nick: string; readonly ticket: string }
  | {
      readonly ok: false;
      /** A whole sentence for the player. */
      readonly text: string;
      /** Nobody is signed in any more, or the server has its accounts switched off by now. */
      readonly signedOut: boolean;
      /** The account is good on other relays, not on the one asked about. */
      readonly relayUnknown: boolean;
    };

export interface EntryTicketServices {
  readonly account: Pick<PlayerAccount, 'id' | 'name' | 'refresh'>;
  readonly api: Pick<RankedApi, 'ticket'>;
}

function pageServices(): EntryTicketServices {
  const { account, client } = pageApi();
  return { account, api: new RankedApi(client) };
}

/** A ticket for coming to the relay at `address`, to be given to that relay alone: whoever has it can come there
 *  as the player. It is good once and for two minutes, so it is asked for right before the connection. */
export async function entryTicketFor(
  address: string,
  { account, api }: EntryTicketServices = pageServices(),
): Promise<EntryTicket> {
  const asked = await api.ticket({ for: 'entry', address });
  if (!asked.ok) return refused(asked.error);
  const { id, name } = asked.value.account;
  // Another tab signed somebody else in, or renamed them.
  if (id !== account.id || name !== account.name) void account.refresh();
  return { ok: true, account: id, nick: name, ticket: asked.value.ticket };
}

function refused(error: ApiRefusal<RankedTicketError>): EntryTicket {
  return {
    ok: false,
    text: wordsOf(error),
    signedOut: error.error === 'signedOut' || error.error === 'notOffered',
    relayUnknown: error.error === 'relayUnknown',
  };
}

function wordsOf(error: ApiRefusal<RankedTicketError>): string {
  const { account, network } = messages();
  switch (error.error) {
    case 'relayUnknown':
      return network.entry.unknownServer;
    case 'notOffered':
      return network.entry.accountsOff;
    // Answers to a ranked ticket alone.
    case 'rankedBanned':
    case 'rankedClosed':
    case 'matchRunning':
      return account.errors.internal;
    default:
      return problemOf(error).text;
  }
}
