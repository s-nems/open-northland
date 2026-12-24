import { errorMessage } from '../log.js';
import { readCappedBody } from '../upstream/body.js';

/** For the whole exchange. A player waits for some of these answers. */
const TIMEOUT_MS = 8000;
/** The answers asked for here are a few hundred bytes. */
const MAX_ANSWER_BYTES = 64 * 1024;
/** The word an answer names its error by; anything longer might repeat what was sent. */
const ERROR_WORD = /^[\w.-]{1,40}$/;

export interface OutgoingRequest {
  readonly method: 'GET' | 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}

/** `fetch` as `askService` calls it, so a test hands in its own services. */
export type OutgoingFetch = (
  url: string,
  init: OutgoingRequest & { readonly redirect: 'error'; readonly signal: AbortSignal },
) => Promise<Response>;

/**
 * Asks another service for a small JSON object, at an address written in this code and nowhere else: a
 * redirect fails it. Its errors say who answered what but nothing of the request, so they may be logged.
 */
export async function askService(
  fetchFn: OutgoingFetch,
  url: string,
  request: OutgoingRequest,
  timeoutMs = TIMEOUT_MS,
): Promise<Readonly<Record<string, unknown>>> {
  const { hostname } = new URL(url);
  let response: Response;
  let bytes: Uint8Array;
  try {
    response = await fetchFn(url, {
      ...request,
      headers: { accept: 'application/json', 'user-agent': 'OpenNorthland', ...request.headers },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    bytes = await readCappedBody(response, MAX_ANSWER_BYTES);
  } catch (error) {
    const reason = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    throw new Error(`${hostname} did not answer: ${errorMessage(reason)}`);
  }
  const answer = jsonObject(bytes);
  if (!response.ok) {
    const word = [answer?.error, answer?.name].find(
      (named) => typeof named === 'string' && ERROR_WORD.test(named),
    );
    throw new Error(`${hostname} answered ${response.status}${word === undefined ? '' : ` ${word}`}`);
  }
  if (answer === null) throw new Error(`${hostname} answered no JSON object`);
  return answer;
}

export function jsonObject(bytes: Uint8Array): Readonly<Record<string, unknown>> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Readonly<Record<string, unknown>>)
      : null;
  } catch {
    return null;
  }
}
