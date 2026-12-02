import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { type GroundTable, MAX_FISH_SWARMS, MAX_LONG_LIST_ENTRIES } from '@open-northland/data/map-format';
import { IN_SET, type MapModel, type MapScopeModel, NO_OBJECT, NO_OWNER } from '@open-northland/editor/model';
import {
  type ErasedObjects,
  EVERY_OBJECT,
  type FreeNodes,
  type GroundCover,
  type HerdRefusal,
  herdNodes,
  herdRefusal,
  type LandscapeKind,
  type LandscapeRefusal,
  type LatticeNode,
  landscapeRefusal,
  type NewOwnedUnit,
  NO_COVER,
  type ShoalRefusal,
  shoalRefusal,
  shownUnits,
  unitNodes,
} from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../../../i18n/index.js';
import type { Tile } from '../../../../../view/picking.js';
import { PREVIEW_UNIT_ID } from '../../../view/unit-preview.js';
import type { LandscapeEntry, OwnedEntry } from '../catalogue-entries.js';
import type { ObjectsMap } from '../map.js';
import type { OwnedPlacing } from '../owned/placing.js';
import type { PersonKit } from '../owned/placing-kit.js';
import {
  groundWalks,
  NO_UNITS,
  NOTHING_CLEARED,
  type Replaced,
  replacedOf,
  replacedWords,
  type ThingOn,
  unitsOnNode,
  withThing,
} from '../replacing.js';
import type { Placing } from './place-tool.js';
import { runsAsLine } from './run.js';

export type Unit = MapModel['main']['script']['units'][number];

/** A trial of an owned unit on a node for the chosen kind and owner, with „Zastępuj” on or off: why it
 *  would not stand there, null where it would, what it takes off to stand there, and the unit a click
 *  places, shown before it is placed. */
export interface OwnedTried {
  readonly script: object;
  readonly entry: OwnedEntry;
  readonly owner: number | null;
  readonly kit: PersonKit | undefined;
  readonly at: Tile;
  readonly replace: boolean;
  readonly refusal: string | null;
  readonly cleared: ErasedObjects;
  readonly unit: NewOwnedUnit | null;
  readonly shown: Unit | null;
}

/** What a click places on a node: why nothing (null where it places), the ground cover the landscape
 *  object takes off its own node, what else „Zastępuj” takes off in the same step, and the words of all
 *  it stands in place of, null for nothing. */
export interface Trial {
  readonly refusal: string | null;
  readonly cover: GroundCover;
  readonly cleared: ErasedObjects;
  readonly replaced: { readonly text: string; readonly warns: boolean } | null;
}

/** A trial that places, or refuses with `refusal`, over nothing. */
export const plainTrial = (refusal: string | null, cover: GroundCover = NO_COVER): Trial => ({
  refusal,
  cover,
  cleared: NOTHING_CLEARED,
  replaced: null,
});

export interface PlaceTrialsDeps {
  readonly words: EditorMessages['objects'];
  readonly scope: MapScopeModel;
  readonly grounds: GroundTable;
  /** Which nodes are free for a landscape object. */
  readonly free: FreeNodes;
  /** How a building, a person, a vehicle or a signpost is put on the map. */
  readonly owned: OwnedPlacing;
  readonly map: Pick<ObjectsMap, 'walkable' | 'world' | 'buildingAt'>;
  /** Whether „Zastępuj” is on: a click takes off whatever stands in the way of what it places. */
  readonly replaces: () => boolean;
  /** What of the documents takes a node in the world the view shows. */
  readonly thingOn: ThingOn;
  /** Every landscape kind of the content by name, whose category the words of a replacement count. */
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** The label of the kind of a graphic name, the graphic name itself where the catalogue lacks it. */
  readonly labelOf: (name: string) => string;
  /** A unit by the game's name for what it is. */
  readonly unitLabel: (unit: Unit) => string;
  /** The landscape graphics the game builds as a line, whose posts stand over the wall's cover. */
  readonly linePosts: ReadonlySet<string>;
  /** The ground cover a post stands over, taking it off its node, as the game clears it under a wall. */
  readonly wallCover: GroundCover;
}

/** What a click of „Postaw” would do on a node, read before it places. */
export interface PlaceTrials {
  /** What a click of `placing` on `at` does: why it places nothing, naming what stands there, or what it
   *  places over and takes off with „Zastępuj”. */
  trialAt(at: Tile, placing: Placing): Trial;
  /** The owned unit `placing` names tried on `at`, as the map stands; with „Zastępuj” on, over what it
   *  takes off. */
  ownedTrial(at: Tile, entry: OwnedEntry, placing: Placing): OwnedTried;
  /** The nodes a click of a herd of `count` on `at` puts its animals on as `trial` found it: over what
   *  „Zastępuj” takes off, the first on that very node and the rest round it. */
  herdPlan(at: Tile, count: number, trial: Trial): LatticeNode[];
  /** Why a herd or a shoal is not placed, in words. */
  unitRefusal(refusal: HerdRefusal | ShoalRefusal): string;
  /** The words of a landscape object's `refusal` on node `at`, naming what stands there, and where the
   *  node takes the object, what of a building, a unit or the road holds it; null where it places. */
  landscapeText(at: Tile, refusal: LandscapeRefusal | null): string | null;
}

