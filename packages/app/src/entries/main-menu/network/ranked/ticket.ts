import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import type { ApiRefusal } from '@open-northland/client-shell/api/client';
import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import { RANKED_REGIONS, type RankedRegion, type RankedTicketError } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { requireAccount } from '../../account/index.js';
import { problemOf } from '../../account/problems.js';
import { regionName } from '../server/regions.js';

/** Where a player plays from when nothing tells. */
const DEFAULT_REGION: RankedRegion = 'eu';

export type RankedTicketResult =
  | { readonly ok: true; readonly ticket: string }
  | {
      readonly ok: false;
      /** A whole sentence for the player; null when they closed the sign-in window and nothing is to say. */
      readonly text: string | null;
      /** The relay the account still plays a match on, which is why it gets no ticket. */
      readonly matchOn?: string;
      /** Nobody gets one now: ranked games are closed, or the accounts server does not answer. */
      readonly shut?: 'closed' | 'unreachable';
    };

/** What asks for a ticket, in a test's hands. */
export interface TicketServices {
  readonly account: PlayerAccount;
  readonly api: Pick<RankedApi, 'ticket'>;
  readonly signIn: typeof requireAccount;
}

function pageServices(): TicketServices {
  const { account, client } = pageApi();
  return { account, api: new RankedApi(client), signIn: requireAccount };
}

/**
 * A ticket for one entry to a ranked room, or one rematch, on the official relay called `relay`; null is a
 * relay without ranked games. It is good once and for two minutes, so it is asked for right before it is
 * used. A player who is not signed in gets the sign-in window over `anchor` first and goes on from it.
 */
export async function ticketFor(
  anchor: HTMLElement,
  relay: string | null,
  region?: RankedRegion,
  { account, api, signIn }: TicketServices = pageServices(),
): Promise<RankedTicketResult> {
  if (relay === null) return { ok: false, text: messages().networkRanked.status.notHere };
  const known = await account.signedIn();
  if (!known.ok) return refused(known.error);
  const request = { relay, region: region ?? regionOf(relay) };
  if (known.value !== null) {
    const asked = await api.ticket(request);
    if (asked.ok) return { ok: true, ticket: asked.value.ticket };
    // The session ended since, which the account has heard of by now.
    if (asked.error.error !== 'signedOut') return refused(asked.error);
  }
  if ((await signIn(anchor, account)) === null) return { ok: false, text: null };
  const asked = await api.ticket(request);
  return asked.ok ? { ok: true, ticket: asked.value.ticket } : refused(asked.error);
}

const regionOf = (relay: string): RankedRegion =>
  RANKED_REGIONS.find((region) => region === relay) ?? DEFAULT_REGION;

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
