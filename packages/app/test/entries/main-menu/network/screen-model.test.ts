import { describe, expect, it } from 'vitest';
import { announcedMapVersion, escapeLeavesRoom } from '../../../../src/entries/main-menu/network/model.js';

describe('escapeLeavesRoom', () => {
  it('lets Esc clear a chat line still being written and leaves the room from anywhere else', () => {
    const field = (tagName: string, value: string) => ({ tagName, value }) as unknown as EventTarget;
    expect(escapeLeavesRoom(field('INPUT', 'hej'))).toBe(false);
    expect(escapeLeavesRoom(field('INPUT', ''))).toBe(true);
    expect(escapeLeavesRoom(field('SELECT', 'computer'))).toBe(true);
    expect(escapeLeavesRoom({ tagName: 'SECTION' } as unknown as EventTarget)).toBe(true);
    expect(escapeLeavesRoom(null)).toBe(true);
  });
});

describe('announcedMapVersion', () => {
  const meta = (version?: { label: string; revision: number }) => ({
    identity: { revision: 3, ...(version === undefined ? {} : { version }) },
  });

  it('leaves out a label the relay would refuse instead of failing the room', () => {
    expect(announcedMapVersion(meta({ label: '1.0\u0007', revision: 3 }))).toBeUndefined();
  });
});
