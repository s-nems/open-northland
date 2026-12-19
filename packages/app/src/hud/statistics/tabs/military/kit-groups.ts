import type { components } from '@open-northland/sim';
import type { Kit } from './kit.js';

/** A kit row a table folds by weapon: one kind of person with one weapon and armour. */
export interface KitRow extends Kit {
  readonly key: string;
  readonly kind: components.PersonKind;
}

/** The rows of one kind and weapon, each armour worn with it, in the order the rows came. */
export interface KitGroup<R extends KitRow> {
  /** `<kind>:w<weapon good>`, or `<kind>:w-` for no weapon; never a row's key. */
  readonly key: string;
  readonly kind: components.PersonKind;
  readonly weaponGood: number | undefined;
  readonly members: readonly R[];
}

/** A table line: a weapon's group, or one armour under its open group. */
export type KitLine<R extends KitRow> =
  | {
      readonly line: 'group';
      readonly key: string;
      readonly group: KitGroup<R>;
      /** More than one armour is worn with the weapon, so the line opens onto them. */
      readonly opens: boolean;
      readonly open: boolean;
    }
  | { readonly line: 'member'; readonly key: string; readonly group: KitGroup<R>; readonly row: R };

const groupKey = (kind: components.PersonKind, weaponGood: number | undefined): string =>
  `${kind}:w${weaponGood ?? '-'}`;

/** `rows` folded by kind and weapon, the groups in the order their first rows came. */
export function kitGroups<R extends KitRow>(rows: readonly R[]): KitGroup<R>[] {
  const groups = new Map<
    string,
    { kind: components.PersonKind; weaponGood: number | undefined; members: R[] }
  >();
  for (const row of rows) {
    const key = groupKey(row.kind, row.weaponGood);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { kind: row.kind, weaponGood: row.weaponGood, members: [row] });
    else group.members.push(row);
  }
  return [...groups].map(([key, group]) => ({ key, ...group }));
}

/** Each group's line, followed by its armours' lines while its key is in `open` and it has more than one. */
export function kitLines<R extends KitRow>(
  groups: readonly KitGroup<R>[],
  open: ReadonlySet<string>,
): KitLine<R>[] {
  const lines: KitLine<R>[] = [];
  for (const group of groups) {
    const opens = group.members.length > 1;
    const shown = opens && open.has(group.key);
    lines.push({ line: 'group', key: group.key, group, opens, open: shown });
    if (shown) for (const row of group.members) lines.push({ line: 'member', key: row.key, group, row });
  }
  return lines;
}

/** Whether a group line that opens is open; null for a line that opens nothing. */
export function kitLineExpanded<R extends KitRow>(line: KitLine<R>): boolean | null {
  return line.line === 'group' && line.opens ? line.open : null;
}

/** The goods a line shows: an armour alone under its group, a group of one whole, the bare weapon for a
 *  group of more. */
export function lineKit<R extends KitRow>(line: KitLine<R>): Kit {
  if (line.line === 'member') return { weaponGood: undefined, armorGood: line.row.armorGood };
  const [only] = line.group.members;
  if (!line.opens && only !== undefined) return only;
  return { weaponGood: line.group.weaponGood, armorGood: undefined };
}

/** The row classes the tables share: a group that opens, shut or open, and an armour under it, apart
 *  when nobody wears it now. */
export const KIT_ROW_CLASS = {
  group: 'on-stats-kit-group',
  open: 'on-stats-kit-group--open',
  member: 'on-stats-kit-member',
  unworn: 'on-stats-kit-member--none',
} as const;

export function kitRowClass<R extends KitRow>(line: KitLine<R>, unworn = false): string | null {
  if (line.line === 'member') return unworn ? KIT_ROW_CLASS.unworn : KIT_ROW_CLASS.member;
  if (!line.opens) return null;
  return line.open ? KIT_ROW_CLASS.open : KIT_ROW_CLASS.group;
}
