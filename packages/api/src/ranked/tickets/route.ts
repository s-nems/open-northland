import { randomBytes } from 'node:crypto';
import {
  type RankedTicketAnswer,
  type RankedTicketError,
  RankedTicketRequest,
  rankedRelayAt,
} from '@open-northland/data';
import {
  type OfficialTicket,
  type RankedStanding,
  TICKET_LIFETIME_MS,
  TICKET_VERSION,
} from '@open-northland/net-protocol';
import type { Auth } from '../../auth/auth.js';
import { ClientLimits } from '../../http/client-limits.js';
import { bodyRoute, type JsonAnswer, type JsonRoute, OK } from '../../http/json-routes.js';
import type { Budget } from '../../http/rate-limiter.js';
import { RefusedError } from '../../http/refusal.js';
import type { OfficialRelay } from '../link/relays.js';
import type { Ranked } from '../ranked.js';
import type { TicketKey } from './ticket-key.js';

const NONCE_BYTES = 16;
/** A player who looks around asks for one per relay and ranked room. */
const TICKETS: Budget = { name: 'tickets', amount: 60, windowMs: 10 * 60_000 };

type Shown = Omit<RankedStanding, 'account' | 'name'>;
type OwnRefusal = Exclude<RankedTicketError, { error: 'rateLimited' | 'busy' }>;
const STATUS = {
  relayUnknown: 404,
  rankedBanned: 403,
  rankedClosed: 409,
  matchRunning: 409,
} as const satisfies Partial<Record<OwnRefusal['error'], number>>;

function ticketRefused(body: Extract<OwnRefusal, { error: keyof typeof STATUS }>): RefusedError {
  return new RefusedError(STATUS[body.error], body);
}

export interface TicketRouteOptions {
  readonly auth: Pick<Auth, 'requireSession'>;
  readonly ranked: Ranked;
  readonly relays: readonly OfficialRelay[];
  readonly key: TicketKey;
  readonly steadyNow: () => number;
}

/** `POST /v1/ranked/tickets`: what lets a signed-in player onto one relay, or into a ranked room there. */
export function ticketRoute({ auth, ranked, relays, key, steadyNow }: TicketRouteOptions): JsonRoute {
  const limits = new ClientLimits(steadyNow);
  return bodyRoute('POST', /^\/v1\/ranked\/tickets$/, RankedTicketRequest, async ({ request, body }) => {
    const { accountId: asked } = auth.requireSession(request);
    limits.spend([{ budget: TICKETS, key: asked }]);
    const relay = rankedRelayAt(relays, body.address);
    if (relay === null) throw ticketRefused({ error: 'relayUnknown' });
    const { players, matches } = ranked;
    const issue = (account: string, use: { for: 'entry' } | ({ for: 'ranked' } & Shown)): JsonAnswer => {
      const name = players.name(account) ?? '';
      const exp = ranked.now() + TICKET_LIFETIME_MS;
      const ticket: OfficialTicket = {
        v: TICKET_VERSION,
        ...use,
        account,
        name,
        relay: relay.id,
        exp,
        nonce: randomBytes(NONCE_BYTES).toString('base64url'),
      };
      const answer: RankedTicketAnswer = {
        ticket: key.seal(ticket),
        expiresAt: new Date(exp).toISOString(),
        account: { id: account, name },
      };
      return { status: OK, body: answer };
    };
    if (body.for === 'entry') return issue(asked, { for: 'entry' });
    const open = await ranked.open();
    // The session may have ended with its account while the settings were read.
    const { accountId: account } = auth.requireSession(request);
    if (players.isBanned(account)) throw ticketRefused({ error: 'rankedBanned' });
    if (open === null) throw ticketRefused({ error: 'rankedClosed' });
    const running = matches.runningOf(account);
    if (running !== null && running.relay !== relay.id) {
      throw ticketRefused({ error: 'matchRunning', match: running.id, relay: running.relay });
    }
    const season = open.season.id;
    players.setRegion(season, account, body.region ?? players.region(season, account) ?? relay.region);
    return issue(account, { for: 'ranked', ...players.shown(season, account) });
  });
}
