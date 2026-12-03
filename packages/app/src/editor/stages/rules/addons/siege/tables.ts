import {
  addSiegeRow,
  deleteSiegeRow,
  type Siege,
  type SiegeCell,
  type SiegeNumberColumn,
  type SiegeTable,
  setSiegeCell,
  siegeColumnBounds,
  siegeSoldierJob,
  siegeTableState,
} from '@open-northland/editor/rules';
import { setAttribute } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { Note } from '../../../../controls/note.js';
import { type Control, selectControl } from '../../form/fields.js';
import { choicesOf } from '../../form/parts.js';
import {
  rowsTable,
  numberColumn as sharedNumberColumn,
  type TableColumn,
  tableButton,
} from '../../form/tables.js';
import type { SiegeFormContext, SiegeWords } from './form.js';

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

/** A number column of a siege table, as {@link sharedNumberColumn} draws it; the launches' time keeps
 *  them in order of time. */
export function numberColumn(
  ctx: SiegeFormContext,
  siege: Siege,
  label: string,
  column: SiegeNumberColumn,
  read: (siege: Siege, row: number) => number | undefined,
  cell: (row: number, value: number) => SiegeCell,
  options: { readonly ships?: boolean } = {},
): Column {
  const launches = () => ctx.script().modules.siege?.attacks.launches ?? [];
  return {
    ...sharedNumberColumn(ctx, {
      label,
      column,
      heading: siegeColumnBounds(siege, column),
      bounds: (shown) => siegeColumnBounds(shown, column),
      read,
      edit: (row, value) => setSiegeCell(ctx.script(), cell(row, value), ctx.names.people),
      ...(column === 'atSeconds'
        ? { retiming: { table: 'launches', times: () => launches().map((launch) => launch.atSeconds) } }
        : {}),
    }),
    ...(options.ships === true ? { ships: true } : {}),
  };
}

/** A column of the soldiers of the men's mix or the tower garrison, each shown as the class the
 *  content plays his weapon as under the siege's people and picked among that people's classes; one
 *  whose weapon makes no soldier of that people shows the weapon. */
export function jobColumn(
  ctx: SiegeFormContext,
  read: (siege: Siege, row: number) => { readonly weapon?: string | undefined } | undefined,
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
          read(siege) {
            const soldier = read(siege, row);
            if (soldier === undefined) return undefined;
            return siegeSoldierJob(siege, soldier.weapon, ctx.names.people) ?? soldier.weapon;
          },
          choices(siege) {
            const own = new Set(ctx.names.people.soldierJobs(siege.tribe));
            return choicesOf(ctx.choices.soldiers.filter(({ slug }) => own.has(slug)));
          },
          unknown: (name) => formatMessage(ctx.form.missingName, { name }),
          write: (job) => ctx.commit(setSiegeCell(ctx.script(), cell(row, job), ctx.names.people), note),
        }),
      ),
  };
}
