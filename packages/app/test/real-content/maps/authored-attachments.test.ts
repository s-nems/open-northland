import { components, type Entity, systems } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { runAuthoredMap } from '@open-northland/world/game/world/index';
import { describe, expect, it } from 'vitest';
import { hasRealIr, loadContentUnderTest, uniformMap } from '../helpers.js';

const { Building, JobAssignment, ProductionCounters, productionCountOf, Residence, Settler } = components;

const MAP_CELLS = 40;
/** Real house types of the viking set and `[jobtype]` slugs - the names a lowered map holds. */
const HOME = 'home_level_00';
const SMITHY = 'work_smithy_00';
const TOWER = 'tower_00';
/** A workshop whose armorer makes the short bow first and the long one only when told to. */
const ARMORY = 'work_armory_01';
const ARMORER = 'armorer';
const LONG_BOW = 'bow_long';
const SMITH = 'smith';
/** The short-bow class, and the soldier and bow a tower posts and a map places to play it. */
const ARCHER = 'soldier_bow_short';
const SOLDIER = 'soldier_unarmed';
const SHORT_BOW = 'bow_short';
const VIKING = 'viking';

type Merged = Awaited<ReturnType<typeof loadContentUnderTest>>['merge'];

function joinRows(merge: Merged) {
  return {
    // A bob without an EditName carries no join key, so it cannot name an authored `sethouse`.
    buildingBobs: merge.content.buildingBobs.flatMap((b) =>
      b.editName === undefined
        ? []
        : [{ editName: b.editName, level: b.level, typeId: b.typeId, tribeId: b.tribeId }],
    ),
    buildings: merge.content.buildings.map((b) => ({ typeId: b.typeId, id: b.id, kind: b.kind })),
    buildingSets: merge.content.buildingSets,
    buildingLooks: merge.content.buildingLooks,
    jobs: merge.content.jobs.map((j) => ({ typeId: j.typeId, id: j.id, name: j.id })),
    tribes: merge.content.tribes.map((t) => ({ typeId: t.typeId, id: t.id })),
    goods: merge.content.goods.map((g) => ({ typeId: g.typeId, id: g.id, name: g.id })),
  };
}

function jobTypeOf(merge: Merged, id: string): number {
  const job = merge.content.jobs.find((j) => j.id === id);
  if (job === undefined) throw new Error(`the real content has no \`${id}\` job`);
  return job.typeId;
}

/** A building of the viking set at its look's first stage, as a lowered map holds one. */
function house(houseType: string, at: { readonly hx: number; readonly hy: number }) {
  return { houseType, set: VIKING, stage: 0, player: HUMAN_PLAYER, ...at };
}

/** The number of posts the house type `id` offers a `jobType` holding the weapon good `weapon`. */
function slotCount(merge: Merged, id: string, jobType: number, weapon: string): number {
  const type = merge.content.buildings.find((b) => b.id === id);
  const weaponGood = merge.content.goods.find((g) => g.id === weapon)?.typeId;
  const slot = type?.workers.find((w) => w.jobType === jobType && w.weaponGood === weaponGood);
  if (slot === undefined) throw new Error(`the real \`${id}\` offers no job ${jobType} with ${weapon}`);
  return slot.count;
}

/**
 * A decoded map authors a settler's home and workplace as `attachtohouse` rows in its `sethuman` block.
 * This covers the half after the decoder - the anchor join and the `spawnSettler` command - over the real
 * building kinds and worker slots, so a rescoped kind or a renamed worker job surfaces here instead of
 * silently returning every imported settler to homeless and unposted.
 */
