import { MAP_AI_CONDITION_SLOTS, MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import {
  type AreaId,
  type Group,
  GroupId,
  groupIdOf,
  MAX_LONG_LIST_ENTRIES,
  numberedGroup,
  type Place,
  type PointId,
  type SignalId,
  type SquareId,
  slotTakesGroup,
  type TributeId,
} from '@open-northland/map-format';
import { Unstorable, withinCap } from './report.js';
import { isCount, isInt32 } from './values.js';

type GroupKind = Group['kind'];
type Signal = { readonly id: SignalId; readonly slot: number };
type Tribute = { readonly id: TributeId; readonly slot: number };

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
 * number space, one signal and one tribute per slot. A group's id carries its number; the other ids
 * count up in the order of first use. A value the format cannot store throws {@link Unstorable}.
 */
export class ScriptRegistry {
  private readonly places: Place[] = [];
  /** The key of each place, in the order of `places`. */
  private readonly placeKeys: string[] = [];
  private readonly placeIds = new Map<string, string>();
  private readonly groups: Group[] = [];
  /** The index of each group in `groups`, by id. */
  private readonly groupAt = new Map<string, number>();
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

  square(hx: number, hy: number, range: number): SquareId {
    this.node(hx, hy);
    if (!isCount(range)) throw new Unstorable('valueOutOfRange');
    return this.place(`sq:${hx}:${hy}:${range}`, 'square', (n) => ({
      id: `sq${n}` as const,
      kind: 'square',
      hx,
      hy,
      range,
    }));
  }

  /**
   * The group of number `number` that a slot reading `kind` groups names. A slot reading animals
   * takes the buildings group of its number, since the two share their numbers; any other slot that
   * meets a group of another kind throws.
   */
  group(kind: GroupKind, number: number): GroupId {
    const id = groupIdOf(kind, number);
    // A number no group id carries: 0, past nine digits, or the people number `keep` stands for.
    if (!GroupId.safeParse(id).success) throw new Unstorable('valueOutOfRange');
    const known = this.groupOf(id);
    if (known !== undefined) {
      if (!slotTakesGroup(kind, known.kind)) throw new Unstorable('groupOfOtherKind');
      return known.id;
    }
    withinCap(this.groups.length + 1, MAX_LONG_LIST_ENTRIES, 'the groups');
    this.groupAt.set(id, this.groups.length);
    this.groups.push(numberedGroup(kind, number));
    return id;
  }

  /** The kind of the group that holds object number `number`, if any. */
  objectGroupKind(number: number): GroupKind | undefined {
    return this.groupOf(groupIdOf('buildings', number))?.kind;
  }

  /** Replaces group `id` by `change` of it, which keeps its id and kind. */
  amendGroup(id: GroupId, change: (group: Group) => Group): void {
    const at = this.groupAt.get(id);
    const group = at === undefined ? undefined : this.groups[at];
    if (at === undefined || group === undefined) throw new Error(`script lift: no group ${id}`);
    this.groups[at] = change(group);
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

  private groupOf(id: string): Group | undefined {
    const at = this.groupAt.get(id);
    return at === undefined ? undefined : this.groups[at];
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
    for (const group of this.groups.splice(mark.groups)) this.groupAt.delete(group.id);
    for (const slot of [...this.signals.keys()].slice(mark.signals)) this.signals.delete(slot);
    for (const slot of [...this.tributes.keys()].slice(mark.tributes)) this.tributes.delete(slot);
  }
}
