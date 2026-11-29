import { cellAnchorNode, components, systems } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { grassTerrain, VIKING } from '../../../src/catalog/buildings.js';
import { JOB_BUILDER } from '../../../src/catalog/jobs.js';
import { enqueuePlacements } from '../../../src/game/world/build.js';
import { createSceneWorld } from '../../../src/scenes/runtime.js';

const POOL = 9999;
const SCALE_PCT = 180;

it("gives a placed person the map's own hit points and drawn size, and another his people's", () => {
  const boss = cellAnchorNode(3, 3);
  const plain = cellAnchorNode(8, 8);
  const sim = createSceneWorld({
    seed: 1,
    terrain: grassTerrain(12, 12),
    build: (s) =>
      enqueuePlacements(s, [
        {
          kind: 'human',
          jobType: JOB_BUILDER,
          tribe: VIKING,
          x: boss.hx,
          y: boss.hy,
          owner: 0,
          hitpoints: POOL,
          scalePct: SCALE_PCT,
        },
        { kind: 'human', jobType: JOB_BUILDER, tribe: VIKING, x: plain.hx, y: plain.hy, owner: 0 },
      ]),
  });
  sim.step();
  const people = [...sim.world.canonicalQuery(components.Settler)];
  expect(people.map((e) => sim.world.get(e, components.Health).max)).toEqual([POOL, systems.HUMAN_HITPOINTS]);
  expect(people.map((e) => sim.world.tryGet(e, components.VisualScale)?.pct)).toEqual([SCALE_PCT, undefined]);
});
