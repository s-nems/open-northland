import { IR_VERSION, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  extractAtomicAnimations,
  extractBuildings,
  extractGoods,
  extractJobs,
  extractLandscape,
  extractTribes,
  extractVehicles,
  extractWeapons,
  parseIniSections,
} from '../../src/ini.js';
import {
  ATOMICANIMATIONS_INI,
  GOODTYPES_INI,
  HOUSES_INI,
  JOBTYPES_INI,
  LANDSCAPE_INI,
  TRIBETYPES_INI,
  VEHICLETYPES_INI,
  WEAPONTYPES_INI,
} from '../fixtures/ini-sources.js';

/**
 * A `parseContentSet` input carrying this suite's manifest + the always-required empty tables, with
 * `overrides` replacing whichever tables the case under test supplies.
 */
const contentSet = (overrides: Record<string, unknown>): Record<string, unknown> => ({
  manifest: { version: IR_VERSION, generatedFrom: { data: 'Cultures 8th Wonder' } },
  goods: [],
  jobs: [],
  buildings: [],
  ...overrides,
});

/**
 * Extractor output → schema: every case runs a real `extract*` and asserts what `parseContentSet`
 * makes of its records. Cross-reference rules over hand-built IR belong to the package that owns the
 * validator (`packages/data/test/cross-references.test.ts`), not here.
 */
describe('IR integration', () => {
  it('extracted goods + jobs + buildings + weapons + tribes + landscape + animations assemble into a valid ContentSet', () => {
    const goods = extractGoods(parseIniSections(GOODTYPES_INI), { file: 'goodtypes.ini' });
    const buildings = extractBuildings(parseIniSections(HOUSES_INI), { file: 'houses.ini', layer: 'mod' });
    // The pipeline names each record's kind; the fixture's tribe is a people.
    const tribes = extractTribes(parseIniSections(TRIBETYPES_INI), {
      file: 'tribetypes.ini',
      layer: 'mod',
    }).map((tribe) => ({ ...tribe, kind: 'civilization' as const }));
    const landscape = extractLandscape(parseIniSections(LANDSCAPE_INI), { file: 'landscapetypes.ini' });
    const atomicAnimations = extractAtomicAnimations(parseIniSections(ATOMICANIMATIONS_INI), {
      file: 'atomicanimations.ini',
      layer: 'mod',
    });
    const weapons = extractWeapons(parseIniSections(WEAPONTYPES_INI), {
      file: 'weapons.ini',
      layer: 'mod',
    });
    // The tribe's `jobEnablesVehicle 51 37` edge keys into the vehicle table, so it must define
    // vehicle 37 (reed barge) for the cross-ref to resolve.
    const vehicles = extractVehicles(parseIniSections(VEHICLETYPES_INI), { file: 'vehicletypes.ini' });
    // The tribe binds jobTypes 50/51/55, the weapons wield jobTypes 51/53 and the barge admits 25 and
    // its own vehicle job 86, so the job set must define them all (cross-ref resolvability -
    // validateCrossReferences checks weapon.jobType and vehicle.passengerJobs too).
    const jobs = [
      ...extractJobs(parseIniSections(JOBTYPES_INI), { file: 'jobtypes.ini' }),
      { typeId: 25, id: 'job_25' },
      { typeId: 50, id: 'job_50' },
      { typeId: 51, id: 'job_51' },
      { typeId: 53, id: 'job_53' },
      { typeId: 55, id: 'job_55' },
      { typeId: 86, id: 'job_86' },
    ];
    expect(() =>
      parseContentSet(
        contentSet({
          goods,
          jobs,
          buildings,
          weapons,
          vehicles,
          landscape,
          tribes,
          atomicAnimations,
        }),
      ),
    ).not.toThrow();
  });
});
