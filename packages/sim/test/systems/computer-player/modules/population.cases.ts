import { describe, expect, it } from 'vitest';
import {
  Female,
  Marriage,
  Owner,
  Person,
  Residence,
  Settler,
  setCustomRules,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { AI_PROFILES } from '../../../../src/systems/computer-player/difficulty.js';
import { populationModule } from '../../../../src/systems/computer-player/index.js';
import { builderCap } from '../../../../src/systems/computer-player/workforce/staffing.js';
import { placing } from '../../../fixtures/buildings.js';
import { WOMAN_FIELDS } from '../../../fixtures/settler.js';
import {
  aiSim,
  BUILDER,
  ctxOf,
  entityOfBuilding,
  HOME_TYPE,
  placeHq,
  SEAT,
  spawnMen,
  VIKING,
} from '../support.js';

/** A population limit the seat's own people stay below until the case fills it. */
const POPULATION_LIMIT = 10;

describe('population module (homeExpansion)', () => {
  function populationSim(): Simulation {
    const sim = aiSim();
    placeHq(sim);
    for (let i = 0; i < 2; i++) {
      sim.enqueueSetup({
        kind: 'spawnSettler',
        ...WOMAN_FIELDS,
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
        ...placing(sim.content, HOME_TYPE, VIKING),
        x,
        y: 16,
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
  });
});
