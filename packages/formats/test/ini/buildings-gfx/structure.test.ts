import { describe, expect, it } from 'vitest';
import {
  extractConstructionCosts,
  extractHouseRecordLevels,
  extractUpgradeTargets,
  parseIniSections,
} from '../../../src/ini.js';
import { HOUSES_INI } from '../../fixtures/ini-sources.js';

const GFXHOUSES_INI = `[GfxHouse]
EditName "wall"
LogicTribeType 1
LogicType 0 22
LogicConstructionGoods 0 3 3 26
GfxBobId 0 100
[GfxHouse]
EditName "viking home"
LogicTribeType 1
LogicType 0 2
LogicType 1 3
LogicConstructionGoods 0 5 5 2
LogicConstructionGoods 1 24 24
[GfxHouse]
EditName "headquarters"
LogicTribeType 1
LogicType 0 1
GfxBobId 0 200
`;

// The same logic typeIds (2, 3) recur for a HIGHER tribe with a DIFFERENT (cumulative) cost - the
// real data's per-(tribe, typeId) divergence. The lowest-tribeType record must win deterministically.
const GFXHOUSES_OTHER_TRIBE_INI = `[GfxHouse]
EditName "saracen residence"
LogicTribeType 4
LogicType 0 2
LogicType 1 3
LogicConstructionGoods 0 5 5 2 24 24
LogicConstructionGoods 1 5 5 2 24 24 26 26
`;

// The real egypt/saracen lumping: two houses under ONE bracket, the second introduced only by an
// annotated `[GfxHouse] - <name>` line (not a valid `[...]` header, so the parser folds it into the
// section as a junk prop) plus a fresh EditName. Each sub-house's cost/HP lines reuse sizeIdx 0, so
// an unsplit read would join both to a last-wins LogicType table.
const GFXHOUSE_LUMPED_INI = `[GfxHouse]
EditName "egypt tower"
LogicTribeType 7
LogicType 0 50
LogicConstructionGoods 0 3 3
logichitpoints 0 60000
[GfxHouse] - Farma
EditName "egypt farm"
LogicTribeType 7
LogicType 0 51
LogicConstructionGoods 0 5
logichitpoints 0 25000
`;

describe('extractConstructionCosts', () => {
  it('joins per-level LogicConstructionGoods onto typeId, run-length-encoding the good list', () => {
    const costs = extractConstructionCosts(parseIniSections(GFXHOUSES_INI));
    // wall: `3 3 26` -> 2x good 3 + 1x good 26
    expect(costs.get(22)).toEqual([
      { goodType: 3, amount: 2 },
      { goodType: 26, amount: 1 },
    ]);
    // home level 0 (typeId 2) and level 1 (typeId 3) each carry their OWN cost (not cumulative)
    expect(costs.get(2)).toEqual([
      { goodType: 5, amount: 2 },
      { goodType: 2, amount: 1 },
    ]);
    expect(costs.get(3)).toEqual([{ goodType: 24, amount: 2 }]);
    // headquarters has a LogicType but no LogicConstructionGoods -> no entry (free to start)
    expect(costs.has(1)).toBe(false);
  });

  it('collapses a per-(tribe, typeId) cost to the lowest-tribeType record (deterministic reference tribe)', () => {
    // viking (tribe 1) before saracen (tribe 4): the order in the parsed list must not matter.
    const costs = extractConstructionCosts(
      parseIniSections(`${GFXHOUSES_OTHER_TRIBE_INI}\n${GFXHOUSES_INI}`),
    );
    // tribe 1's cost wins for the shared typeIds even though tribe 4 was parsed first.
    expect(costs.get(2)).toEqual([
      { goodType: 5, amount: 2 },
      { goodType: 2, amount: 1 },
    ]);
    expect(costs.get(3)).toEqual([{ goodType: 24, amount: 2 }]);
  });

  it('collapses a typeId that maps to several sizeIdx within one record to the lowest sizeIdx (base stage)', () => {
    // Mirrors the real "viking pottery" (LogicType {1:21, 2:21}) and the multi-stage wonders: one
    // typeId at two sizeIdx, each with its OWN construction line. The lower sizeIdx (the first build
    // stage) must win deterministically regardless of which LogicConstructionGoods line is parsed first.
    const costs = extractConstructionCosts(
      parseIniSections(`[GfxHouse]
EditName "pottery"
LogicTribeType 1
LogicType 1 21
LogicType 2 21
LogicConstructionGoods 2 9 9 9
LogicConstructionGoods 1 3
`),
    );
    // sizeIdx 1 (`3`) wins over sizeIdx 2 (`9 9 9`), even though the size-2 line is parsed first.
    expect(costs.get(21)).toEqual([{ goodType: 3, amount: 1 }]);
  });

  it('splits a lumped [GfxHouse] bracket so each sub-house cost joins its own typeId', () => {
    const costs = extractConstructionCosts(parseIniSections(GFXHOUSE_LUMPED_INI));
    // The tower's cost must not land on the farm's typeId (the pre-split last-wins mis-join).
    expect(costs.get(50)).toEqual([{ goodType: 3, amount: 2 }]);
    expect(costs.get(51)).toEqual([{ goodType: 5, amount: 1 }]);
  });

  it('returns an empty map for sources with no [GfxHouse] records (the logic-only tables)', () => {
    expect(extractConstructionCosts(parseIniSections(HOUSES_INI)).size).toBe(0);
  });
});

