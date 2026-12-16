import {
  type DoorBadge,
  type ElevationField,
  makeElevationField,
  ONE,
  tileToScreen,
} from '@open-northland/render';
import { fixedViewerSeat, switchableViewerSeat } from '@open-northland/world/game/viewer-seat';
import { type Pickable, pickTopAt, topTargetAt } from '@open-northland/world-view/picking';
import { describe, expect, it } from 'vitest';
import { type ClickHitDeps, createClickHits } from '../../../src/view/unit-controls/click-hits.js';

/**
 * The hit priority behind a click: which of the five things that can share one pixel the player gets.
 * Every fixture answers the same world-px point, so nothing but the order can decide the winner.
 */

const HUMAN_PLAYER = 0;
const ENEMY_PLAYER = 1;

const SIGN_ROW_SETTLER = 40;
const GARRISON_TOWER = 50;
const OWNED_UNIT = 60;
const OWNED_BUILDING = 61;
const FLAG_GATHERER = 70;
const SIGNPOST = 80;
const OWNED_WALL = 90;
const OWNED_VEHICLE = 91;
const OWNED_ROAD_SITE = 92;
/** How far a settler's feet stand behind or in front of a road plot, in world px. */
const PLOT_OFFSET = 3;

const DOOR_TILE = { col: 3, row: 5 } as const;
const DOOR = tileToScreen(DOOR_TILE.col, DOOR_TILE.row);
/** Inside the chain's base sign band, and on the mast foot of a flag planted at that same offset. */
const CLICK = { x: DOOR.x, y: DOOR.y - 10 };
const MAST = { stars: 3, dx: 0, dy: -10 };

const mannedDoor = (player: number = HUMAN_PLAYER): DoorBadge => ({
  id: GARRISON_TOWER,
  x: DOOR_TILE.col * ONE,
  y: DOOR_TILE.row * ONE,
  player,
  rows: [{ role: 'single', settler: SIGN_ROW_SETTLER }],
  garrison: MAST,
});

/** The same tower with an empty sign chain, so only its roof flag can answer. */
const flagOnlyDoor = (player: number = HUMAN_PLAYER): DoorBadge => ({ ...mannedDoor(player), rows: [] });

const under = (ref: number, kind: NonNullable<Pickable['kind']>): Pickable => ({
  ref,
  x: CLICK.x,
  y: CLICK.y,
  kind,
});

interface Arms {
  readonly badges?: readonly DoorBadge[];
  readonly owned?: readonly Pickable[];
  readonly vehicles?: readonly Pickable[];
  readonly flags?: readonly Pickable[];
  readonly signposts?: readonly Pickable[];
  readonly observer?: boolean;
  readonly elevation?: ElevationField;
}

const targetsOf = (arms: Arms): ClickHitDeps['targets'] => ({
  owned: (kind) =>
    kind === 'vehicle'
      ? [...(arms.vehicles ?? [])]
      : (arms.owned ?? []).filter((t) => kind === undefined || t.kind === kind),
  signposts: () => [...(arms.signposts ?? [])],
  hasOwnedAt: (wx, wy) => pickTopAt([...(arms.owned ?? []), ...(arms.vehicles ?? [])], wx, wy) !== null,
  hasFlagAt: (wx, wy) => pickTopAt(arms.flags ?? [], wx, wy) !== null,
  hasSignpostAt: (wx, wy) => pickTopAt(arms.signposts ?? [], wx, wy) !== null,
  ownSettlerAt: (wx, wy) =>
    topTargetAt(
      (arms.owned ?? []).filter((t) => t.kind === 'settler'),
      wx,
      wy,
    ),
  flagAt: (wx, wy) => topTargetAt(arms.flags ?? [], wx, wy),
});

const hitsFor = (arms: Arms): ReturnType<typeof createClickHits> =>
  createClickHits({
    doorBadges: () => arms.badges ?? [],
    targets: targetsOf(arms),
    viewer: arms.observer === true ? switchableViewerSeat(null) : fixedViewerSeat(HUMAN_PLAYER),
    ...(arms.elevation !== undefined ? { elevation: arms.elevation } : {}),
  });

/** A feet row further down the screen, drawn over {@link under}'s row yet still under the click. */
const DEPTH_STEP = 8;
const frontOf = (ref: number, kind: NonNullable<Pickable['kind']>): Pickable => ({
  ...under(ref, kind),
  y: CLICK.y + DEPTH_STEP,
});

