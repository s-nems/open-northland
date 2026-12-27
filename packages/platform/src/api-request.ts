/** One request to the game's server and what it answered, the same for a page and for the desktop shell. */

export interface ApiRequest {
  readonly method: 'GET' | 'POST' | 'DELETE';
  /** From the slash after the server's address, with its query. */
  readonly path: string;
  /** Sent as JSON. */
  readonly body?: unknown;
}

export interface ApiReply {
  readonly status: number;
  /** The answer's JSON; undefined for an empty one. */
  readonly body?: unknown;
}

export type ApiFetch = (url: string, init: RequestInit) => Promise<Response>;

/** What tells the server who asks. */
export interface ApiCaller {
  readonly token?: string | null;
  /** Whether the server's cookies go along. */
  readonly credentials?: 'include' | 'omit';
}

/** Longer than a server takes that has a queue of passwords to check. */
const REQUEST_TIMEOUT_MS = 20_000;

/** Asks the server at `base` once. Rejects when no answer came, or something that is not JSON. */
export async function askServer(
  fetch: ApiFetch,
  base: string,
  { method, path, body }: ApiRequest,
  { token = null, credentials = 'omit' }: ApiCaller = {},
): Promise<ApiReply> {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    credentials,
    // It would hand a password or a session on to an address nobody chose.
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const { status } = response;
  const text = await response.text();
  return text === '' ? { status } : { status, body: JSON.parse(text) };
}
