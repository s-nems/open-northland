import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  discoverTechnology,
  grantScriptUnlock,
  Owner,
  Settler,
  setMapPermission,
  UnderConstruction,
} from '../../../../src/components/index.js';
import type { Command } from '../../../../src/core/commands/index.js';
import { Simulation } from '../../../../src/index.js';
import {
  type BuildOrder,
  type BuildOrderEntry,
  buildOrderModule,
  DEFAULT_BUILD_ORDER,
  WELL_REACH_NODES,
} from '../../../../src/systems/computer-player/index.js';
import { standsAtPost } from '../../../../src/systems/conflict/tower-post.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { nationOf, placedType, placing, typedPlacement } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import {
  aiSim,
  BAKERY_TOP_TYPE,
  BAKERY_TYPE,
  BOWMAN,
  BREWERY_TYPE,
  COLLECTOR,
  completeSites,
  ctxOf,
  entityOfBuilding,
  FARM_TYPE,
  HOME_TOP_TYPE,
  HOME_TYPE,
  HQ_TYPE,
  HQ_X,
  HQ_Y,
  JOINERY_TYPE,
  MILL_TYPE,
  MILLER,
  oneLine,
  placeHq,
  placeResources,
  RESOURCE_SPOTS,
  SEAT,
  STOCK_TOP_TYPE,
  TOWER_TYPE,
  technologyContent,
  VEHICLE_YARD_TYPE,
  VIKING,
  WELL_TYPE,
  WOOD,
} from '../support.js';

/** The fixture content, whose look rows every placement here names. */
const AI_CONTENT = aiContent();

/** The build-order executor: entry order, the counts it repairs, the open-site cap and the rebuild delay. */

