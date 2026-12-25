/** The tokens this page goes by on the relays, or may, which are no other page's. */
const own = new Set<string>();

const lockName = (token: string): string => `open-northland.token:${token}`;

/** Makes `token` this page's alone for as long as the page lives: the lock dies with it, in whatever way it ends.
 *  False while another page of this browser has it, which a page that may still be closing gets `patienceMs` for. */
export async function ownToken(token: string, patienceMs = 0): Promise<boolean> {
  if (own.has(token)) return true;
  // Missing outside a secure page, where nothing tells the pages apart.
  const locks: LockManager | undefined = navigator.locks;
  if (locks === undefined) return true;
  const asking = patienceMs === 0 ? { ifAvailable: true } : { signal: AbortSignal.timeout(patienceMs) };
  return new Promise((resolve) => {
    const answer = (lock: Lock | null): Promise<never> | null => {
      resolve(lock !== null);
      if (lock === null) return null;
      own.add(token);
      return new Promise(() => undefined);
    };
    locks.request(lockName(token), asking, answer).catch(() => resolve(false));
  });
}
