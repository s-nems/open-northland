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
import { button, element, setDisabled, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { type Control, KEY_ATTRIBUTE, numberControl, selectControl } from './fields.js';
import { choicesOf } from './siege-controls.js';
import type { SiegeFormContext } from './siege-form.js';

// The siege form's tables: rows of cells, a delete button each and an add button under them.

/** A table's add and delete buttons: refused ones keep their place, dashed, saying why in the tooltip,
 *  and a press says it again under the group's title. */
export function rowButton(
  ctx: SiegeFormContext,
  table: SiegeTable,
  key: string,
  label: string,
  row: number | null,
  status: HTMLElement,
): Control {
  const control =
    row === null ? button('on-button', GLYPH.plus) : button('editor-addon__remove', GLYPH.close);
  control.setAttribute(KEY_ATTRIBUTE, key);
  if (row === null) control.append(label);
  else control.setAttribute('aria-label', label);
  let max = 0;
  control.addEventListener('click', () => {
    const edit = row === null ? addSiegeRow(ctx.script(), table) : deleteSiegeRow(ctx.script(), table, row);
    ctx.commit(edit, status, max);
  });
  return {
    element: control,
    show(_siege, enabled) {
      // While the siege is off its tables take no rows and lose none.
      setHidden(control, !enabled);
      if (!enabled) return;
      const state = siegeTableState(ctx.script(), table);
      max = state.max;
      const refused = row === null ? state.addRefused : state.count <= state.min ? 'last' : null;
      setDisabled(control, refused !== null);
      const reason = refused === null ? '' : ctx.refusal(refused, max);
      setTip(control, row === null ? reason : reason === '' ? label : `${label}. ${reason}`);
    },
  };
}

/** A column of a table: its heading and the control of its cell in row `row`. */
export interface Column {
  readonly label: string;
  cell(row: number): Control;
}

/** A table of rows with a delete button each and an add button under it. */
export function table(
  ctx: SiegeFormContext,
  options: {
    readonly key: string;
    readonly table: SiegeTable;
    readonly caption: string;
    readonly columns: readonly Column[];
    readonly rows: number;
    readonly add: string;
    readonly status: HTMLElement;
  },
): HTMLElement {
  const { key, columns, status } = options;
  const root = element('div', 'editor-addon__rows');
  const caption = element('h5', 'editor-addon__caption');
  write(caption, options.caption);
  const grid = element('table', 'editor-addon__table');
  const head = element('tr', '');
  for (const column of [...columns.map((each) => each.label), '']) {
    const cell = element('th', '');
    write(cell, column);
    head.append(cell);
  }
  const thead = element('thead', '');
  thead.append(head);
  const tbody = element('tbody', '');
  for (let row = 0; row < options.rows; row++) {
    const line = element('tr', '');
    for (const column of columns) {
      const cell = element('td', '');
      cell.append(column.cell(row).element);
      line.append(cell);
    }
    const remove = element('td', 'editor-addon__remove-cell');
    remove.append(
      ctx.control(rowButton(ctx, options.table, `${key}.${row}.delete`, ctx.words.deleteRow, row, status))
        .element,
    );
    line.append(remove);
    tbody.append(line);
  }
  grid.append(thead, tbody);
  const add = ctx.control(rowButton(ctx, options.table, `${key}.add`, options.add, null, status));
  root.append(caption);
  if (options.rows > 0) root.append(grid);
  root.append(add.element);
  return root;
}

/** A number cell of a table. */
export function numberCell(
  ctx: SiegeFormContext,
  key: string,
  label: string,
  column: SiegeNumberColumn,
  read: (siege: Siege) => number | undefined,
  cell: (value: number) => SiegeCell,
  status: HTMLElement,
): Control {
  const clock = column === 'atSeconds';
  return ctx.control(
    numberControl({
      key,
      label,
      read,
      bounds: (siege) => siegeColumnBounds(siege, column),
      tip: clock ? ctx.words.timeTip : ctx.words.bounds,
      clock,
      write: (value) => ctx.commit(setSiegeCell(ctx.script(), cell(value)), status),
    }),
  );
}

/** A trade cell of the men's mix or the tower garrison. */
export function jobCell(
  ctx: SiegeFormContext,
  key: string,
  read: (siege: Siege) => string | undefined,
  cell: (job: string) => SiegeCell,
  status: HTMLElement,
): Control {
  return ctx.control(
    selectControl({
      key,
      label: ctx.words.columns.job,
      read,
      choices: () => choicesOf(ctx.choices.fighters),
      write: (job) => ctx.commit(setSiegeCell(ctx.script(), cell(job)), status),
    }),
  );
}
