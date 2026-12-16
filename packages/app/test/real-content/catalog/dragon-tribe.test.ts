import { existsSync } from 'node:fs';
import { ATTACK_ATOMIC } from '@open-northland/content/catalog/atomics';
import { MONSTER_TRIBE_DRAGON, NATURAL_WEAPON_TYPE } from '@open-northland/content/catalog/creatures';
import { JOB_HERO_SWORD, JOB_SOLDIER, JOB_SOLDIER_UNARMED } from '@open-northland/content/catalog/jobs';
import type { AuthoredJoinRows } from '@open-northland/data';
import { components, systems } from '@open-northland/sim';
import { resolveMissionScript } from '@open-northland/world/game/world/index';
import { describe, expect, it } from 'vitest';
import { hasRealIr, loadContentUnderTest, rawIrUnderTest } from '../helpers.js';
import { realLoweredScript, realMapPath, realMapScript, realMapWorld } from '../real-map-world.js';

const { Health, Settler, Stance } = components;

/** The trades and weapon types our data pack retires: the sabre and axe soldiers and the axe hero. */
const RETIRED_JOBS: readonly number[] = [36, 37, 38, 39, 46];
const RETIRED_WEAPON_TYPES: readonly number[] = [10, 11, 15];
const BARE_COLUMN = '0';
const MONSTER_COLUMN = '9';
const SPEAR_MAIN_TYPE = 2;
/** The dragon's natural weapon: the shipped Byzantine wooden spear row, its leather toughened and rounded to
 *  five, and its bare value in the monster column. */
const DRAGON_WEAPON = {
  mainType: SPEAR_MAIN_TYPE,
  weight: 1,
  minRange: 1,
  maxRange: 3,
  damage: { '0': 500, '1': 250, '2': 320, '3': 125, '4': 125, '6': 85, '7': 215, '8': 375, '9': 500 },
};
const DRAGON_SLUG = 'dragon';
/** The dragon's pool the pack gives it (`monsterHitpoints`). */
const DRAGON_HITPOINTS = 20000;
const DRAGON_ATTACK_TICKS = 59;
const DRAGON_BLOWS = 5;

/** The saga map whose tribute buys the dragons its source writes as Byzantine wooden spearmen, the 8th
 *  Wonder map that places them, and the community map that places nameless axe heroes. */
const TRIBUTE_MAP = 'saga-campaign_04_01';
const DRAGON_MAP = 'wonder-campaign_03_02';
const AXE_HERO_MAP = 'upadek_krola';

function mapHumans(mapId: string): readonly {
  readonly tribe: string;
  readonly role?: string | undefined;
  readonly hero?: string | undefined;
}[] {
  return realLoweredScript(mapId)?.entities.humans ?? [];
}

function settlersOf(sim: Awaited<ReturnType<typeof realMapWorld>>['sim']) {
  return [...sim.world.query(Settler)].map((e) => ({ e, ...sim.world.get(e, Settler) }));
}

