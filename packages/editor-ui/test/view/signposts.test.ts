import type { Camera, ElevationField } from '@open-northland/render';
import { positionOfNode, type WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import type { ShownWorld } from '../../src/view/drawn-world.js';
import { createSignpostAids, type SignpostAidsDeps } from '../../src/view/signposts.js';

const FLAT: ElevationField = { maxLift: 0, liftAt: () => 0, liftAtNode: () => 0 };
const CAMERA: Camera = { offsetX: 0, offsetY: 0, scale: 1 };
const SEAT = 1;
const POST: WorldSnapshot['entities'][number] = {
  id: 7,
  components: { Position: positionOfNode(8, 8), Owner: { player: SEAT }, Signpost: { links: [] } },
};

/** The aids over a world of `entities`, with what they told and asked the host, in order. */
function aidsOver(entities: WorldSnapshot['entities']) {
  const said: string[] = [];
  let expecting = false;
  const shown = { world: {}, snapshot: { tick: 0, entities, events: [] } } as unknown as ShownWorld;
  const host: SignpostAidsDeps['host'] = {
    buildOf: () => 1,
    ask: (query) => {
      said.push(query.about);
      return new Promise(() => {});
    },
    expectQuestions: (expected) => {
      if (expected !== expecting) said.push(expected ? 'expect' : 'done');
      expecting = expected;
    },
  };
  const aids = createSignpostAids({
    renderer: { addViewMarks: () => {}, updatePlacementOverlay: () => {} },
    screen: { width: 640, height: 480 },
    camera: () => CAMERA,
    world: () => shown,
    host,
    mapSize: { width: 16, height: 16 },
    elevation: FLAT,
    ownerColour: () => 0,
  });
  return { aids, said };
}

describe('the signpost aids tell the host to expect questions', () => {
  it('from before the first question of a held signpost until it is put down', () => {
    const { aids, said } = aidsOver([]);
    aids.frame(true);
    expect(said).toEqual([]);
    aids.hold({ seat: SEAT, at: { col: 4, row: 4 } });
    expect(said.slice(0, 2)).toEqual(['expect', 'reachAt']);
    // Off the map it is still held.
    aids.hold({ seat: SEAT, at: null });
    aids.frame(true);
    expect(said).not.toContain('done');
    aids.hold(null);
    expect(said.at(-1)).toBe('done');
  });

  it('while „Drogowskazy” shows a map that has a signpost', () => {
    const { aids, said } = aidsOver([POST]);
    aids.showAll(true);
    aids.frame(true);
    expect(said).toEqual(['expect', 'networks']);
    aids.showAll(false);
    aids.frame(true);
    expect(said).toEqual(['expect', 'networks', 'done']);

    const bare = aidsOver([]);
    bare.aids.showAll(true);
    bare.aids.frame(true);
    expect(bare.said).toEqual([]);
  });
});
