import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { MONSTER_TRIBE_WERESNAKE, MONSTER_TRIBE_WEREWOLF } from '@open-northland/content/catalog/creatures';
import { JOB_CIVILIST } from '@open-northland/content/catalog/jobs';
import { cellAnchorNode, components, type Simulation } from '@open-northland/sim';
import { monsterFields } from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

const CIVILIZATIONS = [1, 2, 3, 4, 7] as const;
const CREATURES = ['weresnake', 'werewolf'] as const;
function build(sim: Simulation): void {
  for (const [row, tribe] of CIVILIZATIONS.entries()) {
    for (const [column, female] of [false, true, false, true].entries()) {
      const node = cellAnchorNode(6 + column * 4, 5 + row * 4);
      sim.enqueueSetup({
        kind: 'spawnSettler',
        tribe,
        jobType: JOB_CIVILIST,
        ...(female ? { female } : {}),
        owner: 0,
        x: node.hx,
        y: node.hy,
      });
    }
  }
  for (const [column, species] of CREATURES.entries()) {
    const node = cellAnchorNode(8 + column * 6, 25);
    sim.enqueueSetup({
      kind: 'spawnSettler',
      ...monsterFields(sim.content, species),
      owner: 0,
      x: node.hx,
      y: node.hy,
    });
  }
}

export const personalNamesScene: SceneDefinition = {
  id: 'personal-names',
  seed: 731,
  terrain: grassTerrain(28, 32),
  build,
  graphicTribes: [...CIVILIZATIONS, MONSTER_TRIBE_WERESNAKE, MONSTER_TRIBE_WEREWOLF],
  initialZoom: 0.9,
  runTicks: 1,
  checks: [
    {
      label: 'all civilizations and both creature tribes have distinct personal identities',
      predicate: (sim) => {
        const people = [...sim.world.query(components.Person)];
        return (
          people.length === 22 &&
          people.every((e) => sim.world.has(e, components.NameIdentity)) &&
          new Set(people.map((e) => sim.world.get(e, components.NameIdentity).name)).size === 22
        );
      },
    },
  ],
};
