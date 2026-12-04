import type { MapVersionEntry } from '@open-northland/map-import/map-versions';
import { describe, expect, it } from 'vitest';
import { prunedVersions } from '../../../src/editor/versions/store.js';

const CURRENT = 3;

/** A version made at minute `at` in map format `mapFormat`. */
function version(name: string, at: number, mapFormat: number, manual = false): MapVersionEntry {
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
    size: 1,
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
});
