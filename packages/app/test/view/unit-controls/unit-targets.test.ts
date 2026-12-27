import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { buildSpriteScene, type DrawItem, ONE } from '@open-northland/render';
import type { WorldSnapshot } from '@open-northland/sim';
import { ENEMY_PLAYER, HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { isSettler, ownerPlayerOf } from '@open-northland/world/game/snapshot/index';
import { fixedViewerSeat, switchableViewerSeat } from '@open-northland/world/game/viewer-seat';
import { pickInRect, pickTopAt } from '@open-northland/world-view/picking';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { snapshotOf, visitCountingSnapshot } from '../../../../world/test/support/snapshot.js';
import { createSceneSim, SCENES } from '../../../src/scenes/index.js';
import { createUnitTargets, type UnitTargetsDeps } from '../../../src/view/unit-controls/unit-targets.js';
import { pointHitsOfLists } from '../../support/point-hits.js';

/**
 * A click may only reach what the renderer's frame actually drew, while an ORDER must reach the whole
 * selection - including units the camera panned away from and one standing inside a building. The siege
 * scene supplies both sides: a human warband facing a red base of enemy buildings and defenders.
 */
describe('unit-controls targets over the renderer frame', () => {
  let siege: WorldSnapshot;
  let snapshot: WorldSnapshot;
  let fullScene: DrawItem[];

  beforeAll(() => {
    const scene = SCENES.find((s) => s.id === 'siege');
    if (scene === undefined) throw new Error('siege scene missing');
    const sim = createSceneSim(scene);
    sim.run(2); // drain the scene's spawn/placement commands
    siege = sim.snapshot();
    fullScene = buildSpriteScene(siege);
  });

  // Tests replace `snapshot` with extended copies, never mutate it, so each starts from the scene's.
  beforeEach(() => {
    snapshot = siege;
  });

  const targetsOver = (
    drawn: readonly DrawItem[],
    hostileToward: (owner: number) => boolean = () => true,
    resourceVisible?: (tileX: number, tileY: number) => boolean,
    boundsOf?: UnitTargetsDeps['boundsOf'],
    pixelHitOf?: UnitTargetsDeps['pixelHitOf'],
  ): ReturnType<typeof createUnitTargets> =>
    createUnitTargets({
      snapshot: () => snapshot,
      viewer: fixedViewerSeat(HUMAN_PLAYER),
      hostileToward,
      animalCannotBeAttacked: () => false,
      drawnItems: () => drawn,
      boundsOf,
      pixelHitOf,
      resourceVisible,
    });

  const ownerOf = (ref: number): number | undefined => {
    const entity = snapshot.entities.find((e) => e.id === ref);
    return entity === undefined ? undefined : ownerPlayerOf(entity);
  };

  const firstDrawn = (kind: DrawItem['kind'], player: number): DrawItem => {
    const item = fullScene.find((it) => it.kind === kind && ownerOf(it.ref) === player);
    if (item === undefined) throw new Error(`siege scene drew no ${kind} for player ${player}`);
    return item;
  };

  it('hover uses current ownership, fog gates and bounds without selecting wildlife or livestock', () => {
    const own = { ...firstDrawn('settler', HUMAN_PLAYER), x: 100, y: 200 };
    const enemy = { ...firstDrawn('settler', ENEMY_PLAYER), x: 100, y: 200 };
    expect(targetsOver([own]).hasOwnedAt(100, 200)).toBe(true);
    expect(targetsOver([enemy]).hasOwnedAt(100, 200)).toBe(false);
    expect(targetsOver([own]).ownSettlerAt(100, 190)?.ref).toBe(own.ref);
    expect(targetsOver([enemy]).ownSettlerAt(100, 200)).toBeNull();
    const observer = createUnitTargets({
      snapshot: () => snapshot,
      viewer: switchableViewerSeat(null),
      hostileToward: () => true,
      animalCannotBeAttacked: () => false,
      drawnItems: () => [enemy],
      boundsOf: undefined,
      pixelHitOf: undefined,
    });
    expect(observer.hasOwnedAt(100, 200)).toBe(true);
    for (const gate of [{ ghost: true }, { portraitOnly: true }, { inHouse: true }])
      expect(targetsOver([{ ...own, ...gate }]).hasOwnedAt(100, 200)).toBe(false);
    snapshot = {
      ...snapshot,
      entities: [
        ...snapshot.entities,
        { id: 90010, components: { Settler: {} } },
        { id: 90011, components: { Settler: {}, Owner: { player: HUMAN_PLAYER }, Livestock: {} } },
      ],
    };
    expect(
      targetsOver([
        { ...own, ref: 90010 },
        { ...own, ref: 90011 },
      ]).hasOwnedAt(100, 200),
    ).toBe(false);
    let drawn: readonly DrawItem[] = [own];
    let box = { minX: 90, maxX: 110, minY: 180, maxY: 210 };
    let verdict: boolean | undefined;
    const targets = createUnitTargets({
      snapshot: () => snapshot,
      viewer: fixedViewerSeat(HUMAN_PLAYER),
      hostileToward: () => true,
      animalCannotBeAttacked: () => false,
      drawnItems: () => drawn,
      boundsOf: () => box,
      pixelHitOf: () => verdict,
    });
    expect(targets.hasOwnedAt(100, 200)).toBe(true);
    box = { minX: 300, maxX: 320, minY: 380, maxY: 410 };
    expect(targets.hasOwnedAt(100, 200)).toBe(false);
    drawn = [{ ...own, kind: 'building', x: 310, y: 400 }];
    verdict = false;
    expect(targets.hasOwnedAt(310, 400)).toBe(false);
    verdict = undefined;
    expect(targets.hasOwnedAt(310, 400)).toBe(true);
    drawn = [{ ...own, kind: 'roadsite' }];
    expect(targets.hasOwnedAt(322, 400)).toBe(true);
    expect(targets.hasOwnedAt(323, 400)).toBe(false);
    drawn = [];
    expect(targets.hasOwnedAt(310, 400)).toBe(false);
  });

  it('splits the drawn frame into our units and the enemy, with nothing in both', () => {
    const targets = targetsOver(fullScene);
    const owned = targets.owned().map((t) => t.ref);
    const enemies = targets.enemies().map((t) => t.ref);

    expect(owned.length).toBeGreaterThan(0);
    expect(enemies.length).toBeGreaterThan(0);
    for (const ref of owned) expect(ownerOf(ref)).toBe(HUMAN_PLAYER);
    for (const ref of enemies) expect(ownerOf(ref)).toBe(ENEMY_PLAYER);
    expect(owned.filter((ref) => enemies.includes(ref))).toEqual([]);
  });

  it('marquees only visible owned settlers by their drawn sprite, excluding buildings and flags', () => {
    const settler = firstDrawn('settler', HUMAN_PLAYER);
    const building = firstDrawn('building', ENEMY_PLAYER);
    const enemy = firstDrawn('settler', ENEMY_PLAYER);
    const drawn = [settler, building, enemy].map((item) => ({ ...item, x: 100, y: 200 }));
    drawn.push(
      { ...settler, ref: 90001, inHouse: true },
      { ...settler, ref: 90002, ghost: true },
      { ...settler, ref: 90003, portraitOnly: true },
      { ...settler, ref: 90004, kind: 'grounddrop', isFlag: true },
    );
    snapshot = {
      ...snapshot,
      entities: [
        ...snapshot.entities.map((entity) =>
          entity.id === building.ref
            ? { ...entity, components: { ...entity.components, Owner: { player: HUMAN_PLAYER } } }
            : entity,
        ),
        ...drawn.slice(3).map((item) => ({
          id: item.ref,
          components: { Owner: { player: HUMAN_PLAYER } },
        })),
      ],
    };
    const targets = targetsOver(
      drawn,
      () => true,
      undefined,
      () => ({
        minX: 90,
        maxX: 110,
        minY: 80,
        maxY: 120,
      }),
    );
    expect(pickInRect(targets.owned('settler'), 95, 75, 105, 85)).toEqual([settler.ref]);
  });

  it('picks wild game for the strike but never a person or claimed livestock', () => {
    // Wildlife shares the Settler model and carries no `Person` and no owner: it is the only thing the
    // "attack animal" order may reach.
    const deer = {
      id: 90_010,
      components: { Settler: {}, Position: { x: 6 * ONE, y: 8 * ONE } },
    };
    const cow = {
      id: 90_011,
      components: {
        Settler: {},
        Livestock: {},
        Owner: { player: HUMAN_PLAYER },
        Position: { x: 7 * ONE, y: 8 * ONE },
      },
    };
    snapshot = { ...snapshot, entities: [...snapshot.entities, deer, cow] };
    const template = firstDrawn('settler', HUMAN_PLAYER);
    const targets = targetsOver([...fullScene, { ...template, ref: deer.id }, { ...template, ref: cow.id }]);

    expect(targets.wildlife().map((t) => t.ref)).toEqual([deer.id]);
  });

  it('leaves `cannotbeattacked` fauna out of the strike, so the click falls through', () => {
    // Mock tribe ids: only the `animalCannotBeAttacked` stub below gives them meaning.
    const STRIKABLE_TRIBE = 9;
    const IMMUNE_TRIBE = 40;
    const deer = {
      id: 90_012,
      components: { Settler: { tribe: STRIKABLE_TRIBE }, Position: { x: 6 * ONE, y: 8 * ONE } },
    };
    const butterfly = {
      id: 90_013,
      components: { Settler: { tribe: IMMUNE_TRIBE }, Position: { x: 7 * ONE, y: 8 * ONE } },
    };
    snapshot = { ...snapshot, entities: [...snapshot.entities, deer, butterfly] };
    const template = firstDrawn('settler', HUMAN_PLAYER);
    const targets = createUnitTargets({
      snapshot: () => snapshot,
      viewer: fixedViewerSeat(HUMAN_PLAYER),
      hostileToward: () => true,
      animalCannotBeAttacked: (tribe) => tribe === IMMUNE_TRIBE,
      drawnItems: () => [
        { ...template, ref: deer.id },
        { ...template, ref: butterfly.id },
      ],
      boundsOf: undefined,
      pixelHitOf: undefined,
    });

    expect(targets.wildlife().map((t) => t.ref)).toEqual([deer.id]);
  });

  it('drops a non-enemy stance holder from the attack set, so an ally click falls through', () => {
    const allied = targetsOver(fullScene, (owner) => owner !== ENEMY_PLAYER);
    expect(allied.enemies()).toEqual([]);

    const atWar = targetsOver(fullScene, (owner) => owner === ENEMY_PLAYER);
    expect(atWar.enemies().length).toBeGreaterThan(0);
  });

  it('offers a neutral palisade to the explicit attack pick only, and never to an observer', () => {
    const neutral = {
      id: 90_040,
      components: {
        Palisade: { gfxIndex: 691 },
        Position: { x: 6 * ONE, y: 8 * ONE },
      },
    };
    snapshot = { ...snapshot, entities: [...snapshot.entities, neutral] };
    const wall = { ref: neutral.id, kind: 'palisade', x: 200, y: 300, depth: 300 } satisfies DrawItem;

    const targets = targetsOver([wall]);
    expect(targets.enemies({ neutralWalls: true }).map((target) => target.ref)).toEqual([neutral.id]);
    // A plain right-click beside an authored wall walks there instead of striking it.
    expect(targets.enemies()).toEqual([]);
    const observer = createUnitTargets({
      snapshot: () => snapshot,
      viewer: switchableViewerSeat(null),
      hostileToward: () => true,
      animalCannotBeAttacked: () => false,
      drawnItems: () => [wall],
      boundsOf: undefined,
      pixelHitOf: undefined,
    });
    expect(observer.enemies({ neutralWalls: true })).toEqual([]);
  });

  it('reaches only what the frame drew - a culled unit is not clickable', () => {
    const dropped = firstDrawn('settler', HUMAN_PLAYER);
    const owned = targetsOver(fullScene.filter((it) => it !== dropped))
      .owned()
      .map((t) => t.ref);

    expect(owned).not.toContain(dropped.ref);
    expect(owned.length).toBe(targetsOver(fullScene).owned().length - 1);
  });

  /** A map resource the landscape layer holds, absent from the entity draw list, and where it stands. */
  const retained = {
    id: 90_030,
    components: {
      Position: { x: 4 * ONE, y: 6 * ONE },
      LandscapeResource: { id: 10 },
      Resource: { goodType: 5 },
    },
  };
  const RETAINED_AT = { x: 8 * 34, y: 6 * 38 };

  it("reads a point's right-click targets in one pass as picking over each list does", () => {
    const targets = targetsOver(fullScene, (owner) => owner === ENEMY_PLAYER);
    // The anchors and the sprite bodies above them, where neighbours overlap.
    const points = fullScene.flatMap((item) => [0, 10, 40].map((lift) => ({ x: item.x, y: item.y - lift })));
    for (const { x, y } of points)
      expect(targets.pointHits(x, y)).toEqual(pointHitsOfLists(targets, x, y, snapshot, fullScene));
  });

  it('reads a right click through the faded houses: the rearmost one, and an enemy unit before a house', () => {
    const AT = { x: 100, y: 200 };
    /** A row nearer the viewer, whose sprites still cover the point. */
    const NEARER = 10;
    const OWN_HOUSE = 90_040;
    snapshot = {
      ...snapshot,
      entities: [
        ...snapshot.entities,
        { id: OWN_HOUSE, components: { Building: {}, Owner: { player: HUMAN_PLAYER } } },
      ],
    };
    const ownHouse = { ...firstDrawn('building', ENEMY_PLAYER), ...AT, ref: OWN_HOUSE };
    const enemyHouse = { ...firstDrawn('building', ENEMY_PLAYER), ...AT, y: AT.y + NEARER };
    const enemyUnit = { ...firstDrawn('settler', ENEMY_PLAYER), ...AT };
    const hitsOver = (drawn: readonly DrawItem[], on: boolean) =>
      createUnitTargets({
        snapshot: () => snapshot,
        viewer: fixedViewerSeat(HUMAN_PLAYER),
        hostileToward: () => true,
        animalCannotBeAttacked: () => false,
        drawnItems: () => drawn,
        boundsOf: undefined,
        pixelHitOf: undefined,
        seeThrough: () => on,
      }).pointHits(AT.x, AT.y);

    expect(hitsOver([ownHouse, enemyHouse], false)).toMatchObject({ enemy: enemyHouse.ref });
    expect(hitsOver([ownHouse, enemyHouse], true)).toMatchObject({
      ownBuilding: ownHouse.ref,
      building: ownHouse.ref,
      enemy: null,
    });
    expect(hitsOver([enemyUnit, enemyHouse], false)).toMatchObject({ enemy: enemyHouse.ref });
    expect(hitsOver([enemyUnit, enemyHouse], true)).toMatchObject({ enemy: enemyUnit.ref });
  });

  it('leaves walls to the plain rule in the see-through view, and drops only those before a house', () => {
    const AT = { x: 100, y: 200 };
    const [OWN_WALL, OWN_SITE, ENEMY_WALL, OWN_HOUSE, ENEMY_HOUSE, OWN_CART] = [
      90_050, 90_051, 90_052, 90_053, 90_054, 90_055,
    ];
    const own = { Owner: { player: HUMAN_PLAYER } };
    const foe = { Owner: { player: ENEMY_PLAYER } };
    snapshot = {
      ...snapshot,
      entities: [
        ...snapshot.entities,
        { id: OWN_WALL, components: { Palisade: {}, ...own } },
        { id: OWN_SITE, components: { Palisade: {}, UnderConstruction: {}, ...own } },
        { id: ENEMY_WALL, components: { Palisade: {}, ...foe } },
        { id: OWN_HOUSE, components: { Building: {}, ...own } },
        { id: ENEMY_HOUSE, components: { Building: {}, ...foe } },
        { id: OWN_CART, components: { Vehicle: {}, ...own } },
      ],
    };
    /** `row` counts rows towards the viewer; every sprite still covers the point. */
    const drawn = (kind: 'palisade' | 'building' | 'vehicle', ref: number, row: number): DrawItem => ({
      kind,
      ref,
      x: AT.x,
      y: AT.y + row,
      depth: row,
    });
    const hitsOver = (items: readonly DrawItem[], on: boolean) =>
      createUnitTargets({
        snapshot: () => snapshot,
        viewer: fixedViewerSeat(HUMAN_PLAYER),
        hostileToward: (player) => player === ENEMY_PLAYER,
        animalCannotBeAttacked: () => false,
        drawnItems: () => items,
        boundsOf: undefined,
        pixelHitOf: undefined,
        seeThrough: () => on,
      }).pointHits(AT.x, AT.y);

    const walls = [
      drawn('palisade', OWN_SITE, 0),
      drawn('palisade', ENEMY_WALL, 1),
      drawn('palisade', OWN_WALL, 2),
    ];
    expect(hitsOver(walls, true)).toMatchObject({ site: OWN_SITE, enemy: ENEMY_WALL });
    expect(hitsOver(walls, true)).toEqual(hitsOver(walls, false));

    const behindHouse = [...walls, drawn('building', OWN_HOUSE, 3)];
    expect(hitsOver(behindHouse, true)).toMatchObject({
      site: OWN_SITE,
      enemy: ENEMY_WALL,
      ownBuilding: null,
    });
    const beforeHouse = [drawn('building', OWN_HOUSE, -1), ...walls];
    expect(hitsOver(beforeHouse, true)).toMatchObject({ site: null, enemy: null, ownBuilding: OWN_HOUSE });

    const hiddenCart = [drawn('vehicle', OWN_CART, 0), drawn('building', ENEMY_HOUSE, 1)];
    expect(hitsOver(hiddenCart, false)).toMatchObject({ ownVehicle: OWN_CART, enemy: ENEMY_HOUSE });
    expect(hitsOver(hiddenCart, true)).toMatchObject({ ownVehicle: OWN_CART, enemy: null });
    // A cart standing before the enemy house hides nothing, so the attack stays.
    const cartBefore = [drawn('vehicle', OWN_CART, 2), drawn('building', ENEMY_HOUSE, 1)];
    expect(hitsOver(cartBefore, true)).toMatchObject({ enemy: ENEMY_HOUSE });
  });

  it('tells the frontmost chest and goods heap and the nearest resource under a point apart', () => {
    snapshot = { ...snapshot, entities: [...snapshot.entities, retained] };
    const [chest, heap] = [90_031, 90_032];
    const { x, y } = RETAINED_AT;
    const targets = targetsOver([
      { ref: 90_041, kind: 'chest', x, y: y - 1, depth: 0 },
      { ref: chest, kind: 'chest', x, y, depth: 0 },
      { ref: heap, kind: 'grounddrop', x, y, depth: 0, goodType: 7, fill: 3 },
      { ref: 90_042, kind: 'grounddrop', x, y: y - 1, depth: 0, goodType: 8 },
      { ref: 90_043, kind: 'stockpile', x, y: y + 1, depth: 0 },
      { ref: 90_044, kind: 'resource', x: x + 4, y, depth: 0, goodType: 4 },
    ]);
    expect(targets.pointHits(x, y)).toMatchObject({
      chest,
      pile: { ref: heap, goodType: 7, amount: 3 },
      resource: { ref: retained.id, goodType: 5 },
    });
  });

  it('offers a scout wild livestock and a hostile seat’s, never its own or a friend’s', () => {
    const cow = (id: number, owner?: number) => ({
      id,
      components: {
        Settler: {},
        Livestock: {},
        ...(owner === undefined ? {} : { Owner: { player: owner } }),
      },
    });
    const FRIEND = ENEMY_PLAYER + 1;
    const [wild, own, enemy, friendly] = [
      cow(90_051),
      cow(90_052, HUMAN_PLAYER),
      cow(90_053, ENEMY_PLAYER),
      cow(90_054, FRIEND),
    ];
    snapshot = { ...snapshot, entities: [...snapshot.entities, wild, own, enemy, friendly] };
    const claimable = ({ id }: { id: number }): number | null =>
      targetsOver(
        [{ ref: id, kind: 'settler', x: 100, y: 200, depth: 0 }],
        (owner) => owner === ENEMY_PLAYER,
      ).pointHits(100, 200).claimableLivestock;
    expect([wild, own, enemy, friendly].map(claimable)).toEqual([wild.id, null, enemy.id, null]);
  });

  it('finds a retained map resource absent from the entity draw list, unless the fog hides its tile', () => {
    snapshot = { ...snapshot, entities: [...snapshot.entities, retained] };
    const resourceAt = (visible: boolean) =>
      targetsOver(
        [],
        () => true,
        () => visible,
      ).pointHits(RETAINED_AT.x, RETAINED_AT.y).resource;
    expect(resourceAt(true)).toEqual({ ref: retained.id, goodType: 5 });
    expect(resourceAt(false)).toBeNull();
  });

  it('hit-tests a resource on its drawn pixels, so the ground beside a mushroom is not the mushroom', () => {
    snapshot = { ...snapshot, entities: [...snapshot.entities, retained] };
    const { x, y } = RETAINED_AT;
    const drawn = { ref: 90_022, kind: 'resource', x, y, depth: 0, goodType: 4 } satisfies DrawItem;
    for (const frame of [[], [drawn]]) {
      const ref = frame[0]?.ref ?? retained.id;
      const targets = targetsOver(
        frame,
        () => true,
        () => frame.length === 0,
        () => ({ minX: x - 20, maxX: x + 20, minY: y - 40, maxY: y + 10 }),
        (hit, wx) => hit === ref && wx === x,
      );
      // Inside the box on a solid texel: hit. Inside the box on a transparent one: ground.
      expect(targets.pointHits(x, y - 10).resource?.ref).toBe(ref);
      expect(targets.pointHits(x + 5, y - 10).resource).toBeNull();
    }
  });

  it('hit-tests a drop-off flag against its drawn bounds, which ride the terrain lift', () => {
    const FLAG = 90_030;
    const GATHERER = 90_031;
    const LIFT = 80;
    const gatherer = {
      id: GATHERER,
      components: {
        Settler: {},
        Owner: { player: HUMAN_PLAYER },
        Position: { x: 6 * ONE, y: 8 * ONE },
        WorkFlag: { flag: FLAG, radius: 24 },
      },
    };
    snapshot = { ...snapshot, entities: [...snapshot.entities, gatherer] };
    const flag = {
      ref: FLAG,
      kind: 'stockpile',
      x: 200,
      y: 300,
      depth: 300,
      isFlag: true,
      lift: LIFT,
    } satisfies DrawItem;
    const drawnFlag = { minX: 190, minY: flag.y - LIFT - 50, maxX: 215, maxY: flag.y - LIFT + 4 };
    const targets = targetsOver([flag], undefined, undefined, (ref) =>
      ref === FLAG ? drawnFlag : undefined,
    );

    expect(targets.hasFlagAt(205, flag.y - LIFT - 40)).toBe(true);
    expect(targets.hasFlagAt(flag.x, flag.y)).toBe(false); // the ground the flag was lifted off
    expect(targets.flagAt(205, flag.y - LIFT - 40)?.ref).toBe(GATHERER);
    expect(targets.flagAt(flag.x, flag.y)).toBeNull();
  });

  it("hands a claimed site's flag pixels to its builder and the plot around them to the site", () => {
    const SITE = 90_041;
    const BUILDER = 90_040;
    const builder = {
      id: BUILDER,
      components: { Settler: {}, Owner: { player: HUMAN_PLAYER }, Position: { x: 6 * ONE, y: 8 * ONE } },
    };
    const site = (claim: number | null) => ({
      id: SITE,
      components: {
        Owner: { player: HUMAN_PLAYER },
        RoadSite: { reservation: claim === null ? null : { builder: claim } },
      },
    });
    const scene = snapshot;
    const withEntities = (...extra: WorldSnapshot['entities']): WorldSnapshot => ({
      ...scene,
      entities: [...scene.entities, ...extra],
    });
    snapshot = withEntities(builder, site(BUILDER));
    const plot = { ref: SITE, kind: 'roadsite', x: 200, y: 300, depth: 300, roadSite: 'claimed' } as const;
    const FLAG_TIP = { x: 200, y: 260 };
    const PLOT_EDGE = { x: 206, y: 302 };
    const targets = createUnitTargets({
      snapshot: () => snapshot,
      viewer: fixedViewerSeat(HUMAN_PLAYER),
      hostileToward: () => true,
      animalCannotBeAttacked: () => false,
      drawnItems: () => [plot],
      boundsOf: () => ({ minX: 190, minY: 250, maxX: 210, maxY: 306 }),
      pixelHitOf: undefined,
      siteFlagHitOf: (ref, _wx, wy) => ref === SITE && wy < 290,
    });

    const flagAt = (point: { x: number; y: number }, on = targets) => on.flagAt(point.x, point.y)?.ref;
    expect(flagAt(FLAG_TIP)).toBe(BUILDER);
    expect(targets.hasFlagAt(FLAG_TIP.x, FLAG_TIP.y)).toBe(true);
    expect(flagAt(PLOT_EDGE)).toBeUndefined();
    expect(pickTopAt(targets.owned('roadsite'), PLOT_EDGE.x, PLOT_EDGE.y)).toBe(SITE);

    // An unclaimed plot, an enemy's builder and a dead one leave the flag to the site.
    snapshot = withEntities(builder, site(null));
    expect(flagAt(FLAG_TIP)).toBeUndefined();
    snapshot = withEntities(
      { ...builder, components: { ...builder.components, Owner: { player: ENEMY_PLAYER } } },
      site(BUILDER),
    );
    expect(flagAt(FLAG_TIP)).toBeUndefined();
    snapshot = withEntities(site(BUILDER));
    expect(flagAt(FLAG_TIP)).toBeUndefined();
    // Without a flag pixel test the whole site stays the site's.
    snapshot = withEntities(builder, site(BUILDER));
    expect(flagAt(FLAG_TIP, targetsOver([plot]))).toBeUndefined();
  });

  it('never targets a fog ghost or the force-drawn portrait subject', () => {
    // A remembered enemy structure the fog has swallowed, and our own selected settler force-drawn for
    // the details-panel portrait: both are in the draw list, neither is under the cursor.
    const enemyBuilding = firstDrawn('building', ENEMY_PLAYER);
    const ownSettler = firstDrawn('settler', HUMAN_PLAYER);
    const targets = targetsOver(
      fullScene.map((it) => {
        if (it === enemyBuilding) return { ...it, ghost: true };
        if (it === ownSettler) return { ...it, portraitOnly: true };
        return it;
      }),
    );

    expect(targets.enemies().map((t) => t.ref)).not.toContain(enemyBuilding.ref);
    expect(targets.owned().map((t) => t.ref)).not.toContain(ownSettler.ref);
  });

  it('still issues orders to a selection the camera panned away from, front to back', () => {
    // Expected from the SNAPSHOT, not the projection - an order set derived from the draw list would
    // agree with itself about a settler both of them omit.
    const ourSettlers = snapshot.entities
      .filter((e) => isSettler(e) && ownerPlayerOf(e) === HUMAN_PLAYER)
      .map((e) => e.id);
    const enemySettler = firstDrawn('settler', ENEMY_PLAYER);
    expect(ourSettlers.length).toBeGreaterThan(0);

    // An empty frame: everything selected is off screen, and every one of ours must still take the order.
    const targets = targetsOver([]);
    const commanded = targets.ownedSettlersIn(new Set([...ourSettlers, enemySettler.ref]));
    expect([...commanded.map((t) => t.ref)].sort((a, b) => a - b)).toEqual(
      [...ourSettlers].sort((a, b) => a - b),
    );
    // …and in the drawn scene's own total order, which decides the formation slot each one is paired to.
    expect(commanded).toEqual([...commanded].sort((a, b) => a.y - b.y || a.x - b.x || a.ref - b.ref));
    expect(targets.owned()).toEqual([]); // the hit-test set stays screen-bounded
  });

  it('never picks or orders claimed livestock - the herd is property, not units', () => {
    // A claimed animal is a Settler-shaped entity with the Livestock marker and our Owner: drawn (and
    // heart-badged), but the herd drives itself, so neither a click/marquee nor an order may take it.
    const animal = {
      id: 90_002,
      components: {
        Settler: {},
        Livestock: {},
        Owner: { player: HUMAN_PLAYER },
        Position: { x: 6 * ONE, y: 8 * ONE },
      },
    };
    snapshot = { ...snapshot, entities: [...snapshot.entities, animal] };
    const drawnAnimal = { ...firstDrawn('settler', HUMAN_PLAYER), ref: animal.id };
    const targets = targetsOver([...fullScene, drawnAnimal]);

    expect(targets.owned().map((t) => t.ref)).not.toContain(animal.id);
    expect(targets.ownedSettlersIn(new Set([animal.id]))).toEqual([]);
  });

  it('orders passengers from the mooring, including crew inside a carried vehicle, but not at sea', () => {
    const ship = 90060;
    const cart = 90061;
    const riders = [90062, 90063];
    const entities = [
      { id: ship, components: { Vehicle: { moored: true, mooring: { hx: 10, hy: 8 }, carrier: null } } },
      { id: cart, components: { Vehicle: { moored: false, mooring: null, carrier: ship } } },
      ...riders.map((id, i) => ({
        id,
        components: {
          Settler: { jobType: 31 },
          Owner: { player: HUMAN_PLAYER },
          Rider: { vehicle: i === 0 ? ship : cart },
        },
      })),
    ];
    snapshot = { ...snapshot, entities: [...snapshot.entities, ...entities] };
    const targets = targetsOver([]);
    expect(targets.ownedSettlersIn(new Set(riders)).map(({ ref }) => ref)).toEqual(riders);
    snapshot = {
      ...snapshot,
      entities: snapshot.entities.map((e) =>
        e.id === ship
          ? { ...e, components: { Vehicle: { moored: false, mooring: null, carrier: null } } }
          : e,
      ),
    };
    expect(targets.ownedSettlersIn(new Set(riders))).toEqual([]);
  });

  it('never orders a settler a script put out of reach', () => {
    const escort = {
      id: 90_003,
      components: {
        Settler: {},
        Owner: { player: HUMAN_PLAYER },
        Position: { x: 5 * ONE, y: 7 * ONE },
        MissionBehaviour: { flags: MISSION_BEHAVIOUR.NOT_CONTROLLABLE },
      },
    };
    snapshot = { ...snapshot, entities: [...snapshot.entities, escort] };

    expect(targetsOver([]).ownedSettlersIn(new Set([escort.id]))).toEqual([]);
  });
});

describe('the ordered set', () => {
  it('looks the selection up instead of walking the world', () => {
    const WORLD_SIZE = 2000;
    const SELECTED = [7, 1500];
    const world = snapshotOf(
      Array.from({ length: WORLD_SIZE }, (_, id) => ({
        id,
        components: { Settler: {}, Owner: { player: HUMAN_PLAYER }, Position: { x: id * ONE, y: ONE } },
      })),
    );
    const { snapshot, visits } = visitCountingSnapshot(world);
    const targets = createUnitTargets({
      snapshot: () => snapshot,
      viewer: fixedViewerSeat(HUMAN_PLAYER),
      hostileToward: () => true,
      animalCannotBeAttacked: () => false,
      drawnItems: () => [],
      boundsOf: undefined,
      pixelHitOf: undefined,
    });

    expect(targets.ownedSettlersIn(new Set(SELECTED)).map((t) => t.ref)).toEqual(SELECTED);
    // Two binary searches, not one visit per entity.
    expect(visits()).toBeLessThan(WORLD_SIZE / 10);
  });
});
