import type { AwaitedCode, Kept, KnownAccount } from './account.js';

type Raw = Readonly<Record<string, unknown>>;
export type KeptStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** A value in the browser's storage, null where there is none or the browser denies it. `pick` takes what is kept out
 *  of a value, so nothing else gets into the storage or back out of it. */
export function kept<Value extends object>(
  storage: () => KeptStorage,
  key: string,
  pick: (raw: Raw) => Value | null,
): Kept<Value> {
  return {
    read() {
      try {
        return pick(Object(JSON.parse(storage().getItem(key) ?? 'null')));
      } catch {
        return null;
      }
    },
    write(value) {
      try {
        if (value === null) storage().removeItem(key);
        else storage().setItem(key, JSON.stringify(pick(value as Raw)));
      } catch {
        // Denied or full: this page knows the value as long as it is open.
      }
    },
  };
}

export const rememberedAccount: Kept<KnownAccount> = kept(
  () => window.localStorage,
  'open-northland.account',
  ({ id, name }) => (typeof id === 'string' && typeof name === 'string' ? { id, name } : null),
);

/** Of the tab alone, and gone with it: it says whose mailbox the code went to. */
export const awaitedCode: Kept<AwaitedCode> = kept(
  () => window.sessionStorage,
  'open-northland.mailed-code',
  ({ code, key, endsAt }) => {
    const { for: use, name, email }: Raw = Object(code);
    if (typeof key !== 'string' || typeof endsAt !== 'number' || typeof email !== 'string') return null;
    if (use === 'reset') return { code: { for: use, email }, key, endsAt };
    return use === 'signUp' && typeof name === 'string'
      ? { code: { for: use, name, email }, key, endsAt }
      : null;
  },
);
