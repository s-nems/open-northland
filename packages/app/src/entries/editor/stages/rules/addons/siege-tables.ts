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
import { GLYPH } from '../../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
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

// The siege form's tables: rows of cells with a note under each, a delete button each and an add
// button under them.

/** The words of one table: its add and delete buttons, and why its last row stays. */
export type TableWords = SiegeWords['tables'][keyof SiegeWords['tables']];

/**
 * A table's add or delete button. A refused one keeps its place with a dashed edge and says why in its
 * tooltip, and a press says it again in its note. A new row takes the focus; `added` and `deleted`
 * hear of a row the map took.
 */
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
    /** The key of the row a new row takes, to hand it the focus. */
    readonly rowKey: (row: number) => string;
  },
): Control<Siege> {
  const { table, key, words, row, note } = options;
  const adds = row === null;
  const control = adds ? button('on-button', GLYPH.plus) : button('editor-addon__remove', GLYPH.close);
  control.setAttribute(KEY_ATTRIBUTE, key);
  if (adds) control.append(words.add);
  else control.setAttribute('aria-label', words.remove);
  let reason = '';
  control.addEventListener('click', () => {
    if (reason !== '') {
      note.say(reason);
      return;
    }
    const count = siegeTableState(ctx.script(), table).count;
    const edit = adds ? addSiegeRow(ctx.script(), table) : deleteSiegeRow(ctx.script(), table, row);
    if (!ctx.commit(edit, note)) return;
    if (adds) {
      options.added?.(count);
      ctx.focus(options.rowKey(count));
    } else options.deleted?.();
  });
  return {
    element: control,
    show(_siege, enabled) {
      // While the siege is off its tables take no rows and lose none.
      setHidden(control, !enabled);
      if (!enabled) return;
      const state = siegeTableState(ctx.script(), table);
      const refused = adds ? state.addRefused : state.count <= state.min ? 'last' : null;
      reason =
        refused === null ? '' : refused === 'last' ? words.last : ctx.refusal(refused, { max: state.max });
      setDisabled(control, refused !== null);
      setTip(control, adds ? reason : reason === '' ? words.remove : `${words.remove}. ${reason}`);
    },
  };
}

/** A column of a table: its heading, the key of its cells and the control of its cell in a row. A
 *  column of ships dims while the landings are off. */
export interface Column {
  readonly label: string;
  readonly key: string;
  readonly ships?: boolean;
  cell(key: string, row: number, note: Note): Control<Siege>;
}

/** Marks `node` idle while the siege's landings are off. */
export function idleWithoutLandings(ctx: SiegeFormContext, node: HTMLElement): void {
  ctx.control({
    element: node,
    show: (siege) => setAttribute(node, 'data-idle', String(siege.landings === undefined)),
  });
}

/** A table of rows, each with a note under it and a delete button, and an add button under them. */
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
  const { key, columns } = options;
  const root = element('div', 'editor-addon__rows');
  const caption = element('h5', 'editor-addon__caption');
  ctx.control({ element: caption, show: (siege) => write(caption, options.caption(siege)) });
  const grid = element('table', 'editor-addon__table');
  const head = element('tr', '');
  for (const column of columns) {
    const cell = element('th', '');
    write(cell, column.label);
    if (column.ships === true) idleWithoutLandings(ctx, cell);
    head.append(cell);
  }
  head.append(element('th', ''));
  const thead = element('thead', '');
  thead.append(head);
  const tbody = element('tbody', '');
  const rowKey = (row: number) => `${key}.${row}`;
  for (let row = 0; row < options.rows; row++) {
    const note = createNote();
    const line = element('tr', '');
    line.setAttribute('data-row', rowKey(row));
    for (const column of columns) {
      const cell = element('td', '');
      cell.append(column.cell(`${rowKey(row)}.${column.key}`, row, note).element);
      if (column.ships === true) idleWithoutLandings(ctx, cell);
      line.append(cell);
    }
    const remove = element('td', 'editor-addon__remove-cell');
    remove.append(
      ctx.control(
        rowButton(ctx, {
          table: options.table,
          key: `${rowKey(row)}.delete`,
          words: options.words,
          row,
          note,
          rowKey,
          deleted: () => options.deleted?.(row),
        }),
      ).element,
    );
    line.append(remove);
    const noteRow = element('tr', 'editor-addon__note-row');
    const noteCell = element('td', '');
    noteCell.colSpan = columns.length + 1;
    noteCell.append(note.element);
    noteRow.append(noteCell);
    tbody.append(line, noteRow);
  }
  grid.append(thead, tbody);
  const addNote = createNote();
  const add = ctx.control(
    rowButton(ctx, {
      table: options.table,
      key: `${key}.add`,
      words: options.words,
      row: null,
      note: addNote,
      rowKey,
      ...(options.added === undefined ? {} : { added: options.added }),
    }),
  );
  root.append(caption);
  if (options.rows > 0) root.append(grid);
  root.append(add.element, addNote.element);
  return root;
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