const OWNED_ARM = [under(OWNED_UNIT, 'settler')];
const FLAG_ARM = [under(FLAG_GATHERER, 'settler')];
const SIGNPOST_ARM = [under(SIGNPOST, 'signpost')];
const VEHICLE_ARM = [under(OWNED_VEHICLE, 'vehicle')];

/** A sign row, a garrison flag, a unit, a gatherer's drop-off flag, a vehicle and a signpost, all under
 *  one pixel. */
const ALL: Arms = {
  badges: [mannedDoor()],
  owned: OWNED_ARM,
  vehicles: VEHICLE_ARM,
  flags: FLAG_ARM,
  signposts: SIGNPOST_ARM,
};

const selected = (arms: Arms): number | null => hitsFor(arms).selectionAt(CLICK.x, CLICK.y);

describe('click hit priority', () => {
  it('is one point every arm answers to on its own, so only the order can decide', () => {
    expect(selected({ badges: [mannedDoor()] })).toBe(SIGN_ROW_SETTLER);
    expect(selected({ badges: [flagOnlyDoor()] })).toBe(GARRISON_TOWER);
    expect(selected({ owned: OWNED_ARM })).toBe(OWNED_UNIT);
    expect(selected({ flags: FLAG_ARM })).toBe(FLAG_GATHERER);
    expect(selected({ vehicles: VEHICLE_ARM })).toBe(OWNED_VEHICLE);
    expect(selected({ signposts: SIGNPOST_ARM })).toBe(SIGNPOST);
  });

  it('gives a sign row the click over every arm below it', () => {
    expect(selected(ALL)).toBe(SIGN_ROW_SETTLER);
  });

  it('gives a unit standing on the house row or in front of it the click over its door markers', () => {
    const at = (dy: number): Pickable => ({ ...under(OWNED_UNIT, 'settler'), y: DOOR.y + dy });
    for (const door of [mannedDoor(), flagOnlyDoor()]) {
      expect(selected({ badges: [door], owned: [at(0)] })).toBe(OWNED_UNIT);
      expect(selected({ badges: [door], owned: [at(2)] })).toBe(OWNED_UNIT);
      expect(hitsFor({ badges: [door], owned: [at(2)] }).doorMarkerAt(CLICK.x, CLICK.y)).toBeNull();
    }
  });

  it('falls to the garrison flag when the door flies no sign chain', () => {
    expect(selected({ ...ALL, badges: [flagOnlyDoor()] })).toBe(GARRISON_TOWER);
  });

  it('gives a drop-off flag the click over a building, even one drawn in front of it', () => {
    expect(selected({ flags: FLAG_ARM, owned: [under(OWNED_BUILDING, 'building')] })).toBe(FLAG_GATHERER);
    expect(selected({ flags: FLAG_ARM, owned: [frontOf(OWNED_BUILDING, 'building')] })).toBe(FLAG_GATHERER);
  });

  it.each([true, undefined])('ranks settlers above buildings with pixel verdict %s', (pixelVerdict) => {
    const building: Pickable = {
      ...frontOf(OWNED_BUILDING, 'building'),
      box: { minX: CLICK.x - 80, maxX: CLICK.x + 80, minY: CLICK.y - 100, maxY: CLICK.y + 30 },
      pixelHit: () => pixelVerdict,
    };
    const settler = under(OWNED_UNIT, 'settler');
    // Construction sites return no pixel verdict and keep the full future building bounds.
    for (const owned of [
      [building, settler],
      [settler, building],
    ]) {
      const hits = hitsFor({ owned, signposts: SIGNPOST_ARM });
      expect(hits.selectionAt(CLICK.x, CLICK.y)).toBe(OWNED_UNIT);
      expect(hits.selectionAt(CLICK.x + 50, CLICK.y)).toBe(OWNED_BUILDING);
    }
  });

  it('keeps depth and id tie breaks among settlers above an overlapping building', () => {
    const front = frontOf(OWNED_UNIT + 2, 'settler');
    const tied = { ...front, ref: OWNED_UNIT + 3 };
    const building = { ...frontOf(OWNED_BUILDING, 'building'), y: CLICK.y + 20 };
    expect(selected({ owned: [tied, building, under(OWNED_UNIT, 'settler'), front] })).toBe(tied.ref);
  });

  it('keeps transparent building pixels clickable through to a signpost', () => {
    const building = { ...frontOf(OWNED_BUILDING, 'building'), pixelHit: () => false };
    expect(selected({ owned: [building], signposts: SIGNPOST_ARM })).toBe(SIGNPOST);
    expect(selected({ owned: [building] })).toBeNull();
  });

  it('ranks a drop-off flag with a settler, so the one drawn in front takes the click', () => {
    const settlerInFront = frontOf(OWNED_UNIT, 'settler');
    const settlerBehind = { ...settlerInFront, y: CLICK.y - DEPTH_STEP };
    expect(selected({ flags: FLAG_ARM, owned: [settlerInFront] })).toBe(OWNED_UNIT);
    expect(selected({ flags: FLAG_ARM, owned: [settlerBehind] })).toBe(FLAG_GATHERER);
    // A building drawn over both leaves the settler-or-flag choice alone.
    const buildingOverBoth = { ...under(OWNED_BUILDING, 'building'), y: CLICK.y + 2 * DEPTH_STEP };
    expect(selected({ flags: FLAG_ARM, owned: [settlerInFront, buildingOverBoth] })).toBe(OWNED_UNIT);
  });

  it('falls to the unit under the cursor when the door carries no marker or drop-off flag', () => {
    expect(selected({ ...ALL, badges: [], flags: [] })).toBe(OWNED_UNIT);
  });

  it('selects an own palisade segment below a building and above a signpost', () => {
    const wall = under(OWNED_WALL, 'palisade');
    expect(selected({ owned: [wall] })).toBe(OWNED_WALL);
    expect(selected({ owned: [wall, under(OWNED_BUILDING, 'building')] })).toBe(OWNED_BUILDING);
    expect(selected({ owned: [wall], signposts: SIGNPOST_ARM })).toBe(OWNED_WALL);
  });

  it('gives a road plot the click over the larger targets, and a unit on or in front of it the plot', () => {
    const plot = under(OWNED_ROAD_SITE, 'roadsite');
    const larger = [under(OWNED_BUILDING, 'building'), under(OWNED_WALL, 'palisade')];
    expect(
      selected({
        owned: [plot, ...larger],
        vehicles: [under(OWNED_VEHICLE, 'vehicle')],
        signposts: SIGNPOST_ARM,
      }),
    ).toBe(OWNED_ROAD_SITE);
    const settlerAt = (dy: number): Pickable => ({ ...under(OWNED_UNIT, 'settler'), y: CLICK.y + dy });
    expect(selected({ owned: [plot, settlerAt(-PLOT_OFFSET)] })).toBe(OWNED_ROAD_SITE);
    expect(selected({ owned: [plot, settlerAt(0)] })).toBe(OWNED_UNIT);
    expect(selected({ owned: [plot, settlerAt(PLOT_OFFSET)] })).toBe(OWNED_UNIT);
  });

  it('gives a vehicle the click only once no unit stands on it, so its crew beside it stays clickable', () => {
    expect(selected({ ...ALL, badges: [], flags: [] })).toBe(OWNED_UNIT);
    expect(selected({ ...ALL, badges: [], flags: [], owned: [] })).toBe(OWNED_VEHICLE);
  });

  it('resolves a signpost last', () => {
    expect(selected({ ...ALL, badges: [], flags: [], owned: [], vehicles: [] })).toBe(SIGNPOST);
  });

  it('answers bare ground with null', () => {
    expect(hitsFor(ALL).selectionAt(CLICK.x + 400, CLICK.y)).toBeNull();
  });
});

