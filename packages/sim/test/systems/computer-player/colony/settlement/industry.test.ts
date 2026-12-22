import { describe, expect, it } from 'vitest';
import {
  type ChainStep,
  chooseIndustries,
  type Industry,
  type IndustryChoice,
  nextIndustrySteps,
  type SeatRead,
  type SiteFacts,
  type StepRead,
  type Worth,
} from '../../../../../src/systems/computer-player/colony/settlement/industry.js';

/** Room enough for every chain at once. */
const ROOMY = 100_000;
/** What one building takes of the block in these reads. */
const BUILDING_ROOM = 100;

const BARE: SiteFacts = {
  field: false,
  grass: false,
  wood: false,
  iron: false,
  gold: false,
  mushroom: false,
  animals: false,
  room: ROOMY,
};

const seatRead = (over: Partial<SeatRead> = {}): SeatRead => ({
  worth: () => 'lacking',
  homeMakesHolyOil: true,
  open: () => true,
  roomOf: () => BUILDING_ROOM,
  raised: new Set(),
  ...over,
});

const industries = (choices: readonly IndustryChoice[]): Industry[] => choices.map((c) => c.industry);

/** Home makes the crockery a potion takes and lacks everything else. */
const homeCrockery = (good: string): Worth => (good === 'crockery' ? 'wanted' : 'lacking');

describe('a colony industry', () => {
  it('is chosen only where the site offers what its chain takes', () => {
    const fits: readonly [Partial<SiteFacts>, Industry][] = [
      [{ field: true }, 'baking'],
      [{ grass: true }, 'brewing'],
      [{ wood: true }, 'armoury'],
      [{ wood: true, iron: true }, 'smithy'],
      [{ grass: true, animals: true }, 'husbandry'],
      [{ grass: true, mushroom: true }, 'druid'],
      [{ gold: true, wood: true, iron: true }, 'amulets'],
    ];
    for (const [site, industry] of fits)
      expect(industries(chooseIndustries({ ...BARE, ...site }, seatRead({ worth: homeCrockery })))).toContain(
        industry,
      );
    expect(industries(chooseIndustries({ ...BARE, iron: true }, seatRead()))).not.toContain('smithy');
    expect(industries(chooseIndustries({ ...BARE, animals: true }, seatRead()))).not.toContain('husbandry');
    expect(
      industries(chooseIndustries({ ...BARE, gold: true, grass: true }, seatRead({ worth: homeCrockery }))),
    ).not.toContain('druid');
  });

  it('repeats nothing home makes plenty of', () => {
    const plentyOfSpears = (good: string): Worth =>
      good === 'spear_wooden' || good === 'bow_short' ? 'plenty' : 'lacking';
    expect(
      industries(chooseIndustries({ ...BARE, wood: true }, seatRead({ worth: plentyOfSpears }))),
    ).not.toContain('armoury');
  });

  it('ranks what home lacks over what it makes, food for the colony first', () => {
    const homeSmiths = (good: string): Worth =>
      good.startsWith('sword') || good === 'spear_iron' ? 'wanted' : 'lacking';
    const site = { ...BARE, field: true, wood: true, iron: true };
    expect(industries(chooseIndustries(site, seatRead({ worth: homeSmiths })))).toEqual([
      'baking',
      'armoury',
      'temple',
      'smithy',
      'carpentry',
    ]);
  });

  it('waits for a building the tribe has not unlocked or no man can work', () => {
    const noSmithy = (step: ChainStep): boolean => step.building !== 'work_smithy_00';
    const site = { ...BARE, wood: true, iron: true };
    expect(industries(chooseIndustries(site, seatRead({ open: noSmithy })))).not.toContain('smithy');
  });
});

const stepRead = (over: Partial<StepRead>, standing: readonly string[] = []): StepRead => ({
  raised: new Set(standing),
  standing: new Set(standing),
  running: true,
  open: () => true,
  ...over,
});

describe('a colony chain', () => {
  const choices = chooseIndustries({ ...BARE, field: true, wood: true }, seatRead());
  const next = (read: StepRead): string[] => nextIndustrySteps(choices, read).map((s) => s.building);

  it('raises its food one step standing before the next, fed or hungry', () => {
    expect(next(stepRead({}))[0]).toBe('work_farm_00');
    expect(next(stepRead({}, ['work_farm_00']))[0]).toBe('work_mill_00');
    expect(next(stepRead({}, ['work_farm_00', 'work_mill_00']))[0]).toBe('work_well_00');
  });
});

describe('a colony chain held up', () => {
  it('offers the next industry where the first finds no spot', () => {
    const choices = chooseIndustries({ ...BARE, wood: true }, seatRead());
    expect(nextIndustrySteps(choices, stepRead({})).map((s) => s.building)).toEqual([
      'work_armory_00',
      'work_joinery_00',
    ]);
  });
});
