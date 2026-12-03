import { type MapDocuments, validateMap } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { COMMITTED_MAP_NAMES, committedMap } from '../../map-format/test/support/committed-map.js';
import { compareMapCopies, mapContentDigest } from '../src/map-compare.js';

/** The corpus's committed map as the loader reads it: revision 3, version "2.1" given at revision 2. */
function committed(): MapDocuments {
  const read = validateMap(committedMap().files, COMMITTED_MAP_NAMES);
  if (read.map === null) throw new Error('the committed map does not read');
  return read.map;
}

type Identity = MapDocuments['meta']['identity'];

const withIdentity = (map: MapDocuments, identity: Partial<Identity>): MapDocuments => ({
  ...map,
  meta: { ...map.meta, identity: { ...map.meta.identity, ...identity } },
});

/** `map` saved once more by somebody: its revision one higher, saved later. */
const savedAgain = (map: MapDocuments): MapDocuments =>
  withIdentity(map, {
    revision: map.meta.identity.revision + 1,
    saved: { release: '0.9.0', at: '2026-12-02T09:15:00Z' },
  });

/** `map` with its first text reworded, which changes no rule. */
function reworded(map: MapDocuments): MapDocuments {
  const { texts } = map.main;
  return {
    ...map,
    main: { ...map.main, texts: { ...texts, texts: { ...texts.texts, t1: { pol: 'Inaczej' } } } },
  };
}

/** `map` with its main script's first seat moved to another colour, a rule the game plays by. */
function recoloured(map: MapDocuments): MapDocuments {
  const { script } = map.main;
  const [first, ...rest] = script.seats;
  if (first === undefined) throw new Error('the committed map has a seat');
  const color = first.color === 'red' ? 'blue' : 'red';
  return { ...map, main: { ...map.main, script: { ...script, seats: [{ ...first, color }, ...rest] } } };
}

describe('two copies of one map compared', () => {
  it('are identical at one revision with the same documents, whenever each was saved', () => {
    const held = committed();
    const incoming = withIdentity(committed(), { saved: { release: '0.9.0', at: '2026-12-03T12:00:00Z' } });
    expect(compareMapCopies(incoming, held)).toMatchObject({ verdict: 'identical', rulesDiffer: false });
    expect(mapContentDigest(incoming)).toBe(mapContentDigest(held));
  });

  it('are another copy of the same revision when one revision holds other documents', () => {
    const held = committed();
    expect(compareMapCopies(reworded(held), held)).toMatchObject({ verdict: 'diverged', rulesDiffer: false });
    expect(compareMapCopies(recoloured(held), held)).toMatchObject({
      verdict: 'diverged',
      rulesDiffer: true,
    });
  });

  it('are another copy when only the label given at that revision differs', () => {
    const held = committed();
    const relabelled = withIdentity(held, { version: { label: '2.2', revision: 2 } });
    expect(compareMapCopies(relabelled, held).verdict).toBe('diverged');
  });

  it('are newer or older by revision, and differ in rules only when what the game plays changed', () => {
    const held = committed();
    expect(compareMapCopies(savedAgain(reworded(held)), held)).toMatchObject({
      verdict: 'newer',
      rulesDiffer: false,
    });
    expect(compareMapCopies(held, savedAgain(recoloured(held)))).toMatchObject({
      verdict: 'older',
      rulesDiffer: true,
    });
    // A later revision of the same documents is still newer: the revision decides first.
    expect(compareMapCopies(savedAgain(held), held).verdict).toBe('newer');
  });

  it("answers both sides' label, revision, saved date and author", () => {
    const held = committed();
    const incoming = savedAgain({ ...held, meta: { ...held.meta, author: { name: 'Bjorn' } } });
    expect(compareMapCopies(incoming, held)).toMatchObject({
      incoming: {
        revision: 4,
        version: { label: '2.1', changed: true },
        savedAt: '2026-12-02T09:15:00Z',
        author: 'Bjorn',
      },
      held: {
        revision: 3,
        version: { label: '2.1', changed: true },
        savedAt: '2026-11-20T18:30:00Z',
        author: 'Ola',
      },
    });
    const { version: _version, ...unlabelled } = held.meta.identity;
    const { author: _author, ...anonymous } = held.meta;
    expect(
      compareMapCopies({ ...held, meta: { ...anonymous, identity: unlabelled } }, held).incoming,
    ).toEqual({
      revision: 3,
      version: null,
      savedAt: '2026-11-20T18:30:00Z',
      author: null,
    });
  });

  it('refuses copies of two maps', () => {
    const held = committed();
    const other = { ...held, meta: { ...held.meta, header: { ...held.meta.header, map: 'another-map' } } };
    expect(() => compareMapCopies(other, held)).toThrow();
  });
});
