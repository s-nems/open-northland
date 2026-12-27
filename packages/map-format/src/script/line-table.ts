import {
  MISSION_PARAMS,
  type MissionParamKind,
  type NameOf,
  type OpcodeRow,
  type ParamsOf,
  type RowOf,
} from '@open-northland/data';
import { z } from 'zod';
import {
  type AddedField,
  type FieldSpec,
  KIND_FIELDS,
  type OwnField,
  PAIR_FIELDS,
  type ParamKinds,
  type PickRule,
  type PickSpec,
  type SharedKind,
  type UnreadSpec,
} from './line-fields.js';
import {
  type GroupKind,
  LINE_TARGETS,
  LINE_VALUES,
  type LineValue,
  PLACE_UNIONS,
  type PlaceValue,
  type StoredValue,
  untaggedKind,
} from './line-values.js';
import { GROUP_KINDS } from './numbers.js';

/** One stored field of a typed line. */
export interface LineField {
  readonly name: string;
  readonly value: LineValue;
  /** The parameters of the line the game runs that it stands for: one, or two merged; none for a
   *  field that only picks the opcode. Several fields may stand for one parameter together. */
  readonly into: readonly string[];
  /** What the field reads as when the line leaves it out; a field with neither this nor `optional` is
   *  always stored. */
  readonly default?: unknown;
  /** The kinds of group a field of several kinds takes, in the order its picks read them. */
  readonly groups?: readonly GroupKind[];
  /** The line may leave the field out, which then holds nothing; such a field is never null. */
  readonly optional?: true;
  /** A field of ours on a kind of the original's, which an original line never holds: one imported from
   *  it reads as the default. */
  readonly added?: true;
}

/** An opcode a kind runs as, or is imported from. */
export interface LinePick<Opcode extends string = string> {
  readonly opcode: Opcode;
  /** The kind's fields the opcode reads, under its parameters; a field of several kinds of group holds
   *  the one kind the opcode reads. */
  readonly fields: readonly LineField[];
  /** What the kind's other fields hold for the opcode to run, and hold once a line of it is imported. */
  readonly values: Readonly<Record<string, unknown>>;
  /** The kind of group each field of several kinds names for the opcode to run. */
  readonly groupKinds: Readonly<Record<string, GroupKind>>;
  /** The kind of place each field of several kinds names for the opcode to run. */
  readonly placeKinds: Readonly<Record<string, PlaceValue>>;
  /** The stored fields the opcode does not read, which a line it runs leaves out. */
  readonly ignores?: readonly string[];
  /** The rings the opcode falls short of its range by: its one area field stores the circle it acts
   *  on, and the range it runs with is that many hexes larger. */
  readonly ringsShort?: number;
  /** The parameters the game does not read, which no field stores, with what a line lowers each as. */
  readonly unreadParams?: Readonly<Record<string, unknown>>;
}

/** The stored fields of each kind of one list, the opcodes each kind runs as, the kind every opcode is
 *  stored as, and the pick a line of each opcode is imported as. */
export interface LineTable<Name extends string, Opcode extends string> {
  readonly fields: Readonly<Record<Name, readonly LineField[]>>;
  /** In the order {@link linePick} tries them. */
  readonly picks: Readonly<Record<Name, readonly LinePick<Opcode>[]>>;
  readonly kinds: Readonly<Record<Opcode, Name>>;
  readonly imports: Readonly<Record<Opcode, LinePick<Opcode>>>;
}

/** What {@link lineTable} builds a table from besides the original's rows. */
export interface LineTableParts {
  /** By opcode name, then by parameter kind or `first+second` pair; a list stores the parameter as
   *  several fields. */
  readonly overrides: {
    readonly [op: string]:
      | { readonly [slot: string]: FieldSpec | UnreadSpec | readonly FieldSpec[] | undefined }
      | undefined;
  };
  /** The kind each opcode is stored as; an opcode without one keeps its name. */
  readonly names: { readonly [op: string]: string | undefined };
  readonly own: { readonly [name: string]: readonly OwnField[] };
  readonly added: { readonly [name: string]: readonly AddedField[] | undefined };
  readonly picks: { readonly [name: string]: PickSpec | undefined };
  /** The kinds that run another kind's opcode ({@link SharedKind}), by kind. */
  readonly shared?: { readonly [name: string]: SharedKind | undefined };
}

