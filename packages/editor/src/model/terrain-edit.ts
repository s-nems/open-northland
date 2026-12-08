import { HALF_CELLS_PER_CELL, NEUTRAL_TINT, type SubMapId } from '@open-northland/data';
import {
  MAX_DICTIONARY_NAMES,
  MAX_FISH_PER_SWARM,
  MAX_FISH_SWARMS,
  MAX_TRANSITION_RECORDS,
} from '@open-northland/map-format';
import type { Change } from '../history/index.js';
import { type Bounds, cellBoxOf, emptyBounds, include, isEmpty, nodeBoxOf } from './bounds.js';
import type { TerrainChange } from './changes.js';
import { recordLanes } from './lane-diff.js';
import type { CatalogueText } from './message.js';
import type { StageId } from './stages.js';
import {
  type CellLane,
  type EditorTerrain,
  type FishShoal,
  laneAccepts,
  NO_CHEST,
  NO_OBJECT,
  NO_OWNER,
  strayObjectFields,
  TERRAIN_LANES,
  type TerrainDictionary,
  type TerrainLane,
  type TerrainState,
} from './terrain.js';

/** What an edit's undo step is called and the stage it opens. */
export interface EditStep {
  readonly name: CatalogueText;
  readonly stage: StageId;
}

/**
 * The writes of one edit to the terrain of the main map or a sub-map, such as a brush stroke of many
 * stamps. Every write goes through it, so it keeps each changed cell's old value for undo and the box
 * each lane changed in. `flush` tells the model's listeners what changed since the last flush, once a
 * stamp or a frame. `finish` ends the edit, also when a write threw, so the caller finishes in
 * `finally` and ends its history group in a `finally` of its own; the change it returns tells the
 * listeners the edit's whole boxes again on every undo and redo.
 */
export interface TerrainEdit {
  /** Throws a RangeError for an index past the lane, a value it does not take (`laneAccepts`), or a
   *  level or owner where no object stands. Removing an object clears its level and owner. */
  set(lane: TerrainLane, index: number, value: number): void;
  /** Keeps `[from, to)` of `lane`, which the caller then writes in place, as a recompute over a box
   *  does; `finish` checks those values as `set` checks its own. */
  keep(lane: TerrainLane, from: number, to: number): void;
  /** The value `lane` held at `index` before the edit, whatever the edit wrote there since. */
  before(lane: TerrainLane, index: number): number;
  /** The index of `name` in a dictionary, appended at its end when absent; an undo takes it off. */
  nameIndex(dictionary: TerrainDictionary, name: string): number;
  /** Adds `shoal` at the end of the terrain's shoals. Throws a RangeError for a node off the lattice, a
   *  count the format does not take, or a list that holds the most shoals it takes. */
  addFish(shoal: FishShoal): void;
  /** Takes the shoal at `index` of the terrain's shoals off the list; the ones after it move down one.
   *  Throws a RangeError for an index past the list. */
  removeFish(index: number): void;
  /** Puts `shoal` in place of the shoal at `index`, which keeps its place in the list. Throws a
   *  RangeError as `addFish` and `removeFish` do. */
  replaceFish(index: number, shoal: FishShoal): void;
  flush(): void;
  /** The edit's undo step, already in effect, or null when it changed nothing. When a kept range holds
   *  a value `set` would refuse, it undoes the whole edit and throws a RangeError. */
  finish(step: EditStep): Change | null;
}

/** What an edit asks of the model it edits. */
interface EditHost {
  /** A lane changed in a box; also on every undo and redo of the edit. */
  changed(change: TerrainChange): void;
  /** A dictionary gained or lost names at its end. */
  renamed(dictionary: TerrainDictionary): void;
  /** The edit finished, so another may begin. */
  finished(): void;
  /** Throws while an edit is open: an undo or redo never lands inside one. */
  assertIdle(): void;
}

/** A string keeps two bytes per UTF-16 code unit. */
const BYTES_PER_CODE_UNIT = 2;
/** The heap a shoal's object holds, its three numbers and the object's header: an estimate. */
const BYTES_PER_SHOAL = 48;

