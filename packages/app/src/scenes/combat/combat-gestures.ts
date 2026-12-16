import { CHEER_ATOMIC } from '@open-northland/content/catalog/atomics';
import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { JOB_BUILDER, JOB_CIVILIST, JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { cellAnchorNode, components, type Entity, type Simulation, systems } from '@open-northland/sim';
import { ENEMY_PLAYER, HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  ARMED,
  CIVILIAN,
  type SandboxPerson,
  spawnSettlerAtNode,
  spawnSettlerDirect,
} from '@open-northland/world/game/sandbox/index';
import { holdsSometimeDuring } from '../runtime.js';
import { goodBySlug } from '../sandbox-queries.js';
import type { SceneDefinition } from '../types.js';

const { Carrying, CurrentAtomic, Health, Owner, Settler, Stance } = components;
const HITPOINTS = 1_000_000;
/** The swords roll between two attack takes, so their duels show the variation. */
const DUELLISTS: readonly SandboxPerson[] = [
  JOB_BUILDER,
  JOB_SOLDIER,
  ARMED.shortSword,
  ARMED.longSword,
  ARMED.shortBow,
  ARMED.longBow,
];
const BOWMEN: ReadonlySet<SandboxPerson> = new Set([ARMED.shortBow, ARMED.longBow]);
/** Half-cell nodes between a duel's attacker and target: adjacent for a blow, a few cells for a shot. */
const MELEE_GAP = 1;
const BOW_GAP = 9;

function sturdy(sim: Simulation, e: Entity): Entity {
  const health = sim.world.mut(e, Health);
  health.hitpoints = HITPOINTS;
  health.max = HITPOINTS;
  return e;
}

function build(sim: Simulation): void {
  for (const [i, who] of DUELLISTS.entries()) {
    const from = cellAnchorNode(5, 4 + i * 5);
    const target = sturdy(
      sim,
      spawnSettlerAtNode(
        sim,
        JOB_SOLDIER,
        { hx: from.hx + (BOWMEN.has(who) ? BOW_GAP : MELEE_GAP), hy: from.hy },
        ENEMY_PLAYER,
      ),
    );
    sim.world.mut(target, Stance).mode = systems.MILITARY_MODE.IGNORE;
    // The slower civilian swing needs a passive target; repeated soldier blows otherwise interrupt it.
    if (who === JOB_BUILDER) {
      components.setMissionBehaviour(sim.world, target, MISSION_BEHAVIOUR.PASSIVE, true);
    }
    const attacker = sturdy(sim, spawnSettlerAtNode(sim, who, from, HUMAN_PLAYER));
    sim.world.mut(attacker, Stance).mode = systems.MILITARY_MODE.ATTACK;
    sim.enqueueSetup({ kind: 'attackUnit', entity: attacker, target });
  }
  // Resting archers stay beyond the duels' threat radius so their idle gestures remain visible.
  for (const [i, bowman] of [ARMED.shortBow, ARMED.longBow].entries()) {
    const archer = spawnSettlerDirect(sim, bowman, 23 + i * 3, 7, HUMAN_PLAYER);
    sim.world.mut(archer, Stance).mode = systems.MILITARY_MODE.IGNORE;
  }
  for (const [i, need] of (['hunger', 'fatigue'] as const).entries()) {
    const archer = spawnSettlerDirect(sim, ARMED.shortBow, 23 + i * 3, 13, HUMAN_PLAYER);
    sim.world.mut(archer, Stance).mode = systems.MILITARY_MODE.IGNORE;
    if (need === 'hunger')
      sim.world.add(archer, Carrying, { goodType: goodBySlug(sim, 'food_simple'), amount: 1 });
    sim.enqueueSetup({ kind: 'orderNeed', entity: archer, need });
  }
  // A bride weds a man with a trade before a civilian, so the groom beside her is a builder and the
  // civilians stay guests to cheer.
  const bride = spawnSettlerDirect(sim, CIVILIAN.woman, 23, 19, HUMAN_PLAYER);
  spawnSettlerDirect(sim, JOB_BUILDER, 24, 19, HUMAN_PLAYER);
  spawnSettlerDirect(sim, JOB_CIVILIST, 26, 19, HUMAN_PLAYER);
  sim.enqueueSetup({ kind: 'marry', entity: bride });
}

export const combatGesturesScene: SceneDefinition = {
  id: 'combat-gestures',
  seed: 71,
  needs: true,
  terrain: grassTerrain(32, 34),
  build,
  initialZoom: 0.75,
  runTicks: 720,
  checks: [
    {
      label: 'a nearby civilian celebrates the completed wedding',
      predicate: (sim) =>
        holdsSometimeDuring(combatGesturesScene, sim.tick, (probe) =>
          [...probe.world.query(CurrentAtomic)].some(
            (e) => probe.world.get(e, CurrentAtomic).atomicId === CHEER_ATOMIC,
          ),
        ),
    },
    {
      label: 'every duel lands blows while every participant survives',
      predicate: (sim) => {
        let woundedTargets = 0;
        for (const e of sim.world.query(Settler, Health, Owner)) {
          const health = sim.world.get(e, Health);
          if (health.hitpoints <= 0) return false;
          if (sim.world.get(e, Owner).player === ENEMY_PLAYER && health.hitpoints < HITPOINTS)
            woundedTargets++;
        }
        return woundedTargets === DUELLISTS.length;
      },
    },
  ],
};