/** A spec as the stored field standing for the parameters `into`. */
function specField({ field, value, ...rest }: FieldSpec, into: readonly string[]): LineField {
  return {
    name: field,
    value,
    into,
    ...('default' in rest ? { default: rest.default } : {}),
    ...(rest.optional === true ? { optional: true } : {}),
  };
}

const ownField = ({ into, groups, ...spec }: OwnField): LineField => ({
  ...specField(spec, typeof into === 'string' ? [into] : [...into]),
  ...(groups === undefined ? {} : { groups }),
});

/** The fields an opcode's row stores, and the parameters it does not read with what each lowers as. */
interface RowFields {
  readonly fields: readonly LineField[];
  readonly unread: Readonly<Record<string, unknown>>;
}

/**
 * The fields of the opcode `op` of parameters `params` in their order: a pair the opcode's overrides
 * `own` name, or {@link PAIR_FIELDS} for an opcode that does not override the pair's first parameter,
 * becomes one field, every other parameter takes its override, one field or several, or its kind's
 * field; an override the game does not read stores none. Throws when a paired parameter stands alone
 * or a second seat or a house's name has no role.
 */
function rowFields(
  op: string,
  params: readonly string[],
  own: { readonly [slot: string]: FieldSpec | UnreadSpec | readonly FieldSpec[] | undefined },
): RowFields {
  const pairs: Readonly<Record<string, FieldSpec | undefined>> = PAIR_FIELDS;
  const kinds: Readonly<Record<string, FieldSpec | undefined>> = KIND_FIELDS;
  const names: Readonly<Record<string, { readonly field: string } | undefined>> = MISSION_PARAMS;
  const fields: LineField[] = [];
  const unread: Record<string, unknown> = {};
  for (let at = 0; at < params.length; ) {
    const kind = params[at];
    const next = params[at + 1];
    if (kind === undefined) break;
    const pair = next === undefined ? undefined : `${kind}+${next}`;
    const shared = own[kind] === undefined && pair !== undefined ? pairs[pair] : undefined;
    const paired = pair === undefined ? undefined : (own[pair] ?? shared);
    const spec = paired ?? own[kind] ?? kinds[kind];
    if (spec === undefined) throw new Error(`${op}: ${kind} stands without its pair or its role`);
    const taken = paired === undefined || next === undefined ? [kind] : [kind, next];
    const into = taken.map((each) => names[each]?.field ?? each);
    if ('lowered' in spec) for (const param of into) unread[param] = spec.lowered;
    else fields.push(...('field' in spec ? [spec] : spec).map((each) => specField(each, into)));
    at += taken.length;
  }
  return { fields, unread };
}

/** The named group a line that gives a group writes for none. */
const NO_GROUP = 'none';

/** The kind of group a field of `value` names, for a value of one kind. */
function groupKindOf(value: LineValue): GroupKind | undefined {
  return GROUP_KINDS.find((kind) => LINE_TARGETS[value] === kind);
}

const holds = (value: LineValue, held: unknown): boolean => LINE_VALUES[value].safeParse(held).success;

/**
 * `field` of the stored opcode as its kind stores it: a field the picks `read` as groups of several
 * kinds becomes a `group` of each. Throws for one read as no group, or written as several kinds.
 */
function storedField(kind: string, field: LineField, read: readonly (readonly LineField[])[]): LineField {
  const values = read.flatMap((list) =>
    list.filter((each) => each.name === field.name).map((each) => each.value),
  );
  const kinds = [...new Set(values.map(groupKindOf))];
  if (kinds.length <= 1) return field;
  const groups = kinds.filter((each) => each !== undefined);
  if (groups.length < kinds.length || values.some((value) => holds(value, NO_GROUP)))
    throw new Error(`${kind}: ${field.name} is read as no one kind of group`);
  return { ...field, value: 'group', groups };
}

/** Whether the kind of the group `field` holds picks the opcode a line runs; a `namedGroup` is read of any
 *  kind by one. */
export const picksByKind = (field: LineField): boolean => field.value === 'group';

