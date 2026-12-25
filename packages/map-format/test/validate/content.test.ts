import { describe, expect, it } from 'vitest';
import { encodeIndexSet, encodeLane } from '../../src/terrain/lanes.js';
import { validateMap } from '../../src/validate/validate.js';
import { computerSeat } from '../computer-seat.js';
import {
  draft,
  filesOf,
  meta,
  NAMES,
  originalMeta,
  PACK,
  PERSON,
  refusalsOf,
  rule,
  SEAT,
  SWORDSMAN,
  script,
  scriptWithRules,
  terrain,
  warningsOf,
} from './fixture.js';

const refused = (fields: Record<string, unknown>) => refusalsOf(draft({ script: script(fields) }));
/** The cells of the fixture's 2 x 2 terrain. */
const CELLS = 4;
/** A line that puts up a building, less the building. */
const SPAWN = { kind: 'spawnBuilding', seat: 0, built: true, point: 'p1', into: 'none' };
/** A placed building, less its id and the building. */
const PLACED = { kind: 'building', hx: 2, hy: 2, seat: 0 };
const HOUSE = { ...PLACED, id: 'u2', houseType: 'headquarters', set: 'viking', variant: 'ship' };

describe('content name stage', () => {
  it('checks a custom item ground good name', () => {
    const result = validateMap(
      filesOf(
        draft({
          meta: meta({
            items: [
              {
                id: 'custom-ground-good',
                typeId: 1001,
                name: 'Bad Ground',
                base: 'shoes',
                slot: 'boots',
                icon: { kind: 'good', good: 'shoes' },
                ground: { kind: 'good', good: 'martian' },
              },
            ],
          }),
        }),
      ),
      NAMES,
    );
    expect(result.ok ? [] : result.refusals).toEqual([
      {
        reason: 'contentNames.missing',
        document: 'meta',
        subMap: null,
        path: ['items', 0, 'ground', 'good'],
        params: { kind: 'good', name: 'martian', pack: PACK },
      },
    ]);
  });

  it('accepts a custom item ground graphic that names another custom item', () => {
    const result = validateMap(
      filesOf(
        draft({
          meta: meta({
            items: [
              {
                id: 'custom-base',
                typeId: 1001,
                name: 'Base Item',
                base: 'shoes',
                slot: 'boots',
                icon: { kind: 'good', good: 'shoes' },
              },
              {
                id: 'custom-other',
                typeId: 1002,
                name: 'Other Item',
                base: 'shoes',
                slot: 'boots',
                icon: { kind: 'good', good: 'shoes' },
                ground: { kind: 'good', good: 'custom-base' },
              },
            ],
          }),
        }),
      ),
      NAMES,
    );
    expect(result.ok ? [] : result.refusals).toEqual([]);
  });

  it('refuses a custom item ground picture that is not among the map files', () => {
    const result = validateMap(
      filesOf(
        draft({
          meta: meta({
            items: [
              {
                id: 'custom-ground-pic',
                typeId: 1001,
                name: 'Missing Picture',
                base: 'shoes',
                slot: 'boots',
                icon: { kind: 'good', good: 'shoes' },
                ground: { kind: 'picture', asset: '0123456789abcdef' },
              },
            ],
          }),
        }),
      ),
      NAMES,
    );
    expect(result.ok ? [] : result.refusals).toEqual([
      {
        reason: 'references.dangling',
        document: 'meta',
        subMap: null,
        path: ['items', 0, 'ground', 'asset'],
        params: { id: '0123456789abcdef' },
      },
    ]);
  });

  it('names a missing name with its kind and the pack the map was checked against', () => {
    const result = validateMap(
      filesOf(draft({ script: script({ seats: [{ ...SEAT, tribe: 'martian' }] }) })),
      NAMES,
    );
    expect(result.ok ? [] : result.refusals).toMatchObject([
      { reason: 'contentNames.missing', params: { kind: 'tribe', name: 'martian', pack: PACK } },
    ]);
  });

  it('checks the people, building and good names of meta.balance', () => {
    const placed = (result: ReturnType<typeof validateMap>) =>
      result.ok
        ? []
        : result.refusals.map(
            (refusal) =>
              `${refusal.reason} @ ${[refusal.subMap, refusal.document].filter((part) => part !== null).join('/')} ${refusal.path.join('.')}`,
          );
    const result = validateMap(
      filesOf(
        draft({
          meta: meta({
            balance: {
              personHitpoints: 6000,
              weapons: [{ tribe: 'martian', weapon: 'fist' }],
              buildings: [
                {
                  house: 'castle',
                  construction: [{ good: 'silk', amount: 1 }],
                },
              ],
            },
          }),
        }),
      ),
      NAMES,
    );
    expect(placed(result)).toEqual([
      'contentNames.missing @ meta balance.weapons.0.tribe',
      'contentNames.missing @ meta balance.buildings.0.house',
      'contentNames.missing @ meta balance.buildings.0.construction.0.good',
    ]);
  });

  it('refuses a custom item base that is not equippable or has another slot', () => {
    const result = validateMap(
      filesOf(
        draft({
          meta: meta({
            items: [
              {
                id: 'custom-ok',
                typeId: 1001,
                name: 'Good Shoes',
                base: 'shoes',
                slot: 'boots',
                icon: { kind: 'good', good: 'shoes' },
              },
              {
                id: 'custom-wood',
                typeId: 1002,
                name: 'Wood Item',
                base: 'wood',
                slot: 'boots',
                icon: { kind: 'good', good: 'wood' },
              },
              {
                id: 'custom-slot',
                typeId: 1003,
                name: 'Off Slot',
                base: 'shoes',
                slot: 'weapon',
                icon: { kind: 'good', good: 'shoes' },
              },
            ],
          }),
        }),
      ),
      NAMES,
    );
    expect(result.ok ? [] : result.refusals).toEqual([
      {
        reason: 'contentNames.itemBase',
        document: 'meta',
        subMap: null,
        path: ['items', 1, 'base'],
        params: { item: 'custom-wood', base: 'wood', slot: 'boots' },
      },
      {
        reason: 'contentNames.itemBase',
        document: 'meta',
        subMap: null,
        path: ['items', 2, 'base'],
        params: { item: 'custom-slot', base: 'shoes', slot: 'weapon' },
      },
    ]);
  });

  it('checks the names of seats, victory rows, groups, units, the start and computer seats', () => {
    const fields = {
      victory: [{ kind: 'goods', goods: [{ good: 'gold', amount: 5 }] }],
      groups: [
        { id: 'gp1', kind: 'people', palettes: ['purple'] },
        {
          id: 'gb2',
          kind: 'buildings',
          trades: [{ give: { good: 'wood', amount: 1 }, take: { good: 'iron', amount: 1 } }],
        },
      ],
      units: [
        {
          ...PERSON,
          profession: 'pirate',
          gathers: 'clay',
          experience: [
            { track: 'sailor', amount: 3 },
            { track: 'fight', amount: 3 },
          ],
        },
        { ...HOUSE, houseType: 'castle', set: 'goth' },
        { ...HOUSE, id: 'u3', stock: [{ good: 'silk', amount: 1 }] },
        { id: 'u4', kind: 'animal', hx: 1, hy: 2, seat: 'wild', species: 'viking' },
        { id: 'u5', kind: 'vehicle', hx: 2, hy: 1, seat: 0, tribe: 'frank', vehicleType: 'ship' },
        { id: 'u6', kind: 'monster', hx: 2, hy: 1, seat: 0, species: 'ogre' },
        { ...PERSON, id: 'u7', tribe: 'goth', profession: 'hero', hero: 'arthur' },
        { ...PERSON, id: 'u8', profession: 'soldier', equipment: { weapon: 'halberd' } },
      ],
      start: {
        papers: [{ seat: 0, kind: 'placeHouse', houseType: 'tower' }],
        bans: [
          { seat: 0, kind: 'houseType', houseType: 'mill' },
          { seat: 0, tribe: 'celt', kind: 'profession', profession: 'druid' },
          { seat: 0, kind: 'good', good: 'amber' },
        ],
        weather: [],
      },
      computer: [
        {
          ...computerSeat(0),
          conditions: [
            { id: 'c1', kind: 'buildingInArea', area: 'a2', seat: 'others' },
            { id: 'c2', kind: 'buildingInArea', area: 'a2', seat: 'others', houseType: 'farm' },
          ],
          tasks: [
            {
              kind: 'spawnPeople',
              condition: 'c1',
              figure: { profession: 'witch' },
              point: 'p1',
              into: 'none',
              count: 1,
              once: true,
            },
          ],
        },
      ],
      places: [
        { id: 'a2', kind: 'area', hx: 1, hy: 1, range: 2 },
        { id: 'p1', kind: 'point', hx: 1, hy: 1 },
      ],
    };
    expect(refused(fields)).toEqual([
      'contentNames.missing @ script victory.0.goods.0.good',
      'contentNames.missing @ script groups.0.palettes.0',
      'contentNames.missing @ script groups.1.trades.0.take.good',
      'contentNames.missing @ script units.0.profession',
      'contentNames.missing @ script units.0.gathers',
      'contentNames.missing @ script units.0.experience.0.track',
      'contentNames.missing @ script units.1.houseType',
      'contentNames.missing @ script units.1.set',
      'contentNames.missing @ script units.2.stock.0.good',
      'contentNames.missing @ script units.3.species',
      'contentNames.missing @ script units.4.tribe',
      'contentNames.missing @ script units.4.vehicleType',
      'contentNames.missing @ script units.5.species',
      'contentNames.missing @ script units.6.tribe',
      'contentNames.missing @ script units.6.hero',
      'contentNames.missing @ script units.7.equipment.weapon',
      'contentNames.missing @ script start.papers.0.houseType',
      'contentNames.missing @ script start.bans.0.houseType',
      'contentNames.missing @ script start.bans.1.tribe',
      'contentNames.missing @ script start.bans.1.profession',
      'contentNames.missing @ script start.bans.2.good',
      'contentNames.missing @ script computer.0.conditions.1.houseType',
      'contentNames.missing @ script computer.0.tasks.0.figure.profession',
    ]);
  });

  it('names a monster, a profession and a hero by their own kinds, and no profession of the format', () => {
    const units = [
      { ...PERSON, profession: 'pirate' },
      { ...PERSON, id: 'u2', tribe: 'viking', profession: 'hero', hero: 'arthur' },
      { id: 'u3', kind: 'monster', hx: 1, hy: 1, seat: 0, species: 'bears' },
      { ...PERSON, id: 'u4', profession: 'civilian' },
      { ...SWORDSMAN, id: 'u5' },
    ];
    const result = validateMap(filesOf(draft({ script: script({ units }) })), NAMES);
    expect(result.ok ? [] : result.refusals.map(({ params }) => params)).toEqual([
      { kind: 'profession', name: 'pirate', pack: PACK },
      { kind: 'hero', name: 'arthur', pack: PACK },
      { kind: 'monster', name: 'bears', pack: PACK },
    ]);
  });

  it('refuses a person his people has not, once, and one of a monster or an animal tribe', () => {
    const mace = { ...PERSON, profession: 'soldier', equipment: { weapon: 'wood' } };
    const units = [
      PERSON,
      { ...mace, id: 'u2' },
      { ...mace, id: 'u3' },
      { ...PERSON, id: 'u4', tribe: 'werewolf' },
      { ...PERSON, id: 'u5', tribe: 'bears', profession: 'civilian', stage: 'child' },
      { ...SWORDSMAN, id: 'u6', tribe: 'saracen' },
    ];
    const identity = { profession: 'soldier', weapon: 'wood' };
    const conditions = [{ kind: 'personCount', seat: 0, identity, count: 1, into: 'none' }];
    const result = validateMap(
      filesOf(draft({ script: scriptWithRules([rule('r1', conditions, [])], { units }) })),
      NAMES,
    );
    expect(
      result.ok ? [] : result.refusals.map(({ reason, path, params }) => [reason, path.join('.'), params]),
    ).toEqual([
      ['contentNames.unofferedFigure', 'units.1', { tribe: 'viking', ...identity, pack: PACK }],
      ['contentNames.notAPeople', 'units.3.tribe', { tribe: 'werewolf' }],
      ['contentNames.notAPeople', 'units.4.tribe', { tribe: 'bears' }],
      [
        'contentNames.unofferedFigure',
        'folders.0.rules.0.conditions.0.identity',
        { ...identity, pack: PACK },
      ],
    ]);
  });

  it('refuses a person who names no people on a seat of a monster', () => {
    const seats = [SEAT, { seat: 1, control: 'computer', tribe: 'werewolf', color: 'red' }];
    const units = [
      PERSON,
      { ...PERSON, id: 'u2', seat: 1 },
      { ...PERSON, id: 'u3', seat: 1, tribe: 'viking' },
    ];
    const result = validateMap(filesOf(draft({ script: script({ seats, units }) })), NAMES);
    expect(result.ok ? [] : result.refusals).toMatchObject([
      { reason: 'contentNames.noOwnPeople', path: ['units', 1], params: { seat: 1, tribe: 'werewolf' } },
    ]);
  });

  it('checks the names a typed line holds', () => {
    const point = { id: 'p1', kind: 'point', hx: 1, hy: 1 };
    const actions = [
      { kind: 'placeObject', point: 'p1', object: 'palm 03', size: 0, force: false },
      { ...SPAWN, houseType: 'igloo', set: 'goth', variant: 'ice' },
    ];
    const conditions = [{ kind: 'buildingCount', seat: 0, houseType: 'bakery', count: 1, into: 'none' }];
    const rules = scriptWithRules([rule('r1', conditions, actions)], { places: [point] });
    expect(refusalsOf(draft({ script: rules }))).toEqual([
      'contentNames.missing @ script folders.0.rules.0.conditions.0.houseType',
      'contentNames.missing @ script folders.0.rules.0.actions.0.object',
      'contentNames.missing @ script folders.0.rules.0.actions.1.houseType',
      'contentNames.missing @ script folders.0.rules.0.actions.1.set',
    ]);
  });

  it("refuses a line's species that is a tribe without an animal record", () => {
    const counts = (species: string) =>
      scriptWithRules([rule('r1', [{ kind: 'animalCount', seat: 'wild', species, count: 2 }], [])]);
    expect(refusalsOf(draft({ script: counts('bears') }))).toEqual([]);
    expect(refusalsOf(draft({ script: counts('viking') }))).toEqual([
      'contentNames.missing @ script folders.0.rules.0.conditions.0.species',
    ]);
  });

  it('refuses a building whose type, set, variant and stage name no look, once each, on a unit and a line', () => {
    const looks = [
      { houseType: 'headquarters', set: 'viking', variant: 'ship', stage: 1 },
      { houseType: 'headquarters', set: 'viking', variant: 'hall' },
      { houseType: 'home', set: 'viking' },
      { houseType: 'home', set: 'frank', stage: 2 },
      { houseType: 'headquarters', set: 'frank' },
      { houseType: 'headquarters', set: 'viking' },
      { houseType: 'headquarters', set: 'viking', variant: 'tent' },
      { houseType: 'home', set: 'viking', variant: 'tent' },
      { houseType: 'headquarters', set: 'viking', variant: 'ship', stage: 2 },
      { houseType: 'home', set: 'viking', stage: 1 },
    ];
    const found = [
      ['contentNames.buildingNotInSet', 'set'],
      ['contentNames.buildingVariantRequired', 'houseType'],
      ['contentNames.unknownBuildingVariant', 'variant'],
      ['contentNames.unknownBuildingVariant', 'variant'],
      ['contentNames.buildingStageOutOfRange', 'stage'],
      ['contentNames.buildingNotStaged', 'stage'],
    ];
    /** The looks before the first that names none. */
    const sound = looks.length - found.length;
    const units = looks.map((look, index) => ({ ...PLACED, id: `u${index + 1}`, ...look }));
    expect(refused({ units })).toEqual(
      found.map(([reason, field], index) => `${reason} @ script units.${sound + index}.${field}`),
    );
    const point = { id: 'p1', kind: 'point', hx: 1, hy: 1 };
    const actions = looks.map((look) => ({ ...SPAWN, ...look }));
    const rules = scriptWithRules([rule('r1', [], actions)], { places: [point] });
    expect(refusalsOf(draft({ script: rules }))).toEqual(
      found.map(
        ([reason, field], index) => `${reason} @ script folders.0.rules.0.actions.${sound + index}.${field}`,
      ),
    );
  });

  it("refuses a person's good that fills another slot or that his trade may not hold", () => {
    const units = [
      {
        ...SWORDSMAN,
        equipment: { weapon: 'sword_short', armor: 'armor_leather', boots: 'shoes', misc: ['mead', 'mead'] },
      },
      { ...PERSON, id: 'u2', equipment: { armor: 'armor_leather', boots: 'mead', misc: ['gold'] } },
    ];
    expect(refused({ units })).toEqual([
      'contentNames.missing @ script units.1.equipment.misc.0',
      'contentNames.unfitEquipment @ script units.1.equipment.armor',
      'contentNames.unfitEquipment @ script units.1.equipment.boots',
    ]);
  });

  it('refuses hit points or a size of his own on a child, never on a grown person or a man of no people', () => {
    const body = { hitpoints: 9999, scalePct: 150 };
    const units = [
      { ...PERSON, ...body },
      { ...PERSON, id: 'u2', profession: 'civilian', stage: 'child', ...body },
      { id: 'u3', kind: 'person', hx: 1, hy: 1, seat: 0, noPeople: true, ...body },
    ];
    expect(refused({ units })).toEqual([
      'contentNames.unfitBody @ script units.1.hitpoints',
      'contentNames.unfitBody @ script units.1.scalePct',
    ]);
  });

  it("checks on a converted original only a person's own goods and body, which its import adds", () => {
    const units = [
      {
        ...SWORDSMAN,
        equipment: { weapon: 'sword_short', armor: 'armor_leather' },
        hitpoints: 9999,
        scalePct: 150,
      },
      { ...PERSON, id: 'u2', equipment: { misc: ['gold'] } },
      { ...PERSON, id: 'u3', profession: 'civilian', stage: 'child', hitpoints: 9999 },
    ];
    const original = draft({ meta: originalMeta(), script: script({ units }) });
    expect(refusalsOf(original)).toEqual([
      'contentNames.missing @ script units.1.equipment.misc.0',
      'contentNames.unfitBody @ script units.2.hitpoints',
    ]);
  });

  it("leaves a person's goods and body and a line that gives people a good to the game where its rules are unknown", () => {
    const units = [
      { ...SWORDSMAN, equipment: { boots: 'mead' } },
      { ...PERSON, id: 'u2', profession: 'civilian', stage: 'child', hitpoints: 9999 },
    ];
    const actions = [{ kind: 'equipPeople', people: 'untaggedPeople', good: 'wood' }];
    const map = draft({ script: scriptWithRules([rule('r1', [], actions)], { units }) });
    expect(refusalsOf(map)).toEqual([
      'contentNames.unfitEquipment @ script units.0.equipment.boots',
      'contentNames.unfitBody @ script units.1.hitpoints',
      'contentNames.notEquipment @ script folders.0.rules.0.actions.0.good',
    ]);
    expect(validateMap(filesOf(map), { ...NAMES, equipment: null, bodies: null }).ok).toBe(true);
  });

  it('refuses a line that gives people a good no slot takes', () => {
    const actions = [
      { kind: 'equipPeople', people: 'untaggedPeople', good: 'wood' },
      { kind: 'equipPeople', people: 'untaggedPeople', good: 'mead' },
    ];
    expect(refusalsOf(draft({ script: scriptWithRules([rule('r1', [], actions)]) }))).toEqual([
      'contentNames.notEquipment @ script folders.0.rules.0.actions.0.good',
    ]);
  });

  it('refuses a weapon line that names a good no soldier fights with', () => {
    const actions = [
      { kind: 'replacePeopleWeapon', people: 'untaggedPeople', weapon: 'sword_short', newWeapon: 'mead' },
      { kind: 'replacePeopleWeapon', people: 'untaggedPeople', weapon: 'wood', newWeapon: 'sword_short' },
    ];
    expect(refusalsOf(draft({ script: scriptWithRules([rule('r1', [], actions)]) }))).toEqual([
      'contentNames.notWeapon @ script folders.0.rules.0.actions.0.newWeapon',
      'contentNames.notWeapon @ script folders.0.rules.0.actions.1.weapon',
    ]);
  });

  it('refuses a rule that lays contents for an object that is no chest, and warns of a chest laid without them', () => {
    const places = [{ id: 'p1', kind: 'point', hx: 2, hy: 2 }];
    const drafted = (actions: readonly Readonly<Record<string, unknown>>[]) =>
      draft({ script: scriptWithRules([rule('r1', [], actions)], { places }) });
    const laid = (actions: readonly Readonly<Record<string, unknown>>[]) => [
      ...refusalsOf(drafted(actions)),
      ...warningsOf(drafted(actions)),
    ];
    const chest = {
      kind: 'placeChest',
      point: 'p1',
      object: 'chest wooden',
      contents: 'wolves',
      force: true,
    };
    const tree = { kind: 'placeObject', point: 'p1', object: 'tree 01', size: 1, force: true };
    expect(laid([chest, tree])).toEqual([]);
    expect(
      laid([
        { ...chest, object: 'tree 01' },
        { ...tree, object: 'chest wooden' },
      ]),
    ).toEqual([
      'contentNames.notChest @ script folders.0.rules.0.actions.0.object',
      'script.chestWithoutContents @ script folders.0.rules.0.actions.1.object',
    ]);
    const original = { ...drafted([{ ...tree, object: 'chest wooden' }]), meta: originalMeta() };
    expect([...refusalsOf(original), ...warningsOf(original)]).toEqual([]);
  });

  it('refuses a missing name once, where the map first holds it', () => {
    const pirate = { ...PERSON, profession: 'pirate' };
    const raiders = [PERSON, { ...pirate, id: 'u2' }, { ...pirate, id: 'u3' }];
    expect(refused({ units: raiders })).toEqual(['contentNames.missing @ script units.1.profession']);
  });

  it('refuses an object type the pack lacks, and only warns of one on a converted original', () => {
    const objects = {
      names: ['tree 01', 'cactus 02'],
      nodes: encodeIndexSet([3]),
      types: encodeLane([1]),
      levels: encodeLane([1]),
      owners: { nodes: encodeIndexSet([]), seats: encodeLane([]) },
      chests: [],
    };
    const planted = draft({ terrain: terrain({ objects }) });
    expect(refusalsOf(planted)).toEqual(['contentNames.missing @ terrain objects.names.1']);
    expect(warningsOf(planted)).toEqual([]);
    const original = { ...planted, meta: originalMeta() };
    expect(refusalsOf(original)).toEqual([]);
    expect(warningsOf(original)).toEqual(['terrain.unknownObjectType @ terrain objects.names.1']);
  });

  it('refuses contents named for an object that is no chest, and warns of a chest whose contents are not named', () => {
    // A tree on node 3, (3, 0), and a wooden chest on node 6, (2, 1).
    const chestsOn = (chests: readonly { hx: number; hy: number; contents: string }[]) =>
      terrain({
        objects: {
          names: ['tree 01', 'chest wooden'],
          nodes: encodeIndexSet([3, 6]),
          types: encodeLane([0, 1]),
          levels: encodeLane([1, 1]),
          owners: { nodes: encodeIndexSet([]), seats: encodeLane([]) },
          chests,
        },
      });
    const wolves = { hx: 2, hy: 1, contents: 'wolves' };
    expect(refusalsOf(draft({ terrain: chestsOn([wolves]) }))).toEqual([]);
    expect(refusalsOf(draft({ terrain: chestsOn([{ hx: 3, hy: 0, contents: 'food' }, wolves]) }))).toEqual([
      'contentNames.notChest @ terrain objects.chests.0',
    ]);
    expect(refusalsOf(draft({ terrain: chestsOn([]) }))).toEqual([]);
    expect(warningsOf(draft({ terrain: chestsOn([]) }))).toEqual([
      'terrain.chestWithoutContents @ terrain objects.nodes.1',
    ]);
  });

  it('refuses a ground pattern the pack lacks that a triangle shows, and only warns on a converted original', () => {
    const ground = terrain().ground;
    const sides = Array.from({ length: CELLS }, (_, cell) => (cell === 0 ? 1 : 0));
    const swamp = terrain({
      ground: { names: ['meadow 01', 'swamp 01'], a: ground.a, b: encodeLane(sides) },
    });
    expect(refusalsOf(draft({ terrain: swamp }))).toEqual(['contentNames.missing @ terrain ground.names.1']);
    expect(warningsOf(draft({ terrain: swamp }))).toEqual([]);
    const original = { ...draft({ terrain: swamp }), meta: originalMeta() };
    expect(refusalsOf(original)).toEqual([]);
    expect(warningsOf(original)).toEqual(['terrain.unknownPattern @ terrain ground.names.1']);
  });

  it('refuses a road kind the pack lacks', () => {
    const kinds = { names: ['overlay road moon'], nodes: encodeIndexSet([3]), values: encodeLane([0]) };
    const paved = terrain({ roads: { nodes: encodeIndexSet([3]), kinds } });
    expect(refusalsOf(draft({ terrain: paved }))).toEqual([
      'contentNames.missing @ terrain roads.kinds.names.0',
    ]);
  });

  it('leaves a pattern or an object type no lane uses alone', () => {
    const ground = terrain().ground;
    const objects = {
      names: ['cactus 02', 'tree 01'],
      nodes: encodeIndexSet([3]),
      types: encodeLane([1]),
      levels: encodeLane([1]),
      owners: { nodes: encodeIndexSet([]), seats: encodeLane([]) },
      chests: [],
    };
    const kept = terrain({ ground: { ...ground, names: ['meadow 01', 'swamp 01'] }, objects });
    expect(refusalsOf(draft({ terrain: kept }))).toEqual([]);
  });
});
