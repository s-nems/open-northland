import { buildingFootprints } from '@open-northland/content/ir/joins';
import type { ContentIr } from '@open-northland/content/ir/rows';
import type { ContentSet, LoweredMapScript, TerrainEntities, TerrainMapFile } from '@open-northland/data';
import { type GameSession, localPlayerOf } from '@open-northland/lockstep';
import type { Entity, SaveGame } from '@open-northland/sim';
import { sessionMapScript } from '../match/seat-tribes.js';
import { sessionWorldOptions } from '../match/session-world.js';
import { buildMapWorld, type MapWorldOptions, restoreMapWorld, type WorldTerrain } from './map-world.js';
import type { BuiltWorld } from './setup.js';

/**
 * What the `?map=` world is built from: the documents the boot loaded and the session. Plain
 * structured-cloneable data, so the worker that runs the sim builds the world from the same message
 * the main thread would have built it from.
 */
export interface MapWorldInputs {
  /** The map's terrain; null plays the demo strip. */
  readonly map: TerrainMapFile | null;
  readonly ir: ContentIr | null;
  readonly script: LoweredMapScript | null;
  /** The map's authored units, which its script document carries. */
  readonly entities: TerrainEntities | null;
  /** Real decoded content; null runs the sandbox catalog. */
  readonly content: ContentSet | null;
  readonly session: GameSession;
  /** The rules fingerprint of the map the documents are, which a restored save that records one must
   *  have been taken on; absent for a map with none. */
  readonly mapRulesFingerprint?: string;
  /** `?missions=`, a local diagnostic a relayed world never reads; null keeps the map's default. */
  readonly missions: boolean | null;
  /** The staged save the world restores instead of building fresh. */
  readonly save: SaveGame | null;
}

/** The map placements the static layer joins to the sim's entities; empty on a restore, whose
 *  entities come out of the save. */
export interface MapWorldPlacements {
  readonly harvestablePlacements: readonly (readonly [Entity, number])[];
  /** The chest and ground-goods placements the sim draws from tick zero. */
  readonly pooledPlacements: readonly number[];
}

const NO_PLACEMENTS: MapWorldPlacements = { harvestablePlacements: [], pooledPlacements: [] };

/** A built map world with what a later world of the same map and content takes over; a restored
 *  world and the demo strip give none. */
export interface BuiltMapWorld extends BuiltWorld<MapWorldPlacements> {
  readonly terrain: WorldTerrain | null;
}

/**
 * Build or restore the world standing at a tick boundary; throws when a save does not fit it. A fresh
 * world takes over `reuse`: the terrain an earlier world of the same map, IR and content gave, and the
 * landscape counts the worlds on it share; `stepped` false builds one that is never stepped
 * ({@link MapWorldOptions.stepped}).
 */
export function buildMapWorldFromInputs(
  inputs: MapWorldInputs,
  reuse: Pick<MapWorldOptions, 'terrain' | 'landscapeCounts'> = {},
  stepped = true,
): BuiltMapWorld {
  const { ir, map, script, session, save } = inputs;
  // The render layers read the raw map; the sim runs on the collision resolution of the same map.
  const seated = sessionMapScript(session, script, ir);
  const missionWorld = seated.world;
  const worldOptions = {
    script: missionWorld,
    map,
    ...(inputs.entities === null ? {} : { entities: inputs.entities }),
    ir,
    playerRoster: seated.script?.players ?? [],
    specialItems: script?.specialItems ?? [],
    content: {
      footprints: buildingFootprints(ir),
      ...(inputs.content !== null ? { content: inputs.content } : {}),
    },
    // Only the no-decodable-map fallback takes ownership from the session seat; a real map takes it
    // from map data.
    demoOwner: localPlayerOf(session),
  };
  if (save !== null) {
    const { mapRulesFingerprint } = inputs;
    const restored = restoreMapWorld(
      { ...worldOptions, ...(mapRulesFingerprint === undefined ? {} : { mapRulesFingerprint }) },
      save,
    );
    return { sim: restored.sim, extras: NO_PLACEMENTS, terrain: null };
  }
  const world = buildMapWorld({
    ...worldOptions,
    ...sessionWorldOptions(session, script, missionWorld),
    seed: session.seed,
    missions: inputs.missions,
    seatTribes: seated.remap,
    ...reuse,
    stepped,
  });
  return {
    sim: world.sim,
    extras: { harvestablePlacements: world.harvestablePlacements, pooledPlacements: world.pooledPlacements },
    terrain: world.terrain,
  };
}
