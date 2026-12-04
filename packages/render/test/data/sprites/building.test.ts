import { describe, expect, it } from 'vitest';
import {
  bobKey,
  buildingArtGrew,
  buildTimeThreshold,
  finishedBuildingBobKeys,
  type LookArt,
  resolveBuildingDoorDraw,
  resolveBuildingDraw,
  resolveBuildingOverlayDraw,
  resolveConstructionDraws,
  resolveUpgradeConstructionDraws,
  resolveUpgradeDraws,
  resolveUpgradeTargetDraw,
} from '../../../src/data/sprites/index.js';
import type { DrawItem } from '../../../src/index.js';
import { drawItem, lookBinding } from '../../support/fixtures.js';

const DEFAULT_HOUSE = 11;
const HOME = 2;
const HOME_LOOK = 3;
const MILL_LOOK = 5;

const building = (look: number | undefined, fields: Partial<DrawItem> = {}): DrawItem =>
  drawItem('building', { typeId: HOME, ...(look === undefined ? {} : { look }), ...fields });

describe('resolveBuildingDraw - a building draws by its look', () => {
  const binding = lookBinding(
    { [HOME_LOOK]: { body: 41 }, [MILL_LOOK]: { body: { layer: 'miller', bob: 70 } } },
    { default: DEFAULT_HOUSE },
  );

  it("draws its look's body, carrying the body's layer", () => {
    expect(resolveBuildingDraw(binding, building(HOME_LOOK))).toEqual({ bob: 41 });
    expect(resolveBuildingDraw(binding, building(MILL_LOOK))).toEqual({ bob: 70, layer: 'miller' });
  });

  it('draws the default for a look without art and a look-less item', () => {
    expect(resolveBuildingDraw(binding, building(999))).toEqual({ bob: DEFAULT_HOUSE });
    expect(resolveBuildingDraw(binding, building(undefined))).toEqual({ bob: DEFAULT_HOUSE });
    expect(
      resolveBuildingDraw(lookBinding({}, { default: { layer: 'viking4', bob: 7 } }), building(1)),
    ).toEqual({
      bob: 7,
      layer: 'viking4',
    });
    expect(resolveBuildingDraw(20, building(HOME_LOOK))).toEqual({ bob: 20 });
  });

  it("draws the stage of the building's level, and the last stage for a level-less or out-of-range one", () => {
    const WONDER_LOOK = 7;
    const FIRST_RUNG = 1;
    const wonder = lookBinding(
      { [WONDER_LOOK]: { level: FIRST_RUNG, stages: [{ bodies: [1] }, { bodies: [5] }, { bodies: [9] }] } },
      { default: DEFAULT_HOUSE },
    );
    const at = (level: number | undefined) =>
      resolveBuildingDraw(wonder, building(WONDER_LOOK, level === undefined ? {} : { level })).bob;
    expect([at(FIRST_RUNG), at(FIRST_RUNG + 1), at(FIRST_RUNG + 2)]).toEqual([1, 5, 9]);
    expect(at(undefined)).toBe(9);
    expect(at(FIRST_RUNG + 5)).toBe(9);
    expect(at(FIRST_RUNG - 1)).toBe(9);
  });

  it('draws skin `id % count` by the building entity id, and the first skin for an id-less ghost', () => {
    const house01 = 60;
    const house02 = { layer: 'viking4.house02', bob: 60 };
    const skinned = lookBinding(
      { [HOME_LOOK]: { stages: [{ bodies: [house01, house02] }] } },
      { default: 1 },
    );
    expect(resolveBuildingDraw(skinned, building(HOME_LOOK, { ref: 4 }))).toEqual({ bob: 60 });
    expect(resolveBuildingDraw(skinned, building(HOME_LOOK, { ref: 5 }))).toEqual({
      bob: 60,
      layer: 'viking4.house02',
    });
    expect(resolveBuildingDraw(skinned, building(HOME_LOOK, { ref: -1 }))).toEqual({ bob: 60 });
  });
});

