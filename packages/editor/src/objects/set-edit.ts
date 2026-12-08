import { GROUND_WATER, HALF_CELLS_PER_CELL, type MapNode, type SubMapId } from '@open-northland/data';
import {
  type GroundTable,
  MAX_DICTIONARY_NAMES,
  MAX_FISH_PER_SWARM,
  MAX_FISH_SWARMS,
  MAX_LONG_LIST_ENTRIES,
  type ScriptDocument,
  type UnitId,
} from '@open-northland/map-format';
import { commitDocumentEdit, type History } from '../history/index.js';
import {
  type CatalogueText,
  type EditStep,
  type FishShoal,
  IN_SET,
  type MapModel,
  type MapScopeModel,
  NO_OBJECT,
  placedNode,
  scopeOf,
} from '../model/index.js';
import { type LeftOut, NOTHING_LEFT_OUT, pastedUnits, seatedUnits } from './copies.js';
import type { BuildingOn } from './erase.js';
import { type AnimalStands, unitNodes } from './herd.js';
import { type LandscapeKind, type LandscapeRefusal, landscapeRefusal } from './landscape.js';
import { groundKindAt, nodeIndex, onLattice } from './nodes.js';
import {
  isOwnedUnit,
  type OwnedRefused,
  type OwnedScope,
  type OwnedUnit,
  restandOwned,
  type UnitsNear,
  unitsNear,
} from './owned.js';
import {
  type CopiedLandscape,
  type CopiedObjects,
  copiedLandscape,
  type ObjectSet,
  placeOfNode,
  type StepShift,
  shiftedNode,
} from './selection.js';

type Unit = ScriptDocument['units'][number];
type Family = ScriptDocument['families'][number];

/** An edit of a map by a set of objects: a paste puts a copy's anchor on node `at`; a move shifts
 *  the objects of `set` by `by`, its units keeping their ids, groups and links. */
export type SetRequest =
  | { readonly kind: 'paste'; readonly copied: CopiedObjects; readonly at: MapNode }
  | { readonly kind: 'move'; readonly set: ObjectSet; readonly by: StepShift };

/** What a set edit reads besides the documents: the ground of the content's patterns, the landscape
 *  kinds by name, the buildings and the walking of the world the view shows, and the scope a unit's
 *  edit reads on its node with the units of `leaving` waived, or why its ground takes none, in words. */
export interface SetChecks {
  readonly grounds: GroundTable;
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  readonly buildingOn: BuildingOn;
  readonly stands: AnimalStands;
  readonly owned: (unit: OwnedUnit, leaving: readonly Unit[]) => OwnedScope | { readonly said: string };
}

/** A thing of a set edit, as a refusal names it. */
export type SetThing =
  | { readonly kind: 'landscape'; readonly name: string }
  | { readonly kind: 'shoal' }
  | { readonly kind: 'unit'; readonly unit: Unit };

/** Why a thing may not stand where a set edit puts it: the kind's ground or another object
 *  (`landscape`), a unit, a building's walls, the road or another shoal there (`taker`), no water under a
 *  shoal or a count it does not take, a node no animal walks, the unit's own refusal, or its ground in
 *  words. */
export type StandWhy =
  | { readonly by: 'landscape'; readonly refused: LandscapeRefusal }
  | { readonly by: 'taker'; readonly taker: 'unit' | 'building' | 'road' | 'shoal' }
  | { readonly by: 'shoal'; readonly refused: 'waterOnly' | 'count' }
  | { readonly by: 'animal' }
  | { readonly by: 'owned'; readonly refused: OwnedRefused }
  | { readonly by: 'said'; readonly text: string };

/** Why a set edit changes nothing: a thing lands off the map; the map would hold more units, family
 *  links or shoals than the format takes, or more kinds of landscape object than its dictionary; the
 *  units' ids ran out; or a thing may not stand where it lands. */
export type SetRefusal =
  | { readonly refused: 'offMap' | 'unitsFull' | 'familiesFull' | 'shoalsFull' | 'noFreeId' | 'noFreeKind' }
  | {
      readonly refused: 'stand';
      readonly thing: SetThing;
      readonly at: MapNode;
      readonly why: StandWhy;
    };

/** A set edit made from the documents in place, which {@link commitSetEdit} puts in place. */
export interface SetEdit {
  readonly request: SetRequest;
  /** The scope it edits: the main map (null) or a sub-map. */
  readonly subMap: SubMapId | null;
  /** The model's generation it was made at: a commit after any other change is refused. */
  readonly generation: number;
  readonly step: CatalogueText;
  /** The nodes whose landscape objects leave, a move's old places, and the objects written. */
  readonly cleared: readonly number[];
  readonly written: readonly (CopiedLandscape & { readonly node: number })[];
  /** The shoals a move puts elsewhere, by their place in the list, and those a paste adds. */
  readonly movedShoals: readonly { readonly index: number; readonly shoal: FishShoal }[];
  readonly addedShoals: readonly FishShoal[];
  readonly base: ScriptDocument;
  readonly script: ScriptDocument;
  /** The units it put on a node they did not hold, which show until the world has them. */
  readonly placed: readonly Unit[];
  readonly left: LeftOut;
  /** What it pasted or moved, where it stands after. */
  readonly landed: ObjectSet;
}

