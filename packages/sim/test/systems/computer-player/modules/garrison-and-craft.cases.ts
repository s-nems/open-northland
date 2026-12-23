import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  type AssistantCounterKind,
  AssistantRecruit,
  aiControlEntity,
  Building,
  Carrying,
  type ComputerDifficulty,
  ComputerStrategy,
  JobAssignment,
  ProductionCounters,
  Settler,
  setStockAmount,
  TrainingOrder,
} from '../../../../src/components/index.js';
import type { PlayerCommand } from '../../../../src/core/commands/index.js';
import type { Entity, World } from '../../../../src/ecs/world.js';
import { Simulation } from '../../../../src/index.js';
import {
  computerDecisionDue,
  moduleBeatDue,
  WORKFORCE_EVERY_DECISIONS,
} from '../../../../src/systems/ai-shared/cadence.js';
import { ownedBuildings, ownedSettlers } from '../../../../src/systems/ai-shared/seat-roster.js';
import { AI_PROFILES } from '../../../../src/systems/computer-player/difficulty.js';
import { gamePhase } from '../../../../src/systems/computer-player/game-phase.js';
import {
  DEFAULT_BUILD_ORDER,
  SeatSupply,
  supplyLines,
} from '../../../../src/systems/computer-player/index.js';
import {
  SHOES_STOCK_UNITS,
  tuneCraftCounters,
  WOODEN_TOOL_GLUT_UNITS,
} from '../../../../src/systems/computer-player/workforce/craft.js';
import { ARMY_RESERVE_UNITS } from '../../../../src/systems/computer-player/workforce/craft-stock.js';
import {
  ARMY_FLOOR_LEAD_TICKS,
  ARMY_FLOOR_MIN,
  WEAPON_VETO_STOCK_MARGIN,
} from '../../../../src/systems/computer-player/workforce/garrison.js';
import type { SystemContext } from '../../../../src/systems/index.js';
import { playedJobOf, WEAPON_MAIN_TYPE } from '../../../../src/systems/readviews/index.js';
import { seatStockOf } from '../../../../src/systems/stores/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import { stampPost } from '../../signposts/support.js';
import {
  aiSim,
  armedContent,
  BARRACKS_TYPE,
  BOW,
  BUILDER,
  collectModule,
  ctxOf,
  entityOfBuilding,
  HOME_TYPE,
  HQ_TYPE,
  HQ_X,
  HQ_Y,
  IRON,
  JOINER,
  JOINERY_TYPE,
  makeAiSeat,
  placeHq,
  placeResources,
  postGatherer,
  SEAT,
  SPEARMAN,
  SWORD,
  SWORDSMAN,
  seatEconomy,
  spawnMen,
  TOOL_IRON,
  VIKING,
  WOOD,
} from '../support.js';

// The garrison sizing out of the true bachelor surplus, the weapon mix it publishes, and the
// per-seat craft restrictions.

/** Spare civilians an armed-seat case spawns by default - well past every post, reserve and
 *  collector tier. The army floor (no peace and no enemy: {@link ARMY_FLOOR_MIN}) claims men these
 *  cases count as spare anyway and publishes them in the same counters, so their totals hold. */
const SPARE_MEN = 40;

/** Each stocked weapon's units in a case that reads the draft's size: one for every man the seat could
 *  draft, since the draft takes no more men into a class than its weapons in store. */
const ARMOURY = 2 * SPARE_MEN;

interface ArmedSeat {
  readonly sim: Simulation;
  readonly ctx: SystemContext;
  /** Civilians spawned - the baseline {@link sparePool} subtracts the ladder's claims from. */
  readonly men: number;
}

interface SeatOptions {
  readonly men?: number;
  /** The content set; {@link armedContent} when absent. */
  readonly content?: ContentSet;
  /** Where the barracks stands, in nodes - the drill floor an arming reach is measured from. */
  readonly barracks?: { x: number; y: number };
  /** Turn signpost navigation on, so that reach confines anything at all. */
  readonly confined?: boolean;
  readonly difficulty?: ComputerDifficulty;
}

/** The barracks a few nodes off the HQ: one settlement, everything inside one walk range. */
const BARRACKS_AT = { x: 40, y: 16 };
/** A barracks 70 nodes from the HQ store, past a recruit's own walk range (50 nodes). */
const FAR_BARRACKS = { x: 100, y: 16 };
/** A post midway between the two, in TILE coords (`Position` is tile-space), inside the walk range
 *  of both doors - the network that makes the far store shoppable again. */
const BRIDGE_POST = { x: 32, y: 8 };

/** A seat with an HQ holding `arms`, a barracks, and `men` idle civilians, on content whose sword,
 *  spear and bow classes are equippable ({@link armedContent}). */
