import { existsSync } from 'node:fs';
import { MONSTER_TRIBE_DRAGON } from '@open-northland/content/catalog/creatures';
import { JOB_SOLDIER_UNARMED } from '@open-northland/content/catalog/jobs';
import type { AuthoredJoinRows } from '@open-northland/data';
import { components, systems } from '@open-northland/sim';
import { resolveMissionScript } from '@open-northland/world/game/world/index';
import { describe, expect, it } from 'vitest';
import { hasRealIr, rawIrUnderTest } from '../helpers.js';
import { realLoweredScript, realMapPath, realMapScript, realMapWorld } from '../real-map-world.js';

const { Health, Settler, Stance } = components;

const DRAGON_SLUG = 'dragon';
/** The dragon's pool the pack gives it (`monsterHitpoints`). */
const DRAGON_HITPOINTS = 20000;

/** The saga map whose tribute buys the dragons its source writes as Byzantine wooden spearmen, and the 8th
 *  Wonder map that places them. */
const TRIBUTE_MAP = 'saga-campaign_04_01';
const DRAGON_MAP = 'wonder-campaign_03_02';

function mapHumans(mapId: string): readonly { readonly tribe: string }[] {
  return realLoweredScript(mapId)?.entities.humans ?? [];
}

function settlersOf(sim: Awaited<ReturnType<typeof realMapWorld>>['sim']) {
  return [...sim.world.query(Settler)].map((e) => ({ e, ...sim.world.get(e, Settler) }));
}

describe.runIf(hasRealIr())('the dragon tribe in our data pack', () => {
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
});
