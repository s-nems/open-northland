interface Waiting {
  readonly name: string;
  readonly start: () => void;
}

/** The locks of one browser, for the pages a test plays: each page asks through an end of its own, and what it holds
 *  is free once `close` ends it, as a tab that is closed or crashes. */
export function browserLocks() {
  const held = new Map<string, symbol>();
  let waiting: (Waiting & { readonly page: symbol })[] = [];
  const next = (): void => {
    const one = waiting.find(({ name }) => !held.has(name));
    if (one === undefined) return;
    waiting = waiting.filter((other) => other !== one);
    held.set(one.name, one.page);
    one.start();
    next();
  };
  const free = (name: string, page: symbol): void => {
    if (held.get(name) !== page) return;
    held.delete(name);
    next();
  };
  function page() {
    const self = Symbol('page');
    const locks = {
      request: (name: string, { signal }: { signal?: AbortSignal }, run: () => Promise<void>) =>
        new Promise<void>((resolve, reject) => {
          const start = (): void => {
            void run().then(() => {
              free(name, self);
              resolve();
            });
          };
          const one = { name, page: self, start };
          signal?.addEventListener('abort', () => {
            if (!waiting.includes(one)) return;
            waiting = waiting.filter((other) => other !== one);
            reject(new Error('aborted'));
          });
          waiting.push(one);
          next();
        }),
      query: async () => ({ held: [...held.keys()].map((name) => ({ name })), pending: [] }),
    };
    return {
      locks: locks as unknown as LockManager,
      close(): void {
        waiting = waiting.filter((one) => one.page !== self);
        for (const [name, owner] of [...held]) if (owner === self) free(name, self);
      },
    };
  }
  return { page, held: () => [...held.keys()] };
}
