import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, setDisabled, setHidden, setTip } from '../../../../../hud/dom/parts/dom.js';
import { type Control, KEY_ATTRIBUTE, type Note } from './fields.js';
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
      note.say(reason);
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