function armedSeat(arms: readonly { good: number; amount: number }[], options: SeatOptions = {}): ArmedSeat {
  const content = options.content ?? armedContent();
  const men = options.men ?? SPARE_MEN;
  const barracks = options.barracks ?? BARRACKS_AT;
  const sim = new Simulation({ seed: 1, content, map: grassNodeMap(128, 32) });
  if (options.confined === true) sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HQ_TYPE, VIKING),
    x: HQ_X,
    y: HQ_Y,
    owner: SEAT,
    initialGoods: arms,
  });
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, BARRACKS_TYPE, VIKING),
    x: barracks.x,
    y: barracks.y,
    owner: SEAT,
  });
  spawnMen(sim, men);
  makeAiSeat(sim, SEAT, undefined, options.difficulty);
  sim.step();
  return { sim, ctx: { ...ctxOf(sim), content }, men };
}

/** A long sword that outranks the fixture's short one. */
const LONG_SWORD = 42;
const LONG_SWORDSMAN = 35;
const LONG_SWORD_DAMAGE = 3800;

/** {@link armedContent} with a long sword beside the short one, so the sword class has a weaker weapon. */
function longSwordContent(): ContentSet {
  const base = armedContent();
  return parseContentSet({
    ...base,
    goods: [...base.goods, { typeId: LONG_SWORD, id: 'sword_long', weight: 1 }],
    jobs: [...base.jobs, { typeId: LONG_SWORDSMAN, id: 'soldier_sword_long', baseJob: 31 }],
    weapons: [
      ...base.weapons,
      {
        typeId: 8,
        id: 'viking_sword_long',
        tribeType: VIKING,
        jobType: LONG_SWORDSMAN,
        mainType: WEAPON_MAIN_TYPE.SWORD,
        goodType: LONG_SWORD,
        minRange: 1,
        maxRange: 1,
        damage: { '0': LONG_SWORD_DAMAGE },
      },
    ],
  });
}

/** The rung's standing order, by counter. A counter the decision leaves where it already sits issues
 *  no command, so an absent key means "still zero". */
function counterWants(sim: Simulation, ctx: SystemContext): Partial<Record<AssistantCounterKind, number>> {
  const wants: Partial<Record<AssistantCounterKind, number>> = {};
  for (const c of collectModule.run(sim.world, ctx, SEAT)) {
    if (c.kind === 'setAssistantCounter') wants[c.counter] = c.value;
  }
  return wants;
}

/** The men the ladder leaves over - the draft allowance, derived from the other side: the spawned
 *  civilians minus everyone a post, reserve or flag claimed this decision. */
function sparePool(seat: ArmedSeat): number {
  const claimed = new Set<Entity>();
  for (const c of collectModule.run(seat.sim.world, seat.ctx, SEAT)) {
    if (c.kind === 'setJob' || c.kind === 'assignWorker') claimed.add(c.entity);
  }
  return seat.men - claimed.size;
}

/** The fixture's unarmed base soldier trade, and the bare-handed men a case spawns in it. */
const BARE_SOLDIER = 31;
const BARE_SOLDIERS = 3;

/** Enough for the seat's decision, the assistant's beats and a walk to the HQ store and back. */
const ARMING_TICKS = 3000;
/** The assistant's beats that put two drafts in flight once the seat's standing order is published. */
const DRAFT_BEATS_TICKS = 68;

/** The seat's first workforce decision and the assistant's first drafts after it. */
function firstDraftsTicks(): number {
  let tick = 0;
  while (!computerDecisionDue(tick, SEAT) || !moduleBeatDue(tick, SEAT, WORKFORCE_EVERY_DECISIONS)) tick++;
  return tick + DRAFT_BEATS_TICKS;
}

function spawnBareSoldiers(seat: ArmedSeat, count: number): void {
  for (let i = 0; i < count; i++) {
    seat.sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: BARE_SOLDIER,
      x: 44 + 2 * i,
      y: 20,
      tribe: VIKING,
      owner: SEAT,
    });
  }
  seat.sim.step();
}

/** The rival seat whose fighters the army floor matches. */
const RIVAL = 3;
/** Where the rival's fighters stand: the far end of the armed-seat map, away from the seat's settlement. */
const RIVAL_CAMP = { x: 100, y: 20 };
/** A rival stronger than the floor's minimum, so the match, not the minimum, sets the floor. */
const RIVAL_FIGHTERS = ARMY_FLOOR_MIN + 2;
/** A crew whose posts, with no floor, leave fewer spare men than {@link RIVAL_FIGHTERS}. */
const FLOOR_CREW = 28;
/** Men beyond {@link FLOOR_CREW}, so a floor of {@link RIVAL_FIGHTERS} plus a man or two leaves some
 *  for the generic posts behind it and a case can tell the floor's size from the crew's. */
const FLOOR_SLACK = 3;

/** The generic gathering posts the ladder fills behind the floor. */
function genericPosts(seat: ArmedSeat): number {
  return [...collectModule.run(seat.sim.world, seat.ctx, SEAT)].filter(
    (c) => c.kind === 'setGatherGood' && c.goodType === null,
  ).length;
}

/** An armed seat with ground to gather on, `rivals` enemy spearmen, and its peace ending at `peaceUntil`.
 *  `setup` enqueues more before the one step that lands it all, so the seat's first decision is still the
 *  one a case reads. */
