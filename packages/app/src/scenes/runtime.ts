import { type ContentSet, fullStateBlockAreaCells } from '@open-northland/data';
import {
  halfCellMapFromCells,
  restoreSimulation,
  type SaveGame,
  type ScriptLandscapeType,
  Simulation,
  systems,
} from '@open-northland/sim';
import { FOG_MODE_BY_NAME } from '@open-northland/world/game/fog';
import {
  resolveWorldContent,
  sandboxPalisadeTypes,
  type WorldContentOptions,
} from '@open-northland/world/game/sandbox/index';
import { setupPlacementTribes } from '@open-northland/world/game/world/index';
import type { SceneWorld } from './types.js';

function sceneTerrain(scene: SceneWorld, content: ContentSet) {
  return {
    ...halfCellMapFromCells(scene.terrain),
    landscapes: { types: [...sandboxPalisadeTypes(), ...animalRemainsTypes(content)], placements: [] },
    ...(scene.groundKinds !== undefined ? { groundKinds: scene.groundKinds } : {}),
  };
}

/** The meat pile a dead animal leaves, typed as the map join types it: a heap of the good whose ground
 *  form it is when the content names one, else a decor object. */
function animalRemainsTypes(content: ContentSet): ScriptLandscapeType[] {
  const record = systems.firstLandscapeGfxOf(content, systems.MEAT_LANDSCAPE_SLUG);
  if (record === undefined) return [];
  const good = content.goods.find((g) => g.landscapeType === record.logicType);
  return [
    {
      typeId: record.index,
      walk: fullStateBlockAreaCells(record.walkBlockAreas),
      build: fullStateBlockAreaCells(record.buildBlockAreas),
      groups: [],
      ...(good === undefined ? {} : { good: { goodId: good.id } }),
    },
  ];
}

/**
 * Builds a fresh deterministic sim for a scene world at tick 0, then runs `scene.build`, with the
 * scene's script enabled from the start: the headless twin's shape, where the load pass runs on tick 1.
 */
export function createSceneSim(scene: SceneWorld, options: WorldContentOptions = {}): Simulation {
  const sim = createSceneWorld(scene, options);
  enableSceneScript(sim, scene);
  return sim;
}

/** The load pass runs on the tick this lands, so a scene shown in the browser enables its script only
 *  after the boot tick, where the frame loop can collect the pass's briefing and camera events. */
export function enableSceneScript(sim: Simulation, scene: SceneWorld): void {
  if (scene.missions !== undefined) sim.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
}

/**
 * The scene world with its script still off. The headless twin never passes `options.content`, so
 * copyrighted `content/` never enters tests, and it keeps the clean-room footprints where the browser
 * feeds the real door-shifted ones: a placement-sensitive scene must keep its placements legal under
 * both geometries.
 */
export function createSceneWorld(scene: SceneWorld, options: WorldContentOptions = {}): Simulation {
  const content = resolveWorldContent(scene.terrain, options, scene.contentExtras);
  const sim = new Simulation({
    seed: scene.seed,
    content,
    // Scenes author cell grids; the sim navigates their half-cell lattice.
    map: sceneTerrain(scene, content),
    ...(scene.missions !== undefined ? { missions: scene.missions } : {}),
  });
  scene.build(sim);
  // Scenes run with needs off so an inspection unit cannot starve mid-run. Enqueued after build so it
  // lands before tick 1's needsSystem; `SceneDefinition.needs` opts back in (FIFO, later write wins).
  if (scene.needs !== true) sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
  // Signpost confinement is on in every playable world; scenes enqueue it here, map worlds in their
  // builders.
  sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
  // Enqueued here so the headless twin and the browser run share it; the browser `?progression=` flag
  // enqueues its override after this one (FIFO).
  if (scene.progression === false) sim.enqueueSetup({ kind: 'setProfessionProgression', enabled: false });
  // The browser `?fog=` flag enqueues its override after this one (FIFO).
  if (scene.fog !== undefined && scene.fog !== 'off') {
    sim.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE_BY_NAME[scene.fog] });
  }
  if (scene.participants !== undefined) {
    sim.enqueueSetup({ kind: 'setMatchParticipants', players: scene.participants });
  }
  setupPlacementTribes(sim);
  return sim;
}

/** Restore a save onto the exact content and terrain {@link createSceneSim} resolves, running none of
 *  the scene's build or rule setup: the saved state already carries them. */
export function restoreSceneSim(
  scene: SceneWorld,
  save: SaveGame,
  options: WorldContentOptions = {},
): Simulation {
  const content = resolveWorldContent(scene.terrain, options, scene.contentExtras);
  return restoreSimulation(save, {
    content,
    map: sceneTerrain(scene, content),
    ...(scene.missions !== undefined ? { missions: scene.missions } : {}),
  });
}

/**
 * Whether `predicate` holds at any tick of a fresh run of `scene`, sampled after every step. The
 * end-of-run world can miss a transient truth, so a check claiming "this state was reached" re-runs the
 * same seed. It is a full re-simulation: only a check's fallback path should pay it, after the cheap
 * end-tick sample fails.
 */
export function holdsSometimeDuring(
  scene: SceneWorld,
  ticks: number,
  predicate: (sim: Simulation) => boolean,
): boolean {
  const fresh = createSceneSim(scene);
  for (let i = 0; i < ticks; i++) {
    fresh.step();
    if (predicate(fresh)) return true;
  }
  return false;
}