describe('extractHouseRecordLevels hitpoints', () => {
  const hitpointsOf = (ini: string, name: string) =>
    extractHouseRecordLevels(parseIniSections(ini)).find((r) => r.editName === name)?.hitpoints;

  it('joins per-level logichitpoints onto typeId, splitting lumped multi-house brackets', () => {
    const records = extractHouseRecordLevels(parseIniSections(GFXHOUSE_LUMPED_INI));
    expect(records.map((r) => [r.editName, r.typeId, [...r.hitpoints]])).toEqual([
      ['egypt tower', 50, [[0, 60000]]],
      ['egypt farm', 51, [[0, 25000]]],
    ]);
  });

  it('rejects a malformed or non-positive HP line, keeping a standing level beside it', () => {
    const broken = `[GfxHouse]
EditName "viking tower"
LogicTribeType 1
LogicType 0 60
LogicType 1 60
logichitpoints 1 30000
logichitpoints 0 x
logichitpoints 0 0
`;
    expect(hitpointsOf(broken, 'viking tower')).toEqual(new Map([[1, 30000]]));
  });
});

describe('extractUpgradeTargets', () => {
  it('chains each level to the next sizeIdx typeId within one record, top level unchained', () => {
    const targets = extractUpgradeTargets(parseIniSections(GFXHOUSES_INI));
    // home level 0 (typeId 2) upgrades into level 1 (typeId 3); level 1 is the record's top.
    expect(targets.get(2)).toBe(3);
    expect(targets.has(3)).toBe(false);
    // single-level records (wall, headquarters) have no chain.
    expect(targets.has(22)).toBe(false);
    expect(targets.has(1)).toBe(false);
  });

  it('never chains across houses lumped into one [GfxHouse] section', () => {
    // Two houses under ONE bracket, split only by EditName (the real saracen/egypt lumping): the
    // first house's level 0 must NOT chain into the second house's LogicType table.
    const lumped = `[GfxHouse]
EditName "first hut"
LogicTribeType 4
LogicType 0 30
EditName "second hut"
LogicTribeType 4
LogicType 1 31
`;
    expect(extractUpgradeTargets(parseIniSections(lumped)).size).toBe(0);
  });

  it('collapses a shared typeId to the lowest-tribeType record chain', () => {
    // Tribe 4 chains typeId 2 into a different target (99); tribe 1 chains 2 -> 3. Tribe 1 must win
    // even though tribe 4 is parsed first (the reference-tribe convention).
    const otherChain = `[GfxHouse]
EditName "saracen residence"
LogicTribeType 4
LogicType 0 2
LogicType 1 99
`;
    const targets = extractUpgradeTargets(parseIniSections(`${otherChain}\n${GFXHOUSES_INI}`));
    expect(targets.get(2)).toBe(3);
  });

  it('returns an empty map for sources with no [GfxHouse] records', () => {
    expect(extractUpgradeTargets(parseIniSections(HOUSES_INI)).size).toBe(0);
  });
});

// Mirrors the real footprint grammar: `LogicBuildBlockArea <x> <y> <run>` (record-wide, NO level
// index), `LogicWalkBlockArea <sizeIdx> <x> <y> <run>`,
// `LogicConstructionWorkArea <sizeIdx> <x> <y> <run>` and `LogicDoorPoint <sizeIdx> <x> <y>` (per level). The two-level "hut" grows its walk-block between levels while the build zone stays fixed.
const GFXHOUSE_FOOTPRINT_INI = `[GfxHouse]
EditName "viking hut"
LogicTribeType 1
LogicType 0 2
LogicType 1 3
LogicBuildBlockArea -2 -1 4
LogicBuildBlockArea -2 0 5
LogicBuildBlockArea -1 1 3
LogicDoorPoint 0 -1 1
LogicDoorPoint 1 0 1
LogicWalkBlockArea 0 -1 -1 2
LogicWalkBlockArea 0 -1 0 3
LogicWalkBlockArea 1 -1 -1 3
LogicWalkBlockArea 1 -1 0 3
LogicWalkBlockArea 1 0 1 1
LogicConstructionWorkArea 0 0 2 2
LogicConstructionWorkArea 0 -2 -2 1
LogicConstructionWorkArea 1 -3 0 1
`;

