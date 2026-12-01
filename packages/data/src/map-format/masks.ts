import { z } from 'zod';
import { ANIMAL_FLAG, HOUSE_BEHAVIOUR, MISSION_BEHAVIOUR, MISSION_CHEST_KINDS } from '../missions/masks.js';
import { UINT32_MAX } from './values.js';

/** The bits of a 32-bit mask the game reads. */
export const MASK_BITS = 32;

/** The bits of one mask this release names: each name and the one bit it sets. */
export type MaskTable = Readonly<Record<string, number>>;

/** A bit this release names nothing in its table, written by its position. */
export type UnnamedBit = `bit${number}`;
/** A name of a bit of `Table`'s mask: the table's own name, or the position of a bit it does not name. */
export type MaskName<Table extends MaskTable> = (keyof Table & string) | UnnamedBit;

/** A placed or spawned person's behavior (MISSIONS.md "Human behaviour flags"). */
export const PERSON_TRAITS = {
  needsFrozen: MISSION_BEHAVIOUR.NEEDS_FROZEN,
  idle: MISSION_BEHAVIOUR.DOES_NOT_WORK,
  passive: MISSION_BEHAVIOUR.PASSIVE,
  invulnerable: MISSION_BEHAVIOUR.INVULNERABLE,
  noMessages: MISSION_BEHAVIOUR.NO_MESSAGES,
  uncontrollable: MISSION_BEHAVIOUR.NOT_CONTROLLABLE,
  jobLocked: MISSION_BEHAVIOUR.JOB_LOCKED,
  imported: MISSION_BEHAVIOUR.IMPORTED,
  walksAnywhere: MISSION_BEHAVIOUR.UNLIMITED_WALK_RANGE,
  walksSlowly: MISSION_BEHAVIOUR.WALKS_SLOWLY,
  noJobExperience: MISSION_BEHAVIOUR.NO_JOB_EXPERIENCE,
  shoesLast: MISSION_BEHAVIOUR.SHOES_DO_NOT_WEAR,
  hiddenFromAnimals: MISSION_BEHAVIOUR.HIDDEN_FROM_ANIMALS,
  ghost: MISSION_BEHAVIOUR.GHOST,
  quietBlow: MISSION_BEHAVIOUR.BLOW_RAISES_NO_ALARM,
  spawnsDefending: MISSION_BEHAVIOUR.SPAWNS_DEFENDING,
  walksFast: MISSION_BEHAVIOUR.WALKS_FAST,
  ageless: MISSION_BEHAVIOUR.AGELESS,
  glows: MISSION_BEHAVIOUR.GLOWS,
} as const satisfies MaskTable;
export type PersonTrait = MaskName<typeof PERSON_TRAITS>;

/** A placed or spawned animal's own flags. */
export const ANIMAL_TRAITS = {
  fixedPlace: ANIMAL_FLAG.FIXED_WORK_CENTER,
  neverBreeds: ANIMAL_FLAG.NEVER_BREEDS,
  staysClose: ANIMAL_FLAG.NARROW_STAY_RANGE,
  takesNoDamage: ANIMAL_FLAG.TAKES_NO_DAMAGE,
} as const satisfies MaskTable;
export type AnimalTrait = MaskName<typeof ANIMAL_TRAITS>;

/** The rewards a random chest draws from. */
export const CHEST_CONTENTS = {
  soldiers: MISSION_CHEST_KINDS.SOLDIERS,
  tower: MISSION_CHEST_KINDS.TOWER,
  catapult: MISSION_CHEST_KINDS.CATAPULT,
  goods: MISSION_CHEST_KINDS.GOODS,
  buildingsAndPapers: MISSION_CHEST_KINDS.BUILDINGS_AND_PAPERS,
  empty: MISSION_CHEST_KINDS.EMPTY,
  potions: MISSION_CHEST_KINDS.POTIONS,
  amulets: MISSION_CHEST_KINDS.AMULETS,
  wolves: MISSION_CHEST_KINDS.WOLVES,
  armor: MISSION_CHEST_KINDS.ARMOUR,
  lions: MISSION_CHEST_KINDS.LIONS,
} as const satisfies MaskTable;
export type ChestContent = MaskName<typeof CHEST_CONTENTS>;

/** A building's own behavior, which a rule sets one bit at a time. */
export const BUILDING_TRAITS = {
  indestructible: HOUSE_BEHAVIOUR.INDESTRUCTIBLE,
} as const satisfies MaskTable;
export type BuildingTrait = MaskName<typeof BUILDING_TRAITS>;