describe('resolveConstructionDraws - construction-stage stack for an under-construction building', () => {
  /** Omitting `builtPct` makes a finished building. */
  const site = (look: number, builtPct?: number): DrawItem =>
    building(look, builtPct !== undefined ? { builtPct } : {});
  const withStack = (layers: LookArt['construction']) =>
    lookBinding(
      { [HOME_LOOK]: { body: 1, ...(layers === undefined ? {} : { construction: layers }) } },
      { default: DEFAULT_HOUSE },
    );
  // The viking-home shape: foundation 0-50, scaffold 10-70, body 20-100, stacked in list order.
  const binding = withStack([
    [
      { bob: 102, fromPct: 0, toPct: 50 },
      { bob: 103, fromPct: 10, toPct: 70 },
      { bob: 101, layer: 'viking4', fromPct: 20, toPct: 100 },
    ],
  ]);

  it('shows only the grey foundation at 0% and the full overlap mid-build, in stacking order', () => {
    // Each draw carries its own [fromPct,toPct] window - the per-pixel reveal maps progress into it.
    expect(resolveConstructionDraws(binding, site(HOME_LOOK, 0))).toEqual([
      { bob: 102, fromPct: 0, toPct: 50 },
    ]);
    expect(resolveConstructionDraws(binding, site(HOME_LOOK, 30))).toEqual([
      { bob: 102, fromPct: 0, toPct: 50 },
      { bob: 103, fromPct: 10, toPct: 70 },
      { bob: 101, layer: 'viking4', fromPct: 20, toPct: 100 },
    ]);
  });

  it('keeps a scaffold past its own window while a higher-stack layer still reveals over it', () => {
    expect(resolveConstructionDraws(binding, site(HOME_LOOK, 99))).toEqual([
      { bob: 102, fromPct: 0, toPct: 50 },
      { bob: 103, fromPct: 10, toPct: 70 },
      { bob: 101, layer: 'viking4', fromPct: 20, toPct: 100 },
    ]);
  });

  it('retires a top-stack teardown overlay at its own window (nothing above covers it)', () => {
    // The frank-well shape: a full-window body under a teardown overlay that must come down at its own
    // window rather than at completion.
    const well = withStack([
      [
        { bob: 1, fromPct: 0, toPct: 100 },
        { bob: 2, fromPct: 0, toPct: 30 },
      ],
    ]);
    expect(resolveConstructionDraws(well, site(HOME_LOOK, 20))).toEqual([
      { bob: 1, fromPct: 0, toPct: 100 },
      { bob: 2, fromPct: 0, toPct: 30 },
    ]);
    expect(resolveConstructionDraws(well, site(HOME_LOOK, 50))).toEqual([{ bob: 1, fromPct: 0, toPct: 100 }]);
  });

  it('returns null for a finished building, a look without a stack and a plain binding', () => {
    expect(resolveConstructionDraws(binding, site(HOME_LOOK))).toBeNull();
    expect(resolveConstructionDraws(binding, site(999, 30))).toBeNull();
    expect(resolveConstructionDraws(withStack(undefined), site(HOME_LOOK, 30))).toBeNull();
    expect(resolveConstructionDraws(20, site(HOME_LOOK, 30))).toBeNull();
  });

  it('floors an out-of-range progress on the first stage so a site never draws as nothing', () => {
    const gappy = withStack([[{ bob: 102, fromPct: 10, toPct: 50 }]]);
    expect(resolveConstructionDraws(gappy, site(HOME_LOOK, 0))).toEqual([
      { bob: 102, fromPct: 10, toPct: 50 },
    ]);
  });
});

