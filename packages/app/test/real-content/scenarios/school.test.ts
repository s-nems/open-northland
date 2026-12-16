import { VIKING } from '@open-northland/content/catalog/buildings';
import { JOB_CIVILIST } from '@open-northland/content/catalog/jobs';
import { TERRAIN_OPEN } from '@open-northland/content/catalog/terrain';
import { components, halfCellMapFromCells, Simulation, systems } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { expect, it } from 'vitest';
import { placing } from '../../../../sim/test/fixtures/buildings.js';
import { schoolGroups } from '../../../src/view/unit-controls/panels/school-dialog.js';
import { hasRealIr, loadContentUnderTest } from '../helpers.js';

/** The viking `trainforjob` joiner row, the `trainforgood` ship row and the civilian exercise clip. */
const JOINER_POINTS = 10;
const SHIP_POINTS = 30;
const EXERCISE_CLIP_TICKS = 28;

it.skipIf(!hasRealIr())(
  'a worker walks into a real school and learns an already discovered civilian trade',
  async () => {
    const { merge } = await loadContentUnderTest();
    const content = merge.content;
    const school = content.buildings.find((b) => b.kind === 'training' && b.workers.length === 0);
    const carpenter = content.jobs.find((j) => j.id === 'joiner');
    const collector = content.jobs.find((j) => j.id === 'collector');
    if (school === undefined || carpenter === undefined || collector === undefined)
      throw new Error('missing school catalog');
    // A trade is discovered for the player by a worker who qualifies for it, so the resident joiner
    // spawns with the XP its viking `needforjob` row asks for; a fresh joiner would discover nothing.
    const joinerNeed = content.tribes
      .find((t) => t.typeId === VIKING)
      ?.jobRequirements.find(
        (r) => r.requirement === 'need' && r.target === 'job' && r.targetId === carpenter.typeId,
      );
    if (joinerNeed === undefined) throw new Error('real content no longer gates the joiner');
    const qualifyingExperience = joinerNeed.experienceTypes.map(
      (trackId) =>
        [
          trackId,
          systems.rawXpForRepeats(
            content.jobExperience.find((t) => t.typeId === trackId),
            joinerNeed.amount,
          ),
        ] as const,
    );
    const size = 24;
    const sim = new Simulation({
      seed: 5,
      content,
      map: halfCellMapFromCells({
        width: size,
        height: size,
        typeIds: new Array(size * size).fill(TERRAIN_OPEN),
      }),
    });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, school.typeId, VIKING),
      x: 20,
      y: 20,
      owner: HUMAN_PLAYER,
      force: true,
    });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: collector.typeId,
      x: 20,
      y: 28,
      tribe: VIKING,
      owner: HUMAN_PLAYER,
    });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: carpenter.typeId,
      x: 30,
      y: 28,
      tribe: VIKING,
      owner: HUMAN_PLAYER,
      experience: qualifyingExperience,
    });
    sim.step();
    const house = [...sim.world.query(components.Building)][0];
    const pupil = [...sim.world.query(components.Settler)].find(
      (e) => sim.world.get(e, components.Settler).jobType === collector.typeId,
    );
    if (house === undefined || pupil === undefined) throw new Error('setup failed');
    sim.enqueueSetup({ kind: 'learn', entity: pupil, house, target: 'job', typeId: carpenter.typeId });
    sim.run(1000);
    expect(sim.world.get(pupil, components.Settler).jobType).toBe(carpenter.typeId);
    expect(sim.world.get(pupil, components.SettlerProgress).learned?.job).toContain(carpenter.typeId);
    expect(sim.checkInvariants()).toEqual([]);
  },
  30_000,
);

