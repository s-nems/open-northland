import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  noteSettlerProgress,
  Owner,
  Settler,
  SettlerProgress,
  setMapPermission,
  setSettlerJob,
  technologyDiscovered,
} from '../../../src/components/index.js';
import { exportSaveGame, restoreSimulation, Simulation } from '../../../src/index.js';
import { technologySystem } from '../../../src/systems/progression/discoveries.js';
import {
  buildingEnabled,
  FIGHT_EXPERIENCE_FULL,
  FIGHT_EXPERIENCE_TYPE,
  fightUnitsOfPoints,
  goodEnabled,
  grantWorkExperience,
  jobEnabled,
  rawXpForRepeats,
  startingExperience,
} from '../../../src/systems/progression/index.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { settlerAt } from '../../fixtures/settler.js';

const PLAYER = 0;
const RIVAL = 1;
const TRIBE = 1;
const WOODCUTTER = 1;
const CARPENTER = 2;
const PLANK = 2;
const SMITHY = 4;
/** The fixture's wood good, whose extraction feeds the wood track. */
const WOOD = 1;
const WOOD_TRACK = 1;
/** A newborn's life stage, a job row the tribe's tech tree never gates. */
const BABY_MALE = 90;
/** The fixture hero, whom a map's starting experience never reaches. */
const HERO = 45;

function setup(
  houseRequirements: { readonly jobs: readonly number[]; readonly goods: readonly number[] } = {
    jobs: [WOODCUTTER, CARPENTER],
    goods: [PLANK],
  },
) {
  const base = testContent();
  const content = parseContentSet(
    withLooks({
      ...base,
      jobs: [...base.jobs, { typeId: BABY_MALE, id: 'baby_male' }],
      tribes: base.tribes.map((t) =>
        t.typeId !== TRIBE
          ? t
          : {
              ...t,
              technology: { houses: [{ house: SMITHY, ...houseRequirements }] },
              jobRequirements: [
                {
                  requirement: 'need',
                  target: 'job',
                  targetId: CARPENTER,
                  amount: 3,
                  experienceTypes: [WOOD_TRACK],
                },
              ],
              jobEnables: [
                { jobType: WOODCUTTER, kind: 'job', targetId: CARPENTER },
                { jobType: CARPENTER, kind: 'good', targetId: PLANK },
              ],
            },
      ),
    }),
  );
  const sim = new Simulation({ seed: 5, content });
  const worker = settlerAt(sim, { tribe: TRIBE, jobType: WOODCUTTER });
  sim.world.add(worker, Owner, { player: PLAYER });
  return { sim, worker, ctx: ctxOf(sim) };
}

