import type { NodeBox, SubMapId } from '@open-northland/data';
import type { MapDocumentKind } from '@open-northland/map-format';
import type { CellBox } from '@open-northland/render/data';
import type { ModelPart } from './parts.js';
import type { CellLane, NodeLane, TerrainDictionary } from './terrain.js';

/**
 * What one change to the map model touched, told to its listeners as it happens: a terrain lane
 * with the box that holds every cell or node whose value changed, the terrain's shoals with the box of
 * the nodes of every shoal added or taken off, a terrain dictionary that gained or lost names at its end
 * (each on a write, an undo and a redo), a terrain put in place whole, as a resize does, whose size,
 * lanes, dictionaries and shoals may all differ from the one before, with how far its cells moved, or a
 * whole document, or a sub-map put in place with its documents or taken off, which the meta document
 * changes beside. `subMap` is null for the main map and for the map-wide meta document; `parts` are the
 * parts a check reads that the change touched.
 */
export type ModelChange =
  | {
      readonly kind: 'cells';
      readonly subMap: SubMapId | null;
      readonly lane: CellLane;
      readonly box: CellBox;
      readonly parts: readonly ModelPart[];
    }
  | {
      readonly kind: 'nodes';
      readonly subMap: SubMapId | null;
      readonly lane: NodeLane;
      readonly box: NodeBox;
      readonly parts: readonly ModelPart[];
    }
  | {
      readonly kind: 'fish';
      readonly subMap: SubMapId | null;
      readonly box: NodeBox;
      readonly parts: readonly ModelPart[];
    }
  | {
      readonly kind: 'names';
      readonly subMap: SubMapId | null;
      readonly dictionary: TerrainDictionary;
      readonly parts: readonly ModelPart[];
    }
  | {
      readonly kind: 'terrain';
      readonly subMap: SubMapId | null;
      /** How far the cells moved: a cell of the terrain before stands this many columns and rows on in
       *  the one now in place. */
      readonly moved: CellShift;
      readonly parts: readonly ModelPart[];
    }
  | {
      readonly kind: 'document';
      readonly subMap: SubMapId | null;
      readonly document: Exclude<MapDocumentKind, 'terrain'> | 'editor';
      readonly parts: readonly ModelPart[];
    }
  | {
      readonly kind: 'subMap';
      readonly subMap: SubMapId;
      /** Whether the map holds the sub-map now. */
      readonly listed: boolean;
      readonly parts: readonly ModelPart[];
    };

/** A move of a terrain's cells by whole columns and rows. */
export interface CellShift {
  readonly columns: number;
  readonly rows: number;
}

export type TerrainChange = Extract<ModelChange, { readonly kind: 'cells' | 'nodes' | 'fish' }>;

/** Whether `change` touches the documents of the main map or sub-map `subMap`, the meta document every
 *  scope shares, or the main script, whose shared counters every sub-map's rules name. */
export function touchesScope(change: ModelChange, subMap: SubMapId | null): boolean {
  return (
    change.subMap === subMap ||
    (change.kind === 'document' &&
      (change.document === 'meta' ||
        change.document === 'editor' ||
        (change.document === 'script' && change.subMap === null)))
  );
}