/** The heap a whole terrain holds: its lanes, its names and its shoals. */
export function terrainBytes({ lanes, names, fish }: EditorTerrain): number {
  let bytes = fish.length * BYTES_PER_SHOAL;
  for (const lane of Object.values(lanes)) bytes += lane.byteLength;
  for (const list of Object.values(names))
    for (const name of list) bytes += name.length * BYTES_PER_CODE_UNIT;
  return bytes;
}

/** The most names each terrain dictionary holds, which an edit refuses to grow past. */
export const MOST_NAMES: { readonly [Dictionary in TerrainDictionary]: number } = {
  materials: MAX_DICTIONARY_NAMES,
  patterns: MAX_DICTIONARY_NAMES,
  transitions: MAX_TRANSITION_RECORDS,
  objects: MAX_DICTIONARY_NAMES,
  roadKinds: MAX_DICTIONARY_NAMES,
};

/** The lanes that hold an object's fields at a node. */
const OBJECT_LANES: ReadonlySet<TerrainLane> = new Set([
  'objectType',
  'objectLevel',
  'objectOwner',
  'objectChest',
  'objectTint',
  'objectInfinite',
]);

/** A range of a lane the caller wrote itself. */
interface KeptRange {
  readonly lane: TerrainLane;
  readonly from: number;
  readonly to: number;
}

