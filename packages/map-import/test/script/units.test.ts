import { NO_PEOPLE_NAME } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { liftIni } from '../support/script.js';

const objects = (...lines: string[]) => `[StaticObjects]\n${lines.join('\n')}\n`;

describe('units', () => {
  it('places the kinds in order and names buildings, vehicles and people by unit id', () => {
    const { document } = liftIni(
      objects(
        'sethuman 0 "viking" "collector" 6 6 30 4',
        'setproducedgood "wood"',
        'attachtohouse 4 4 1',
        'attachtovehicle 8 8',
        'moveintovehicle',
        'setexpierence 3 40',
        'setexpierence 72 5',
        'sethuman 0 "viking" "collector" 7 7 0 0',
        'marry 6 6 7 7',
        'sethouse 0 "viking headquarters" 0 1 4 4 12',
        'addgoods "wood" 20',
        'addgoods "wood" 5',
        'addgoods 2 3',
        'setvehicle 0 "viking" "handcart" 8 8 9',
        'setanimal 20 "cattle" "adult" 10 10 13 0',
        'setanimal 20 "butterflies" "adult" 11 11 0 0',
        'setguide 1 12 12',
      ),
    );
    expect(document.units).toEqual([
      {
        id: 'u1',
        kind: 'building',
        hx: 4,
        hy: 4,
        seat: 0,
        house: 'viking headquarters',
        level: 0,
        group: 'g1',
        // One entry per good: a good stocked twice adds up, and a numeric name is its good.
        stock: [
          { good: 'wood', count: 25 },
          { good: 'stone', count: 3 },
        ],
      },
      { id: 'u2', kind: 'vehicle', hx: 8, hy: 8, seat: 0, tribe: 'viking', vehicle: 'handcart', group: 'g2' },
      {
        id: 'u3',
        kind: 'person',
        hx: 6,
        hy: 6,
        seat: 0,
        tribe: 'viking',
        job: 'collector',
        group: 'g3',
        behaviour: 4,
        gathers: 'wood',
        attachedTo: ['u1'],
        crews: { vehicle: 'u2', inside: true },
        experience: [
          { track: 'collector_wood', amount: 40 },
          { track: 72, amount: 5 },
        ],
      },
      { id: 'u4', kind: 'person', hx: 7, hy: 7, seat: 0, tribe: 'viking', job: 'collector' },
      { id: 'u5', kind: 'animal', hx: 10, hy: 10, seat: 'wild', species: 'cattle', group: 'g4' },
      { id: 'u6', kind: 'animal', hx: 11, hy: 11, seat: 'wild', species: 'butterflies' },
      { id: 'u7', kind: 'signpost', hx: 12, hy: 12, seat: 1 },
    ]);
    expect(document.families).toEqual([{ kind: 'marry', woman: 'u3', man: 'u4' }]);
    expect(document.groups).toEqual([
      { id: 'g1', kind: 'buildings', number: 12 },
      { id: 'g2', kind: 'vehicles', number: 9 },
      { id: 'g3', kind: 'people', number: 30 },
      { id: 'g4', kind: 'animals', number: 13 },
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
        tribe: NO_PEOPLE_NAME,
        job: NO_PEOPLE_NAME,
        group: 'g1',
        behaviour: 8315,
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
    [
      'an animal with the number of a house',
      'sethouse 0 "viking home" 0 1 4 4 6\nsetanimal 20 "cattle" "adult" 6 6 6 0',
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

  it('keeps a unit of a player that is no seat without an owner', () => {
    const lifted = liftIni(
      objects('sethouse 17 "viking home" 0 1 4 4 0', 'sethuman 20 "viking" "collector" 5 5 0 0'),
    );
    expect(lifted.document.units.map((unit) => unit.seat)).toEqual(['wild', 'wild']);
    expect(lifted.report.changed).toEqual({ ownerless: 1 });
  });

  it('lays names, palettes and trades on the groups of their numbers', () => {
    const lifted = liftIni(
      '[misc_humannames]\nsetname 30 100\nsetname 30 101\n' +
        '[misc_humangraphics]\nsetpalette 30 "Hero_Red"\nsetpalette 30 "hero_gold"\n' +
        '[misc_tradeagreement]\ntradeagreement 12 1 4 2 1\ntradeagreement 12 1 0 2 1\ntradeagreement 12 99 4 2 1\n',
    );
    expect(lifted.document.groups).toEqual([
      { id: 'g1', kind: 'people', number: 30, name: 't100', palettes: ['hero_red', 'hero_gold'] },
      {
        id: 'g2',
        kind: 'buildings',
        number: 12,
        trades: [{ give: 'wood', giveAmount: 4, take: 'stone', takeAmount: 1 }],
      },
    ]);
    expect([...lifted.texts]).toEqual(['t100']);
    // A trade the typed form cannot hold keeps its numbers, in the source's order.
    expect(lifted.document.unparsed).toEqual([
      { section: 'misc_tradeagreement', key: 'tradeagreement', values: ['12', '1', '0', '2', '1'], at: 1 },
      { section: 'misc_tradeagreement', key: 'tradeagreement', values: ['12', '99', '4', '2', '1'], at: 1 },
    ]);
    expect(lifted.report.dropped).toEqual({ repeatedRow: 1 });
    expect(lifted.report.unparsed).toEqual({ valueOutOfRange: 1, nameWithoutRecord: 1 });
  });

  it('keeps a name, palette or trade row no group holds, and makes no group for it', () => {
    const long = 'a'.repeat(300);
    const lifted = liftIni(
      `[misc_humannames]\nsetname 0 5\n[misc_humangraphics]\nsetpalette 7 "${long}"\n` +
        '[misc_tradeagreement]\ntradeagreement 5 1 4 2 1\n[StaticObjects]\nsetanimal 20 "cattle" "adult" 4 4 5 0\n',
    );
    expect(lifted.document.groups).toEqual([{ id: 'g1', kind: 'animals', number: 5 }]);
    expect(lifted.document.unparsed).toEqual([
      { section: 'misc_humannames', key: 'setname', values: ['0', '5'] },
      { section: 'misc_humangraphics', key: 'setpalette', values: ['7', long] },
      { section: 'misc_tradeagreement', key: 'tradeagreement', values: ['5', '1', '4', '2', '1'], at: 0 },
    ]);
    expect(lifted.report.unparsed).toEqual({ valueOutOfRange: 2, groupOfOtherKind: 1 });
  });
});
