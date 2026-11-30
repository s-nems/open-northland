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
import { openedFixture } from '../../../../../../../editor/test/fixtures/map.js';
import { openGround, uniformGround } from '../../../../../../../editor/test/support/ground.js';
import type { HexTaker } from '../../../../../../src/entries/editor/layers/hexes.js';
import { ownedNames } from '../../../../../../src/entries/editor/stages/objects/owned/names.js';
import { createOwnedPlacing } from '../../../../../../src/entries/editor/stages/objects/owned/placing.js';
import { worldThings } from '../../../../../../src/entries/editor/stages/objects/replacing.js';
import { loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';
import { CHOICES, HQ, WORLD } from '../../../../../support/players-stage.js';

const SIZE = 40;
const OPEN = NODE_FACT.walk | NODE_FACT.build | NODE_FACT.zone;
/** The world entity of the building of player 20, whose walls block its node and which has no owner. */
const ENTITY = 5;
const NODE = { hx: 10, hy: 10 } as const;

describe("a unit's trial on the map", () => {
  it('waives the take of a unit of player 20 that moves or changes level, as of any unit', async () => {
    const words = await loadEditorMessages('pol');
    const model = openMapModel(openedFixture().map);
    const wild = { id: 'u9', kind: 'building', seat: 'wild', house: 'hq', level: 0, ...NODE } as const;
    model.setDocument(null, 'script', { ...model.main.script, units: [wild] }, ['units']);
    const facts = new Uint8Array(SIZE * SIZE).fill(OPEN);
    facts[NODE.hy * SIZE + NODE.hx] = NODE_FACT.blocked;
    const hexes: NodeFactsAnswer = {
      width: SIZE,
      height: SIZE,
      facts,
      taken: Uint32Array.of(NODE.hy * NODE_SET_STRIDE + NODE.hx),
      takerEntities: Int32Array.of(ENTITY),
      takerLandscapes: Int32Array.of(NO_TAKER),
      ground: new Uint8Array(SIZE * SIZE).fill(GROUND_FACT.walk | GROUND_FACT.build),
    };
    const snapshot = {
      tick: 0,
      entities: [{ id: ENTITY, components: { Position: positionOfNode(NODE.hx, NODE.hy) } }],
      events: [],
    };
    const placing = createOwnedPlacing({
      words,
      scope: model.main,
      choices: CHOICES,
      names: ownedNames({ words, choices: CHOICES, vehicleName: () => null, signpost: 'Drogowskaz' }),
      sails: () => false,
      world: () => ({
        hexes,
        snapshot,
        hexNames: { ...WORLD.hexNames, thing: () => ({ name: 'Kwatera główna', owner: null }) },
      }),
      thingOn: () => null,
    });
    const trial = placing.restand({ ...wild, level: 1 });
    expect('refusal' in trial ? trial.refusal : null).toBeNull();
    // Another unit on that node is still refused, naming what stands there.
    expect(placing.refusalAt({ kind: 'signpost', seat: 0 }, NODE)).toBe('zajęte: Kwatera główna');
  });
});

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
      choices: {
        ...CHOICES,
        footprint: (_house, _level, at) => ({ kept: square(at, 2), walls: square(at, 1), grass: [] }),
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
    const building = { kind: 'building', seat: 0, house: HQ, level: 0 } as const;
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
