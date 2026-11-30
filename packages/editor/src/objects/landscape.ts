import {
  GROUND_LAND,
  GROUND_VOID,
  GROUND_WATER,
  HALF_CELLS_PER_CELL,
  type NodeBox,
} from '@open-northland/data';
import {
  type GroundTable,
  MAX_DICTIONARY_NAMES,
  nodeKindsInBox,
  type ScriptDocument,
  SEAT_MAX,
  type SubMapId,
} from '@open-northland/data/map-format';
import type { Change, History } from '../history/index.js';
import { type EditorTerrain, type EditStep, type MapModel, NO_OBJECT, scopeOf } from '../model/index.js';
import { groundKindAt, nodeIndex, onLattice } from './nodes.js';

/** The categories of the Objects stage's catalogue, in the order of their chips. */
export const OBJECT_CATEGORIES = [
  'plants',
  'rocks',
  'deposits',
  'animals',
  'fish',
  'effects',
  'goods',
  'chests',
  'decor',
  'other',
  'walls',
  'buildings',
  'people',
  'vehicles',
  'signposts',
] as const;
export type ObjectCategory = (typeof OBJECT_CATEGORIES)[number];

/** The category each kind of unit counts under: animals by herd, a seat's buildings, people, vehicles and
 *  signposts each under their own. */
const UNIT_CATEGORY = {
  animal: 'animals',
  building: 'buildings',
  person: 'people',
  vehicle: 'vehicles',
  signpost: 'signposts',
} as const satisfies Readonly<Record<ScriptDocument['units'][number]['kind'], ObjectCategory>>;

/** The category a unit of kind `kind` counts under, which the eraser, a rectangle of „Zaznacz” and
 *  „Znajdź na mapie” take it by. */
export const unitCategory = (kind: keyof typeof UNIT_CATEGORY): ObjectCategory => UNIT_CATEGORY[kind];

/** Everything, or the objects of one category: what „Gumka” takes off and what a rectangle of „Zaznacz”
 *  takes. */
export type CategoryFilter = 'all' | ObjectCategory;

/** The IR kinds (`landscapetypes.ini` slugs) of the plants that grow in stages, which gatherers take:
 *  the standing trees, bushes, mushrooms, herbs, wild bees and growing wheat, not the felling stages.
 *  „Rośliny” holds them. Editor design values. */
const GROWING_KINDS: ReadonlySet<string> = new Set([
  'tree',
  'bush',
  'bush_naked',
  'bush_flowering',
  'bush_with_fruits',
  'mushroommine',
  'herbmine',
  'honeymine',
  'wheat_growing',
]);

/** The IR kinds „Skały” and „Złoża” take. */
const CATEGORY_OF_KIND: Readonly<Record<string, ObjectCategory>> = {
  rock: 'rocks',
  iron_mine: 'deposits',
  gold_mine: 'deposits',
  mud_mine: 'deposits',
};

/** The edit groups of the meadow's plants, by the start of the group's name: grass, reeds, ferns,
 *  flowers and a blooming herb, which stand for their looks alone. */
const MEADOW_EDIT_GROUP = 'meadows';
/** The plants of mixed edit groups, by the start of their graphic's name: swamps, water lilies and tree
 *  stumps. Editor design values. */
const PLANT_NAMES: readonly string[] = ['swamp ', 'waterlily ', 'tree debris '];

/** The edit groups of „Efekty”: fog, waterfalls, shore waves, fire and smoke. Of them a
 *  still picture, one bob that does not loop as the crystals of the eighth wonder, is an object. */
const EFFECT_EDIT_GROUPS: ReadonlySet<string> = new Set(['effects', 'xMissionCD_effects']);

/** The edit group of „Skrzynie”: the chests, closed and open. */
const CHEST_EDIT_GROUP = 'chests';

/** The edit groups of „Ozdoby”, by the start of the group's name: ruins and rubble, wrecks, bones,
 *  statues and story figures, tents, stone circles and the like. */