describe.runIf(hasRealIr())('authored decoded-map settlers - the attachtohouse targets', () => {
  it("attaches in each row's role, and a role the building cannot take attaches nothing", async () => {
    const { merge } = await loadContentUnderTest();
    // A home of its own per settler and a smithy per smith: the first home level holds one family and
    // the first smithy one smith, so shared targets would refuse on capacity and hide what is being tested.
    const homeA = { hx: 8, hy: 8 };
    const homeB = { hx: 20, hy: 8 };
    const smithyA = { hx: 30, hy: 30 };
    const smithyB = { hx: 34, hy: 34 };
    const entities = {
      buildings: [house(HOME, homeA), house(HOME, homeB), house(SMITHY, smithyA), house(SMITHY, smithyB)],
      humans: [
        // The corpus pair: role 1 the home, role 2 the workplace.
        {
          role: SMITH,
          tribe: VIKING,
          player: HUMAN_PLAYER,
          hx: 10,
          hy: 10,
          attach: [
            { ...homeA, role: 1 },
            { ...smithyA, role: 2 },
          ],
        },
        // A work role on a home and a home role on a smithy attach nothing.
        { role: SMITH, tribe: VIKING, player: HUMAN_PLAYER, hx: 12, hy: 12, attach: [{ ...homeB, role: 2 }] },
        {
          role: SMITH,
          tribe: VIKING,
          player: HUMAN_PLAYER,
          hx: 14,
          hy: 14,
          attach: [{ ...smithyB, role: 1 }],
        },
        { role: SMITH, tribe: VIKING, player: HUMAN_PLAYER, hx: 16, hy: 16 }, // nothing authored
      ],
      animals: [],
    };
    const sim = runAuthoredMap(7, 1, uniformMap(MAP_CELLS), entities, joinRows(merge), {
      content: merge.content,
    });
    expect(sim).not.toBeNull();
    if (sim === null) return;

    // Every house and smith resolved - a dropped join would pass the rest vacuously.
    const buildings = [...sim.world.query(Building)];
    expect(buildings).toHaveLength(4);
    const settlers = [...sim.world.query(Settler)];
    expect(settlers).toHaveLength(4);
    type Four = [Entity, Entity, Entity, Entity]; // the two length assertions above are the proof
    const [houseA, , forgeA] = buildings as Four;
    const [pair, ...unattached] = settlers as Four;

    expect(sim.world.get(pair, Residence).home).toBe(houseA);
    expect(sim.world.get(pair, JobAssignment).workplace).toBe(forgeA);
    for (const settler of unattached) {
      expect(sim.world.has(settler, Residence)).toBe(false);
      expect(sim.world.has(settler, JobAssignment)).toBe(false);
    }
  });

  it('starts a posted armorer on the long bow its `setproducedgood` names, and only on that', async () => {
    const { merge } = await loadContentUnderTest();
    const at = { hx: 30, hy: 30 };
    const entities = {
      buildings: [house(ARMORY, at)],
      humans: [
        {
          role: ARMORER,
          tribe: VIKING,
          player: HUMAN_PLAYER,
          hx: 10,
          hy: 10,
          producedGood: LONG_BOW,
          attach: [{ ...at, role: 2 }],
        },
      ],
      animals: [],
    };
    const sim = runAuthoredMap(7, 1, uniformMap(MAP_CELLS), entities, joinRows(merge), {
      content: merge.content,
    });
    const armorer = [...(sim?.world.query(JobAssignment) ?? [])][0];
    if (sim === null || armorer === undefined) throw new Error('the armorer was not posted');
    const counters = sim.world.tryGet(armorer, ProductionCounters);
    const made = merge.content.buildings
      .find((b) => b.id === ARMORY)
      ?.produces.filter((good) => productionCountOf(counters, good) > 0);
    expect(made).toEqual(merge.content.goods.filter((g) => g.id === LONG_BOW).map((g) => g.typeId));
  });

  // 45 of the corpus's attachments post a bow soldier to a tower - the one class whose admission runs
  // through `garrisonPostOpenTo`, which admits a settler only in the fighter trade it already holds.
  it('mans a real tower with the archers a map attaches to it, up to its own slot count', async () => {
    const { merge } = await loadContentUnderTest();
    const archerJob = jobTypeOf(merge, ARCHER);
    const slots = slotCount(merge, TOWER, jobTypeOf(merge, SOLDIER), SHORT_BOW);
    const towerAt = { hx: 30, hy: 30 };
    const entities = {
      buildings: [house(TOWER, towerAt)],
      // One more archer than the tower has short-bow posts, so the cap is proven rather than assumed.
      humans: Array.from({ length: slots + 1 }, (_, i) => ({
        role: SOLDIER,
        equipment: { weapon: SHORT_BOW },
        tribe: VIKING,
        player: HUMAN_PLAYER,
        hx: 10 + i,
        hy: 10,
        attach: [{ ...towerAt, role: 2 }],
      })),
      animals: [],
    };

    const sim = runAuthoredMap(7, 1, uniformMap(MAP_CELLS), entities, joinRows(merge), {
      content: merge.content,
    });
    expect(sim).not.toBeNull();
    if (sim === null) return;

    const tower = [...sim.world.query(Building)][0];
    const settlers = [...sim.world.query(Settler)];
    expect(settlers).toHaveLength(slots + 1);
    const manned = settlers.filter((e) => sim.world.tryGet(e, JobAssignment)?.workplace === tower);
    expect(manned).toHaveLength(slots);
    // Manned in their own class, never downgraded into the tower's carrier posts.
    for (const e of settlers) expect(systems.playedJobOf(sim.world, sim.content, e)).toBe(archerJob);
  });
});
