import {
  type GroupId,
  RESULT_FIELDS,
  type ResultLine,
  type TypedResult,
} from '@open-northland/data/map-format';
import {
  type CatalogueEntry,
  type GoalOp,
  type ResultOp,
  SHORTCUT_ROWS,
  type Shortcut,
} from '../catalogue.js';
import { equipLinesAfter, PEOPLE_ENTRY, PEOPLE_WRITTEN } from './people.js';
import { sameLine } from './references.js';

/**
 * One action of a rule as the editor shows it, from line `index`: that line alone, with the next the
 * two lines of a shortcut, which read as one (`count` 2), or a line that gives people with the
 * `equips` equip lines after it that are its equipment (`count` 1 + `equips`). `shortcut` is the
 * shortcut the first line starts, on with two lines and off with one; null for a line that starts none.
 */
export interface ActionRow {
  readonly index: number;
  readonly count: number;
  readonly shortcut: Shortcut | null;
  readonly equips: number;
}

const SHORTCUTS = Object.keys(SHORTCUT_ROWS) as readonly Shortcut[];

/** The shortcut whose first line is of `op`; each shortcut starts with an opcode of its own. */
function shortcutStartedBy(op: ResultOp): Shortcut | null {
  return SHORTCUTS.find((shortcut) => SHORTCUT_ROWS[shortcut].first === op) ?? null;
}

/** What a picker entry writes: a condition, an action, or a shortcut's two lines. */
export type EntryWrites =
  | { readonly kind: 'goal'; readonly op: GoalOp }
  | { readonly kind: 'result'; readonly op: ResultOp }
  | { readonly kind: 'shortcut'; readonly shortcut: Shortcut };

/** What picker entry `entry` writes: an action that starts a shortcut on by default writes the
 *  shortcut, as the shortcut's own entry does. */
export function entryWrites(entry: CatalogueEntry): EntryWrites {
  switch (entry.table) {
    case 'goals':
      return { kind: 'goal', op: entry.op };
    case 'shortcuts':
      return { kind: 'shortcut', shortcut: entry.op };
    case 'results': {
      // The people entry gives one person; its count switches the line to the counted one.
      if (entry.op === PEOPLE_ENTRY) return { kind: 'result', op: PEOPLE_WRITTEN };
      const shortcut = shortcutStartedBy(entry.op);
      return shortcut !== null && SHORTCUT_ROWS[shortcut].onByDefault
        ? { kind: 'shortcut', shortcut }
        : { kind: 'result', op: entry.op };
    }
  }
}

/**
 * The two lines `shortcut` writes for its first line `first`: A
 * toward B then B toward A with the same attitude, or the Allow line then the Enable line of the same
 * seat, tribe and name.
 */
export function shortcutLines(shortcut: Shortcut, first: TypedResult): readonly [TypedResult, TypedResult] {
  const { first: op, second } = SHORTCUT_ROWS[shortcut];
  if (first.op !== op) throw new Error(`rules: ${shortcut} starts with a ${op} line, not ${first.op}`);
  if (first.op === 'SetDiplomacy') {
    return [first, { ...first, player: first.otherPlayer, otherPlayer: first.player }];
  }
  // An unlock's second line holds the fields of its first, of the Enable opcode that shares them.
  return [first, { ...first, op: second } as TypedResult];
}

/** The row of `actions` that starts at line `index`, with the line after it where they pair, or the
 *  equip lines of one of the groups `own` after a line that gives people. */
function rowFrom(actions: readonly ResultLine[], index: number, own: ReadonlySet<GroupId>): ActionRow {
  const first = actions[index];
  if (first === undefined || first.op === 'raw') return { index, count: 1, shortcut: null, equips: 0 };
  const shortcut = shortcutStartedBy(first.op);
  if (shortcut === null) {
    const equips = equipLinesAfter(actions, index, own);
    return { index, count: 1 + equips, shortcut, equips };
  }
  const [, second] = shortcutLines(shortcut, first);
  const next = actions[index + 1];
  const pairs = next !== undefined && sameLine(second, next, RESULT_FIELDS[second.op]);
  return { index, count: pairs ? 2 : 1, shortcut, equips: 0 };
}

/** The rows of `actions` in order: two adjacent lines of exactly a shortcut's shape make one row, read
 *  from the first line on, so of three such lines the first two pair; a line that gives people takes
 *  its equipment along where its group is one of `own` (`ownGroups` of the script). */
export function actionRows(actions: readonly ResultLine[], own: ReadonlySet<GroupId>): readonly ActionRow[] {
  const rows: ActionRow[] = [];
  for (let index = 0; index < actions.length; ) {
    const row = rowFrom(actions, index, own);
    rows.push(row);
    index += row.count;
  }
  return rows;
}

/** The row of `actions` that starts at line `index`; throws for a line inside a shortcut's row or past
 *  the end. */
export function actionRowAt(
  actions: readonly ResultLine[],
  index: number,
  own: ReadonlySet<GroupId>,
): ActionRow {
  const row = actionRows(actions, own).find((candidate) => candidate.index === index);
  if (row === undefined) throw new RangeError(`rules: no action row starts at line ${index}`);
  return row;
}

/** The row of `actions` that holds line `line`, such as a line a use (`usesOf`) or a check names;
 *  throws for a line past the end. */
export function actionRowOf(
  actions: readonly ResultLine[],
  line: number,
  own: ReadonlySet<GroupId>,
): ActionRow {
  const row = actionRows(actions, own).find(({ index, count }) => line >= index && line < index + count);
  if (row === undefined) throw new RangeError(`rules: no action ${line} in a list of ${actions.length}`);
  return row;
}
