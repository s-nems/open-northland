import { ANIMAL_TRIBE_WOLVES } from '@open-northland/content/catalog/animal-tribes';
import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { ANIMAL_FLAG } from '@open-northland/data';
import { cellAnchorNode, components } from '@open-northland/sim';
import { enqueuePlacements } from '@open-northland/world/game/world/build';
import { expect, it } from 'vitest';
import { createSceneWorld } from '../../../src/scenes/runtime.js';

/** A `setanimal` flags word: no breeding and no hitpoint damage. */
const FLAGS = ANIMAL_FLAG.NEVER_BREEDS | ANIMAL_FLAG.TAKES_NO_DAMAGE;

it("hands an authored animal's flags word to the creature it spawns", () => {
  const flagged = cellAnchorNode(3, 3);
  const plain = cellAnchorNode(8, 8);
  const sim = createSceneWorld({
    seed: 1,
    terrain: grassTerrain(12, 12),
    build: (s) =>
      enqueuePlacements(s, [
        { kind: 'animal', tribe: ANIMAL_TRIBE_WOLVES, x: flagged.hx, y: flagged.hy, flags: FLAGS },
        { kind: 'animal', tribe: ANIMAL_TRIBE_WOLVES, x: plain.hx, y: plain.hy },
      ]),
  });
  sim.step();
  const wolves = [...sim.world.canonicalQuery(components.Settler)].filter(
    (e) => sim.world.get(e, components.Settler).tribe === ANIMAL_TRIBE_WOLVES,
  );
  expect(wolves.map((e) => sim.world.tryGet(e, components.AnimalFlags)?.bits)).toEqual([FLAGS, undefined]);
});
