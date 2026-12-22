import { FIGHT_EXPERIENCE_FULL } from '@open-northland/data';
import { lowerScript } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { liftScript } from '../../src/script/lift.js';
import { conversionTables } from '../../src/tables.js';
import { CONVERSION_VIEW, TABLES } from '../support/maps.js';
import { LATTICE, liftIni, ruleOf, scriptOf } from '../support/script.js';

const objects = (...lines: string[]) => `[StaticObjects]\n${lines.join('\n')}\n`;
const ROSTER =
  '[playerdata]\n' +
  'player 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_BLUE\n' +
  'player 1 #PLAYER_TYPE_AI #TRIBE_TYPE_HUMAN_FRANK #PLAYER_COLOR_ID_RED\n';

describe('units', () => {
  it('places the kinds in order and names buildings, vehicles and people by unit id', () => {
    const { document } = liftIni(
      ROSTER +
        objects(
          'sethuman 0 "viking" "collector" 6 6 30 4',
          'setproducedgood "wood"',
          'attachtohouse 4 4 2',
          'attachtohouse 14 4 1',
          'attachtovehicle 8 8',
          'moveintovehicle',
          'setexpierence 72 5',
          'setexpierence 3 40',
          'setexpierence 75 7',
          'sethuman 0 "frank" "soldier_sword_short" 7 7 0 0',
          'attachtovehicle 8 8',
          'marry 6 6 7 7',
          'sethuman 1 "dragon" "soldier_unarmed" 9 9 30 4',
          'sethuman 0 "viking" "hero_sword_bjarni" 9 10 0 0',
          'sethuman 5 "viking" "woman" 9 11 0 0',
          'sethouse 0 "viking headquarters" 0 1 4 4 12',
          'addgoods "wood" 20',
          'addgoods "wood" 5',
          'addgoods 2 3',
          'setvehicle 0 "viking" "handcart" 8 8 9',
          'setvehicle 0 "frank" "handcart" 8 9 0',
          'setvehicle 5 "viking" "handcart" 8 10 0',
          'setanimal 20 "cattle" "adult" 10 10 13 0',
          'setanimal 20 "butterflies" "adult" 11 11 0 0',
          'setguide 1 12 12',
          'sethouse 0 "viking home" 0 1 14 4 0',
        ),
    );
    expect(document.units).toEqual([
      {
        id: 'u1',
        kind: 'building',
        hx: 4,
        hy: 4,
        seat: 0,
        houseType: 'headquarters',
        set: 'viking',
        group: 'gb12',
        // One entry per good: a good stocked twice adds up, and a numeric name is its good.
        stock: [
          { good: 'wood', amount: 25 },
          { good: 'stone', amount: 3 },
        ],
      },
      { id: 'u2', kind: 'building', hx: 14, hy: 4, seat: 0, houseType: 'home_level_00', set: 'viking' },
      // A vehicle names its tribe only where that is not its seat's own; a seat the roster lacks has
      // none.
      { id: 'u3', kind: 'vehicle', hx: 8, hy: 8, seat: 0, vehicleType: 'handcart', group: 'gv9' },
      { id: 'u4', kind: 'vehicle', hx: 8, hy: 9, seat: 0, tribe: 'frank', vehicleType: 'handcart' },
      { id: 'u5', kind: 'vehicle', hx: 8, hy: 10, seat: 5, tribe: 'viking', vehicleType: 'handcart' },
      {
        id: 'u6',
        kind: 'person',
        hx: 6,
        hy: 6,
        seat: 0,
        profession: 'collector',
        group: 'gp30',
        behavior: ['passive'],
        gathers: 'wood',
        // Each building takes the role its kind gives, whatever order the source attaches them in.
        home: 'u2',
        work: 'u1',
        crews: { vehicle: 'u3', inside: true },
        // The fight tracks the game counts into one counter make one row, where the first of them stood.
        experience: [
          { track: 'fight', amount: 12 },
          { track: 'collector_wood', amount: 40 },
        ],
      },
      // A man posted at a vehicle without boarding it holds no flag. A soldier of another people names
      // it, and his class is the weapon he holds.
      {
        id: 'u7',
        kind: 'person',
        hx: 7,
        hy: 7,
        seat: 0,
        tribe: 'frank',
        profession: 'soldier',
        crews: { vehicle: 'u3' },
        equipment: { weapon: 'sword_short' },
      },
      // A monster stands among the people, in the order of the source.
      {
        id: 'u8',
        kind: 'monster',
        hx: 9,
        hy: 9,
        seat: 1,
        species: 'dragon',
        group: 'gp30',
        behavior: ['passive'],
      },
      // A hero names his people, his seat's own too.
      {
        id: 'u9',
        kind: 'person',
        hx: 9,
        hy: 10,
        seat: 0,
        tribe: 'viking',
        profession: 'hero',
        hero: 'bjarni',
      },
      {
        id: 'u10',
        kind: 'person',
        hx: 9,
        hy: 11,
        seat: 5,
        tribe: 'viking',
        profession: 'civilian',
        sex: 'female',
      },
      { id: 'u11', kind: 'animal', hx: 10, hy: 10, seat: 'wild', species: 'cattle', group: 'ga13' },
      { id: 'u12', kind: 'animal', hx: 11, hy: 11, seat: 'wild', species: 'butterflies' },
      { id: 'u13', kind: 'signpost', hx: 12, hy: 12, seat: 1 },
    ]);
    expect(document.families).toEqual([{ kind: 'couple', woman: 'u6', man: 'u7' }]);
    expect(document.groups).toEqual([
      { id: 'gb12', kind: 'buildings' },
      { id: 'gv9', kind: 'vehicles' },
      { id: 'gp30', kind: 'people' },
      { id: 'ga13', kind: 'animals' },
    ]);
  });

  it('stores a placed unit the content plays as another as what that tribe and trade are', () => {
    const lifted = liftIni(objects('sethuman 2 "byzantine" "soldier_spear_wooden" 4 4 0 0'));
    expect(lifted.document.units).toEqual([
      { id: 'u1', kind: 'monster', hx: 4, hy: 4, seat: 2, species: 'dragon' },
    ]);
    expect(lifted.report.changed).toEqual({ legacyUnit: 1 });
  });

  it('leaves out a settler of an animal tribe, which the world build places as no one', () => {
    const lifted = liftIni(objects('sethuman 0 "cattle" "collector" 4 4 0 0'));
    expect(lifted.document.units).toEqual([]);
    expect([lifted.report.dropped, lifted.report.lost]).toEqual([{ unitOfAnimalTribe: 1 }, {}]);
  });

  it('keeps a settler of a trade his people does not offer, who lowers to that tribe and trade', () => {
    const lifted = liftIni(objects('sethuman 0 "saracen" "collector" 4 4 0 0'));
    expect(lifted.document.units).toEqual([
      { id: 'u1', kind: 'person', hx: 4, hy: 4, seat: 0, tribe: 'saracen', profession: 'collector' },
    ]);
    expect([lifted.report.dropped, lifted.report.lost]).toEqual([{}, {}]);
    expect(lowerScript(lifted.document, TABLES.lowering).entities.humans).toMatchObject([
      { tribe: 'saracen', role: 'collector' },
    ]);
  });

  it('counts as lost a settler no unit names and what only a person holds on a monster', () => {
    const lifted = liftIni(
      objects(
        'sethuman 0 "dragon" "collector" 5 5 0 0',
        'sethuman 0 "viking" "vehicle_cart" 6 6 0 0',
        'sethuman 0 "viking" "adult_animal" 6 7 0 0',
        'sethuman 0 "saracen" "soldier_spear_wooden" 6 8 0 0',
        'sethuman 0 "dragon" "soldier_unarmed" 7 7 0 0',
        'setproducedgood "wood"',
        'setexpierence 72 5',
        'sethuman 0 "viking" "woman" 8 8 0 0',
        'childOfWoman 7 7 8 8',
      ),
    );
    expect(lifted.document.units.map(({ id, kind, hx }) => [id, kind, hx])).toEqual([
      ['u1', 'monster', 7],
      ['u2', 'person', 8],
    ]);
    expect(lifted.document.families).toEqual([]);
    expect(lifted.report.dropped).toEqual({});
    expect(lifted.report.lost).toEqual({
      // A monster's tribe at a job no form of it is, a cart's crew, an animal's age, and a class his
      // people binds no weapon to.
      unitNotPlayed: 4,
      // A gathered good, an experience line and a family line.
      monsterDetail: 3,
    });
  });

  it('stores a settler of blank tribe and job names as a man of no people, and drops a half-blank one', () => {
    const lifted = liftIni(
      objects(
        'sethuman 3 " " " " 4 4 7 8315',
        'sethuman 3 " " "collector" 5 5 0 0',
        'sethuman 3 "viking" "" 6 6 0 0',
      ),
    );
    expect(lifted.document.units).toEqual([
      {
        id: 'u1',
        kind: 'person',
        hx: 4,
        hy: 4,
        seat: 3,
        noPeople: true,
        group: 'gp7',
        behavior: [
          'needsFrozen',
          'idle',
          'invulnerable',
          'noMessages',
          'uncontrollable',
          'jobLocked',
          'hiddenFromAnimals',
        ],
      },
    ]);
    expect(lifted.report.dropped).toEqual({ unitNameUnresolved: 2 });
    expect(lifted.report.changed).toEqual({});
  });

  it('leaves out the placements the world build skips, each with its reason', () => {
    const lifted = liftIni(
      objects(
        'sethouse 0 "viking home" 0 1 4 4 0',
        'sethouse 0 "viking home" 1 1 4 4 0',
        'sethouse 0 "no such house" 0 1 6 6 0',
        'sethouse 0 "viking ruin" 0 1 12 12 0',
        'sethouse 0 "viking home" 0 1 400 4 0',
        'setvehicle 20 "viking" "handcart" 8 8 0',
        'setguide 21 9 9',
        'sethuman 0 "viking" "no such job" 5 5 0 0',
        'sethuman 0 "viking" "collector" 10 10 0 0',
        'setproducedgood "no such good"',
        'attachtohouse 6 6 1',
        'attachtovehicle 8 8',
        'childOfWoman 10 10 30 30',
      ),
    );
    expect(lifted.document.units.map(({ id, kind, hx, hy }) => [id, kind, hx, hy])).toEqual([
      ['u1', 'building', 4, 4],
      ['u2', 'person', 10, 10],
    ]);
    expect(lifted.document.families).toEqual([]);
    expect(lifted.report.dropped).toEqual({
      buildingOnTakenNode: 1,
      unitNameUnresolved: 2,
      houseInNoSet: 1,
      unitOffMap: 1,
      unitOfNoSeat: 2,
      unitDetailUnresolved: 1,
      linkToNothing: 3,
    });
  });

  it.each([
    [
      'an experience track without a record, which the game counts',
      'sethuman 0 "viking" "collector" 4 4 0 0\nsetexpierence 60 5',
    ],
    ['a group number past the numbers the game holds', 'sethuman 0 "viking" "collector" 4 4 4294967296 0'],
    [
      'a stocked amount past the amounts the game holds',
      'sethouse 0 "viking home" 0 1 4 4 0\naddgoods "wood" 2147483647\naddgoods "wood" 1',
    ],
  ])('refuses the map for %s, which no unit stores and the game places', (_, lines) => {
    expect(() => liftIni(objects(lines))).toThrow(/^script: the map makes no valid script document/);
  });

  it('skips a unit the world build skips even where its name has no slug of its own', () => {
    // The game joins `river trader` to a trade that shares its slug with another, which no unit stores.
    const lifted = liftIni(
      objects(
        'sethuman 0 "viking" "river trader" 900 900 0 0',
        'setvehicle 20 "viking" "oxcart" 4 4 0',
        'sethouse 0 "viking home" 0 1 900 900 0',
      ),
    );
    expect(lifted.document.units).toEqual([]);
    expect(lifted.report.dropped).toEqual({ unitOffMap: 2, unitOfNoSeat: 1 });
    expect(() => liftIni(objects('sethuman 0 "viking" "river trader" 4 4 0 0'))).toThrow(
      /placed person 1 holds what no unit stores \(nameUnresolved\)/,
    );
  });

  it('places and spawns a trade the content lacks, by name or number, as the trade that replaces it', () => {
    const CIVILIAN = 6;
    const FISHER = 22;
    const { joins } = CONVERSION_VIEW;
    const tables = conversionTables({
      ...CONVERSION_VIEW,
      joins: {
        ...joins,
        jobs: [...joins.jobs, { typeId: CIVILIAN, id: 'civilian' }, { typeId: FISHER, id: 'fisher' }],
      },
    });
    const ini =
      ROSTER +
      objects(
        'sethuman 0 "viking" "fisher_sea" 4 4 0 0',
        'sethuman 0 "viking" "trader_sea" 5 5 0 0',
        'sethuman 0 "viking" "jester" 6 6 0 0',
      ) +
      ruleOf('result "SetHuman" 0 "viking" 23 4 4 0 0', 'result "SetHuman" 0 "viking" 28 4 4 0 0');
    const { document } = liftScript({ id: 'wyspa', ...scriptOf(ini), lattice: LATTICE }, tables.script);
    expect(document.units.map((unit) => (unit.kind === 'person' ? unit.profession : unit.kind))).toEqual([
      'fisher',
      'trader',
      'civilian',
    ]);
    const [rule] = document.folders[0]?.rules ?? [];
    expect(rule?.actions.map((line) => (line.kind === 'spawnPeople' ? line.figure : line.kind))).toEqual([
      { profession: 'fisher' },
      { profession: 'civilian' },
    ]);
  });

  it('keeps an animal of a player that is no seat without an owner, and leaves out any other unit', () => {
    const lifted = liftIni(
      objects(
        'sethouse 21 "viking home" 0 1 4 4 0',
        'sethuman 20 "viking" "collector" 5 5 0 0',
        'setanimal 21 "cattle" "adult" 6 6 0 0',
        'setanimal 20 "cattle" "adult" 7 7 0 0',
      ),
    );
    expect(lifted.document.units.map((unit) => [unit.kind, unit.seat])).toEqual([
      ['animal', 'wild'],
      ['animal', 'wild'],
    ]);
    expect(lifted.report.dropped).toEqual({ unitOfNoSeat: 2 });
    expect(lifted.report.changed).toEqual({ ownerless: 1 });
  });

  it('reads the role column: the last fitting row of each role, and nothing of a role that does not fit', () => {
    const lifted = liftIni(
      objects(
        'sethouse 0 "viking home" 0 1 4 4 0',
        'sethouse 0 "viking home" 1 1 6 4 0',
        'sethouse 0 "viking headquarters" 0 1 8 4 0',
        'sethuman 0 "viking" "collector" 5 5 0 0',
        'attachtohouse 4 4 1',
        'attachtohouse 6 4 1',
        'attachtohouse 8 4 2',
        // A home role on the headquarters and a work role on a home attach nothing.
        'attachtohouse 8 4 1',
        'attachtohouse 4 4 2',
        // A builder's row, and a role the game reads as nothing.
        'attachtohouse 8 4 4',
        'attachtohouse 8 4 32',
      ),
    );
    expect(lifted.document.units[3]).toMatchObject({ home: 'u2', work: 'u3' });
    expect(lifted.report.dropped).toEqual({ repeatedRole: 1, linkUnfit: 2, builderLink: 1, linkOfNoRole: 1 });
  });

  it('stores fight and catapult experience under their names, summed, the fight counter held to full', () => {
    const lifted = liftIni(
      objects(
        'sethuman 0 "viking" "collector" 5 5 0 0',
        'setexpierence 76 5',
        'setexpierence 72 2147483647',
        'setexpierence 73 1',
        'setexpierence 76 3',
        'setexpierence 77 9',
      ),
    );
    expect(lifted.document.units[0]).toMatchObject({
      experience: [
        { track: 'catapult', amount: 8 },
        { track: 'fight', amount: FIGHT_EXPERIENCE_FULL },
      ],
    });
    expect(lifted.report.dropped).toEqual({ unreadExperience: 1 });
    expect(lifted.report.changed).toMatchObject({ clampedValue: 1 });
  });

  it('keeps a unit with experience on no track, and the 32 bits the game reads of a longer mask', () => {
    const lifted = liftIni(
      ROSTER +
        objects(
          'sethuman 0 "viking" "collector" 4 4 0 4294967298',
          'setexpierence 100 5',
          'sethuman 1 "dragon" "soldier_unarmed" 5 5 0 4294967297',
          'setanimal 20 "cattle" "adult" 6 6 0 4294967296',
        ),
    );
    expect(lifted.document.units).toEqual([
      { id: 'u1', kind: 'person', hx: 4, hy: 4, seat: 0, profession: 'collector', behavior: ['idle'] },
      { id: 'u2', kind: 'monster', hx: 5, hy: 5, seat: 1, species: 'dragon', behavior: ['needsFrozen'] },
      { id: 'u3', kind: 'animal', hx: 6, hy: 6, seat: 'wild', species: 'cattle' },
    ]);
    expect(lifted.report.dropped).toEqual({ unreadExperience: 1 });
    expect(lifted.report.changed).toMatchObject({ unsignedMask: 3 });
  });

  it('lays names, palettes and trades on the groups of their numbers', () => {
    const lifted = liftIni(
      '[misc_humannames]\nsetname 30 100\nsetname 30 101\n' +
        '[misc_humangraphics]\nsetpalette 30 "Hero_Red"\nsetpalette 30 "hero_gold"\n' +
        '[misc_tradeagreement]\ntradeagreement 12 1 4 2 1\ntradeagreement 12 1 0 2 1\ntradeagreement 12 99 4 2 1\n',
    );
    expect(lifted.document.groups).toEqual([
      { id: 'gp30', kind: 'people', name: 't100', palettes: ['hero_red', 'hero_gold'] },
      {
        id: 'gb12',
        kind: 'buildings',
        trades: [{ give: { good: 'wood', amount: 4 }, take: { good: 'stone', amount: 1 } }],
      },
    ]);
    expect([...lifted.texts]).toEqual(['t100']);
    // A trade of no amount and one of a good the content lacks are lost.
    expect(lifted.report.dropped).toEqual({ repeatedRow: 1 });
    expect(lifted.report.lost).toEqual({ valueOutOfRange: 1, nameWithoutRecord: 1 });
  });

  it('loses a name or palette row no group holds, and lays a trade on buildings apart from animals', () => {
    const long = 'a'.repeat(300);
    const lifted = liftIni(
      `[misc_humannames]\nsetname 0 5\n[misc_humangraphics]\nsetpalette 7 "${long}"\n` +
        '[misc_tradeagreement]\ntradeagreement 5 1 4 2 1\n[StaticObjects]\nsetanimal 20 "cattle" "adult" 4 4 5 0\n',
    );
    expect(lifted.document.groups).toEqual([
      { id: 'ga5', kind: 'animals' },
      {
        id: 'gb5',
        kind: 'buildings',
        trades: [{ give: { good: 'wood', amount: 4 }, take: { good: 'stone', amount: 1 } }],
      },
    ]);
    expect(lifted.report.lost).toEqual({ valueOutOfRange: 2 });
  });
});