describe('build-order module (houseBuild)', () => {
  const module = buildOrderModule(DEFAULT_BUILD_ORDER);
  /** The default opening alone: this content stops short of the homes line's tiers, so the default
   *  order's lanes open at once and take sites of their own. Its homes stay at the lowest tier. */
  const opening = buildOrderModule(
    oneLine([
      { kind: 'place', building: 'work_farm_00', count: 1 },
      { kind: 'place', building: 'home_level_00', count: 3, belowTier: 'home_level_01' },
    ]),
  );

  function nextPlacement(sim: Simulation): Command | undefined {
    return [...module.run(sim.world, { ...ctxOf(sim), content: sim.content }, SEAT)][0];
  }

  function applyAndFinish(sim: Simulation, command: Command): void {
    sim.enqueueSetup(command);
    sim.step();
    completeSites(sim);
  }

  it('uses the roster tribe for expansion and base replacement in an authored mixed-tribe town', () => {
    // The town stands as another nation's, which the seat's roster does not build, as a map authors it.
    const OTHER_NATION = 7;
    const sim = aiSim(
      1,
      parseContentSet(
        withLooks({
          ...AI_CONTENT,
          tribes: [...AI_CONTENT.tribes, { typeId: OTHER_NATION, id: 'other', kind: 'civilization' }],
        }),
      ),
    );
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HQ_TYPE, OTHER_NATION),
      x: HQ_X,
      y: HQ_Y,
      owner: SEAT,
      force: true,
      ignoreTechnology: true,
    });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, OTHER_NATION),
      x: 20,
      y: 8,
      owner: SEAT,
      force: true,
      ignoreTechnology: true,
    });
    sim.step();
    const expansion = nextPlacement(sim);
    if (expansion?.kind !== 'placeBuilding') throw new Error('expected an expansion');
    expect(nationOf(sim.content, expansion)).toBe(VIKING);
    sim.enqueueSetup({ kind: 'demolish', building: entityOfBuilding(sim, HQ_TYPE) });
    sim.step();
    expect(nextPlacement(sim)).toMatchObject({
      kind: 'placeBuilding',
      ...placing(sim.content, STOCK_TOP_TYPE, VIKING),
    });
  });

  it("runs the lines side by side near the HQ, each line's first new building before more of one", () => {
    const sim = aiSim();
    placeHq(sim);
    placeResources(sim, [RESOURCE_SPOTS.iron]); // a live iron node keeps the collector step waiting
    sim.step();

    // Farm first - on a free node close to the HQ, as a construction site owned by the seat.
    const first = nextPlacement(sim);
    if (first?.kind !== 'placeBuilding') throw new Error('expected the farm placement');
    expect(placedType(sim.content, first)).toBe(FARM_TYPE);
    expect(first.underConstruction).toBe(true);
    expect(first.owner).toBe(SEAT);
    const dist = Math.abs(first.x - HQ_X) + Math.abs(first.y - HQ_Y);
    expect(dist).toBeGreaterThan(0); // never on the HQ's own node
    expect(dist).toBeLessThanOrEqual(4); // the closest free ring, not a far scatter
    applyAndFinish(sim, first);

    const walk: string[] = [];
    for (let decision = 0; decision < 40; decision++) {
      const next = nextPlacement(sim);
      if (next === undefined) break;
      if (next.kind === 'placeBuilding') walk.push(`place ${placedType(sim.content, next)}`);
      else if (next.kind === 'upgradeBuilding') walk.push(`upgrade ${next.target}`);
      else throw new Error(`unexpected ${next.kind}`);
      applyAndFinish(sim, next);
    }
    // This content stops short of the pottery and the mason hut, so those steps skip. The bread line's mill,
    // its well and the bakery go up first, at their unlock. Every other line raises its
    // first new kind of building in priority order (opening, brewery,
    // tools; the military line waits for its deadline) before any line adds another of a kind the seat
    // has: the opening's homes, five with no archetype dropping the rich seat's fifth. No progression gate
    // is on and every bill is wood, so each place step but a home's raises its chain's top tier outright;
    // the homes keep their step's tier, the housing lane pacing their tiers by the food. The seat has
    // no man to staff its bakery and brewery, so their lines hold their second copies, and the seat holds
    // no woman, so the housing lane raises nothing. The weapons line holds at its iron gatherer, whose
    // clock has not come, and holds no other line.
    const place = (type: number): string => `place ${type}`;
    expect(walk).toEqual([
      place(MILL_TYPE),
      place(WELL_TYPE),
      place(BAKERY_TOP_TYPE),
      place(HOME_TYPE),
      place(BREWERY_TYPE),
      place(JOINERY_TYPE),
      place(HOME_TYPE),
      place(HOME_TYPE),
      place(HOME_TYPE),
      place(HOME_TYPE),
    ]);
  });

  it('keeps placing beside the vehicle yard a workshop crew opened, which holds no site slot', () => {
    const sim = aiSim();
    placeHq(sim);
    placeResources(sim, [RESOURCE_SPOTS.iron]);
    sim.step();
    const first = [...opening.run(sim.world, ctxOf(sim), SEAT)][0];
    if (first?.kind !== 'placeBuilding') throw new Error('expected the opening placement');
    sim.enqueueSetup(first);
    // A joiner's cart cycle opened a yard site of its own; the list did not place it.
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, VEHICLE_YARD_TYPE, VIKING),
      x: HQ_X + 6,
      y: HQ_Y + 6,
      owner: SEAT,
      underConstruction: true,
    });
    sim.step();
    expect([...sim.world.query(UnderConstruction)]).toHaveLength(2);

    // Two sites stand, yet only the farm counts: the second slot of the opening pace is still free.
    const second = [...opening.run(sim.world, ctxOf(sim), SEAT)][0];
    expect(typedPlacement(AI_CONTENT, second)).toMatchObject({
      kind: 'placeBuilding',
      buildingType: HOME_TYPE,
    });
    if (second?.kind !== 'placeBuilding') return;
    sim.enqueueSetup(second);
    sim.step();
    expect([...opening.run(sim.world, ctxOf(sim), SEAT)][0]).toBeUndefined();
  });

  it('counts an upgrade in flight as met, and goes on with the list beside it', () => {
    const sim = aiSim();
    placeHq(sim);
    sim.step();
    const chain = buildOrderModule(
      oneLine([
        { kind: 'place', building: 'work_bakery_00', count: 1 },
        { kind: 'upgrade', building: 'work_bakery_01', count: 1 },
        { kind: 'place', building: 'work_farm_00', count: 1 },
      ]),
    );
    const next = (): Command | undefined => [...chain.run(sim.world, ctxOf(sim), SEAT)][0];
    // The lower bakery stands by hand: the order itself would raise the enabled upper tier outright.
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BAKERY_TYPE, VIKING),
      x: HQ_X + 8,
      y: HQ_Y,
      owner: SEAT,
    });
    sim.step();
    const upgrade = next();
    if (upgrade?.kind !== 'upgradeBuilding') throw new Error('expected the bakery upgrade');
    sim.enqueueSetup(upgrade);
    sim.step();
    expect(typedPlacement(AI_CONTENT, next())).toMatchObject({
      kind: 'placeBuilding',
      buildingType: FARM_TYPE,
    });
  });

  it('never holds the list on a lane with no room for its building', () => {
    // A store lane whose one target, a gatherer's flag, lies far past any spot the seat may build on: the
    // lane finds nothing, and the list goes on regardless.
    const STORE_RADIUS = 19;
    const laned = buildOrderModule(
      oneLine([
        { kind: 'place', building: 'work_farm_00', count: 1 },
        { kind: 'storeCoverage', building: 'stock_02', radius: STORE_RADIUS, lane: true },
        { kind: 'place', building: 'home_level_00', count: 2, belowTier: 'home_level_01' },
      ]),
    );
    const sim = new Simulation({ seed: 1, content: aiContent(), map: grassNodeMap(240, 32) });
    placeHq(sim);
    const FAR_FLAG = { x: HQ_X + 190, y: HQ_Y };
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: COLLECTOR,
      x: FAR_FLAG.x + 2,
      y: FAR_FLAG.y,
      tribe: VIKING,
      owner: SEAT,
    });
    sim.step();
    const gatherer = [...sim.world.query(Settler)].find(
      (e) => sim.world.get(e, Settler).jobType === COLLECTOR,
    );
    if (gatherer === undefined) throw new Error('setup: a gatherer');
    sim.enqueueSetup({ kind: 'setWorkFlag', entity: gatherer, x: FAR_FLAG.x, y: FAR_FLAG.y });
    sim.step();
    const next = (): Command | undefined => [...laned.run(sim.world, ctxOf(sim), SEAT)][0];
    const farm = next();
    if (farm?.kind !== 'placeBuilding') throw new Error('expected the farm');
    applyAndFinish(sim, farm);
    expect(typedPlacement(AI_CONTENT, next())).toMatchObject({
      kind: 'placeBuilding',
      buildingType: HOME_TYPE,
    });
  });

  it('passes over an upgrade with nothing left below its tier, so the steps behind it still act', () => {
    // The army line's catapult joinery stands behind six tower upgrades, more than a small seat has towers.
    const sim = aiSim();
    placeHq(sim);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BAKERY_TOP_TYPE, VIKING),
      x: HQ_X + 8,
      y: HQ_Y,
      owner: SEAT,
    });
    sim.step();
    const order = buildOrderModule(
      oneLine([
        { kind: 'upgrade', building: 'work_bakery_01', count: 2 },
        { kind: 'place', building: 'work_brewery', count: 1 },
      ]),
    );
    const next = [...order.run(sim.world, ctxOf(sim), SEAT)][0];
    expect(typedPlacement(AI_CONTENT, next)).toMatchObject({
      kind: 'placeBuilding',
      buildingType: BREWERY_TYPE,
    });
  });

  it('skips a place entry while the map holds none of the good it works up', () => {
    const sim = aiSim();
    placeHq(sim);
    sim.step();
    const gated = buildOrderModule(
      oneLine([
        {
          kind: 'place',
          building: 'work_bakery_00',
          count: 1,
          needsResources: ['iron'],
          belowTier: 'work_bakery_01',
        },
        { kind: 'place', building: 'work_farm_00', count: 1 },
      ]),
    );
    const passedOver = [...gated.run(sim.world, ctxOf(sim), SEAT)][0];
    if (passedOver?.kind !== 'placeBuilding') throw new Error('expected the farm placement');
    expect(placedType(sim.content, passedOver)).toBe(FARM_TYPE);

    placeResources(sim, [RESOURCE_SPOTS.iron]);
    sim.step();
    const placed = [...gated.run(sim.world, ctxOf(sim), SEAT)][0];
    if (placed?.kind !== 'placeBuilding') throw new Error('expected the bakery placement');
    expect(placedType(sim.content, placed)).toBe(BAKERY_TYPE);
  });
});

