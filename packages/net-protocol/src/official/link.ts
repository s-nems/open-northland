/**
 * How an official relay and the game's accounts server talk: HTTP under `OFFICIAL_PREFIX`, JSON both ways
 * but for a recording, every request signed by the relay's Ed25519 key. `docs/NETWORK.md`, "The official
 * link", is the contract. This package holds no cryptography, so each side signs and checks with its own.
 */

export const OFFICIAL_PREFIX = '/v1/relay/';

/** The routes, as they are signed: an address in front of them, a proxy's path included, is no part. */
export const OFFICIAL_ROUTES = {
  /** `POST` an `OfficialSyncRequest`. */
  sync: `${OFFICIAL_PREFIX}sync`,
  /** `POST` an `OfficialStakesRequest`. */
  stakes: `${OFFICIAL_PREFIX}stakes`,
  /** `PUT` an `OfficialMatchStart`; answers 204. */
  match: (id: string): string => `${OFFICIAL_PREFIX}matches/${id}`,
  /** `PUT` the gzipped recording as `OFFICIAL_RECORDING_TYPE`; answers 204. */
  recording: (id: string): string => `${OFFICIAL_PREFIX}matches/${id}/recording`,
  /** `POST` an `OfficialMatchResult`. */
  result: (id: string): string => `${OFFICIAL_PREFIX}matches/${id}/result`,
} as const;

/** Carried by every request; an answer, a refusal too, carries `time` alone. */
export const OFFICIAL_HEADERS = {
  /** The relay's id. */
  relay: 'x-relay',
  /** The sender's clock in Unix epoch milliseconds. */
  time: 'x-time',
  /** SHA-256 of the body in lower-case hex, of no bytes for a request without one. */
  sha256: 'x-sha256',
  /** The Ed25519 signature of `officialSignedText`, in base64url. */
  signature: 'x-signature',
} as const;

/** How far a request's time may be from the server's clock. */
export const OFFICIAL_CLOCK_TOLERANCE_MS = 60_000;
export const OFFICIAL_RECORDING_TYPE = 'application/gzip';

/** How long a relay offers the server a match it does not take. The server refuses the start of an older one,
 *  so that no relay can add to seasons long past. */
export const OFFICIAL_MATCH_KEPT_MS = 30 * 86_400_000;

/** The most bytes of a JSON body in each direction, above the largest sync: one refused for its size would be sent
 *  again for good. */
export const MAX_OFFICIAL_REQUEST_BYTES = 2 * 1024 * 1024;
export const MAX_OFFICIAL_ANSWER_BYTES = 4 * 1024 * 1024;
/** The most bytes of a recording as sent, compressed. */
export const MAX_OFFICIAL_RECORDING_BYTES = 64 * 1024 * 1024;

export interface OfficialSignedRequest {
  readonly method: string;
  /** One of `OFFICIAL_ROUTES`. */
  readonly path: string;
  readonly time: number;
  readonly sha256: string;
  readonly relay: string;
}

/** What the relay signs. The body stands in it by its hash alone, so the server knows who sends before it
 *  reads one. */
export function officialSignedText({ method, path, time, sha256, relay }: OfficialSignedRequest): string {
  return [method, path, time, sha256, relay].join('\n');
}

/**
 * Every refusal's code and what the relay does about it: send the same `later`, send the match's `start`
 * and then the same, or `never` send it again. The body is `{ error: code }`; what has no known code,
 * a proxy's page say, is worth trying later.
 */
export const OFFICIAL_REFUSALS = {
  /** The server does not list this relay under this key. The operator's to put right. */
  relayRefused: 'later',
  /** The request's time is off by more than the tolerance; the answer's own `x-time` tells by how much. */
  clockOff: 'later',
  rateLimited: 'later',
  busy: 'later',
  internal: 'later',
  /** The body is not the one `x-sha256` names. */
  bodyDamaged: 'later',
  /** The server's disk has no room for the recording. */
  storageFull: 'later',
  /** Nobody told the server of this match. */
  matchUnknown: 'start',
  /** Another relay started a match of this id. */
  matchTaken: 'never',
  /** The match started before the first season, so it counts nowhere. */
  seasonMissing: 'never',
  /** The match started longer ago than `OFFICIAL_MATCH_KEPT_MS`. */
  matchTooOld: 'never',
  /** A player of the match was banned or deleted their account before it started. */
  playerBarred: 'never',
  accountUnknown: 'never',
  badRequest: 'never',
  bodyTooLarge: 'never',
  notFound: 'never',
  methodNotAllowed: 'never',
} as const satisfies Readonly<Record<string, 'later' | 'start' | 'never'>>;
export type OfficialRefusalCode = keyof typeof OFFICIAL_REFUSALS;

/** The code of a refusal's body, null when it names none this build knows. */
export function officialRefusalOf(body: unknown): OfficialRefusalCode | null {
  const code = typeof body === 'object' && body !== null && 'error' in body ? body.error : null;
  return typeof code === 'string' && Object.hasOwn(OFFICIAL_REFUSALS, code)
    ? (code as OfficialRefusalCode)
    : null;
}
