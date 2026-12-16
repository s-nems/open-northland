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

describe('pruning automatic versions', () => {
  it('keeps the newest five, the newest of each other format and every named version', () => {
    const versions = [
      version('format-1-old', 1, 1),
      version('format-1-new', 2, 1),
      version('named-old', 3, 1, true),
      version('format-2', 4, 2),
      ...[5, 6, 7, 8, 9, 10, 11].map((at) => version(`current-${at}`, at, CURRENT)),
    ];
    expect(
      prunedVersions(versions, CURRENT)
        .map((each) => each.name)
        .sort(),
    ).toEqual(['current-5', 'current-6', 'format-1-old']);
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
    expect(prunedVersions(versions, CURRENT).map((each) => each.name)).toEqual(['old']);
    const huge = [
      version('older', 1, CURRENT, false, 1),
      version('huge', 2, CURRENT, false, 2 * AUTO_VERSIONS_BUDGET_BYTES),
    ];
    expect(prunedVersions(huge, CURRENT).map((each) => each.name)).toEqual(['older']);
  });

  it('keeps the newest version of an older format outside the byte budget', () => {
    const half = AUTO_VERSIONS_BUDGET_BYTES / 2;
    const versions = [
      version('format-2', 1, 2, false, AUTO_VERSIONS_BUDGET_BYTES),
      version('older', 2, CURRENT, false, half),
      version('new', 3, CURRENT, false, half),
      version('newest', 4, CURRENT, false, half),
    ];
    expect(prunedVersions(versions, CURRENT).map((each) => each.name)).toEqual(['older']);
  });
});