describe.runIf(hasRealIr())('the dragon tribe and the retired trades in our data pack', () => {
  it('declares the dragon with its own body, its spear row and a 59-tick five-blow attack', async () => {
    const { merge } = await loadContentUnderTest();
    const { content } = merge;
    const dragon = content.tribes.find((tribe) => tribe.typeId === MONSTER_TRIBE_DRAGON);
    expect(dragon?.id).toBe(DRAGON_SLUG);
    expect(dragon?.kind).toBe('monster');
    expect(content.species.filter((row) => row.tribe === MONSTER_TRIBE_DRAGON)).toEqual([
      expect.objectContaining({
        id: DRAGON_SLUG,
        playedJob: JOB_SOLDIER_UNARMED,
        hitpoints: DRAGON_HITPOINTS,
      }),
    ]);
    expect(dragon?.permissions?.job).toEqual([JOB_SOLDIER]);

    const look = (
      rawIrUnderTest() as { jobGraphics: { tribe: number; job: number; body: string; heads: [] }[] }
    ).jobGraphics.find((row) => row.tribe === MONSTER_TRIBE_DRAGON && row.job === JOB_SOLDIER_UNARMED);
    expect(look?.body).toContain('cr_hum_body_72');
    expect(look?.heads).toEqual([]);

    const clipName = dragon?.atomicBindings.find(
      (b) => b.jobType === JOB_SOLDIER_UNARMED && b.atomicId === ATTACK_ATOMIC,
    )?.animation;
    const clip = content.atomicAnimations.find((a) => a.name === clipName);
    expect(clip?.length).toBe(DRAGON_ATTACK_TICKS);
    expect(clip?.events.filter((e) => e.type === systems.ATOMIC_EVENT_TYPE_ATTACK)).toHaveLength(
      DRAGON_BLOWS,
    );

    const rows = content.weapons.filter((w) => w.tribeType === MONSTER_TRIBE_DRAGON);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      typeId: NATURAL_WEAPON_TYPE,
      jobType: JOB_SOLDIER_UNARMED,
      ...DRAGON_WEAPON,
    });
  });

  it('drops the retired trades and weapons, and gives every weapon row its monster column', async () => {
    const { merge } = await loadContentUnderTest();
    const { content } = merge;
    expect(content.jobs.filter((job) => RETIRED_JOBS.includes(job.typeId))).toEqual([]);
    expect(content.weapons.filter((w) => RETIRED_WEAPON_TYPES.includes(w.typeId))).toEqual([]);
    const ir = rawIrUnderTest() as { jobGraphics: { job: number }[] };
    expect(ir.jobGraphics.filter((row) => RETIRED_JOBS.includes(row.job))).toEqual([]);
    // A weresnake or werewolf takes what an unarmoured man takes.
    const wrong = content.weapons.filter((w) => w.damage[MONSTER_COLUMN] !== w.damage[BARE_COLUMN]);
    expect(wrong.map((w) => `${w.tribeType}:${w.id}`)).toEqual([]);
  });

  it.runIf(existsSync(realMapPath(TRIBUTE_MAP)))(
    "spawns the saga tribute's wooden spearmen as dragons",
    () => {
      const script = realMapScript(TRIBUTE_MAP);
      if (script === null) throw new Error(`${TRIBUTE_MAP} ships no script`);
      const spearmen = script.missions
        .flatMap((m) => m.results)
        .filter(
          (r) => r.opcode === 'SetHuman' && r.job?.ref === 'name' && r.job.name === 'soldier_spear_wooden',
        );
      expect(spearmen).toEqual([]);
      const { script: joined } = resolveMissionScript(script.missions, rawIrUnderTest() as AuthoredJoinRows);
      const spawns = joined.missions.flatMap((m) => m.results).filter((r) => r.opcode === 'SetHuman');
      const dragons = spawns.filter((r) => r.tribe === MONSTER_TRIBE_DRAGON);
      expect(dragons.length).toBeGreaterThan(0);
      const dragonSpecies = (rawIrUnderTest() as { species: { typeId: number; id: string }[] }).species.find(
        (row) => row.id === DRAGON_SLUG,
      )?.typeId;
      for (const spawn of dragons) {
        expect(spawn.job).toBeUndefined();
        expect(spawn.species).toBe(dragonSpecies);
      }
    },
  );

  it.runIf(existsSync(realMapPath(DRAGON_MAP)))(
    'places the 8th Wonder map dragons as the dragon species, of no profession, 20000 hitpoints and defending',
    async () => {
      const placed = mapHumans(DRAGON_MAP).filter((h) => h.tribe === DRAGON_SLUG).length;
      expect(placed).toBeGreaterThan(0);
      const { sim } = await realMapWorld({ mapId: DRAGON_MAP, machineSeats: [] });
      const dragons = settlersOf(sim).filter((s) => s.tribe === MONSTER_TRIBE_DRAGON);
      expect(dragons).toHaveLength(placed);
      for (const { e, jobType } of dragons) {
        expect(jobType).toBeNull();
        expect(systems.playedJobOf(sim.world, sim.content, e)).toBe(JOB_SOLDIER_UNARMED);
        expect(sim.world.get(e, Health).max).toBe(DRAGON_HITPOINTS);
        expect(sim.world.get(e, Stance).mode).toBe(systems.MILITARY_MODE.DEFEND);
      }
    },
  );

  it.runIf(existsSync(realMapPath(AXE_HERO_MAP)))('places the nameless axe heroes as Bjarni', async () => {
    const bjarni = mapHumans(AXE_HERO_MAP).filter((h) => h.hero === 'bjarni').length;
    expect(bjarni).toBeGreaterThan(0);
    const { sim } = await realMapWorld({ mapId: AXE_HERO_MAP, machineSeats: [] });
    const played = settlersOf(sim).map(({ e }) => systems.playedJobOf(sim.world, sim.content, e));
    expect(played.filter((job) => job === JOB_HERO_SWORD)).toHaveLength(bjarni);
    expect(played.filter((job) => job !== null && RETIRED_JOBS.includes(job))).toEqual([]);
  });
});