it('does not issue an upgrade blocked by map permissions and resumes once a script allows it', () => {
  const sim = aiSim();
  placeHq(sim);
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HOME_TYPE, VIKING),
    owner: SEAT,
    x: HQ_X + 8,
    y: HQ_Y,
    force: true,
  });
  sim.step();
  const target = sim.content.buildings.find((b) => b.typeId === HOME_TOP_TYPE);
  const next = sim.content.buildings.find((b) => b.typeId === HOME_TYPE)?.upgradeTarget;
  if (target === undefined || next === undefined) throw new Error('Missing fixture upgrade chain');
  const module = buildOrderModule(oneLine([{ kind: 'upgrade', building: target.id, count: 1 }]));
  setMapPermission(sim.world, { player: SEAT, tribe: VIKING, kind: 'house', typeId: next, allowed: false });
  expect([...module.run(sim.world, ctxOf(sim), SEAT)]).toEqual([]);
  // An Enable grant leaves the ban in place; only an Allow lifts it.
  grantScriptUnlock(sim.world, 'enabled', SEAT, VIKING, 'house', next);
  expect([...module.run(sim.world, ctxOf(sim), SEAT)]).toEqual([]);
  grantScriptUnlock(sim.world, 'allowed', SEAT, VIKING, 'house', next);
  expect([...module.run(sim.world, ctxOf(sim), SEAT)]).toMatchObject([
    { kind: 'upgradeBuilding', target: HOME_TOP_TYPE },
  ]);
  // With the entry's own tier banned, the home still rises as far as it may.
  setMapPermission(sim.world, {
    player: SEAT,
    tribe: VIKING,
    kind: 'house',
    typeId: HOME_TOP_TYPE,
    allowed: false,
  });
  expect([...module.run(sim.world, ctxOf(sim), SEAT)]).toMatchObject([
    { kind: 'upgradeBuilding', target: next },
  ]);
});

