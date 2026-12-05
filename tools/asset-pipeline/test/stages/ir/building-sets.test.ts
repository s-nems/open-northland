import type { BuildingFootprint, FootprintCell, TribeRecord } from '@open-northland/data';
import type { HouseRecordLevels } from '@open-northland/formats/ini';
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
const HOME_0_HP = 10_000;
const HOME_1_HP = 20_000;
const TEMPLE_HP = 30_000;
const TEMPLE_TOP_HP = 35_000;
const HALL_HP = 5_000;
const WALL_HP = 100_000;
const WORKER_JOB = 7;
const FIRST_LEVEL = 0;
const SECOND_LEVEL = 1;

function tribe(typeId: number, id: string, house: number[]): TribeRecord {
  return {
    typeId,
    id,
    atomicBindings: [],
    jobEnables: [],
    jobRequirements: [],
    permissions: { job: [], house, good: [] },
  };
}

function cell(dx: number, dy: number): FootprintCell {
  return { dx, dy };
}

/** A footprint whose body, family body and reserved zone are `cells`. */
function ground(...cells: FootprintCell[]): BuildingFootprint {
  return { blocked: cells, familyBody: cells, reserved: cells, workArea: [] };
}

const HOME_0_GROUND = ground(cell(0, 0));
const HOME_1_GROUND = ground(cell(0, 1));
const TEMPLE_GROUND = ground(cell(2, 2));
const TEMPLE_TOP_GROUND = ground(cell(3, 3));
const HALL_GROUND = ground(cell(4, 4));
const WALL_GROUND = ground(cell(5, 5));
const TOWER_GROUND = ground(cell(6, 6));

function record(
  editName: string,
  typeId: number,
  levels: readonly (readonly [level: number, footprint: BuildingFootprint, hitpoints: number])[],
): HouseRecordLevels {
  return {
    tribe: VIKING,
    editName,
    typeId,
    footprints: new Map(levels.map(([level, footprint]) => [level, footprint])),
    hitpoints: new Map(levels.map(([level, , hitpoints]) => [level, hitpoints])),
  };
}

/** A building that keeps nobody and nothing. */
function house(typeId: number, id: string, upgradeTarget?: number): BuildingSetSources['buildings'][number] {
  return {
    typeId,
    id,
    workers: [],
    recipes: [],
    stock: [],
    shelterCapacity: 0,
    canEnableDefenceMode: false,
    ...(upgradeTarget === undefined ? {} : { upgradeTarget }),
  };
}