function rivalSeat(
  rivals: number,
  peaceUntil: number,
  options: SeatOptions & { readonly setup?: (sim: Simulation) => void } = {},
): ArmedSeat {
  const { setup, ...seatOptions } = options;
  const seat = armedSeat([{ good: SWORD, amount: ARMOURY }], { men: FLOOR_CREW, ...seatOptions });
  placeResources(seat.sim);
  for (let i = 0; i < rivals; i++) {
    seat.sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: SPEARMAN,
      x: RIVAL_CAMP.x + 2 * (i % 8),
      y: RIVAL_CAMP.y + 2 * Math.floor(i / 8),
      tribe: VIKING,
      owner: RIVAL,
    });
  }
  seat.sim.enqueueSetup({ kind: 'setPeaceTime', untilTick: peaceUntil, players: [SEAT] });
  setup?.(seat.sim);
  seat.sim.step();
  // A roomy seat opens no digging posts, so the spare men read here go to the floor alone.
  seatEconomy(seat.sim, 'rich');
  const carrier = aiControlEntity(seat.sim.world, SEAT);
  if (carrier === null) throw new Error('setup: no AI seat');
  // The floor read plain: a posture that holds the army home keeps more (`strategy/military.ts`).
  const military = seat.sim.world.tryGet(carrier, ComputerStrategy)?.military;
  if (military !== undefined) {
    seat.sim.world.mut(carrier, ComputerStrategy).military = {
      ...military,
      evidence: [...military.evidence],
      challenger: null,
      plan: 'balanced',
      posture: 'attack',
    };
  }
  return seat;
}

/** A peace so far off that no case's decision reaches the floor's lead. */
const DISTANT_PEACE = 1_000_000_000;

/** The men the standing order drafts, over every counter. */
function drafted(seat: ArmedSeat): number {
  return Object.values(counterWants(seat.sim, seat.ctx)).reduce((sum, value) => sum + value, 0);
}

/** Where the smithy stands: inside the settlement, clear of the HQ and the barracks. */
const SMITHY_AT = { x: 50, y: 16 };

const FURNITURE = 13;
/** The fixture joinery's wooden tool. */
const TOOL_WOODEN = 6;
/** Wood enough for every joiner of the fixture, under any short line. */
const JOINERY_WOOD_UNITS = 40;

/** One piece of the fixture's furniture, in lodging points. */
const FURNITURE_PIECE = 1000;

/** The AI content with the joinery's furniture line, so its joiners have a product to turn to, and a base
 *  home it furnishes for an extra family. */
function furnitureContent(): ContentSet {
  const base = aiContent();
  return parseContentSet(
    withLooks({
      ...base,
      goods: [
        ...base.goods,
        {
          typeId: FURNITURE,
          id: 'furniture',
          weight: 1,
          homeQuality: {
            effect: 'lodging',
            deliveryValue: FURNITURE_PIECE,
            minimumHomeLevel: 0,
            wear: { child: 1, sleep: 1, meal: 1 },
          },
        },
      ],
      buildings: base.buildings.map((b) =>
        b.typeId === HOME_TYPE
          ? { ...b, furnishedFamilies: 1 }
          : b.typeId === JOINERY_TYPE
            ? {
                ...b,
                recipes: [
                  ...b.recipes,
                  {
                    inputs: [{ goodType: WOOD, amount: 1 }],
                    outputs: [{ goodType: FURNITURE, amount: 1 }],
                    ticks: 180,
                  },
                ],
              }
            : b,
      ),
    }),
  );
}

const SHOES = 19;
const LEATHER_ARMOUR = 20;
const SWORD_SHORT = 22;
/** Free fixture slots for the tailors', breeders' and druids' goods and the temple. */
const TUNIC = 60;
/** Free fixture slots for the tailors' inputs and the upgraded joinery's handcart. */
const LEATHER = 67;
const WOOL = 68;
const ARMOUR_PLATE = 73;
const ARMOUR_CHAIN = 74;
const SWORD_LONG = 75;
const SPEAR_IRON = 76;

/** The fixture joinery recast as the workshop `id`, one wood recipe per product, so the type's own plan
 *  is what the two-seat crew works. */
function joineryRecastAs(id: string, products: readonly { typeId: number; id: string }[]): ContentSet {
  const base = aiContent();
  return parseContentSet(
    withLooks({
      ...base,
      goods: [...base.goods, ...products.map((p) => ({ ...p, weight: 1 }))],
      buildings: base.buildings.map((b) =>
        b.typeId === JOINERY_TYPE
          ? {
              ...b,
              id,
              recipes: products.map((p) => ({
                inputs: [{ goodType: WOOD, amount: 1 }],
                outputs: [{ goodType: p.typeId, amount: 1 }],
                ticks: 180,
              })),
            }
          : b,
      ),
    }),
  );
}

/** Each operator's changed selection in `commands`: his goods, or `rest` when every product is stopped. */
function decisions(commands: readonly PlayerCommand[]): (readonly number[] | 'rest')[] {
  return commands.flatMap((c) => {
    if (c.kind !== 'setProductionGoods') return [];
    const stops = commands.some(
      (o) => o.kind === 'setProductionCount' && o.entity === c.entity && o.count === 0,
    );
    return [stops ? 'rest' : c.goods];
  });
}