describe('an upgrading building rises into the look its line reaches', () => {
  const NEXT_TIER = 3;
  const TOP_TIER = 4;
  const STONE_LOOK = 10;
  const NEXT_STONE_LOOK = 11;
  const TOP_STONE_LOOK = 12;
  const PLAIN_LOOK = 20;
  const NEXT_PLAIN_LOOK = 21;
  const nextTierRow = { bob: 13, fromPct: 0, toPct: 100 };
  const stoneScaffold = { layer: 'frank', bob: 27, fromPct: 0, toPct: 100 };
  const stoneBody = { layer: 'frank', bob: 24, fromPct: 35, toPct: 100 };
  const topStack = { layer: 'frank', bob: 40, fromPct: 0, toPct: 100 };
  // A variant line: the stone house rises into the stone look of each tier, never the plain one.
  const binding = lookBinding(
    {
      [STONE_LOOK]: {
        body: { layer: 'frank', bob: 28 },
        upgrade: { typeId: NEXT_TIER, skins: [[nextTierRow]] },
        upgrades: { [NEXT_TIER]: NEXT_STONE_LOOK, [TOP_TIER]: TOP_STONE_LOOK },
      },
      [NEXT_STONE_LOOK]: { body: { layer: 'frank', bob: 24 }, construction: [[stoneScaffold, stoneBody]] },
      [TOP_STONE_LOOK]: { body: { layer: 'frank', bob: 32 }, construction: [[topStack]] },
      [PLAIN_LOOK]: { body: 1, upgrades: { [NEXT_TIER]: NEXT_PLAIN_LOOK } },
      [NEXT_PLAIN_LOOK]: { body: 2 },
    },
    { default: DEFAULT_HOUSE },
  );
  const upgrading = (look: number, upgradeTypeId: number, upgradePct = 50): DrawItem =>
    building(look, { upgradePct, upgradeTypeId });

  it("becomes the target look's body and raises the target look's stack", () => {
    expect(resolveUpgradeTargetDraw(binding, upgrading(STONE_LOOK, NEXT_TIER))).toEqual({
      bob: 24,
      layer: 'frank',
    });
    expect(resolveUpgradeConstructionDraws(binding, upgrading(STONE_LOOK, NEXT_TIER))).toEqual([
      stoneScaffold,
      stoneBody,
    ]);
    expect(resolveUpgradeTargetDraw(binding, upgrading(PLAIN_LOOK, NEXT_TIER))).toEqual({ bob: 2 });
  });

  it("reveals the look's own upgrade rows for the next tier only, and skips them for a jump", () => {
    expect(resolveUpgradeDraws(binding, upgrading(STONE_LOOK, NEXT_TIER))).toEqual([nextTierRow]);
    expect(resolveUpgradeDraws(binding, upgrading(STONE_LOOK, TOP_TIER))).toBeNull();
    expect(resolveUpgradeConstructionDraws(binding, upgrading(STONE_LOOK, TOP_TIER))).toEqual([topStack]);
  });

  it('keeps the old body where the line has no look at the target, and for a building not upgrading', () => {
    expect(resolveUpgradeTargetDraw(binding, upgrading(PLAIN_LOOK, TOP_TIER))).toBeNull();
    expect(resolveUpgradeConstructionDraws(binding, upgrading(PLAIN_LOOK, NEXT_TIER))).toBeNull();
    expect(resolveUpgradeConstructionDraws(binding, building(STONE_LOOK))).toBeNull();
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
  const PLAIN_LOOK = 4;
  const binding = lookBinding(
    {
      [HOME_LOOK]: { body: 41 },
      [MILL_LOOK]: { body: { layer: 'miller', bob: 70 } },
      [PLAIN_LOOK]: { body: 80 },
    },
    {
      default: DEFAULT_HOUSE,
      doorByBody: { [bobKey({ bob: 41 })]: 56, [bobKey({ bob: 70, layer: 'miller' })]: 77 },
    },
  );
  const house = (look: number, fields: Partial<DrawItem> = { doorOpen: true }): DrawItem =>
    building(look, fields);

  it("draws the open door of the body the building draws, from that body's layer", () => {
    expect(resolveBuildingDoorDraw(binding, house(HOME_LOOK))).toEqual({ bob: 56 });
    expect(resolveBuildingDoorDraw(binding, house(MILL_LOOK))).toEqual({ bob: 77, layer: 'miller' });
  });

  it('draws none while shut, for a body without a door bob, or on a site', () => {
    expect(resolveBuildingDoorDraw(binding, house(HOME_LOOK, {}))).toBeNull();
    expect(resolveBuildingDoorDraw(binding, house(PLAIN_LOOK))).toBeNull();
    expect(resolveBuildingDoorDraw(binding, house(HOME_LOOK, { doorOpen: true, builtPct: 50 }))).toBeNull();
    expect(resolveBuildingDoorDraw(binding, house(HOME_LOOK, { doorOpen: true, upgradePct: 50 }))).toBeNull();
  });
});

describe('resolveBuildingOverlayDraw - the animated state overlay (the mill rotor)', () => {
  const mill = (opts: { working?: boolean; builtPct?: number; look?: number } = {}): DrawItem =>
    building(opts.look ?? MILL_LOOK, {
      ...(opts.working !== undefined ? { working: opts.working } : {}),
      ...(opts.builtPct !== undefined ? { builtPct: opts.builtPct } : {}),
    });
  // The viking mill shape: bladeless body 70, still blade 76, a 3-frame spin; 2 ticks per frame shows the
  // cadence (the real rows step one frame per tick).
  const withOverlay = (overlay: NonNullable<LookArt['overlay']>[number]) =>
    lookBinding(
      { [MILL_LOOK]: { body: { layer: 'miller', bob: 70 }, overlay: [overlay] } },
      { default: DEFAULT_HOUSE },
    );
  const binding = withOverlay({ layer: 'miller', idle: 76, working: [85, 84, 83], ticksPerFrame: 2 });

  it('draws the still idle blade while the mill is not producing (any tick)', () => {
    expect(resolveBuildingOverlayDraw(binding, mill(), 0)).toEqual({ bob: 76, layer: 'miller' });
    expect(resolveBuildingOverlayDraw(binding, mill(), 999)).toEqual({ bob: 76, layer: 'miller' });
  });

  it('cycles the spin frames on the free tick clock while producing, at ticksPerFrame cadence', () => {
    const at = (tick: number): number | undefined =>
      resolveBuildingOverlayDraw(binding, mill({ working: true }), tick)?.bob;
    expect([at(0), at(1), at(2), at(3), at(4), at(5), at(6)]).toEqual([85, 85, 84, 84, 83, 83, 85]);
  });

  it('draws no overlay under construction, for an overlay-less look, and for a plain binding', () => {
    expect(resolveBuildingOverlayDraw(binding, mill({ builtPct: 50 }), 0)).toBeNull();
    expect(resolveBuildingOverlayDraw(binding, mill({ look: HOME_LOOK }), 0)).toBeNull();
    expect(resolveBuildingOverlayDraw(20, mill(), 0)).toBeNull();
  });

  it('falls back per state: a working mill with no spin frames holds the idle blade; a stateless entry draws nothing', () => {
    expect(resolveBuildingOverlayDraw(withOverlay({ idle: 76 }), mill({ working: true }), 5)).toEqual({
      bob: 76,
    });
    expect(resolveBuildingOverlayDraw(withOverlay({}), mill(), 0)).toBeNull();
  });
});

describe('finishedBuildingBobKeys - the finished-sprite set excluded from the construction rise', () => {
  it('keys every stage and skin body + the default, so only scaffold stages survive', () => {
    const binding = lookBinding(
      {
        [HOME_LOOK]: {
          stages: [{ bodies: [1] }, { bodies: [{ layer: 'viking4', bob: 11 }] }],
          construction: [[{ bob: 2 }, { bob: 3 }, { bob: 1 }].map((l) => ({ ...l, fromPct: 0, toPct: 100 }))],
        },
      },
      { default: 99 },
    );
    const finished = finishedBuildingBobKeys(binding);
    expect(finished.has(bobKey({ bob: 1 }))).toBe(true);
    expect(finished.has(bobKey({ bob: 11, layer: 'viking4' }))).toBe(true);
    expect(finished.has(bobKey({ bob: 99 }))).toBe(true);
    const midBuild = building(HOME_LOOK, { builtPct: 40 });
    const scaffold = (resolveConstructionDraws(binding, midBuild) ?? []).filter(
      (d) => !finished.has(bobKey(d)),
    );
    expect(scaffold).toEqual([
      { bob: 2, fromPct: 0, toPct: 100 },
      { bob: 3, fromPct: 0, toPct: 100 },
    ]);
  });

  it('gathers the bodies again once the binding took the art of more looks', () => {
    const binding = lookBinding({}, { default: 99 });
    const red = { layer: 'houses.red', bob: 7 };
    expect(finishedBuildingBobKeys(binding).has(bobKey(red))).toBe(false);
    (binding.byLook as (LookArt | undefined)[])[HOME_LOOK] = { level: 0, stages: [{ bodies: [red] }] };
    buildingArtGrew(binding);
    expect(finishedBuildingBobKeys(binding).has(bobKey(red))).toBe(true);
  });
});
