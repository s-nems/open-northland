import { describe, expect, it, vi } from 'vitest';
import { mapDat } from '../../../../map-import/test/support/maps.js';
import type { LocalMapInput } from '../../../src/content/local-import/input.js';
import { originalInput } from '../../../src/content/local-import/original-input.js';

const file = (name: string, bytes: Uint8Array): LocalMapInput => ({
  kind: 'archive',
  name,
  file: new Blob([new Uint8Array(bytes)]),
});

describe('the input an original-format conversion reads', () => {
  it('is a folder of its own for a lone map.dat of any name, and any other file as it was picked', async () => {
    expect(await originalInput(file('Wyspa.dat', mapDat()))).toMatchObject({
      lone: true,
      input: { kind: 'folder', name: 'map', files: [{ path: 'map.dat' }] },
    });
    for (const bytes of [new Uint8Array([0x50, 0x4b, 3, 4]), new Uint8Array(2)]) {
      const picked = file('Wyspa.zip', bytes);
      expect(await originalInput(picked)).toEqual({ lone: false, input: picked });
    }
  });

  it('refuses a file the browser can no longer read as unread, not as unsaved', async () => {
    const gone = file('Wyspa.zip', new Uint8Array(8));
    vi.spyOn(Blob.prototype, 'arrayBuffer').mockRejectedValueOnce(
      new DOMException('gone', 'NotReadableError'),
    );
    await expect(originalInput(gone)).rejects.toMatchObject({ failure: 'read-failed' });
  });
});
