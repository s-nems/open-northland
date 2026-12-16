import { type MapConversionView, materialTable } from '@open-northland/map-format';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import { createHexNames } from '../../../src/editor/view/hex-names.js';
import { NO_ENTITY_VALUE } from '../../../src/editor/view/world/entity-values.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';

const LAND = 2;
const VOID = 0;
/** A seat the map's roster leaves out, which keeps the colour of its own slot. */
const OFF_ROSTER = 3;
const HOUSE = 1;
const SIGNPOST = 2;
const HEAP = 4;
const PILE = 7;
const MIXED_PILE = 8;
const TREE = 3;
const BEECH = 5;
const STONE = 6;
const ROCK = 690;
const FLOWERS = 700;
/** The Obiekty stage's names of two graphics: a beech a resource node stands as, and flowers. */
const GRAPHIC_LABELS: ReadonlyMap<number, string> = new Map([
  [BEECH, 'Buk 1'],
  [FLOWERS, 'Kwiaty 3'],
]);

/** Meadow, the old `water all` set no tool paints, and void. */
const VIEW: Pick<MapConversionView, 'patterns' | 'pointTypes'> = {
  patterns: [
    { editName: 'meadow 01', editGroups: ['meadow green'], logicType: LAND },
    { editName: 'water 01', editGroups: ['water all'], logicType: LAND },
    { editName: 'border', editGroups: ['misc'], logicType: VOID },
  ],
  pointTypes: [],
};

/** The world's numbers per entity id as it posts them. */
function byEntity(entries: readonly (readonly [number, number])[]): Int32Array {
  const values = new Int32Array(Math.max(...entries.map(([id]) => id)) + 1).fill(NO_ENTITY_VALUE);
  for (const [id, value] of entries) values[id] = value;
  return values;
}

async function editorNames() {
  const words = await loadEditorMessages('pol');
  // Wood grows and stone is mined, as the content's gathering rows say.
  const gathering = (bioLandscape: boolean) => ({
    bioLandscape,
    yieldPerNode: 0,
    depositSize: 0,
    depositLevels: 0,
  });
  const sandbox = sandboxContent();
  const content = {
    ...sandbox,
    goods: sandbox.goods.map((good) =>
      good.id === 'wood' || good.id === 'stone'
        ? { ...good, gathering: gathering(good.id === 'wood') }
        : good,
    ),
  };
  // A building of an upgrade chain, standing a level up from its first.
  const house = content.buildings.find((row) => row.upgradeTarget !== undefined);
  const wood = content.goods.find((good) => good.id === 'wood');
  const stone = content.goods.find((good) => good.id === 'stone');
  if (house === undefined || wood === undefined || stone === undefined)
    throw new Error('the sandbox has a house, wood and stone');
  const world = {
    tick: 0,
    events: [],
    entities: [
      {
        id: HOUSE,
        components: { Building: { buildingType: house.typeId, level: 1 }, Owner: { player: 1 } },
      },
      { id: SIGNPOST, components: { Signpost: { links: [] }, Owner: { player: 0 } } },
      { id: HEAP, components: { GroundDrop: { goodType: wood.typeId } } },
      // Goods laid on the ground: five of one, and two of one with one of another.
      { id: PILE, components: { Stockpile: { amounts: [[wood.typeId, 5]] } } },
      {
        id: MIXED_PILE,
        components: {
          Stockpile: {
            amounts: [
              [wood.typeId, 2],
              [stone.typeId, 1],
            ],
          },
        },
      },
    ],
  };
  // One meadow cell, then one of the old water set.
  const ground = { width: 2, height: 1, names: ['meadow 01', 'water 01'], a: [0, 1], b: [0, 1] };
  return {
    words,
    world,
    names: createHexNames({
      world,
      resourceGoods: byEntity([
        [TREE, wood.typeId],
        [BEECH, wood.typeId],
        [STONE, stone.typeId],
      ]),
      resourceGraphics: byEntity([[BEECH, BEECH]]),
      graphicLabel: (index) => GRAPHIC_LABELS.get(index) ?? null,
      content,
      uiString: (_table, _id, fallback) => fallback,
      script: { players: [{ player: 0, type: 'human', tribeId: 1, colorId: 2 }] },
      ground: { patterns: ground, materials: materialTable(VIEW) },
      words,
    }),
  };
}