describe('extractHouseRecordLevels footprints', () => {
  it('expands area runs, keys walk-block/door by level, and shares the build zone family-wide', () => {
    const records = extractHouseRecordLevels(parseIniSections(GFXHOUSE_FOOTPRINT_INI));
    const level0 = records.find((r) => r.typeId === 2)?.footprints.get(0);
    const level1 = records.find((r) => r.typeId === 3)?.footprints.get(1);
    expect(level0).toBeDefined();
    expect(level1).toBeDefined();
    // Level 0's body: rows (-1,-1)x2 and (-1,0)x3, canonical (y then x) order.
    expect(level0?.blocked).toEqual([
      { dx: -1, dy: -1 },
      { dx: 0, dy: -1 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: 0 },
      { dx: 1, dy: 0 },
    ]);
    // Level 1 grows: an extra cell in the -1 row and the (0,1) cell.
    expect(level1?.blocked).toContainEqual({ dx: 1, dy: -1 });
    expect(level1?.blocked).toContainEqual({ dx: 0, dy: 1 });
    // familyBody = union of BOTH levels' bodies - identical on every level's typeId.
    expect(level0?.familyBody).toEqual(level1?.familyBody);
    expect(level0?.familyBody).toContainEqual({ dx: 0, dy: 1 }); // level 1's growth, visible at level 0
    // reserved = familyBody ∪ the build zone (the level-independent exclusion ring).
    expect(level0?.reserved).toEqual(level1?.reserved);
    expect(level0?.reserved).toContainEqual({ dx: -2, dy: -1 }); // build-zone-only margin cell
    // Every family-body cell is reserved (the union keeps walk cells the build zone misses).
    for (const c of level0?.familyBody ?? []) expect(level0?.reserved).toContainEqual(c);
    // The door is per level.
    expect(level0?.door).toEqual({ dx: -1, dy: 1 });
    expect(level1?.door).toEqual({ dx: 0, dy: 1 });
    // The construction work area is per level, its runs expanded in canonical order.
    expect(level0?.workArea).toEqual([
      { dx: -2, dy: -2 },
      { dx: 0, dy: 2 },
      { dx: 1, dy: 2 },
    ]);
    expect(level1?.workArea).toEqual([{ dx: -3, dy: 0 }]);
  });

  it('skips a record with no collision data or hitpoints, and every source without [GfxHouse]', () => {
    const noAreas = `[GfxHouse]
EditName "cart"
LogicTribeType 1
LogicType 0 40
`;
    expect(extractHouseRecordLevels(parseIniSections(noAreas))).toEqual([]);
    expect(extractHouseRecordLevels(parseIniSections(HOUSES_INI))).toEqual([]);
  });
});

// Mirrors the real construction-layer grammar: `GfxBobConstructionLayer <sizeIdx> <upgrade> <bobId>
// <shadowBobId|-1> <fromPct> <toPct>`, joined to typeIds via `LogicType` and fanned out per palette.

describe('extractHouseRecordLevels', () => {
  it("keeps each named record's own footprint and hitpoints per type and level, unwidened", () => {
    const hall = `[GfxHouse]
EditName "viking hall"
LogicTribeType 1
LogicType 0 2
logichitpoints 0 0
logichitpoints 0 30000
logichitpoints 0 40000
LogicWalkBlockArea 0 7 7 1
[GfxHouse]
EditName "viking hall"
LogicTribeType 1
LogicType 0 2
logichitpoints 0 50000
LogicWalkBlockArea 0 9 9 1
`;
    const records = extractHouseRecordLevels(parseIniSections(`${GFXHOUSE_FOOTPRINT_INI}\n${hall}`));

    const hut = records.filter((r) => r.editName === 'viking hut');
    expect(hut.map((r) => [r.tribe, r.typeId, [...r.footprints.keys()]])).toEqual([
      [1, 2, [0]],
      [1, 3, [1]],
    ]);
    expect(hut[0]?.footprints.get(0)?.door).toEqual({ dx: -1, dy: 1 });
    expect(hut[1]?.footprints.get(1)?.door).toEqual({ dx: 0, dy: 1 });
    // A repeated name keeps its first record, and a level its first valid line.
    const [ownHall, ...rest] = records.filter((r) => r.editName === 'viking hall');
    expect(rest).toEqual([]);
    expect(ownHall?.hitpoints).toEqual(new Map([[0, 30000]]));
    expect(ownHall?.footprints.get(0)?.familyBody).toEqual([{ dx: 7, dy: 7 }]);
  });

  it('skips a record without an EditName or a tribe', () => {
    const anonymous = `[GfxHouse]
LogicType 0 2
logichitpoints 0 30000
[GfxHouse]
EditName "no tribe"
LogicType 0 2
logichitpoints 0 30000
`;
    expect(extractHouseRecordLevels(parseIniSections(anonymous))).toEqual([]);
  });
});
