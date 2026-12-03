import { describe, expect, it } from 'vitest';
import { MAX_VERSION_LABEL_CHARS, MetaDocument, mapVersion } from '../src/meta.js';
import { MAP_FORMAT_VERSION, versionEnvelope } from '../src/version.js';

const MAP = 'magiczny_las';
const MIB = 1024 * 1024;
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

function picture(index: number, bytes: number) {
  return { id: index.toString(16).padStart(16, '0'), type: 'image/png', bytes, width: 318, height: 230 };
}

describe('meta document', () => {
  it('is strict: an unknown field refuses it at any depth', () => {
    const valid = meta();
    expect(MetaDocument.safeParse(valid).success).toBe(true);
    expect(MetaDocument.safeParse({ ...valid, licence: 'CC0' }).success).toBe(false);
    expect(MetaDocument.safeParse({ ...valid, identity: { ...valid.identity, guid: 'x' } }).success).toBe(
      false,
    );
    expect(MetaDocument.safeParse({ ...valid, header: { ...valid.header, subMap: 's1' } }).success).toBe(
      false,
    );
  });

  it('reads a required language of any three-letter code, as its language records do', () => {
    const valid = meta();
    expect(MetaDocument.safeParse({ ...valid, language: 'fra' }).success).toBe(true);
    for (const language of ['fr', 'FRA', 'fran']) {
      expect(MetaDocument.safeParse({ ...valid, language }).success, language).toBe(false);
    }
  });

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

  it('holds the map it copies as information, its revision where known, and the editor`s state nowhere', () => {
    const copy = (copyOf: object) => ({ ...meta(), origin: { kind: 'editor', copyOf } });
    expect(MetaDocument.safeParse(copy({ map: 'kraina_lodu', revision: 4 })).success).toBe(true);
    expect(MetaDocument.safeParse(copy({ map: 'kraina_lodu' })).success).toBe(true);
    expect(MetaDocument.safeParse(copy({ map: 'kraina_lodu', revision: 0 })).success).toBe(false);
    expect(MetaDocument.safeParse(copy('kraina_lodu' as unknown as object)).success).toBe(false);
    for (const field of [{ kind: 'scenario' }, { intended: [] }, { identity: { id: MAP, revision: 3 } }])
      expect(MetaDocument.safeParse({ ...meta(), ...field }).success).toBe(false);
  });

  it('keeps the source folder for converted originals only', () => {
    const edited = { ...meta(), origin: { kind: 'editor', folder: 'maps/magiczny_las' } };
    expect(MetaDocument.safeParse(edited).success).toBe(false);
    expect(
      MetaDocument.safeParse({ ...edited, origin: { kind: 'editor', copyOf: { map: MAP } } }).success,
    ).toBe(true);
  });

  it('holds the stamps and the checked pack on a made map, and none of them on a converted original', () => {
    const made = meta();
    const { checkedAgainst, ...unchecked } = made;
    const unstamped = { revision: made.identity.revision };
    const original = { ...unchecked, identity: unstamped, origin: { kind: 'original', folder: 'maps/x' } };
    const refusedAt = (value: object) =>
      MetaDocument.safeParse(value).error?.issues.map((issue) => issue.path.join('.')) ?? [];
    expect(refusedAt(original)).toEqual([]);
    expect(refusedAt({ ...original, identity: made.identity, checkedAgainst })).toEqual([
      'identity.created',
      'identity.saved',
      'checkedAgainst',
    ]);
    expect(refusedAt({ ...original, origin: { kind: 'generator' } })).toEqual([
      'identity.created',
      'identity.saved',
      'checkedAgainst',
    ]);
  });

  it('holds a version label given at a revision the map has reached', () => {
    const valid = meta();
    const withVersion = (label: string, revision: number) =>
      MetaDocument.safeParse({ ...valid, identity: { ...valid.identity, version: { label, revision } } });
    expect(withVersion('4.0', valid.identity.revision).success).toBe(true);
    expect(withVersion('4.0', 1).success).toBe(true);
    expect(withVersion('a'.repeat(MAX_VERSION_LABEL_CHARS), 1).success).toBe(true);
    expect(withVersion('a'.repeat(MAX_VERSION_LABEL_CHARS + 1), 1).success).toBe(false);
    expect(withVersion('', 1).success).toBe(false);
    expect(withVersion('4.0', valid.identity.revision + 1).success).toBe(false);
  });

  it('reads a version as changed once the map passed the revision it was given at', () => {
    const { identity } = meta();
    expect(mapVersion({ identity })).toBeUndefined();
    const given = { ...identity, version: { label: '4.0', revision: identity.revision } };
    expect(mapVersion({ identity: given })).toEqual({ label: '4.0', changed: false });
    const later = { ...given, revision: identity.revision + 1 };
    expect(mapVersion({ identity: later })).toEqual({ label: '4.0', changed: true });
  });

  it('caps each asset by its type, and the assets by count and by bytes together', () => {
    const recording = { id: 'ff'.repeat(8), type: 'audio/ogg', bytes: 1.5 * MIB };
    const accepts = (assets: readonly object[]) => MetaDocument.safeParse({ ...meta(), assets }).success;
    const fullPictures = Array.from({ length: 12 }, (_, index) => picture(index, 2 * MIB));
    expect(accepts(fullPictures)).toBe(true);
    expect(accepts([...fullPictures, { ...recording, bytes: 1 }])).toBe(false);
    expect(accepts([picture(0, 2 * MIB + 1)])).toBe(false);
    expect(accepts([picture(0, 0)])).toBe(false);
    expect(accepts([{ ...picture(0, 1), width: 1025 }])).toBe(false);
    expect(accepts([recording])).toBe(true);
    expect(accepts([{ ...recording, bytes: 1.5 * MIB + 1 }])).toBe(false);
    expect(accepts([{ ...recording, width: 1, height: 1 }])).toBe(false);
    expect(accepts(Array.from({ length: 512 }, (_, index) => picture(index, 1)))).toBe(true);
    expect(accepts(Array.from({ length: 513 }, (_, index) => picture(index, 1)))).toBe(false);
  });
});
