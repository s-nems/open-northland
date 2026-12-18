import type { FragmentStore, StoredFragment } from '../../src/fragments/store.js';

/** A fragment store in memory, the newest made first as the browser's lists them. */
export function memoryFragmentStore(): FragmentStore {
  const held = new Map<string, StoredFragment>();
  return {
    list: async () => [...held.values()].map(({ entry }) => entry).sort((a, b) => b.madeAt - a.madeAt),
    async put(fragment) {
      held.set(fragment.entry.id, fragment);
      return 'stored';
    },
    read: async (id) => held.get(id) ?? null,
    picture: async (id) => held.get(id)?.picture ?? null,
    remove: async (id) => held.delete(id),
  };
}
