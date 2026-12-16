import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { MONSTER_TRIBE_WERESNAKE } from '@open-northland/content/catalog/creatures';
import { cellAnchorNode, components, type Simulation } from '@open-northland/sim';
import { ENEMY_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { ARMED, monsterFields, spawnSandboxSettler } from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

const FORMS = [
  'weresnake_sheep',
  'weresnake_chicken',
  'weresnake_lion',
  'weresnake_wolf',
  'weresnake_bear',
] as const;
const HARMLESS_FORMS: readonly string[] = ['weresnake_sheep', 'weresnake_chicken'];

const FORM_X = [10, 15, 20, 25, 30] as const;

function build(sim: Simulation): void {
  for (const [index, form] of FORMS.entries()) {
    const node = cellAnchorNode(FORM_X[index] ?? 0, 12);
    sim.enqueueSetup({
      kind: 'spawnSettler',
      ...monsterFields(sim.content, form),
      owner: ENEMY_PLAYER,
      x: node.hx,
      y: node.hy,
    });
  }
  // The three soldier forms have targets nearby; the two peaceful job forms remain unobstructed.
  for (const x of [20, 25, 30]) spawnSandboxSettler(sim, ARMED.shortSword, x, 17);
}

export const creatureFormsScene: SceneDefinition = {
  id: 'creature-forms',
  seed: 72,
  terrain: grassTerrain(42, 30),
  build,
  graphicTribes: [PRIMARY_TRIBE, MONSTER_TRIBE_WERESNAKE],
  initialZoom: 0.85,
  runTicks: 240,
  checks: [
    {
      label: 'the harmless sheep and chicken forms remain alive for inspection',
      predicate: (sim) => {
        const alive = new Set<string>();
        for (const entity of sim.world.query(components.Monster)) {
          const species = sim.world.get(entity, components.Monster).species;
          const id = sim.content.species.find((row) => row.typeId === species)?.id;
          if (id !== undefined) alive.add(id);
        }
        return HARMLESS_FORMS.every((form) => alive.has(form));
      },
    },
    {
      label: 'each soldier facing a warrior form takes damage',
      predicate: (sim) => {
        const soldiers = [...sim.world.query(components.Settler, components.Health)]
          .filter((entity) => sim.world.get(entity, components.Settler).tribe === PRIMARY_TRIBE)
          .map((entity) => sim.world.get(entity, components.Health));
        return soldiers.length === 3 && soldiers.every((health) => health.hitpoints < health.max);
      },
    },
  ],
};
