import { MAP_AI_CONDITION_SLOTS, MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import {
  type AreaId,
  type Group,
  type GroupId,
  MAX_LONG_LIST_ENTRIES,
  type Place,
  type PointId,
  type SignalId,
  type SquareId,
  type TributeId,
} from '@open-northland/data/map-format';
import { Unstorable, withinCap } from './report.js';
import { isAmount, isCount, isInt32 } from './values.js';

type GroupKind = Group['kind'];
const GROUP_ID_PREFIX = 'g';
type Signal = { readonly id: SignalId; readonly slot: number };
type Tribute = { readonly id: TributeId; readonly slot: number };

/** The number space a group's number is unique in: buildings and animals share the game's object ids. */
const NUMBER_SPACES = {
  people: 'people',
  vehicles: 'vehicles',
  buildings: 'objects',
  animals: 'objects',
} as const satisfies Record<GroupKind, string>;

/** What the registry holds at one moment, to take a refused row's entries back out. */
interface Mark {
  readonly places: number;
  readonly groups: number;
  readonly signals: number;
  readonly tributes: number;
}

/**
 * The things a script's lines and rows name by id, made as they are first named: one point per
 * distinct node, one area and one square per distinct node and size, one group per number of a
 * number space, one signal and one tribute per slot. Ids count up in the order of first use. A value
 * the format cannot store throws {@link Unstorable}.
 */
export class ScriptRegistry {
  private readonly places: Place[] = [];
  /** The key of each place, in the order of `places`. */
  private readonly placeKeys: string[] = [];
  private readonly placeIds = new Map<string, string>();
  private readonly groups: Group[] = [];
  private readonly groupByNumber = new Map<string, Group>();
  private readonly signals = new Map<number, Signal>();
  private readonly tributes = new Map<number, Tribute>();
  /** How many places of each kind there are, the number the next one's id continues from. */
  private readonly placed = { point: 0, area: 0, square: 0 };

  point(hx: number, hy: number): PointId {
    this.node(hx, hy);
    return this.place(`p:${hx}:${hy}`, 'point', (n) => ({ id: `p${n}` as const, kind: 'point', hx, hy }));
  }

  area(hx: number, hy: number, range: number): AreaId {
    this.node(hx, hy);
    if (!isCount(range)) throw new Unstorable('valueOutOfRange');
    return this.place(`a:${hx}:${hy}:${range}`, 'area', (n) => ({
      id: `a${n}` as const,
      kind: 'area',
      hx,
      hy,
      range,
    }));
  }

  square(hx: number, hy: number, half: number): SquareId {
    this.node(hx, hy);
    if (!isCount(half)) throw new Unstorable('valueOutOfRange');
    return this.place(`sq:${hx}:${hy}:${half}`, 'square', (n) => ({
      id: `sq${n}` as const,
      kind: 'square',
      hx,
      hy,
      half,
    }));
  }

  /**
   * The group of number `number` that a slot reading `kind` groups names. A slot reading animals
   * takes the buildings group of its number, since the two share their numbers; any other slot that
   * meets a group of another kind throws.
   */
  group(kind: GroupKind, number: number): GroupId {
    if (!isAmount(number)) throw new Unstorable('valueOutOfRange');
    const key = `${NUMBER_SPACES[kind]}:${number}`;
    const known = this.groupByNumber.get(key);
    if (known !== undefined) {
      if (known.kind !== kind && !(kind === 'animals' && known.kind === 'buildings'))
        throw new Unstorable('groupOfOtherKind');
      return known.id;
    }
    withinCap(this.groups.length + 1, MAX_LONG_LIST_ENTRIES, 'the groups');
    const group: Group = { id: `${GROUP_ID_PREFIX}${this.groups.length + 1}`, kind, number };
    this.groups.push(group);
    this.groupByNumber.set(key, group);
    return group.id;
  }

  /** The kind of the group that holds object number `number`, if any. */
  objectGroupKind(number: number): GroupKind | undefined {
    return this.groupByNumber.get(`${NUMBER_SPACES.buildings}:${number}`)?.kind;
  }

  /** Replaces group `id` by `change` of it. */
  amendGroup(id: GroupId, change: (group: Group) => Group): void {
    // Group ids count up from `g1` in the order of `groups`.
    const at = Number(id.slice(GROUP_ID_PREFIX.length)) - 1;
    const group = this.groups[at];
    if (group === undefined) throw new Error(`script lift: no group ${id}`);
    const next = change(group);
    this.groups[at] = next;
    this.groupByNumber.set(`${NUMBER_SPACES[next.kind]}:${next.number}`, next);
  }

  signal(slot: number): SignalId {
    if (!Number.isInteger(slot) || slot < 0 || slot >= MAP_AI_CONDITION_SLOTS)
      throw new Unstorable('valueOutOfRange');
    const known = this.signals.get(slot) ?? { id: `sg${slot}`, slot };
    this.signals.set(slot, known);
    return known.id;
  }

  tribute(slot: number): TributeId {
    if (!Number.isInteger(slot) || slot < 0 || slot >= MISSION_TRIBUTE_SLOTS)
      throw new Unstorable('valueOutOfRange');
    const known = this.tributes.get(slot) ?? { id: `tr${slot}`, slot };
    this.tributes.set(slot, known);
    return known.id;
  }

  /**
   * Runs `make`; when it throws {@link Unstorable}, takes out what it registered and throws on, so a
   * row the document does not hold leaves nothing behind.
   */
  attempt<Row>(make: () => Row): Row {
    const mark: Mark = {
      places: this.places.length,
      groups: this.groups.length,
      signals: this.signals.size,
      tributes: this.tributes.size,
    };
    try {
      return make();
    } catch (error) {
      if (error instanceof Unstorable) this.rollBack(mark);
      throw error;
    }
  }

  listed(): {
    readonly places: Place[];
    readonly groups: Group[];
    readonly signals: Signal[];
    readonly tributes: Tribute[];
  } {
    const bySlot = (a: { readonly slot: number }, b: { readonly slot: number }) => a.slot - b.slot;
    return {
      places: [...this.places],
      groups: [...this.groups],
      signals: [...this.signals.values()].sort(bySlot),
      tributes: [...this.tributes.values()].sort(bySlot),
    };
  }

  private node(hx: number, hy: number): void {
    if (!isInt32(hx) || !isInt32(hy)) throw new Unstorable('valueOutOfRange');
  }

  private place<Id extends string>(
    key: string,
    kind: Place['kind'],
    make: (number: number) => Place & { readonly id: Id },
  ): Id {
    const known = this.placeIds.get(key);
    // The key holds the place's kind, so the id found under it is of that kind.
    if (known !== undefined) return known as Id;
    withinCap(this.places.length + 1, MAX_LONG_LIST_ENTRIES, 'the places');
    const place = make(this.placed[kind] + 1);
    this.placed[kind]++;
    this.places.push(place);
    this.placeKeys.push(key);
    this.placeIds.set(key, place.id);
    return place.id;
  }

  private rollBack(mark: Mark): void {
    for (const place of this.places.splice(mark.places)) this.placed[place.kind]--;
    for (const key of this.placeKeys.splice(mark.places)) this.placeIds.delete(key);
    for (const group of this.groups.splice(mark.groups)) {
      this.groupByNumber.delete(`${NUMBER_SPACES[group.kind]}:${group.number}`);
    }
    for (const slot of [...this.signals.keys()].slice(mark.signals)) this.signals.delete(slot);
    for (const slot of [...this.tributes.keys()].slice(mark.tributes)) this.tributes.delete(slot);
  }
}
