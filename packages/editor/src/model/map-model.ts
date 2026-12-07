import { type AssetId, isLanguage, type Language, type SubMapId } from '@open-northland/data';
import {
  type BriefingDocument,
  type Header,
  headerMismatch,
  MAP_DOCUMENTS,
  type MapAssetFile,
  type MapDocuments,
  type MapScope,
  type MetaDocument,
  type ScriptDocument,
  type SubMapDocumentKind,
  type TextsDocument,
} from '@open-northland/map-format';
import type { Change } from '../history/index.js';
import { type AssetFiles, createAssetFiles } from './asset-files.js';
import type { CellShift, ModelChange, TerrainChange } from './changes.js';
import { defaultEditorDocument, type EditorDocument } from './editor-document.js';
import { HEAP_BYTES_PER_TEXT_CHAR, textChars } from './heap.js';
import type { ModelPart } from './parts.js';
import {
  DICTIONARY_PARTS,
  type EditorTerrain,
  editorTerrainOf,
  TERRAIN_LANES,
  type TerrainDictionary,
  type TerrainLane,
  type TerrainState,
} from './terrain.js';
import { createTerrainEdit, type EditStep, type TerrainEdit, terrainBytes } from './terrain-edit.js';

// A global of Node 11 on and of every browser, which this package's ES2022 lib leaves undeclared.
declare function queueMicrotask(callback: () => void): void;

/** One document of a map: the map-wide meta document, the editor's own document, or one of the four
 *  of the main map (`subMap` null) or of a sub-map. */
export type DocumentRef =
  | { readonly subMap: null; readonly document: 'meta' }
  | { readonly subMap: null; readonly document: 'editor' }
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
  readonly texts: TextsDocument;
  readonly briefing: BriefingDocument;
}

/** The documents of the main map or of one sub-map. */
export interface MapScopeModel extends ScopeDocuments {
  readonly subMap: SubMapId | null;
  readonly terrain: EditorTerrain;
}

/** A meta document whose required language this build knows: the editor opens no other map, since it
 *  edits every text in that language. */
export type EditableMeta = MetaDocument & { readonly language: Language };

/** Whether the editor opens a map of `meta`: one whose required language this build knows. */
export const editableMeta = (meta: MetaDocument): meta is EditableMeta => isLanguage(meta.language);

/** A map's documents as the editor holds them, each terrain as lanes. */
export interface MapContent {
  /** Its identity stays the one the map opened with: a save takes the store's (`saveDocuments`). */
  readonly meta: EditableMeta;
  /** What the editor keeps of the map beside its documents, which the game never reads. */
  readonly editor: EditorDocument;
  readonly main: MapScopeModel;
  /** In `meta.subMaps` order; a model's follows its sub-maps as they are added and taken off. */
  readonly subMaps: ReadonlyMap<SubMapId, MapScopeModel>;
}

/** The scope a document of a scope names in its header: the main map (null) or a sub-map. An edit made
 *  from a document belongs to that scope. */
export const scopeOfDocument = (document: {
  readonly header: { readonly subMap?: SubMapId | undefined };
}): SubMapId | null => document.header.subMap ?? null;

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
  /**
   * Puts `terrain`, of any size and with the same header, in place of the scope's, as a resize does
   * that moves the cells by `moved`, and returns that change as the undo step `step`, already in
   * effect. The model takes the terrain's
   * lanes as its own and keeps the terrain it replaces whole: an undo puts that very terrain back, its
   * lane arrays and dictionaries included, so the steps before still write into the arrays they saw.
   * The listeners hear of the terrain as a whole; a save counts every lane and dictionary changed.
   * Throws while a terrain edit is open.
   */
  replaceTerrain(subMap: SubMapId | null, terrain: EditorTerrain, step: EditStep, moved: CellShift): Change;
  setDocument<Kind extends keyof ScopeDocuments>(
    subMap: SubMapId | null,
    kind: Kind,
    document: ScopeDocuments[Kind],
    parts: readonly ModelPart[],
  ): void;
  setMeta(meta: EditableMeta, parts: readonly ModelPart[]): void;
  setEditor(editor: EditorDocument, parts: readonly ModelPart[]): void;
  /**
   * Puts the sub-map of `documents` in place, listed by `meta`, which lists the sub-maps in place and
   * it, and returns that change as the undo step `step`, already in effect. Every document of the
   * sub-map counts as changed for the next save. The listeners hear the meta document, then the
   * sub-map. Throws for documents of another map, a sub-map in place already or a `meta` that lists
   * others, and while a terrain edit is open.
   */
  addSubMap(meta: EditableMeta, documents: MapScope, step: EditStep): Change;
  /**
   * Takes sub-map `id` off with `meta`, which lists the sub-maps in place but it, and returns that
   * change as the undo step `step`, already in effect. An undo puts the very sub-map back, so a view of
   * it stays valid. The listeners hear the meta document, then the sub-map. Throws as `addSubMap` does.
   */
  removeSubMap(meta: EditableMeta, id: SubMapId, step: EditStep): Change;
}