/** The kinds of place a field of `value` holds where it holds several, else undefined. */
function placeUnion(value: LineValue): readonly PlaceValue[] | undefined {
  const unions: Readonly<Partial<Record<LineValue, readonly PlaceValue[]>>> = PLACE_UNIONS;
  return unions[value];
}

/** The kind of place `held` names among `kinds`, by the form of its id; undefined for no such place. */
function placeKindOf(kinds: readonly PlaceValue[], held: unknown): PlaceValue | undefined {
  return kinds.find((kind) => holds(kind, held));
}

/** One pick of a kind before it is checked against what the kind stores. */
interface DraftPick extends PickRule {
  /** The fields of the opcode, a swap's under each other's names. */
  readonly read: readonly LineField[];
}

/**
 * The pick `draft` of kind `kind`, whose stored fields are `stored` and whose added fields every pick
 * that does not ignore them reads too. Throws for a field the kind does not store or stores as another
 * value, a field it neither reads nor gives a value it holds, a field of several kinds of group it does
 * not read, and a ring short of no single area.
 */
function pickOf(
  kind: string,
  { opcode, read, values = {}, ringsShort, ignores = [], places = {} }: DraftPick,
  stored: readonly LineField[],
  added: readonly LineField[],
): LinePick {
  const fields = [...read, ...added.filter((field) => !ignores.includes(field.name))];
  const groupKinds: Record<string, GroupKind> = {};
  const placeKinds: Record<string, PlaceValue> = {};
  for (const field of read) {
    const own = stored.find((each) => each.name === field.name);
    if (own === undefined)
      throw new Error(`${kind}: ${opcode} reads ${field.name}, which the kind does not store`);
    const reads = groupKindOf(field.value);
    if (!picksByKind(own)) {
      const place = placeUnion(own.value)?.find((each) => each === field.value);
      if (place !== undefined) placeKinds[field.name] = place;
      else if (own.value !== field.value)
        throw new Error(`${kind}: ${opcode} reads ${field.name} as ${field.value}, stored as ${own.value}`);
    } else if (reads === undefined || own.groups?.includes(reads) !== true) {
      throw new Error(`${kind}: ${opcode} reads ${field.name} as no kind of group it stores`);
    } else groupKinds[field.name] = reads;
  }
  for (const [name, place] of Object.entries(places)) {
    const own = stored.find((each) => each.name === name);
    if (own === undefined || name in placeKinds || placeUnion(own.value)?.includes(place) !== true)
      throw new Error(`${kind}: ${opcode} runs for ${name} of a kind of place the field does not hold`);
    placeKinds[name] = place;
  }
  for (const name of ignores) {
    const own = stored.find((each) => each.name === name);
    if (own === undefined || !('default' in own) || fields.some((field) => field.name === name))
      throw new Error(`${kind}: ${opcode} ignores ${name}, no unread field with a default`);
  }
  const unread = stored.filter(
    (own) => !ignores.includes(own.name) && !fields.some((field) => field.name === own.name),
  );
  const given = Object.keys(values);
  if (given.length !== unread.length || unread.some((own) => !given.includes(own.name)))
    throw new Error(
      `${kind}: ${opcode} gives a value to ${unread.map((own) => own.name).join(', ') || 'no field'}`,
    );
  for (const own of unread) {
    if (picksByKind(own)) throw new Error(`${kind}: ${opcode} reads no ${own.name}, which picks by kind`);
    if (!holds(own.value, values[own.name]))
      throw new Error(`${kind}: ${opcode} gives ${own.name} no value it holds`);
  }
  if (ringsShort !== undefined) {
    const areas = read.filter((field) => field.value === 'area').length;
    if (!Number.isInteger(ringsShort) || ringsShort < 1 || areas !== 1)
      throw new Error(`${kind}: ${opcode} falls short of the range of no one area`);
  }
  return {
    opcode,
    fields,
    values,
    groupKinds,
    placeKinds,
    ...(ignores.length === 0 ? {} : { ignores }),
    ...(ringsShort === undefined ? {} : { ringsShort }),
  };
}

/** A value no pick names, standing for every value of a field outside the ones picks name. */
const OTHER = Symbol('another value');

