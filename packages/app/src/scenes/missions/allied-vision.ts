import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { cellAnchorNode, FOG_STATE, type Simulation, systems } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { ARMED, spawnSettlerDirect } from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

/**
 * Allied vision under recon fog of war: a mutual friend you have met keeps its far eastern clearing
 * in your sight and its neighbour discovered, while an undiscovered friend and a hermit beyond every
 * eye stay hidden. The browser view shows the east clearing lit with no unit of yours near it, and
 * the diplomacy window listing the met ally and its neighbour; turning neutral or hostile toward the
 * ally there fades the clearing back to grey.
 */

const MAP_W = 60;
const MAP_H = 12;

/** A mutual friend you have met: one fog mask with the human seat while the stances hold. */
const ALLY_PLAYER = 1;
/** Stands inside the ally's eye alone, so only the shared mask can discover it for you; neutral
 *  both ways, so nobody picks a fight. */
const NEIGHBOUR_PLAYER = 2;
/** Spawned beyond every eye and staying there, so discovery has a negative to prove. */
const HERMIT_PLAYER = 3;
/** A mutual friend nobody has met yet: stays off your mask until you actually meet on the map. */
const UNMET_ALLY_PLAYER = 4;

const HUMAN_AT = { x: 6, y: 6 } as const;
/** Beside your soldier so you and the ally meet naturally on the first vision rebuild. */
const ALLY_ENVOY_AT = { x: 8, y: 6 } as const;
/** 34 cells east of your soldier: far beyond its 544 px eye, inside nothing of yours. */
const ALLY_AT = { x: 40, y: 6 } as const;
/** 4 cells (272 px) east of the ally, well inside its 544 px eye. */
const NEIGHBOUR_AT = { x: 44, y: 6 } as const;
/** 18 cells east of the ally (1224 px), outside its eye; the map's far corner. */
const HERMIT_AT = { x: 58, y: 11 } as const;
/** Between the two clearings, outside every eye: mutual friend, never seen. */
const UNMET_ALLY_AT = { x: 24, y: 1 } as const;

function build(sim: Simulation): void {
  spawnSettlerDirect(sim, ARMED.shortSword, HUMAN_AT.x, HUMAN_AT.y, HUMAN_PLAYER);
  spawnSettlerDirect(sim, ARMED.shortSword, ALLY_ENVOY_AT.x, ALLY_ENVOY_AT.y, ALLY_PLAYER);
  spawnSettlerDirect(sim, ARMED.shortSword, ALLY_AT.x, ALLY_AT.y, ALLY_PLAYER);
  spawnSettlerDirect(sim, ARMED.shortSword, NEIGHBOUR_AT.x, NEIGHBOUR_AT.y, NEIGHBOUR_PLAYER);
  spawnSettlerDirect(sim, ARMED.shortSword, HERMIT_AT.x, HERMIT_AT.y, HERMIT_PLAYER);
  spawnSettlerDirect(sim, ARMED.shortSword, UNMET_ALLY_AT.x, UNMET_ALLY_AT.y, UNMET_ALLY_PLAYER);
  sim.enqueueSetup({ kind: 'setAlliedVision', enabled: true });
  sim.enqueueSetup({ kind: 'setDiplomacy', from: HUMAN_PLAYER, to: ALLY_PLAYER, state: 'friend' });
  sim.enqueueSetup({ kind: 'setDiplomacy', from: ALLY_PLAYER, to: HUMAN_PLAYER, state: 'friend' });
  sim.enqueueSetup({ kind: 'setDiplomacy', from: HUMAN_PLAYER, to: UNMET_ALLY_PLAYER, state: 'friend' });
  sim.enqueueSetup({ kind: 'setDiplomacy', from: UNMET_ALLY_PLAYER, to: HUMAN_PLAYER, state: 'friend' });
  for (const player of [HUMAN_PLAYER, ALLY_PLAYER]) {
    sim.enqueueSetup({ kind: 'setDiplomacy', from: player, to: NEIGHBOUR_PLAYER, state: 'neutral' });
    sim.enqueueSetup({ kind: 'setDiplomacy', from: NEIGHBOUR_PLAYER, to: player, state: 'neutral' });
  }
}

/** The human seat's raw fog state at visual cell (x, y). */
function humanSees(sim: Simulation, at: { readonly x: number; readonly y: number }): boolean {
  const node = cellAnchorNode(at.x, at.y);
  const cell = systems.cellOfNode(node.hx, node.hy);
  return sim.fog?.stateAt(HUMAN_PLAYER, cell.cx, cell.cy) === FOG_STATE.VISIBLE;
}

export const alliedVisionScene: SceneDefinition = {
  id: 'allied-vision',
  seed: 37,
  terrain: grassTerrain(MAP_W, MAP_H),
  fog: 'recon-fow',
  build,
  runTicks: 60,
  initialZoom: 0.8,
  checks: [
    {
      label: "the met ally's soldier keeps its clearing in your sight while an unmet ally stays hidden",
      predicate: (sim) =>
        sim.fog?.visionGroupOf(ALLY_PLAYER) === HUMAN_PLAYER &&
        sim.fog?.visionGroupOf(UNMET_ALLY_PLAYER) === UNMET_ALLY_PLAYER &&
        humanSees(sim, ALLY_AT) &&
        humanSees(sim, NEIGHBOUR_AT) &&
        !humanSees(sim, HERMIT_AT) &&
        !humanSees(sim, UNMET_ALLY_AT),
    },
    {
      label: "the neighbour inside the ally's eye is discovered for you, the hermit and unmet ally are not",
      predicate: (sim) =>
        sim.hasMetPlayer(HUMAN_PLAYER, ALLY_PLAYER) &&
        sim.hasMetPlayer(HUMAN_PLAYER, NEIGHBOUR_PLAYER) &&
        !sim.hasMetPlayer(HUMAN_PLAYER, HERMIT_PLAYER) &&
        !sim.hasMetPlayer(HUMAN_PLAYER, UNMET_ALLY_PLAYER),
    },
  ],
};
