import type { ContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  noteSettlerProgress,
  Settler,
  SettlerProgress,
  setSettlerJob,
} from '../../../../src/components/index.js';
import type { PlayerCommand } from '../../../../src/core/commands/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { Promotions } from '../../../../src/systems/computer-player/technology/promotion.js';
import { placing } from '../../../fixtures/buildings.js';
import {
  aiSim,
  BAKER,
  CIVILIST,
  collectModule,
  ctxOf,
  entityOfBuilding,
  FARM_TYPE,
  FARMER,
  FARMER_TRACK,
  HQ_X,
  HQ_Y,
  MILL_TYPE,
  MILLER,
  MILLER_GATE_XP,
  placeHq,
  SEAT,
  spawnMen,
  technologyContent,
  VIKING,
} from '../support.js';

/** The miller's own track in {@link bakerContent}; one repeat is one point. */
const MILLER_TRACK = 46;
const BAKER_GATE_REPEATS = 10;

/** {@link technologyContent} with the baker's trade earned at the mill. */
function bakerContent(): ContentSet {
  const base = technologyContent();
  return {
    ...base,
    jobExperience: [
      ...base.jobExperience,
      {
        typeId: MILLER_TRACK,
        id: 'miller_general',
        jobType: MILLER,
        goodTypes: [],
        experienceFactor: 1,
        baseRepeatCounter: 0,
      },
    ],
    tribes: base.tribes.map((t) =>
      t.typeId !== VIKING
        ? t
        : {
            ...t,
            jobEnables: [...t.jobEnables, { jobType: MILLER, kind: 'job', targetId: BAKER }],
            jobRequirements: [
              ...t.jobRequirements,
              {
                requirement: 'need',
                target: 'job',
                targetId: BAKER,
                amount: BAKER_GATE_REPEATS,
                experienceTypes: [MILLER_TRACK],
              },
            ],
          },
    ),
  };
}

/** A seat with a standing farm and mill, its farm worked by one farmer holding `farmerXp` on his track. */
function seat(
  farmerXp: number,
  content = technologyContent(),
): { sim: Simulation; farmer: Entity; run: () => PlayerCommand[] } {
  const sim = aiSim(1, content);
  placeHq(sim);
  // Forced: the mill stands before anyone discovered the miller its tier asks for.
  for (const [buildingType, dx] of [
    [FARM_TYPE, 8],
    [MILL_TYPE, -8],
  ] as const)
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, buildingType, VIKING),
      x: HQ_X + dx,
      y: HQ_Y + 6,
      owner: SEAT,
      force: true,
    });
  spawnMen(sim, 12);
  sim.step();
  const farmer = [...sim.world.query(Settler)].find((e) => sim.world.get(e, Settler).jobType === CIVILIST);
  if (farmer === undefined) throw new Error('setup: no spawned man');
  sim.enqueueSetup({
    kind: 'assignWorker',
    entity: farmer,
    building: entityOfBuilding(sim, FARM_TYPE),
    jobPriority: [FARMER],
  });
  sim.step();
  sim.world.mut(farmer, SettlerProgress).experience.set(FARMER_TRACK, farmerXp);
  noteSettlerProgress(sim.world, farmer);
  sim.step();
  const run = (): PlayerCommand[] => [...collectModule.run(sim.world, { ...ctxOf(sim), content }, SEAT)];
  return { sim, farmer, run };
}

const posts = (commands: readonly PlayerCommand[], building: Entity, job: number): PlayerCommand[] =>
  commands.filter((c) => c.kind === 'assignWorker' && c.building === building && c.jobPriority[0] === job);

describe('technology promotion', () => {
  it('promotes the qualified farmer to the mill and refills his farm post with a fresh man', () => {
    const { sim, farmer, run } = seat(MILLER_GATE_XP);
    const mill = entityOfBuilding(sim, MILL_TYPE);
    const farm = entityOfBuilding(sim, FARM_TYPE);
    const first = run();
    expect(posts(first, mill, MILLER)).toEqual([
      { kind: 'assignWorker', entity: farmer, building: mill, jobPriority: [MILLER] },
    ]);
    for (const c of first) sim.enqueueSetup(c);
    sim.step();
    expect(sim.world.get(farmer, Settler).jobType).toBe(MILLER);
    const refill = posts(run(), farm, FARMER);
    expect(refill.length).toBeGreaterThan(0);
    expect(refill.some((c) => c.kind === 'assignWorker' && c.entity === farmer)).toBe(false);
  });

  it.each([
    ['keeps a given miller at the mill while the seat has yet to discover his trade', 0, false],
    ['moves the miller on to the bakery once a farmer earned his trade', MILLER_GATE_XP, true],
  ])('%s', (_, farmerXp, moves) => {
    const content = bakerContent();
    const { sim, farmer } = seat(farmerXp, content);
    const miller = [...sim.world.query(Settler)].find((e) => e !== farmer);
    if (miller === undefined) throw new Error('setup: no second man');
    setSettlerJob(sim.world, miller, MILLER);
    sim.world.mut(miller, SettlerProgress).experience.set(MILLER_TRACK, BAKER_GATE_REPEATS);
    noteSettlerProgress(sim.world, miller);
    sim.step();
    const promotions = new Promotions(sim.world, { ...ctxOf(sim), content }, SEAT, new Set());
    expect(promotions.take(BAKER)).toBe(moves ? miller : null);
  });
});
