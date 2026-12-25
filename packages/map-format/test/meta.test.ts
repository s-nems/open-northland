import { describe, expect, it } from 'vitest';
import { MetaDocument, mapVersion } from '../src/meta.js';
import { MAP_FORMAT_VERSION, versionEnvelope } from '../src/version.js';

const MAP = 'magiczny_las';
const RELEASE = '0.9.1+dev';
const TITLE = { pol: 'Magiczny las', eng: 'Magic forest' };

function meta() {
  return {
    header: { document: 'meta', format: MAP_FORMAT_VERSION, map: MAP },
    identity: {
      revision: 3,
      created: { release: '0.9.0', at: '2026-11-01T10:00:00Z' },
      saved: { release: RELEASE, at: '2026-11-25T08:30:00Z' },
    },
    title: TITLE,
    language: 'pol',
    checkedAgainst: { pack: 'ab'.repeat(32) },
    origin: { kind: 'editor' },
    listing: { types: ['singlePlayer'] },
    subMaps: [],
    assets: [],
  };
}

describe('meta document', () => {
  it('gives its version envelope whatever else a newer version holds', () => {
    const newer = {
      header: { format: 7, container: 'b' },
      identity: { generation: 'b', saved: { release: '2.0.0', at: 1_800_000_000 } },
      seasons: ['winter'],
    };
    expect(MetaDocument.safeParse(newer).success).toBe(false);
    expect(versionEnvelope(JSON.stringify(newer))).toEqual({ format: 7, release: '2.0.0' });
    expect(versionEnvelope(JSON.stringify({ header: { format: 7 } }))).toEqual({ format: 7, release: '' });
    // A release that is no release's name reads as none: a refusal shows it to the player.
    for (const release of ['<b>update at evil.example</b>', '1.0 beta', 'x'.repeat(33), '', 7])
      expect(
        versionEnvelope(JSON.stringify({ header: { format: 7 }, identity: { saved: { release } } })),
      ).toEqual({
        format: 7,
        release: '',
      });
    for (const none of ['{"header":', '[]', '{"header":{"format":"7"}}', '{"header":{"format":1.5}}'])
      expect(versionEnvelope(none), none).toBeNull();
  });

  it('refuses duplicate custom item ids or type ids and repeated damage columns', () => {
    const item = {
      id: 'custom-brew',
      typeId: 1001,
      name: 'Honey Brew',
      base: 'mead',
      slot: 'misc',
      icon: { kind: 'good', good: 'mead' },
      values: { restorePct: { hunger: 40 } },
    };
    expect(MetaDocument.safeParse({ ...meta(), items: [item] }).success).toBe(true);
    expect(MetaDocument.safeParse({ ...meta(), items: [item, { ...item, typeId: 1002 }] }).success).toBe(
      false,
    );
    expect(MetaDocument.safeParse({ ...meta(), items: [item, { ...item, id: 'other' }] }).success).toBe(
      false,
    );
    expect(
      MetaDocument.safeParse({
        ...meta(),
        items: [
          {
            ...item,
            values: {
              weaponDamage: [
                { armor: 1, value: 2 },
                { armor: 1, value: 3 },
              ],
            },
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('reads a version as changed once the map passed the revision it was given at', () => {
    const { identity } = meta();
    expect(mapVersion({ identity })).toBeUndefined();
    const given = { ...identity, version: { label: '4.0', revision: identity.revision } };
    expect(mapVersion({ identity: given })).toEqual({ label: '4.0', changed: false });
    const later = { ...given, revision: identity.revision + 1 };
    expect(mapVersion({ identity: later })).toEqual({ label: '4.0', changed: true });
  });
});