describe('click hits on a door marker', () => {
  it('hands a sign row to its settler and a garrison flag to its building', () => {
    expect(hitsFor({ badges: [mannedDoor()] }).doorMarkerAt(CLICK.x, CLICK.y)).toEqual({
      kind: 'settler',
      ref: SIGN_ROW_SETTLER,
    });
    expect(hitsFor({ badges: [flagOnlyDoor()] }).doorMarkerAt(CLICK.x, CLICK.y)).toEqual({
      kind: 'building',
      ref: GARRISON_TOWER,
    });
    expect(hitsFor(ALL).doorMarkerAt(CLICK.x + 400, CLICK.y)).toBeNull();
  });

  it('reads the markers at the height the terrain lifted their door to', () => {
    const W = 8;
    const H = 8;
    const elev = new Array<number>(W * H).fill(0);
    elev[DOOR_TILE.row * W + DOOR_TILE.col] = 160; // a hill under the door
    const field = makeElevationField(elev, W, H);
    const hits = hitsFor({ badges: [mannedDoor()], elevation: field });
    const lift = field.liftAt(DOOR_TILE.col, DOOR_TILE.row);

    expect(lift).toBeGreaterThan(0);
    expect(hits.doorMarkerAt(CLICK.x, CLICK.y - lift)).toEqual({
      kind: 'settler',
      ref: SIGN_ROW_SETTLER,
    });
    expect(hits.doorMarkerAt(CLICK.x, CLICK.y)).toBeNull();
  });

  it('picks no marker at all when the frame publishes no badges', () => {
    const noBadges = createClickHits({
      targets: targetsOf(ALL),
      viewer: fixedViewerSeat(HUMAN_PLAYER),
    });
    expect(noBadges.doorMarkerAt(CLICK.x, CLICK.y)).toBeNull();
    expect(noBadges.selectionAt(CLICK.x, CLICK.y)).toBe(FLAG_GATHERER);
  });
});