/** The enemy seat in the bakery well cases. */
const FOE = 3;

describe('build order - the bakery wells', () => {
  const NEAR_BAKERY = { x: 34, y: 16 };
  const FAR_BAKERY = { x: 6, y: 16 };
  const order: readonly BuildOrderEntry[] = [
    {
      kind: 'place',
      building: 'work_well_00',
      count: 5,
      near: [{ kind: 'building', id: 'work_bakery_00' }],
      unlessWithin: { building: 'work_bakery_00', radius: WELL_REACH_NODES },
    },
    { kind: 'place', building: 'work_mill_00', count: 1 },
  ];

  /** Two bakeries, the far one at the upgraded tier, and a well beside the near one plus one per `wells`. */
  function bakerySeat(wells: readonly { x: number; y: number }[]): Command | undefined {
    const sim = aiSim();
    placeHq(sim);
    const sites = [
      { buildingType: BAKERY_TYPE, ...NEAR_BAKERY },
      { buildingType: BAKERY_TOP_TYPE, ...FAR_BAKERY },
      { buildingType: WELL_TYPE, x: NEAR_BAKERY.x + 4, y: NEAR_BAKERY.y },
      ...wells.map((at) => ({ buildingType: WELL_TYPE, ...at })),
    ];
    for (const { buildingType, ...at } of sites)
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, buildingType, VIKING),
        ...at,
        owner: SEAT,
      });
    sim.step();
    return [...buildOrderModule(oneLine(order)).run(sim.world, ctxOf(sim), SEAT)][0];
  }

  it('raises a well beside the bakery that has none in reach, an upgraded one included', () => {
    const well = bakerySeat([]);
    if (well?.kind !== 'placeBuilding') throw new Error('expected a well placement');
    expect(placedType(AI_CONTENT, well)).toBe(WELL_TYPE);
    expect(Math.abs(well.x - FAR_BAKERY.x) + Math.abs(well.y - FAR_BAKERY.y)).toBeLessThan(WELL_REACH_NODES);
  });

  /** The far bakery under fire: manned foe towers north and south of it put every node in a well's reach of
   *  it under fire (the reach disc is wider in rows than in columns, so one post's Manhattan reach cannot
   *  cover it), and the seat's well entry can only be passed over. */
  function wellUnderFireSeat(): Simulation {
    const sim = aiSim();
    placeHq(sim);
    for (const site of [
      { buildingType: BAKERY_TYPE, ...NEAR_BAKERY },
      { buildingType: BAKERY_TOP_TYPE, ...FAR_BAKERY },
      { buildingType: WELL_TYPE, x: NEAR_BAKERY.x + 4, y: NEAR_BAKERY.y },
    ]) {
      const { buildingType, ...at } = site;
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, buildingType, VIKING),
        ...at,
        owner: SEAT,
      });
    }
    const posts = [
      { x: FAR_BAKERY.x, y: FAR_BAKERY.y - 4 },
      { x: FAR_BAKERY.x, y: FAR_BAKERY.y + 4 },
    ];
    for (const at of posts) {
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, TOWER_TYPE, VIKING),
        ...at,
        owner: FOE,
      });
    }
    sim.step();
    const towers = [...sim.world.query(Building)].filter((e) => sim.world.get(e, Owner).player === FOE);
    expect(towers).toHaveLength(posts.length);
    for (const at of posts) {
      sim.enqueueSetup({
        kind: 'spawnSettler',
        jobType: BOWMAN,
        x: at.x + 4,
        y: at.y,
        tribe: VIKING,
        owner: FOE,
      });
    }
    sim.step();
    const archers = [...sim.world.query(Settler, Owner)].filter(
      (e) => sim.world.get(e, Owner).player === FOE,
    );
    expect(archers).toHaveLength(posts.length);
    for (const [i, archer] of archers.entries()) {
      const tower = towers[i];
      if (tower === undefined) throw new Error('setup: fewer towers than archers');
      sim.enqueueSetup({ kind: 'assignWorker', entity: archer, building: tower, jobPriority: [BOWMAN] });
    }
    for (let i = 0; i < 200; i++) sim.step();
    for (const archer of archers) expect(standsAtPost(sim.world, archer)).not.toBeNull();
    return sim;
  }

  it('passes the well over, rather than stalling the list, when no spot in reach of the bakery is legal', () => {
    const sim = wellUnderFireSeat();
    expect(
      typedPlacement(sim.content, [...buildOrderModule(oneLine(order)).run(sim.world, ctxOf(sim), SEAT)][0]),
    ).toMatchObject({
      kind: 'placeBuilding',
      buildingType: MILL_TYPE,
    });
  });
});

