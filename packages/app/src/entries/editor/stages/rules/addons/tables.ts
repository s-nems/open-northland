import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setDisabled, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { type Control, createNote, KEY_ATTRIBUTE, type Note } from './fields.js';
import type { FormContext, FormEdit } from './form.js';

/** The words of a table's buttons: add a row, delete one. */
export interface RowButtonWords {
  readonly add: string;
  readonly remove: string;
}

/**
 * A table's add button (`row` null) or a row's delete button. A refused one keeps its place with a
 * dashed edge and says why in its tooltip, and a press says it again in its note. A new row takes the
 * focus; `added` and `deleted` hear of a row the map took. While the add-on is off it hides: an add-on
 * that is off takes no rows and loses none.
 */
export function tableButton<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  options: {
    readonly key: string;
    readonly words: RowButtonWords;
    readonly row: number | null;
    readonly note: Note;
    /** Why the button is refused now, in words; empty while it may be pressed. */
    readonly refused: () => string;
    /** The rows the table holds before the press, the index a new row takes. */
    readonly count: () => number;
    readonly edit: () => FormEdit<Refusal>;
    readonly added?: (row: number) => void;
    readonly deleted?: () => void;
    /** The key of the row a new row takes, to hand it the focus. */
    readonly rowKey: (row: number) => string;
  },
): Control<Value> {
  const { key, words, row, note } = options;
  const adds = row === null;
  const control = adds ? button('on-button', GLYPH.plus) : button('editor-addon__remove', GLYPH.close);
  control.setAttribute(KEY_ATTRIBUTE, key);
  if (adds) control.append(words.add);
  else control.setAttribute('aria-label', words.remove);
  let reason = '';
  control.addEventListener('click', () => {
    if (reason !== '') {
      ctx.say(note, reason);
      return;
    }
    const count = options.count();
    if (!ctx.commit(options.edit(), note)) return;
    if (adds) {
      options.added?.(count);
      ctx.focus(options.rowKey(count));
    } else options.deleted?.();
  });
  return {
    element: control,
    show(_value, enabled) {
      setHidden(control, !enabled);
      if (!enabled) return;
      reason = options.refused();
      setDisabled(control, reason !== '');
      setTip(control, adds ? reason : reason === '' ? words.remove : `${words.remove}. ${reason}`);
    },
  };
}

/** A column of a table: its heading, the key of its cells and the control of its cell in a row. `mark`
 *  marks the column's heading and cells, as the siege dims its ships while the landings are off. */
export interface TableColumn<Value> {
  readonly label: string;
  readonly key: string;
  readonly mark?: (node: HTMLElement) => void;
  cell(key: string, row: number, note: Note): Control<Value>;
}

/** A table of rows, each with a note under it and its delete button last, and the add button under
 *  them; `button` makes both, for row `row` or, null, for the add. */
export function rowsTable<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  options: {
    readonly key: string;
    readonly caption: (value: Value) => string;
    readonly columns: readonly TableColumn<Value>[];
    readonly rows: number;
    readonly button: (row: number | null, note: Note, rowKey: (row: number) => string) => Control<Value>;
  },
): HTMLElement {
  const { key, columns } = options;
  const root = element('div', 'editor-addon__rows');
  const caption = element('h5', 'editor-addon__caption');
  ctx.control<Control<Value>>({ element: caption, show: (value) => write(caption, options.caption(value)) });
  const grid = element('table', 'editor-addon__table');
  const head = element('tr', '');
  for (const column of columns) {
    const cell = element('th', '');
    write(cell, column.label);
    column.mark?.(cell);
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
      column.mark?.(cell);
      line.append(cell);
    }
    const remove = element('td', 'editor-addon__remove-cell');
    remove.append(ctx.control(options.button(row, note, rowKey)).element);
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
  const add = ctx.control(options.button(null, addNote, rowKey));
  root.append(caption);
  if (options.rows > 0) root.append(grid);
  root.append(add.element, addNote.element);
  return root;
}