describe('click hits on another player’s door', () => {
  it('never lets an enemy marker select the men behind it, or mask the arms below', () => {
    const hostile: Arms = { ...ALL, badges: [mannedDoor(ENEMY_PLAYER)] };
    expect(hitsFor(hostile).doorMarkerAt(CLICK.x, CLICK.y)).toBeNull();
    expect(selected(hostile)).toBe(FLAG_GATHERER);
    expect(selected({ badges: [flagOnlyDoor(ENEMY_PLAYER)] })).toBeNull();
  });

  it('drops a badge with no owner slot, which must not read as player 0', () => {
    const unowned: DoorBadge = {
      id: GARRISON_TOWER,
      x: DOOR_TILE.col * ONE,
      y: DOOR_TILE.row * ONE,
      rows: [{ role: 'single', settler: SIGN_ROW_SETTLER }],
    };
    expect(selected({ badges: [unowned] })).toBeNull();
  });

  it('opens every player’s markers to an observer', () => {
    expect(selected({ badges: [mannedDoor(ENEMY_PLAYER)], observer: true })).toBe(SIGN_ROW_SETTLER);
  });
});

describe('hover selection existence', () => {
  it.each([
    { badges: [mannedDoor()] },
    { badges: [flagOnlyDoor()] },
    { owned: OWNED_ARM },
    { flags: FLAG_ARM },
    { vehicles: VEHICLE_ARM },
    { signposts: SIGNPOST_ARM },
    { owned: [under(OWNED_ROAD_SITE, 'roadsite')] },
    ALL,
    {},
    { badges: [mannedDoor(ENEMY_PLAYER)] },
    { owned: [{ ...under(OWNED_BUILDING, 'building'), pixelHit: () => false }] },
  ] satisfies Arms[])('agrees with click existence for each selection arm and their overlaps: %j', (arms) => {
    const hits = hitsFor(arms);
    for (const dx of [0, 400])
      expect(hits.hasSelectableAt(CLICK.x + dx, CLICK.y)).toBe(
        hits.selectionAt(CLICK.x + dx, CLICK.y) !== null,
      );
  });
  it('includes observer door markers and rejects an enemy marker for a fixed viewer', () => {
    expect(hitsFor({ badges: [mannedDoor(ENEMY_PLAYER)] }).hasSelectableAt(CLICK.x, CLICK.y)).toBe(false);
    expect(
      hitsFor({ badges: [mannedDoor(ENEMY_PLAYER)], observer: true }).hasSelectableAt(CLICK.x, CLICK.y),
    ).toBe(true);
    expect(hitsFor({ flags: FLAG_ARM }).hasSelectableAt(CLICK.x, CLICK.y)).toBe(true);
    expect(hitsFor({ owned: [under(OWNED_ROAD_SITE, 'roadsite')] }).hasSelectableAt(CLICK.x, CLICK.y)).toBe(
      true,
    );
  });
});

describe('settler proxy under the cursor', () => {
  const proxyAt = (arms: Arms) => hitsFor(arms).settlerProxyAt(CLICK.x, CLICK.y);

  it('names the settler of a sign row or a work flag, and nothing for the settler itself', () => {
    expect(proxyAt({ badges: [mannedDoor()] })).toEqual({ ref: SIGN_ROW_SETTLER, covered: false });
    expect(proxyAt({ flags: FLAG_ARM })).toEqual({ ref: FLAG_GATHERER, covered: false });
    expect(proxyAt({ owned: OWNED_ARM })).toBeNull();
    expect(proxyAt({ badges: [flagOnlyDoor()] })).toBeNull();
  });

  it('marks the marker covered while a settler stands in front of it', () => {
    const inFront = frontOf(OWNED_UNIT, 'settler');
    expect(proxyAt({ flags: FLAG_ARM, owned: [inFront] })).toEqual({ ref: FLAG_GATHERER, covered: true });
    const onDoorRow = { ...under(OWNED_UNIT, 'settler'), y: DOOR.y };
    expect(proxyAt({ badges: [mannedDoor()], owned: [onDoorRow] })).toEqual({
      ref: SIGN_ROW_SETTLER,
      covered: true,
    });
  });
});
