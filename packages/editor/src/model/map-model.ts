import {
  type BriefingDocument,
  type Header,
  headerMismatch,
  MAP_DOCUMENTS,
  type MapDocuments,
  type MapScope,
  type MetaDocument,
  type ScriptDocument,
  type StringsDocument,
  type SubMapDocumentKind,
  type SubMapId,
} from '@open-northland/data/map-format';
import type { ModelChange, TerrainChange } from './changes.js';
import type { ModelPart } from './parts.js';
import {
  decodedTerrainOf,
  type EditorTerrain,
  editorTerrainOf,
  type TerrainLane,
  type TerrainState,
} from './terrain.js';
import { createTerrainEdit, type TerrainEdit } from './terrain-edit.js';

/** One document of a map: the map-wide meta document, or one of the four of the main map (`subMap`
 *  null) or of a sub-map. */
export type DocumentRef =
  | { readonly subMap: null; readonly document: 'meta' }
  | { readonly subMap: SubMapId | null; readonly document: SubMapDocumentKind };

/** A document changed after some generation, with the terrain lanes that changed; none on the others. */
export type EditedDocument = DocumentRef & { readonly lanes: readonly TerrainLane[] };

/** The documents of the main map or a sub-map that are values: an edit replaces them whole. */
export interface ScopeDocuments {
  readonly script: ScriptDocument;
  readonly strings: StringsDocument;
  readonly briefing: BriefingDocument;
}

/** The documents of the main map or of one sub-map. */
export interface MapScopeModel extends ScopeDocuments {
  readonly subMap: SubMapId | null;
  readonly terrain: EditorTerrain;
}

/**
 * One map open in the editor: its meta document, the main map and its sub-maps. The terrain changes
 * in place through `editTerrain`, every other document by replacing it. Each change is told to the
 * listeners and counted in `generation`, so a saver asks what changed since the count it last wrote
 * (`edited`). A document keeps its header.
 */
export interface MapModel {
  /** Its identity stays the one the map opened with: a save takes the store's (`saveDocuments`). */
  readonly meta: MetaDocument;
  readonly main: MapScopeModel;
  /** In `meta.subMaps` order. */
  readonly subMaps: ReadonlyMap<SubMapId, MapScopeModel>;
  readonly generation: number;
  /** The documents changed after `generation`, the meta document first, then each scope's in the
   *  format's order. */
  edited(generation: number): readonly EditedDocument[];
  /** Calls `listener` with every change from now on; the returned function stops it. */
  listen(listener: (change: ModelChange) => void): () => void;
  /** Starts the one edit of the terrain that may be open at a time. */
  editTerrain(subMap: SubMapId | null): TerrainEdit;
  setDocument<Kind extends keyof ScopeDocuments>(
    subMap: SubMapId | null,
    kind: Kind,
    document: ScopeDocuments[Kind],
    parts: readonly ModelPart[],
  ): void;
  setMeta(meta: MetaDocument, parts: readonly ModelPart[]): void;
  /** The map as the format decodes it, for a save, a check or the world build. It shares the model's
   *  cell lanes and dictionaries, so it holds until the next edit. */
  documents(): MapDocuments;
}

const SCOPE_DOCUMENTS = MAP_DOCUMENTS.filter((kind): kind is SubMapDocumentKind => kind !== 'meta');

/** The main map or a sub-map as the model holds it. */
interface ScopeState {
  readonly subMap: SubMapId | null;
  readonly terrain: TerrainState;
  readonly values: { -readonly [Kind in keyof ScopeDocuments]: ScopeDocuments[Kind] };
  /** The generation of each terrain lane's last change. */
  readonly lanesChangedAt: Map<TerrainLane, number>;
  readonly view: MapScopeModel;
}

/** The model of a map whose documents passed the format's shape stage. It takes their terrain lanes as
 *  its own. */
