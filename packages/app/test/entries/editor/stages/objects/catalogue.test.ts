import type { ContentSet } from '@open-northland/data';
import { OBJECT_CATEGORIES } from '@open-northland/editor/objects';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../../../sim/test/fixtures/content.js';
import type { UiString } from '../../../../../src/content/gui/gfx.js';
import type { ContentIr } from '../../../../../src/content/ir/rows.js';
import {
  type CatalogueEntry,
  CHEST_CONTENTS_TYPES,
  defaultLevel,
  highestLevel,
  objectCatalogue,
  searchCatalogue,
} from '../../../../../src/entries/editor/stages/objects/catalogue.js';

const VOID = 1;
const TREE = 4;
const ROCK = 15;
const BREAD_PILE = 42;
const WALL = 82;
const CHEST = 85;
const WALL_STRIKE = [9, WALL, 2, 1, 0];
const frames = (count: number) => Array.from({ length: count }, (_, state) => ({ state, bobIds: [state] }));

/** Two trees, a rock, a chest, a wall, a bread pile, flowers and a decor rock of four sizes, with the
 *  logic rows and the wood and stone pipelines that name them. */
function content(): { readonly content: ContentSet; readonly ir: ContentIr } {
  const base = testContent();
  const graphic = (
    index: number,
    editName: string,
    logicType: number,
    states: number,
    maxValency: number,
  ) => ({
    index,
    editName,
    logicType,
    maxValency,
    frames: frames(states),
    editGroups: [],
    isWorkable: false,
    walkBlockAreas: [],
    buildBlockAreas: [],
    workAreas: [],
    attachAreas: [],
    isStatic: true,
    loopAnimation: false,
    dynamicBackground: false,
    userFxMatrix: false,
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
    logic(ROCK, 'rock', { maxValency: 6 }),
    logic(BREAD_PILE, 'bread'),
    logic(WALL, 'wall', {
      maxValency: 100,
      allowedOnWater: true,
      playerIdAllowed: true,
      transitions: [WALL_STRIKE],
    }),
    logic(CHEST, 'chest_wooden', { maxValency: 100 }),
  ];
  const landscapeGfx = [
    graphic(0, 'beech 01', TREE, 3, 3),
    graphic(1, 'beech 02', TREE, 3, 3),
    graphic(2, 'stones 01 grey', ROCK, 4, 4),
    graphic(3, 'chest 01', CHEST, 1, 100),
    graphic(4, 'wall 01', WALL, 5, 100),
    graphic(5, 'goods bread', BREAD_PILE, 5, 5),
    graphic(6, 'flowers 01', VOID, 1, 1),
    graphic(7, 'stones 01 Water', VOID, 4, 4),
  ];
  const gatheringPipeline = [
    {
      goodType: wood.typeId,
      goodId: 'wood',
      bioLandscape: true,
      harvest: { landscapeType: TREE, gfxIndices: [0, 1] },
    },
    {
      goodType: stone.typeId,
      goodId: 'stone',
      bioLandscape: false,
      harvest: { landscapeType: ROCK, gfxIndices: [2] },
    },
  ];
  const goods = [
    { ...wood, id: 'wood' },
    { ...stone, id: 'stone' },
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

/** The game's tables name every resource and chest by a word of their own. */
const strings: UiString = (table, id, fallback) => (table === 'misc' ? `misc ${id}` : fallback);
const categories = Object.fromEntries(
  OBJECT_CATEGORIES.map((category) => [category, { label: category, words: `${category} words` }]),
) as Parameters<typeof objectCatalogue>[1];

function catalogue(): ReadonlyMap<string, CatalogueEntry> {
  const entries = objectCatalogue({ ...content(), uiString: strings }, categories);
  return new Map(entries.map((entry) => [entry.kind.name, entry]));
}

describe('the objects catalogue', () => {
  it('labels a kind by the game’s name where no other kind shares it, else by its graphic', () => {
    const entries = catalogue();
    expect(
      ['beech 01', 'stones 01 grey', 'chest 01', 'goods bread', 'flowers 01'].map((name) => {
        const entry = entries.get(name);
        return [entry?.label, entry?.gameName];
      }),
    ).toEqual([
      ['beech 01', 'misc 100'],
      ['misc 103', 'misc 103'],
      ['misc 112', 'misc 112'],
      [expect.any(String), expect.any(String)],
      ['flowers 01', null],
    ]);
    expect(entries.get('goods bread')?.label).not.toBe('goods bread');
  });

  it('gives each kind the level field its object level means', () => {
    const entries = catalogue();
    const field = (name: string) => entries.get(name)?.level.kind;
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
    ).toEqual(['growth', 'amount', 'chest', 'fixed', 'pile', 'fixed', 'size']);
    const chest = entries.get('chest 01');
    const wall = entries.get('wall 01');
    if (chest === undefined || wall === undefined) throw new Error('missing kinds');
    expect([defaultLevel(chest), highestLevel(chest)]).toEqual([1, CHEST_CONTENTS_TYPES]);
    expect([defaultLevel(wall), highestLevel(wall), wall.kind.ownable]).toEqual([100, 100, true]);
  });

  it('finds kinds by every word of the query in their label, game name, graphic name or category', () => {
    const entries = [...catalogue().values()];
    const names = (query: string) => searchCatalogue(entries, query, 'pl').map((entry) => entry.kind.name);
    expect(names('BEECH')).toEqual(['beech 01', 'beech 02']);
    expect(names('beech 02')).toEqual(['beech 02']);
    expect(names('misc 103')).toEqual(['stones 01 grey']);
    expect(names('rocks words')).toEqual(['stones 01 grey']);
    expect(names('lost')).toEqual([]);
  });
});