/** The values a field that picks may hold, as far as picks tell them apart: every value of a flag or a
 *  closed list, else those `given` and {@link OTHER}. */
function pickedDomain(field: LineField, given: readonly unknown[]): readonly unknown[] {
  const schema = LINE_VALUES[field.value];
  if (schema instanceof z.ZodBoolean) return [true, false];
  if (schema instanceof z.ZodEnum) return schema.options;
  return [...given.filter((value, at) => given.findIndex((each) => sameValue(each, value)) === at), OTHER];
}

/** Whether `pick` runs a line holding `line` in the fields that tell picks apart. */
function picksLine(pick: LinePick, line: Readonly<Record<string, unknown>>): boolean {
  return (
    Object.entries(pick.values).every(([name, value]) => sameValue(line[name], value)) &&
    Object.entries(pick.groupKinds).every(([name, kind]) => line[name] === kind) &&
    Object.entries(pick.placeKinds).every(([name, kind]) => line[name] === kind)
  );
}

/**
 * Throws unless the picks of `kind` run every line: for each value the fields that pick may hold and
 * each kind of group its fields of several kinds may name, some pick takes the line, so a field
 * checked on its own is checked whole; and unless every pick is the first to take some line.
 */
function checkPicks(kind: string, stored: readonly LineField[], picks: readonly LinePick[]): void {
  const told = stored.filter((field) => picks.some((pick) => field.name in pick.values));
  const axes: [string, readonly unknown[]][] = [
    ...told.map((field): [string, readonly unknown[]] => [
      field.name,
      pickedDomain(
        field,
        picks.flatMap((pick) => (field.name in pick.values ? [pick.values[field.name]] : [])),
      ),
    ]),
    ...stored.flatMap((field): [string, readonly unknown[]][] =>
      picksByKind(field) && field.groups !== undefined ? [[field.name, field.groups]] : [],
    ),
    ...stored.flatMap((field): [string, readonly unknown[]][] => {
      const places = placeUnion(field.value);
      const told = picks.some((pick) => field.name in pick.placeKinds);
      return places !== undefined && told ? [[field.name, places]] : [];
    }),
  ];
  let lines: Readonly<Record<string, unknown>>[] = [{}];
  for (const [name, domain] of axes)
    lines = lines.flatMap((line) => domain.map((value) => ({ ...line, [name]: value })));
  const said = (line: Readonly<Record<string, unknown>>): string =>
    Object.entries(line)
      .map(([name, value]) => `${name} ${value === OTHER ? 'another value' : JSON.stringify(value)}`)
      .join(', ');
  const taking = new Set<LinePick>();
  for (const line of lines) {
    const pick = picks.find((each) => picksLine(each, line));
    if (pick === undefined) throw new Error(`${kind}: no opcode runs a line of ${said(line)}`);
    taking.add(pick);
  }
  for (const pick of picks) if (!taking.has(pick)) throw new Error(`${kind}: ${pick.opcode} is never picked`);
}

/**
 * The stored fields, picks and imports of kind `kind` of opcodes `ops` in table order, of fields
 * `fieldsOf`, picked as `spec` says. Throws for a kind of several opcodes without a spec, an opcode
 * of the spec that is not the kind's or no pick or alias of it, and wherever {@link pickOf} or
 * {@link checkPicks} throws.
 */
