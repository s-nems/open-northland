import type { ApiRefusal } from '@open-northland/client-shell/api/client';
import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import type { RankedRegion, RankedTicketError } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { problemOf } from '../../account/problems.js';
import { regionName } from '../../region-name.js';

export type RankedTicketResult =
  | { readonly ok: true; readonly ticket: string }
  | {
      readonly ok: false;
      /** A whole sentence for the player. */
      readonly text: string;
      /** The relay the account still plays a match on, which is why it gets no ticket. */
      readonly matchOn?: string;
      /** Nobody gets one now: ranked games are closed, or the accounts server does not answer. */
      readonly shut?: 'closed' | 'unreachable';
    };

/**
 * A ticket for one entry to a ranked room on the relay at `address`. Give it to that relay alone, since whoever
 * has it can play as the player there. The server knows which relays are official; a relay's own word on it
 * counts for nothing. The ticket is good once and for two minutes, so it is asked for right before it is used.
 */
export async function ticketFor(
  address: string,
  region?: RankedRegion,
  api: Pick<RankedApi, 'ticket'> = new RankedApi(pageApi().client),
): Promise<RankedTicketResult> {
  const asked = await api.ticket({
    for: 'ranked',
    address,
    ...(region === undefined ? {} : { region }),
  });
  return asked.ok ? { ok: true, ticket: asked.value.ticket } : refused(asked.error);
}

function refused(error: ApiRefusal<RankedTicketError>): RankedTicketResult {
  const { entering, status } = messages().networkRanked;
  switch (error.error) {
    case 'rankedBanned':
      return { ok: false, text: entering.banned };
    case 'rankedClosed':
      return { ok: false, text: status.closed, shut: 'closed' };
    case 'unreachable':
      return { ok: false, text: status.unreachable, shut: 'unreachable' };
    case 'relayUnknown':
      return { ok: false, text: status.notHere };
    case 'matchRunning': {
      const { relay } = error;
      return {
        ok: false,
        text: formatMessage(entering.matchRunning, { region: regionName(relay) }),
        matchOn: relay,
      };
    }
    default:
      return { ok: false, text: problemOf(error).text };
  }
}
