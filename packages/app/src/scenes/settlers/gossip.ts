import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { GATHERERS } from '@open-northland/content/catalog/ids/index';
import { JOB_CIVILIST, JOB_COLLECTOR, JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import type { Entity, Fixed, Simulation } from '@open-northland/sim';
import { components, fx, ONE, systems } from '@open-northland/sim';
import {
  CIVILIAN,
  isPlayedAs,
  placeResourceNode,
  placeSandboxBerryBush,
  type SandboxPerson,
  spawnSettlerDirect,
} from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

const MAP_W = 36;
const MAP_H = 12;

const CIRCLE = [
  { x: 4, y: 5 },
  { x: 7, y: 5 },
  { x: 5, y: 7 },
] as const;
const SOLDIER = { x: 3, y: 7 } as const;

const TREE = { x: 24, y: 4 } as const;
const WOODCUTTER = { x: 23, y: 4 } as const;
const WOMAN = { x: 19, y: 7 } as const;

const BUSH = { x: 32, y: 6 } as const;
const HUNGRY_SPOT = { x: 31, y: 6 } as const;
const SLEEPY_SPOT = { x: 33, y: 8 } as const;

/** The company bar spent whole: enjoyment `ONE` is fully lonely. */
const LONELY_WHOLE: Fixed = ONE;
/** Five percent of a bar under the seek threshold, so the woodcutter works for the run's first minute
 *  and crosses it with time left to walk over and chat. */
const ALMOST_LONELY: Fixed = fx.sub(systems.NEED_DRIVE_THRESHOLD, fx.div(ONE, fx.fromInt(20)));
/** Over the eat and sleep thresholds. */
const PRESSING: Fixed = fx.div(fx.fromInt(19), fx.fromInt(20));
/** End-of-run bound proving a settler chatted: without a chat the bar would sit pinned at ONE, and one
 *  chat lifts it out of the drive band for the rest of the run. */
const REFILLED: Fixed = systems.NEED_DRIVE_THRESHOLD;

/** Covers the woodcutter's chopping, his walk, and the chats of the circle, whose third member waits
 *  out the first pair's two 247-tick rounds. */
const RUN_TICKS = 2400;
const INITIAL_ZOOM = 0.9;

const { SettlerNeeds, Settler } = components;

/** Authors every need, since the spawn's seeded random levels would blur the thresholds. */
function spawnActor(
  sim: Simulation,
  who: SandboxPerson,
  x: number,
  y: number,
  needs: { hunger?: Fixed; fatigue?: Fixed; enjoyment?: Fixed },
): Entity {
  const e = spawnSettlerDirect(sim, who, x, y);
  const s = systems.mutNeeds(sim.world, e, sim.tick);
  s.hunger = needs.hunger ?? fx.fromInt(0);
  s.fatigue = needs.fatigue ?? fx.fromInt(0);
  s.piety = fx.fromInt(0);
  s.enjoyment = needs.enjoyment ?? fx.fromInt(0);
  return e;
}

function build(sim: Simulation): void {
  for (const spot of CIRCLE) spawnActor(sim, JOB_CIVILIST, spot.x, spot.y, { enjoyment: LONELY_WHOLE });
  spawnActor(sim, JOB_SOLDIER, SOLDIER.x, SOLDIER.y, { enjoyment: LONELY_WHOLE });

  const wood = GATHERERS.find((g) => g.id === 'wood');
  if (wood === undefined) throw new Error('gossip scene: no wood gatherer spec');
  placeResourceNode(sim, wood, TREE.x, TREE.y);
  spawnActor(sim, JOB_COLLECTOR, WOODCUTTER.x, WOODCUTTER.y, { enjoyment: ALMOST_LONELY });
  spawnActor(sim, CIVILIAN.woman, WOMAN.x, WOMAN.y, { enjoyment: fx.div(ONE, fx.fromInt(2)) });

  placeSandboxBerryBush(sim, BUSH.x, BUSH.y);
  spawnActor(sim, JOB_CIVILIST, HUNGRY_SPOT.x, HUNGRY_SPOT.y, { hunger: PRESSING });
  spawnActor(sim, JOB_CIVILIST, SLEEPY_SPOT.x, SLEEPY_SPOT.y, { fatigue: PRESSING });
}

/** The need levels of every settler played as `who`: a woman as hers, not the civilian's. */
function ofJob(sim: Simulation, who: SandboxPerson): { enjoyment: Fixed; hunger: Fixed; fatigue: Fixed }[] {
  const out: { enjoyment: Fixed; hunger: Fixed; fatigue: Fixed }[] = [];
  for (const e of sim.world.query(Settler)) {
    if (isPlayedAs(sim, e, who)) out.push(systems.needLevels(sim.world.get(e, SettlerNeeds), sim.tick));
  }
  return out;
}

export const gossipScene: SceneDefinition = {
  id: 'gossip',
  seed: 21,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  needs: true,
  runTicks: RUN_TICKS,
  initialZoom: INITIAL_ZOOM,
  checks: [
    {
      label: 'every civilian chatted its company bar back down (started spent, ended refilled)',
      predicate: (sim) => {
        const civilians = ofJob(sim, JOB_CIVILIST);
        // The 3 circle members + the hungry and sleepy bubble settlers.
        return civilians.length === 5 && civilians.every((s) => s.enjoyment < REFILLED);
      },
    },
    {
      label: 'the woodcutter left his tree mid-run and chatted (bar would pin at ONE otherwise)',
      predicate: (sim) => {
        const cutters = ofJob(sim, JOB_COLLECTOR);
        return cutters.length === 1 && cutters.every((s) => s.enjoyment < fx.div(ONE, fx.fromInt(2)));
      },
    },
    {
      label: 'the soldier never chatted - his frozen company bar is still spent whole (forbidatomic 14/15)',
      predicate: (sim) => {
        const soldiers = ofJob(sim, JOB_SOLDIER);
        return soldiers.length === 1 && soldiers.every((s) => s.enjoyment === ONE);
      },
    },
    {
      label: 'the hungry settler foraged the bush and the sleepy one napped (both needs met)',
      predicate: (sim) => {
        for (const e of sim.world.query(Settler)) {
          const s = systems.needLevels(sim.world.get(e, SettlerNeeds), sim.tick);
          if (s.hunger >= systems.NEED_DRIVE_THRESHOLD || s.fatigue >= systems.NEED_DRIVE_THRESHOLD)
            return false;
        }
        return true;
      },
    },
  ],
};