/** A thing as a set edit puts it: where it lands, and for a move where it stood. */
interface Landing<Thing> {
  readonly to: MapNode;
  readonly thing: Thing;
}

/** What a request puts where, before the map is asked. */
interface Placements {
  readonly landscape: readonly (Landing<CopiedLandscape> & { readonly from: number | null })[];
  readonly shoals: readonly (Landing<number> & { readonly from: number | null })[];
  /** The units at their new nodes, under their final ids, and for a move the unit as it stood. */
  readonly units: readonly { readonly unit: Unit; readonly leaving: Unit | null }[];
  readonly families: readonly Family[];
  readonly left: LeftOut;
}

/** What a paste of `copied` at `at` puts where on a map of `script`: its units under new ids, outside
 *  their groups, without the ties to units not copied and without the units of a seat the map lacks, its
 *  walls of such a seat without an owner; null once the ids run out. */
function pastePlacements(script: ScriptDocument, copied: CopiedObjects, at: MapNode): Placements | null {
  const place = placeOfNode(at.hx, at.hy);
  const seats = new Set(script.seats.map((entry) => entry.seat));
  const land = (shift: StepShift): MapNode => placedNode(place, shift.du, shift.dv);
  let unowned = 0;
  const landscape = copied.landscape.map(({ thing, ...shift }) => {
    const owned = thing.owner === null || seats.has(thing.owner);
    if (!owned) unowned++;
    return { to: land(shift), thing: owned ? thing : { ...thing, owner: null }, from: null };
  });
  const seated = seatedUnits(
    copied.units.map(({ thing, ...shift }) => ({ unit: thing, shift })),
    copied.families,
    seats,
  );
  const pasted = pastedUnits(
    seated.units.map(({ unit, shift }) => ({ unit, at: land(shift) })),
    seated.families,
    script.units.map((unit) => unit.id),
    copied.named,
  );
  if (pasted === null) return null;
  return {
    landscape,
    shoals: copied.shoals.map(({ thing, ...shift }) => ({ to: land(shift), thing, from: null })),
    units: pasted.units.map((unit) => ({ unit, leaving: null })),
    families: pasted.families,
    left: {
      ...NOTHING_LEFT_OUT,
      ...pasted.left,
      families: copied.outsideFamilies + copied.families.length - seated.families.length,
      seatless: seated.seatless,
      unowned,
    },
  };
}

/** What a move of `set` by `by` puts where on `scope`. */
function movePlacements(scope: MapScopeModel, set: ObjectSet, by: StepShift): Placements {
  const { terrain, script } = scope;
  const { lanes, names } = terrain;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const landscape = [...set.nodes].flatMap((node) => {
    const type = lanes.objectType[node] ?? NO_OBJECT;
    const name = type === NO_OBJECT ? undefined : names.objects[type];
    if (name === undefined) return [];
    const thing = copiedLandscape(lanes, name, node);
    return [{ to: shiftedNode(node % nodeWidth, Math.floor(node / nodeWidth), by), thing, from: node }];
  });
  const shoals = terrain.fish.flatMap((shoal, index) =>
    onLattice(terrain, shoal.hx, shoal.hy) && set.shoals.has(nodeIndex(terrain, shoal.hx, shoal.hy))
      ? [{ to: shiftedNode(shoal.hx, shoal.hy, by), thing: shoal.count, from: index }]
      : [],
  );
  const units = script.units.flatMap((unit) =>
    set.units.has(unit.id)
      ? [{ unit: { ...unit, ...shiftedNode(unit.hx, unit.hy, by) }, leaving: unit }]
      : [],
  );
  return { landscape, shoals, units, families: [], left: NOTHING_LEFT_OUT };
}

/** The units near a node in `units`, `changed` taking the place of the units it names. */
function nearWith(units: readonly Unit[], changed: ReadonlyMap<UnitId, Unit>): UnitsNear {
  const grid = unitsNear(units);
  return (at) => {
    const near = new Map<UnitId, Unit>();
    for (const unit of grid(at)) near.set(unit.id, changed.get(unit.id) ?? unit);
    for (const unit of changed.values()) near.set(unit.id, unit);
    return [...near.values()];
  };
}

