import { RankedReportRequest } from '@open-northland/data';
import type { Auth } from '../../auth/auth.js';
import { NO_CONTENT } from '../../http/answering.js';
import { ClientLimits } from '../../http/client-limits.js';
import { bodyRoute, type JsonRoute } from '../../http/json-routes.js';
import type { Budget } from '../../http/rate-limiter.js';
import { refused } from '../../http/refusal.js';
import type { Ranked } from '../ranked.js';

const HOUR_MS = 3_600_000;
const HOURLY: Budget = { name: 'reports hourly', amount: 10, windowMs: HOUR_MS };
const DAILY: Budget = { name: 'reports daily', amount: 30, windowMs: 24 * HOUR_MS };

export interface ReportRouteOptions {
  readonly auth: Pick<Auth, 'requireSession'>;
  readonly ranked: Ranked;
  readonly steadyNow: () => number;
}

/** `POST /v1/ranked/matches/<id>/report`: anybody signed in may report a player of the match, since its names
 *  and result are open to all. */
export function reportRoute({ auth, ranked, steadyNow }: ReportRouteOptions): JsonRoute {
  const limits = new ClientLimits(steadyNow);
  const path = /^\/v1\/ranked\/matches\/([^/]+)\/report$/;
  return bodyRoute('POST', path, RankedReportRequest, ({ request, params: [id = ''], body }) => {
    const { accountId } = auth.requireSession(request);
    limits.spend([
      { budget: HOURLY, key: accountId },
      { budget: DAILY, key: accountId },
    ]);
    const match = ranked.matches.byId(id);
    if (match === null) throw refused({ error: 'notFound' });
    if (!match.players.some(({ account }) => account === body.player)) throw refused({ error: 'badRequest' });
    ranked.reports.add({
      match: id,
      by: accountId,
      player: body.player,
      reason: body.reason,
      note: body.note.trim(),
    });
    return { status: NO_CONTENT };
  });
}
