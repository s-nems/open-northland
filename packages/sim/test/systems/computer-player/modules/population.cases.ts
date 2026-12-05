import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  AssistantChildOrder,
  AssistantRecruit,
  BuildMode,
  ChildOrder,
  type ComputerDifficulty,
  Female,
  JobAssignment,
  Marriage,
  Owner,
  Person,
  Residence,
  Settler,
  setCustomRules,
} from '../../../../src/components/index.js';
import type { PlayerCommand } from '../../../../src/core/commands/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { AI_PROFILES } from '../../../../src/systems/computer-player/difficulty.js';
import { populationModule } from '../../../../src/systems/computer-player/index.js';
import { IDLE_MEN_HOLD_BIRTHS } from '../../../../src/systems/computer-player/population.js';
import { builderCap } from '../../../../src/systems/computer-player/workforce/staffing.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { personSpawnFields } from '../../../fixtures/settler.js';
import {
  aiSim,
  BUILDER,
  ctxOf,
  entityOfBuilding,
  HOME_TYPE,
  HQ_TYPE,
  makeAiSeat,
  placeHq,
  SEAT,
  spawnMen,
  VIKING,
  WOMAN,
} from '../support.js';

const HOLY_OIL = 99;
/** The baby boy's age-class job in the AI fixture content. */
const BABY_MALE = 2;
/** A population limit the seat's own people stay below until the case fills it. */
const POPULATION_LIMIT = 10;

/** `content` plus a holy oil good that serves a home's piety. */
function withHolyOil(content: ContentSet): ContentSet {
  const oil = parseContentSet(
    withLooks({
      manifest: content.manifest,
      goods: [
        {
          typeId: HOLY_OIL,
          id: 'holy_oil',
          homeQuality: {
            effect: 'piety',
            deliveryValue: 1000,
            capacity: 5000,
            useCost: 3,
            fetchBelow: 3000,
            minimumHomeLevel: 2,
          },
        },
      ],
      jobs: [],
      buildings: [],
    }),
  ).goods;
  return { ...content, goods: [...content.goods, ...oil] };
}

function isOilOrder(command: PlayerCommand): boolean {
  return command.kind === 'setHouseholdGoodUse';
}

