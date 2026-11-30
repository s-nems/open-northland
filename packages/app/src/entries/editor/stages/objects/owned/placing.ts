import { MAX_LONG_LIST_ENTRIES, type ScriptDocument, type Seat } from '@open-northland/data/map-format';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
  type ErasedObjects,
  isOwnedUnit,
  joinedStart,
  type NewOwnedUnit,
  type OwnedChange,
  type OwnedRefused,
  type OwnedScope,
  type OwnedUnit,
  ownedRefusal,
  placeOwned,
  restandOwned,
  type Sails,
  type StartReach,
  shownUnits,
  startReach,
  type UnitsNear,
  unitsNear,
} from '@open-northland/editor/objects';
import type { PlacedShape, StartNode } from '@open-northland/editor/players';
import { NODE_FACT } from '@open-northland/sim';
import { localizedMapText } from '../../../../../game/map/strings.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { currentLocale, formatMessage, mapTextLanguage } from '../../../../../i18n/index.js';
import { type SeatNaming, seatText } from '../../../shell/seat-ink.js';
import type { HexNames } from '../../../view/hex-names.js';
import { PREVIEW_UNIT_ID } from '../../../view/unit-preview.js';
import type { PlayerChoices } from '../../players/choices.js';
import { type StartWorld, startGround, startRefusal } from '../../players/start-ground.js';
import { contentName } from '../../players/view.js';
import type { OwnedEntry } from '../catalogue.js';
import { clears, type MapThing, NOTHING_CLEARED, type ThingOn, withThing } from '../replacing.js';
import type { OwnedNames } from './names.js';

type Unit = ScriptDocument['units'][number];

/** An owned unit's edit tried on the map: why not, in words, or the script it makes and the units it put
 *  on a node they did not hold, the edited unit first. */
export type OwnedTrial =
  | { readonly refusal: string }
  | { readonly script: ScriptDocument; readonly placed: readonly Unit[] };

/** Tries the edits that stand a seat's building, person, vehicle or signpost on a node. */
export interface OwnedPlacing {
  /** The unit of kind `entry` that „Postaw” places for `seat`, of the entry's people whatever people the
   *  seat is, or why none in words: no player is chosen, or the people has no record of the building. */
  unitOf(entry: OwnedEntry, seat: Seat | null): NewOwnedUnit | { readonly refusal: string };
  /** Why `unit`, new, may not stand on `at` for its seat, in words, or null where it may: what a pointer
   *  asks on every node it passes, which costs the units near the node. What `cleared` takes off in the
   *  same step stands in nobody's way. */
  refusalAt(unit: NewOwnedUnit, at: StartNode, cleared?: ErasedObjects): string | null;
  /** `unit`, new, on `at` for its seat, where nothing `cleared` takes off stands in its way. */
  place(unit: NewOwnedUnit, at: StartNode, cleared?: ErasedObjects): OwnedTrial;
  /** What „Zastępuj” takes off for `unit`, new, to stand on `at`: what the world and the documents name in
   *  its way, a building's whole footprint at once; and why it still may not stand there, in words, null
   *  where it then may. */
  clearing(
    unit: NewOwnedUnit,
    at: StartNode,
  ): { readonly cleared: ErasedObjects; readonly refusal: string | null };
  /** `unit`, held by the map under its id, as it is given: moved, or on another level of its chain. */
  restand(unit: OwnedUnit): OwnedTrial;
  /** What an edit of `unit` reads on the world the view shows, the take of the units `leaving` waived;
   *  or why its node is off the map or its ground takes no such unit, in words. */
  scope(
    unit: OwnedUnit,
    leaving: readonly Unit[],
  ): { readonly scope: OwnedScope } | { readonly refusal: string };
  /** Why an edit of a unit, a building with `building`, was refused, in words. */
  refusalText(refused: OwnedRefused, building: boolean): string;
}