/** How a bit its table names nothing is written: `bit` and its position. */
export const UNNAMED_BIT = /^bit(0|[1-9][0-9]?)$/;
const UNNAMED_PREFIX = 'bit';

/** The position of the highest bit of a 32-bit mask. */
const TOP_BIT = MASK_BITS - 1;
/** The position of the one bit `value` sets, counted in integers. */
const positionOf = (value: number): number => TOP_BIT - Math.clz32(value);

/** The position of the bit `name` stands for in `table`'s mask, or undefined for a name of no bit.
 *  `bit<n>` stands for bit `n` whether or not the table names it, so a name a later release gives a
 *  bit leaves every written `bit<n>` readable. */
export function bitOfName(table: MaskTable, name: string): number | undefined {
  const named = Object.hasOwn(table, name) ? table[name] : undefined;
  if (named !== undefined) return positionOf(named);
  const position = Number(UNNAMED_BIT.exec(name)?.[1] ?? Number.NaN);
  return position < MASK_BITS ? position : undefined;
}

/** The name of the bit at `position` of `table`'s mask. */
export function nameOfBit<Table extends MaskTable>(table: Table, position: number): MaskName<Table> {
  const named = Object.entries(table).find(([, bit]) => positionOf(bit) === position)?.[0];
  return named ?? `${UNNAMED_PREFIX}${position}`;
}

/** The names of the bits `mask` sets, in bit order. */
export function maskNames<Table extends MaskTable>(table: Table, mask: number): MaskName<Table>[] {
  if (!Number.isInteger(mask) || mask < 0 || mask > UINT32_MAX)
    throw new RangeError(`map format: ${mask} is no 32-bit mask`);
  const names: MaskName<Table>[] = [];
  for (let position = 0; position < MASK_BITS; position++) {
    if (Math.floor(mask / 2 ** position) % 2 === 1) names.push(nameOfBit(table, position));
  }
  return names;
}

/** The mask the bits `names` stand for set, as the game reads it. Throws for a name of no bit. */
export function namesMask(table: MaskTable, names: readonly string[]): number {
  let mask = 0;
  for (const name of names) {
    const position = bitOfName(table, name);
    if (position === undefined) throw new RangeError(`map format: ${name} names no bit of the mask`);
    mask += 2 ** position;
  }
  return mask;
}

/** The name a bit of `table`'s mask is written by: the table's own name where it has one. */
const writtenName = <Table extends MaskTable>(table: Table, name: string): MaskName<Table> =>
  nameOfBit(table, bitOfName(table, name) ?? Number.NaN);

const MASK_NAME_TABLES = new WeakMap<z.ZodType, MaskTable>();

/** The table a mask name of `schema` names a bit of, for whoever describes the format's schemas; undefined
 *  for a schema that reads no mask name. */
export function maskTableOf(schema: unknown): MaskTable | undefined {
  return schema instanceof z.ZodType ? MASK_NAME_TABLES.get(schema) : undefined;
}

/** One name of a bit of `table`'s mask, parsed to the name it is written by. */
export function maskName<Table extends MaskTable>(table: Table) {
  const bit = z.string().refine((name) => bitOfName(table, name) !== undefined, 'names no bit of the mask');
  MASK_NAME_TABLES.set(bit, table);
  return bit.transform((name) => writtenName(table, name));
}

/** The bits a mask of `table` sets, as a set of their names: read in any order, each bit once,
 *  parsed in bit order by the names they are written by; at least `min` of them. */
export function maskNameList<Table extends MaskTable>(table: Table, min = 0) {
  const byBit = (a: string, b: string): number => (bitOfName(table, a) ?? 0) - (bitOfName(table, b) ?? 0);
  return z
    .array(maskName(table))
    .min(min)
    .refine((names) => new Set(names).size === names.length, 'names a bit twice')
    .transform((names): MaskName<Table>[] => [...names].sort(byBit));
}

/** `names` with the bit `name` stands for set, or cleared for `on` false, in bit order. */
export function withMaskName<Table extends MaskTable>(
  table: Table,
  names: readonly MaskName<Table>[],
  name: MaskName<Table>,
  on: boolean,
): MaskName<Table>[] {
  const kept = names.filter((each) => each !== name);
  return maskNames(table, namesMask(table, on ? [...kept, name] : kept));
}
