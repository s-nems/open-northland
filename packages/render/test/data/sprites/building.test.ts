import { describe, expect, it } from 'vitest';
import {
  type AuthoredBuildingDraw,
  type BuildingTypeBinding,
  bobKey,
  buildingBodiesRebound,
  buildTimeThreshold,
  finishedBuildingBobKeys,
  houseRecordKey,
  resolveBuildingDoorDraw,
  resolveBuildingDraw,
  resolveBuildingOverlayDraw,
  resolveConstructionDraws,
  resolveSpriteBobId,
  resolveUpgradeConstructionDraws,
  resolveUpgradeDraws,
} from '../../../src/data/sprites/index.js';
import type { DrawItem, SpriteBindings } from '../../../src/index.js';
import { drawItem } from '../../support/fixtures.js';

describe('resolveSpriteBobId - per-type building binding', () => {
  function building(typeId?: number): DrawItem {
    return drawItem('building', typeId !== undefined ? { typeId } : {});
  }
  // home=41, well=131, farm=60 - a subset of VIKING_HOUSE01_BOBS.
  const bindings: SpriteBindings = {
    settler: 10,
    building: { byType: { 6: 41, 10: 131, 12: 60 }, default: 11 },
    resource: 30,
  };

  it('draws each building type its own bob (the LogicType -> GfxBobId join)', () => {
    expect(resolveSpriteBobId(building(6), bindings)).toBe(41);
    expect(resolveSpriteBobId(building(10), bindings)).toBe(131);
    expect(resolveSpriteBobId(building(12), bindings)).toBe(60);
  });

  it('falls back to the default house for an unmapped type id', () => {
    expect(resolveSpriteBobId(building(999), bindings)).toBe(11);
  });
});

/** The wonders' own tribe, and a map-placed home of it the authored-level case draws. */
const WONDER_TRIBE = 5;
const HOME = 6;
const AUTHORED_HOME = 4;