export interface OwnedPlacingDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose units it places. */
  readonly scope: MapScopeModel;
  readonly choices: PlayerChoices;
  readonly names: OwnedNames;
  readonly sails: Sails;
  /** The editor world the view shows, and what names its things. */
  readonly world: () => StartWorld & { readonly hexNames: HexNames };
  /** What of the documents takes a node in that world. */
  readonly thingOn: ThingOn;
}

/** The most things „Zastępuj” takes off for one unit, one at a time past a building's footprint: more
 *  than stand round any unit the game places. An editor design value. */
const MOST_CLEARED = 64;

/** A refusal of an owned unit's edit in words, with what of the documents stands in its way. */
interface Blocked {
  readonly refusal: string;
  readonly by: MapThing | null;
}

/** How a seat of `scope` is named in running text: its authored name, else its colour; undefined for a
 *  seat the roster lacks. */
export function seatNaming(
  scope: Pick<MapScopeModel, 'script' | 'strings'>,
  seat: Seat,
): SeatNaming | undefined {
  const { script, strings } = scope;
  const entry = script.seats.find((row) => row.seat === seat);
  if (entry === undefined) return undefined;
  const language = mapTextLanguage(currentLocale());
  const name = entry.name === undefined ? undefined : localizedMapText(strings.texts[entry.name], language);
  return { name, colour: entry.colour };
}

/**
 * The trials of the Objects stage's units: a unit stands exactly where it is put, as the
 * game's load takes it, or the edit is refused with the reason in words, naming what is in the way: the
 * thing of the world that takes the ground, as the hex line names it, or a unit of the documents with
 * its owner, a closed player's too. Within its seat's start it joins the start (`joinedStart`), whose
 * units a building may push aside.
 */
