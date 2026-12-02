import type { SubMapId } from '@open-northland/data';
import { type MetaDocument, SUB_MAP_DOCUMENTS } from '@open-northland/map-format';
import type { EditorDocument } from './editor-document.js';
import type {
  DocumentRef,
  EditableMeta,
  EditedDocument,
  MapContent,
  MapModel,
  MapScopeModel,
  ScopeDocuments,
} from './map-model.js';
import type { EditorTerrain, TerrainLanes, TerrainNames } from './terrain.js';

/** One document as it changed since a worker's copy last took one: a value document whole, a terrain
 *  as the lanes and dictionaries that changed, each whole, with its size, which a resize changes, and
 *  its fish; or a sub-map whole, every document of it changed, as one put in place since is. */
export type PostedChange =
  | { readonly subMap: null; readonly document: 'meta'; readonly meta: EditableMeta }
  | { readonly subMap: null; readonly document: 'editor'; readonly editor: EditorDocument }
  | { readonly subMap: SubMapId; readonly document: 'scope'; readonly scope: MapScopeModel }
  | {
      readonly [Kind in keyof ScopeDocuments]: {
        readonly subMap: SubMapId | null;
        readonly document: Kind;
        readonly value: ScopeDocuments[Kind];
      };
    }[keyof ScopeDocuments]
  | {
      readonly subMap: SubMapId | null;
      readonly document: 'terrain';
      readonly width: number;
      readonly height: number;
      readonly lanes: Partial<TerrainLanes>;
      readonly names: Partial<TerrainNames>;
      readonly fish: EditorTerrain['fish'];
    };

/** A scope as plain values, which a post clones. */
const plainScope = ({ subMap, terrain, script, texts, briefing }: MapScopeModel): MapScopeModel => ({
  subMap,
  terrain,
  script,
  texts,
  briefing,
});

/** The map as a worker takes it: plain values, which a post clones. */
export function postedMap(model: MapModel): MapContent {
  return {
    meta: model.meta,
    editor: model.editor,
    main: plainScope(model.main),
    subMaps: new Map([...model.subMaps].map(([id, subMap]) => [id, plainScope(subMap)])),
  };
}

/** What the `edited` documents of `model` hold now, as a post carries it, the editor's document as
 *  `editorOf` makes it. The lanes are the model's own, so the post clones them and never transfers them.
 *  A sub-map whose every document, lane and dictionary changed goes whole, since the worker's copy
 *  lacks one put in place since. */
export function changesOf(
  model: MapModel,
  edited: readonly EditedDocument[],
  editorOf: (editor: EditorDocument) => EditorDocument = (editor) => editor,
): PostedChange[] {
  const whole = new Set(
    [...model.subMaps.values()]
      .filter(({ subMap, terrain }) => {
        const own = edited.filter((ref) => ref.subMap === subMap);
        const terrainRef = own.find((ref) => ref.document === 'terrain');
        return (
          own.length === SUB_MAP_DOCUMENTS.length &&
          terrainRef?.lanes.length === Object.keys(terrain.lanes).length &&
          terrainRef.dictionaries.length === Object.keys(terrain.names).length
        );
      })
      .map(({ subMap }) => subMap),
  );
  const changes: PostedChange[] = [];
  for (const ref of edited) {
    const { subMap } = ref;
    if (subMap === null || !whole.has(subMap)) changes.push(changeOf(model, ref, editorOf));
    else if (ref.document === 'terrain') {
      changes.push({ subMap, document: 'scope', scope: plainScope(scopeIn(model, subMap)) });
    }
  }
  return changes;
}

/** The documents a posted change names, as a save takes them. */
export function editedRefs(changes: readonly PostedChange[]): DocumentRef[] {
  return changes.flatMap((change): DocumentRef[] => {
    const { subMap } = change;
    switch (change.document) {
      case 'meta':
        return [{ subMap: null, document: 'meta' }];
      case 'editor':
        return [{ subMap: null, document: 'editor' }];
      case 'scope':
        return SUB_MAP_DOCUMENTS.map((document) => ({ subMap: change.subMap, document }));
      default:
        return [{ subMap, document: change.document }];
    }
  });
}

function scopeIn(model: MapModel, subMap: MapScopeModel['subMap']): MapScopeModel {
  const scope = subMap === null ? model.main : model.subMaps.get(subMap);
  if (scope === undefined) throw new Error(`save: the map has no sub-map ${subMap}`);
  return scope;
}

function changeOf(
  model: MapModel,
  ref: EditedDocument,
  editorOf: (editor: EditorDocument) => EditorDocument,
): PostedChange {
  if (ref.document === 'meta') return { subMap: null, document: 'meta', meta: model.meta };
  if (ref.document === 'editor') return { subMap: null, document: 'editor', editor: editorOf(model.editor) };
  const { subMap } = ref;
  const scope = scopeIn(model, subMap);
  switch (ref.document) {
    case 'terrain': {
      const { width, height, lanes, names, fish } = scope.terrain;
      return {
        subMap,
        document: 'terrain',
        width,
        height,
        lanes: Object.fromEntries(ref.lanes.map((lane) => [lane, lanes[lane]])),
        names: Object.fromEntries(ref.dictionaries.map((dictionary) => [dictionary, names[dictionary]])),
        fish,
      };
    }
    case 'script':
      return { subMap, document: 'script', value: scope.script };
    case 'texts':
      return { subMap, document: 'texts', value: scope.texts };
    case 'briefing':
      return { subMap, document: 'briefing', value: scope.briefing };
  }
}

/** `map` with `change` in place: the worker's copy after a post. Its sub-maps follow the meta
 *  document: one it no longer lists leaves, and a sub-map posted whole joins where it lists it. */
export function changed(map: MapContent, change: PostedChange): MapContent {
  if (change.document === 'meta') return { ...map, meta: change.meta, subMaps: listed(map, change.meta) };
  if (change.document === 'editor') return { ...map, editor: change.editor };
  if (change.document === 'scope') {
    const subMaps = new Map(map.subMaps).set(change.subMap, change.scope);
    return { ...map, subMaps: listed({ ...map, subMaps }, map.meta) };
  }
  const scope = change.subMap === null ? map.main : map.subMaps.get(change.subMap);
  if (scope === undefined) throw new Error(`save: the map has no sub-map ${change.subMap}`);
  const next: MapScopeModel =
    change.document === 'terrain'
      ? {
          ...scope,
          terrain: {
            ...scope.terrain,
            width: change.width,
            height: change.height,
            lanes: { ...scope.terrain.lanes, ...change.lanes },
            names: { ...scope.terrain.names, ...change.names },
            fish: change.fish,
          },
        }
      : { ...scope, [change.document]: change.value };
  return change.subMap === null
    ? { ...map, main: next }
    : { ...map, subMaps: new Map(map.subMaps).set(change.subMap, next) };
}

/** The sub-maps of `map` that `meta` lists, in its order. */
function listed(map: MapContent, meta: MetaDocument): MapContent['subMaps'] {
  return new Map(
    meta.subMaps.flatMap(({ id }) => {
      const scope = map.subMaps.get(id);
      return scope === undefined ? [] : [[id, scope] as const];
    }),
  );
}