export function openMapModel(map: MapDocuments): MapModel {
  let meta = map.meta;
  const main = scopeState(null, map.main);
  const subMaps = new Map([...map.subMaps].map(([id, scope]) => [id, scopeState(id, scope)]));
  const listeners = new Set<(change: ModelChange) => void>();
  /** The generation of each document's last change, by `keyOf`. */
  const changedAt = new Map<string, number>();
  let generation = 0;
  let editing = false;

  const scope = (subMap: SubMapId | null): ScopeState => {
    const found = subMap === null ? main : subMaps.get(subMap);
    if (found === undefined) throw new Error(`map model: no sub-map ${subMap}`);
    return found;
  };
  const stamp = (subMap: SubMapId | null, document: DocumentRef['document']): void => {
    generation++;
    changedAt.set(keyOf(subMap, document), generation);
  };
  const tell = (change: ModelChange): void => {
    for (const listener of listeners) listener(change);
  };
  const changedAfter = (since: number, subMap: SubMapId | null, document: DocumentRef['document']) =>
    (changedAt.get(keyOf(subMap, document)) ?? 0) > since;

  return {
    get meta() {
      return meta;
    },
    main: main.view,
    subMaps: new Map([...subMaps].map(([id, state]) => [id, state.view])),
    get generation() {
      return generation;
    },
    edited(since) {
      const edited: EditedDocument[] = [];
      if (changedAfter(since, null, 'meta')) edited.push({ subMap: null, document: 'meta', lanes: [] });
      for (const { subMap, lanesChangedAt } of [main, ...subMaps.values()]) {
        for (const document of SCOPE_DOCUMENTS) {
          if (!changedAfter(since, subMap, document)) continue;
          const lanes =
            document === 'terrain'
              ? [...lanesChangedAt].filter(([, at]) => at > since).map(([lane]) => lane)
              : [];
          edited.push({ subMap, document, lanes });
        }
      }
      return edited;
    },
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    editTerrain(subMap) {
      if (editing) throw new Error('map model: a terrain edit is already open');
      const { terrain, lanesChangedAt } = scope(subMap);
      editing = true;
      return createTerrainEdit(terrain, subMap, {
        changed: (change: TerrainChange) => {
          stamp(subMap, 'terrain');
          lanesChangedAt.set(change.lane, generation);
          tell(change);
        },
        renamed: () => stamp(subMap, 'terrain'),
        finished: () => {
          editing = false;
        },
        assertIdle: () => {
          if (editing) throw new Error('map model: an undo or redo while a terrain edit is open');
        },
      });
    },
    setDocument(subMap, kind, document, parts) {
      const { values } = scope(subMap);
      assertSameHeader(values[kind].header, document.header);
      values[kind] = document;
      stamp(subMap, kind);
      tell({ kind: 'document', subMap, document: kind, parts });
    },
    setMeta(next, parts) {
      assertSameHeader(meta.header, next.header);
      meta = next;
      stamp(null, 'meta');
      tell({ kind: 'document', subMap: null, document: 'meta', parts });
    },
    documents() {
      const documentsOf = ({ terrain, values }: ScopeState): MapScope => ({
        terrain: decodedTerrainOf(terrain),
        ...values,
      });
      return {
        meta,
        main: documentsOf(main),
        subMaps: new Map([...subMaps].map(([id, state]) => [id, documentsOf(state)])),
      };
    },
  };
}

function scopeState(subMap: SubMapId | null, { terrain, script, strings, briefing }: MapScope): ScopeState {
  const editable = editorTerrainOf(terrain);
  const state: ScopeState = {
    subMap,
    terrain: editable,
    values: { script, strings, briefing },
    lanesChangedAt: new Map(),
    view: {
      subMap,
      terrain: editable,
      get script() {
        return state.values.script;
      },
      get strings() {
        return state.values.strings;
      },
      get briefing() {
        return state.values.briefing;
      },
    },
  };
  return state;
}

function keyOf(subMap: SubMapId | null, document: DocumentRef['document']): string {
  return `${subMap ?? ''}/${document}`;
}

/** Refuses a document whose header names another document, map or sub-map than the one it replaces. */
function assertSameHeader(current: Header, next: Header): void {
  const place = { document: current.document, map: current.map, subMap: current.subMap ?? null };
  const mismatch = headerMismatch(next, place);
  if (mismatch !== null) {
    throw new Error(
      `map model: a document of ${mismatch.field} ${mismatch.found} replaces one of ${mismatch.expected}`,
    );
  }
}
