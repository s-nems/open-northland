import type { MapVersionEntry } from '@open-northland/map-import/map-versions';
import { describe, expect, it } from 'vitest';
import { AUTO_VERSIONS_BUDGET_BYTES, prunedVersions } from '../../src/versions/store.js';

const CURRENT = 3;

/** A version made at minute `at` in map format `mapFormat`. */
function version(name: string, at: number, mapFormat: number, manual = false, size = 1): MapVersionEntry {
  return {
    ...(manual ? { kind: 'manual' as const } : { kind: 'auto' as const, reason: 'session' as const }),
    name,
    madeAt: at * 60_000,
    label: null,
    description: null,
    revision: at,
    savedAt: null,
    release: '0.9.0',
    mapFormat,
    size,
  };
}

/** The names of the versions a prune removes of `versions` once the one named `made` was made. */
function pruned(versions: readonly MapVersionEntry[], made: string): string[] {
  const last = versions.find((each) => each.name === made);
  if (last === undefined) throw new Error(`no version ${made}`);
  return prunedVersions(versions, last, CURRENT).map((each) => each.name);
}

describe('pruning automatic versions', () => {
  it('keeps the newest five, the newest of each other format and every named version', () => {
    const versions = [
      version('format-1-old', 1, 1),
      version('format-1-new', 2, 1),
      version('named-old', 3, 1, true),
      version('format-2', 4, 2),
      ...[5, 6, 7, 8, 9, 10, 11].map((at) => version(`current-${at}`, at, CURRENT)),
    ];
    expect(pruned(versions, 'current-11').sort()).toEqual(['current-5', 'current-6', 'format-1-old']);
  });

  it('removes the oldest automatic versions past the byte budget, never the newest or a named one', () => {
    const third = AUTO_VERSIONS_BUDGET_BYTES / 3;
    const versions = [
      version('old', 1, CURRENT, false, third),
      version('named', 2, CURRENT, true, AUTO_VERSIONS_BUDGET_BYTES),
      version('middle', 3, CURRENT, false, third),
      version('new', 4, CURRENT, false, third),
      version('newest', 5, CURRENT, false, third),
    ];
    expect(pruned(versions, 'newest')).toEqual(['old']);
    const huge = [
      version('older', 1, CURRENT, false, 1),
      version('huge', 2, CURRENT, false, 2 * AUTO_VERSIONS_BUDGET_BYTES),
    ];
    expect(pruned(huge, 'huge')).toEqual(['older']);
  });

  it('keeps the newest version of an older format outside the byte budget', () => {
    const half = AUTO_VERSIONS_BUDGET_BYTES / 2;
    const versions = [
      version('format-2', 3, 2, false, AUTO_VERSIONS_BUDGET_BYTES),
      version('older', 1, CURRENT, false, half),
      version('new', 2, CURRENT, false, half),
      version('newest', 4, CURRENT, false, half),
    ];
    expect(pruned(versions, 'newest')).toEqual(['older']);
  });

  it('ranks versions a clock set back since dates after the one just made by the revision of their map', () => {
    const at = (name: string, minute: number, revision: number) => ({
      ...version(name, minute, CURRENT),
      revision,
    });
    const ahead = [1, 2, 3, 4, 5].map((nth) => at(`ahead-${nth}`, 100 + nth, nth));
    // Those made since the clock was set back stay, though every one of the others is dated after them.
    expect(pruned([...ahead, at('since-1', 10, 6), at('since-2', 11, 7)], 'since-2').sort()).toEqual([
      'ahead-1',
      'ahead-2',
    ]);
    const before = [1, 2, 3, 4].map((nth) => at(`before-${nth}`, nth, nth));
    expect(pruned([...before, at('ahead', 100, 5), at('since', 10, 6)], 'since')).toEqual(['before-1']);
  });
});