const SCOPE_DOCUMENTS = MAP_DOCUMENTS.filter((kind): kind is SubMapDocumentKind => kind !== 'meta');
const LANES = Object.keys(TERRAIN_LANES) as TerrainLane[];
const DICTIONARIES = Object.keys(DICTIONARY_PARTS) as TerrainDictionary[];
/** The parts of the model a terrain put in place whole touches. */
const TERRAIN_PARTS: readonly ModelPart[] = ['terrain', 'objects'];
/** The parts of the model a sub-map put in place or taken off touches: all of its own. */
const SUB_MAP_PARTS: readonly ModelPart[] = [
  'terrain',
  'objects',
  'units',
  'seats',
  'rules',
  'texts',
  'assets',
];
/** The parts the meta document's listing of the sub-maps touches: their titles and the rules that name
 *  them. */
const LISTING_PARTS: readonly ModelPart[] = ['rules', 'texts'];

/** The main map or a sub-map as the model holds it. */
interface ScopeState {
  readonly subMap: SubMapId | null;
  terrain: TerrainState;
  readonly values: { -readonly [Kind in keyof ScopeDocuments]: ScopeDocuments[Kind] };
  /** The generation of each terrain lane's and dictionary's last change. */
  readonly lanesChangedAt: Map<TerrainLane, number>;
  readonly dictionariesChangedAt: Map<TerrainDictionary, number>;
  readonly view: MapScopeModel;
}

/** The model of a map whose documents passed the format's shape stage, with the bytes of its assets
 *  and the editor's document, the default one of its documents where it holds none. It takes their
 *  terrain lanes as its own. */
