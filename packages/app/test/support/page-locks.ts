interface Asked {
  readonly name: string;
  readonly page: symbol;
  readonly grant: () => void;
}

/** The locks of one browser, for the pages a test plays. A page asks through an end of its own and holds what it got
 *  until `close` ends it, as a tab that is closed or crashes. */
export function browserLocks() {
  const held = new Map<string, symbol>();
  let waiting: Asked[] = [];
  const forget = (gone: (one: Asked) => boolean): void => {
    waiting = waiting.filter((one) => !gone(one));
  };
  const next = (): void => {
    const one = waiting.find(({ name }) => !held.has(name));
    if (one === undefined) return;
    forget((other) => other === one);
    held.set(one.name, one.page);
    one.grant();
    next();
  };
  return function page() {
    const self = Symbol('page');
    const request = (
      name: string,
      { signal, ifAvailable = false }: LockOptions,
      run: (lock: { readonly name: string } | null) => unknown,
    ): Promise<never> =>
      new Promise((_resolve, reject) => {
        if (ifAvailable && held.has(name)) {
          run(null);
          return;
        }
        const one: Asked = { name, page: self, grant: () => void run({ name }) };
        signal?.addEventListener('abort', () => {
          if (waiting.includes(one)) reject(signal.reason);
          forget((other) => other === one);
        });
        waiting.push(one);
        next();
      });
    return {
      locks: { request } as unknown as LockManager,
      close(): void {
        forget(({ page }) => page === self);
        for (const [name, owner] of [...held]) if (owner === self) held.delete(name);
        next();
      },
    };
  };
}