it.skipIf(!hasRealIr())(
  'a school teaches discovered iron, gold and advanced smithing methods',
  async () => {
    const { merge } = await loadContentUnderTest();
    const content = merge.content;
    const tribe = content.tribes.find((row) => row.id === 'viking');
    const schoolType = content.buildings.find((row) => row.kind === 'training' && row.workers.length === 0);
    const collector = content.jobs.find((row) => row.id === 'collector');
    const smith = content.jobs.find((row) => row.id === 'smith');
    const civilian = content.jobs.find((row) => row.id === 'civilian');
    if (civilian === undefined) throw new Error('missing civilian');
    const goods = ['iron', 'gold', 'armor_plate'].map((id) => content.goods.find((row) => row.id === id));
    if (
      tribe === undefined ||
      schoolType === undefined ||
      collector === undefined ||
      smith === undefined ||
      goods.some((good) => good === undefined)
    )
      throw new Error('missing school course content');
    const map = halfCellMapFromCells({
      width: 24,
      height: 24,
      typeIds: new Array(24 * 24).fill(TERRAIN_OPEN),
    });
    const sim = new Simulation({ seed: 8, content, map });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, schoolType.typeId, tribe.typeId),
      x: 20,
      y: 20,
      owner: HUMAN_PLAYER,
      force: true,
    });
    for (const [index, jobType] of [civilian.typeId, civilian.typeId, civilian.typeId].entries())
      sim.enqueueSetup({
        kind: 'spawnSettler',
        jobType,
        x: 20 + index * 2,
        y: 28,
        tribe: tribe.typeId,
        owner: HUMAN_PLAYER,
      });
    sim.step();
    const house = [...sim.world.query(components.Building)][0];
    const pupils = [...sim.world.query(components.Settler)];
    if (house === undefined || pupils.length !== 3) throw new Error('school setup failed');
    for (const [index, good] of goods.entries()) {
      const pupil = pupils[index];
      if (good === undefined || pupil === undefined) throw new Error('missing course pupil');
      components.discoverTechnology(sim.world, HUMAN_PLAYER, tribe.typeId, 'good', good.typeId);
      sim.enqueueSetup({
        kind: 'learn',
        entity: pupil,
        house,
        target: 'good',
        typeId: good.typeId,
      });
    }
    sim.run(1000);
    for (const [index, good] of goods.entries()) {
      const pupil = pupils[index];
      if (good === undefined || pupil === undefined) throw new Error('missing course pupil');
      expect(sim.world.get(pupil, components.SettlerProgress).learned?.good).toEqual([good.typeId]);
      const expectedJob = index === 2 ? smith.typeId : collector.typeId;
      expect(sim.world.get(pupil, components.Settler).jobType).toBe(expectedJob);
      expect(sim.world.get(pupil, components.SettlerProgress).learned?.job).toContain(expectedJob);
      expect(sim.canChooseJob(pupil, expectedJob)).toBe(true);
    }
    expect(sim.checkInvariants()).toEqual([]);
  },
  30_000,
);

it.skipIf(!hasRealIr())(
  'offers a taught trade with every good it makes, at the summed lesson cost',
  async () => {
    const { merge } = await loadContentUnderTest();
    const content = merge.content;
    const goodId = (typeId: number) => content.goods.find((g) => g.typeId === typeId)?.id;
    const joiner = content.jobs.find((j) => j.id === 'joiner');
    if (joiner === undefined) throw new Error('missing joiner');
    const group = schoolGroups(content, VIKING).find((row) => row.jobType === joiner.typeId);
    const methods = group?.courses.filter((course) => course.target === 'good').map((c) => goodId(c.typeId));
    expect(methods).toEqual(expect.arrayContaining(['tool_wooden', 'tool_iron', 'ship_small']));

    const points = (good: string) =>
      systems.schoolCoursePoints(
        content,
        VIKING,
        'good',
        content.goods.find((g) => g.id === good)?.typeId ?? -1,
        null,
      );
    expect(points('tool_wooden')).toBe(JOINER_POINTS);
    expect(points('ship_small')).toBe(JOINER_POINTS + SHIP_POINTS);
    const pupil = systems.playedIdentity(VIKING, JOB_CIVILIST);
    expect(systems.schoolLessonTicks(content, pupil, JOINER_POINTS)).toBe(
      (JOINER_POINTS + 1) * EXERCISE_CLIP_TICKS,
    );
  },
);