const DECOR_EDIT_GROUPS: readonly string[] = [
  'ruins_',
  'misc_shipwrecks',
  'misc_skeletons',
  'misc_stonehenge',
  'misc_beduines',
  'misc_storyCreatures',
  'misc_sirens',
  'xMissionCD_goetter',
  'misc_gathering',
  'misc_scenarioGfx',
  'houses vikings',
];

/** The category of graphic `name` none of the categories of its logic type takes: a wall or a gate a
 *  player may own under „Palisady”, a chest, a plant of the meadow or the swamp, a decoration, else
 *  „Inne”. */
function sceneryCategory(name: string, ownable: boolean, editGroups: readonly string[]): ObjectCategory {
  if (ownable) return 'walls';
  if (editGroups.includes(CHEST_EDIT_GROUP)) return 'chests';
  const plant =
    editGroups.some((group) => group.startsWith(MEADOW_EDIT_GROUP)) ||
    PLANT_NAMES.some((prefix) => name.startsWith(prefix));
  if (plant) return 'plants';
  const decor = editGroups.some((group) => DECOR_EDIT_GROUPS.some((prefix) => group.startsWith(prefix)));
  return decor ? 'decor' : 'other';
}

/** Whether a graphic's picture moves: it loops, or a state of it shows more than one bob. */
function moves(graphic: {
  readonly loopAnimation?: boolean | undefined;
  readonly frames?: readonly unknown[] | undefined;
}): boolean {
  if (graphic.loopAnimation === true) return true;
  return (graphic.frames ?? []).some(
    (frame) =>
      typeof frame === 'object' &&
      frame !== null &&
      'bobIds' in frame &&
      Array.isArray(frame.bobIds) &&
      frame.bobIds.length > 1,
  );
}

/** The landscape rows the catalogue reads, which the content's rows satisfy. */
export interface LandscapeRows {
  /** The goods, whose landscape type (`goods.ini` `landscapetype`) a pile of the good lies on. */
  readonly goods: readonly { readonly landscapeType?: number | undefined }[];
  readonly landscape: readonly {
    readonly typeId: number;
    readonly id: string;
    readonly maxValency?: number | undefined;
    readonly allowedOnLand?: boolean | undefined;
    readonly allowedOnWater?: boolean | undefined;
    readonly allowedOnEverything?: boolean | undefined;
    readonly playerIdAllowed?: boolean | undefined;
  }[];
  readonly landscapeGfx: readonly {
    readonly editName?: string | undefined;
    readonly editGroups?: readonly string[] | undefined;
    readonly logicType: number;
    readonly maxValency?: number | undefined;
    readonly frames?: readonly unknown[] | undefined;
    readonly loopAnimation?: boolean | undefined;
  }[];
}

/** The ground a kind may stand on (`allowedoneverything`, `allowedonland`, `allowedonwater`): anywhere,
 *  or land and water by the node's kind, so void takes only a kind allowed anywhere. */
export interface LandscapeGround {
  readonly anywhere: boolean;
  readonly land: boolean;
  readonly water: boolean;
}

/** A graphic without a logic row may stand anywhere, as the game lays it. */
const ANY_GROUND: LandscapeGround = { anywhere: true, land: true, water: true };

/** A landscape graphic as the catalogue offers it and a placement checks it. */
export interface LandscapeKind {
  /** The graphic's `EditName`, the name the terrain's `objects.types` holds. */
  readonly name: string;
  readonly category: ObjectCategory;
  readonly ground: LandscapeGround;
  /** Whether a placed one may have an owner: the walls and gates. */
  readonly ownable: boolean;
  /** Whether its levels are the stages a plant grows through, as a tree's, a bush's or wheat's. */
  readonly grows: boolean;
  /** The highest level it takes, the lower of the graphic's and its logic type's maximum valency; a
   *  placement holds 1 to this. The full-grown or full state, which a placement takes by default. */
  readonly highest: number;
  /** The states it draws, from the lowest level up. */
  readonly states: number;
}

/** The landscape types a good lies on as a pile: a good's own type, never the type that stands anywhere,
 *  which the goods kept by no pile (animals, vehicles, chests) share with untyped graphics. */
