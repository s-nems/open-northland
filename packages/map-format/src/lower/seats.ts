import { KEEP_GROUP_NUMBER, MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import { idNumber } from '../ids.js';
import {
  type Counter,
  type Group,
  groupIdOf,
  type Place,
  type Rule,
  type ScriptDocument,
  type SharedCounter,
} from '../script/document.js';
import { isPointOrArea, movedPlaces } from '../script/places.js';
import { ownerSeats } from '../script/seats.js';
import type { LineScope } from './lines.js';
import { byId, ScriptNotLowered } from './refusal.js';

/** One rule the game runs: a rule of the document, for `seat` where it runs for each seat. */
export interface RunRule {
  readonly rule: Rule;
  readonly seat: number | null;
}

/** A counter the game holds, in the order it numbers them. */
type RunCounter = Pick<Counter | SharedCounter, 'id' | 'start' | 'option'>;

/** What a script's lines name once every thing each seat has one of stands once per seat. */
export interface SeatScopes {
  /** The rules in run order: a rule for each seat once per seat, in the order of its seats. */
  readonly run: readonly RunRule[];
  /** The counters as the game numbers them: the shared ones, then the script's own, one each seat
   *  has one of once per seat. */
  readonly counters: readonly RunCounter[];
  /** Every group the game numbers, each with the place of the document's group it is one of. */
  readonly groups: readonly { readonly group: Group; readonly at: number }[];
  /** What the lines of a rule run for `seat` name, of a rule or a plan of no seat with null. */
  scopeOf(seat: number | null): LineScope;
  /** The group `id` of a unit of `seat`: of a group each seat has one of, its owner's. */
  unitGroup(id: string, seat: number | string, where: string): Group;
}

/** What {@link seatScopes} reads beside the document: the names lowering joins and the map's other
 *  documents. */
type Surroundings = Pick<
  LineScope,
  | 'subMaps'
  | 'recordings'
  | 'films'
  | 'building'
  | 'isMonster'
  | 'figure'
  | 'identity'
  | 'professionJob'
  | 'seatTribe'
>;

/** Each thing a seat has one of, by its id and then by its seat. */
type Owned<Entry> = Map<string, Map<number, Entry>>;

/** The numbers above every one of `taken`, ascending, without the one a count's `keep` lowers to. */
function* freeGroupNumbers(taken: ReadonlySet<number>): Generator<number> {
  for (let number = Math.max(0, ...taken) + 1; ; number++) if (number !== KEEP_GROUP_NUMBER) yield number;
}

/** The first seat's group is the document's own; each other seat's takes a number no group of
 *  its kind holds. */
function ownedGroups(groups: readonly Group[], seats: readonly number[]): Owned<Group> {
  const owned: Owned<Group> = new Map();
  const free = new Map<Group['kind'], Generator<number>>();
  for (const group of groups) {
    if (group.perSeat !== true) continue;
    let numbers = free.get(group.kind);
    if (numbers === undefined) {
      const taken = groups.filter((each) => each.kind === group.kind).map((each) => idNumber(each.id));
      numbers = freeGroupNumbers(new Set(taken));
      free.set(group.kind, numbers);
    }
    const copies = new Map<number, Group>();
    for (const [at, seat] of seats.entries()) {
      const id = at === 0 ? group.id : groupIdOf(group.kind, numbers.next().value);
      copies.set(seat, { ...group, id } as Group);
    }
    owned.set(group.id, copies);
  }
  return owned;
}

/** The first seat's tribute holds the document's slot; each other seat's the lowest slot no
 *  tribute holds. */
function ownedTributes(
  tributes: ScriptDocument['tributes'],
  seats: readonly number[],
): Owned<{ readonly id: string }> {
  const owned: Owned<{ readonly id: string }> = new Map();
  const taken = new Set(tributes.map(({ id }) => idNumber(id)));
  let slot = 0;
  for (const [index, tribute] of tributes.entries()) {
    if (tribute.perSeat !== true) continue;
    const copies = new Map<number, { readonly id: string }>();
    for (const [at, seat] of seats.entries()) {
      if (at > 0) {
        while (taken.has(slot)) slot++;
        if (slot >= MISSION_TRIBUTE_SLOTS) throw new ScriptNotLowered('noFreeSlot', `tributes.${index}`);
        taken.add(slot);
      }
      copies.set(seat, { id: at === 0 ? tribute.id : `tr${slot}` });
    }
    owned.set(tribute.id, copies);
  }
  return owned;
}

/**
 * The scopes the lines of `document` lower in. A counter, group, place or tribute each seat has one
 * of stands once for every seat of {@link ownerSeats}, a rule for each seat once for each of its
 * seats. A rule run for a seat names that seat's things by the document's ids and, of a rule for
 * each seat, the one run for it; a rule or a plan of no seat names none of the things, and of
 * such a rule every one. Throws `ScriptNotLowered` for a repeated id and for more tributes than the
 * game has slots.
 */
export function seatScopes(
  document: ScriptDocument,
  shared: readonly SharedCounter[],
  surroundings: Surroundings,
): SeatScopes {
  const seats = ownerSeats(document);
  const rules = document.folders.flatMap((folder) => folder.rules);
  byId(rules, 'rules');
  const run = rules.flatMap((rule): RunRule[] =>
    rule.seats === undefined ? [{ rule, seat: null }] : rule.seats.map((seat) => ({ rule, seat })),
  );
  const plainRules = new Map<string, number>();
  const ruleCopies = new Map<string, number[]>();
  const ownedRules: Owned<number> = new Map();
  for (const [index, { rule, seat }] of run.entries()) {
    if (seat === null) {
      plainRules.set(rule.id, index);
      continue;
    }
    ruleCopies.set(rule.id, [...(ruleCopies.get(rule.id) ?? []), index]);
    ownedRules.set(rule.id, (ownedRules.get(rule.id) ?? new Map()).set(seat, index));
  }

  const groups = byId(document.groups, 'groups');
  const ownedGroup = ownedGroups(document.groups, seats);
  const tributes = byId(document.tributes, 'tributes');
  const ownedTribute = ownedTributes(document.tributes, seats);

  // A button is one for every seat: each seat holds it on its own in the game.
  const buttons = new Map(
    [...byId(document.buttons ?? [], 'buttons').keys()].map((id, index) => [id, index]),
  );
  const questions = new Map(
    [...byId(document.questions ?? [], 'questions').keys()].map((id, index) => [id, index]),
  );

  const own = document.counters ?? [];
  const counters: RunCounter[] = [...shared];
  const plainCounters = new Map<string, number>(shared.map(({ id }, index) => [id, index]));
  const ownedCounter: Owned<number> = new Map();
  byId([...shared, ...own], 'counters');
  for (const counter of own) {
    if (counter.perSeat !== true) {
      plainCounters.set(counter.id, counters.push(counter) - 1);
      continue;
    }
    ownedCounter.set(counter.id, new Map(seats.map((seat) => [seat, counters.push(counter) - 1])));
  }

  const places = byId(document.places, 'places');
  const moved = movedPlaces(document);
  const ownedPlace: Owned<Place> = new Map();
  const plainMoved = new Map<string, number>();
  const ownedMoved: Owned<number> = new Map();
  let extraPlace = document.places.length;
  for (const [index, place] of document.places.entries()) {
    if (!isPointOrArea(place) || place.perSeat !== true) {
      if (moved.has(place.id)) plainMoved.set(place.id, index);
      continue;
    }
    const nodes = new Map((place.seatNodes ?? []).map(({ seat, hx, hy }) => [seat, { hx, hy }]));
    ownedPlace.set(place.id, new Map(seats.map((seat) => [seat, { ...place, ...nodes.get(seat) }])));
    // The first seat's place is moved under the document's own number, as its group is numbered.
    if (moved.has(place.id))
      ownedMoved.set(place.id, new Map(seats.map((seat, at) => [seat, at === 0 ? index : extraPlace++])));
  }

  /** `plain` without the things each seat has one of, or with those of `seat`. */
  const scoped = <Entry>(
    plain: ReadonlyMap<string, Entry>,
    owned: Owned<Entry>,
    seat: number | null,
  ): Map<string, Entry> => {
    const entries = new Map(plain);
    for (const [id, copies] of owned) {
      const copy = seat === null ? undefined : copies.get(seat);
      if (copy === undefined) entries.delete(id);
      else entries.set(id, copy);
    }
    return entries;
  };
  const scopes = new Map<number | null, LineScope>();
  const scopeOf = (asked: number | null): LineScope => {
    const seat = asked !== null && seats.includes(asked) ? asked : null;
    const held = scopes.get(seat);
    if (held !== undefined) return held;
    const scope: LineScope = {
      ...surroundings,
      ...(seat === null ? {} : { seat }),
      places: scoped(places, ownedPlace, seat),
      movedPlaces: scoped(plainMoved, ownedMoved, seat),
      groups: scoped(groups, ownedGroup, seat),
      rules: scoped(plainRules, ownedRules, seat),
      ruleCopies,
      counters: scoped(plainCounters, ownedCounter, seat),
      signals: byId(document.signals, 'signals'),
      tributes: scoped(tributes, ownedTribute, seat),
      buttons,
      questions,
    };
    scopes.set(seat, scope);
    return scope;
  };

  return {
    run,
    counters,
    groups: document.groups.flatMap((group, at) =>
      [...(ownedGroup.get(group.id)?.values() ?? [group])].map((each) => ({ group: each, at })),
    ),
    scopeOf,
    unitGroup: (id, seat, where) => {
      const group = (typeof seat === 'number' ? scopeOf(seat) : scopeOf(null)).groups.get(id);
      if (group === undefined) throw new ScriptNotLowered('danglingReference', `${where} (${id})`);
      return group;
    },
  };
}