describe('the hex names', () => {
  it('names a building with its level and owner, a resource and a landscape by the stage’s label, else by its good or as a landscape', async () => {
    const { names, words } = await editorNames();
    expect(names.thing({ kind: 'entity', id: HOUSE })).toMatchObject({
      name: expect.stringMatching(/, poziom 2$/),
      owner: 1,
    });
    expect(names.thing({ kind: 'entity', id: SIGNPOST })).toEqual({ name: 'Drogowskaz', owner: 0 });
    expect(names.thing({ kind: 'entity', id: TREE })).toEqual({ name: 'Drewno', owner: null });
    expect(names.thing({ kind: 'entity', id: BEECH })).toEqual({ name: 'Buk 1', owner: null });
    expect(names.thing({ kind: 'landscape', typeId: FLOWERS })?.name).toBe('Kwiaty 3');
    expect(names.thing({ kind: 'landscape', typeId: ROCK })?.name).toBe(words.shell.hexLine.landscape);
    // A kind the line does not name leaves the hex to its ground.
    expect(names.thing({ kind: 'entity', id: HEAP })).toBeNull();
  });

  it('labels a building with its level and owner, and goods on the ground by their good and units', async () => {
    const { names, world } = await editorNames();
    const thing = (id: number) => {
      const found = world.entities.find((entity) => entity.id === id);
      if (found === undefined) throw new Error(`no entity ${id}`);
      return names.label(found);
    };
    expect(thing(HOUSE)).toMatchObject({
      kind: 'building',
      name: expect.stringMatching(/, poziom 2$/),
      owner: 1,
    });
    expect(thing(SIGNPOST)).toEqual({ kind: 'signpost', name: 'Drogowskaz', count: 1, owner: 0 });
    expect(thing(PILE)).toEqual({ kind: 'goods', name: 'Drewno', count: 5, owner: null });
    expect(thing(MIXED_PILE)).toEqual({
      kind: 'goods',
      name: '2 × Drewno, 1 × Kamień',
      count: 1,
      owner: null,
    });
  });

  it('tells a growing resource from a mined one, a building from any other thing', async () => {
    const { names } = await editorNames();
    expect(names.kind({ kind: 'entity', id: TREE })).toBe('plant');
    expect(names.kind({ kind: 'entity', id: STONE })).toBe('deposit');
    expect(names.kind({ kind: 'entity', id: HOUSE })).toBe('building');
    expect(names.kind({ kind: 'entity', id: SIGNPOST })).toBe('other');
    expect(names.kind({ kind: 'landscape', typeId: ROCK })).toBe('other');
  });

  it("names a seat's lobby colour in running text, the colour of its slot off the roster", async () => {
    const { names } = await editorNames();
    expect(names.ownerColour(0)).toBe('żółty');
    expect(names.ownerColour(OFF_ROSTER)).toBe('cyjan');
  });

  it("names the ground by the editor's word", async () => {
    const { names } = await editorNames();
    expect(names.ground(0, 0)).toBe('Łąka');
    expect(names.ground(3, 1)).toBe('Ciemna woda');
  });

  it('names a unit of the documents by the names it has in the world', async () => {
    const { names, words } = await editorNames();
    const content = sandboxContent();
    const animal = content.animals[0];
    const species = content.tribes.find((tribe) => tribe.typeId === animal?.tribeType);
    expect(names.unitName('signpost', '')).toBe('Drogowskaz');
    expect(names.unitName('animal', species?.id ?? '')).toBeTruthy();
    expect(names.unitName('vehicle', 'no such vehicle')).toBeNull();
    expect(words.shell.hexLine.landscape).toBeTruthy();
  });
});