describe('resolveBuildingDraw - layer-qualified (multi-.bmd) building binding', () => {
  function building(typeId?: number): DrawItem {
    return drawItem('building', typeId !== undefined ? { typeId } : {});
  }
  // typeId 1 is the viking HQ, which lives in its own family (viking4 bob 34).
  const binding: BuildingTypeBinding = {
    byType: { 10: 131, 1: { layer: 'viking4', bob: 34 } },
    default: 11,
  };

  it('an unqualified bob ref resolves to no layer (the default building layer)', () => {
    expect(resolveBuildingDraw(binding, building(10))).toEqual({ bob: 131 });
  });

  it('a layer-qualified ref carries both its bob and its family layer', () => {
    expect(resolveBuildingDraw(binding, building(1))).toEqual({ bob: 34, layer: 'viking4' });
  });

  it('falls back to the (plain) default for an unmapped type id and a missing type id', () => {
    expect(resolveBuildingDraw(binding, building(999))).toEqual({ bob: 11 });
    expect(resolveBuildingDraw(binding, building())).toEqual({ bob: 11 });
  });

  it('honours a layer-qualified default for an unmapped type', () => {
    const qualifiedDefault: BuildingTypeBinding = {
      byType: { 10: 131 },
      default: { layer: 'viking4', bob: 44 },
    };
    expect(resolveBuildingDraw(qualifiedDefault, building(999))).toEqual({ bob: 44, layer: 'viking4' });
  });

  it('a plain-number binding resolves to that bob with no layer (back-compat)', () => {
    expect(resolveBuildingDraw(20, building(6))).toEqual({ bob: 20 });
    expect(resolveBuildingDraw(20, building())).toEqual({ bob: 20 });
  });

  it("draws a wonder's stage by the building's level, and its own tribe's body at a level it lacks", () => {
    const WONDER = 51;
    const VIKING = 1;
    const staged: BuildingTypeBinding = {
      byType: { [WONDER]: 0 },
      byTypeLevel: { [WONDER]: { 0: 1, 1: 5, 2: 0 } },
      byTribe: { [VIKING]: { byType: { [WONDER]: 9 } } },
      default: 11,
    };
    const at = (level: number, tribe?: number): DrawItem =>
      drawItem('building', { typeId: WONDER, level, ...(tribe !== undefined ? { tribe } : {}) });
    expect(resolveBuildingDraw(staged, at(0))).toEqual({ bob: 1 });
    expect(resolveBuildingDraw(staged, at(1))).toEqual({ bob: 5 });
    expect(resolveBuildingDraw(staged, at(3))).toEqual({ bob: 0 });
    expect(resolveBuildingDraw(staged, at(1, VIKING))).toEqual({ bob: 9 });
  });

  it("keeps a map-placed wonder's authored body at its own level and draws another level's stage", () => {
    const WONDER = 47;
    const TOP_STAGE = 2;
    const AUTHORED_REF = 3;
    const authored: BuildingTypeBinding = {
      byType: { [WONDER]: 0, [HOME]: 41 },
      byTypeLevel: { [WONDER]: { 0: 1, 1: 5, [TOP_STAGE]: 0 } },
      byEntity: new Map([
        [
          AUTHORED_REF,
          { typeId: WONDER, tribe: WONDER_TRIBE, level: TOP_STAGE, body: { layer: 'map', bob: 7 } },
        ],
        [
          AUTHORED_HOME,
          { typeId: HOME, tribe: WONDER_TRIBE, level: TOP_STAGE, body: { layer: 'map', bob: 8 } },
        ],
      ]),
      default: 11,
    };
    const at = (ref: number, typeId: number, level: number): DrawItem =>
      drawItem('building', { ref, typeId, level, tribe: WONDER_TRIBE });
    expect(resolveBuildingDraw(authored, at(AUTHORED_REF, WONDER, TOP_STAGE))).toEqual({
      layer: 'map',
      bob: 7,
    });
    // A scripted level change rebuilt it at level 0: that stage's body, not the authored top stage.
    expect(resolveBuildingDraw(authored, at(AUTHORED_REF, WONDER, 0))).toEqual({ bob: 1 });
    // A type drawing one body at every level keeps its authored body whatever its level reads.
    expect(resolveBuildingDraw(authored, at(AUTHORED_HOME, HOME, 0))).toEqual({ layer: 'map', bob: 8 });
  });

  it('draws the house record a building stands as, and its type for any other record', () => {
    const HEADQUARTERS = 1;
    const VIKING = 1;
    const HALL = 'viking headquarters house';
    const binding: BuildingTypeBinding = {
      byType: { [HEADQUARTERS]: 34 },
      byRecord: new Map([
        [
          houseRecordKey(VIKING, HEADQUARTERS, HALL),
          { typeId: HEADQUARTERS, tribe: VIKING, level: 0, body: 44 },
        ],
      ]),
      default: 11,
    };
    const hq = (record?: string): DrawItem =>
      drawItem('building', { typeId: HEADQUARTERS, tribe: VIKING, level: 0, ...(record ? { record } : {}) });
    expect(resolveBuildingDraw(binding, hq(HALL))).toEqual({ bob: 44 });
    expect(resolveBuildingDraw(binding, hq())).toEqual({ bob: 34 });
    expect(resolveBuildingDraw(binding, hq('viking headquarters'))).toEqual({ bob: 34 });
    expect(finishedBuildingBobKeys(binding).has(bobKey({ bob: 44 }))).toBe(true);
  });
});

describe('resolveBuildingDraw - the per-tribe skins', () => {
  const building = (typeId: number, tribe?: number): DrawItem =>
    drawItem('building', tribe === undefined ? { typeId } : { typeId, tribe });

  // The same `typeId` recurs per tribe with its own bob: a saracen mill and a viking mill share the type
  // and must not share the body. The base tables are the sheet's base tribe (viking).
  const binding: BuildingTypeBinding = {
    byType: { 13: 70, 6: 41 },
    default: 11,
    byTribe: {
      1: { byType: { 13: 70, 6: 41 } },
      4: { byType: { 13: { layer: 'saracen', bob: 12 } } },
    },
  };

  it('draws each tribe its own bob for the shared type', () => {
    expect(resolveBuildingDraw(binding, building(13, 1))).toEqual({ bob: 70 });
    expect(resolveBuildingDraw(binding, building(13, 4))).toEqual({ bob: 12, layer: 'saracen' });
  });

  it('falls back to the base tribe for a type the drawing tribe does not skin', () => {
    // Every civilization shares the typeId space but skins only part of it; the base body beats the
    // generic default house, which carries no building identity at all.
    expect(resolveBuildingDraw(binding, building(6, 4))).toEqual({ bob: 41 });
  });

  it('falls back to the base tables for a tribe whose art was never loaded, and for a tribe-less item', () => {
    expect(resolveBuildingDraw(binding, building(13, 7))).toEqual({ bob: 70 });
    expect(resolveBuildingDraw(binding, building(13))).toEqual({ bob: 70 });
  });

  it('still lands on the default for a type no tribe skins', () => {
    expect(resolveBuildingDraw(binding, building(999, 4))).toEqual({ bob: 11 });
  });

  it('counts every tribe skin as a finished-building sprite', () => {
    // The construction rise drops a stage that reuses a finished body; missing a tribe's bobs there
    // would let a saracen mill creep up as a half-built cottage.
    const keys = finishedBuildingBobKeys(binding);
    expect(keys.has(bobKey({ bob: 12, layer: 'saracen' }))).toBe(true);
    expect(keys.has(bobKey({ bob: 70 }))).toBe(true);
  });
});

