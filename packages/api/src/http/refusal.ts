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

/** A schema of `packages/data`, as far as a route uses it. */
export interface Schema<Value> {
  safeParse(raw: unknown): { readonly success: true; readonly data: Value } | { readonly success: false };
}

/** What `schema` makes of `raw`; refuses what it does not accept. */
export function accepted<Value>(schema: Schema<Value>, raw: unknown): Value {
  const result = schema.safeParse(raw);
  if (!result.success) throw refused({ error: 'badRequest' });
  return result.data;
}