const SOURCES: BuildingSetSources = {
  buildings: [
    house(HOME_0, 'home_level_00', HOME_1),
    house(HOME_1, 'home_level_01'),
    house(TEMPLE, 'work_temple'),
    house(WALL, 'defence_wall'),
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
  houseRecords: [
    record('viking home', HOME_0, [[FIRST_LEVEL, HOME_0_GROUND, HOME_0_HP]]),
    record('viking home', HOME_1, [[SECOND_LEVEL, HOME_1_GROUND, HOME_1_HP]]),
    record('viking temple', TEMPLE, [
      [FIRST_LEVEL, TEMPLE_GROUND, TEMPLE_HP],
      [SECOND_LEVEL, TEMPLE_TOP_GROUND, TEMPLE_TOP_HP],
    ]),
    record('viking hall', TEMPLE, [[FIRST_LEVEL, HALL_GROUND, HALL_HP]]),
    record('Mur h', WALL, [[FIRST_LEVEL, WALL_GROUND, WALL_HP]]),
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
    expect(lanes.buildingLooks.map(({ footprint, hitpoints, ...look }) => look)).toEqual([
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

  it("stands each look on its record's first stage, widened over its chain's default looks in the set", () => {
    const [home0, home1, stone, hall, wall] = parseBuildingSets(doc(), SOURCES).buildingLooks;

    const chainBody = [cell(0, 0), cell(0, 1)];
    expect(home0?.footprint).toEqual({ ...HOME_0_GROUND, familyBody: chainBody, reserved: chainBody });
    expect(home1?.footprint).toEqual({ ...HOME_1_GROUND, familyBody: chainBody, reserved: chainBody });
    expect([home0?.hitpoints, home1?.hitpoints]).toEqual([HOME_0_HP, HOME_1_HP]);
    expect([stone?.footprint, stone?.hitpoints]).toEqual([TEMPLE_GROUND, TEMPLE_HP]);
    expect([wall?.footprint, wall?.hitpoints]).toEqual([WALL_GROUND, WALL_HP]);
    // A map-only look keeps its own ground but takes its pair default's hit points.
    expect([hall?.footprint, hall?.hitpoints]).toEqual([HALL_GROUND, TEMPLE_HP]);
  });

  it("widens another look of a chained pair over its own pair's default look too", () => {
    const withTower = doc();
    vikingLooks(withTower).push(viking('viking tower', 'home_level_00', { variant: 'tower', mapOnly: true }));
    const sources = {
      ...SOURCES,
      buildingBobs: [
        ...SOURCES.buildingBobs,
        { tribeId: VIKING, editName: 'viking tower', level: 0, typeId: HOME_0 },
      ],
      houseRecords: [
        ...SOURCES.houseRecords,
        record('viking tower', HOME_0, [[FIRST_LEVEL, TOWER_GROUND, HALL_HP]]),
      ],
    };

    const tower = parseBuildingSets(withTower, sources).buildingLooks.find(
      (look) => look.variant === 'tower',
    );

    const towerBody = [cell(0, 0), cell(0, 1), cell(6, 6)];
    expect(tower?.footprint).toEqual({ ...TOWER_GROUND, familyBody: towerBody, reserved: towerBody });
    expect(tower?.hitpoints).toBe(HOME_0_HP);
  });

  it('refuses a variant line whose next body leaves the family body of the look it upgrades from', () => {
    const towerLine = (upperGround: BuildingFootprint): BuildingSetSources => ({
      ...SOURCES,
      buildingBobs: [
        ...SOURCES.buildingBobs,
        { tribeId: VIKING, editName: 'viking tower', level: 0, typeId: HOME_0 },
        { tribeId: VIKING, editName: 'viking tower', level: 1, typeId: HOME_1 },
      ],
      houseRecords: [
        ...SOURCES.houseRecords,
        record('viking tower', HOME_0, [[FIRST_LEVEL, TOWER_GROUND, HALL_HP]]),
        record('viking tower', HOME_1, [[SECOND_LEVEL, upperGround, HALL_HP]]),
      ],
    });
    const withTowers = doc();
    vikingLooks(withTowers).push(
      viking('viking tower', 'home_level_00', { variant: 'tower', mapOnly: true }),
      viking('viking tower', 'home_level_01', { variant: 'tower', mapOnly: true }),
    );

    expect(() => parseBuildingSets(withTowers, towerLine(TOWER_GROUND))).not.toThrow();
    expect(() => parseBuildingSets(withTowers, towerLine(ground(cell(7, 7))))).toThrow(
      /look "viking\/home_level_00#tower" upgrades into "viking\/home_level_01#tower", whose body leaves its family body/,
    );
  });

  it('refuses a look without the footprint or hit points another look of its type has', () => {
    const withoutHall = {
      ...SOURCES,
      houseRecords: SOURCES.houseRecords.filter((r) => r.editName !== 'viking hall'),
    };
    expect(() => parseBuildingSets(doc(), withoutHall)).toThrow(
      /look "viking\/work_temple#hall" lacks the footprint or hit points another look of its type has/,
    );
    // A type no record gives values to stands bare everywhere.
    const bareWall = { ...SOURCES, houseRecords: SOURCES.houseRecords.filter((r) => r.editName !== 'Mur h') };
    const wall = parseBuildingSets(doc(), bareWall).buildingLooks.at(-1);
    expect([wall?.footprint, wall?.hitpoints]).toEqual([undefined, undefined]);
  });

  it("refuses an unnamed look that is not its pair's first look outside maps", () => {
    expect(
      refusal((d) => {
        const hall = vikingLooks(d)[3];
        if (hall !== undefined) delete hall.variant;
      }),
    ).toMatch(/"viking\/work_temple": the look without a variant is not the pair's first look outside maps/);
  });

  it('refuses a staged look of a type on an upgrade chain', () => {
    const staged = {
      ...SOURCES,
      buildingBobs: [
        ...SOURCES.buildingBobs,
        { tribeId: VIKING, editName: 'viking home', level: 2, typeId: HOME_1 },
      ],
    };
    expect(() => parseBuildingSets(doc(), staged)).toThrow(
      /"viking\/home_level_01" has stages, but its type is on an upgrade chain/,
    );
  });

  it('refuses a type of a set without a nation that keeps people or goods', () => {
    const staffedWall = {
      ...SOURCES,
      buildings: SOURCES.buildings.map((b) =>
        b.typeId === WALL
          ? { ...b, workers: [{ jobType: WORKER_JOB, count: 1 }], canEnableDefenceMode: true }
          : b,
      ),
    };
    expect(() => parseBuildingSets(doc(), staffedWall)).toThrow(
      /set "walls" has no nation, but "defence_wall" has workers, shelter/,
    );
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
