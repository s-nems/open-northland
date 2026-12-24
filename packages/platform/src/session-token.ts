/** What an answer of the game's server means for a session kept by a bearer token: in the desktop shell's
 *  main process, or in a web page whose server is on another site. */

interface Reply {
  readonly status: number;
  readonly body?: unknown;
}

export interface TokenRead<R extends Reply> {
  /** The answer without the token, for whoever asked. */
  readonly reply: R;
  /** The token of a session that began; null when the one the request came with is over; else absent. */
  readonly token?: string | null;
}

/** After these the session the request came with is over. */
const LAST_REQUESTS: ReadonlySet<string> = new Set(['/v1/auth/logout', '/v1/auth/delete']);
const HTTP_SUCCESS = 200;
const HTTP_REDIRECT = 300;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function readSessionToken<R extends Reply>(path: string, reply: R): TokenRead<R> {
  const { status, body } = reply;
  if (status < HTTP_SUCCESS || status >= HTTP_REDIRECT) {
    return isRecord(body) && body.error === 'signedOut' ? { reply, token: null } : { reply };
  }
  if (LAST_REQUESTS.has(path)) return { reply, token: null };
  if (!isRecord(body) || !('token' in body)) return { reply };
  const { token, ...rest } = body;
  const cleared = { ...reply, body: rest };
  return typeof token === 'string' ? { reply: cleared, token } : { reply: cleared };
}