export function createOwnedPlacing(deps: OwnedPlacingDeps): OwnedPlacing {
  const { choices } = deps;
  const own = deps.words.objects.refusals;
  /** „zajęte: Kobieta, gracz 1 (czerwony)”: a thing by its name and, for one a listed player owns, the
   *  player. */
  const takenText = (thing: string, owner: number | null): string => {
    const naming = owner === null ? undefined : seatNaming(deps.scope, owner);
    return owner === null || naming === undefined
      ? formatMessage(own.takenBy, { thing })
      : formatMessage(own.takenOwned, { thing, player: seatText(deps.words.shell, owner, naming) });
  };
  /** Why the ground of `world` takes no `shape` on `at`, with the thing in the way; null where it may. */
  const groundRefusal = (
    world: ReturnType<OwnedPlacingDeps['world']>,
    ground: ReturnType<typeof startGround>,
    shape: PlacedShape,
    at: StartNode,
  ): Blocked | null => {
    // A vehicle's ground is the water a ship sails or the land a cart drives, which the edit checks.
    if (shape.kind === 'vehicle') return null;
    const refusal = startRefusal(ground, world, shape, at, []);
    if (refusal === null) return null;
    const plain = (words: string): Blocked => ({ refusal: words, by: null });
    switch (refusal.kind) {
      case 'edge':
        return plain(own.edge);
      case 'water':
        return plain(own.landOnly);
      case 'taken': {
        const thing = refusal.taker === null ? null : world.hexNames.thing(refusal.taker);
        return {
          refusal: thing === null ? own.taken : takenText(thing.name, thing.owner),
          by: deps.thingOn(refusal.at.hx, refusal.at.hy),
        };
      }
      case 'ground':
        if (!refusal.building) return plain(own.noWay);
        return plain(
          refusal.part === 'anchor'
            ? own.noBuild
            : refusal.part === 'walls'
              ? own.groundWalls
              : own.groundMargin,
        );
      case 'gap':
        return null;
    }
  };
  /** The words of an edit's refusal. */
  const changeRefusal = (change: OwnedRefused, building: boolean): string => {
    switch (change.refused) {
      case 'noFreeId':
        return own.noFreeId;
      case 'unitsFull':
        return formatMessage(own.unitsFull, { most: MAX_LONG_LIST_ENTRIES });
      case 'waterOnly':
        return own.shipOnWater;
      case 'landOnly':
        return own.vehicleOnLand;
      case 'noRoom':
        return building ? own.noBuild : own.noWay;
      case 'taken': {
        const { by } = change;
        if (by === undefined || !isOwnedUnit(by)) return own.taken;
        return takenText(deps.names.unitName(by), by.seat === 'wild' ? null : by.seat);
      }
    }
  };
  /** The start each seat's units join, and the units by where they stand, kept while the script stands. */
  let read: {
    readonly script: object;
    readonly reach: Map<Seat, StartReach | null>;
    readonly near: UnitsNear;
  } | null = null;
  const cached = (width: number, height: number) => {
    const { script } = deps.scope;
    if (read?.script !== script) read = { script, reach: new Map(), near: unitsNear(script.units) };
    const held = read;
    return {
      near: held.near,
      reach(seat: Seat): StartReach | null {
        if (!held.reach.has(seat))
          held.reach.set(seat, startReach(script, seat, choices.isHeadquarters, width, height));
        return held.reach.get(seat) ?? null;
      },
    };
  };
  /** What an edit of `unit` reads on the world the view shows, the take of the units `leaving`, of the
   *  start it joins and of what `cleared` takes off waived; or why its node is off the map or its ground
   *  takes no such unit, in words, with the thing in the way. */
  const scopeOf = (
    unit: NewOwnedUnit & StartNode,
    leaving: readonly Unit[],
    cleared: ErasedObjects = NOTHING_CLEARED,
  ): { readonly scope: OwnedScope } | Blocked => {
    const world = deps.world();
    const { width, height } = world.hexes;
    if (unit.hx < 0 || unit.hy < 0 || unit.hx >= width || unit.hy >= height)
      return { refusal: own.outsideMap, by: null };
    const { near, reach } = cached(width, height);
    // A unit of player 20 has no owner in the world: its own take is waived as an ownerless one.
    const seat = unit.seat === 'wild' ? null : unit.seat;
    const start = seat === null ? null : joinedStart(reach(seat), unit);
    const clearing = cleared.nodes.size > 0 || cleared.units.size > 0;
    const ground = startGround(world, choices.footprint, {
      seat,
      units: [...leaving, ...(start?.units ?? [])],
      ...(clearing
        ? {
            clears: (hx: number, hy: number) => {
              const thing = deps.thingOn(hx, hy);
              return thing !== null && clears(cleared, thing);
            },
          }
        : {}),
    });
    const shape: PlacedShape =
      unit.kind === 'building'
        ? { kind: 'building', house: unit.house, level: unit.level }
        : unit.kind === 'vehicle'
          ? { kind: 'vehicle', sails: deps.sails(unit.vehicle) }
          : { kind: unit.kind };
    const refused = groundRefusal(world, ground, shape, unit);
    const left: UnitsNear = clearing ? (at) => near(at).filter((each) => !cleared.units.has(each.id)) : near;
    return refused ?? { scope: { ground, start, sails: deps.sails, near: left } };
  };
  /** The edit `edit` makes of `unit` in the scope of its node, or why not in words. */
  const trial = (
    unit: NewOwnedUnit & StartNode,
    leaving: readonly Unit[],
    edit: (scope: OwnedScope) => OwnedChange | null,
    cleared: ErasedObjects = NOTHING_CLEARED,
  ): OwnedTrial => {
    const scoped = scopeOf(unit, leaving, cleared);
    if ('refusal' in scoped) return { refusal: scoped.refusal };
    const change = edit(scoped.scope);
    if (change === null) return { refusal: own.taken };
    return 'refused' in change ? { refusal: changeRefusal(change, unit.kind === 'building') } : change;
  };
  /** Why `unit`, new, may not stand on `at` past what `cleared` takes off, with the thing in its way;
   *  null where it may. */
  const blockedAt = (unit: NewOwnedUnit, at: StartNode, cleared?: ErasedObjects): Blocked | null => {
    const placed = { ...unit, id: PREVIEW_UNIT_ID, ...at };
    const scoped = scopeOf(placed, [], cleared);
    if ('refusal' in scoped) return scoped;
    if (deps.scope.script.units.length >= MAX_LONG_LIST_ENTRIES)
      return { refusal: changeRefusal({ refused: 'unitsFull' }, false), by: null };
    const refused = ownedRefusal(placed, null, scoped.scope);
    if (refused === null) return null;
    const by = refused.by === undefined ? null : ({ kind: 'unit', id: refused.by.id } as const);
    return { refusal: changeRefusal(refused, unit.kind === 'building'), by };
  };
  return {
    unitOf(entry, seat) {
      const listed = seat !== null && deps.scope.script.seats.some((row) => row.seat === seat);
      if (seat === null || !listed) return { refusal: own.noOwner };
      const { tribe } = entry;
      switch (entry.kind) {
        case 'building': {
          const record = choices.houseOfType(entry.slug, tribe);
          if (record === undefined) {
            const name = contentName(deps.words, choices, 'tribe', tribe);
            return { refusal: formatMessage(own.noRecord, { tribe: name }) };
          }
          return { kind: 'building', seat, house: record.house, level: record.level };
        }
        case 'person':
          return { kind: 'person', seat, tribe, job: entry.slug };
        case 'vehicle':
          return { kind: 'vehicle', seat, tribe, vehicle: entry.slug };
        case 'signpost':
          return { kind: 'signpost', seat };
      }
    },
    refusalAt: (unit, at, cleared) => blockedAt(unit, at, cleared)?.refusal ?? null,
    place(unit, at, cleared) {
      return trial(
        { ...unit, ...at },
        [],
        (scope) => placeOwned(deps.scope.script, unit, at, scope),
        cleared,
      );
    },
    clearing(unit, at) {
      const shown = shownUnits(deps.scope.script);
      const units = new Map(deps.scope.script.units.map((each) => [each.id, each]));
      let cleared = NOTHING_CLEARED;
      /** `cleared` with `thing`, where it is one the view shows; whether it took it. */
      const take = (thing: MapThing | null): boolean => {
        if (thing === null || clears(cleared, thing)) return false;
        const held = thing.kind === 'unit' ? units.get(thing.id) : undefined;
        if (thing.kind === 'unit' && (held === undefined || !shown(held))) return false;
        cleared = withThing(cleared, thing);
        return true;
      };
      // A building's footprint at once: what takes a node its walls or its margin need.
      if (unit.kind === 'building') {
        const { hexes } = deps.world();
        const shape = choices.footprint(unit.house, unit.level, at);
        const needs = (nodes: readonly StartNode[], fact: number): void => {
          for (const { hx, hy } of nodes) {
            const inside = hx >= 0 && hy >= 0 && hx < hexes.width && hy < hexes.height;
            if (inside && ((hexes.facts[hy * hexes.width + hx] ?? 0) & fact) === 0)
              take(deps.thingOn(hx, hy));
          }
        };
        needs(shape?.kept ?? [], NODE_FACT.zone);
        needs(shape?.walls ?? [], NODE_FACT.build);
      }
      for (let round = 0; round < MOST_CLEARED; round++) {
        const blocked = blockedAt(unit, at, cleared);
        if (blocked === null) return { cleared, refusal: null };
        if (!take(blocked.by)) return { cleared, refusal: blocked.refusal };
      }
      return { cleared, refusal: blockedAt(unit, at, cleared)?.refusal ?? null };
    },
    restand(unit) {
      const held = deps.scope.script.units.find((each) => each.id === unit.id);
      return trial(unit, held === undefined ? [] : [held], (scope) =>
        restandOwned(deps.scope.script, unit, scope),
      );
    },
    scope(unit, leaving) {
      const scoped = scopeOf(unit, leaving);
      return 'scope' in scoped ? scoped : { refusal: scoped.refusal };
    },
    refusalText: changeRefusal,
  };
}