describe('resolveBuildingDraw - the palette skins', () => {
  const building = (ref: number, typeId: number, tribe?: number): DrawItem =>
    drawItem('building', tribe === undefined ? { ref, typeId } : { ref, typeId, tribe });

  // A farm listing two `GfxPalette` skins beside a single-skin home; the base tribe skins the farm too.
  const house02 = { layer: 'house02', bob: 60 };
  const binding: BuildingTypeBinding = {
    byType: { 12: 60, 6: 41 },
    altSkins: [{ byType: { 12: house02, 6: 41 } }],
    default: 11,
    byTribe: { 2: { byType: { 6: 7 } } },
  };

  it('draws skin `id % count` by the building entity id', () => {
    expect(resolveBuildingDraw(binding, building(4, 12))).toEqual({ bob: 60 });
    expect(resolveBuildingDraw(binding, building(5, 12))).toEqual(house02);
    expect(resolveBuildingDraw(binding, building(5, 6))).toEqual({ bob: 41 });
  });

  it('keeps the slot through the base-tribe fallback, and draws slot 0 for an id-less ghost', () => {
    expect(resolveBuildingDraw(binding, building(5, 12, 2))).toEqual(house02);
    expect(resolveBuildingDraw(binding, building(-1, 12))).toEqual({ bob: 60 });
  });

  it('counts every skin as a finished-building sprite', () => {
    expect(finishedBuildingBobKeys(binding).has(bobKey(house02))).toBe(true);
  });
});