/**
 * The edit `request` makes of the scope `subMap` of `model`, its documents made from those in place, or why
 * it makes none. Every thing stands exactly where it lands or the edit is refused, naming the first that does
 * not: a landscape object on ground its kind takes, on no other object, unit that stays, building wall or
 * road; a shoal on water and on no other shoal; an animal where it can walk and on no unit that stays; a
 * building, person, vehicle or signpost as `restandOwned` stands it among the units that stay. Its things
 * keep their shifts from each other, so two that shared a node in the source share it again. Its cost is the
 * things it puts and a pass over the units.
 */
export function planSetEdit(
  model: MapModel,
  subMap: SubMapId | null,
  request: SetRequest,
  checks: SetChecks,
): SetEdit | SetRefusal {
  const scope = scopeOf(model, subMap);
  const { terrain, script } = scope;
  const placements =
    request.kind === 'paste'
      ? pastePlacements(script, request.copied, request.at)
      : movePlacements(scope, request.set, request.by);
  if (placements === null) return { refused: 'noFreeId' };
  const { landscape, shoals, units } = placements;
  const landings: readonly MapNode[] = [
    ...landscape.map(({ to }) => to),
    ...shoals.map(({ to }) => to),
    ...units.map(({ unit }) => unit),
  ];
  if (landings.some(({ hx, hy }) => !onLattice(terrain, hx, hy))) return { refused: 'offMap' };
  const pasting = request.kind === 'paste';
  if (pasting && script.units.length + units.length > MAX_LONG_LIST_ENTRIES) return { refused: 'unitsFull' };
  if (script.families.length + placements.families.length > MAX_LONG_LIST_ENTRIES)
    return { refused: 'familiesFull' };
  if (pasting && terrain.fish.length + shoals.length > MAX_FISH_SWARMS) return { refused: 'shoalsFull' };
  const known = new Set(terrain.names.objects);
  const fresh = new Set(landscape.flatMap(({ thing }) => (known.has(thing.name) ? [] : [thing.name])));
  if (known.size + fresh.size > MAX_DICTIONARY_NAMES) return { refused: 'noFreeKind' };

  const refused = (thing: SetThing, at: MapNode, why: StandWhy): SetRefusal => ({
    refused: 'stand',
    thing,
    at,
    why,
  });
  const moving = new Set<string>(units.flatMap(({ leaving }) => (leaving === null ? [] : [leaving.id])));
  const stayingUnits = script.units.filter((unit) => !moving.has(unit.id));
  const staying = unitNodes(terrain, stayingUnits);
  const vacated = new Set(landscape.flatMap(({ from }) => (from === null ? [] : [from])));
  for (const { to, thing } of landscape) {
    const node = nodeIndex(terrain, to.hx, to.hy);
    const kind = checks.kinds.get(thing.name);
    const what = { kind: 'landscape', name: thing.name } as const;
    const held = (terrain.lanes.objectType[node] ?? NO_OBJECT) !== NO_OBJECT && !vacated.has(node);
    // A kind the content lacks stands where it lands, as the map holds it.
    const own =
      kind === undefined
        ? held
          ? 'taken'
          : null
        : landscapeRefusal(terrain, checks.grounds, kind, { ...to, ...thing });
    // The dictionary's room is counted for the whole edit, and a node a moved object leaves is free.
    const refusal = own === 'noFreeKind' || (own === 'taken' && !held) ? null : own;
    if (refusal !== null) return refused(what, to, { by: 'landscape', refused: refusal });
    if (staying.has(node)) return refused(what, to, { by: 'taker', taker: 'unit' });
    const building = checks.buildingOn(node);
    if (building !== null && !moving.has(building))
      return refused(what, to, { by: 'taker', taker: 'building' });
    if (terrain.lanes.roads[node] === IN_SET) return refused(what, to, { by: 'taker', taker: 'road' });
  }
  const movingShoals = new Set(shoals.flatMap(({ from }) => (from === null ? [] : [from])));
  const shoalNodes = new Set(
    terrain.fish.flatMap((shoal, index) =>
      movingShoals.has(index) || !onLattice(terrain, shoal.hx, shoal.hy)
        ? []
        : [nodeIndex(terrain, shoal.hx, shoal.hy)],
    ),
  );
  for (const { to, thing } of shoals) {
    const what = { kind: 'shoal' } as const;
    if (!Number.isInteger(thing) || thing < 1 || thing > MAX_FISH_PER_SWARM)
      return refused(what, to, { by: 'shoal', refused: 'count' });
    if (groundKindAt(terrain, checks.grounds, to.hx, to.hy) !== GROUND_WATER)
      return refused(what, to, { by: 'shoal', refused: 'waterOnly' });
    const node = nodeIndex(terrain, to.hx, to.hy);
    if (shoalNodes.has(node)) return refused(what, to, { by: 'taker', taker: 'shoal' });
    shoalNodes.add(node);
  }

  // The units at their new nodes, then each stood there in turn among the others as they stand by then.
  const placedUnits = new Map(units.map(({ unit }) => [unit.id, unit]));
  let next: ScriptDocument = pasting
    ? {
        ...script,
        units: [...script.units, ...units.map(({ unit }) => unit)],
        families: [...script.families, ...placements.families],
      }
    : { ...script, units: script.units.map((unit) => placedUnits.get(unit.id) ?? unit) };
  const leaving = units.flatMap(({ leaving }) => (leaving === null ? [] : [leaving]));
  /** The units that stay and were stood aside, where they stand by then. */
  const pushed = new Map<UnitId, Unit>();
  const near = nearWith(stayingUnits, pushed);
  for (const { unit } of units) {
    const what = { kind: 'unit', unit } as const;
    if (!isOwnedUnit(unit)) {
      if (!checks.stands(unit.hx, unit.hy)) return refused(what, unit, { by: 'animal' });
      if (staying.has(nodeIndex(terrain, unit.hx, unit.hy)))
        return refused(what, unit, { by: 'taker', taker: 'unit' });
      continue;
    }
    const scope = checks.owned(unit, leaving);
    if ('said' in scope) return refused(what, unit, { by: 'said', text: scope.said });
    const stood = restandOwned(next, unit, { ...scope, near });
    if (stood === null) continue;
    if ('refused' in stood) return refused(what, unit, { by: 'owned', refused: stood });
    next = stood.script;
    for (const each of stood.placed) if (!placedUnits.has(each.id)) pushed.set(each.id, each);
  }
  const count = landscape.length + shoals.length + units.length;
  return {
    request,
    subMap,
    generation: model.generation,
    step: { key: `objects.steps.${request.kind}`, params: { count } },
    cleared: [...vacated],
    written: landscape.map(({ to, thing }) => ({ ...thing, node: nodeIndex(terrain, to.hx, to.hy) })),
    movedShoals: shoals.flatMap(({ from, to, thing }) =>
      from === null ? [] : [{ index: from, shoal: { hx: to.hx, hy: to.hy, count: thing } }],
    ),
    addedShoals: shoals.flatMap(({ from, to, thing }) =>
      from === null ? [{ hx: to.hx, hy: to.hy, count: thing }] : [],
    ),
    base: script,
    script: next,
    placed: [...units.map(({ unit }) => unit), ...pushed.values()],
    left: placements.left,
    landed: {
      nodes: new Set(landscape.map(({ to }) => nodeIndex(terrain, to.hx, to.hy))),
      shoals: new Set(shoals.map(({ to }) => nodeIndex(terrain, to.hx, to.hy))),
      units: new Set(units.map(({ unit }) => unit.id)),
    },
  };
}

