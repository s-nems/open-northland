import type { Language } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import { HERD_SIZE } from '@open-northland/editor/objects';
import { seatHoldings } from '@open-northland/editor/players';
import { seatColourName, seatNaming } from '../../../shell/seat-ink.js';
import {
  type CatalogueEntry,
  defaultLevel,
  drawsLevel,
  type LandscapeEntry,
  levelRange,
} from '../catalogue/entries.js';
import type { ObjectsMap } from '../map.js';
import type { PlaceChoice } from '../picker/kind-picker.js';
import type { Taken } from '../place/take.js';
import type { OwnerChoice } from './options.js';

/** The number and the owner the author last chose for each kind, which „Postaw” places it with, for the
 *  session. */
export interface KindSettings {
  /** The number last chosen for `entry`: a landscape kind's level, a herd's size, a shoal's fish. */
  levelOf(entry: CatalogueEntry): number;
  /** The level a click of single placing puts `entry` at: one animal of a herd, the kind's own else. */
  placedLevelOf(entry: CatalogueEntry): number;
  /** Keep `level` for `entry`, within its range. */
  keepLevel(entry: CatalogueEntry, level: number): void;
  /** Whether „Losowo” is chosen for `entry`'s level: each placement draws one. */
  randomLevelOf(entry: CatalogueEntry): boolean;
  /** Choose „Losowo” for `entry`'s level, where it offers it. */
  keepRandomLevel(entry: CatalogueEntry): void;
  /** Whether `choice`, a deposit kind or a set of deposits, is placed as infinite. */
  infiniteOf(choice: PlaceChoice): boolean;
  /** Keep `infinite` for `choice`. */
  setInfinite(choice: PlaceChoice, infinite: boolean): void;
  /** The owner a placement of `entry` takes: a wall's, a unit's, a herd's, none for the other kinds. */
  ownerOf(entry: CatalogueEntry): number | null;
  /** The author chose `owner` for a kind of `thing`: a unit, a herd, else a wall or a gate. */
  setOwner(thing: PlaceChoice['thing'], owner: number | null): void;
  /** The people of the player a unit is placed for. */
  ownerTribe(): string | undefined;
  /** Alt + click took `taken`, which the catalogue lists as `entry`: its level and owner are kept. */
  take(taken: Taken, entry: CatalogueEntry): void;
}

/** Whether `choice` places a mine deposit (rock or ore/clay deposit), singly or as a set. */
export const isDepositChoice = (choice: PlaceChoice): boolean =>
  choice.thing === 'landscape'
    ? choice.level.kind === 'amount'
    : choice.thing === 'assortment' && choice.deposit;
/** Whether `entry` may have an owner: a wall or a gate. */
const ownable = (entry: CatalogueEntry): entry is LandscapeEntry =>
  entry.thing === 'landscape' && entry.kind.ownable;

export function createKindSettings(scope: MapScopeModel): KindSettings {
  /** The owner of a wall or a gate, null for „niczyje”, of a unit, and of a herd, null for wild. */
  let wallOwner: number | null = null;
  let unitOwner: number | null = null;
  let herdOwner: number | null = null;
  // A closed player is not in the match, so a unit or a herd given to one would vanish from the view at once.
  const openSeats = (): number[] =>
    scope.script.seats.flatMap((entry) => (entry.control === 'none' ? [] : [entry.seat]));
  /** The owner a wall or a gate is placed for: the one chosen while the map lists it, else nobody. */
  const wallOwnerNow = (): number | null =>
    scope.script.seats.some((entry) => entry.seat === wallOwner) ? wallOwner : null;
  /** The owner a herd is placed for: the one chosen while the match holds it, else wild. */
  const herdOwnerNow = (): number | null =>
    herdOwner !== null && openSeats().includes(herdOwner) ? herdOwner : null;
  /** The owner a unit is placed for: the one chosen while the map lists it, else the lowest player. */
  const unitOwnerNow = (): number | null => {
    const seats = openSeats();
    return unitOwner !== null && seats.includes(unitOwner)
      ? unitOwner
      : seats.length === 0
        ? null
        : Math.min(...seats);
  };
  const ownerOf = (entry: CatalogueEntry): number | null =>
    entry.thing === 'owned'
      ? unitOwnerNow()
      : entry.thing === 'herd'
        ? herdOwnerNow()
        : ownable(entry)
          ? wallOwnerNow()
          : null;
  const levels = new Map<CatalogueEntry, number>();
  /** The kinds whose level „Losowo” draws. */
  const random = new Set<CatalogueEntry>();
  const infinite = new Map<PlaceChoice, boolean>();
  const levelOf = (entry: CatalogueEntry): number => levels.get(entry) ?? defaultLevel(entry);
  const keepLevel = (entry: CatalogueEntry, level: number): void => {
    const { least, most } = levelRange(entry);
    levels.set(entry, Math.min(most, Math.max(least, level)));
    random.delete(entry);
  };
  const infiniteOf = (choice: PlaceChoice): boolean =>
    isDepositChoice(choice) && infinite.get(choice) === true;
  const setInfinite = (choice: PlaceChoice, on: boolean): void => {
    infinite.set(choice, on);
  };
  return {
    levelOf,
    placedLevelOf: (entry) =>
      entry.thing === 'herd'
        ? HERD_SIZE.least
        : infiniteOf(entry) && entry.thing === 'landscape'
          ? entry.kind.highest
          : levelOf(entry),
    keepLevel,
    randomLevelOf: (entry) => random.has(entry),
    keepRandomLevel(entry) {
      if (drawsLevel(entry)) random.add(entry);
    },
    infiniteOf,
    setInfinite,
    ownerOf,
    setOwner(thing, next) {
      if (thing === 'owned') unitOwner = next;
      else if (thing === 'herd') herdOwner = next;
      else wallOwner = next;
    },
    ownerTribe() {
      const seat = unitOwnerNow();
      return seat === null ? undefined : scope.script.seats.find((row) => row.seat === seat)?.tribe;
    },
    take(taken, entry) {
      if (taken.thing === 'landscape') {
        keepLevel(entry, taken.level);
        setInfinite(entry, taken.infinite === true);
      }
      if (taken.thing === 'shoal') keepLevel(entry, taken.count);
      if (taken.thing === 'landscape' && ownable(entry)) wallOwner = taken.owner;
      if (taken.thing === 'owned' && taken.owner !== null) unitOwner = taken.owner;
      if (taken.thing === 'herd') herdOwner = taken.owner;
    },
  };
}

/** The players a wall or a unit may belong to, by script number: the authored name, or the lobby
 *  colour; and whether an open player has nothing to start with, no unit. */
export function ownerChoices(
  scope: MapScopeModel,
  language: Language,
  map: Pick<ObjectsMap, 'ownerColour'>,
): readonly OwnerChoice[] {
  const { script, texts } = scope;
  const holdings = seatHoldings(script.units);
  return [...script.seats]
    .sort((a, b) => a.seat - b.seat)
    .map((seat) => ({
      seat: seat.seat,
      colour: map.ownerColour(seat.seat),
      name: seatNaming({ script, texts, language }, seat.seat)?.name ?? seatColourName(seat.color),
      closed: seat.control === 'none',
      withoutStart: seat.control !== 'none' && !holdings.has(seat.seat),
    }));
}
