import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AuthoredJoinRows } from '@open-northland/data';
import { components, systems } from '@open-northland/sim';
import {
  MISSION_NAME_FIELDS,
  resolveMissionScript,
  UNRESOLVED_NAME,
} from '@open-northland/world/game/world/index';
import { describe, expect, it } from 'vitest';
import { contentDir, hasRealIr, rawIrUnderTest } from '../helpers.js';
import { realLoweredScripts, realMapWorld } from '../real-map-world.js';

/**
 * The whole corpus through the map-script join: every mission of every map's lowered script resolves
 * against the served catalog, and a real campaign map runs its script as the game builds it.
 */

/** Passes to run a script for: enough that a mission with a short `TimeGone` fires. */
const SCRIPT_RUN_PASSES = 6;

/** Building and stepping a real campaign world costs about a second on its own, and the suite runs
 *  these files in parallel; the default 5s budget is not enough under that load. */
const REAL_MAP_TIMEOUT_MS = 30_000;

/** A CnMod campaign map that opens with 104 of its 149 missions active: a real world and a real
 *  script, which opens on a briefing. */
const CAMPAIGN_MAP = 'ucieczka_z_gazy';

/** Whether a name field holds a resolved id. The house-instance kind resolves to a type and its
 *  tribe at once, so it answers with a pair rather than a bare id. */
function resolvedName(value: unknown): boolean {
  if (value === undefined || value === UNRESOLVED_NAME) return false;
  if (typeof value === 'object' && value !== null && 'typeId' in value) {
    return value.typeId !== UNRESOLVED_NAME;
  }
  return true;
}

/** Names the original games' own maps write where no content is meant: Four Seasons adds 0 goods of
 *  `none` to a stock, which loads as the no-op every unknown name does. */
const AUTHORED_EMPTY_NAMES = new Set(['none']);

describe.runIf(hasRealIr() && existsSync(resolve(contentDir(), 'maps')))(
  'the map-script join over the real corpus',
  () => {
    it('resolves every name argument the served catalog knows, in every field', () => {
      const rows = rawIrUnderTest() as AuthoredJoinRows;
      const resolvedPerField = new Map(MISSION_NAME_FIELDS.map((field) => [field, 0]));
      const unknown = new Set<string>();
      let missions = 0;
      for (const [, { script }] of realLoweredScripts()) {
        const join = resolveMissionScript(script.missions, rows);
        missions += script.missions.length;
        for (const name of join.unresolvedNames) if (!AUTHORED_EMPTY_NAMES.has(name)) unknown.add(name);
        for (const mission of join.script.missions) {
          for (const line of [...mission.goals, ...mission.results] as Record<string, unknown>[]) {
            for (const field of MISSION_NAME_FIELDS) {
              if (resolvedName(line[field])) {
                resolvedPerField.set(field, (resolvedPerField.get(field) ?? 0) + 1);
              }
            }
          }
        }
      }
      expect(missions).toBeGreaterThan(1000);
      // Macro tails, capitalised tribes and legacy workshop names are the same slug spelled another
      // way, so an unresolvable name is this join breaking, not a map being wrong.
      expect([...unknown]).toEqual([]);
      // Per field, so a join that resolves nothing at all cannot hide behind the four that work:
      // `vehicleType` is only 160 of the corpus's ~10,700 name arguments.
      for (const [field, resolved] of resolvedPerField) {
        expect(`${field}: ${resolved > 0}`).toBe(`${field}: true`);
      }
    });
    it(
      'runs a real campaign map with its script on, exactly as `?missions=on` builds it',
      async () => {
        const { sim } = await realMapWorld({ mapId: CAMPAIGN_MAP, machineSeats: [], missions: true });
        // Events live for one tick, so the briefing is caught as the run goes.
        const briefings: number[] = [];
        for (let tick = 0; tick < systems.MISSION_EVALUATION_TICKS * SCRIPT_RUN_PASSES; tick++) {
          sim.step();
          for (const event of sim.events.current()) {
            if (event.kind === 'missionCutscene') briefings.push(event.page);
          }
        }
        const records = components.missionRecords(sim.world);
        expect(records.filter((r) => r.evaluated).length).toBeGreaterThan(0);
        // The world is real, so its placements carried their authored ids in with them.
        expect(sim.world.canonicalQuery(components.MissionObjectId).length).toBeGreaterThan(0);
        // The campaign opens on its briefing, which the window would open on and replay.
        expect(briefings.length).toBeGreaterThan(0);
        expect(sim.missionBriefingPage()).toBe(briefings[0]);
      },
      REAL_MAP_TIMEOUT_MS,
    );
  },
);
