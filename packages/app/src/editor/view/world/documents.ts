import type { SubMapId } from '@open-northland/data';
import {
  type EditorTerrain,
  type FishShoal,
  type MapModel,
  scopeOf,
  type TerrainLane,
} from '@open-northland/editor/model';
import { drawsSameWorld } from '@open-northland/editor/rules';
import type { ScriptDocument } from '@open-northland/map-format';
import type { EditorWorld } from './build.js';

/** The terrain lanes an editor world is built from; a change of any other leaves the world as it is. The
 *  tints light only the view, which reads them off the terrain (`drawn-world.ts`), and the heights only
 *  lift what it draws: of a world that never steps, the simulation reads none. */
export const WORLD_LANES: ReadonlySet<TerrainLane> = new Set<TerrainLane>([
  'groundA',
  'groundB',
  'roughness',
  'roads',
  'objectType',
  'objectLevel',
  'objectOwner',
]);

/** The documents of one scope as a world build read them. A stroke edits the terrain in place, so the
 *  model's generation then tells what changed after. */
export interface WorldDocuments {
  readonly generation: number;
  readonly terrain: EditorTerrain;
  /** The terrain's shoals as read. The model marks no lane for a shoal edit, and an edit puts a new
   *  object in place of each shoal it changes, so the list compares by identity. */
  readonly shoals: readonly FishShoal[];
  readonly script: ScriptDocument;
}

/** A world of one scope with the documents it was built from. */
export interface StampedWorld {
  readonly world: EditorWorld;
  readonly documents: WorldDocuments;
}

/** The documents of `subMap` as they stand. */
export function worldDocumentsOf(model: MapModel, subMap: SubMapId | null): WorldDocuments {
  const { terrain, script } = scopeOf(model, subMap);
  return { generation: model.generation, terrain, shoals: [...terrain.fish], script };
}

/** Whether a world built from `documents` is the world of `subMap`'s documents as they stand: no edit
 *  since changed what a world reads of them. */
export function builtFromCurrent(
  model: MapModel,
  subMap: SubMapId | null,
  documents: WorldDocuments,
): boolean {
  const now = scopeOf(model, subMap);
  if (now.terrain !== documents.terrain || !drawsSameWorld(documents.script, now.script)) return false;
  if (model.generation === documents.generation) return true;
  const shoals = now.terrain.fish;
  if (shoals.length !== documents.shoals.length || shoals.some((shoal, at) => shoal !== documents.shoals[at]))
    return false;
  return !model
    .edited(documents.generation)
    .some(
      (edited) =>
        edited.subMap === subMap &&
        edited.document === 'terrain' &&
        edited.lanes.some((lane) => WORLD_LANES.has(lane)),
    );
}
