import { AnimalType, type ContentSet, TribeType } from '@open-northland/data';
import { OBJECT_SECTIONS, OBJECT_TREE } from '@open-northland/editor/objects';
import { systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../../../sim/test/fixtures/content.js';
import type { UiString } from '../../../../../src/content/gui/gfx.js';
import type { ContentIr } from '../../../../../src/content/ir/rows.js';
import {
  objectCatalogue,
  ownedEntries,
  unitEntries,
} from '../../../../../src/editor/stages/objects/catalogue/catalogue.js';
import {
  defaultLevel,
  entrySection,
  type LandscapeEntry,
  levelRange,
  offered,
  ofNation,
  rarelyPlaced,
  searchCatalogue,
} from '../../../../../src/editor/stages/objects/catalogue/entries.js';
import type { PersonTile } from '../../../../../src/editor/stages/objects/catalogue/people.js';
import { objects as polishObjects } from '../../../../../src/i18n/editor/pol/objects.js';
import { goodName, messages } from '../../../../../src/i18n/index.js';

/** Animal tribes of the content: the game draws the wolves and the bears, the dromedaries it draws no
 *  look for, and the butterflies have no living record. */
const SPECIES = { wolves: 20, bears: 8, butterflies: 35, dromedaries: 22 } as const;
const VOID = 1;
const TREE = 4;
const TREE_FALLING = 5;
const ROCK = 15;
const GOLD_MINE = 21;
const BREAD_PILE = 42;
const BREAD_CRUMBS = 43;
const WALL = 82;
const GATE = 83;
const CHEST = 85;
const SKELETON = 87;
const STONE_PILE = 17;
const WAVES_BMD = 'waves.bmd';
const GOODS_PICTURE = { bmd: 'goods.bmd', paletteName: 'goods' };
const WALL_STRIKE = [9, WALL, 2, 1, 0];
const GATE_STRIKE = [9, GATE, 2, 1, 0];
/** A closed gate's body from its top cell down to the right of the map. */
const FALLING_GATE = [
  [1, -1, -2, 1],
  [1, 0, 0, 1],
  [1, 1, 2, 1],
];
const frames = (count: number) => Array.from({ length: count }, (_, state) => ({ state, bobIds: [state] }));
/** A body of `cells` cells in a row, at the full state. */
const body = (cells: number) => [[1, 0, 0, cells]];

/** Trees and their falling stage, two rocks of two sizes, a gold mine, a chest, a palisade of two post
 *  pictures and a gate, an empty graphic, a bread pile, flowers, a player's sign, a skeleton and a decor
 *  rock of four sizes, with the logic rows and the wood and stone pipelines that name them. */
function content(): { readonly content: ContentSet; readonly ir: ContentIr } {
  const base = testContent();
  const graphic = (
    index: number,
    editName: string,
    logicType: number,
    states: number,
    maxValency: number,
    extra: {
      editGroups?: string[];
      walkBlockAreas?: number[][];
      stageEndTarget?: number;
      bmd?: string;
      paletteName?: string;
      userFxMatrix?: boolean;
    } = {},
  ) => ({
    index,
    editName,
    logicType,
    maxValency,
    frames: frames(states),
    editGroups: extra.editGroups ?? [],
    isWorkable: false,
    walkBlockAreas: (extra.walkBlockAreas ?? []) as [number, number, number, number][],
    buildBlockAreas: [],
    workAreas: [],
    attachAreas: [],
    isStatic: true,
    loopAnimation: false,
    dynamicBackground: false,
    userFxMatrix: extra.userFxMatrix ?? false,
    ...(extra.bmd === undefined ? {} : { bmd: extra.bmd }),
    ...(extra.paletteName === undefined ? {} : { paletteName: extra.paletteName }),
    ...(extra.stageEndTarget === undefined ? {} : { stageEndTarget: extra.stageEndTarget }),
  });
  const logic = (typeId: number, id: string, extra: object = {}) => ({
    typeId,
    id,
    walkable: true,
    buildable: true,
    plantable: false,
    maxValency: 5,
    allowedOnLand: true,
    allowedOnWater: false,
    allowedOnEverything: false,
    playerIdAllowed: false,
    transitions: [],
    ...extra,
  });
  const [wood, stone, bread] = base.goods.slice(0, 3);
  if (wood === undefined || stone === undefined || bread === undefined)
    throw new Error('the test content has too few goods');
  const landscape = [
    logic(VOID, 'void', { maxValency: 100, allowedOnLand: false, allowedOnEverything: true }),
    logic(TREE, 'tree'),
    logic(TREE_FALLING, 'tree_falling'),
    logic(ROCK, 'rock', { maxValency: 6 }),
    logic(GOLD_MINE, 'gold_mine', { maxValency: 6 }),
    logic(BREAD_PILE, 'bread'),
    logic(BREAD_CRUMBS, 'bread_crumbs'),
    logic(WALL, 'wall', {
      maxValency: 100,
      allowedOnWater: true,
      playerIdAllowed: true,
      transitions: [WALL_STRIKE],
    }),
    logic(GATE, 'wall_gate_closed', { maxValency: 100, playerIdAllowed: true, transitions: [GATE_STRIKE] }),
    logic(CHEST, 'chest_wooden', { maxValency: 100 }),
    logic(SKELETON, 'skeleton_falling', { maxValency: 1 }),
    logic(STONE_PILE, 'stone'),
  ];
  const landscapeGfx = [
    graphic(0, 'beech 01', TREE, 3, 3),
    graphic(1, 'beech 02', TREE, 3, 3),
    graphic(2, 'stones 02 grey', ROCK, 4, 4, { walkBlockAreas: body(6) }),
    graphic(3, 'chest 01', CHEST, 1, 100, { editGroups: ['chests'] }),
    graphic(4, 'wall 01', WALL, 5, 100),
    graphic(5, 'goods bread', BREAD_PILE, 5, 5, GOODS_PICTURE),
    graphic(6, 'flowers 01', VOID, 1, 1),
    graphic(7, 'stones 01 Water', VOID, 4, 4, { editGroups: ['stones Water'] }),
    graphic(8, 'stones 01 grey', ROCK, 4, 4, { walkBlockAreas: body(4) }),
    graphic(9, 'snow beech 01', TREE, 3, 3),
    graphic(10, 'beech 01 falling', TREE_FALLING, 1, 5, { stageEndTarget: 11 }),
    graphic(11, 'player01 sign 01', VOID, 1, 1, { editGroups: ['misc_signs'] }),
    graphic(12, 'gold mine 01', GOLD_MINE, 5, 5),
    graphic(13, 'skeleton 01', SKELETON, 1, 1),
    // The pack draws the stone pile with the bread's picture.
    graphic(14, 'stone pile 01', STONE_PILE, 5, 5, GOODS_PICTURE),
    graphic(15, 'stone heap 01', STONE_PILE, 5, 5),
    graphic(16, 'debris stones 01', VOID, 1, 1, { editGroups: ['ruins_debris'] }),
    graphic(17, 'grass 01', VOID, 1, 1, { editGroups: ['meadows grass'] }),
    graphic(18, 'door wood open', VOID, 1, 1, { editGroups: ['misc_dungeon'] }),
    // A shore wave drawn as an effect, and the same bob set drawn plainly: test art.
    graphic(19, 'fx wave', VOID, 1, 1, { editGroups: ['effects'], bmd: WAVES_BMD, userFxMatrix: true }),
    graphic(20, 'fx wave solid', VOID, 1, 1, { editGroups: ['effects'], bmd: WAVES_BMD }),
    graphic(21, 'wall 02', WALL, 5, 100),
    graphic(22, 'gate 01', GATE, 2, 100, { walkBlockAreas: FALLING_GATE }),
    // No picture and no body: the game shows nothing, whatever the family.
    graphic(23, 'wall', VOID, 0, 1),
    // Bread's pick-up stage, which the pack draws with the bread pile's picture too.
    graphic(24, 'bread crumbs 01', BREAD_CRUMBS, 5, 5, GOODS_PICTURE),
  ];
  const gatheringPipeline = [
    {
      goodType: wood.typeId,
      goodId: 'wood',
      bioLandscape: true,
      harvest: { landscapeType: TREE, gfxIndices: [0, 1, 9] },
    },
    {
      goodType: stone.typeId,
      goodId: 'stone',
      bioLandscape: false,
      harvest: { landscapeType: ROCK, gfxIndices: [2, 8] },
    },
    {
      goodType: bread.typeId,
      goodId: 'bread',
      bioLandscape: false,
      pickup: { landscapeType: BREAD_CRUMBS, gfxIndices: [24] },
    },
  ];
  const goods = [
    { ...wood, id: 'wood' },
    { ...stone, id: 'stone', landscapeType: STONE_PILE },
    { ...bread, id: 'bread', landscapeType: BREAD_PILE },
  ];
  const irGoods = goods.map(({ typeId, id, landscapeType }) =>
    landscapeType === undefined ? { typeId, id } : { typeId, id, landscapeType },
  );
  return {
    content: { ...base, goods, landscape, landscapeGfx, gatheringPipeline },
    ir: { landscape, landscapeGfx, gatheringPipeline, goods: irGoods },
  };
}

/** The game's tables: the wooden chest and the wood resource by words of their own, stone by its good's
 *  name, which the rocks and the stone piles then share. */
const STONE_RESOURCE_ROW = 103;
const strings: UiString = (table, id, fallback) =>
  table !== 'misc' || id === STONE_RESOURCE_ROW ? fallback : id === 112 ? 'Skrzynia drewniana' : `misc ${id}`;
const WORDS = {
  departments: Object.fromEntries(
    OBJECT_TREE.map(({ department }) => [department, { label: department }]),
  ) as Parameters<typeof objectCatalogue>[1]['departments'],
  sections: {
    ...(Object.fromEntries(
      OBJECT_SECTIONS.map((section) => [section, { label: section, words: `${section} words` }]),
    ) as Parameters<typeof objectCatalogue>[1]['sections']),
    dungeons: { label: 'Lochy i jaskinie', words: 'loch jaskinia' },
    ornaments: { label: 'Inne ozdoby', words: 'inne kwiaty' },
    monsters: { label: 'Potwory', words: 'potwór' },
  },
  parts: {
    trees: 'Drzewa',
    bushes: 'Krzaki',
    mushrooms: 'Grzyby',
    crops: 'Zioła i zboże',
    meadow: 'Trawy, kwiaty i bagna',
    stone: 'Dają kamień',
    stoneless: 'Nie dają kamienia',
  },
  palisades: {
    axis: '{name}, {axis}',
    axes: { level: 'pozioma', falling: 'skośna ╲', rising: 'skośna ╱' },
    variant: '{name}, odmiana {number}',
    unseen: 'Pusty znacznik',
  },
  heroes: 'Bohaterowie',
  wonders: 'Cuda świata',
  names: {
    numbered: '{name} {number}',
    snowy: '{name} w śniegu',
    remains: '{name}, resztki',
    synonyms: { beech: 'drzewo liściaste' },
    families: { beech: 'Buk', 'stones grey': 'Skała szara', flowers: 'Kwiaty', 'gold mine': 'Złoże złota' },
  },
};

function entries(): readonly LandscapeEntry[] {
  return objectCatalogue({ ...content(), uiString: strings }, WORDS, 'pl');
}

function catalogue(): ReadonlyMap<string, LandscapeEntry> {
  return new Map(entries().map((entry) => [entry.kind.name, entry]));
}

describe('the objects catalogue', () => {
  it('labels a kind by the game’s name no other kind shares, else by its family’s word, else by its graphic', () => {
    const named = catalogue();
    expect(
      [
        'chest 01',
        'beech 01',
        'snow beech 01',
        'stones 02 grey',
        'gold mine 01',
        'flowers 01',
        'skeleton 01',
      ].map((name) => named.get(name)?.label),
    ).toEqual([
      'Skrzynia drewniana',
      'Buk 1',
      'Buk w śniegu',
      'Skała szara 2',
      'Złoże złota',
      'Kwiaty',
      'skeleton 01',
    ]);
    expect(named.get('goods bread')?.label).not.toBe('goods bread');
  });

  it('names piles by their good where only kinds with a family word share it, numbered where several do', () => {
    const named = catalogue();
    const stone = goodName({ id: 'stone' });
    // The rocks share stone's name but read by their family; the two piles left share it numbered.
    expect(
      ['stones 01 grey', 'stone pile 01', 'stone heap 01'].map((name) => named.get(name)?.label),
    ).toEqual(['Skała szara 1', `${stone} 1`, `${stone} 2`]);
    // The pile the pack draws as bread says so.
    expect([named.get('stone pile 01')?.alike, named.get('goods bread')?.alike]).toEqual([
      named.get('goods bread')?.label,
      null,
    ]);
  });

  it('keeps from placing a kind drawn as the pile of a good it does not hold, not one of that good', () => {
    const named = catalogue();
    const bread = goodName({ id: 'bread' });
    // The stone pile draws as bread; bread's pick-up stage and the stone heap of its own picture do not.
    const kinds = ['stone pile 01', 'bread crumbs 01', 'stone heap 01', 'goods bread'].map((name) =>
      named.get(name),
    );
    expect(kinds.map((entry) => entry?.drawnAs)).toEqual([bread, null, null, null]);
    expect(kinds.map((entry) => entry !== undefined && offered(entry))).toEqual([false, true, true, true]);
  });

  it('gives each kind the level field its object level means, a chest the contents the game names', () => {
    const named = catalogue();
    const field = (name: string) => named.get(name)?.level.kind;
    expect(
      [
        'beech 01',
        'stones 01 grey',
        'chest 01',
        'wall 01',
        'goods bread',
        'flowers 01',
        'stones 01 Water',
      ].map(field),
    ).toEqual(['growth', 'amount', 'chest', 'condition', 'pile', 'fixed', 'size']);
    const chest = named.get('chest 01');
    const wall = named.get('wall 01');
    if (chest === undefined || wall === undefined) throw new Error('missing kinds');
    const contents = Math.max(...systems.CHEST_CONTENTS.keys());
    // A chest's number is its contents type; the object itself stands at its one level.
    expect([defaultLevel(chest), levelRange(chest), chest.kind.highest]).toEqual([
      1,
      { least: 1, most: contents },
      1,
    ]);
    expect([defaultLevel(wall), wall.kind.highest, wall.kind.ownable]).toEqual([100, 100, true]);
  });

  it('files each kind in its section and part, marks the technical ones rarely placed and orders the rocks by size', () => {
    const named = catalogue();
    expect(
      [
        'chest 01',
        'goods bread',
        'stone pile 01',
        'wall 01',
        'gate 01',
        'door wood open',
        'grass 01',
        'debris stones 01',
        'flowers 01',
        'beech 01',
        'stones 01 Water',
        'beech 01 falling',
        'bread crumbs 01',
      ].map((name) => [named.get(name)?.kind.section, named.get(name)?.kind.part]),
    ).toEqual([
      ['chests', null],
      ['goods', null],
      ['goods', null],
      ['walls', null],
      ['walls', null],
      ['dungeons', null],
      ['plants', 'meadow'],
      ['ruins', null],
      ['ornaments', null],
      ['plants', 'trees'],
      ['rocks', 'stoneless'],
      ['markers', null],
      ['gathered', null],
    ]);
    // Only „Techniczne” is rarely placed: the players' signs, passing states, what draws nothing, a
    // plain picture of displacement maps and a gathering stage's piece.
    expect(
      [...named.values()]
        .filter(rarelyPlaced)
        .map((entry) => entry.kind.name)
        .sort(),
    ).toEqual(['beech 01 falling', 'bread crumbs 01', 'fx wave solid', 'player01 sign 01', 'wall']);
    // The rocks that give stone by size, then those that give none.
    const rocks = entries().filter((entry) => entry.kind.section === 'rocks');
    expect(rocks.map((entry) => [entry.kind.name, entry.size])).toEqual([
      ['stones 01 grey', 'small'],
      ['stones 02 grey', 'large'],
      ['stones 01 Water', null],
    ]);
  });

  it('lays „Palisady” from the palisade a player builds and names its other pictures and gates apart', () => {
    const palisade = messages().hud.palisade;
    const walls = entries().filter((entry) => entry.kind.section === 'walls');
    expect(walls.map((entry) => [entry.label, entry.wall])).toEqual([
      [palisade, 'built'],
      [`${palisade}, odmiana 2`, 'variant'],
      [`${messages().hud.gate}, skośna ╲`, 'closed'],
    ]);
    // A graphic the game shows nothing of is not a palisade, whatever its name.
    expect([catalogue().get('wall')?.label, catalogue().get('wall')?.kind.section]).toEqual([
      'Pusty znacznik',
      'markers',
    ]);
  });

  it('finds kinds folded, by word starts and stems, by their names alone where any name matches', () => {
    const all = entries();
    const names = (query: string) => searchCatalogue(all, query).byName.map((entry) => entry.kind.name);
    const byPlace = (query: string) => searchCatalogue(all, query).byPlace.map((entry) => entry.kind.name);
    expect(names('BUK')).toEqual(['beech 01', 'beech 02', 'snow beech 01']);
    expect(names('zloto')).toEqual(['gold mine 01']);
    expect(names('skrzynie')).toEqual(['chest 01']);
    expect(names('beech 02')).toEqual(['beech 02']);
    // „Inne ozdoby”'s words name flowers too: the flowers' own name first, the rest of the section apart.
    expect(names('kwiaty')).toEqual(['flowers 01']);
    expect(byPlace('kwiaty')).toContain('skeleton 01');
    // No name says „lochy”, so the name of the dungeons' section finds them.
    expect([names('lochy'), byPlace('lochy')]).toEqual([[], ['door wood open']]);
    // A department's name finds every section of it.
    expect(byPlace('supplies')).toEqual(['goods bread', 'stone pile 01', 'stone heap 01', 'chest 01']);
    // A query split at underscores, and an everyday word of the family.
    expect(names('beech_02')).toEqual(names('beech 02'));
    expect(names('buczek')).toEqual([]);
    expect(names('lost')).toEqual([]);
  });

  it('finds the vehicles by the plain „pojazd” as well as by the editor’s „wehikuł”', () => {
    const vehicles = (words: typeof polishObjects) =>
      ownedEntries(
        {
          buildings: [],
          soldiers: [],
          people: [],
          stages: [],
          heroes: [],
          monsters: [],
          vehicles: [{ slug: 'cart', name: 'Wóz', tribe: 'viking' }],
          signpost: 'Drogowskaz',
          peopleName: (tribe) => tribe,
        },
        { ...WORDS, categories: words.categories },
        'pl',
      );
    const found = (query: string) =>
      searchCatalogue(vehicles(polishObjects), query).byCategory.map((entry) => entry.label);
    expect([found('wehikuł'), found('pojazd'), found('pojazdy')]).toEqual([['Wóz'], ['Wóz'], ['Wóz']]);
  });

  it('offers each living species the game draws once by its game name, then the shoal', () => {
    const tribe = (typeId: number, id: string) => TribeType.parse({ typeId, id, kind: 'civilization' });
    const animal = (tribeType: number, name: string, hitpointsAdult: number) =>
      AnimalType.parse({ id: `animal_${tribeType}`, name, tribeType, hitpointsAdult });
    const set: ContentSet = {
      ...testContent(),
      tribes: [
        tribe(SPECIES.wolves, 'wolves'),
        tribe(SPECIES.bears, 'bears'),
        tribe(SPECIES.butterflies, 'butterflies'),
        tribe(SPECIES.dromedaries, 'dromedaries'),
      ],
      animals: [
        animal(SPECIES.wolves, 'Wilk', 1000),
        animal(SPECIES.bears, 'Niedźwiedź', 15000),
        animal(SPECIES.bears, 'Niedźwiedź', 15000),
        animal(SPECIES.butterflies, 'Motyl', 0),
        animal(SPECIES.dromedaries, 'Dromader', 1000),
      ],
    };
    const offered = unitEntries(set, { ...WORDS, shoal: 'Ławica ryb' }, 'pl');
    expect(offered.map((entry) => (entry.thing === 'herd' ? entry.species : entry.thing))).toEqual([
      'bears',
      'wolves',
      'shoal',
    ]);
    expect(searchCatalogue(offered, 'animals').byPlace).toHaveLength(2);
  });

  it('files each unit a seat owns under its own section, which search finds it by', () => {
    const building = (set: string, slug: string, name: string, setName: string) => ({
      slug,
      name,
      tribe: set,
      house: { houseType: slug, set },
      looks: 1,
      setName,
      wonder: false,
    });
    const person = (slug: string, name: string, tribe: string, picked: string, tile: PersonTile | null) => ({
      slug,
      name,
      tribe,
      person: { identity: { profession: slug }, tile, picked },
    });
    const owned = ownedEntries(
      {
        buildings: [
          building('viking', 'home', 'Dom', 'Wikingowie'),
          building('frank', 'home', 'Dom', 'Frankowie'),
          // A set every nation shares stands under every people's switch.
          {
            ...building('wonders', 'wonder_pyramid_of_gizeh', 'Piramida', 'Cuda świata'),
            tribe: '',
            wonder: true,
          },
        ],
        // A people's persons in the order of their tiles and lists, then its heroes.
        persons: [
          person('soldier_sword_short', 'Miecznik', 'viking', 'Żołnierz: Krótki miecz', 'soldier'),
          person('smith', 'Kowal', 'viking', 'Osadnik: Kowal', 'settler'),
          person('woman', 'Kobieta', 'viking', 'Kobieta', 'woman'),
          person('baby_female', 'Niemowlę (dziewczynka)', 'viking', 'Niemowlę (dziewczynka)', 'baby'),
          person('hero_sword_bjarni', 'Bjarni', 'viking', 'Bjarni', null),
          person('hero_spear_siegfried', 'Sigurd', 'frank', 'Sigurd', null),
        ],
        monsters: [{ slug: 'weresnake', name: 'Wężołak', tribe: 'weresnake' }],
        vehicles: [{ slug: 'cart', name: 'Wóz', tribe: 'viking' }],
        signpost: 'Drogowskaz',
        peopleName: (tribe) => tribe,
      },
      WORDS,
      'pl',
    );
    const vikings = owned.filter((entry) => ofNation(entry, 'viking'));
    expect(vikings.map((entry) => [entry.label, entrySection(entry), entry.group, entry.tribe])).toEqual([
      ['Dom', 'buildings', null, 'viking'],
      ['Piramida', 'buildings', 'wonder', ''],
      ['Miecznik', 'people', null, 'viking'],
      ['Kowal', 'people', null, 'viking'],
      ['Kobieta', 'people', null, 'viking'],
      ['Niemowlę (dziewczynka)', 'people', null, 'viking'],
      ['Bjarni', 'people', 'hero', 'viking'],
      // A hero of another people stands for any player, as the shipped maps place him; a monster and the
      // signpost stand in their own sections, which the nation switch does not narrow.
      ['Sigurd', 'people', 'hero', 'frank'],
      ['Wężołak', 'monsters', null, 'weresnake'],
      ['Wóz', 'vehicles', null, 'viking'],
      ['Drogowskaz', 'signposts', null, ''],
    ]);
    // A monster is its own kind, by its species.
    expect(owned.find((entry) => entry.kind === 'monster')).toMatchObject({ slug: 'weresnake' });
    expect(searchCatalogue(vikings, 'vehicles').byPlace.map((entry) => entry.label)).toEqual(['Wóz']);
    expect(searchCatalogue(vikings, 'bohater').byPlace.map((entry) => entry.label)).toEqual([
      'Bjarni',
      'Sigurd',
    ]);
    // A person is found by his job's name and by his tile's pick.
    expect(searchCatalogue(vikings, 'kowal').byName.map((entry) => entry.label)).toEqual(['Kowal']);
    expect(searchCatalogue(vikings, 'krótki miecz').byName.map((entry) => entry.label)).toEqual(['Miecznik']);
    expect(searchCatalogue(vikings, 'osadnik').byName.map((entry) => entry.label)).toEqual(['Kowal']);
    expect(searchCatalogue(vikings, 'potwory').byPlace.map((entry) => entry.label)).toEqual(['Wężołak']);
    // A building is found by its set's name too.
    expect(searchCatalogue(vikings, 'cuda').byPlace.map((entry) => entry.label)).toEqual(['Piramida']);
    // The Franks' switch shows their house, the wonder, both heroes, the monster and the signpost.
    expect(owned.filter((entry) => ofNation(entry, 'frank')).map((entry) => entry.label)).toEqual([
      'Dom',
      'Piramida',
      'Bjarni',
      'Sigurd',
      'Wężołak',
      'Drogowskaz',
    ]);
  });
});