export function openMapModel(
  map: MapDocuments & { readonly editor?: EditorDocument | undefined },
  assetFiles: ReadonlyMap<AssetId, MapAssetFile> = new Map(),
): MapModel {
  if (!editableMeta(map.meta))
    throw new RangeError(`map model: no text of the map's language ${map.meta.language}`);
  let meta: EditableMeta = map.meta;
  let editor =
    map.editor ?? defaultEditorDocument(map.meta.header.map, map.meta.listing.types, map.main.script);
  const main = scopeState(null, map.main);
  const subMaps = new Map([...map.subMaps].map(([id, scope]) => [id, scopeState(id, scope)]));
  /** The views of `subMaps`, which the model gives out and keeps in step with it. */
  const views = new Map([...subMaps].map(([id, state]) => [id, state.view]));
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
    get editor() {
      return editor;
    },
    main: main.view,
    subMaps: views,
    assetFiles: createAssetFiles(assetFiles),
    get generation() {
      return generation;
    },
    edited(since) {
      const edited: EditedDocument[] = [];
      for (const document of ['meta', 'editor'] as const) {
        if (changedAfter(since, null, document))
          edited.push({ subMap: null, document, lanes: [], dictionaries: [] });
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
    replaceTerrain(subMap, terrain, step, moved) {
      if (editing) throw new Error('map model: a terrain replaced while a terrain edit is open');
      const state = scope(subMap);
      assertSameHeader(state.terrain.header, terrain.header);
      const before = state.terrain;
      const after: TerrainState = {
        header: terrain.header,
        width: terrain.width,
        height: terrain.height,
        names: {
          materials: [...terrain.names.materials],
          patterns: [...terrain.names.patterns],
          transitions: [...terrain.names.transitions],
          objects: [...terrain.names.objects],
          roadKinds: [...terrain.names.roadKinds],
        },
        lanes: terrain.lanes,
        fish: [...terrain.fish],
      };
      const back: CellShift = { columns: 0 - moved.columns, rows: 0 - moved.rows };
      const put = (next: TerrainState, by: CellShift): void => {
        state.terrain = next;
        stamp(subMap, 'terrain');
        for (const lane of LANES) state.lanesChangedAt.set(lane, generation);
        for (const dictionary of DICTIONARIES) state.dictionariesChangedAt.set(dictionary, generation);
        tell({ kind: 'terrain', subMap, moved: by, parts: TERRAIN_PARTS });
      };
      put(after, moved);
      let applied = true;
      const swap = (apply: boolean) => () => {
        if (editing) throw new Error('map model: an undo or redo while a terrain edit is open');
        if (applied === apply) throw new Error('map model: apply and revert must alternate');
        applied = apply;
        if (apply) put(after, moved);
        else put(before, back);
      };
      return {
        stage: step.stage,
        subMap,
        name: step.name,
        // The step holds the terrain the model does not.
        bytes: Math.max(terrainBytes(before), terrainBytes(after)),
        apply: swap(true),
        revert: swap(false),
      };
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
    setEditor(next, parts) {
      if (next.map !== editor.map)
        throw new Error(`map model: the editor document of map ${next.map} is put`);
      editor = next;
      stamp(null, 'editor');
      tell({ kind: 'document', subMap: null, document: 'editor', parts });
    },
    addSubMap(next, documents, step) {
      const id = documents.terrain.header.subMap;
      if (id === undefined) throw new Error('map model: a sub-map is added without its id');
      for (const document of [documents.terrain, documents.script, documents.texts, documents.briefing]) {
        const place = { document: document.header.document, map: meta.header.map, subMap: id };
        const mismatch = headerMismatch(document.header, place);
        if (mismatch !== null) {
          throw new Error(`map model: a sub-map document of ${mismatch.field} ${mismatch.found} is added`);
        }
      }
      if (subMaps.has(id)) throw new Error(`map model: the map holds sub-map ${id} already`);
      return subMapStep(next, scopeState(id, documents), step, true);
    },
    removeSubMap(next, id, step) {
      const state = subMaps.get(id);
      if (state === undefined) throw new Error(`map model: no sub-map ${id}`);
      return subMapStep(next, state, step, false);
    },
  };

  /** The step that puts `state` in place listed by `next` (`adds`), or takes it off with `next`, already
   *  in effect; its undo goes back to the meta document and the sub-maps before. */
  function subMapStep(next: EditableMeta, state: ScopeState, step: EditStep, adds: boolean): Change {
    if (editing) throw new Error('map model: a sub-map changed while a terrain edit is open');
    assertSameHeader(meta.header, next.header);
    const id = state.subMap;
    if (id === null) throw new Error('map model: the main map is no sub-map');
    // A hostile meta document may list one id twice: the sub-maps it lists, each once, are compared.
    const others = [...subMaps.keys()].filter((held) => held !== id);
    const listed = new Set(next.subMaps.map((entry) => entry.id));
    const expected = adds ? [...others, id] : others;
    if (listed.size !== expected.length || !expected.every((held) => listed.has(held))) {
      throw new Error(
        `map model: the meta document lists ${[...listed].join(', ')}, not ${expected.join(', ')}`,
      );
    }
    const before = meta;
    const put = (listing: EditableMeta, held: boolean): void => {
      const states = new Map(subMaps);
      if (held) states.set(id, state);
      else states.delete(id);
      subMaps.clear();
      views.clear();
      for (const entry of listing.subMaps) {
        const kept = states.get(entry.id);
        if (kept === undefined) continue;
        subMaps.set(entry.id, kept);
        views.set(entry.id, kept.view);
      }
      meta = listing;
      stamp(null, 'meta');
      if (held) {
        // A sub-map put in place is new to the store as a whole.
        for (const document of SCOPE_DOCUMENTS) stamp(id, document);
        for (const lane of LANES) state.lanesChangedAt.set(lane, generation);
        for (const dictionary of DICTIONARIES) state.dictionariesChangedAt.set(dictionary, generation);
      }
      tell({ kind: 'document', subMap: null, document: 'meta', parts: LISTING_PARTS });
      tell({ kind: 'subMap', subMap: id, listed: held, parts: SUB_MAP_PARTS });
    };
    put(next, adds);
    let applied = true;
    const swap = (apply: boolean) => () => {
      if (editing) throw new Error('map model: an undo or redo while a terrain edit is open');
      if (applied === apply) throw new Error('map model: apply and revert must alternate');
      applied = apply;
      if (apply) put(next, adds);
      else put(before, !adds);
    };
    const { values } = state;
    return {
      stage: step.stage,
      subMap: null,
      name: step.name,
      // The step holds the sub-map while the model does not.
      bytes:
        terrainBytes(state.terrain) +
        (textChars(values.script) + textChars(values.texts) + textChars(values.briefing)) *
          HEAP_BYTES_PER_TEXT_CHAR,
      apply: swap(true),
      revert: swap(false),
    };
  }
}

function scopeState(subMap: SubMapId | null, { terrain, script, texts, briefing }: MapScope): ScopeState {
  const state: ScopeState = {
    subMap,
    terrain: editorTerrainOf(terrain),
    values: { script, texts, briefing },
    lanesChangedAt: new Map(),
    dictionariesChangedAt: new Map(),
    view: {
      subMap,
      get terrain() {
        return state.terrain;
      },
      get script() {
        return state.values.script;
      },
      get texts() {
        return state.values.texts;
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
