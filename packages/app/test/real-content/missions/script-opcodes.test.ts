import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentDir, hasRealIr } from '../helpers.js';
import { hasScriptLiftReports, scriptLiftReports } from '../maps/served-documents.js';

/**
 * The mission opcode tables against the real corpus: the import read every source line through them,
 * so a wrong name shows up in its reports as a name the original does not know.
 */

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
      },
    );
  },
);