export function createTerrainEdit(
  terrain: TerrainState,
  subMap: SubMapId | null,
  host: EditHost,
): TerrainEdit {
  const recorder = recordLanes();
  const sinceFlush = new Map<TerrainLane, Bounds>();
  const whole = new Map<TerrainLane, Bounds>();
  /** Each grown dictionary's length before the edit. */
  const lengthsBefore = new Map<TerrainDictionary, number>();
  const nameIndexes = new Map<TerrainDictionary, Map<string, number>>();
  const kept: KeptRange[] = [];
  /** The shoals before the edit's first change of them, and the nodes of the shoals it added or took
   *  off, since the last flush and in all. */
  let fishBefore: readonly FishShoal[] | null = null;
  let fishSinceFlush = emptyBounds();
  const fishWhole = emptyBounds();
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  const gridWidth = (lane: TerrainLane) => (TERRAIN_LANES[lane].grid === 'cells' ? terrain.width : nodeWidth);
  let open = true;

  const assertOpen = (): void => {
    if (!open) throw new Error('terrain edit: used after finish');
  };
  /** Grows the lane's boxes over the indexes `[from, to)`, which lie in the lane. */
  const touch = (lane: TerrainLane, from: number, to: number): void => {
    const width = gridWidth(lane);
    const firstRow = Math.floor(from / width);
    const lastRow = Math.floor((to - 1) / width);
    const oneRow = firstRow === lastRow;
    const minX = oneRow ? from - firstRow * width : 0;
    const maxX = oneRow ? to - 1 - firstRow * width : width - 1;
    grow(sinceFlush, lane, minX, maxX, firstRow, lastRow);
    grow(whole, lane, minX, maxX, firstRow, lastRow);
  };
  const changeOf = (lane: TerrainLane, bounds: Bounds): TerrainChange => {
    const parts = [TERRAIN_LANES[lane].part];
    return isCellLane(lane)
      ? { kind: 'cells', subMap, lane, box: cellBoxOf(bounds), parts }
      : { kind: 'nodes', subMap, lane, box: nodeBoxOf(bounds), parts };
  };
  const fishChangeOf = (bounds: Bounds): TerrainChange => ({
    kind: 'fish',
    subMap,
    box: nodeBoxOf(bounds),
    parts: ['objects'],
  });
  const flush = (): void => {
    for (const [lane, bounds] of sinceFlush) host.changed(changeOf(lane, bounds));
    sinceFlush.clear();
    if (!isEmpty(fishSinceFlush)) host.changed(fishChangeOf(fishSinceFlush));
    fishSinceFlush = emptyBounds();
  };
  /** Keeps the shoals as they were before the edit's first change of them, and grows the boxes over the
   *  node of `shoal`. */
  const touchFish = ({ hx, hy }: FishShoal): void => {
    fishBefore ??= [...terrain.fish];
    include(fishSinceFlush, hx, hx, hy, hy);
    include(fishWhole, hx, hx, hy, hy);
  };
  const write = (lane: TerrainLane, index: number, value: number): void => {
    const array = terrain.lanes[lane];
    const changes = array[index] !== value;
    recorder.set(array, index, value);
    if (changes) touch(lane, index, index + 1);
  };
  /** The first kept value `set` would refuse, or null. */
  const refusedKept = (): string | null => {
    for (const { lane, from, to } of kept) {
      const array = terrain.lanes[lane];
      const objects = OBJECT_LANES.has(lane);
      for (let index = from; index < to; index++) {
        const value = array[index] ?? 0;
        if (!laneAccepts(terrain, lane, value))
          return `${lane}[${index}] holds ${value}, which it does not take`;
        if (objects && strayObjectFields(terrain, index))
          return `${lane}[${index}] holds a level, an owner, a chest's contents or a tint without an object`;
      }
    }
    return null;
  };

  /** Throws a RangeError for a shoal off the lattice or of a count the format does not take. */
  const checkShoal = ({ hx, hy, count }: FishShoal): void => {
    const onLattice =
      Number.isInteger(hx) && Number.isInteger(hy) && hx >= 0 && hy >= 0 && hx < nodeWidth && hy < nodeHeight;
    if (!onLattice) throw new RangeError(`terrain edit: a shoal at ${hx}, ${hy} lies off the lattice`);
    if (!Number.isInteger(count) || count < 1 || count > MAX_FISH_PER_SWARM)
      throw new RangeError(`terrain edit: a shoal does not hold ${count} fish`);
  };

  return {
    set(lane, index, value) {
      assertOpen();
      if (!laneAccepts(terrain, lane, value)) {
        throw new RangeError(`terrain edit: ${lane} does not take ${value}`);
      }
      const fieldWithoutObject =
        (lane === 'objectLevel' && value !== 0) ||
        (lane === 'objectOwner' && value !== NO_OWNER) ||
        (lane === 'objectChest' && value !== NO_CHEST) ||
        (lane === 'objectTint' && value !== NEUTRAL_TINT) ||
        (lane === 'objectInfinite' && value !== 0);
      if (fieldWithoutObject && terrain.lanes.objectType[index] === NO_OBJECT) {
        throw new RangeError(`terrain edit: ${lane} at node ${index}, where no object stands`);
      }
      write(lane, index, value);
      if (lane === 'objectType' && value === NO_OBJECT) {
        write('objectLevel', index, 0);
        write('objectOwner', index, NO_OWNER);
        write('objectChest', index, NO_CHEST);
        write('objectTint', index, NEUTRAL_TINT);
        write('objectInfinite', index, 0);
      }
    },
    keep(lane, from, to) {
      assertOpen();
      recorder.keep(terrain.lanes[lane], from, to);
      if (from < to) {
        touch(lane, from, to);
        kept.push({ lane, from, to });
      }
    },
    before(lane, index) {
      assertOpen();
      return recorder.before(terrain.lanes[lane], index);
    },
    nameIndex(dictionary, name) {
      assertOpen();
      const names = terrain.names[dictionary];
      let indexes = nameIndexes.get(dictionary);
      if (indexes === undefined) {
        indexes = new Map(names.map((known, index) => [known, index]));
        nameIndexes.set(dictionary, indexes);
      }
      const known = indexes.get(name);
      if (known !== undefined) return known;
      if (names.length >= MOST_NAMES[dictionary]) {
        throw new RangeError(`terrain edit: ${dictionary} holds ${names.length} names, the most it takes`);
      }
      if (!lengthsBefore.has(dictionary)) lengthsBefore.set(dictionary, names.length);
      indexes.set(name, names.length);
      names.push(name);
      host.renamed(dictionary);
      return names.length - 1;
    },
    addFish(shoal) {
      assertOpen();
      checkShoal(shoal);
      if (terrain.fish.length >= MAX_FISH_SWARMS)
        throw new RangeError(
          `terrain edit: the terrain holds ${terrain.fish.length} shoals, the most it takes`,
        );
      touchFish(shoal);
      terrain.fish.push({ hx: shoal.hx, hy: shoal.hy, count: shoal.count });
    },
    replaceFish(index, shoal) {
      assertOpen();
      const held = terrain.fish[index];
      if (!Number.isInteger(index) || held === undefined)
        throw new RangeError(`terrain edit: no shoal ${index} to put another in place of`);
      checkShoal(shoal);
      touchFish(held);
      touchFish(shoal);
      terrain.fish[index] = { hx: shoal.hx, hy: shoal.hy, count: shoal.count };
    },
    removeFish(index) {
      assertOpen();
      const shoal = terrain.fish[index];
      if (!Number.isInteger(index) || shoal === undefined)
        throw new RangeError(`terrain edit: no shoal ${index} to take off`);
      touchFish(shoal);
      terrain.fish.splice(index, 1);
    },
    flush() {
      assertOpen();
      flush();
    },
    finish(step) {
      assertOpen();
      open = false;
      host.finished();
      const diff = recorder.finish();
      const grown = [...lengthsBefore].map(([dictionary, length]) => ({
        dictionary,
        names: terrain.names[dictionary].slice(length),
      }));
      const changes = [...whole].map(([lane, bounds]) => changeOf(lane, bounds));
      const fish = fishBefore === null ? null : { before: fishBefore, after: [...terrain.fish] };
      if (fish !== null) changes.push(fishChangeOf(fishWhole));
      let applied = true;
      const replay = (apply: boolean): void => {
        if (applied === apply) throw new Error('terrain edit: apply and revert must alternate');
        applied = apply;
        if (apply) diff?.apply();
        else diff?.revert();
        for (const { dictionary, names } of grown) {
          const dictionaryNames = terrain.names[dictionary];
          if (apply) dictionaryNames.push(...names);
          else dictionaryNames.length -= names.length;
          host.renamed(dictionary);
        }
        if (fish !== null) terrain.fish.splice(0, terrain.fish.length, ...(apply ? fish.after : fish.before));
        for (const change of changes) host.changed(change);
      };
      const refused = refusedKept();
      if (refused !== null) {
        replay(false);
        throw new RangeError(`terrain edit: undone, ${refused}`);
      }
      flush();
      const fishChanged = fish !== null && !sameShoals(fish.before, fish.after);
      if (diff === null && grown.length === 0 && !fishChanged) return null;
      let bytes = diff?.bytes ?? 0;
      for (const { names } of grown) for (const name of names) bytes += name.length * BYTES_PER_CODE_UNIT;
      if (fish !== null) bytes += (fish.before.length + fish.after.length) * BYTES_PER_SHOAL;
      const undoable = (apply: boolean) => () => {
        host.assertIdle();
        replay(apply);
      };
      return {
        stage: step.stage,
        subMap,
        name: step.name,
        bytes,
        apply: undoable(true),
        revert: undoable(false),
      };
    },
  };
}

/** Whether two lists hold the same shoals in the same order. */
function sameShoals(a: readonly FishShoal[], b: readonly FishShoal[]): boolean {
  return (
    a.length === b.length &&
    a.every((shoal, at) => {
      const other = b[at];
      return (
        other !== undefined && other.hx === shoal.hx && other.hy === shoal.hy && other.count === shoal.count
      );
    })
  );
}

function isCellLane(lane: TerrainLane): lane is CellLane {
  return TERRAIN_LANES[lane].grid === 'cells';
}

/** Grows the box `boxes` holds for `lane` over a span, a new box where it holds none. */
function grow(
  boxes: Map<TerrainLane, Bounds>,
  lane: TerrainLane,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): void {
  let bounds = boxes.get(lane);
  if (bounds === undefined) {
    bounds = emptyBounds();
    boxes.set(lane, bounds);
  }
  include(bounds, minX, maxX, minY, maxY);
}
