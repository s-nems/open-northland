import { describe, expect, it } from 'vitest';
import { liftIni } from '../support/script.js';

const objects = (...lines: string[]) => `[StaticObjects]\n${lines.join('\n')}\n`;

describe('units', () => {
  it('places the kinds in order and names buildings, vehicles and people by unit id', () => {
    const { document } = liftIni(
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
        'sethuman 0 "viking" "collector" 7 7 0 0',
        'attachtovehicle 8 8',
        'marry 6 6 7 7',
        'sethouse 0 "viking headquarters" 0 1 4 4 12',
        'addgoods "wood" 20',
        'addgoods "wood" 5',
        'addgoods 2 3',
        'setvehicle 0 "viking" "handcart" 8 8 9',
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
        group: 'go12',
        // One entry per good: a good stocked twice adds up, and a numeric name is its good.
        stock: [
          { good: 'wood', amount: 25 },
          { good: 'stone', amount: 3 },
        ],
      },
      { id: 'u2', kind: 'building', hx: 14, hy: 4, seat: 0, houseType: 'home_level_00', set: 'viking' },
      {
        id: 'u3',
        kind: 'vehicle',
        hx: 8,
        hy: 8,
        seat: 0,
        tribe: 'viking',
        vehicleType: 'handcart',
        group: 'gv9',
      },
      {
        id: 'u4',
        kind: 'person',
        hx: 6,
        hy: 6,
        seat: 0,
        tribe: 'viking',
        job: 'collector',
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
      // A man posted at a vehicle without boarding it holds no flag.
      {
        id: 'u5',
        kind: 'person',
        hx: 7,
        hy: 7,
        seat: 0,
        tribe: 'viking',
        job: 'collector',
        crews: { vehicle: 'u3' },
      },
      { id: 'u6', kind: 'animal', hx: 10, hy: 10, seat: 'wild', species: 'cattle', group: 'ga13' },
      { id: 'u7', kind: 'animal', hx: 11, hy: 11, seat: 'wild', species: 'butterflies' },
      { id: 'u8', kind: 'signpost', hx: 12, hy: 12, seat: 1 },
    ]);
    expect(document.families).toEqual([{ kind: 'couple', woman: 'u4', man: 'u5' }]);
    expect(document.groups).toEqual([
      { id: 'go12', kind: 'buildings' },
      { id: 'gv9', kind: 'vehicles' },
      { id: 'gp30', kind: 'people' },
      { id: 'ga13', kind: 'animals' },
    ]);
  });

  it('stores a placed unit the content plays as another as that tribe and trade', () => {
    const lifted = liftIni(objects('sethuman 2 "byzantine" "soldier_spear_wooden" 4 4 0 0'));
    expect(lifted.document.units).toMatchObject([{ tribe: 'dragon', job: 'soldier_unarmed' }]);
    expect(lifted.report.changed).toEqual({ legacyUnit: 1 });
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
        'setguide 16 9 9',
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
    // The game joins `sea trader` to a trade that shares its slug with another, which no unit stores.
    const lifted = liftIni(
      objects(
        'sethuman 0 "viking" "sea trader" 900 900 0 0',
        'setvehicle 20 "viking" "oxcart" 4 4 0',
        'sethouse 0 "viking home" 0 1 900 900 0',
      ),
    );
    expect(lifted.document.units).toEqual([]);
    expect(lifted.report.dropped).toEqual({ unitOffMap: 2, unitOfNoSeat: 1 });
    expect(() => liftIni(objects('sethuman 0 "viking" "sea trader" 4 4 0 0'))).toThrow(
      /placed person 1 holds what no unit stores \(nameUnresolved\)/,
    );
  });

  it('keeps an animal of a player that is no seat without an owner, and leaves out any other unit', () => {
    const lifted = liftIni(
      objects(
        'sethouse 17 "viking home" 0 1 4 4 0',
        'sethuman 20 "viking" "collector" 5 5 0 0',
        'setanimal 17 "cattle" "adult" 6 6 0 0',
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

  it('stores fight and catapult experience under their names, summed and held to the integer range', () => {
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
        { track: 'fight', amount: 2147483647 },
      ],
    });
    expect(lifted.report.dropped).toEqual({ unreadExperience: 1 });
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
        id: 'go12',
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
        id: 'go5',
        kind: 'buildings',
        trades: [{ give: { good: 'wood', amount: 4 }, take: { good: 'stone', amount: 1 } }],
      },
    ]);
    expect(lifted.report.lost).toEqual({ valueOutOfRange: 2 });
  });
});
