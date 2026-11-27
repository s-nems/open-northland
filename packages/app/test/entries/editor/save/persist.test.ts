import { describe, expect, it, vi } from 'vitest';
import { type KeptStorage, keepLibrary, libraryKept } from '../../../../src/entries/editor/save/persist.js';

/** A browser's storage manager that keeps the origin once asked, when `grants` says it may. */
function storageOf(grants: boolean) {
  let kept = false;
  const asked = vi.fn(async () => {
    kept = grants;
    return kept;
  });
  const storage: KeptStorage = { persist: asked, persisted: async () => kept };
  return { storage, asked };
}

describe('keeping the library in the browser', () => {
  it('asks once a page, says whether the browser keeps it, and asks nobody without a storage manager', async () => {
    const refusing = storageOf(false);
    expect(await keepLibrary(refusing.storage)).toBe(false);
    expect(await keepLibrary(refusing.storage)).toBe(false);
    expect(refusing.asked).toHaveBeenCalledTimes(1);
    expect(await libraryKept(refusing.storage)).toBe(false);
    expect(await libraryKept(null)).toBeNull();
    expect(await keepLibrary(null)).toBe(false);
  });

  it('reads a granted library as kept', async () => {
    const granting = storageOf(true);
    await granting.storage.persist();
    expect(await libraryKept(granting.storage)).toBe(true);
  });
});