function goodTypes(rows: LandscapeRows): ReadonlySet<number> {
  const anywhere = new Set(
    rows.landscape.flatMap((row) => (row.allowedOnEverything === true ? [row.typeId] : [])),
  );
  return new Set(
    rows.goods.flatMap(({ landscapeType }) =>
      landscapeType === undefined || anywhere.has(landscapeType) ? [] : [landscapeType],
    ),
  );
}

/** Every graphic of `rows` with a name, by name; the first of a repeated name, as the game's loader joins.
 *  A graphic of a good's landscape type is a good. */
export function landscapeKinds(rows: LandscapeRows): ReadonlyMap<string, LandscapeKind> {
  const logic = new Map(rows.landscape.map((row) => [row.typeId, row]));
  const goods = goodTypes(rows);
  const kinds = new Map<string, LandscapeKind>();
  for (const graphic of rows.landscapeGfx) {
    const { editName } = graphic;
    if (editName === undefined || kinds.has(editName)) continue;
    const type = logic.get(graphic.logicType);
    const ofType = type?.maxValency ?? 0;
    const editGroups = graphic.editGroups ?? [];
    const effect = editGroups.some((group) => EFFECT_EDIT_GROUPS.has(group)) && moves(graphic);
    const ownable = type?.playerIdAllowed === true;
    const grows = GROWING_KINDS.has(type?.id ?? '');
    kinds.set(editName, {
      name: editName,
      category: effect
        ? 'effects'
        : grows
          ? 'plants'
          : (CATEGORY_OF_KIND[type?.id ?? ''] ??
            (goods.has(graphic.logicType) ? 'goods' : sceneryCategory(editName, ownable, editGroups))),
      ground:
        type === undefined
          ? ANY_GROUND
          : {
              anywhere: type.allowedOnEverything === true,
              land: type.allowedOnLand === true,
              water: type.allowedOnWater === true,
            },
      ownable,
      grows,
      highest: Math.max(1, Math.min(graphic.maxValency ?? ofType, ofType)),
      states: graphic.frames?.length ?? 0,
    });
  }
  return kinds;
}

const PERCENT = 100;

/** The condition a wall or a gate may hold, in percent of its full strength, as the game's panel shows
 *  its health: the least a level of 1 or more reads, and full. */
export const CONDITION_PCT = { least: 1, most: PERCENT } as const;

/** The condition, in percent, a wall or a gate of `kind` holds at `level`: the share of its highest level,
 *  which its hit points take on the game's start. */
export function conditionPct(kind: Pick<LandscapeKind, 'highest'>, level: number): number {
  return Math.min(PERCENT, Math.max(CONDITION_PCT.least, Math.round((level * PERCENT) / kind.highest)));
}

/** The level of `kind` nearest condition `pct`, from 1 to the kind's highest. */
export function conditionLevel(kind: Pick<LandscapeKind, 'highest'>, pct: number): number {
  return Math.min(kind.highest, Math.max(1, Math.round((pct * kind.highest) / PERCENT)));
}

/** One object to place: its node of the half-cell lattice, its level and its owning seat, null for
 *  none. */
export interface LandscapePlacement {
  readonly hx: number;
  readonly hy: number;
  readonly level: number;
  readonly owner: number | null;
}

/** The graphics a placed object stands over, taking them off its node, as the game clears the ground
 *  cover under a wall it builds. */
export type GroundCover = ReadonlySet<string>;

/** What an object stands over where it takes its node alone: nothing. */
export const NO_COVER: GroundCover = new Set();

/** The categories whose objects a new landscape object may replace on its node: plants, rocks,
 *  decorations and effects, which stand for the scenery. A deposit, a good, a chest, a palisade and „Inne”
 *  (stages of work, dungeon pieces, bridges, blocks and markers) each serve the game, so they stay. Editor
 *  design values. */
const REPLACED_CATEGORIES: ReadonlySet<ObjectCategory> = new Set(['plants', 'rocks', 'decor', 'effects']);

/** The kinds of `kinds` a new landscape object may replace on its node, by name. */
export function replacedKinds(kinds: Iterable<LandscapeKind>): GroundCover {
  const names = new Set<string>();
  for (const kind of kinds) if (REPLACED_CATEGORIES.has(kind.category)) names.add(kind.name);
  return names;
}

