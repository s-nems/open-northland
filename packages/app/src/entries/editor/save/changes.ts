import type { MetaDocument, SubMapId } from '@open-northland/data/map-format';
import type {
  EditedDocument,
  EditorTerrain,
  MapContent,
  MapModel,
  MapScopeModel,
  ScopeDocuments,
  TerrainLanes,
  TerrainNames,
} from '@open-northland/editor/model';

/** One document as it changed since a worker's copy last took one: a value document whole, a terrain
 *  as the lanes and dictionaries that changed, each whole, with its size, which a resize changes, and
 *  its fish. */
export type PostedChange =
  | { readonly subMap: null; readonly document: 'meta'; readonly meta: MetaDocument }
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

/** The map as a worker takes it: plain values, which a post clones. */
export function postedMap(model: MapModel): MapContent {
  const scope = ({ subMap, terrain, script, strings, briefing }: MapScopeModel): MapScopeModel => ({
    subMap,
    terrain,
    script,
    strings,
    briefing,
  });
  return {
    meta: model.meta,
    main: scope(model.main),
    subMaps: new Map([...model.subMaps].map(([id, subMap]) => [id, scope(subMap)])),
  };
}

/** What the `edited` documents of `model` hold now, as a post carries it, the meta document as
 *  `metaOf` makes it. The lanes are the model's own, so the post clones them and never transfers them. */
export function changesOf(
  model: MapModel,
  edited: readonly EditedDocument[],
  metaOf: (meta: MetaDocument) => MetaDocument = (meta) => meta,
): PostedChange[] {
  return edited.map((ref) => changeOf(model, ref, metaOf));
}

function changeOf(
  model: MapModel,
  ref: EditedDocument,
  metaOf: (meta: MetaDocument) => MetaDocument,
): PostedChange {
  if (ref.document === 'meta') return { subMap: null, document: 'meta', meta: metaOf(model.meta) };
  const scope = ref.subMap === null ? model.main : model.subMaps.get(ref.subMap);
  if (scope === undefined) throw new Error(`save: the map has no sub-map ${ref.subMap}`);
  const { subMap } = ref;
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
    case 'strings':
      return { subMap, document: 'strings', value: scope.strings };
    case 'briefing':
      return { subMap, document: 'briefing', value: scope.briefing };
  }
}

/** `map` with `change` in place: the worker's copy after a post. */
export function changed(map: MapContent, change: PostedChange): MapContent {
  if (change.document === 'meta') return { ...map, meta: change.meta };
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