/**
 * Puts `edit` in place as one undo step of the Objects stage: the landscape objects it clears, then
 * those it writes and the shoals in one edit of the terrain, then the script. A write that throws takes
 * back what went before it. Refuses an edit made before any other change.
 */
export function commitSetEdit(model: MapModel, history: History, edit: SetEdit): void {
  if (model.generation !== edit.generation)
    throw new Error('objects: made from other documents than those in place');
  const named: EditStep = { name: edit.step, stage: 'objects' };
  const onTerrain =
    edit.cleared.length + edit.written.length + edit.movedShoals.length + edit.addedShoals.length > 0;
  history.begin(edit.step);
  try {
    if (onTerrain) {
      const write = model.editTerrain(edit.subMap);
      try {
        for (const node of edit.cleared) write.set('objectType', node, NO_OBJECT);
        for (const { node, name, level, owner, chest, tint, infinite } of edit.written) {
          write.set('objectType', node, write.nameIndex('objects', name));
          write.set('objectLevel', node, level);
          if (owner !== null) write.set('objectOwner', node, owner);
          if (chest !== null) write.set('objectChest', node, chest);
          if (tint !== null) write.set('objectTint', node, tint);
          if (infinite === true) write.set('objectInfinite', node, IN_SET);
        }
        for (const { index, shoal } of edit.movedShoals) write.replaceFish(index, shoal);
        for (const shoal of edit.addedShoals) write.addFish(shoal);
      } catch (error) {
        // A set edit goes in whole or not at all.
        write.finish(named)?.revert();
        throw error;
      }
      const change = write.finish(named);
      if (change !== null) history.record(change);
    }
    commitDocumentEdit(model, history, {
      stage: 'objects',
      subMap: edit.subMap,
      step: edit.step,
      swaps: [
        { document: 'script', subMap: edit.subMap, base: edit.base, next: edit.script, parts: ['units'] },
      ],
    });
  } finally {
    history.end();
  }
}
