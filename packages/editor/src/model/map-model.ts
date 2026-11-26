import {
  type AssetId,
  type BriefingDocument,
  type Header,
  headerMismatch,
  MAP_DOCUMENTS,
  type MapAssetFile,
  type MapDocuments,
  type MapScope,
  type MetaDocument,
  type ScriptDocument,
  type StringsDocument,
  type SubMapDocumentKind,
  type SubMapId,
} from '@open-northland/data/map-format';
import { type AssetFiles, createAssetFiles } from './asset-files.js';
import type { ModelChange, TerrainChange } from './changes.js';
import type { ModelPart } from './parts.js';
import {
  DICTIONARY_PARTS,
  type EditorTerrain,
  editorTerrainOf,
  type TerrainDictionary,
  type TerrainLane,
  type TerrainState,
} from './terrain.js';
import { createTerrainEdit, type TerrainEdit } from './terrain-edit.js';

// A global of Node 11 on and of every browser, which this package's ES2022 lib leaves undeclared.
declare function queueMicrotask(callback: () => void): void;

/** One document of a map: the map-wide meta document, or one of the four of the main map (`subMap`
 *  null) or of a sub-map. */
export type DocumentRef =
  | { readonly subMap: null; readonly document: 'meta' }
  | { readonly subMap: SubMapId | null; readonly document: SubMapDocumentKind };

/** A document changed after some generation, with the terrain lanes and dictionaries that changed;
 *  none on the other documents. */
export type EditedDocument = DocumentRef & {
  readonly lanes: readonly TerrainLane[];
  readonly dictionaries: readonly TerrainDictionary[];
};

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

/** A map's documents as the editor holds them, each terrain as lanes. */
export interface MapContent {
  /** Its identity stays the one the map opened with: a save takes the store's (`saveDocuments`). */
  readonly meta: MetaDocument;
  readonly main: MapScopeModel;
  /** In `meta.subMaps` order. */
  readonly subMaps: ReadonlyMap<SubMapId, MapScopeModel>;
}

/** The main map (`subMap` null) or a sub-map of `map`; throws for a sub-map it lacks. */
export function scopeOf(map: MapContent, subMap: SubMapId | null): MapScopeModel {
  const scope = subMap === null ? map.main : map.subMaps.get(subMap);
  if (scope === undefined) throw new Error(`map model: the map has no sub-map ${subMap}`);
  return scope;
}

/**
 * One map open in the editor: its meta document, the main map and its sub-maps. The terrain changes
 * in place through `editTerrain`, every other document by replacing it. Each change is told to the
 * listeners and counted in `generation`, so a saver asks what changed since the count it last wrote
 * (`edited`). A listener that throws is reported as an uncaught error once the change is done, so a
 * change always completes. A document keeps its header.
 */
export interface MapModel extends MapContent {
  readonly assetFiles: AssetFiles;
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
}

const SCOPE_DOCUMENTS = MAP_DOCUMENTS.filter((kind): kind is SubMapDocumentKind => kind !== 'meta');

/** The main map or a sub-map as the model holds it. */
interface ScopeState {
  readonly subMap: SubMapId | null;
  readonly terrain: TerrainState;
  readonly values: { -readonly [Kind in keyof ScopeDocuments]: ScopeDocuments[Kind] };
  /** The generation of each terrain lane's and dictionary's last change. */
  readonly lanesChangedAt: Map<TerrainLane, number>;
  readonly dictionariesChangedAt: Map<TerrainDictionary, number>;
  readonly view: MapScopeModel;
}

/** The model of a map whose documents passed the format's shape stage, with the bytes of its assets.
 *  It takes their terrain lanes as its own. */
export function openMapModel(
  map: MapDocuments,
  assetFiles: ReadonlyMap<AssetId, MapAssetFile> = new Map(),
): MapModel {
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
    for (const listener of listeners) {
      try {
        listener(change);
      } catch (error) {
        // Thrown again as the host's uncaught error, after the change and the other listeners.
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  };
  const changedAfter = (since: number, subMap: SubMapId | null, document: DocumentRef['document']) =>
    (changedAt.get(keyOf(subMap, document)) ?? 0) > since;

  return {
    get meta() {
      return meta;
    },
    main: main.view,
    subMaps: new Map([...subMaps].map(([id, state]) => [id, state.view])),
    assetFiles: createAssetFiles(assetFiles),
    get generation() {
      return generation;
    },
    edited(since) {
      const edited: EditedDocument[] = [];
      if (changedAfter(since, null, 'meta')) {
        edited.push({ subMap: null, document: 'meta', lanes: [], dictionaries: [] });
      }
      for (const { subMap, lanesChangedAt, dictionariesChangedAt } of [main, ...subMaps.values()]) {
        for (const document of SCOPE_DOCUMENTS) {
          if (!changedAfter(since, subMap, document)) continue;
          const terrain = document === 'terrain';
          const lanes = terrain ? changedSince(lanesChangedAt, since) : [];
          const dictionaries = terrain ? changedSince(dictionariesChangedAt, since) : [];
          edited.push({ subMap, document, lanes, dictionaries });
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
      const { terrain, lanesChangedAt, dictionariesChangedAt } = scope(subMap);
      editing = true;
      return createTerrainEdit(terrain, subMap, {
        changed: (change: TerrainChange) => {
          stamp(subMap, 'terrain');
          if (change.kind !== 'fish') lanesChangedAt.set(change.lane, generation);
          tell(change);
        },
        renamed: (dictionary) => {
          stamp(subMap, 'terrain');
          dictionariesChangedAt.set(dictionary, generation);
          tell({ kind: 'names', subMap, dictionary, parts: [DICTIONARY_PARTS[dictionary]] });
        },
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
  };
}

function scopeState(subMap: SubMapId | null, { terrain, script, strings, briefing }: MapScope): ScopeState {
  const editable = editorTerrainOf(terrain);
  const state: ScopeState = {
    subMap,
    terrain: editable,
    values: { script, strings, briefing },
    lanesChangedAt: new Map(),
    dictionariesChangedAt: new Map(),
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

function changedSince<Key>(changedAt: ReadonlyMap<Key, number>, since: number): Key[] {
  return [...changedAt].filter(([, at]) => at > since).map(([key]) => key);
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
