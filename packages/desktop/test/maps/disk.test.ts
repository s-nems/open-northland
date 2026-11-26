import { describe, expect, it } from 'vitest';
import { retryingRename, syncFolder } from '../../src/maps/disk.js';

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

describe('a folder flush', () => {
  const refusing = (code: string) => async (): Promise<void> => {
    throw Object.assign(new Error(`${code}: fsync`), { code });
  };

  it('passes on a file system that cannot flush a folder, and fails on a real disk error', async () => {
    await expect(syncFolder(refusing('EINVAL'))).resolves.toBeUndefined();
    await expect(syncFolder(refusing('ENOTSUP'))).resolves.toBeUndefined();
    for (const code of ['EIO', 'ENOSPC', 'EDQUOT', 'EROFS'])
      await expect(syncFolder(refusing(code))).rejects.toThrow(code);
  });
});