/**
 * Why a placement places nothing: the node lies off the map or holds an object, the node's ground is
 * one the kind does not stand on (named by what it does take), the level or owner is one the kind
 * does not take, or the terrain's dictionary holds no room for another kind.
 */
export type LandscapeRefusal =
  | 'outsideMap'
  | 'taken'
  | 'landOnly'
  | 'waterOnly'
  | 'landOrWater'
  | 'level'
  | 'owner'
  | 'noFreeKind';

/** What a kind's ground refusal says it takes; null for a kind that stands anywhere. */
function groundRefusal(ground: LandscapeGround): LandscapeRefusal | null {
  if (ground.anywhere) return null;
  if (ground.land && ground.water) return 'landOrWater';
  return ground.land ? 'landOnly' : 'waterOnly';
}

/** Why node `(hx, hy)` of `terrain` takes no object of `kind` by its ground, named by what the kind does
 *  take; null where it does. Its cost is the node's surroundings. */
export function groundRefusalAt(
  terrain: EditorTerrain,
  grounds: GroundTable,
  kind: LandscapeKind,
  hx: number,
  hy: number,
): LandscapeRefusal | null {
  if (kind.ground.anywhere) return null;
  return groundKindRefusal(kind, groundKindAt(terrain, grounds, hx, hy));
}

/** Why a node of ground kind `nodeKind` takes no object of `kind`; null where it does. */
function groundKindRefusal(kind: LandscapeKind, nodeKind: number): LandscapeRefusal | null {
  if (kind.ground.anywhere) return null;
  const takes =
    (kind.ground.land && nodeKind === GROUND_LAND) || (kind.ground.water && nodeKind === GROUND_WATER);
  return takes ? null : groundRefusal(kind.ground);
}

/** Why an object of `kind` may not hold `level` and `owner` on `terrain`, or null where it may: a level
 *  it has, an owner only on a wall or a gate, and room in the dictionary for a kind it lacks. */
export function fieldRefusal(
  terrain: EditorTerrain,
  kind: LandscapeKind,
  level: number,
  owner: number | null,
): LandscapeRefusal | null {
  if (!Number.isInteger(level) || level < 1 || level > kind.highest) return 'level';
  if (owner !== null && (!kind.ownable || !Number.isInteger(owner) || owner < 0 || owner > SEAT_MAX))
    return 'owner';
  const known = terrain.names.objects.includes(kind.name);
  if (!known && terrain.names.objects.length >= MAX_DICTIONARY_NAMES) return 'noFreeKind';
  return null;
}

/**
 * Why `place` of `kind` would place nothing on `terrain`, or null where it places: on ground its kind
 * stands on as the game lays it, one object per node, at a level it has, with an owner only on a wall or
 * a gate. `grounds` reads the kind of the terrain's ground patterns. Its cost is the node's surroundings,
 * never the map.
 */
export function landscapeRefusal(
  terrain: EditorTerrain,
  grounds: GroundTable,
  kind: LandscapeKind,
  place: LandscapePlacement,
  cover: GroundCover = NO_COVER,
): LandscapeRefusal | null {
  const ground = () => groundRefusalAt(terrain, grounds, kind, place.hx, place.hy);
  return refusalOn(terrain, kind, place, cover, ground);
}

/** {@link landscapeRefusal} with the node's ground refusal read by `ground`. */
function refusalOn(
  terrain: EditorTerrain,
  kind: LandscapeKind,
  place: LandscapePlacement,
  cover: GroundCover,
  ground: () => LandscapeRefusal | null,
): LandscapeRefusal | null {
  const { hx, hy } = place;
  if (!onLattice(terrain, hx, hy)) return 'outsideMap';
  // The ground answers first: a tree over water stays off it whatever stands there.
  const refusal = ground();
  if (refusal !== null) return refusal;
  const type = terrain.lanes.objectType[nodeIndex(terrain, hx, hy)] ?? NO_OBJECT;
  if (type !== NO_OBJECT && !cover.has(terrain.names.objects[type] ?? '')) return 'taken';
  return fieldRefusal(terrain, kind, place.level, place.owner);
}

