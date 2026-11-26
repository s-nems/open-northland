import { describe, expect, it } from 'vitest';
import { retryingRename } from '../../src/maps/disk.js';

/** A rename that fails with `code` the first `failures` times it is asked, then succeeds. */
function renameFailing(failures: number, code: string) {
  let asked = 0;
  return async (): Promise<void> => {
    asked++;
    if (asked <= failures) throw Object.assign(new Error(`${code}: rename`), { code });
  };
}
const noWait = async () => undefined;

describe('a rename over a busy file', () => {
  it('goes through once the other process lets the file go', async () => {
    await expect(retryingRename(renameFailing(2, 'EPERM'), noWait)('a', 'b')).resolves.toBeUndefined();
    await expect(retryingRename(renameFailing(2, 'EBUSY'), noWait)('a', 'b')).resolves.toBeUndefined();
  });

  it('fails when the file stays held, and at once for any other refusal', async () => {
    await expect(
      retryingRename(renameFailing(Number.POSITIVE_INFINITY, 'EACCES'), noWait)('a', 'b'),
    ).rejects.toThrow(/EACCES/);
    await expect(retryingRename(renameFailing(1, 'ENOSPC'), noWait)('a', 'b')).rejects.toThrow(/ENOSPC/);
  });
});