/** One decision's craft selections, over the seat's supply at the time. */
function tune(world: World, ctx: SystemContext): PlayerCommand[] {
  const supply = SeatSupply.of(world, ctx, SEAT, ownedBuildings(world, SEAT), DEFAULT_BUILD_ORDER);
  return tuneCraftCounters(world, ctx, SEAT, supply, AI_PROFILES.hard);
}

/** A recast joinery at (40, 16) with `crew` builders hired as its joiners, lowest id first, and released
 *  to every product; the products each decision hands them, via {@link tune}, in that order. */
function crewedWorkshop(content: ContentSet, crew: number) {
  const sim = new Simulation({ seed: 1, content, map: grassNodeMap(64, 32) });
  placeHq(sim);
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, JOINERY_TYPE, VIKING),
    x: 40,
    y: 16,
    owner: SEAT,
  });
  spawnMen(sim, crew, BUILDER);
  sim.step();
  const workshop = entityOfBuilding(sim, JOINERY_TYPE);
  for (const man of [...sim.world.query(Settler)].sort((a, b) => a - b)) {
    if (sim.world.get(man, Settler).jobType !== BUILDER) continue;
    sim.enqueueSetup({ kind: 'assignWorker', entity: man, building: workshop, jobPriority: [JOINER] });
    sim.enqueueSetup({ kind: 'setProductionGoods', entity: man, goods: [] });
  }
  sim.step();
  const ctx = { ...ctxOf(sim), content };
  return {
    sim,
    /** Put `units` of the good into the headquarters, the seat's fetchable stock. */
    stock: (good: number, units: number) =>
      setStockAmount(sim.world, entityOfBuilding(sim, HQ_TYPE), good, units),
    /** The decision's product changes, applied. */
    products(): (readonly number[] | 'rest')[] {
      const commands = tune(sim.world, ctx);
      for (const c of commands) sim.enqueueSetup(c);
      sim.step();
      return decisions(commands);
    },
  };
}

