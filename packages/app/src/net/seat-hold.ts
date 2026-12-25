/** The seats this page plays, which are no other page's. */
const held = new Set<string>();

const lockName = (token: string): string => `open-northland.seat:${token}`;
/** Missing outside a secure page. */
const pageLocks = (): LockManager | undefined =>
  typeof navigator === 'undefined' ? undefined : navigator.locks;

/** Shows the other pages of this browser that this one plays the seat the relay keeps for `token`, until the answer
 *  is called or the page is gone in whatever way: the lock dies with it. */
export function holdSeat(token: string): () => void {
  held.add(token);
  let holding = true;
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const waiting = new AbortController();
  // A page that takes the game over waits here until the one before has let go.
  void pageLocks()
    ?.request(lockName(token), { signal: waiting.signal }, () => released)
    .catch(() => undefined);
  return () => {
    // Called again, it would let go of what another connection of this page holds by now.
    if (!holding) return;
    holding = false;
    held.delete(token);
    waiting.abort();
    release();
  };
}

/** Whether another page of this browser plays the seat now. */
export async function seatHeldElsewhere(token: string): Promise<boolean> {
  if (held.has(token)) return false;
  try {
    const locks = await pageLocks()?.query();
    return locks?.held?.some(({ name }) => name === lockName(token)) === true;
  } catch {
    return false;
  }
}
