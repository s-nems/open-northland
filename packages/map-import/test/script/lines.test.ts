import { UINT32_MAX } from '@open-northland/data';
import {
  CHEST_CONTENTS,
  lowerScript,
  MAX_LABEL_CHARS,
  maskNames,
  tintColour,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { liftWarnings, type ResolvedLine, type UntypedReason } from '../../src/script/report.js';
import { CONVERSION_VIEW, DUSK, DUSK_ENTRY } from '../support/maps.js';
import { liftIni, ruleOf } from '../support/script.js';

/** The rules of the lifted document, in run order. */
const rulesOf = (ini: string) => liftIni(ini).document.folders.flatMap((folder) => folder.rules);

describe('typed lines', () => {
  it('stores a profession line of a soldier class as the soldier, without his weapon', () => {
    const [rule] = rulesOf(ruleOf('goal "TimeGone" 1', 'result "AllowJob" 0 "viking" "soldier_sword_short"'));
    expect(rule?.actions).toEqual([
      { kind: 'allowProfession', seat: 0, figure: { tribe: 'viking', profession: 'soldier' } },
    ]);
  });

  it('stores a line as the fields of its opcode, naming places and groups by id', () => {
    const { document } = liftIni(
      ruleOf(
        'goal "FindPosByHumans" 200 12 8 10',
        'goal "FindPosByHumans" 200 12 8 10',
        'result "SetHumanX" 3 "viking" "soldier_sword_short" 6 4 201 0 8',
      ),
    );
    const [rule] = document.folders[0]?.rules ?? [];
    // The same node and range make one area, the same number one group.
    expect(rule?.conditions).toEqual([
      { kind: 'groupInArea', group: 'gp200', area: 'a1' },
      { kind: 'groupInArea', group: 'gp200', area: 'a1' },
    ]);
    expect(rule?.actions).toEqual([
      {
        kind: 'spawnPeople',
        seat: 3,
        // The roster lists no seat 3, so the figure names its people.
        figure: { tribe: 'viking', profession: 'soldier', weapon: 'sword_short' },
        point: 'p1',
        into: 'gp201',
        behavior: [],
        count: 8,
      },
    ]);
    expect(document.places).toEqual([
      { id: 'a1', kind: 'area', hx: 12, hy: 8, range: 10 },
      { id: 'p1', kind: 'point', hx: 6, hy: 4 },
    ]);
    expect(document.groups).toEqual([
      { id: 'gp200', kind: 'people' },
      { id: 'gp201', kind: 'people' },
    ]);
  });

  it('writes the named forms of a group, an area and player 20, and the slug of a numeric name', () => {
    const [rule] = rulesOf(
      ruleOf(
        'goal "BuildHumans" 0 "collector" 3 12345',
        'goal "GoodsGlobal" 0 2 50',
        'result "ExploreArea" 0 0 14 6',
        'result "SetAnimal" 20 "cattle" "collector" 5 5 0 0',
        'result "SetAnimal" 20 "cattle" "baby_animal" 5 5 0 0',
        'result "InfoShowString" 20 1 7',
        'result "SetGuiMarker" 2 0 0',
        'result "ChangeAnimalPlayerIdInArea" 20 "cattle" 5 5 3 0 1',
        'result "RemoveHumans" 0',
        'result "ChangeMissionIdOfVehicles" 40 0',
      ),
    );
    const calf = {
      kind: 'spawnAnimal',
      seat: 'wild',
      species: 'cattle',
      point: 'p1',
      into: 'none',
      behavior: [],
    };
    expect(rule?.conditions).toEqual([
      { kind: 'personCount', seat: 0, identity: { profession: 'collector' }, count: 3, into: 'keep' },
      { kind: 'goodsAmount', seat: 0, good: 'stone', amount: 50 },
    ]);
    expect(rule?.actions).toEqual([
      { kind: 'revealArea', seat: 0, area: 'wholeMap' },
      // An animal is young at the young animal's job and grown at any other.
      { ...calf, age: 'adult' },
      { ...calf, age: 'young' },
      { kind: 'showInfoText', seat: 'every', infoLine: 1, text: 't7' },
      { kind: 'setScreenMarker', marker: 2, point: 'clear' },
      {
        kind: 'transferAnimalsInArea',
        from: 'wild',
        species: 'cattle',
        area: 'a1',
        limit: 'all',
        to: 1,
      },
      // No group is `none` where a line gives one; where it reads one, the units of its kind never given
      // a group.
      { kind: 'removeGroup', group: 'untaggedPeople' },
      { kind: 'regroupVehicles', vehicles: 'gv40', into: 'none' },
    ]);
  });

  it('stores a number past what the game tells apart as the last value it does', () => {
    const lifted = liftIni(
      ruleOf(
        // Original behavior: these conditions need one match even when asked for none.
        'goal "Population" 0 0',
        'goal "BuildHouses" 0 "viking home" -2 0',
        // A condition asked for fewer than none holds as one asked for none does.
        'goal "NumberOfGoodsTraded" 0 1 -4',
        'goal "TimeGone" -5',
        'result "SetWeather" 4 4 2 1 500',
        'result "SetLandscape" 4 4 "tree pine" -1 0',
        // A mask of every bit, written as the signed number the game reads the same bits of.
        'result "SetRandomChestOnRandomPos" -1',
      ),
    );
    const [rule] = lifted.document.folders[0]?.rules ?? [];
    expect(rule?.conditions).toEqual([
      { kind: 'inhabitantCount', seat: 0, count: 1 },
      { kind: 'buildingCount', seat: 0, houseType: 'home_level_00', count: 1, into: 'none' },
      { kind: 'tradedGoodsAmount', seat: 0, from: 1, amount: 0 },
      { kind: 'timePassed', seconds: 0 },
    ]);
    expect(rule?.actions).toMatchObject([
      { kind: 'setWeather', density: 10000 },
      { kind: 'placeObject', size: 255 },
      { kind: 'dropChest', chestContents: maskNames(CHEST_CONTENTS, UINT32_MAX), point: 'anywhere' },
    ]);
    expect(lifted.report.untypedLines).toEqual({});
    expect(lifted.report.changed).toMatchObject({ neededOne: 2, clampedValue: 4, unsignedMask: 1 });
  });

  it('stores an end with a film past the campaign film slots as the end without a film', () => {
    const lifted = liftIni(
      ruleOf('result "Mission quit and play video" 15', 'result "Mission quit and play video" 16'),
    );
    expect(lifted.document.folders[0]?.rules[0]?.actions).toEqual([
      { kind: 'endMapWithFilm', film: 15 },
      { kind: 'endMap' },
    ]);
    expect(lifted.report.changed).toEqual({ filmlessEnd: 1 });
  });

  it('stores a spawned unit the content plays as another, and a retired trade as its replacement', () => {
    const lifted = liftIni(
      ruleOf(
        'result "SetHuman" 1 "byzantine" "soldier_spear_wooden" 4 4 0 0',
        'result "SetHuman" 1 "viking" "soldier_saber_short" 4 4 0 0',
        'result "SetHuman" 1 "viking" 36 4 4 0 0',
        'goal "BuildHumans" 1 "soldier_spear_wooden" 1 0',
      ),
    );
    const [rule] = lifted.document.folders[0]?.rules ?? [];
    const swordsman = { tribe: 'viking', profession: 'soldier', weapon: 'sword_short' };
    expect(rule?.actions.map((line) => (line.kind === 'spawnPeople' ? line.figure : line))).toEqual([
      { species: 'dragon' },
      swordsman,
      swordsman,
    ]);
    // Only a spawn moves: a trade named anywhere else keeps meaning that trade.
    expect(rule?.conditions).toEqual([
      {
        kind: 'personCount',
        seat: 1,
        identity: { profession: 'soldier', weapon: 'spear_wooden' },
        count: 1,
        into: 'none',
      },
    ]);
    expect(lifted.report.changed).toMatchObject({ legacyUnit: 1 });
  });

  it("stores an animal's age by the job it spawns with, and a sound by its name", () => {
    const lifted = liftIni(
      ruleOf(
        'result "SetAnimal" 20 "cattle" "baby_animal" 5 5 0 0',
        'result "SetAnimal" 20 "cattle" "adult_animal" 5 5 0 0',
        'result "SetAnimal" 20 "cattle" "collector" 5 5 0 0',
        'result "PlaySound" 56 5 5',
      ),
    );
    const [rule] = lifted.document.folders[0]?.rules ?? [];
    expect(
      rule?.actions.map((line) => ('age' in line ? line.age : 'sound' in line ? line.sound : null)),
    ).toEqual(['young', 'adult', 'adult', 'openWoodenChest']);
    // Original behavior: an animal of any other job spawns grown.
    expect(lifted.report.changed).toMatchObject({ grownAnimal: 1 });
  });

  it('stores a chest a line lays with its contents, and one of a number the chest table lacks as an object', () => {
    const [rule] = rulesOf(
      ruleOf(
        'result "SetLandscape" 4 4 "chest wooden" 51 1',
        'result "SetLandscape" 4 4 "chest wooden" 66 1',
        'result "SetLandscape" 4 4 "tree pine" 51 1',
      ),
    );
    expect(rule?.actions).toEqual([
      { kind: 'placeChest', point: 'p1', object: 'chest wooden', contents: 'anyHousePaper', force: true },
      { kind: 'placeObject', point: 'p1', object: 'chest wooden', size: 66, force: true },
      { kind: 'placeObject', point: 'p1', object: 'tree pine', size: 51, force: true },
    ]);
  });

  it('stores a line of each opcode a kind picks among with the values that pick that opcode', () => {
    const lifted = liftIni(
      ruleOf(
        'goal "CheckNumberOfWildAnimals" "cattle" 2',
        'goal "SoldiersDied" 0 3',
        'goal "NumberOfHumansKilled" 0 3',
        'result "SetImportHumanFlag" 5 1',
        'result "RemoveHPsOfHousesInArea" 0 4 4 3 50',
        // Original behavior: group 0 spares every building never given a group.
        'result "RemoveHPsOfHousesInAreaX" 0 4 4 3 50 0',
        `result "SetVertexColorOnLand" 4 4 3 ${DUSK_ENTRY}`,
        'result "SetMapAreaMarkerMagic" 4 4 3 1 2',
        'result "RemoveFX1LandscapeInArea" 4 4 3',
        // Original behavior: the line clears one ring short of its range, the circle stored.
        'result "RemoveLandscapesInArea" 4 4 3',
      ),
    );
    const [rule] = lifted.document.folders[0]?.rules ?? [];
    expect(rule?.conditions).toEqual([
      { kind: 'animalCount', seat: 'wild', species: 'cattle', count: 2 },
      { kind: 'casualtyCount', seat: 0, count: 3, tally: 'soldiersLost' },
      { kind: 'casualtyCount', seat: 0, count: 3, tally: 'peopleKilled' },
    ]);
    const damage = { kind: 'damageBuildingsInArea', seat: 0, area: 'a1', hitpoints: 50, except: 'none' };
    expect(rule?.actions).toEqual([
      { kind: 'setPeopleBehavior', people: 'gp5', behavior: ['imported'], active: true },
      damage,
      { ...damage, except: 'untaggedBuildings' },
      { kind: 'tintArea', area: 'a1', tint: tintColour(DUSK), landOnly: true },
      { kind: 'setAreaMarkers', area: 'a1', placed: true, step: 2, style: 'magicCircle' },
      { kind: 'removeObjectsInArea', area: 'a1', objects: 'fogAndWaterfalls' },
      { kind: 'removeObjectsInArea', area: 'a2', objects: 'all' },
    ]);
    expect(lifted.document.places).toContainEqual({ id: 'a2', kind: 'area', hx: 4, hy: 4, range: 2 });
    expect(lifted.report.changed).toEqual({});
  });

  it('types a name only as a slug that leads back to the record it names', () => {
    const lifted = liftIni(ruleOf('goal "BuildVehicles" 0 "oxcart" 1 0', 'goal "BuildVehicles" 0 6 1 0'));
    // The slug `oxcart` names the cart of type 2, so the cart of type 6 has no slug to be stored by.
    expect(lifted.document.folders[0]?.rules[0]?.conditions).toEqual([
      { kind: 'vehicleCount', seat: 0, vehicleType: 'oxcart', count: 1, into: 'none' },
      { kind: 'never' },
    ]);
    expect(lifted.report.untypedLines).toEqual({ nameUnresolved: 1 });
  });

  it("names the tribe of a figure and of a vehicle only where it is not its seat's own", () => {
    const [rule] = rulesOf(
      '[playerdata]\nplayer 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_BLUE\n' +
        ruleOf(
          'goal "JobEnabled" 0 "viking" "collector"',
          'result "SetHuman" 0 "viking" "collector" 4 4 0 0',
          'result "SetHuman" 0 "frank" "woman" 4 4 0 0',
          'result "SetHuman" 0 "viking" "hero_sword_bjarni" 4 4 0 0',
          'result "SetHuman" 0 "dragon" "soldier_unarmed" 4 4 0 0',
          'result "SetVehicle" 0 "viking" "handcart" 4 4 0 0',
          'result "SetVehicle" 0 "frank" "handcart" 4 4 0 0',
          'result "SetVehicle" 1 "viking" "handcart" 4 4 0 0',
        ),
    );
    expect(rule?.conditions).toEqual([
      { kind: 'professionDiscovered', seat: 0, figure: { profession: 'collector' } },
    ]);
    expect(rule?.actions.map((line) => ('figure' in line ? line.figure : line))).toEqual([
      { profession: 'collector' },
      { tribe: 'frank', profession: 'civilian', sex: 'female' },
      // A hero names his people, his seat's own too.
      { tribe: 'viking', profession: 'hero', hero: 'bjarni' },
      { species: 'dragon' },
      {
        kind: 'spawnVehicle',
        seat: 0,
        vehicleType: 'handcart',
        point: 'p1',
        into: 'none',
        withCaptain: false,
      },
      {
        kind: 'spawnVehicle',
        seat: 0,
        tribe: 'frank',
        vehicleType: 'handcart',
        point: 'p1',
        into: 'none',
        withCaptain: false,
      },
      // The roster lists no seat 1.
      {
        kind: 'spawnVehicle',
        seat: 1,
        tribe: 'viking',
        vehicleType: 'handcart',
        point: 'p1',
        into: 'none',
        withCaptain: false,
      },
    ]);
  });

  it('reads missing tokens as 0 and drops surplus ones, as the game decodes the line', () => {
    const lifted = liftIni(ruleOf('goal "TimeGone"', 'goal "TimeGone" 30 99'));
    expect(lifted.document.folders[0]?.rules[0]?.conditions).toEqual([
      { kind: 'timePassed', seconds: 0 },
      { kind: 'timePassed', seconds: 30 },
    ]);
    expect(lifted.report.changed).toEqual({ tokenCount: 2 });
  });

  it("keeps a group's number in its id, one prefix per number space, and stores no group of the number `keep` names", () => {
    const lifted = liftIni(
      ruleOf(
        'goal "HumansDied" 5',
        'goal "VehiclesDied" 5',
        'goal "HousesDied" 5',
        'goal "HumansDied" 12345',
        'goal "HousesDied" 12345',
      ),
    );
    expect(lifted.document.folders[0]?.rules[0]?.conditions).toEqual([
      { kind: 'groupGone', group: 'gp5' },
      { kind: 'groupGone', group: 'gv5' },
      { kind: 'groupGone', group: 'gb5' },
      { kind: 'always' },
      { kind: 'always' },
    ]);
    expect(lifted.report.untypedLines).toEqual({ valueOutOfRange: 2 });
    expect(lifted.document.groups.map(({ id }) => id)).toEqual(['gp5', 'gv5', 'gb5']);
  });

  it('stores the number `keep` names on a vehicle or building count as `keep`, its matches kept in their groups', () => {
    const lifted = liftIni(
      ruleOf('goal "BuildVehicles" 0 "oxcart" 1 12345', 'goal "BuildHouses" 0 "viking home" 1 12345'),
    );
    expect(lifted.document.folders[0]?.rules[0]?.conditions).toEqual([
      { kind: 'vehicleCount', seat: 0, vehicleType: 'oxcart', count: 1, into: 'keep' },
      { kind: 'buildingCount', seat: 0, houseType: 'home_level_00', count: 1, into: 'keep' },
    ]);
    expect(lifted.report.changed).toEqual({ keptGroups: 2 });
    expect(lifted.document.groups).toEqual([]);
  });

  it('gives the animals and the buildings a number names each a group of their own', () => {
    const { document } = liftIni(
      ruleOf('goal "AnimalsDied" 7', 'goal "AnimalsDied" 8', 'goal "HousesDied" 8', 'goal "HousesDied" 9'),
    );
    expect(document.groups.map(({ id, kind }) => [id, kind])).toEqual([
      ['ga7', 'animals'],
      ['ga8', 'animals'],
      ['gb8', 'buildings'],
      ['gb9', 'buildings'],
    ]);
  });
});

describe('a line no typed line holds', () => {
  type Became = ResolvedLine['became'];
  const UNTYPED: readonly (readonly [UntypedReason, string, readonly string[], Became])[] = [
    [
      'unknownOpcode',
      'result "SetLandspace" 4 6 "tree pine" 1',
      ['SetLandspace', '4', '6', 'tree pine', '1'],
      'dropped',
    ],
    // A line of our own is no original line: an original script naming it reads it as unknown.
    ['unknownOpcode', 'result "EquipHumans" 5 "mead"', ['EquipHumans', '5', 'mead'], 'dropped'],
    ['unknownOpcode', 'goal "False"', ['False'], 'always'],
    ['notRun', 'result "CloseMap" 3 2', ['CloseMap', '3', '2'], 'dropped'],
    // Original behavior: a condition whose name the game does not know is met.
    [
      'unknownOpcode',
      'goal "NumberOfHumansNearPos" 0 4 4 3 1',
      ['NumberOfHumansNearPos', '0', '4', '4', '3', '1'],
      'always',
    ],
    [
      'nameUnresolved',
      'goal "BuildHumans" 0 "no such job" 1 0',
      ['BuildHumans', '0', 'no such job', '1', '0'],
      'never',
    ],
    ['nameUnresolved', 'goal "GoodsGlobal" 0 999 1', ['GoodsGlobal', '0', '999', '1'], 'never'],
    [
      'nameUnresolved',
      'result "SetHouse" 0 "viking home" 7 1 4 4 0',
      ['SetHouse', '0', 'viking home', '7', '1', '4', '4', '0'],
      'dropped',
    ],
    // A pair the tribe does not offer, and a job no person has.
    [
      'figureNotPlayed',
      'result "SetHuman" 0 "dragon" "collector" 4 4 0 0',
      ['SetHuman', '0', 'dragon', 'collector', '4', '4', '0', '0'],
      'dropped',
    ],
    [
      'figureNotPlayed',
      'goal "BuildHumans" 0 "vehicle_cart" 1 0',
      ['BuildHumans', '0', 'vehicle_cart', '1', '0'],
      'never',
    ],
    ['playerNotASeat', 'goal "Population" 21 0', ['Population', '21', '0'], 'never'],
    ['playerNotASeat', 'result "ExploreArea" 110 4 4 2', ['ExploreArea', '110', '4', '4', '2'], 'dropped'],
    // Script player 20 is no seat where the field has no named form for it.
    ['playerNotASeat', 'result "ExploreArea" 20 4 4 2', ['ExploreArea', '20', '4', '4', '2'], 'dropped'],
    ['ruleOutOfScript', 'goal "CheckMission" 1', ['CheckMission', '1'], 'never'],
    ['ruleOutOfScript', 'result "ActivateMission" 14', ['ActivateMission', '14'], 'dropped'],
    [
      'stanceUnreadable',
      'result "SetDiplomacy" 0 1 "allied"',
      ['SetDiplomacy', '0', '1', 'allied'],
      'dropped',
    ],
    [
      'stanceUnreadable',
      'goal "DiplomacyState" 0 1 "allied"',
      ['DiplomacyState', '0', '1', 'allied'],
      'never',
    ],
    // A count that compares once after counting holds at once when asked for none, whoever it counts for.
    ['playerNotASeat', 'goal "NumberOfHumansDied" 99 0', ['NumberOfHumansDied', '99', '0'], 'always'],
    [
      'playerNotASeat',
      'goal "NumberOfGoodsInArea" 99 "stone" -2 4 4 3',
      ['NumberOfGoodsInArea', '99', 'stone', '-2', '4', '4', '3'],
      'always',
    ],
    ['playerNotASeat', 'goal "NumberOfHumansDied" 99 1', ['NumberOfHumansDied', '99', '1'], 'never'],
    [
      'valueOutOfRange',
      'goal "TimeGone" 99999999999999999999',
      ['TimeGone', '99999999999999999999'],
      'never',
    ],
    ['valueOutOfRange', 'goal "PayTribute" 40', ['PayTribute', '40'], 'never'],
    ['valueOutOfRange', 'result "SetExternalFlag" 0 100 1', ['SetExternalFlag', '0', '100', '1'], 'dropped'],
    ['valueOutOfRange', 'goal "FindPosByHumans" -3 4 4 2', ['FindPosByHumans', '-3', '4', '4', '2'], 'never'],
    // A sound the game names no sound by.
    ['valueOutOfRange', 'result "PlaySound" 5663 4 4', ['PlaySound', '5663', '4', '4'], 'dropped'],
    [
      'valueOutOfRange',
      'result "SetVertexColor" 4 4 2 256',
      ['SetVertexColor', '4', '4', '2', '256'],
      'dropped',
    ],
    [
      'valueOutOfRange',
      'result "SetHouseOverlayState" 9 10 1',
      ['SetHouseOverlayState', '9', '10', '1'],
      'dropped',
    ],
    [
      'valueOutOfRange',
      'result "Mission quit and play video" -1',
      ['Mission quit and play video', '-1'],
      'dropped',
    ],
    // Nothing carries such a number, so nothing of the group is left.
    ['valueOutOfRange', 'goal "HumansDied" -3', ['HumansDied', '-3'], 'always'],
  ];

  it.each(UNTYPED)('resolves a line for %s: %s', (reason, line, tokens, became) => {
    const lifted = liftIni(ruleOf(line));
    const [rule] = lifted.document.folders[0]?.rules ?? [];
    const list = line.startsWith('goal') ? 'conditions' : 'actions';
    // An action the game does nothing for is left out; a condition stays, since a rule counts them.
    expect(rule?.actions).toEqual([]);
    expect(rule?.conditions).toEqual(became === 'dropped' ? [] : [{ kind: became }]);
    expect(lifted.report.untypedLines).toEqual({ [reason]: 1 });
    expect(lifted.report.resolvedLines).toEqual([{ rule: 0, list, tokens, reason, became }]);
    // Such a line names nothing, so it leaves no place, group, signal or tribute behind.
    const { places, groups, signals, tributes } = lifted.document;
    expect([places, groups, signals, tributes]).toEqual([[], [], [], []]);
  });

  it("keeps the count of a rule's conditions, which `any`, `half` and `none` count", () => {
    const lifted = liftIni(
      ruleOf('successfullif 2', 'goal "Population" 1001 0', 'goal "TimeGone" 5', 'goal "NoSuchGoal" 1'),
    );
    expect(lifted.document.folders[0]?.rules[0]).toMatchObject({
      require: 'half',
      conditions: [{ kind: 'never' }, { kind: 'timePassed', seconds: 5 }, { kind: 'always' }],
    });
  });

  it('names each such line in the warnings of the conversion', () => {
    const lifted = liftIni(ruleOf('goal "NoSuchGoal" 1', 'result "Disable All"'));
    expect(liftWarnings(lifted.report)).toEqual([
      'script lines no typed line holds: unknownOpcode 2',
      'rule 0, conditions: ["NoSuchGoal","1"] (unknownOpcode) stored as always',
      'rule 0, actions: ["Disable All"] (unknownOpcode) left out',
    ]);
  });

  it('reads the goals of each kind of group as one kind, the group naming the goal it ran', () => {
    const lifted = liftIni(
      ruleOf(
        'goal "HumansDied" 5',
        'goal "VehiclesDied" 6',
        'goal "HousesDied" 7',
        'goal "AnimalsDied" 8',
        'goal "FindHumansByVehicles" 6 5 3',
      ),
    );
    expect(lifted.document.groups.map(({ id, kind }) => [id, kind])).toEqual([
      ['gp5', 'people'],
      ['gv6', 'vehicles'],
      ['gb7', 'buildings'],
      ['ga8', 'animals'],
    ]);
    expect(lifted.document.folders[0]?.rules[0]?.conditions).toEqual([
      { kind: 'groupGone', group: 'gp5' },
      { kind: 'groupGone', group: 'gv6' },
      { kind: 'groupGone', group: 'gb7' },
      { kind: 'groupGone', group: 'ga8' },
      { kind: 'groupNear', group: 'gv6', otherGroup: 'gp5', range: 3 },
    ]);
    const [rule] = lowerScript(lifted.document, CONVERSION_VIEW.joins).script.missions;
    expect(rule?.goals.map((goal) => goal.opcode)).toEqual([
      'HumansDied',
      'VehiclesDied',
      'HousesDied',
      'AnimalsDied',
      'FindHumansByVehicles',
    ]);
  });

  it('reads group 0 where a line reads a group as the units of its kind never given one', () => {
    const lifted = liftIni(
      ruleOf(
        'goal "VehiclesDied" 0',
        'goal "IsHumanInVehicle" 0 40',
        'goal "IsHumanInVehicle" 7 0',
        'goal "CheckHumanJob" 0 "collector"',
        'result "ChangeMissionIdOfVehicles" 0 3',
        'result "SetHouseBehaviourFlag" 0 1 1',
        'result "RemoveHPsOfHousesInAreaX" 0 4 4 2 5 0',
        'result "RemoveHPsOfHousesInArea" 0 4 4 2 5',
      ),
    );
    const [rule] = lifted.document.folders[0]?.rules ?? [];
    expect(rule?.conditions).toEqual([
      { kind: 'groupGone', group: 'untaggedVehicles' },
      { kind: 'peopleAboard', people: 'untaggedPeople', vehicles: 'gv40' },
      { kind: 'peopleAboard', people: 'gp7', vehicles: 'untaggedVehicles' },
      { kind: 'peopleHaveProfession', people: 'untaggedPeople', identity: { profession: 'collector' } },
    ]);
    expect(rule?.actions).toMatchObject([
      { kind: 'regroupVehicles', vehicles: 'untaggedVehicles', into: 'gv3' },
      { kind: 'setBuildingBehavior', buildings: 'untaggedBuildings' },
      { kind: 'damageBuildingsInArea', except: 'untaggedBuildings' },
      { kind: 'damageBuildingsInArea', except: 'none' },
    ]);
    expect(lifted.report.untypedLines).toEqual({});
    const [lowered] = lowerScript(lifted.document, CONVERSION_VIEW.joins).script.missions;
    expect(lowered?.goals.map((goal) => goal.opcode)).toEqual([
      'VehiclesDied',
      'IsHumanInVehicle',
      'IsHumanInVehicle',
      'CheckHumanJob',
    ]);
    expect(
      lowered?.results.map((result) => [result.opcode, 'objectId' in result ? result.objectId : undefined]),
    ).toEqual([
      ['ChangeMissionIdOfVehicles', undefined],
      ['SetHouseBehaviourFlag', 0],
      ['RemoveHPsOfHousesInAreaX', 0],
      ['RemoveHPsOfHousesInArea', undefined],
    ]);
  });

  it('keeps the buildings and the animals of one number in groups apart', () => {
    const lifted = liftIni(
      `[StaticObjects]\nsetanimal 20 "cattle" "adult" 4 4 5 0\n${ruleOf('goal "HousesDied" 5', 'goal "AnimalsDied" 5')}`,
    );
    expect(lifted.document.folders[0]?.rules[0]?.conditions).toEqual([
      { kind: 'groupGone', group: 'gb5' },
      { kind: 'groupGone', group: 'ga5' },
    ]);
    expect(lifted.document.groups.map((group) => group.id).sort()).toEqual(['ga5', 'gb5']);
    expect(lifted.report.untypedLines).toEqual({});
  });
});

describe('rules', () => {
  it('numbers rules by their place and turns a self-activation into repeat', () => {
    const rules = rulesOf(
      `${ruleOf('goal "TimeGone" 60', 'result "ActivateMission" 1', 'result "ActivateMission" 0')}` +
        '[MissionData]\nactive 1\nvisible 1\nsuccessfullif 2\ndescription 4\n' +
        'result "ActivateMission" 1\nresult "MissionWon" 0\natak 3\n',
    );
    expect(rules).toEqual([
      {
        id: 'r0',
        label: 'rule',
        require: 'all',
        conditions: [{ kind: 'timePassed', seconds: 60 }],
        actions: [{ kind: 'switchOnRule', rule: 'r1' }],
        repeat: true,
      },
      {
        id: 'r1',
        active: true,
        visible: true,
        objective: 't4',
        require: 'half',
        conditions: [],
        // A self-activation before the last action repeats the rule too.
        actions: [{ kind: 'winMatch', seat: 0 }],
        repeat: true,
      },
    ]);
  });

  it('cuts a label to its length, loses a description that is no text and drops a stray line', () => {
    const long = 'x'.repeat(300);
    const lifted = liftIni(`[MissionData]\ndebuginfo "${long}"\ndescription -7\natak 3\n`);
    expect(lifted.document.folders[0]?.rules).toEqual([
      { id: 'r0', label: 'x'.repeat(MAX_LABEL_CHARS), require: 'all', conditions: [], actions: [] },
    ]);
    expect(lifted.report.changed).toEqual({ labelCut: 1 });
    expect(lifted.report.lost).toEqual({ ruleHeaderOutOfRange: 1 });
    expect(lifted.report.dropped).toEqual({ undecodedLine: 1 });
  });

  it('stores a rule the game holds for no count as one that requires all of its conditions and `never`', () => {
    const lifted = liftIni(
      '[MissionData]\nactive 1\nvisible 1\ndescription 4\nsuccessfullif 9\n' +
        'goal "BuildHumans" 0 "collector" 3 7\nresult "MissionWon" 0\n',
    );
    // Its conditions are still judged, it lists its objective, and a probe of it answers false.
    expect(lifted.document.folders[0]?.rules).toEqual([
      {
        id: 'r0',
        active: true,
        visible: true,
        objective: 't4',
        require: 'all',
        conditions: [
          { kind: 'personCount', seat: 0, identity: { profession: 'collector' }, count: 3, into: 'gp7' },
          { kind: 'never' },
        ],
        actions: [{ kind: 'winMatch', seat: 0 }],
      },
    ]);
    expect(lifted.report.changed).toEqual({ ruleNeverHolds: 1 });
    expect(liftWarnings(lifted.report)).toEqual([]);
  });
});
