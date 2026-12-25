import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import type { ApiRefusal } from '@open-northland/client-shell/api/client';
import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import type { RankedTicketError } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { problemOf } from '../../account/problems.js';

/** What lets the player onto an official relay under the name of their account, or why nothing does. */
export type EntryTicket =
  | { readonly ok: true; readonly nick: string; readonly ticket: string }
  | {
      readonly ok: false;
      /** A whole sentence for the player. */
      readonly text: string;
      /** Nobody is signed in, or not any more. */
      readonly signedOut: boolean;
    };

export interface EntryTicketServices {
  readonly account: Pick<PlayerAccount, 'signedIn'>;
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
  const known = await account.signedIn();
  if (!known.ok) return refused(known.error);
  if (known.value === null) return refused({ error: 'signedOut' });
  const asked = await api.ticket({ for: 'entry', address });
  return asked.ok ? { ok: true, nick: known.value.name, ticket: asked.value.ticket } : refused(asked.error);
}

function refused(error: ApiRefusal<RankedTicketError>): EntryTicket {
  return { ok: false, text: wordsOf(error), signedOut: error.error === 'signedOut' };
}

function wordsOf(error: ApiRefusal<RankedTicketError>): string {
  const { account, network } = messages();
  switch (error.error) {
    case 'relayUnknown':
      return network.entry.unknownServer;
    // Answers to a ranked ticket alone.
    case 'rankedBanned':
    case 'rankedClosed':
    case 'matchRunning':
      return account.errors.internal;
    default:
      return problemOf(error).text;
  }
}