describe('workforce module - the barracks and craft selections', () => {
  it('sizes the trainSoldiers counter to the free civilians left after the ladder', () => {
    const sim = aiSim();
    placeHq(sim);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BARRACKS_TYPE, VIKING),
      x: 40,
      y: 16,
      owner: SEAT,
    });
    spawnMen(sim, 40); // civilians, well past every post, reserve and collector tier
    makeAiSeat(sim, SEAT);
    sim.step();

    // The seat hand-picks no recruit (user rule): the rung publishes the leftover
    // free-civilian count as the standing `trainSoldiers` order and the assistant drafts from it.
    const commands = [...collectModule.run(sim.world, ctxOf(sim), SEAT)];
    expect(commands.filter((c) => c.kind === 'trainSoldier')).toEqual([]);
    const claimed = new Set<Entity>();
    for (const c of commands) {
      if (c.kind === 'setJob' || c.kind === 'assignWorker') claimed.add(c.entity);
    }
    const counters = commands.flatMap((c) => (c.kind === 'setAssistantCounter' ? [c] : []));
    expect(counters).toEqual([
      {
        kind: 'setAssistantCounter',
        player: SEAT,
        counter: 'trainSoldiers',
        value: 40 - claimed.size,
        infinite: false,
      },
    ]);
    // Well past the old six-man garrison - no fixed size caps the army.
    expect(40 - claimed.size).toBeGreaterThan(6);
  });

  it('the assistant executes the standing order: civilians march to drill unpicked', () => {
    const sim = aiSim();
    placeHq(sim);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BARRACKS_TYPE, VIKING),
      x: 40,
      y: 16,
      owner: SEAT,
    });
    spawnMen(sim, 40);
    makeAiSeat(sim, SEAT);
    // The live loop: the seat publishes the counter, the assistant's beats pace the drafts - no
    // `trainSoldier` command from the AI anywhere in the log.
    sim.run(firstDraftsTicks());
    expect([...sim.world.query(TrainingOrder)].length).toBeGreaterThanOrEqual(2);
    expect(sim.commands.log.filter((c) => c.command.kind === 'trainSoldier')).toEqual([]);
    // Stable under in-flight drafts: each recruit left the free pool AND counts as booked, so the
    // wanted value is unchanged and the rung re-issues nothing.
    expect(
      [...collectModule.run(sim.world, ctxOf(sim), SEAT)].filter((c) => c.kind === 'setAssistantCounter'),
    ).toEqual([]);

    const off = aiSim();
    placeHq(off);
    off.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(off.content, BARRACKS_TYPE, VIKING),
      x: 40,
      y: 16,
      owner: SEAT,
    });
    spawnMen(off, 40);
    makeAiSeat(off, SEAT, { military: false });
    off.step();
    expect(
      [...collectModule.run(off.world, ctxOf(off), SEAT)].filter((c) => c.kind === 'setAssistantCounter'),
    ).toEqual([]);
  });

  it('splits the standing order between swordsmen and archers once both arms are in store', () => {
    const both = [
      { good: SWORD, amount: ARMOURY },
      { good: BOW, amount: ARMOURY },
    ];
    // The ladder's claims set the pool's parity, so of two crews one man apart, one splits evenly.
    const [even, odd] = [armedSeat(both), armedSeat(both, { men: SPARE_MEN - 1 })].sort(
      (a, b) => (sparePool(a) % 2) - (sparePool(b) % 2),
    );
    if (even === undefined || odd === undefined) throw new Error('setup: two seats');
    const evenTotal = sparePool(even);
    expect(evenTotal % 2).toBe(0);
    expect(counterWants(even.sim, even.ctx)).toEqual({
      trainSword: evenTotal / 2,
      trainBow: evenTotal / 2,
    });

    // An odd pool: the extra recruit fights in reach, never at range.
    const oddTotal = sparePool(odd);
    expect(oddTotal % 2).toBe(1);
    expect(counterWants(odd.sim, odd.ctx)).toEqual({
      trainSword: (oddTotal + 1) / 2,
      trainBow: (oddTotal - 1) / 2,
    });
  });

  it('counts its bare-handed soldiers into the class counters, on top of the draft', () => {
    const seat = armedSeat([{ good: SWORD, amount: ARMOURY }]);
    const total = sparePool(seat);
    spawnBareSoldiers(seat, BARE_SOLDIERS);
    expect(counterWants(seat.sim, seat.ctx)).toEqual({ trainSword: total + BARE_SOLDIERS });
  });

  it('vetoes a weaker weapon once the best one is stocked past its margin', () => {
    const seat = armedSeat(
      [
        { good: SWORD, amount: ARMOURY },
        { good: LONG_SWORD, amount: WEAPON_VETO_STOCK_MARGIN },
      ],
      { content: longSwordContent() },
    );
    const first = collectModule.run(seat.sim.world, seat.ctx, SEAT);
    const vetoes = first.filter((c) => c.kind === 'setAssistantWeaponVeto');
    expect(vetoes).toEqual([{ kind: 'setAssistantWeaponVeto', player: SEAT, goodType: SWORD, vetoed: true }]);
    for (const veto of vetoes) seat.sim.enqueueSetup(veto);
    seat.sim.step();

    const again = collectModule.run(seat.sim.world, seat.ctx, SEAT);
    expect(again.some((c) => c.kind === 'setAssistantWeaponVeto')).toBe(false);
    // The vetoed short swords arm nobody, so only the long swords open the draft.
    expect(counterWants(seat.sim, seat.ctx)).toEqual({ trainSword: WEAPON_VETO_STOCK_MARGIN });
  });

  it('vetoes no weaker weapon for best ones no recruit can fetch, such as those in a carrier hands', () => {
    const seat = armedSeat([{ good: SWORD, amount: ARMOURY }], { content: longSwordContent() });
    const [carrier] = ownedSettlers(seat.sim.world, SEAT);
    if (carrier === undefined) throw new Error('setup: no settler to carry');
    seat.sim.world.add(carrier, Carrying, { goodType: LONG_SWORD, amount: WEAPON_VETO_STOCK_MARGIN });
    // The seat stock counts the carried swords, which would have vetoed the short ones.
    expect(seatStockOf(seat.sim.world, SEAT).units(LONG_SWORD)).toBe(WEAPON_VETO_STOCK_MARGIN);

    const commands = collectModule.run(seat.sim.world, seat.ctx, SEAT);
    expect(commands.some((c) => c.kind === 'setAssistantWeaponVeto')).toBe(false);
  });

  it('calls off a waiting recruit of a class it cannot arm, and the assistant arms him for another', () => {
    const seat = armedSeat([{ good: SWORD, amount: ARMOURY }], { men: 0 });
    spawnBareSoldiers(seat, 1);
    const [man] = ownedSettlers(seat.sim.world, SEAT).filter(
      (e) => seat.sim.world.get(e, Settler).jobType === BARE_SOLDIER,
    );
    const barracks = ownedBuildings(seat.sim.world, SEAT).find(
      (b) => seat.sim.world.get(b, Building).buildingType === BARRACKS_TYPE,
    );
    if (man === undefined || barracks === undefined) throw new Error('setup: no bare soldier or barracks');
    // Booked for a bow the seat holds none of: before, his counter held him waiting for good.
    seat.sim.world.add(man, AssistantRecruit, { intent: 'trainBow', armed: false, barracks });
    expect(counterWants(seat.sim, seat.ctx).trainBow ?? 0).toBe(0);

    seat.sim.run(ARMING_TICKS);
    expect(playedJobOf(seat.sim.world, seat.sim.content, man)).toBe(SWORDSMAN);
  });

  it('arms with the weaker weapon while the best one is not in store, and lifts a standing veto', () => {
    // Owner ruling: the smith opens on the short sword and earns the long one later.
    const seat = armedSeat([{ good: SWORD, amount: ARMOURY }], { content: longSwordContent() });
    const first = collectModule.run(seat.sim.world, seat.ctx, SEAT);
    expect(first.some((c) => c.kind === 'setAssistantWeaponVeto')).toBe(false);
    expect(counterWants(seat.sim, seat.ctx)).toEqual({ trainSword: sparePool(seat) });

    seat.sim.enqueueSetup({ kind: 'setAssistantWeaponVeto', player: SEAT, goodType: SWORD, vetoed: true });
    seat.sim.step();
    const lifted = collectModule.run(seat.sim.world, seat.ctx, SEAT);
    expect(lifted.filter((c) => c.kind === 'setAssistantWeaponVeto')).toEqual([
      { kind: 'setAssistantWeaponVeto', player: SEAT, goodType: SWORD, vetoed: false },
    ]);
    // The same decision already drafts as if the veto were gone.
    expect(counterWants(seat.sim, seat.ctx)).toEqual({ trainSword: sparePool(seat) });
  });

  it('lifts its weapon vetoes when the AI lets go of the seat or its military module', () => {
    const vetoedSeat = (): ArmedSeat => {
      const seat = armedSeat([{ good: LONG_SWORD, amount: WEAPON_VETO_STOCK_MARGIN }], {
        content: longSwordContent(),
      });
      for (const c of collectModule.run(seat.sim.world, seat.ctx, SEAT)) {
        if (c.kind === 'setAssistantWeaponVeto') seat.sim.enqueueSetup(c);
      }
      seat.sim.step();
      expect(seat.sim.assistantWeaponVetoes(SEAT)).toEqual([SWORD]);
      return seat;
    };
    const detached = vetoedSeat();
    detached.sim.enqueueSetup({ kind: 'setAiControl', player: SEAT, enabled: false });
    detached.sim.step();
    expect(detached.sim.assistantWeaponVetoes(SEAT)).toEqual([]);

    const disarmed = vetoedSeat();
    disarmed.sim.enqueueSetup({
      kind: 'setAiControl',
      player: SEAT,
      enabled: true,
      modules: { military: false, houseBuild: true },
    });
    disarmed.sim.step();
    expect(disarmed.sim.assistantWeaponVetoes(SEAT)).toEqual([]);
  });

  it('falls back to fist-fighters only while the seat holds no arms at all', () => {
    const seat = armedSeat([]);
    const total = sparePool(seat);
    expect(counterWants(seat.sim, seat.ctx)).toEqual({ trainSoldiers: total });

    // The fallback follows the STORE, not the content: delivered swords flip the whole order.
    setStockAmount(seat.sim.world, entityOfBuilding(seat.sim, HQ_TYPE), SWORD, ARMOURY);
    expect(counterWants(seat.sim, seat.ctx)).toEqual({ trainSword: total });
  });

  it('will not order a class whose weapons its recruits could never walk to', () => {
    // The store a long march from the drill floor, with no signpost network bridging the two: the
    // arming pass would never fetch these swords, and a `trainSword` order would fill the barracks
    // with men who stand around bare-handed forever - and, being booked, never march either.
    const seat = armedSeat([{ good: SWORD, amount: ARMOURY }], { confined: true, barracks: FAR_BARRACKS });
    expect(counterWants(seat.sim, seat.ctx)).toEqual({ trainSoldiers: sparePool(seat) });

    // One post between the two puts the store back inside the drill floor's own network.
    stampPost(seat.sim, BRIDGE_POST.x, BRIDGE_POST.y, SEAT);
    expect(counterWants(seat.sim, seat.ctx)).toEqual({ trainSword: sparePool(seat) });
  });

  it('keeps an army floor matching the strongest enemy once the peace lead is reached', () => {
    // With no floor the posts take most of the crew and leave fewer men than the rival fields.
    const peaceful = rivalSeat(RIVAL_FIGHTERS, DISTANT_PEACE);
    const spare = sparePool(peaceful);
    expect(drafted(peaceful)).toBe(spare);
    expect(spare).toBeLessThan(RIVAL_FIGHTERS);

    // The lead reached, the floor claims its men ahead of the generic posts: one recruit per enemy
    // fighter, and the generic posts get what the floor leaves of the slack.
    const slack = { men: FLOOR_CREW + FLOOR_SLACK };
    const armed = rivalSeat(RIVAL_FIGHTERS + 1, ARMY_FLOOR_LEAD_TICKS, slack);
    const outnumbered = rivalSeat(RIVAL_FIGHTERS + FLOOR_SLACK, ARMY_FLOOR_LEAD_TICKS, slack);
    expect(drafted(armed)).toBe(RIVAL_FIGHTERS + 1);
    expect(drafted(outnumbered)).toBe(RIVAL_FIGHTERS + FLOOR_SLACK);
    expect(genericPosts(armed)).toBe(genericPosts(outnumbered) + FLOOR_SLACK - 1);
  });

  it("fills a standing workshop's target crew before the army floor claims its men", () => {
    // The joinery plans two joiners: the first a minimum post, the second a target-tier one. The floor is
    // short of the rival either way, and the second joiner still comes before its claim (authored: a
    // seat staffs what it built).
    const seat = rivalSeat(RIVAL_FIGHTERS, ARMY_FLOOR_LEAD_TICKS, {
      setup: (sim) =>
        sim.enqueueSetup({
          kind: 'placeBuilding',
          ...placing(sim.content, JOINERY_TYPE, VIKING),
          x: SMITHY_AT.x,
          y: SMITHY_AT.y,
          owner: SEAT,
        }),
    });
    const joinery = entityOfBuilding(seat.sim, JOINERY_TYPE);
    const commands = [...collectModule.run(seat.sim.world, seat.ctx, SEAT)];
    const joiners = commands.filter(
      (c) => c.kind === 'assignWorker' && c.building === joinery && c.jobPriority[0] === JOINER,
    );
    expect(joiners).toHaveLength(2);
    // The spare men behind the joiners fall short of the rival; the floor makes up the rest out of the
    // builder reserve past its core.
    expect(drafted(seat)).toBe(RIVAL_FIGHTERS);
  });

  it('turns joiners with no iron to wooden tools up to their line, and back once iron comes', () => {
    const seat = crewedWorkshop(furnitureContent(), 2);
    postGatherer(seat.sim, IRON);
    seat.stock(WOOD, JOINERY_WOOD_UNITS);
    expect(seat.products()).toEqual([[TOOL_WOODEN], [TOOL_WOODEN]]);
    seat.stock(IRON, JOINERY_WOOD_UNITS);
    expect(seat.products()).toEqual([[TOOL_IRON], [TOOL_IRON]]);
    // At the line they wait on the iron instead of burning the wood.
    seat.stock(IRON, 0);
    seat.stock(TOOL_WOODEN, WOODEN_TOOL_GLUT_UNITS);
    expect(seat.products()).toEqual([]);
    // An apprentice works on past the line: resting would earn him no repeats.
    const { sim } = seat;
    const ctx = { ...ctxOf(sim), content: sim.content };
    const crew = [...sim.world.query(Settler, JobAssignment)];
    const supply = SeatSupply.of(sim.world, ctx, SEAT, ownedBuildings(sim.world, SEAT), DEFAULT_BUILD_ORDER);
    const tuned = tuneCraftCounters(sim.world, ctx, SEAT, supply, AI_PROFILES.hard, new Set(crew));
    expect(decisions(tuned)).toEqual([[TOOL_WOODEN], [TOOL_WOODEN]]);
  });

  /** `workshops` recast joineries of two operator seats each at 20-node steps, with `crew` builders hired
   *  two a workshop, lowest id first, by `hire` and released to every product; the products each decision
   *  at `tick` hands them. */
  function crewedWorkshops(content: ContentSet, workshops: number, crew: number, tick = 0) {
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(192, 32) });
    placeHq(sim);
    for (let i = 0; i < workshops; i++) {
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, JOINERY_TYPE, VIKING),
        x: 40 + 20 * i,
        y: 16,
        owner: SEAT,
      });
    }
    spawnMen(sim, crew, BUILDER);
    sim.step();
    const ctx = { ...ctxOf(sim, tick), content };
    const buildings = [...sim.world.query(Building)]
      .filter((e) => sim.world.get(e, Building).buildingType === JOINERY_TYPE)
      .sort((a, b) => a - b);
    const men = [...sim.world.query(Settler)]
      .filter((e) => sim.world.get(e, Settler).jobType === BUILDER)
      .sort((a, b) => a - b);
    return {
      sim,
      buildings,
      /** Put `units` of the good into the headquarters, the seat's fetchable stock. */
      stock: (good: number, units: number) =>
        setStockAmount(sim.world, entityOfBuilding(sim, HQ_TYPE), good, units),
      hire(from: number, to: number): void {
        for (let i = from; i < to; i++) {
          const man = men[i];
          const building = buildings[Math.floor(i / 2)];
          if (man === undefined || building === undefined) throw new Error('setup: too few men or workshops');
          sim.enqueueSetup({ kind: 'assignWorker', entity: man, building, jobPriority: [JOINER] });
          sim.enqueueSetup({ kind: 'setProductionGoods', entity: man, goods: [] });
        }
        sim.step();
      },
      /** The decision's product changes, applied. */
      products(): (readonly number[] | 'rest')[] {
        const commands = tune(sim.world, ctx);
        for (const c of commands) sim.enqueueSetup(c);
        sim.step();
        return decisions(commands);
      },
    };
  }

  /** The wood's supply lines at `tick`. */
  function woodLines(content: ContentSet, tick: number) {
    const wood = supplyLines(content, DEFAULT_BUILD_ORDER, gamePhase(tick)).get(WOOD);
    if (wood === undefined) throw new Error('setup: wood takes lines');
    return wood;
  }

  it('releases the crew of a workshop without a plan to every product', () => {
    const seat = crewedWorkshop(
      joineryRecastAs('work_brewery', [
        { typeId: SHOES, id: 'shoes' },
        { typeId: LEATHER_ARMOUR, id: 'armor_leather' },
      ]),
      1,
    );
    expect(seat.products()).toEqual([]);
    const [smith] = [...seat.sim.world.query(Settler, JobAssignment)].filter(
      (e) => seat.sim.world.get(e, Settler).jobType === JOINER,
    );
    if (smith === undefined) throw new Error('setup: one smith');
    seat.sim.enqueueSetup({ kind: 'setProductionGoods', entity: smith, goods: [SHOES] });
    seat.sim.step();
    expect(seat.products()).toEqual([[]]);
    expect(seat.sim.world.has(smith, ProductionCounters)).toBe(false);
  });

  it('sews tunics and shoes, never leather armour, on a seat arming without iron', () => {
    const tailors = crewedWorkshops(tailorContent(), 1, 2);
    tailors.stock(LEATHER, 10);
    tailors.stock(WOOL, 10);
    tailors.hire(0, 2);
    // Plate is out of reach of this content: the iron seat's army takes leather armour and tunics.
    expect(tailors.products()).toEqual([[LEATHER_ARMOUR], [TUNIC]]);
    seatEconomy(tailors.sim, 'standard', ['naturalArms']);
    expect(tailors.products()).toEqual([[SHOES]]);
    // Past the army's tunics and the shoes both sew for stock, the army's tunics first, never leather armour.
    tailors.stock(TUNIC, ARMY_RESERVE_UNITS);
    tailors.stock(SHOES, SHOES_STOCK_UNITS);
    expect(tailors.products()).toEqual([[TUNIC], [SHOES]]);
    // Without leather or wool nothing can be sewn: both rest.
    tailors.stock(LEATHER, 0);
    tailors.stock(WOOL, 0);
    expect(tailors.products()).toEqual(['rest', 'rest']);
  });

  /** The fixture joinery recast as the upper tailor: shoes and leather armour from leather, tunics from
   *  wool, at the real recipes' amounts. */
  function tailorContent(): ContentSet {
    const recast = joineryRecastAs('work_tailor_01', [
      { typeId: SHOES, id: 'shoes' },
      { typeId: LEATHER_ARMOUR, id: 'armor_leather' },
      { typeId: TUNIC, id: 'armor_wool' },
    ]);
    const inputs: Readonly<Record<number, { goodType: number; amount: number }>> = {
      [SHOES]: { goodType: LEATHER, amount: 1 },
      [LEATHER_ARMOUR]: { goodType: LEATHER, amount: 2 },
      [TUNIC]: { goodType: WOOL, amount: 2 },
    };
    return parseContentSet(
      withLooks({
        ...recast,
        goods: [
          ...recast.goods,
          { typeId: LEATHER, id: 'leather', weight: 1 },
          { typeId: WOOL, id: 'wool', weight: 1 },
        ],
        buildings: recast.buildings.map((b) =>
          b.typeId !== JOINERY_TYPE
            ? b
            : {
                ...b,
                recipes: b.recipes.map((r) => {
                  const input = inputs[r.outputs[0]?.goodType ?? -1];
                  return input === undefined ? r : { ...r, inputs: [input] };
                }),
              },
        ),
      }),
    );
  }

  it('shares the smiths out over the armour and weapons the army lacks, and stocks them past it', () => {
    const recast = joineryRecastAs('work_smithy_01', [
      { typeId: ARMOUR_PLATE, id: 'armor_plate' },
      { typeId: ARMOUR_CHAIN, id: 'armor_chain' },
      { typeId: SWORD_LONG, id: 'sword_long' },
      { typeId: SPEAR_IRON, id: 'spear_iron' },
      { typeId: SWORD_SHORT, id: 'sword_short' },
    ]);
    const smiths = crewedWorkshops(recast, 1, 2);
    smiths.hire(0, 2);
    expect(smiths.products()).toEqual([[ARMOUR_PLATE, ARMOUR_CHAIN], [SWORD_LONG]]);
    // The long swords at the army's line: the weapon smith turns to iron spears.
    smiths.stock(SWORD_LONG, ARMY_RESERVE_UNITS);
    expect(smiths.products()).toEqual([[SPEAR_IRON]]);
    // Every want met: both smiths rest while the sites want the wood, and with wood to spare forge the
    // army's arms for stock, the armour first.
    smiths.stock(SPEAR_IRON, ARMY_RESERVE_UNITS);
    smiths.stock(ARMOUR_PLATE, ARMY_RESERVE_UNITS);
    const wood = woodLines(recast, smiths.sim.tick);
    smiths.stock(WOOD, wood.short - 1);
    expect(smiths.products()).toEqual(['rest', 'rest']);
    // A surplus is taken up only at the wood's comfort line, and held down to its short line.
    smiths.stock(WOOD, wood.comfort - 1);
    expect(smiths.products()).toEqual([]);
    smiths.stock(WOOD, wood.comfort);
    expect(smiths.products()).toEqual([[ARMOUR_PLATE, ARMOUR_CHAIN], [SWORD_LONG]]);
    smiths.stock(WOOD, wood.short);
    expect(smiths.products()).toEqual([]);
    smiths.stock(WOOD, wood.short);
    expect(smiths.products()).toEqual([]);
  });
});