describe('population module (homeExpansion)', () => {
  function populationSim(): Simulation {
    const sim = aiSim();
    placeHq(sim);
    for (let i = 0; i < 2; i++) {
      sim.enqueueSetup({
        kind: 'spawnSettler',
        ...personSpawnFields(sim.content, WOMAN),
        x: 6 + 2 * i,
        y: 8,
        tribe: VIKING,
        owner: SEAT,
      });
    }
    spawnMen(sim, 2);
    sim.step();
    return sim;
  }

  function womenOf(sim: Simulation): Entity[] {
    return [...sim.world.query(Settler)].filter((e) => sim.world.has(e, Female)).sort((a, b) => a - b);
  }

  it('lets its homes burn holy oil once, when the content has it', () => {
    const sim = populationSim();
    expect([...populationModule.run(sim.world, ctxOf(sim), SEAT)].filter(isOilOrder)).toEqual([]);

    const content = withHolyOil(aiContent());
    const oily = aiSim(1, content);
    placeHq(oily);
    oily.step();
    const oilyCtx = { ...ctxOf(oily), content };
    const orders = [...populationModule.run(oily.world, oilyCtx, SEAT)].filter(isOilOrder);
    expect(orders).toEqual([{ kind: 'setHouseholdGoodUse', player: SEAT, effect: 'piety', allowed: true }]);
    for (const c of orders) oily.enqueueSetup(c);
    oily.step();
    expect([...populationModule.run(oily.world, oilyCtx, SEAT)].filter(isOilOrder)).toEqual([]);
  });

  it('turns the found-families switch on once and orders no wedding or home itself', () => {
    const sim = populationSim();
    const commands = [...populationModule.run(sim.world, ctxOf(sim), SEAT)];
    expect(commands.filter((c) => c.kind === 'marry' || c.kind === 'assignHouse')).toEqual([]);
    const switches = commands.filter((c) => c.kind === 'setAssistantFoundFamilies');
    expect(switches).toEqual([{ kind: 'setAssistantFoundFamilies', player: SEAT, enabled: true }]);
    for (const c of switches) sim.enqueueSetup(c);
    sim.step();
    expect(sim.assistantFoundsFamilies(SEAT)).toBe(true);
    const again = [...populationModule.run(sim.world, ctxOf(sim), SEAT)];
    expect(again.filter((c) => c.kind === 'setAssistantFoundFamilies')).toEqual([]);
  });

  /** Step until the assistant has housed every woman, a few decision beats at most. */
  function stepUntilHoused(sim: Simulation): void {
    for (let i = 0; i < 100 && womenOf(sim).some((w) => !sim.world.has(w, Residence)); i++) sim.step();
  }

  it('has the assistant house the women and drives the birth counters: daughters to the slots, sons infinite', () => {
    const sim = populationSim();
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x: 36,
      y: 16,
      owner: SEAT,
    });
    for (const woman of womenOf(sim)) sim.enqueueSetup({ kind: 'marry', entity: woman });
    for (let i = 0; i < 3000 && womenOf(sim).some((w) => !sim.world.has(w, Marriage)); i++) sim.step();
    expect(womenOf(sim).every((w) => sim.world.has(w, Marriage))).toBe(true);

    // 2 women against 2 family slots: no daughter deficit, so the module raises only the standing
    // infinite son counter - the assistant keeps every family expecting a boy from here on.
    const houseCommands = [...populationModule.run(sim.world, ctxOf(sim), SEAT)];
    expect(houseCommands.filter((c) => c.kind === 'makeChild')).toEqual([]);
    expect(houseCommands.filter((c) => c.kind === 'setAssistantCounter')).toEqual([
      { kind: 'setAssistantCounter', player: SEAT, counter: 'extraMen', value: 0, infinite: true },
    ]);
    for (const c of houseCommands) sim.enqueueSetup(c);
    stepUntilHoused(sim);
    const home = entityOfBuilding(sim, HOME_TYPE);
    expect(womenOf(sim).map((w) => sim.world.get(w, Residence).home)).toEqual([home, home]);

    // Both counters at their wanted state, everyone married and housed: the decision is a no-op.
    expect([...populationModule.run(sim.world, ctxOf(sim), SEAT)]).toEqual([]);

    // A second home (2 more slots) opens a two-daughter deficit; the son counter stands untouched.
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x: 24,
      y: 16,
      owner: SEAT,
    });
    sim.step();
    expect([...populationModule.run(sim.world, ctxOf(sim), SEAT)]).toEqual([
      { kind: 'setAssistantCounter', player: SEAT, counter: 'extraWomen', value: 2, infinite: false },
    ]);
  });

  it('books no birth past the room the population limit leaves, daughters first', () => {
    const sim = populationSim();
    for (const x of [24, 36]) {
      sim.enqueueSetup({
        kind: 'placeBuilding',
        buildingType: HOME_TYPE,
        x,
        y: 16,
        tribe: VIKING,
        owner: SEAT,
      });
    }
    sim.step();
    const people = [...sim.world.query(Person, Owner)].filter((e) => sim.world.get(e, Owner).player === SEAT);
    setCustomRules(sim.world, { populationLimit: POPULATION_LIMIT });
    // One place left: the four family slots want two daughters and the sons are unbounded, yet only one
    // daughter is booked and the sons counter stays at none.
    spawnMen(sim, POPULATION_LIMIT - people.length - 1);
    sim.step();
    const counters = [...populationModule.run(sim.world, ctxOf(sim), SEAT)].filter(
      (c) => c.kind === 'setAssistantCounter',
    );
    expect(counters).toEqual([
      { kind: 'setAssistantCounter', player: SEAT, counter: 'extraWomen', value: 1, infinite: false },
    ]);
  });

  it('caps the children growing up or on the way at a share of the wives below the hard difficulty', () => {
    const counters = (sim: Simulation): PlayerCommand[] =>
      [...populationModule.run(sim.world, ctxOf(sim), SEAT)].filter((c) => c.kind === 'setAssistantCounter');
    const housedSeat = (difficulty: ComputerDifficulty): Simulation => {
      const sim = populationSim();
      makeAiSeat(sim, SEAT, undefined, difficulty);
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, HOME_TYPE, VIKING),
        x: 36,
        y: 16,
        owner: SEAT,
      });
      for (const woman of womenOf(sim)) sim.enqueueSetup({ kind: 'marry', entity: woman });
      for (let i = 0; i < 3000 && womenOf(sim).some((w) => !sim.world.has(w, Marriage)); i++) sim.step();
      for (const c of populationModule.run(sim.world, ctxOf(sim), SEAT)) sim.enqueueSetup(c);
      sim.step();
      return sim;
    };
    const secondHome = (sim: Simulation): void => {
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, HOME_TYPE, VIKING),
        x: 24,
        y: 16,
        owner: SEAT,
      });
      sim.step();
    };

    // Two wives, a third of whom rounds to none: the easy seat still keeps one child.
    const easy = housedSeat('easy');
    expect(easy.assistantCounters(SEAT).extraMen).toEqual({ value: 1, infinite: false });
    // A son the assistant booked on that counter is on the way when two more slots open that both want a
    // daughter: he still fills the one child, so the counters stay where they were - no daughter, and the
    // son counter he already fills.
    const mother = womenOf(easy)[0];
    if (mother === undefined) throw new Error('setup: no wife');
    easy.world.add(mother, ChildOrder, { child: 'male' });
    easy.world.add(mother, AssistantChildOrder, { sex: 'male' });
    secondHome(easy);
    expect(counters(easy)).toEqual([]);
    expect(easy.assistantCounters(SEAT).extraWomen.value).toBe(0);
    expect(easy.assistantCounters(SEAT).extraMen).toEqual({ value: 1, infinite: false });

    // Half of two wives is one child: one of the two missing daughters, and no son. A child still growing
    // up fills that place as well, so the daughter counter drops back to none.
    const medium = housedSeat('medium');
    secondHome(medium);
    // Whatever son the assistant booked meanwhile is called off, so the seat starts from no child.
    for (const wife of womenOf(medium)) {
      if (medium.world.has(wife, AssistantChildOrder)) medium.world.remove(wife, AssistantChildOrder);
      if (medium.world.has(wife, ChildOrder)) medium.world.remove(wife, ChildOrder);
    }
    expect(counters(medium)).toEqual([
      { kind: 'setAssistantCounter', player: SEAT, counter: 'extraWomen', value: 1, infinite: false },
      { kind: 'setAssistantCounter', player: SEAT, counter: 'extraMen', value: 0, infinite: false },
    ]);
    for (const c of counters(medium)) medium.enqueueSetup(c);
    medium.enqueueSetup({
      kind: 'spawnSettler',
      ...personSpawnFields(medium.content, BABY_MALE),
      x: 6,
      y: 10,
      tribe: VIKING,
      owner: SEAT,
    });
    medium.step();
    expect(counters(medium)).toEqual([
      { kind: 'setAssistantCounter', player: SEAT, counter: 'extraWomen', value: 0, infinite: false },
    ]);
  });

  it('re-houses the families of a razed home in the next free one', () => {
    const sim = populationSim();
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x: 36,
      y: 16,
      owner: SEAT,
    });
    for (const woman of womenOf(sim)) sim.enqueueSetup({ kind: 'marry', entity: woman });
    for (let i = 0; i < 3000 && womenOf(sim).some((w) => !sim.world.has(w, Marriage)); i++) sim.step();
    for (const c of populationModule.run(sim.world, ctxOf(sim), SEAT)) sim.enqueueSetup(c);
    stepUntilHoused(sim);
    const razed = entityOfBuilding(sim, HOME_TYPE);
    expect(womenOf(sim).every((w) => sim.world.get(w, Residence).home === razed)).toBe(true);

    sim.enqueueSetup({ kind: 'demolish', building: razed });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x: 24,
      y: 16,
      owner: SEAT,
    });
    sim.step();
    stepUntilHoused(sim);

    const rebuilt = entityOfBuilding(sim, HOME_TYPE);
    expect(womenOf(sim).map((w) => sim.world.get(w, Residence).home)).toEqual([rebuilt, rebuilt]);
  });

  it('does not count a heroine as daughter stock for a family slot', () => {
    const base = aiContent();
    const content = parseContentSet(
      withLooks({
        ...base,
        jobs: [...base.jobs, { typeId: 47, id: 'heroine_bow_xena' }],
        buildings: base.buildings.map((building) =>
          building.typeId === HOME_TYPE ? { ...building, homeSize: 1 } : building,
        ),
      }),
    );
    const sim = aiSim(1, content);
    placeHq(sim);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x: 36,
      y: 16,
      owner: SEAT,
    });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: 47, x: 8, y: 8, tribe: VIKING, owner: SEAT });
    sim.step();

    const counters = [...populationModule.run(sim.world, { ...ctxOf(sim), content }, SEAT)].filter(
      (command) => command.kind === 'setAssistantCounter',
    );
    expect(counters).toContainEqual({
      kind: 'setAssistantCounter',
      player: SEAT,
      counter: 'extraWomen',
      value: 1,
      infinite: false,
    });
  });

  describe('the sons counter under idle men', () => {
    /** The sons counter after two decisions: one on a seat with nobody idle, which unbounds it, then one
     *  after `builders` builders arrive, the lowest ids first handed to `book`. */
    function sonsAfter(
      builders: number,
      book: (sim: Simulation, men: readonly Entity[]) => void = () => {},
    ): { value: number; infinite: boolean } {
      const sim = aiSim();
      placeHq(sim);
      sim.step();
      const decide = (): void => {
        for (const c of populationModule.run(sim.world, ctxOf(sim), SEAT)) sim.enqueueSetup(c);
        sim.step();
      };
      decide();
      spawnMen(sim, builders, BUILDER);
      sim.step();
      const men = [...sim.world.query(Settler)]
        .filter((e) => sim.world.get(e, Settler).jobType === BUILDER)
        .sort((a, b) => a - b);
      book(sim, men);
      decide();
      return sim.assistantCounters(SEAT).extraMen;
    }

    // The seat's civilians are its builders alone, well under the grown-settlement reserve.
    const reserve = builderCap(AI_PROFILES.hard, 0, 0);

    it('holds the sons at zero while idle builders stand beyond the reserve', () => {
      const idleBeyondReserve = 5;
      expect(sonsAfter(reserve + idleBeyondReserve)).toEqual({ value: 0, infinite: false });
    });

    it('keeps the sons unbounded while the idle men fit the reserve', () => {
      expect(sonsAfter(reserve + IDLE_MEN_HOLD_BIRTHS - 1)).toEqual({ value: 0, infinite: true });
    });

    it('never counts a posted man as idle', () => {
      const posted = (sim: Simulation, [man]: readonly Entity[]): void => {
        if (man === undefined) throw new Error('setup: no builder');
        sim.world.add(man, JobAssignment, { workplace: entityOfBuilding(sim, HQ_TYPE) });
      };
      expect(sonsAfter(reserve + IDLE_MEN_HOLD_BIRTHS, posted)).toEqual({ value: 0, infinite: true });
    });

    it('never counts a man booked for a drill as idle', () => {
      const booked = (sim: Simulation, [man]: readonly Entity[]): void => {
        if (man === undefined) throw new Error('setup: no builder');
        // Any house serves as the drill house: the census reads only that the booking exists.
        const barracks = entityOfBuilding(sim, HQ_TYPE);
        sim.world.add(man, AssistantRecruit, { intent: 'trainSword', armed: false, barracks });
      };
      expect(sonsAfter(reserve + IDLE_MEN_HOLD_BIRTHS, booked)).toEqual({ value: 0, infinite: true });
    });

    it('never counts a man on a road run as idle', () => {
      const laying = (sim: Simulation, [man]: readonly Entity[]): void => {
        if (man === undefined) throw new Error('setup: no builder');
        sim.world.add(man, BuildMode, { kind: 'roads' });
      };
      expect(sonsAfter(reserve + IDLE_MEN_HOLD_BIRTHS, laying)).toEqual({ value: 0, infinite: true });
    });
  });
});
