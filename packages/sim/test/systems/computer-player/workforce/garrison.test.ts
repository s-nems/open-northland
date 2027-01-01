import { describe, expect, it } from 'vitest';
import { aiControlEntity, ComputerStrategy, type MilitaryRule } from '../../../../src/components/index.js';
import { Simulation } from '../../../../src/index.js';
import { ownedSettlers } from '../../../../src/systems/ai-shared/seat-roster.js';
import { SpareForce } from '../../../../src/systems/ai-shared/workforce/pool.js';
import { AI_PROFILES } from '../../../../src/systems/computer-player/difficulty.js';
import {
  ARMY_FLOOR_LEAD_TICKS,
  claimArmyFloor,
  garrisonArms,
} from '../../../../src/systems/computer-player/workforce/garrison.js';
import { WORKING_MEN_MIN } from '../../../../src/systems/computer-player/workforce/working-men.js';
import type { SystemContext } from '../../../../src/systems/context.js';
import { placing } from '../../../fixtures/buildings.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import {
  aiSim,
  armedContent,
  BARRACKS_TYPE,
  BOW,
  CIVILIST,
  collectModule,
  ctxOf,
  HQ_TYPE,
  HQ_X,
  HQ_Y,
  makeAiSeat,
  SEAT,
  SWORD,
  seatEconomy,
  spawnMen,
  TOWER_TYPE,
  VIKING,
} from '../support.js';

/** Idle men enough for the floor's smallest claim. */
const IDLE_MEN = 5;
/** A barracks clear of the headquarters. */
const BARRACKS_AT = { x: HQ_X + 10, y: HQ_Y };

describe('the army floor before its lead', () => {
  /** A seat with a barracks, a sword in store and idle men, its deadline twice the floor's lead away. */
  function earlySeat(): { sim: Simulation; ctx: SystemContext } {
    const content = armedContent();
    const sim = aiSim(1, content);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HQ_TYPE, VIKING),
      x: HQ_X,
      y: HQ_Y,
      owner: SEAT,
      initialGoods: [{ good: SWORD, amount: 1 }],
    });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BARRACKS_TYPE, VIKING),
      ...BARRACKS_AT,
      owner: SEAT,
    });
    sim.enqueueSetup({ kind: 'setPeaceTime', untilTick: 2 * ARMY_FLOOR_LEAD_TICKS, players: [SEAT] });
    spawnMen(sim, IDLE_MEN, CIVILIST);
    makeAiSeat(sim, SEAT);
    sim.step();
    return { sim, ctx: { ...ctxOf(sim, sim.tick), content } };
  }

  function standDefending(sim: Simulation, evidence: MilitaryRule[]): void {
    const carrier = aiControlEntity(sim.world, SEAT);
    const military = carrier === null ? undefined : sim.world.tryGet(carrier, ComputerStrategy)?.military;
    if (carrier === null || military === undefined) throw new Error('setup: no strategy');
    sim.world.mut(carrier, ComputerStrategy).military = {
      ...military,
      challenger: null,
      posture: 'defend',
      evidence,
    };
  }

  function claimed(sim: Simulation, ctx: SystemContext): number {
    const men = ownedSettlers(sim.world, SEAT);
    const arms = garrisonArms(sim.world, ctx, SEAT, AI_PROFILES.hard);
    return claimArmyFloor(sim.world, ctx, SEAT, new SpareForce(men), arms, AI_PROFILES.hard).men.length;
  }

  it('drafts nobody for a stronger enemy alone, and drafts against a raid', () => {
    const { sim, ctx } = earlySeat();
    standDefending(sim, ['outmatched']);
    expect(claimed(sim, ctx)).toBe(0);
    standDefending(sim, ['underAttack']);
    expect(claimed(sim, ctx)).toBeGreaterThan(0);
  });
});

describe('the draft and the last working men', () => {
  /** What a seat of `men` unmarried civilians can spare its army. */
  function surplus(men: number, evidence: MilitaryRule[]): number {
    const sim = aiSim(1, armedContent());
    spawnMen(sim, men, CIVILIST);
    sim.step();
    seatEconomy(sim, 'standard');
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no carrier');
    const { military } = sim.world.get(carrier, ComputerStrategy);
    const defending = { ...military, challenger: null, posture: 'defend' as const, evidence };
    sim.world.mut(carrier, ComputerStrategy).military = defending;
    return garrisonArms(sim.world, ctxOf(sim, sim.tick), SEAT, AI_PROFILES.hard).surplus();
  }

  it('spares only the men past them, and every bachelor against a raid', () => {
    expect(surplus(WORKING_MEN_MIN, ['outmatched'])).toBe(0);
    expect(surplus(WORKING_MEN_MIN + 2, ['outmatched'])).toBe(2);
    expect(surplus(WORKING_MEN_MIN, ['underAttack'])).toBe(WORKING_MEN_MIN);
  });
});

describe('the draft and the empty towers', () => {
  /** Men enough that the ladder leaves a draft past the towers' archers. */
  const SPARE = 40;
  const TOWERS = 2;

  /** The counter wants of a seat holding `arms` swords and bows each, a barracks and `towers` standing
   *  empty towers. */
  function wants(
    towers: number,
    arms = { swords: SPARE, bows: SPARE },
  ): { trainSword: number; trainBow: number } {
    const content = armedContent();
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(128, 32) });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HQ_TYPE, VIKING),
      x: HQ_X,
      y: HQ_Y,
      owner: SEAT,
      initialGoods: [
        { good: SWORD, amount: arms.swords },
        { good: BOW, amount: arms.bows },
      ],
    });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BARRACKS_TYPE, VIKING),
      ...BARRACKS_AT,
      owner: SEAT,
    });
    for (let i = 0; i < towers; i++) {
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, TOWER_TYPE, VIKING),
        x: 60 + 8 * i,
        y: 8,
        owner: SEAT,
      });
    }
    spawnMen(sim, SPARE, CIVILIST);
    makeAiSeat(sim, SEAT);
    sim.step();
    const out = { trainSword: 0, trainBow: 0 };
    for (const c of collectModule.run(sim.world, { ...ctxOf(sim, sim.tick), content }, SEAT)) {
      if (c.kind === 'setAssistantCounter' && (c.counter === 'trainSword' || c.counter === 'trainBow')) {
        out[c.counter] = c.value;
      }
    }
    return out;
  }

  it('gives each empty tower its first archer, then splits the rest as before', () => {
    const open = wants(0);
    const drafted = open.trainSword + open.trainBow;
    expect(drafted).toBeGreaterThan(TOWERS);
    const rest = drafted - TOWERS;
    expect(wants(TOWERS)).toEqual({
      trainSword: Math.ceil(rest / 2),
      trainBow: TOWERS + Math.floor(rest / 2),
    });
  });
});