export function createPlaceTrials(deps: PlaceTrialsDeps): PlaceTrials {
  const { words, scope, map } = deps;
  const { terrain } = scope;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  /** The landscape object standing on node `at`: its graphic's name, level and owner; null for none. */
  const objectAt = (
    at: Tile,
  ): { readonly name: string; readonly level: number; readonly owner: number } | null => {
    if (at.col < 0 || at.row < 0 || at.col >= nodeWidth || at.row >= nodeHeight) return null;
    const node = at.row * nodeWidth + at.col;
    const name = terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT];
    if (name === undefined) return null;
    const level = terrain.lanes.objectLevel[node] ?? 0;
    return { name, level, owner: terrain.lanes.objectOwner[node] ?? NO_OWNER };
  };
  const tag = bcp47Tag();
  /** The words of what a placement stands in place of: what `cleared` takes off, and `over`, what it
   *  takes off its own node. */
  const replacedText = (cleared: ErasedObjects, over: Partial<Replaced> = {}): Trial['replaced'] => {
    const none = cleared === NOTHING_CLEARED && over.objects === undefined && over.shoals === undefined;
    if (none) return null;
    return replacedWords(words, tag, replacedOf(scope, cleared, over), {
      kinds: deps.kinds,
      object: deps.labelOf,
      unit: deps.unitLabel,
    });
  };

  /** The nodes the units stand on, read again once the script changed. */
  let units: { readonly script: object; readonly nodes: ReadonlySet<number> } | null = null;
  const takenByUnits = (): ReadonlySet<number> => {
    const { script } = scope;
    if (units?.script !== script) units = { script, nodes: unitNodes(terrain, script.units) };
    return units.nodes;
  };
  /** The nodes a herd of `count` placed at `at` takes. */
  const herdAt = (at: Tile, count: number): LatticeNode[] =>
    herdNodes(terrain, takenByUnits(), { hx: at.col, hy: at.row }, count, map.walkable);
  const herdPlan = (at: Tile, count: number, trial: Trial): LatticeNode[] => {
    if (trial.cleared === NOTHING_CLEARED) return herdAt(at, count);
    const node = { hx: at.col, hy: at.row };
    const taken = new Set([...takenByUnits(), at.row * nodeWidth + at.col]);
    return [node, ...herdNodes(terrain, taken, node, count - 1, map.walkable)];
  };
  const unitRefusal = (refusal: HerdRefusal | ShoalRefusal): string => {
    const { refusals } = words;
    switch (refusal) {
      case 'taken':
        return formatMessage(refusals.takenBy, { thing: words.shoal });
      case 'waterOnly':
        return refusals.fishOnWater;
      case 'water':
        return refusals.animalsOnLand;
      case 'shoalsFull':
        return formatMessage(refusals.shoalsFull, { most: MAX_FISH_SWARMS });
      case 'unitsFull':
        return formatMessage(refusals.unitsFull, { most: MAX_LONG_LIST_ENTRIES });
      default:
        return refusals[refusal];
    }
  };
  /** The last trial of an owned unit, which a pointer resting on its node and the click there share. */
  let tried: OwnedTried | null = null;
  const ownedTrial = (at: Tile, entry: OwnedEntry, placing: Placing): OwnedTried => {
    const { script } = scope;
    const { owner, kit } = placing;
    const replace = deps.replaces();
    const same =
      tried?.script === script &&
      tried.entry === entry &&
      tried.owner === owner &&
      tried.kit === kit &&
      tried.replace === replace &&
      tried.at.col === at.col &&
      tried.at.row === at.row;
    if (same && tried !== null) return tried;
    const made = deps.owned.unitOf(entry, owner);
    const unit =
      'refusal' in made || made.kind !== 'person' || kit === undefined ? made : { ...made, ...kit };
    const node = { hx: at.col, hy: at.row };
    const base = { script, entry, owner, kit, at, replace, cleared: NOTHING_CLEARED };
    if ('refusal' in unit) {
      tried = { ...base, refusal: unit.refusal, unit: null, shown: null };
      return tried;
    }
    const shown = { ...unit, id: PREVIEW_UNIT_ID, ...node };
    const refusal = deps.owned.refusalAt(unit, node);
    const clearing = refusal !== null && replace ? deps.owned.clearing(unit, node) : null;
    tried =
      clearing === null || clearing.refusal !== null
        ? { ...base, refusal: clearing?.refusal ?? refusal, unit, shown }
        : { ...base, refusal: null, cleared: clearing.cleared, unit, shown };
    return tried;
  };
  const trialAt = (at: Tile, placing: Placing): Trial => {
    const { entry } = placing;
    if (placing.refusal !== null) return plainTrial(placing.refusal);
    switch (entry.thing) {
      case 'owned': {
        const { refusal, cleared } = ownedTrial(at, entry, placing);
        return {
          refusal,
          cover: NO_COVER,
          cleared,
          replaced: refusal === null ? replacedText(cleared) : null,
        };
      }
      case 'shoal': {
        const over = deps.replaces();
        const shoal = { hx: at.col, hy: at.row, count: placing.level };
        const refusal = shoalRefusal(terrain, deps.grounds, shoal, over);
        if (refusal !== null) return plainTrial(unitRefusal(refusal));
        const held = over && terrain.fish.some(({ hx, hy }) => hx === at.col && hy === at.row);
        return { ...plainTrial(null), replaced: held ? replacedText(NOTHING_CLEARED, { shoals: 1 }) : null };
      }
      case 'herd':
        return herdTrial(at, placing);
      case 'landscape':
        return landscapeTrial(at, placing, entry);
    }
  };
  /** A herd's trial: round the node clicked, or with „Zastępuj” on a node no animal walks, on that very
   *  node over what takes it, where its ground lets one stand. */
  const herdTrial = (at: Tile, placing: Placing): Trial => {
    const node = { hx: at.col, hy: at.row };
    const refusal = herdRefusal(terrain, deps.grounds, node, placing.level, map.walkable);
    if (refusal === null)
      return plainTrial(herdAt(at, placing.level).length === 0 ? unitRefusal('noRoom') : null);
    const thing = refusal === 'noWay' && deps.replaces() ? deps.thingOn(at.col, at.row) : null;
    const unit = thing?.kind === 'unit' ? scope.script.units.find((each) => each.id === thing.id) : undefined;
    const hidden = thing?.kind === 'unit' && (unit === undefined || !shownUnits(scope.script)(unit));
    if (thing === null || hidden || !groundWalks(map.world(), at.col, at.row))
      return plainTrial(unitRefusal(refusal));
    const cleared = withThing(NOTHING_CLEARED, thing);
    return { refusal: null, cover: NO_COVER, cleared, replaced: replacedText(cleared) };
  };
  /** A landscape object's trial: on its node, over the very object it would be or a post's ground
   *  cover; with „Zastępuj” on over whatever object stands there, taking off the people, animals and
   *  vehicles standing there and the building whose walls do. The road and a closed player's unit keep
   *  their node. */
  const landscapeTrial = (at: Tile, placing: Placing, entry: LandscapeEntry): Trial => {
    const held = objectAt(at);
    const same =
      held !== null &&
      held.name === entry.kind.name &&
      held.level === placing.level &&
      held.owner === (placing.owner ?? NO_OWNER);
    const replace = deps.replaces() && !same;
    const cover = replace ? EVERY_OBJECT : runsAsLine(deps.linePosts, entry) ? deps.wallCover : NO_COVER;
    const place = { hx: at.col, hy: at.row, level: placing.level, owner: placing.owner };
    const refusal = landscapeRefusal(terrain, deps.grounds, entry.kind, place, cover);
    if (refusal !== null || !replace) return plainTrial(landscapeText(at, refusal), cover);
    const node = at.row * nodeWidth + at.col;
    if (terrain.lanes.roads[node] === IN_SET) return plainTrial(words.refusals.roadHere);
    const standing = takenByUnits().has(node) ? unitsOnNode(scope, at.col, at.row) : NO_UNITS;
    if (standing.hidden) return plainTrial(words.refusals.unitHere);
    let cleared = NOTHING_CLEARED;
    for (const id of standing.shown) cleared = withThing(cleared, { kind: 'unit', id });
    const building = map.buildingAt(at.col, at.row);
    if (building !== null) {
      const thing = deps.thingOn(at.col, at.row);
      if (thing?.kind !== 'unit')
        return plainTrial(formatMessage(words.refusals.takenBy, { thing: building }));
      cleared = withThing(cleared, thing);
    }
    const over = held === null ? {} : { objects: [held.name] };
    return { refusal: null, cover, cleared, replaced: replacedText(cleared, over) };
  };
  const landscapeText = (at: Tile, refusal: LandscapeRefusal | null): string | null => {
    if (refusal === 'taken') {
      const name = terrain.names.objects[terrain.lanes.objectType[at.row * nodeWidth + at.col] ?? NO_OBJECT];
      return name === undefined
        ? words.refusals.taken
        : formatMessage(words.refusals.takenBy, { thing: deps.labelOf(name) });
    }
    if (refusal !== null) return words.refusals[refusal];
    // The refusal has read the object on the node already: what stands there now is cover it takes off.
    switch (deps.free.takerAt(at.col, at.row, true)) {
      case 'building':
        return formatMessage(words.refusals.takenBy, { thing: map.buildingAt(at.col, at.row) ?? '' });
      case 'unit':
        return words.refusals.unitHere;
      case 'road':
        return words.refusals.roadHere;
      default:
        return null;
    }
  };
  return { trialAt, ownedTrial, herdPlan, unitRefusal, landscapeText };
}