describe('resolveConstructionDraws - construction-stage stack for an under-construction building', () => {
  /** Omitting `builtPct` makes a finished building. */
  function site(typeId: number, builtPct?: number): DrawItem {
    return drawItem('building', { typeId, ...(builtPct !== undefined ? { builtPct } : {}) });
  }
  // The viking-home shape: foundation 0-50, scaffold 10-70, body 20-100, stacked in list order.
  const binding: BuildingTypeBinding = {
    byType: { 2: 1 },
    default: 11,
    constructionByType: {
      2: [
        { bob: 102, fromPct: 0, toPct: 50 },
        { bob: 103, fromPct: 10, toPct: 70 },
        { bob: 101, layer: 'viking4', fromPct: 20, toPct: 100 },
      ],
    },
  };

  it('shows only the grey foundation at 0% and the full overlap mid-build, in stacking order', () => {
    // Each draw carries its own [fromPct,toPct] window - the per-pixel reveal maps progress into it.
    expect(resolveConstructionDraws(binding, site(2, 0))).toEqual([{ bob: 102, fromPct: 0, toPct: 50 }]);
    expect(resolveConstructionDraws(binding, site(2, 30))).toEqual([
      { bob: 102, fromPct: 0, toPct: 50 },
      { bob: 103, fromPct: 10, toPct: 70 },
      { bob: 101, layer: 'viking4', fromPct: 20, toPct: 100 },
    ]);
  });

  it('keeps a scaffold past its own window while a higher-stack layer still reveals over it', () => {
    // At 99% both scaffolds are past their own toPct, but the body above them (bob 101, [20,100]) is
    // still revealing, so the roof grows over the scaffold instead of the scaffold vanishing at 70%.
    expect(resolveConstructionDraws(binding, site(2, 99))).toEqual([
      { bob: 102, fromPct: 0, toPct: 50 },
      { bob: 103, fromPct: 10, toPct: 70 },
      { bob: 101, layer: 'viking4', fromPct: 20, toPct: 100 },
    ]);
  });

  it('retires a top-stack teardown overlay at its own window (nothing above covers it)', () => {
    // The frank-well shape: a full-window body (bob 1) under a teardown overlay (bob 2, [0,30]). Nothing
    // covers the highest stack layer, so it must come down at its own window rather than at completion.
    const well: BuildingTypeBinding = {
      byType: {},
      default: 11,
      constructionByType: {
        2: [
          { bob: 1, fromPct: 0, toPct: 100 },
          { bob: 2, fromPct: 0, toPct: 30 },
        ],
      },
    };
    expect(resolveConstructionDraws(well, site(2, 20))).toEqual([
      { bob: 1, fromPct: 0, toPct: 100 },
      { bob: 2, fromPct: 0, toPct: 30 },
    ]);
    expect(resolveConstructionDraws(well, site(2, 50))).toEqual([{ bob: 1, fromPct: 0, toPct: 100 }]);
  });

  it('returns null for a finished building, an unmapped type, and a table-less/plain binding', () => {
    expect(resolveConstructionDraws(binding, site(2))).toBeNull();
    expect(resolveConstructionDraws(binding, site(999, 30))).toBeNull();
    expect(resolveConstructionDraws({ byType: {}, default: 11 }, site(2, 30))).toBeNull();
    expect(resolveConstructionDraws(20, site(2, 30))).toBeNull();
  });

  it('floors an out-of-range progress on the first stage so a site never draws as nothing', () => {
    const gappy: BuildingTypeBinding = {
      byType: {},
      default: 11,
      constructionByType: { 2: [{ bob: 102, fromPct: 10, toPct: 50 }] },
    };
    expect(resolveConstructionDraws(gappy, site(2, 0))).toEqual([{ bob: 102, fromPct: 10, toPct: 50 }]);
  });
});

describe('resolveUpgradeDraws / resolveUpgradeConstructionDraws - an upgrading building', () => {
  const upgrading = (tribe: number, upgradePct = 50, upgradeTypeId = 3): DrawItem =>
    drawItem('building', { typeId: 2, tribe, upgradePct, upgradeTypeId });
  // Only the viking skin has upgrade rows, as in the mod's `[GfxHouse]` data; the frank skin rises its
  // next tier (type 3) from its own from-scratch stack instead.
  const vikingNextTier = { bob: 11, fromPct: 0, toPct: 100 };
  const frankFoundation = { layer: 'frank', bob: 26, fromPct: 0, toPct: 53 };
  const frankScaffold = { layer: 'frank', bob: 27, fromPct: 0, toPct: 100 };
  const frankBody = { layer: 'frank', bob: 24, fromPct: 35, toPct: 100 };
  const binding: BuildingTypeBinding = {
    byType: { 2: 1 },
    default: 11,
    upgradeByType: { 2: [vikingNextTier] },
    upgradeTargetByType: { 2: 3 },
    byTribe: {
      1: { byType: { 2: 1 }, upgradeByType: { 2: [vikingNextTier] } },
      2: {
        byType: { 2: { layer: 'frank', bob: 28 } },
        constructionByType: { 3: [frankFoundation, frankScaffold, frankBody] },
      },
    },
  };

  it("reveals the drawing tribe's own next tier over the old body, with its target's stack beside it", () => {
    const vikingScaffold = { bob: 13, fromPct: 10, toPct: 70 };
    const withStack = { ...binding, constructionByType: { 3: [vikingScaffold] } };
    expect(resolveUpgradeDraws(withStack, upgrading(1))).toEqual([vikingNextTier]);
    expect(resolveUpgradeConstructionDraws(withStack, upgrading(1))).toEqual([vikingScaffold]);
  });

  it("rebuilds the next tier from scratch for a tribe without upgrade rows, never borrowing the base tribe's", () => {
    // A frank home rising into a viking house would swap skins again when the upgrade lands.
    expect(resolveUpgradeDraws(binding, upgrading(2))).toBeNull();
    expect(resolveUpgradeConstructionDraws(binding, upgrading(2, 10))).toEqual([
      frankFoundation,
      frankScaffold,
    ]);
    expect(resolveUpgradeConstructionDraws(binding, upgrading(2, 50))).toEqual([
      frankFoundation,
      frankScaffold,
      frankBody,
    ]);
  });

  it('raises a site skipping tiers as its target from scratch, since upgrade rows hold the next tier only', () => {
    const vikingTop = { bob: 40, fromPct: 0, toPct: 100 };
    const skipping = { ...binding, constructionByType: { 4: [vikingTop] } };
    const jump = upgrading(1, 50, 4);
    expect(resolveUpgradeDraws(skipping, jump)).toBeNull();
    expect(resolveUpgradeConstructionDraws(skipping, jump)).toEqual([vikingTop]);
  });

  it('keeps the old body for a target with no construction stack or a finished building', () => {
    expect(resolveUpgradeConstructionDraws(binding, upgrading(2, 50, 4))).toBeNull();
    expect(
      resolveUpgradeConstructionDraws(binding, drawItem('building', { typeId: 2, tribe: 2 })),
    ).toBeNull();
  });
});

