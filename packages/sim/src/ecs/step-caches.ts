/** Every cache made by {@link stepCache}. */
const stepCaches: WeakMap<object, unknown>[] = [];

/** A cache keyed by a world or its terrain that only the world's steps read and that a step makes again
 *  of the world as it stands when it is missing, so a world that will not step again may let it go. */
export function stepCache<Key extends object, Value>(): WeakMap<Key, Value> {
  const cache = new WeakMap<Key, Value>();
  stepCaches.push(cache);
  return cache;
}

/** Lets go of what every {@link stepCache} holds of each of `keys`. */
export function releaseStepCaches(...keys: readonly object[]): void {
  for (const cache of stepCaches) for (const key of keys) cache.delete(key);
}