function kindTable(
  kind: string,
  ops: readonly string[],
  fieldsOf: (op: string) => readonly LineField[],
  given: PickSpec | undefined,
  added: readonly LineField[],
) {
  const [only] = ops;
  if (given === undefined && (only === undefined || ops.length > 1))
    throw new Error(`${kind}: ${ops.join(', ')} are one kind, which names the opcode it stores`);
  const spec: PickSpec = given ?? { stores: only ?? kind };
  const own = (op: string): readonly LineField[] => {
    if (!ops.includes(op)) throw new Error(`${kind}: ${op} is no opcode of the kind`);
    return fieldsOf(op);
  };
  const aliases = spec.aliases ?? [];
  const rules = spec.picks ?? ops.filter((op) => !aliases.includes(op)).map((opcode) => ({ opcode }));
  const drafts: DraftPick[] = [
    ...rules.map((rule) => ({ ...rule, read: own(rule.opcode) })),
    ...(spec.swaps ?? []).map(({ opcode, fields: [a, b] }) => {
      const read = own(opcode);
      if (!read.some((field) => field.name === a) || !read.some((field) => field.name === b))
        throw new Error(`${kind}: ${opcode} has no ${a} and ${b} to swap`);
      return {
        opcode,
        read: read.map((field) => ({
          ...field,
          name: field.name === a ? b : field.name === b ? a : field.name,
        })),
      };
    }),
  ];
  const stored = [
    ...own(spec.stores).map((field) =>
      storedField(
        kind,
        field,
        drafts.map((draft) => draft.read),
      ),
    ),
    ...(spec.fields ?? []).map(({ field, value }): LineField => ({ name: field, value, into: [] })),
    ...added,
  ];
  for (const [at, field] of stored.entries()) {
    if (stored.findIndex((other) => other.name === field.name) !== at)
      throw new Error(`${kind}: two parameters store as ${field.name}`);
  }
  const picks = drafts.map((draft) => pickOf(kind, draft, stored, added));
  checkPicks(kind, stored, picks);
  const swapped = picks.slice(rules.length);
  const imports = new Map<string, LinePick>();
  for (const op of ops) {
    const lowered = picks.find((pick) => pick.opcode === op && !swapped.includes(pick));
    if ((lowered === undefined) === !aliases.includes(op))
      throw new Error(`${kind}: ${op} is not exactly one of a pick and an alias`);
    imports.set(op, lowered ?? pickOf(kind, { opcode: op, read: own(op) }, stored, added));
  }
  return { stored, picks, imports };
}

/**
 * The table of every kind: each opcode's fields are those of the original's `rows` in parameter order
 * ({@link rowFields}) or of a kind of our own; opcodes `parts.names` names as one kind are that kind,
 * picked as `parts.picks` says ({@link PickSpec}). A kind stores its stored opcode's fields, a field
 * several kinds of group are read in as a group of each, then the fields that only pick, then the
 * fields added to it. Throws when an opcode is named twice, two fields of one kind share a name, or
 * the picks of a kind do not run each line by exactly one opcode ({@link kindTable}).
 */
export function lineTable<Name extends string, Opcode extends string>(
  rows: readonly OpcodeRow[],
  parts: LineTableParts,
): LineTable<Name, Opcode> {
  const opcodeFields = new Map<string, readonly LineField[]>();
  const unreadOf = new Map<string, Readonly<Record<string, unknown>>>();
  const define = (op: string, list: readonly LineField[]): void => {
    if (opcodeFields.has(op)) throw new Error(`two opcodes are named ${op}`);
    opcodeFields.set(op, list);
  };
  for (const [op, ...params] of rows) {
    const { fields: list, unread } = rowFields(op, params, parts.overrides[op] ?? {});
    define(op, list);
    if (Object.keys(unread).length > 0) unreadOf.set(op, unread);
  }
  for (const [op, list] of Object.entries(parts.own)) define(op, list.map(ownField));
  const withUnread = (pick: LinePick): LinePick => {
    const unread = unreadOf.get(pick.opcode);
    return unread === undefined ? pick : { ...pick, unreadParams: unread };
  };
  const byKind = new Map<string, string[]>();
  for (const op of opcodeFields.keys()) {
    const name = parts.names[op] ?? op;
    byKind.set(name, [...(byKind.get(name) ?? []), op]);
  }
  const fields: Record<string, readonly LineField[]> = {};
  const picks: Record<string, readonly LinePick[]> = {};
  const kinds: Record<string, string> = {};
  const imports: Record<string, LinePick> = {};
  for (const [name, ops] of byKind) {
    const added = (parts.added[name] ?? []).map((spec): LineField => ({ ...ownField(spec), added: true }));
    const built = kindTable(name, ops, (op) => opcodeFields.get(op) ?? [], parts.picks[name], added);
    fields[name] = built.stored;
    picks[name] = built.picks.map(withUnread);
    for (const [op, pick] of built.imports) {
      kinds[op] = name;
      imports[op] = withUnread(pick);
    }
  }
  for (const [name, shared] of Object.entries(parts.shared ?? {})) {
    if (shared === undefined) continue;
    const params = (opcodeFields.get(shared.runs) ?? []).flatMap((field) => field.into);
    const own = shared.fields.map(ownField);
    const written = own.flatMap((field) => field.into);
    if (name in fields) throw new Error(`${name}: a kind of an opcode already has the name`);
    if (params.length !== written.length || !params.every((param) => written.includes(param)))
      throw new Error(`${name}: its fields are not the parameters of ${shared.runs}`);
    fields[name] = own;
    picks[name] = [{ opcode: shared.runs, fields: own, values: {}, groupKinds: {}, placeKinds: {} }];
  }
  // Every opcode of the rows and of our own wrote the entries of its name.
  return { fields, picks, kinds, imports } as unknown as LineTable<Name, Opcode>;
}