describe('build order - independent lines', () => {
  /** The fixture's wooden tools, made only by the joinery; the sand ground type. */
  const TOOL_WOODEN = 6;
  /** Capped at the lowest home tier, which every step below expects. */
  const HOME_STEP: BuildOrderEntry = {
    kind: 'place',
    building: 'home_level_00',
    count: 1,
    belowTier: 'home_level_01',
  };
  const MILL_STEP: BuildOrderEntry = { kind: 'place', building: 'work_mill_00', count: 1 };

  function twoLines(
    bread: readonly BuildOrderEntry[],
    homes: readonly BuildOrderEntry[],
    priority: BuildOrder['priority'] = ['bread', 'homes'],
  ): BuildOrder {
    return {
      lines: [
        { id: 'bread', steps: bread },
        { id: 'homes', steps: homes },
      ],
      priority,
    };
  }

  function decide(sim: Simulation, order: BuildOrder, tick = 0, content = aiContent()): Command | undefined {
    return [...buildOrderModule(order).run(sim.world, { ...ctxOf(sim, tick), content }, SEAT)][0];
  }

  it('gives one free site to the ready step of the higher-priority line', () => {
    const sim = aiSim();
    placeHq(sim);
    sim.step();
    expect(typedPlacement(sim.content, decide(sim, twoLines([MILL_STEP], [HOME_STEP])))).toMatchObject({
      buildingType: MILL_TYPE,
    });
    expect(
      typedPlacement(sim.content, decide(sim, twoLines([MILL_STEP], [HOME_STEP], ['homes', 'bread']))),
    ).toMatchObject({
      buildingType: HOME_TYPE,
    });
  });

  it('passes over a locked lockPasses step to the next one, and raises it once its discovery is earned', () => {
    const content = technologyContent();
    const sim = aiSim(1, content);
    placeHq(sim);
    sim.step();
    const held: BuildOrder = { lines: [{ id: 'bread', steps: [MILL_STEP, HOME_STEP] }], priority: ['bread'] };
    expect(decide(sim, held, 0, content)).toBeUndefined();
    const passing: BuildOrder = {
      lines: [{ id: 'bread', steps: [{ ...MILL_STEP, lockPasses: true }, HOME_STEP] }],
      priority: ['bread'],
    };
    expect(typedPlacement(content, decide(sim, passing, 0, content))).toMatchObject({
      buildingType: HOME_TYPE,
    });
    discoverTechnology(sim.world, SEAT, VIKING, 'job', MILLER);
    expect(typedPlacement(content, decide(sim, passing, 0, content))).toMatchObject({
      buildingType: MILL_TYPE,
    });
  });

  /** The fixture's edible good, `food_simple`. */
  const FOOD = 3;

  /** `content` whose mill turns wood into the fixture's food, so the mill heads a food chain. */
  function millFeeds(content: ContentSet): ContentSet {
    return parseContentSet(
      withLooks({
        ...content,
        buildings: content.buildings.map((b) =>
          b.id === 'work_mill_00'
            ? {
                ...b,
                recipes: [
                  {
                    inputs: [{ goodType: WOOD, amount: 1 }],
                    outputs: [{ goodType: FOOD, amount: 1 }],
                    ticks: 180,
                  },
                ],
              }
            : b,
        ),
      }),
    );
  }

  it('gives the free site to a food chain step ahead of a higher line while the seat makes no food', () => {
    const order = twoLines([MILL_STEP], [HOME_STEP], ['homes', 'bread']);
    const sim = aiSim();
    placeHq(sim);
    sim.step();
    // A mill making nothing edible is an ordinary workshop: the higher line's home goes first.
    expect(typedPlacement(sim.content, decide(sim, order))).toMatchObject({ buildingType: HOME_TYPE });
    expect(typedPlacement(sim.content, decide(sim, order, 0, millFeeds(aiContent())))).toMatchObject({
      buildingType: MILL_TYPE,
    });
  });

  it('goes on with the other lines while one is held', () => {
    const sim = aiSim();
    placeHq(sim);
    placeResources(sim, [RESOURCE_SPOTS.iron]);
    sim.step();
    // The bread line waits on an iron gatherer nobody hired; a single list would stall behind it.
    const order = twoLines([{ kind: 'collector', good: 'iron' }, MILL_STEP], [HOME_STEP]);
    expect(typedPlacement(sim.content, decide(sim, order))).toMatchObject({ buildingType: HOME_TYPE });
  });

  it('passes over a step whose building the seat may not build yet', () => {
    const sim = aiSim();
    placeHq(sim);
    sim.step();
    setMapPermission(sim.world, {
      player: SEAT,
      tribe: VIKING,
      kind: 'house',
      typeId: MILL_TYPE,
      allowed: false,
    });
    expect(typedPlacement(sim.content, decide(sim, twoLines([MILL_STEP, HOME_STEP], [])))).toMatchObject({
      buildingType: HOME_TYPE,
    });
    grantScriptUnlock(sim.world, 'allowed', SEAT, VIKING, 'house', MILL_TYPE);
    expect(typedPlacement(sim.content, decide(sim, twoLines([MILL_STEP, HOME_STEP], [])))).toMatchObject({
      buildingType: MILL_TYPE,
    });
  });

  it('holds a step whose bill nothing the seat gathers, owns or stores can fill', () => {
    const base = aiContent();
    const content = parseContentSet(
      withLooks({
        ...base,
        buildings: base.buildings.map((b) =>
          b.id === 'work_mill_00' ? { ...b, construction: [{ goodType: TOOL_WOODEN, amount: 1 }] } : b,
        ),
      }),
    );
    const sim = aiSim(1, content);
    placeHq(sim);
    sim.step();
    const order = twoLines([MILL_STEP], [HOME_STEP]);
    // The wooden tools come only from the joinery, which the seat lacks: the bread line waits.
    expect(typedPlacement(content, decide(sim, order, 0, content))).toMatchObject({
      buildingType: HOME_TYPE,
    });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, JOINERY_TYPE, VIKING),
      x: HQ_X + 8,
      y: HQ_Y,
      owner: SEAT,
      underConstruction: true,
    });
    sim.step();
    expect(typedPlacement(content, decide(sim, order, 0, content))).toMatchObject({
      buildingType: MILL_TYPE,
    });
  });
});