describe('buildTimeThreshold - progress → TimeMask threshold within a stage window', () => {
  it('maps the window linearly onto 0–255 (window start → 0, window end → 255)', () => {
    expect(buildTimeThreshold(0.2, 20, 100)).toBe(0);
    expect(buildTimeThreshold(0.6, 20, 100)).toBe(128);
    expect(buildTimeThreshold(1, 20, 100)).toBe(255);
    expect(buildTimeThreshold(0.5, 0, 100)).toBe(128);
  });

  it('clamps outside the window and snaps a degenerate window whole', () => {
    expect(buildTimeThreshold(0.1, 20, 100)).toBe(0); // eased display briefly below fromPct
    expect(buildTimeThreshold(1.2, 20, 100)).toBe(255);
    expect(buildTimeThreshold(0.3, 40, 40)).toBe(0); // degenerate: nothing until reached...
    expect(buildTimeThreshold(0.5, 40, 40)).toBe(255); // ...then everything
  });
});

describe('resolveBuildingDoorDraw', () => {
  const binding: BuildingTypeBinding = {
    byType: { 6: 41, 13: { layer: 'miller', bob: 70 }, 14: 80 },
    default: 11,
    doorByBody: { [bobKey({ bob: 41 })]: 56, [bobKey({ bob: 70, layer: 'miller' })]: 77 },
  };
  const house = (typeId: number, fields: Partial<DrawItem> = { doorOpen: true }): DrawItem =>
    drawItem('building', { typeId, ...fields });

  it("draws the open door of the body the building draws, from that body's layer", () => {
    expect(resolveBuildingDoorDraw(binding, house(6))).toEqual({ bob: 56 });
    expect(resolveBuildingDoorDraw(binding, house(13))).toEqual({ bob: 77, layer: 'miller' });
  });

  it('draws none while shut, for a body without a door bob, or on a site', () => {
    expect(resolveBuildingDoorDraw(binding, house(6, {}))).toBeNull();
    expect(resolveBuildingDoorDraw(binding, house(14))).toBeNull();
    expect(resolveBuildingDoorDraw(binding, house(6, { doorOpen: true, builtPct: 50 }))).toBeNull();
    expect(resolveBuildingDoorDraw(binding, house(6, { doorOpen: true, upgradePct: 50 }))).toBeNull();
  });
});

