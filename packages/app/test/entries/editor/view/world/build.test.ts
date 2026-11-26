import { MapScript, mapLobbySlots, type TerrainMapFile } from '@open-northland/data';
import { entitiesWith, NODE_FACT, nodeSetIndexOf } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { JOB_SOLDIER_SWORD } from '../../../../../src/catalog/jobs.js';
import type { ContentIr } from '../../../../../src/content/ir/rows.js';
import { buildEditorWorld } from '../../../../../src/entries/editor/view/world/build.js';
import { buildMapWorldFromInputs } from '../../../../../src/entries/map/world-inputs.js';
import { mapSession } from '../../../../../src/game/match/session-url.js';
import { AUTHORED_ENTITIES, AUTHORED_ROWS } from '../../../../support/authored-entities.js';
import { authoredMapFile, scriptEntities } from '../../../../support/world-maps.js';

const WALL_TYPE = 82;
const WOOD = 5;
const TREE_TYPE = 4;

/** The authored join rows as a served IR document, as the map world's tests read them, with a palisade
 *  post and a tree a match spawns as a harvestable. */
const IR: ContentIr = {
  ...(AUTHORED_ROWS as ContentIr),
  landscape: [
    {
      typeId: WALL_TYPE,
      id: 'wall',
      maxValency: 100,
      playerIdAllowed: true,
      transitions: [
        [9, WALL_TYPE, 2, 3, 0],
        [10, WALL_TYPE, 2, -1, 0],
      ],
    },
  ],
  landscapeGfx: [
    { index: 691, editName: 'wall_01', logicType: WALL_TYPE },
    { index: 10, editName: 'tree', logicType: TREE_TYPE },
  ],
  gatheringPipeline: [
    { goodType: WOOD, goodId: 'wood', harvest: { landscapeType: TREE_TYPE, gfxIndices: [10] } },
  ],
};

/** Where AUTHORED_ENTITIES's builder stands. */
const BUILDER = { hx: 3, hy: 5 };

/** The authored map with a post of seat 0 at placement 1 between two trees. */
const MAP: TerrainMapFile = {
  ...authoredMapFile(),
  objects: { types: ['tree', 'wall_01'], placements: [6, 8, 0, 8, 8, 1, 10, 8, 0], owners: [null, 0, null] },
};

/** A person's seat and a computer's, whose control the match's session sets up in its second tick. */
const SEATS = MapScript.parse({
  players: [
    { player: 0, type: 'human', tribeId: 1, colorId: 0 },
    { player: 1, type: 'ai', tribeId: 1, colorId: 1 },
  ],
});
const UNITS = scriptEntities(AUTHORED_ENTITIES);

it("draws every entity as a match's start has it, its id included", () => {
  const world = buildEditorWorld({ map: MAP, script: SEATS, entities: UNITS, ir: IR, content: null });
  const session = mapSession(new URLSearchParams({ player: 'observer', seed: '1' }), mapLobbySlots(SEATS));
  const match = buildMapWorldFromInputs({
    map: MAP,
    ir: IR,
    script: SEATS,
    entities: UNITS,
    content: null,
    session,
    missions: false,
    save: null,
  }).sim.snapshot();
  const statics = new Set<number>(world.harvestablePlacements.map(([entity]) => entity));
  expect(world.snapshot.entities).toEqual(match.entities.filter((entity) => !statics.has(entity.id)));
});

it('leaves the resource nodes to the static layer and draws the walls as entities', () => {
  const world = buildEditorWorld({ map: MAP, script: SEATS, entities: UNITS, ir: IR, content: null });
  expect(world.harvestablePlacements.map(([, placement]) => placement)).toEqual([0, 2]);
  expect(entitiesWith(world.snapshot, 'Resource')).toHaveLength(0);
  expect(entitiesWith(world.snapshot, 'Palisade')).toHaveLength(1);
  expect(world.pooledPlacements).toEqual([1]);
});

it('names the resource nodes it leaves out by their good, and the builder by the hex he holds', () => {
  const world = buildEditorWorld({ map: MAP, script: SEATS, entities: UNITS, ir: IR, content: null });
  expect([...world.resourceGoods.values()]).toEqual([WOOD, WOOD]);
  const [builder] = entitiesWith(world.snapshot, 'Settler');
  const { hexes } = world;
  expect((hexes.facts[BUILDER.hy * hexes.width + BUILDER.hx] ?? 0) & NODE_FACT.held).toBe(NODE_FACT.held);
  expect(hexes.takerEntities[nodeSetIndexOf(hexes.taken, BUILDER.hx, BUILDER.hy)]).toBe(builder?.id);
});

it('starts two seats the map leaves unrelated at peace, so their soldiers stand', () => {
  const soldier = (player: number, hx: number) => ({
    tribe: 'viking',
    role: 'soldier_sword',
    player,
    hx,
    hy: 6,
  });
  const map = authoredMapFile();
  const script = MapScript.parse({
    players: [
      { player: 0, type: 'human', tribeId: 1, colorId: 0 },
      { player: 1, type: 'human', tribeId: 1, colorId: 1 },
    ],
  });
  const entities = scriptEntities({ buildings: [], humans: [soldier(0, 4), soldier(1, 6)], animals: [] });
  const rows = { ...IR, jobs: [{ typeId: JOB_SOLDIER_SWORD, id: 'soldier_sword', name: 'soldier_sword' }] };
  const { snapshot } = buildEditorWorld({ map, script, entities, ir: rows, content: null });
  expect(entitiesWith(snapshot, 'Settler')).toHaveLength(2);
  expect(entitiesWith(snapshot, 'Engagement')).toHaveLength(0);
});
