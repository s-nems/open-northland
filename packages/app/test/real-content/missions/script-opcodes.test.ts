import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentDir, hasRealIr } from '../helpers.js';
import { hasScriptLiftReports, scriptLiftReports } from '../maps/served-documents.js';
import { realLoweredScripts } from '../real-map-world.js';

/**
 * The mission opcode tables against the real corpus: the import read every source line through them,
 * so a wrong name or a wrong parameter arity shows up in its reports as names the original does not
 * know or as a wave of token-count strays, and in the lowered scripts as results that name nothing.
 */

/** Enough maps to show the join is general, few enough to keep the grid reads bounded. */
const MAPS_TO_MATCH = 3;

/** Reading a handful of multi-megabyte grids costs seconds on a contended machine. */
const MAP_SCAN_TIMEOUT_MS = 60_000;

/**
 * The opcode names the corpus itself gets wrong; the original resolves each to `True` or `None`, and
 * the import stores a condition as `True` and leaves an action out. Case variants (`timegone`,
 * `EndSubmission`) are not here: they match.
 */
const CORPUS_MISSPELLINGS = new Set([
  'BuildHouse',
  'NumberOfHumansNearPos',
  'MissionMissionFailed',
  'SetLandspace',
  'DisableMission',
  'Disable All',
  'AddGoodsToHouse',
  `'ExploreArea"`,
]);

/** How many goals and results the lowered scripts of the corpus hold. */
function loweredLines(): number {
  let lines = 0;
  for (const [, { script }] of realLoweredScripts()) {
    for (const mission of script.missions) lines += mission.goals.length + mission.results.length;
  }
  return lines;
}

describe.runIf(hasRealIr() && existsSync(resolve(contentDir(), 'maps')))(
  'mission opcodes over the real corpus',
  () => {
    it.runIf(hasScriptLiftReports())(
      'reads every source line by a name of the tables, but for the corpus misspellings',
      () => {
        const unknown = [...scriptLiftReports().values()].flatMap((report) =>
          report.resolvedLines.filter((line) => line.reason === 'unknownOpcode'),
        );
        expect(unknown.filter(({ tokens }) => !CORPUS_MISSPELLINGS.has((tokens[0] ?? '').trim()))).toEqual(
          [],
        );
        const lines = loweredLines();
        // ~49k lines; a run that suddenly lowers a handful means the stage broke.
        expect(lines).toBeGreaterThan(10_000);
        expect(unknown.length / lines).toBeLessThan(0.005);
      },
    );

    it.runIf(hasScriptLiftReports())(
      'reads the declared token count on all but a fraction of the source lines',
      () => {
        // A mistyped arity in the tables would put thousands of lines on the wrong parameters; the real
        // corpus only strays on the shapes MISSIONS.md records (a `SetHuman` with a token to spare,
        // an `AddGoodsToMapArea` without its trailing player). The import counted them over the source.
        let strays = 0;
        for (const report of scriptLiftReports().values()) strays += report.changed.tokenCount ?? 0;
        expect(strays).toBeGreaterThan(0);
        expect(strays / loweredLines()).toBeLessThan(0.02);
      },
    );

    it(
      'addresses authored placements: a result names an object id a sethouse carries',
      () => {
        // Stops once enough maps have shown the join.
        let mapsMatched = 0;
        for (const [, { script, entities }] of realLoweredScripts()) {
          const authored = new Set(
            entities.buildings.flatMap((b) => (b.missionId === undefined ? [] : [b.missionId])),
          );
          if (authored.size === 0) continue;
          const names = script.missions.some((mission) =>
            mission.results.some(
              (result) =>
                (result.opcode === 'SetHouseBehaviourFlag' || result.opcode === 'AddGoodsToHouses') &&
                authored.has(result.objectId),
            ),
          );
          if (names && ++mapsMatched === MAPS_TO_MATCH) break;
        }
        // The `sethouse` id column and the results' object ids are one namespace; no overlap anywhere
        // means the column was dropped again or read from the wrong position.
        expect(mapsMatched).toBe(MAPS_TO_MATCH);
      },
      MAP_SCAN_TIMEOUT_MS,
    );
  },
);