describe('resolveBuildingOverlayDraw - the animated state overlay (the mill rotor)', () => {
  function mill(opts: { working?: boolean; builtPct?: number; typeId?: number } = {}): DrawItem {
    return drawItem('building', {
      typeId: opts.typeId ?? 13,
      ...(opts.working !== undefined ? { working: opts.working } : {}),
      ...(opts.builtPct !== undefined ? { builtPct: opts.builtPct } : {}),
    });
  }
  // The viking mill shape: bladeless body 70, still blade 76, a 3-frame spin; 2 ticks per frame shows the
  // cadence (the real rows step one frame per tick).
  const binding: BuildingTypeBinding = {
    byType: { 13: { layer: 'miller', bob: 70 } },
    default: 11,
    overlayByType: { 13: { layer: 'miller', idle: 76, working: [85, 84, 83], ticksPerFrame: 2 } },
  };

  it('draws the still idle blade while the mill is not producing (any tick)', () => {
    expect(resolveBuildingOverlayDraw(binding, mill(), 0)).toEqual({ bob: 76, layer: 'miller' });
    expect(resolveBuildingOverlayDraw(binding, mill(), 999)).toEqual({ bob: 76, layer: 'miller' });
  });

  it('cycles the spin frames on the free tick clock while producing, at ticksPerFrame cadence', () => {
    const at = (tick: number): number | undefined =>
      resolveBuildingOverlayDraw(binding, mill({ working: true }), tick)?.bob;
    // 2 ticks per frame: 85 85 84 84 83 83, then wrap.
    expect([at(0), at(1), at(2), at(3), at(4), at(5), at(6)]).toEqual([85, 85, 84, 84, 83, 83, 85]);
  });

  it('draws no overlay under construction, for an overlay-less type, and for a plain binding', () => {
    expect(resolveBuildingOverlayDraw(binding, mill({ builtPct: 50 }), 0)).toBeNull();
    expect(resolveBuildingOverlayDraw(binding, mill({ typeId: 2 }), 0)).toBeNull();
    expect(resolveBuildingOverlayDraw(20, mill(), 0)).toBeNull();
  });

  it('falls back per state: a working mill with no spin frames holds the idle blade; a stateless entry draws nothing', () => {
    const idleOnly: BuildingTypeBinding = {
      byType: {},
      default: 11,
      overlayByType: { 13: { idle: 76 } },
    };
    expect(resolveBuildingOverlayDraw(idleOnly, mill({ working: true }), 5)).toEqual({ bob: 76 });
    const empty: BuildingTypeBinding = { byType: {}, default: 11, overlayByType: { 13: {} } };
    expect(resolveBuildingOverlayDraw(empty, mill(), 0)).toBeNull();
  });
});

describe('finishedBuildingBobKeys - the finished-sprite set excluded from the construction rise', () => {
  it('gathers the authored bodies again once the binding says they were joined anew', () => {
    const byEntity = new Map<number, AuthoredBuildingDraw>();
    const binding: BuildingTypeBinding = { byType: { 2: 1 }, default: 99, byEntity };
    expect(finishedBuildingBobKeys(binding).has(bobKey({ bob: 7, layer: 'houses.red' }))).toBe(false);
    byEntity.set(5, { typeId: 2, tribe: 1, level: 0, body: { layer: 'houses.red', bob: 7 } });
    buildingBodiesRebound(binding);
    expect(finishedBuildingBobKeys(binding).has(bobKey({ bob: 7, layer: 'houses.red' }))).toBe(true);
  });

  it('keys every type bob + the default (bare and layer-qualified), so only scaffold stages survive', () => {
    // Two finished homes, one bare and one layer-qualified, plus construction-only scaffold bobs.
    const binding: BuildingTypeBinding = {
      byType: { 2: 1, 3: { layer: 'viking4', bob: 11 } },
      default: 99,
      constructionByType: {
        2: [{ bob: 2 }, { bob: 3 }, { bob: 1 }].map((l) => ({ ...l, fromPct: 0, toPct: 100 })),
      },
    };
    const finished = finishedBuildingBobKeys(binding);
    expect(finished.has(bobKey({ bob: 1 }))).toBe(true);
    expect(finished.has(bobKey({ bob: 11, layer: 'viking4' }))).toBe(true);
    expect(finished.has(bobKey({ bob: 99 }))).toBe(true);
    expect(finished.has(bobKey({ bob: 2 }))).toBe(false);
    expect(finished.has(bobKey({ bob: 3 }))).toBe(false);
    // Filtering the stage stack by this set drops the finished body and keeps the scaffold.
    const midBuild = drawItem('building', { typeId: 2, builtPct: 40 });
    const scaffold = (resolveConstructionDraws(binding, midBuild) ?? []).filter(
      (d) => !finished.has(bobKey(d)),
    );
    expect(scaffold).toEqual([
      { bob: 2, fromPct: 0, toPct: 100 },
      { bob: 3, fromPct: 0, toPct: 100 },
    ]);
  });
});
