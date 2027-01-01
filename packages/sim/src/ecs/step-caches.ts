/** Every cache made by {@link stepCache}. */
const stepCaches: WeakMap<object, unknown>[] = [];
/** What {@link onStepCacheRelease} was given. */
const releases: ((key: object) => void)[] = [];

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

/** Has `release` told each key let go. For a module that remembers the world it was asked last: its strong
 *  reference would keep that world in memory until another is asked. */
export function onStepCacheRelease(release: (key: object) => void): void {
  releases.push(release);
}

/** Lets go of what every {@link stepCache} holds of each of `keys`, and of `keys` where they are
 *  remembered as asked last. */
export function releaseStepCaches(...keys: readonly object[]): void {
  for (const key of keys) {
    for (const cache of stepCaches) cache.delete(key);
    for (const release of releases) release(key);
  }
}
