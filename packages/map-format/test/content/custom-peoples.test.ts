import type { CustomPeople } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { withCustomPeopleNames } from '../../src/content/custom-peoples.js';
import type { MapContentNames } from '../../src/content/names.js';
import { NAMES } from '../validate/fixture.js';

const PEOPLE: CustomPeople = {
  id: 'sakura',
  typeId: 9001,
  name: 'Sakura',
  base: 'viking',
  names: { kind: 'own', male: ['Haruto'], female: ['Hana'] },
  settlerArt: {},
  buildings: { allowed: [1, 2], looks: [] },
};

describe('custom people names', () => {
  it('adds a look for each allowed building by its type id, not its list position', () => {
    const names: MapContentNames = {
      ...NAMES,
      buildings: ['home', 'headquarters'],
      buildingTypes: { 1: 'headquarters', 2: 'home' },
      buildingSets: [],
      buildingLooks: [],
    };
    const named = withCustomPeopleNames(names, [PEOPLE]);
    expect(named.buildingSets).toContain('custom_sakura_9001');
    expect(named.buildingLooks).toEqual([
      { set: 'custom_sakura_9001', houseType: 'headquarters', stages: 1 },
      { set: 'custom_sakura_9001', houseType: 'home', stages: 1 },
    ]);
  });
});
