import type { TribeType } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILDING_SETS_FILE } from '../../../src/data-layout.js';
import {
  type BuildingSetSources,
  loadBuildingSets,
  parseBuildingSets,
} from '../../../src/stages/ir/building-sets.js';
import { type GameOutTemp, makeGameOutTemp } from '../../support/game-tree.js';

const VIKING = 1;
const WERESNAKE = 5;
const HOME_0 = 2;
const HOME_1 = 3;
const TEMPLE = 30;
const WALL = 56;

function tribe(typeId: number, id: string, house: number[]): TribeType {
  return {
    typeId,
    id,
    atomicBindings: [],
    jobEnables: [],
    jobRequirements: [],
    permissions: { job: [], house, good: [] },
  };
}

const SOURCES: BuildingSetSources = {
  buildings: [
    { typeId: HOME_0, id: 'home_level_00', upgradeTarget: HOME_1 },
    { typeId: HOME_1, id: 'home_level_01' },
    { typeId: TEMPLE, id: 'work_temple' },
    { typeId: WALL, id: 'defence_wall' },
  ],
  // The viking may build the first home, the temple and the wall; the second home comes by upgrade.
  tribes: [tribe(VIKING, 'viking', [HOME_0, TEMPLE, WALL]), tribe(WERESNAKE, 'weresnake', [])],
  buildingBobs: [
    { tribeId: VIKING, editName: 'viking home', level: 0, typeId: HOME_0 },
    { tribeId: VIKING, editName: 'viking home', level: 1, typeId: HOME_1 },
    { tribeId: VIKING, editName: 'viking temple', level: 1, typeId: TEMPLE },
    { tribeId: VIKING, editName: 'viking temple', level: 0, typeId: TEMPLE },
    { tribeId: VIKING, editName: 'viking temple', level: 0, typeId: TEMPLE },
    { tribeId: VIKING, editName: 'viking hall', level: 0, typeId: TEMPLE },
    { tribeId: VIKING, editName: 'Mur h', level: 0, typeId: WALL },
  ],
};

interface Look {
  houseType: string;
  variant?: string;
  record: { tribe: string; house: string };
  mapOnly?: true;
}
interface Doc {
  version: number;
  sets: { id: string; nation?: string; looks: Look[] }[];
  tribes: { tribe: string; set: string }[];
}

function viking(house: string, houseType: string, extra: Partial<Look> = {}): Look {
  return { houseType, record: { tribe: 'viking', house }, ...extra };
}

function doc(): Doc {
  return {
    version: 1,
    sets: [
      {
        id: 'viking',
        nation: 'viking',
        looks: [
          viking('viking home', 'home_level_00'),
          viking('viking home', 'home_level_01'),
          viking('viking temple', 'work_temple', { variant: 'stone' }),
          viking('viking hall', 'work_temple', { variant: 'hall', mapOnly: true }),
        ],
      },
      { id: 'walls', looks: [viking('Mur h', 'defence_wall')] },
    ],
    tribes: [{ tribe: 'viking', set: 'viking' }],
  };
}

