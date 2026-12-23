import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import { pickedGroup } from '../../../src/hud/tool-panel/residents/rows.js';
import { createUnitSelection, selectionAfter } from '../../../src/view/unit-controls/selection.js';

/** Classifies every id as a unit, for tests about the set rather than the units-only rule. */
const ALL_UNITS = (): boolean => true;
/** Ids 100 and up stand for buildings in the units-only rule's tests. */
const FIRST_BUILDING = 100;
const BARRACKS = FIRST_BUILDING;
const SCHOOL = FIRST_BUILDING + 1;
const isUnit = (id: number): boolean => id < FIRST_BUILDING;

describe('unit selection set', () => {
  it('replaces the set, or extends it when adding', () => {
    const selection = createUnitSelection(ALL_UNITS);
    selection.apply([1, 2], false);
    expect([...selection.ids()]).toEqual([1, 2]);
    selection.apply([3], true);
    expect([...selection.ids()]).toEqual([1, 2, 3]);
    selection.apply([4], false);
    expect([...selection.ids()]).toEqual([4]);
  });
});

describe('units-only selection rule', () => {
  it('lets a building added to units take the selection alone', () => {
    expect(selectionAfter([1, 2], [BARRACKS], true, isUnit)).toEqual([BARRACKS]);
    expect(selectionAfter([BARRACKS], [SCHOOL], true, isUnit)).toEqual([SCHOOL]);
    expect(selectionAfter([1], [2, BARRACKS, SCHOOL], true, isUnit)).toEqual([SCHOOL]);
  });

  it('lets a unit added to a building replace it, and units then accumulate', () => {
    const replaced = selectionAfter([BARRACKS], [1], true, isUnit);
    expect(replaced).toEqual([1]);
    expect(selectionAfter(replaced, [2, 3], true, isUnit)).toEqual([1, 2, 3]);
  });

  it('drops a held building from a residents Ctrl-click or range union', () => {
    const shown = [1, 2, 3];
    const held = new Set([BARRACKS]);
    expect(selectionAfter(held, pickedGroup('toggle', 2, held, shown, null), false, isUnit)).toEqual([2]);
    expect(selectionAfter(held, pickedGroup('add-range', 3, held, shown, 1), false, isUnit)).toEqual([
      1, 2, 3,
    ]);
  });
});

describe('unit selection gone members', () => {
  const unit = (id: number): Ent => ({ id, components: { Settler: {} } });

  it('drops only the members the snapshot no longer holds, and clears when all went', () => {
    const selection = createUnitSelection(ALL_UNITS);
    selection.apply([1, 2, 3], false);
    const before = selection.version();

    expect(selection.dropGone(snapshotOf([unit(1), unit(3)], 1))).toBe(true);
    expect([...selection.ids()]).toEqual([1, 3]);
    expect(selection.version()).toBe(before + 1);

    expect(selection.dropGone(snapshotOf([], 2))).toBe(true);
    expect(selection.ids().size).toBe(0);
  });
});
