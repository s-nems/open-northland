import {
  MAX_LONG_LIST_ENTRIES,
  type ScriptDocument,
  type Seat,
  type UnitId,
} from '@open-northland/data/map-format';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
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
  startReach,
  type UnitsNear,
  unitsNear,
} from '@open-northland/editor/objects';
import type { PlacedShape, StartNode } from '@open-northland/editor/players';
import { localizedMapText } from '../../../../../game/map/strings.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { currentLocale, formatMessage, mapTextLanguage } from '../../../../../i18n/index.js';
import { type SeatNaming, seatText } from '../../../shell/seat-ink.js';
import type { HexNames } from '../../../view/hex-names.js';
import type { PlayerChoices } from '../../players/choices.js';
import { type StartWorld, startGround, startRefusal } from '../../players/start-ground.js';
import { contentName } from '../../players/view.js';
import type { OwnedEntry } from '../catalogue.js';
import type { OwnedNames } from './names.js';

type Unit = ScriptDocument['units'][number];

/** The id a unit stands under before it is placed, in its trial and its ghost: the format refuses a
 *  negative number, so no unit of an opened map holds it. */
export const PREVIEW_UNIT_ID: UnitId = 'u-1';

/** An owned unit's edit tried on the map: why not, in words, or the script it makes and the units it put
 *  on a node they did not hold, the edited unit first. */
export type OwnedTrial =
  | { readonly refusal: string }
  | { readonly script: ScriptDocument; readonly placed: readonly Unit[] };

/** Tries the edits that stand a seat's building, person, vehicle or signpost on a node. */
export interface OwnedPlacing {
  /** The unit of kind `entry` that „Postaw” places for `seat`, of the seat's tribe, or why none in
   *  words: no player is chosen, or the tribe has no record of the building. */
  unitOf(entry: OwnedEntry, seat: Seat | null): NewOwnedUnit | { readonly refusal: string };
  /** Why `unit`, new, may not stand on `at` for its seat, in words, or null where it may: what a pointer
   *  asks on every node it passes, which costs the units near the node. */
  refusalAt(unit: NewOwnedUnit, at: StartNode): string | null;
  /** `unit`, new, on `at` for its seat. */
  place(unit: NewOwnedUnit, at: StartNode): OwnedTrial;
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
 * The trials of the Objects stage's units (UI.md "Refusal"): a unit stands exactly where it is put, as the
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
  /** Why the ground of `world` takes no `shape` on `at`, or null where it may. */
  const groundRefusal = (
    world: ReturnType<OwnedPlacingDeps['world']>,
    ground: ReturnType<typeof startGround>,
    shape: PlacedShape,
    at: StartNode,
  ): string | null => {
    // A vehicle's ground is the water a ship sails or the land a cart drives, which the edit checks.
    if (shape.kind === 'vehicle') return null;
    const refusal = startRefusal(ground, world, shape, at, []);
    if (refusal === null) return null;
    switch (refusal.kind) {
      case 'edge':
        return own.edge;
      case 'water':
        return own.landOnly;
      case 'taken': {
        const thing = refusal.taker === null ? null : world.hexNames.thing(refusal.taker);
        return thing === null ? own.taken : takenText(thing.name, thing.owner);
      }
      case 'ground':
        if (!refusal.building) return own.noWay;
        return refusal.part === 'anchor'
          ? own.noBuild
          : refusal.part === 'walls'
            ? own.groundWalls
            : own.groundMargin;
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
  /** What an edit of `unit` reads on the world the view shows, the take of the units `leaving` and of the
   *  start it joins waived; or why its node is off the map or its ground takes no such unit, in words. */
  const scopeOf = (
    unit: NewOwnedUnit & StartNode,
    leaving: readonly Unit[],
  ): { readonly scope: OwnedScope } | { readonly refusal: string } => {
    const world = deps.world();
    const { width, height } = world.hexes;
    if (unit.hx < 0 || unit.hy < 0 || unit.hx >= width || unit.hy >= height)
      return { refusal: own.outsideMap };
    const { near, reach } = cached(width, height);
    // A unit of player 20 has no owner in the world: its own take is waived as an ownerless one.
    const seat = unit.seat === 'wild' ? null : unit.seat;
    const start = seat === null ? null : joinedStart(reach(seat), unit);
    const ground = startGround(world, choices.footprint, {
      seat,
      units: [...leaving, ...(start?.units ?? [])],
    });
    const shape: PlacedShape =
      unit.kind === 'building'
        ? { kind: 'building', house: unit.house, level: unit.level }
        : unit.kind === 'vehicle'
          ? { kind: 'vehicle', sails: deps.sails(unit.vehicle) }
          : { kind: unit.kind };
    const refused = groundRefusal(world, ground, shape, unit);
    return refused === null ? { scope: { ground, start, sails: deps.sails, near } } : { refusal: refused };
  };
  /** The edit `edit` makes of `unit` in the scope of its node, or why not in words. */
  const trial = (
    unit: NewOwnedUnit & StartNode,
    leaving: readonly Unit[],
    edit: (scope: OwnedScope) => OwnedChange | null,
  ): OwnedTrial => {
    const scoped = scopeOf(unit, leaving);
    if ('refusal' in scoped) return scoped;
    const change = edit(scoped.scope);
    if (change === null) return { refusal: own.taken };
    return 'refused' in change ? { refusal: changeRefusal(change, unit.kind === 'building') } : change;
  };
  return {
    unitOf(entry, seat) {
      const tribe =
        seat === null ? undefined : deps.scope.script.seats.find((row) => row.seat === seat)?.tribe;
      if (seat === null || tribe === undefined) return { refusal: own.noOwner };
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
    refusalAt(unit, at) {
      const placed = { ...unit, id: PREVIEW_UNIT_ID, ...at };
      const scoped = scopeOf(placed, []);
      if ('refusal' in scoped) return scoped.refusal;
      if (deps.scope.script.units.length >= MAX_LONG_LIST_ENTRIES)
        return changeRefusal({ refused: 'unitsFull' }, false);
      const refused = ownedRefusal(placed, null, scoped.scope);
      return refused === null ? null : changeRefusal(refused, unit.kind === 'building');
    },
    place(unit, at) {
      return trial({ ...unit, ...at }, [], (scope) => placeOwned(deps.scope.script, unit, at, scope));
    },
    restand(unit) {
      const held = deps.scope.script.units.find((each) => each.id === unit.id);
      return trial(unit, held === undefined ? [] : [held], (scope) =>
        restandOwned(deps.scope.script, unit, scope),
      );
    },
    scope: scopeOf,
    refusalText: changeRefusal,
  };
}
