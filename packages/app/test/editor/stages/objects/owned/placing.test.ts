import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { openMapModel } from '@open-northland/editor/model';
import {
  GROUND_FACT,
  NO_TAKER,
  NODE_FACT,
  NODE_SET_STRIDE,
  type NodeFactsAnswer,
  positionOfNode,
} from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../../editor/test/fixtures/map.js';
import { openGround, uniformGround } from '../../../../../../editor/test/support/ground.js';
import type { HexTaker } from '../../../../../src/editor/layers/hexes.js';
import type { OwnedEntry } from '../../../../../src/editor/stages/objects/catalogue/entries.js';
import { ownedNames } from '../../../../../src/editor/stages/objects/owned/names.js';
import { createOwnedPlacing } from '../../../../../src/editor/stages/objects/owned/placing.js';
import { worldThings } from '../../../../../src/editor/stages/objects/replacing.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';
import { CHOICES, HQ, MONSTER, WORLD } from '../../../support/players-stage.js';

const SIZE = 40;
const OPEN = NODE_FACT.walk | NODE_FACT.build | NODE_FACT.zone;

/** The nodes within `reach` rows and columns of `at`. */
const square = (at: { readonly hx: number; readonly hy: number }, reach: number) =>
  Array.from({ length: (2 * reach + 1) ** 2 }, (_, index) => ({
    hx: at.hx - reach + (index % (2 * reach + 1)),
    hy: at.hy - reach + Math.floor(index / (2 * reach + 1)),
  }));

describe('„Zastępuj” for a unit', () => {
  it('takes off for a building whatever stands under its footprint, and nothing past it', async () => {
    const words = await loadEditorMessages('pol');
    const { model } = openGround(
      uniformGround(SIZE / HALF_CELLS_PER_CELL, SIZE / HALF_CELLS_PER_CELL, 'meadow green', 'meadow 01'),
    );
    // Trees under the walls, under the margin and past the footprint, each blocking its node and the next;
    // the one under the margin is a resource node the world names by its graphic alone.
    const trees = [
      { hx: 9, hy: 9 },
      { hx: 12, hy: 12 },
      { hx: 15, hy: 15 },
    ];
    const edit = model.editTerrain(null);
    const beech = edit.nameIndex('objects', 'beech 01');
    for (const { hx, hy } of trees) edit.set('objectType', hy * SIZE + hx, beech);
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    const blocked = trees.flatMap((tree, at) =>
      [0, 1].map((dx) => ({ hx: tree.hx + dx, hy: tree.hy, entity: at + 1 })),
    );
    const facts = new Uint8Array(SIZE * SIZE).fill(OPEN);
    for (const { hx, hy } of blocked) facts[hy * SIZE + hx] = NODE_FACT.blocked;
    const hexes: NodeFactsAnswer = {
      width: SIZE,
      height: SIZE,
      facts,
      taken: Uint32Array.from(blocked.map(({ hx, hy }) => hy * NODE_SET_STRIDE + hx)),
      takerEntities: Int32Array.from(blocked.map(({ entity }) => entity)),
      takerLandscapes: Int32Array.from(blocked.map(() => NO_TAKER)),
      ground: new Uint8Array(SIZE * SIZE).fill(GROUND_FACT.walk | GROUND_FACT.build),
    };
    const resource = 2;
    const beechGraphic = 7;
    const snapshot = {
      tick: 0,
      entities: trees.flatMap(({ hx, hy }, at) =>
        at + 1 === resource ? [] : [{ id: at + 1, components: { Position: positionOfNode(hx, hy) } }],
      ),
      events: [],
    };
    const world = {
      hexes,
      snapshot,
      hexNames: {
        ...WORLD.hexNames,
        thing: () => ({ name: 'Buk', owner: null }),
        graphic: (taker: HexTaker) =>
          taker.kind === 'entity' && taker.id === resource ? beechGraphic : null,
      },
    };
    const placing = createOwnedPlacing({
      words,
      scope: model.main,
      language: () => model.meta.language,
      choices: {
        ...CHOICES,
        footprint: (_house, at) => ({ kept: square(at, 2), walls: square(at, 1), grass: [] }),
      },
      names: ownedNames({ words, choices: CHOICES, vehicleName: () => null, signpost: 'Drogowskaz' }),
      sails: () => false,
      world: () => world,
      thingOn: worldThings({
        scope: model.main,
        world: () => world,
        unitOfEntity: () => null,
        graphicName: (index) => (index === beechGraphic ? 'beech 01' : null),
        // A beech blocks its node and the next.
        graphicCells: () => [
          { dx: 0, dy: 0 },
          { dx: 1, dy: 0 },
        ],
        reach: 1,
      }),
    });
    const building = { kind: 'building', seat: 0, houseType: HQ, set: 'viking' } as const;
    const at = { hx: 10, hy: 10 };
    expect(placing.refusalAt(building, at)).toBe('zajęte: Buk');
    const { cleared, refusal } = placing.clearing(building, at);
    expect([refusal, [...cleared.nodes].sort((a, b) => a - b), cleared.units.size]).toEqual([
      null,
      [9 * SIZE + 9, 12 * SIZE + 12],
      0,
    ]);
    expect(placing.refusalAt(building, at, cleared)).toBeNull();
    const placed = placing.place(building, at, cleared);
    expect('script' in placed ? placed.script.units.at(-1) : placed).toMatchObject({ ...building, ...at });
    // At the edge nothing taken off helps: the map ends under its margin.
    expect(placing.clearing(building, { hx: 1, hy: 1 }).refusal).not.toBeNull();
  });
});

