import type { ProblemSubject } from '@open-northland/editor/check';
import type { ElevationField } from '@open-northland/render/data';
import { describe, expect, it } from 'vitest';
import { SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { placeOf } from '../../../../src/entries/editor/check/place.js';

const LIFT = 16;
const FLAT: ElevationField = { maxLift: LIFT, liftAt: () => LIFT, liftAtNode: () => LIFT };
const CELLS = { width: 10, height: 10, liftAt: () => LIFT };
const cellOf = (subMap: ProblemSubject['subMap']): ProblemSubject => ({
  subMap,
  thing: { kind: 'cell', cell: 12 },
});

describe("a finding's place on the map", () => {
  it('stands on the view of its own scope only', () => {
    const onSubMap = { subject: cellOf(SUB_MAP) };
    expect(placeOf(onSubMap, SUB_MAP, CELLS, FLAT)).toEqual(
      placeOf({ subject: cellOf(null) }, null, CELLS, FLAT),
    );
    expect(placeOf(onSubMap, SUB_MAP, CELLS, FLAT)).not.toBeNull();
    expect(placeOf(onSubMap, null, CELLS, FLAT)).toBeNull();
    expect(placeOf({ subject: cellOf(null) }, SUB_MAP, CELLS, FLAT)).toBeNull();
  });
});