function refusal(edit: (d: Doc) => void): string {
  const d = doc();
  edit(d);
  try {
    parseBuildingSets(d, SOURCES);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  return 'accepted';
}

function vikingLooks(d: Doc): Look[] {
  const set = d.sets[0];
  if (set === undefined) throw new Error('fixture lost its viking set');
  return set.looks;
}

describe('building sets', () => {
  it('turns the sets into lanes in file order, with the record levels drawing each type as stages', () => {
    const lanes = parseBuildingSets(doc(), SOURCES);

    expect(lanes.buildingSets).toEqual([{ id: 'viking', nation: VIKING }, { id: 'walls' }]);
    expect(lanes.buildingLooks).toEqual([
      {
        set: 'viking',
        typeId: HOME_0,
        record: { tribeId: VIKING, editName: 'viking home' },
        stageLevels: [0],
      },
      {
        set: 'viking',
        typeId: HOME_1,
        record: { tribeId: VIKING, editName: 'viking home' },
        stageLevels: [1],
      },
      {
        set: 'viking',
        typeId: TEMPLE,
        variant: 'stone',
        record: { tribeId: VIKING, editName: 'viking temple' },
        stageLevels: [0, 1],
      },
      {
        set: 'viking',
        typeId: TEMPLE,
        variant: 'hall',
        record: { tribeId: VIKING, editName: 'viking hall' },
        stageLevels: [0],
        mapOnly: true,
      },
      { set: 'walls', typeId: WALL, record: { tribeId: VIKING, editName: 'Mur h' }, stageLevels: [0] },
    ]);
    expect(lanes.tribes.map((t) => [t.id, t.buildingSet])).toEqual([
      ['viking', 'viking'],
      ['weresnake', undefined],
    ]);
  });

  it('refuses a look whose type, tribe or record is unknown, or whose record does not draw the type', () => {
    expect(refusal((d) => vikingLooks(d).push(viking('viking home', 'work_castle')))).toMatch(
      /names unknown houseType "work_castle"/,
    );
    expect(
      refusal((d) =>
        vikingLooks(d).push({ houseType: 'work_temple', record: { tribe: 'gnome', house: 'x' } }),
      ),
    ).toMatch(/names unknown tribe "gnome"/);
    expect(refusal((d) => vikingLooks(d).push(viking('viking palace', 'work_temple')))).toMatch(
      /names unknown record "viking palace" of tribe "viking"/,
    );
    expect(
      refusal((d) => vikingLooks(d).push(viking('viking hall', 'home_level_00', { variant: 'x' }))),
    ).toMatch(/record "viking hall" of tribe "viking" does not draw "home_level_00"/);
    expect(refusal((d) => (d.sets[1] = { id: 'walls', nation: 'gnome', looks: [] }))).toMatch(
      /nation names unknown tribe "gnome"/,
    );
  });

  it('refuses a pair with a repeated variant or two unnamed looks, and a record named twice for a type', () => {
    expect(
      refusal((d) => vikingLooks(d).push(viking('viking hall', 'work_temple', { variant: 'stone' }))),
    ).toMatch(/variant "stone" of "viking\/work_temple" is listed twice/);
    expect(
      refusal((d) => {
        const [, , stone] = vikingLooks(d);
        if (stone !== undefined) delete stone.variant;
        vikingLooks(d).push(viking('viking hall', 'work_temple'));
      }),
    ).toMatch(/"viking\/work_temple" has a second look without a variant/);
    expect(refusal((d) => d.sets[1]?.looks.push(viking('viking hall', 'work_temple')))).toMatch(
      /record "viking hall" of tribe "viking" draws "work_temple" in sets\[0\] "viking" looks\[3\] already/,
    );
    expect(refusal((d) => d.sets.push({ id: 'viking', looks: [] }))).toMatch(/set "viking" is listed twice/);
  });

  it('refuses a set whose type upgrades to one the set lacks', () => {
    expect(refusal((d) => vikingLooks(d).splice(1, 1))).toMatch(
      /set "viking": "home_level_00" upgrades to "home_level_01", which the set lacks/,
    );
  });

  it('refuses a tribe whose sets offer a type it may build only on maps, or not at all', () => {
    // The wall comes from the set every nation shares; moving it into a nation's set breaks that.
    expect(
      refusal((d) => {
        if (d.sets[1] !== undefined) d.sets[1].nation = 'weresnake';
      }),
    ).toMatch(/tribe "viking" builds with set "viking", which offers no look outside maps for defence_wall/);
    expect(
      refusal((d) => {
        const [, , stone, hall] = vikingLooks(d);
        if (stone !== undefined && hall !== undefined) vikingLooks(d).splice(2, 2, hall);
      }),
    ).toMatch(/offers no look outside maps for work_temple/);
  });

  it('gives every tribe that may build exactly one set of its own nation', () => {
    expect(refusal((d) => (d.tribes = []))).toMatch(
      /tribe "viking" may build houses but tribes\[\] gives it no set/,
    );
    expect(refusal((d) => d.tribes.push({ tribe: 'viking', set: 'viking' }))).toMatch(
      /tribe "viking" is listed twice/,
    );
    expect(refusal((d) => (d.tribes = [{ tribe: 'viking', set: 'walls' }]))).toMatch(
      /set "walls" is not of nation "viking"/,
    );
    expect(refusal((d) => (d.tribes = [{ tribe: 'viking', set: 'atlantis' }]))).toMatch(
      /names unknown set "atlantis"/,
    );
  });

  it('refuses a document of another version or with an unknown field', () => {
    expect(refusal((d) => (d.version = 2))).toMatch(BUILDING_SETS_FILE);
    expect(refusal((d) => Object.assign(vikingLooks(d)[0] ?? {}, { stage: 1 }))).toMatch(/stage/);
  });

  describe('in a data pack', () => {
    let temp: GameOutTemp;
    beforeEach(async () => {
      temp = await makeGameOutTemp('building-sets');
    });
    afterEach(() => temp.cleanup());

    it('stops the build when the pack lacks the file', async () => {
      await expect(loadBuildingSets({ data: temp.game }, SOURCES)).rejects.toThrow(
        `${BUILDING_SETS_FILE}: missing from the data pack`,
      );
    });
  });
});
