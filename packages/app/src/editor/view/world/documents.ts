import type { SubMapId } from '@open-northland/data';
import { type EditorTerrain, type MapModel, scopeOf, type TerrainLane } from '@open-northland/editor/model';
import { drawsSameWorld } from '@open-northland/editor/rules';
import type { ScriptDocument } from '@open-northland/map-format';
import type { EditorWorld } from './build.js';

/** The terrain lanes an editor world is built from; a change of any other leaves the world as it is. */
export const WORLD_LANES: ReadonlySet<TerrainLane> = new Set<TerrainLane>([
  'groundA',
  'groundB',
  'elevation',
  'tints',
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
  return { generation: model.generation, terrain, script };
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
  // A change of the shoals marks the terrain edited with no lane.
  return !model
    .edited(documents.generation)
    .some(
      (edited) =>
        edited.subMap === subMap &&
        edited.document === 'terrain' &&
        (edited.lanes.some((lane) => WORLD_LANES.has(lane)) ||
          (edited.lanes.length === 0 && edited.dictionaries.length === 0)),
    );
}
