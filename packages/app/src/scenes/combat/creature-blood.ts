import { grassTerrain } from '@open-northland/content/catalog/buildings';
import {
  MONSTER_TRIBE_DRAGON,
  MONSTER_TRIBE_WERESNAKE,
  MONSTER_TRIBE_WEREWOLF,
} from '@open-northland/content/catalog/creatures';
import { JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { cellAnchorNode, components, type Simulation, systems } from '@open-northland/sim';
import { PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { ARMED, monsterFields, spawnSettlerAtNode } from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

const ENDURANCE = 1_000_000;
const MONSTER_SUBJECTS = ['werewolf', 'weresnake', 'dragon'] as const;

function build(sim: Simulation): void {
  const subjects = [
    { tribe: PRIMARY_TRIBE, jobType: JOB_SOLDIER },
    ...MONSTER_SUBJECTS.map((species) => monsterFields(sim.content, species)),
  ];
  for (const [column, subject] of subjects.entries()) {
    const node = cellAnchorNode(4 + column * 5, 9);
    const target = systems.createSettler(
      sim.world,
      sim.content,
      sim.rng,
      { ...subject, owner: 2, x: node.hx + 1, y: node.hy },
      sim.names,
    );
    if (target === null) throw new Error('Missing creature blood subject');
    const attacker = spawnSettlerAtNode(sim, ARMED.shortSword, node, 0);
    for (const entity of [attacker, target]) {
      // Keep the comparison running without inflating the HP reference used by visible wounds.
      sim.world.mut(entity, components.Health).hitpoints = ENDURANCE;
      sim.world.mut(entity, components.Stance).mode = systems.MILITARY_MODE.IGNORE;
    }
    components.setMissionBehaviour(sim.world, target, MISSION_BEHAVIOUR.PASSIVE, true);
    sim.enqueueSetup({ kind: 'attackUnit', entity: attacker, target });
  }
}

export const creatureBloodScene: SceneDefinition = {
  id: 'creature-blood',
  seed: 84,
  terrain: grassTerrain(25, 19),
  graphicTribes: [PRIMARY_TRIBE, MONSTER_TRIBE_WEREWOLF, MONSTER_TRIBE_WERESNAKE, MONSTER_TRIBE_DRAGON],
  initialZoom: 1.25,
  build,
  runTicks: 240,
  checks: [
    {
      label: 'all four subjects take wounds while keeping their maximum health',
      predicate: (sim) => {
        const subjects = [...sim.world.query(components.Settler, components.Owner, components.Health)].filter(
          (e) => sim.world.get(e, components.Owner).player === 2,
        );
        return (
          subjects.length === 4 &&
          subjects.every((e) => {
            const hp = sim.world.get(e, components.Health);
            const tribe = sim.world.get(e, components.Settler).tribe;
            const pool = sim.content.species.find((row) => row.tribe === tribe)?.hitpoints;
            return (
              hp.hitpoints > 0 &&
              hp.hitpoints < ENDURANCE &&
              (tribe !== MONSTER_TRIBE_DRAGON || (pool !== undefined && hp.max === pool))
            );
          })
        );
      },
    },
  ],
};