/**
 * The pick a line runs as: the first of `picks` whose values it holds and whose groups `kindOf` finds
 * of the kinds it reads, an untagged form reading as its kind. Undefined for a line none runs: an unfilled field
 * that picks, or a group of a kind no pick reads or that names nothing.
 */
export function linePick<Pick extends LinePick>(
  picks: readonly Pick[],
  line: Readonly<Record<string, unknown>>,
  kindOf: (id: string) => GroupKind | undefined,
): Pick | undefined {
  const kinds = (name: string): GroupKind | undefined => {
    const value = line[name];
    const untagged = untaggedKind(value);
    if (untagged !== undefined) return untagged;
    return typeof value === 'string' ? kindOf(value) : undefined;
  };
  return picks.find(
    (pick) =>
      Object.entries(pick.values).every(([name, value]) => sameValue(line[name] ?? null, value)) &&
      Object.keys(pick.groupKinds).every((name) => kinds(name) === pick.groupKinds[name]) &&
      readsPlaces(pick, line),
  );
}

/** Whether `line` names, in each field of several kinds of place, the kind `pick` reads it as. */
export function readsPlaces(pick: LinePick, line: Readonly<Record<string, unknown>>): boolean {
  return Object.entries(pick.placeKinds).every(
    ([name, kind]) => placeKindOf(Object.values(PLACE_UNIONS).flat(), line[name]) === kind,
  );
}

type OpcodeRows = readonly OpcodeRow[];
/** What the types of a table are read from: the parts {@link lineTable} builds it from. */
interface LineTypeParts {
  readonly overrides: object;
  readonly names: object;
  readonly added: object;
  readonly picks: object;
}

type KindName<N, Parts extends LineTypeParts> = N extends keyof Parts['names'] ? Parts['names'][N] : N;
type OverridesOf<Op, Parts extends LineTypeParts> = Op extends keyof Parts['overrides']
  ? Parts['overrides'][Op]
  : object;
type KindSpec<Own, K extends MissionParamKind> = K extends keyof Own
  ? Own[K]
  : K extends keyof typeof KIND_FIELDS
    ? (typeof KIND_FIELDS)[K]
    : never;

/** A parameter's specs as a list: one spec, or the several an override stores it as. */
type Listed<Spec> = Spec extends readonly unknown[] ? Spec : [Spec];

/** The field specs of parameters `P` under overrides `Own`, as {@link rowFields} builds them. */
type Specs<Own, P extends ParamKinds> = P extends readonly [
  infer A extends MissionParamKind,
  infer B extends MissionParamKind,
  ...infer Rest extends ParamKinds,
]
  ? `${A}+${B}` extends keyof Own
    ? [...Listed<Own[`${A}+${B}`]>, ...Specs<Own, Rest>]
    : A extends keyof Own
      ? [...Listed<KindSpec<Own, A>>, ...Specs<Own, readonly [B, ...Rest]>]
      : `${A}+${B}` extends keyof typeof PAIR_FIELDS
        ? [(typeof PAIR_FIELDS)[`${A}+${B}`], ...Specs<Own, Rest>]
        : [...Listed<KindSpec<Own, A>>, ...Specs<Own, readonly [B, ...Rest]>]
  : P extends readonly [infer A extends MissionParamKind]
    ? [...Listed<KindSpec<Own, A>>]
    : [];

