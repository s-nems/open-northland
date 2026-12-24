import type { OutgoingHttpHeaders } from 'node:http';
import type { OfficialRefusalCode } from '@open-northland/net-protocol';
import { RefusedError } from '../../http/refusal.js';

const STATUS: Readonly<Record<OfficialRefusalCode, number>> = {
  badRequest: 400,
  relayRefused: 401,
  clockOff: 401,
  notFound: 404,
  matchUnknown: 404,
  methodNotAllowed: 405,
  matchTaken: 409,
  seasonMissing: 409,
  matchTooOld: 409,
  playerBarred: 409,
  accountUnknown: 409,
  bodyTooLarge: 413,
  bodyDamaged: 422,
  rateLimited: 429,
  internal: 500,
  busy: 503,
  storageFull: 507,
};

/** A refusal in the words of the official link. */
export function linkRefused(error: OfficialRefusalCode, headers: OutgoingHttpHeaders = {}): RefusedError {
  return new RefusedError(STATUS[error], { error }, headers);
}

/** For a refusal that passes by itself. */
export function retryLater(error: 'rateLimited' | 'busy' | 'storageFull', seconds: number): RefusedError {
  return linkRefused(error, { 'retry-after': String(seconds) });
}