describe('the unit „Postaw” places', () => {
  const entry = (
    slug: string,
    tribe: string,
    group: OwnedEntry['group'] = null,
    kind: OwnedEntry['kind'] = 'person',
  ): OwnedEntry => ({
    thing: 'owned',
    kind,
    slug,
    group,
    tribe,
    house: null,
    looks: 0,
    people: tribe,
    label: slug,
    person: null,
    search: { name: [], graphic: [], place: [] },
  });

  it('names a people only where it is not the seat’s, a hero always, and stands a monster by species', async () => {
    const words = await loadEditorMessages('pol');
    const model = openMapModel(openedFixture().map);
    const placing = createOwnedPlacing({
      words,
      scope: model.main,
      language: () => model.meta.language,
      choices: CHOICES,
      names: ownedNames({ words, choices: CHOICES, vehicleName: () => null, signpost: 'Drogowskaz' }),
      sails: () => false,
      world: () => WORLD,
      thingOn: () => null,
    });
    // Both seats of the fixture are vikings.
    expect(placing.unitOf(entry('woman', 'viking'), 0)).toEqual({
      kind: 'person',
      seat: 0,
      profession: 'civilian',
      sex: 'female',
    });
    expect(placing.unitOf(entry('soldier_bow_long', 'frank'), 1)).toEqual({
      kind: 'person',
      seat: 1,
      tribe: 'frank',
      profession: 'soldier',
      equipment: { weapon: 'bow_long' },
    });
    expect(placing.unitOf(entry('hero_sword_bjarni', 'viking', 'hero'), 0)).toEqual({
      kind: 'person',
      seat: 0,
      tribe: 'viking',
      profession: 'hero',
      hero: 'bjarni',
    });
    expect(placing.unitOf(entry(MONSTER, MONSTER, null, 'monster'), 0)).toEqual({
      kind: 'monster',
      seat: 0,
      species: MONSTER,
    });
    // A trade the content plays nobody as is refused in words.
    expect(placing.unitOf(entry('juggler', 'viking'), 0)).toEqual({
      refusal: 'juggler (nie ma w grze)',
    });
    expect(placing.unitOf(entry('woman', 'viking'), null)).toHaveProperty('refusal');
  });
});