type StoredOf<Spec> = Spec extends FieldSpec ? StoredValue<Spec['value']> : never;
type Defaulted = { readonly default: unknown };
type LeftOut = { readonly optional: true };
/** The always stored fields of specs `S`, each null while unfilled, the ones with a default, which a
 *  line may leave out, and the optional ones, which hold a value or are absent. */
type FieldValues<S extends readonly unknown[]> = {
  readonly [Spec in S[number] as Spec extends Defaulted | LeftOut
    ? never
    : Spec extends FieldSpec
      ? Spec['field']
      : never]: StoredOf<Spec> | null;
} & {
  readonly [Spec in S[number] as Spec extends Defaulted & FieldSpec
    ? Spec['field']
    : never]?: StoredOf<Spec> | null;
} & {
  readonly [Spec in S[number] as Spec extends LeftOut & FieldSpec ? Spec['field'] : never]?: StoredOf<Spec>;
};
type ListOf<Table, K> = K extends keyof Table ? (Table[K] extends readonly unknown[] ? Table[K] : []) : [];
type AddedTo<K, Parts extends LineTypeParts> = FieldValues<ListOf<Parts['added'], K>>;
type PickOf<K, Parts extends LineTypeParts> = K extends keyof Parts['picks'] ? Parts['picks'][K] : never;
/** The fields kind `K` stores that only pick its opcode. */
type PickedTo<K, Parts extends LineTypeParts> = FieldValues<
  PickOf<K, Parts> extends { readonly fields: infer F extends readonly unknown[] } ? F : []
>;
type Secondary<N, Spec> = [Spec] extends [never] ? never : Spec extends { readonly stores: N } ? never : N;
/** The opcodes of `R` whose kind stores another opcode's fields. */
type NotStored<R extends OpcodeRows, Parts extends LineTypeParts> = {
  [N in NameOf<R>]: Secondary<N, PickOf<KindName<N, Parts>, Parts>>;
}[NameOf<R>];
type Flat<T> = { [K in keyof T]: T[K] };
type TypedLine<K, Specs extends readonly unknown[], Parts extends LineTypeParts> = Flat<
  { readonly kind: K } & FieldValues<Specs> & PickedTo<K, Parts> & AddedTo<K, Parts>
>;

/**
 * The typed lines of the original's rows `R` but opcodes `Without`, under `Parts` as {@link lineTable}
 * reads them: a `kind`-tagged union of every kind's fields, each read off the opcode it stores.
 */
export type TypedLines<R extends OpcodeRows, Parts extends LineTypeParts, Without extends string = never> = {
  [N in Exclude<NameOf<R>, Without | NotStored<R, Parts>>]: TypedLine<
    KindName<N, Parts>,
    Specs<OverridesOf<N, Parts>, ParamsOf<RowOf<R, N>>>,
    Parts
  >;
}[Exclude<NameOf<R>, Without | NotStored<R, Parts>>];
/** The typed lines of the kinds that run another kind's opcode, by kind. */
export type SharedLines<
  T extends Readonly<Record<string, { readonly fields: readonly unknown[] }>>,
  Parts extends LineTypeParts,
> = {
  [K in keyof T]: TypedLine<K, T[K]['fields'], Parts>;
}[keyof T];
/** The typed lines of our own kinds, by the goal or result `T` holds each under. */
export type OwnLines<T extends Readonly<Record<string, readonly unknown[]>>, Parts extends LineTypeParts> = {
  [N in keyof T]: [PickOf<KindName<N, Parts>, Parts>] extends [never]
    ? TypedLine<KindName<N, Parts>, T[N], Parts>
    : PickOf<KindName<N, Parts>, Parts> extends { readonly stores: infer Stores }
      ? Stores extends N
        ? TypedLine<KindName<N, Parts>, T[N], Parts>
        : never
      : TypedLine<KindName<N, Parts>, T[N], Parts>;
}[keyof T];

/** Each line of `T` with the condition modifiers, one flat object per kind. */
export type WithModifiers<T> = T extends unknown ? Flat<T & { readonly not?: true }> : never;

/** Whether two stored values are equal: scalars, or a value of several fields. */
export function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}
