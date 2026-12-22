/** The subset of `fetch` the API calls, so a test hands in its own. */
export type Fetch = (
  url: string,
  init?: { readonly signal?: AbortSignal; readonly redirect?: 'error' },
) => Promise<Response>;

/** Every request to the upstream: a redirect fails it, since only the address the API chose is
 *  trusted, and it ends after `timeoutMs` or with `signal`. */
export function requestUpstream(
  fetchFn: Fetch,
  url: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs);
  return fetchFn(url, {
    redirect: 'error',
    signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
  });
}

/** Ends a refused response without receiving its body. */
export async function discardBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}