/**
 * {@link landscapeRefusal} of `kind` at `level` and `owner` on any node, the ground of the nodes of `box`
 * read at once: a run's reach asks thousands of nodes round its press, where a node's ground read alone
 * costs its surroundings. A node outside the box reads its own. The ground stays as it was read; what
 * stands on a node is read live.
 */
export function landscapeRefusals(
  terrain: EditorTerrain,
  grounds: GroundTable,
  kind: LandscapeKind,
  box: NodeBox,
  level: number,
  owner: number | null,
  cover: GroundCover = NO_COVER,
): (hx: number, hy: number) => LandscapeRefusal | null {
  const within: NodeBox = {
    minHx: Math.max(0, box.minHx),
    minHy: Math.max(0, box.minHy),
    maxHx: Math.min(terrain.width * HALF_CELLS_PER_CELL - 1, box.maxHx),
    maxHy: Math.min(terrain.height * HALF_CELLS_PER_CELL - 1, box.maxHy),
  };
  const read = !kind.ground.anywhere && within.minHx <= within.maxHx && within.minHy <= within.maxHy;
  const source = {
    width: terrain.width,
    height: terrain.height,
    ground: {
      patterns: terrain.names.patterns,
      a: terrain.lanes.groundA,
      b: terrain.lanes.groundB,
    },
  };
  const kinds = read ? nodeKindsInBox(source, grounds, within) : null;
  const columns = within.maxHx - within.minHx + 1;
  return (hx, hy) =>
    refusalOn(terrain, kind, { hx, hy, level, owner }, cover, () => {
      const inside = hx >= within.minHx && hx <= within.maxHx && hy >= within.minHy && hy <= within.maxHy;
      if (kinds === null || !inside) return groundRefusalAt(terrain, grounds, kind, hx, hy);
      return groundKindRefusal(kind, kinds[(hy - within.minHy) * columns + hx - within.minHx] ?? GROUND_VOID);
    });
}

/**
 * Place one object of `kind` on the main map or sub-map `subMap` as one undo step named by `step`, or
 * say why it places nothing ({@link landscapeRefusal}), over the object of `cover` on its node, which it
 * takes off in the same step. The step's change is recorded in `history`.
 */
export function placeLandscapeObject(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  grounds: GroundTable,
  kind: LandscapeKind,
  place: LandscapePlacement,
  step: EditStep,
  cover: GroundCover = NO_COVER,
): LandscapeRefusal | null {
  return placeLandscapeObjects(model, history, subMap, grounds, kind, [place], step, cover);
}

/**
 * Place an object of `kind` on each of `places` as one undo step, as a run of palisade lays its posts,
 * taking the objects of `cover` off their nodes in the same step, or place none and say why the first
 * refused one is refused ({@link landscapeRefusal}). Two places on one node refuse the second as taken.
 */
export function placeLandscapeObjects(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  grounds: GroundTable,
  kind: LandscapeKind,
  places: readonly LandscapePlacement[],
  step: EditStep,
  cover: GroundCover = NO_COVER,
): LandscapeRefusal | null {
  const { terrain } = scopeOf(model, subMap);
  const nodes = new Set<number>();
  for (const place of places) {
    const refusal = landscapeRefusal(terrain, grounds, kind, place, cover);
    if (refusal !== null) return refusal;
    const node = nodeIndex(terrain, place.hx, place.hy);
    if (nodes.has(node)) return 'taken';
    nodes.add(node);
  }
  if (places.length === 0) return null;
  const edit = model.editTerrain(subMap);
  let change: Change | null = null;
  try {
    const type = edit.nameIndex('objects', kind.name);
    for (const place of places) {
      const node = nodeIndex(terrain, place.hx, place.hy);
      // The cover goes first, with its level and owner.
      if (terrain.lanes.objectType[node] !== NO_OBJECT) edit.set('objectType', node, NO_OBJECT);
      edit.set('objectType', node, type);
      edit.set('objectLevel', node, place.level);
      if (place.owner !== null) edit.set('objectOwner', node, place.owner);
    }
  } finally {
    change = edit.finish(step);
  }
  if (change !== null) history.record(change);
  return null;
}
