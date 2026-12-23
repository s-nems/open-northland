import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Carrying,
  JobAssignment,
  removeCurrentAtomic,
  SettlerProgress,
} from '../../../../src/components/index.js';
import type { Command } from '../../../../src/core/commands/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { ownedSettlers } from '../../../../src/systems/ai-shared/seat-roster.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import {
  aiSim,
  BUILDER,
  COLLECTOR,
  collectModule,
  completeSites,
  ctxOf,
  entityOfBuilding,
  placeHq,
  SEAT,
  spawnMen,
  VIKING,
  WOOD,
} from '../support.js';

/** The mason trade on its real job id, and a two-seat mason hut on a free fixture building id. */
const MASON = 12;
const MASON_HUT_TYPE = 18;
const MASON_HUT_SPOT = { x: 40, y: 16 };
/** The real content's track ids: builder general, collector wood, mason general. */
const BUILDER_XP_TRACK = 1;
const WOOD_XP_TRACK = 3;
const MASON_XP_TRACK = 25;
/** The base data's track factors: 100 per repeat for most trades, 5 for the builder. */
const XP_FACTOR = 100;
const BUILDER_XP_FACTOR = 5;
/** Repeats that mark a man who has plainly worked the trade. */
const VETERAN_REPEATS = 10;
const VETERAN_XP = VETERAN_REPEATS * XP_FACTOR;

/** The AI fixture plus a mason hut with two mason seats and the three tracks the cases rank by. */
function experienceContent(): ContentSet {
  const base = aiContent();
  return parseContentSet(
    withLooks({
      ...base,
      jobs: [...base.jobs, { typeId: MASON, id: 'mason' }],
      buildings: [
        ...base.buildings,
        {
          typeId: MASON_HUT_TYPE,
          id: 'work_mason_hut_00',
          kind: 'workplace' as const,
          workers: [{ jobType: MASON, count: 2 }],
          construction: [{ goodType: WOOD, amount: 2 }],
        },
      ],
      jobExperience: [
        ...base.jobExperience,
        {
          typeId: BUILDER_XP_TRACK,
          id: 'builder_general',
          jobType: BUILDER,
          goodTypes: [],
          experienceFactor: BUILDER_XP_FACTOR,
        },
        {
          typeId: WOOD_XP_TRACK,
          id: 'collector_wood',
          jobType: COLLECTOR,
          goodTypes: [WOOD],
          experienceFactor: XP_FACTOR,
        },
        {
          typeId: MASON_XP_TRACK,
          id: 'mason_general',
          jobType: MASON,
          goodTypes: [],
          experienceFactor: XP_FACTOR,
        },
      ],
    }),
  );
}

interface Seat {
  readonly sim: Simulation;
  readonly content: ContentSet;
  /** The seat's men in ascending id order. */
  readonly men: readonly Entity[];
  decide(): Command[];
  apply(commands: readonly Command[]): void;
}

/** A seat with its HQ, `men` men of `job` and, when `withHut`, a built mason hut. */
function seatWith(men: number, withHut: boolean, job = BUILDER): Seat {
  const content = experienceContent();
  const sim = aiSim(1, content);
  placeHq(sim);
  if (withHut) {
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, MASON_HUT_TYPE, VIKING),
      ...MASON_HUT_SPOT,
      owner: SEAT,
    });
  }
  spawnMen(sim, men, job);
  sim.step();
  completeSites(sim);
  return {
    sim,
    content,
    men: [...ownedSettlers(sim.world, SEAT)],
    decide: () => [...collectModule.run(sim.world, { ...ctxOf(sim), content }, SEAT)],
    apply(commands) {
      for (const c of commands) sim.enqueueSetup(c);
      sim.step();
    },
  };
}

function grant(seat: Seat, e: Entity, track: number, xp: number): void {
  seat.sim.world.mut(e, SettlerProgress).experience.set(track, xp);
}

function manAt(seat: Seat, index: number): Entity {
  const e = seat.men[index];
  if (e === undefined) throw new Error(`setup: man ${index} missing`);
  return e;
}

/** Keeping the same men on their trades: experience speeds their work, so the allocator hires the veteran,
 *  keeps him when it cuts a crew, and builds its reserve from the men with the least to lose. */
describe('workforce module - experience retention', () => {
  it('posts the veteran mason over a green man ahead of him in the pool', () => {
    // Four builders: the scout takes the first spare in pool order, then the hut's one minimum post.
    const seat = seatWith(4, true);
    const veteran = manAt(seat, 3);
    grant(seat, veteran, MASON_XP_TRACK, VETERAN_XP);
    const hut = entityOfBuilding(seat.sim, MASON_HUT_TYPE);
    const hires = seat.decide().filter((c) => c.kind === 'assignWorker' && c.building === hut);
    expect(hires).toEqual([{ kind: 'assignWorker', entity: veteran, building: hut, jobPriority: [MASON] }]);
  });

  it('hands back the green mason and keeps the veteran when the hut cuts its crew', () => {
    const seat = seatWith(4, true);
    const hut = entityOfBuilding(seat.sim, MASON_HUT_TYPE);
    const green = manAt(seat, 2);
    const veteran = manAt(seat, 3);
    seat.apply(
      [green, veteran].map((entity) => ({
        kind: 'assignWorker' as const,
        entity,
        building: hut,
        jobPriority: [MASON],
      })),
    );
    grant(seat, veteran, MASON_XP_TRACK, VETERAN_XP);
    for (const e of [green, veteran]) {
      expect(seat.sim.world.get(e, JobAssignment).workplace).toBe(hut);
      removeCurrentAtomic(seat.sim.world, e);
      if (seat.sim.world.has(e, Carrying)) seat.sim.world.remove(e, Carrying);
    }
    // The hut's plan keeps one mason: the veteran, though the green man has the lower id.
    const released = seat
      .decide()
      .filter((c) => c.kind === 'setJob' && (c.entity === green || c.entity === veteran));
    expect(released).toEqual([{ kind: 'setJob', entity: green, jobType: BUILDER }]);
  });
});
