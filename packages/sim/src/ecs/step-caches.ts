/** Every cache made by {@link stepCache}. */
const stepCaches: WeakMap<object, unknown>[] = [];

/** A cache keyed by a world or its terrain that only the world's steps read and that a step makes again
 *  of the world as it stands when it is missing, so a world that will not step again may let it go. */
export function stepCache<Key extends object, Value>(): WeakMap<Key, Value> {
  const cache = new WeakMap<Key, Value>();
  stepCaches.push(cache);
  return cache;
}

/** The feeds a {@link stepCache}'s value watches its key's stores through, made by `watch` once per key
 *  and kept past a release: a feed records for its world's lifetime, so a value made again takes the
 *  feeds the one let go had. */
export function stepFeeds<Key extends object, Feeds>(watch: (key: Key) => Feeds): (key: Key) => Feeds {
  const byKey = new WeakMap<Key, Feeds>();
  return (key) => {
    let feeds = byKey.get(key);
    if (feeds === undefined) {
      feeds = watch(key);
      byKey.set(key, feeds);
    }
    return feeds;
  };
}

/** Lets go of what every {@link stepCache} holds of each of `keys`. */
export function releaseStepCaches(...keys: readonly object[]): void {
  for (const cache of stepCaches) for (const key of keys) cache.delete(key);
}