describe('player technology discoveries', () => {
  it('does not discover an authored current profession before that worker qualifies for it', () => {
    const { sim, worker, ctx } = setup({ jobs: [CARPENTER], goods: [] });
    setSettlerJob(sim.world, worker, CARPENTER);

    technologySystem(sim.world, ctx);
    expect(jobEnabled(sim.world, ctx, PLAYER, TRIBE, CARPENTER)).toBe(false);
    expect(buildingEnabled(sim.world, ctx, PLAYER, TRIBE, SMITHY)).toBe(false);

    const track = sim.content.jobExperience.find((candidate) => candidate.typeId === WOOD_TRACK);
    sim.world.mut(worker, SettlerProgress).experience.set(WOOD_TRACK, rawXpForRepeats(track, 3));
    noteSettlerProgress(sim.world, worker);
    technologySystem(sim.world, ctx);
    expect(jobEnabled(sim.world, ctx, PLAYER, TRIBE, CARPENTER)).toBe(true);
    expect(buildingEnabled(sim.world, ctx, PLAYER, TRIBE, SMITHY)).toBe(true);
  });

  it("opens a trade at setup from a map's starting experience on the worker its edge reads", () => {
    const { sim, ctx } = setup({ jobs: [CARPENTER], goods: [] });
    const experience = startingExperience(sim.content, WOODCUTTER, [{ track: WOOD_TRACK, amount: 3 }]);
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: WOODCUTTER,
      x: 2,
      y: 2,
      tribe: TRIBE,
      owner: PLAYER,
      experience,
    });
    sim.step();
    expect(jobEnabled(sim.world, ctx, PLAYER, TRIBE, CARPENTER)).toBe(true);
    expect(buildingEnabled(sim.world, ctx, PLAYER, TRIBE, SMITHY)).toBe(true);
  });

  it("reads a map's starting experience in requirement units, summed per track and never for a hero", () => {
    const { sim } = setup();
    const track = sim.content.jobExperience.find((candidate) => candidate.typeId === WOOD_TRACK);
    const lines = [
      { track: WOOD_TRACK, amount: 2 },
      { track: WOOD_TRACK, amount: 1 },
    ];
    expect(startingExperience(sim.content, WOODCUTTER, lines)).toEqual([
      [WOOD_TRACK, rawXpForRepeats(track, 3)],
    ]);
    expect(startingExperience(sim.content, HERO, lines)).toEqual([]);
  });

  it("counts a map's fight lines in points of the personal counter, summed and capped at full", () => {
    const { sim } = setup();
    const FIRST_POINTS = 30;
    const MORE_POINTS = 150;
    const lines = [{ track: FIGHT_EXPERIENCE_TYPE.PERSONAL, amount: FIRST_POINTS }];
    expect(startingExperience(sim.content, WOODCUTTER, lines)).toEqual([
      [FIGHT_EXPERIENCE_TYPE.PERSONAL, fightUnitsOfPoints(FIRST_POINTS)],
    ]);
    const capped = [...lines, { track: FIGHT_EXPERIENCE_TYPE.PERSONAL, amount: MORE_POINTS }];
    expect(startingExperience(sim.content, WOODCUTTER, capped)).toEqual([
      [FIGHT_EXPERIENCE_TYPE.PERSONAL, fightUnitsOfPoints(FIGHT_EXPERIENCE_FULL)],
    ]);
  });

  it('work discovers a profession and its basic product, opening a house before that profession is staffed', () => {
    const { sim, worker, ctx } = setup();
    technologySystem(sim.world, ctx);
    expect(buildingEnabled(sim.world, ctx, PLAYER, TRIBE, SMITHY)).toBe(false);
    grantWorkExperience(sim.world, ctx, worker, WOOD, 2);
    technologySystem(sim.world, ctx);
    expect(jobEnabled(sim.world, ctx, PLAYER, TRIBE, CARPENTER)).toBe(false);
    grantWorkExperience(sim.world, ctx, worker, WOOD, 1);
    technologySystem(sim.world, ctx);
    expect(sim.world.get(worker, Settler).jobType).toBe(WOODCUTTER);
    expect(jobEnabled(sim.world, ctx, PLAYER, TRIBE, CARPENTER)).toBe(true);
    expect(goodEnabled(sim.world, ctx, PLAYER, TRIBE, PLANK)).toBe(true);
    expect(buildingEnabled(sim.world, ctx, PLAYER, TRIBE, SMITHY)).toBe(true);
    expect(buildingEnabled(sim.world, ctx, RIVAL, TRIBE, SMITHY)).toBe(false);
  });

  it('attributes every discovery notification to the worker who earned it', () => {
    const { sim, worker } = setup();
    const ctx = { ...ctxOf(sim), tick: 2 };
    technologySystem(sim.world, ctx);
    sim.events.clear();

    grantWorkExperience(sim.world, ctx, worker, WOOD, 3);
    technologySystem(sim.world, ctx);

    expect(sim.events.current().filter((event) => event.kind === 'technologyDiscovered')).toEqual([
      {
        kind: 'technologyDiscovered',
        entity: worker,
        player: PLAYER,
        tribe: TRIBE,
        technology: 'job',
        typeId: CARPENTER,
      },
      {
        kind: 'technologyDiscovered',
        entity: worker,
        player: PLAYER,
        tribe: TRIBE,
        technology: 'good',
        typeId: PLANK,
      },
      {
        kind: 'technologyDiscovered',
        entity: worker,
        player: PLAYER,
        tribe: TRIBE,
        technology: 'house',
        typeId: SMITHY,
      },
    ]);
  });

  it('attributes a house cascade to the qualifying worker when another settler also discovers in the tick', () => {
    const { sim, worker } = setup();
    const ctx = { ...ctxOf(sim), tick: 2 };
    technologySystem(sim.world, ctx);
    sim.events.clear();
    const other = settlerAt(sim, { tribe: TRIBE, jobType: 3 });
    sim.world.add(other, Owner, { player: PLAYER });

    grantWorkExperience(sim.world, ctx, worker, WOOD, 3);
    technologySystem(sim.world, ctx);

    expect(
      sim.events
        .current()
        .filter((event) => event.kind === 'technologyDiscovered' && event.technology === 'house'),
    ).toEqual([
      {
        kind: 'technologyDiscovered',
        entity: worker,
        player: PLAYER,
        tribe: TRIBE,
        technology: 'house',
        typeId: SMITHY,
      },
    ]);
  });

  it('attributes a permission-gated house to a qualified worker when permission arrives', () => {
    const { sim, worker } = setup();
    const ctx = { ...ctxOf(sim), tick: 2 };
    setMapPermission(sim.world, {
      player: PLAYER,
      tribe: TRIBE,
      kind: 'house',
      typeId: SMITHY,
      allowed: false,
    });
    technologySystem(sim.world, ctx);
    grantWorkExperience(sim.world, ctx, worker, WOOD, 3);
    technologySystem(sim.world, ctx);
    sim.events.clear();

    setMapPermission(sim.world, {
      player: PLAYER,
      tribe: TRIBE,
      kind: 'house',
      typeId: SMITHY,
      allowed: true,
    });
    technologySystem(sim.world, ctx);

    expect(sim.events.current().filter((event) => event.kind === 'technologyDiscovered')).toEqual([
      {
        kind: 'technologyDiscovered',
        entity: worker,
        player: PLAYER,
        tribe: TRIBE,
        technology: 'house',
        typeId: SMITHY,
      },
    ]);
  });

  it('records no job the tech tree leaves open, such as a newborn or a gatherer', () => {
    const { sim, worker } = setup();
    const ctx = { ...ctxOf(sim), tick: 2 };
    technologySystem(sim.world, ctx);
    const baby = settlerAt(sim, { tribe: TRIBE, jobType: BABY_MALE });
    sim.world.add(baby, Owner, { player: PLAYER });
    sim.events.clear();

    technologySystem(sim.world, ctx);

    expect(sim.events.current().filter((event) => event.kind === 'technologyDiscovered')).toEqual([]);
    expect(technologyDiscovered(sim.world, PLAYER, TRIBE, 'job', BABY_MALE)).toBe(false);
    expect(technologyDiscovered(sim.world, PLAYER, TRIBE, 'job', WOODCUTTER)).toBe(false);
    expect(jobEnabled(sim.world, ctx, PLAYER, TRIBE, BABY_MALE)).toBe(true);

    // A gated trade still is news: the worker's experience opens the carpenter.
    grantWorkExperience(sim.world, ctx, worker, WOOD, 3);
    technologySystem(sim.world, ctx);
    expect(technologyDiscovered(sim.world, PLAYER, TRIBE, 'job', CARPENTER)).toBe(true);
  });

  it('discoveries survive retraining, death and save restoration', () => {
    const { sim, worker, ctx } = setup();
    grantWorkExperience(sim.world, ctx, worker, WOOD, 3);
    technologySystem(sim.world, ctx);
    setSettlerJob(sim.world, worker, null);
    technologySystem(sim.world, ctx);
    sim.world.destroy(worker);
    expect(buildingEnabled(sim.world, ctx, PLAYER, TRIBE, SMITHY)).toBe(true);
    const restored = restoreSimulation(exportSaveGame(sim), { content: sim.content });
    expect(buildingEnabled(restored.world, ctxOf(restored), PLAYER, TRIBE, SMITHY)).toBe(true);
  });
});
