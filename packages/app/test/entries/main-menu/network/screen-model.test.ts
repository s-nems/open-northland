import { describe, expect, it } from 'vitest';
import {
  announcedMapVersion,
  escapeLeavesRoom,
  worldTitle,
} from '../../../../src/entries/main-menu/network/model.js';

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

describe('worldTitle', () => {
  const mapNames = new Map([['arabian', { pol: 'ARABSKIE WYSPY', eng: 'ARABIAN ISLANDS' }]]);

  it("names the room's map or scene in the player's language", () => {
    expect(worldTitle({ kind: 'map', mapId: 'arabian' }, mapNames, 'eng')).toBe('ARABIAN ISLANDS');
    expect(worldTitle({ kind: 'map', mapId: 'arabian' }, mapNames, 'pol')).toBe('ARABSKIE WYSPY');
    expect(worldTitle({ kind: 'scene', sceneId: 'sandbox' }, mapNames, 'eng')).toBe('Open sandbox');
  });

  it('falls back to the id before the map listing answers or for an unknown world', () => {
    expect(worldTitle({ kind: 'map', mapId: 'unlisted' }, new Map(), 'eng')).toBe('unlisted');
    expect(worldTitle({ kind: 'scene', sceneId: 'no-such-scene' }, mapNames, 'eng')).toBe('no-such-scene');
  });
});

describe('announcedMapVersion', () => {
  const meta = (version?: { label: string; revision: number }) => ({
    identity: { revision: 3, ...(version === undefined ? {} : { version }) },
  });

  it("announces the copy's label and whether it changed since, and nothing for a map without one", () => {
    expect(announcedMapVersion(meta({ label: '1.0', revision: 3 }))).toEqual({
      label: '1.0',
      changed: false,
    });
    expect(announcedMapVersion(meta({ label: '1.0', revision: 2 }))).toEqual({ label: '1.0', changed: true });
    expect(announcedMapVersion(meta())).toBeUndefined();
    expect(announcedMapVersion(null)).toBeUndefined();
  });

  it('leaves out a label the relay would refuse instead of failing the room', () => {
    expect(announcedMapVersion(meta({ label: '1.0\u0007', revision: 3 }))).toBeUndefined();
  });
});
