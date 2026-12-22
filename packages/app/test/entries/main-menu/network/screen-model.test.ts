import { describe, expect, it } from 'vitest';
import { announcedMapVersion } from '../../../../src/entries/main-menu/network/model.js';

describe('announcedMapVersion', () => {
  const meta = (version?: { label: string; revision: number }) => ({
    identity: { revision: 3, ...(version === undefined ? {} : { version }) },
  });

  it('leaves out a label the relay would refuse instead of failing the room', () => {
    expect(announcedMapVersion(meta({ label: '1.0\u0007', revision: 3 }))).toBeUndefined();
  });
});
