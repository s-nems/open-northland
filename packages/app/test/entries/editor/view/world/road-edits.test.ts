import { IN_SET, OUT_OF_SET } from '@open-northland/editor/model';
import { NODE_FACT, type NodeFactsAnswer, type WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { drawRoadEdits, joinRoads } from '../../../../../src/entries/editor/view/world/road-edits.js';

const WIDTH = 4;
const WALK = NODE_FACT.walk | NODE_FACT.build;

function hexes(facts: number[]): NodeFactsAnswer {
  return { width: WIDTH, height: 1, facts: Uint8Array.from(facts) } as unknown as NodeFactsAnswer;
}

const built: WorldSnapshot = {
  tick: 0,
  entities: [
    { id: 1, components: { RoadNetwork: { revision: 3 } } },
    { id: 2, components: { RoadShard: { block: 0, nodes: [0, 1], revision: 3 } } },
  ],
} as unknown as WorldSnapshot;

describe('the road a stroke lays, drawn over the world shown', () => {
  it('draws laid nodes the world lets a walker stand on, takes lifted ones out and counts a new revision', () => {
    const join = joinRoads(built, hexes([WALK, WALK, WALK, NODE_FACT.blocked]));
    const roads = Uint8Array.from([OUT_OF_SET, IN_SET, IN_SET, IN_SET]);
    const drawn = drawRoadEdits(built, join, roads, new Set([0, 2, 3]), -1);
    expect(drawn.entities).toEqual([
      { id: 1, components: { RoadNetwork: { revision: -1 } } },
      { id: 2, components: { RoadShard: { block: 0, nodes: [1], revision: -1 } } },
      { id: 3, components: { RoadShard: { block: 0, nodes: [2], revision: -1 } } },
    ]);
  });

  it('is the world shown when the touched nodes stand as it was built', () => {
    const join = joinRoads(built, hexes([WALK, WALK, WALK, WALK]));
    const roads = Uint8Array.from([IN_SET, IN_SET, OUT_OF_SET, OUT_OF_SET]);
    expect(drawRoadEdits(built, join, roads, new Set([0, 1, 2]), -1)).toBe(built);
  });
});
