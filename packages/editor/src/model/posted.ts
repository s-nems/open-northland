import { HALF_CELLS_PER_CELL, type SubMapId } from '@open-northland/data';
import { type MetaDocument, SUB_MAP_DOCUMENTS } from '@open-northland/map-format';
import { type Bounds, emptyBounds, include, isEmpty } from './bounds.js';
import type { EditorDocument } from './editor-document.js';
import { type LanePatch, lanePatchOf, writeLanePatch } from './lane-patch.js';
import type {
  DocumentRef,
  EditableMeta,
  EditedDocument,
  MapContent,
  MapModel,
  MapScopeModel,
  ScopeDocuments,
} from './map-model.js';
import {
  type EditorTerrain,
  TERRAIN_LANES,
  type TerrainLane,
  type TerrainLanes,
  type TerrainNames,
} from './terrain.js';

/** One document as it changed since a worker's copy last took one: a value document whole, a terrain
 *  as the lanes and dictionaries that changed, each lane whole or as the rows of its changed box, with
 *  its size, which a resize changes, and its fish; or a sub-map whole, every document of it changed, as
 *  one put in place since is. */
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
      readonly patches: readonly LanePatch[];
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

/** The box each terrain lane of each scope changed in, as {@link LaneBoxes} took them. */
export type TakenBoxes = ReadonlyMap<SubMapId | null, ReadonlyMap<TerrainLane, Bounds>>;

/** The boxes the terrain lanes of `model` change in, from one take to the next, so a post can carry
 *  their rows: a scope whose terrain or sub-map was put in place whole since leaves its lanes whole. */
export interface LaneBoxes {
  /** The boxes since the take before, or since the tracking started. */
  take(): TakenBoxes;
  dispose(): void;
}

export function trackLaneBoxes(model: MapModel): LaneBoxes {
  let boxes = new Map<SubMapId | null, Map<TerrainLane, Bounds>>();
  const whole = new Set<SubMapId | null>();
  const boundsOf = (subMap: SubMapId | null, lane: TerrainLane): Bounds => {
    let own = boxes.get(subMap);
    if (own === undefined) {
      own = new Map();
      boxes.set(subMap, own);
    }
    let bounds = own.get(lane);
    if (bounds === undefined) {
      bounds = emptyBounds();
      own.set(lane, bounds);
    }
    return bounds;
  };
  const stop = model.listen((change) => {
    if (change.kind === 'terrain' || change.kind === 'subMap') {
      whole.add(change.subMap);
      boxes.delete(change.subMap);
      return;
    }
    if (whole.has(change.subMap)) return;
    if (change.kind === 'cells') {
      const { minCol, maxCol, minRow, maxRow } = change.box;
      include(boundsOf(change.subMap, change.lane), minCol, maxCol, minRow, maxRow);
    } else if (change.kind === 'nodes') {
      const { minHx, maxHx, minHy, maxHy } = change.box;
      include(boundsOf(change.subMap, change.lane), minHx, maxHx, minHy, maxHy);
    }
  });
  return {
    take() {
      const taken = boxes;
      boxes = new Map();
      whole.clear();
      return taken;
    },
    dispose: stop,
  };
}

/** What the `edited` documents of `model` hold now, as a post carries it, the editor's document as
 *  `editorOf` makes it. A lane `boxes` holds a box of goes as that box's rows, any other whole: the
 *  model's own array, so the post clones it and never transfers it. A sub-map whose every document,
 *  lane and dictionary changed goes whole, since the worker's copy lacks one put in place since. */
export function changesOf(
  model: MapModel,
  edited: readonly EditedDocument[],
  editorOf: (editor: EditorDocument) => EditorDocument = (editor) => editor,
  boxes: TakenBoxes = new Map(),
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
    if (subMap === null || !whole.has(subMap)) changes.push(changeOf(model, ref, editorOf, boxes));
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
  boxes: TakenBoxes,
): PostedChange {
  if (ref.document === 'meta') return { subMap: null, document: 'meta', meta: model.meta };
  if (ref.document === 'editor') return { subMap: null, document: 'editor', editor: editorOf(model.editor) };
  const { subMap } = ref;
  const scope = scopeIn(model, subMap);
  switch (ref.document) {
    case 'terrain': {
      const { width, height, lanes, names, fish } = scope.terrain;
      const own = boxes.get(subMap);
      const whole: Partial<Record<TerrainLane, TerrainLanes[TerrainLane]>> = {};
      const patches: LanePatch[] = [];
      for (const lane of ref.lanes) {
        const box = own?.get(lane);
        if (box === undefined || isEmpty(box)) whole[lane] = lanes[lane];
        else {
          const stride = TERRAIN_LANES[lane].grid === 'cells' ? width : width * HALF_CELLS_PER_CELL;
          patches.push(lanePatchOf(lanes, lane, stride, box));
        }
      }
      return {
        subMap,
        document: 'terrain',
        width,
        height,
        lanes: whole as Partial<TerrainLanes>,
        patches,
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
            lanes: patchedLanes({ ...scope.terrain.lanes, ...change.lanes }, change.patches),
            names: { ...scope.terrain.names, ...change.names },
            fish: change.fish,
          },
        }
      : { ...scope, [change.document]: change.value };
  return change.subMap === null
    ? { ...map, main: next }
    : { ...map, subMaps: new Map(map.subMaps).set(change.subMap, next) };
}

/** `lanes` with `patches` written into their arrays, which the copy owns. */
function patchedLanes(lanes: TerrainLanes, patches: readonly LanePatch[]): TerrainLanes {
  for (const patch of patches) writeLanePatch(lanes, patch);
  return lanes;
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
