import type { OutgoingHttpHeaders } from 'node:http';
import type { RequestError } from '@open-northland/data';

/** The status each shared refusal answers with. */
export const REQUEST_ERROR_STATUS: Readonly<Record<RequestError['error'], number>> = {
  badRequest: 400,
  signedOut: 401,
  originNotAllowed: 403,
  notFound: 404,
  notOffered: 404,
  methodNotAllowed: 405,
  bodyTooLarge: 413,
  bodyNotJson: 415,
  rateLimited: 429,
  internal: 500,
  busy: 503,
};

/** A route's refusal: thrown anywhere below a handler, sent as `{ error: <code>, ...values }`. */
export class RefusedError extends Error {
  constructor(
    readonly status: number,
    readonly body: { readonly error: string },
    readonly headers: OutgoingHttpHeaders = {},
  ) {
    super(body.error);
  }
}

export function refused(body: RequestError, headers: OutgoingHttpHeaders = {}): RefusedError {
  const retry = 'retryAfterSeconds' in body ? { 'retry-after': String(body.retryAfterSeconds) } : {};
  return new RefusedError(REQUEST_ERROR_STATUS[body.error], body, { ...retry, ...headers });
}
