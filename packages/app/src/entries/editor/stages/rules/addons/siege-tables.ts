import {
  addSiegeRow,
  deleteSiegeRow,
  type Siege,
  type SiegeCell,
  type SiegeNumberColumn,
  type SiegeTable,
  setSiegeCell,
  siegeColumnBounds,
  siegeTableState,
} from '@open-northland/editor/rules';
import { element, setAttribute, write } from '../../../../../hud/dom/parts/dom.js';
import { clockText } from './clock.js';
import {
  type Control,
  createNote,
  KEY_ATTRIBUTE,
  type Note,
  numberControl,
  selectControl,
} from './fields.js';
import { choicesOf, rangedLabel, typedTexts } from './parts.js';
import type { SiegeFormContext, SiegeWords } from './siege-form.js';
import { rowsTable, type TableColumn, tableButton } from './tables.js';

// The siege form's tables: rows of cells with a note under each, a delete button each and an add
// button under them.

/** The words of one table: its add and delete buttons, and why its last row stays. */
export type TableWords = SiegeWords['tables'][keyof SiegeWords['tables']];

/** A siege table's add or delete button, as {@link tableButton} draws it. */
export function rowButton(
  ctx: SiegeFormContext,
  options: {
    readonly table: SiegeTable;
    readonly key: string;
    readonly words: TableWords;
    readonly row: number | null;
    readonly note: Note;
    readonly added?: (row: number) => void;
    readonly deleted?: () => void;
    readonly rowKey: (row: number) => string;
  },
): Control<Siege> {
  const { table, words, row } = options;
  return tableButton(ctx, {
    ...options,
    refused() {
      const state = siegeTableState(ctx.script(), table);
      const refused = row === null ? state.addRefused : state.count <= state.min ? 'last' : null;
      if (refused === null) return '';
      return refused === 'last' ? words.last : ctx.refusal(refused, { max: state.max });
    },
    count: () => siegeTableState(ctx.script(), table).count,
    edit: () => (row === null ? addSiegeRow(ctx.script(), table) : deleteSiegeRow(ctx.script(), table, row)),
  });
}

/** A column of a siege table; a column of ships dims while the landings are off. */
export interface Column extends TableColumn<Siege> {
  readonly ships?: boolean;
}

/** Marks `node` idle while the siege's landings are off. */
export function idleWithoutLandings(ctx: SiegeFormContext, node: HTMLElement): void {
  ctx.control({
    element: node,
    show: (siege) => setAttribute(node, 'data-idle', String(siege.landings === undefined)),
  });
}

/** A siege table, as {@link rowsTable} draws it with the siege's buttons. */
export function table(
  ctx: SiegeFormContext,
  options: {
    readonly key: string;
    readonly table: SiegeTable;
    readonly words: TableWords;
    readonly caption: (siege: Siege) => string;
    readonly columns: readonly Column[];
    readonly rows: number;
    readonly added?: (row: number) => void;
    readonly deleted?: (row: number) => void;
  },
): HTMLElement {
  const { key } = options;
  const idle = (node: HTMLElement) => idleWithoutLandings(ctx, node);
  return rowsTable(ctx, {
    key,
    caption: options.caption,
    rows: options.rows,
    columns: options.columns.map((column) => (column.ships === true ? { ...column, mark: idle } : column)),
    button: (row, note, rowKey) =>
      rowButton(ctx, {
        table: options.table,
        key: row === null ? `${key}.add` : `${rowKey(row)}.delete`,
        words: options.words,
        row,
        note,
        rowKey,
        ...(row === null
          ? options.added === undefined
            ? {}
            : { added: options.added }
          : { deleted: () => options.deleted?.(row) }),
      }),
  });
}

/** A number column of a table, its heading carrying the bounds the author keeps. */
export function numberColumn(
  ctx: SiegeFormContext,
  siege: Siege,
  label: string,
  column: SiegeNumberColumn,
  read: (siege: Siege, row: number) => number | undefined,
  cell: (row: number, value: number) => SiegeCell,
  options: { readonly ships?: boolean; readonly moved?: (row: number, value: number) => void } = {},
): Column {
  const clock = column === 'atSeconds';
  return {
    label: clock ? label : rangedLabel(ctx.form, label, siegeColumnBounds(siege, column), false),
    key: column,
    ...(options.ships === true ? { ships: true } : {}),
    cell: (key, row, note) =>
      ctx.control(
        numberControl<Siege>({
          key,
          label: `${label} ${row + 1}`,
          read: (shown) => read(shown, row),
          bounds: (shown) => siegeColumnBounds(shown, column),
          tip: clock ? ctx.form.timeTip : ctx.form.bounds,
          note,
          texts: typedTexts(ctx.form, clock ? 'time' : 'number'),
          clock,
          write: (value) => {
            const params = clock ? sameTimeParams(ctx, row, value) : {};
            if (ctx.commit(setSiegeCell(ctx.script(), cell(row, value)), note, params))
              options.moved?.(row, value);
          },
        }),
      ),
  };
}

/** Which launch has the time launch `row` would take, as a refusal names it. */
function sameTimeParams(ctx: SiegeFormContext, row: number, value: number) {
  const launches = ctx.script().modules.siege?.attacks.launches ?? [];
  const other = launches.findIndex((launch, at) => at !== row && launch.atSeconds === value);
  return { n: other + 1, time: clockText(value) };
}

/** A trade column of the men's mix or the tower garrison. */
export function jobColumn(
  ctx: SiegeFormContext,
  read: (siege: Siege, row: number) => string | undefined,
  cell: (row: number, job: string) => SiegeCell,
): Column {
  const label = ctx.words.columns.job;
  return {
    label,
    key: 'job',
    cell: (key, row, note) =>
      ctx.control(
        selectControl<Siege>({
          key,
          label: `${label} ${row + 1}`,
          read: (siege) => read(siege, row),
          choices: () => choicesOf(ctx.choices.fighters),
          write: (job) => ctx.commit(setSiegeCell(ctx.script(), cell(row, job)), note),
        }),
      ),
  };
}
