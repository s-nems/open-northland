import { formatMessage } from '@open-northland/i18n';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { KEY_ATTRIBUTE } from '../../../../controls/control-key.js';
import { createNote } from '../../../../controls/note.js';
import type { EditorMessages } from '../../../../i18n/index.js';
import type { ContentChoice } from '../../../../reading/choices.js';
import { type Control, numberControl, removeButton } from '../../form/fields.js';
import { typedTexts } from '../../form/parts.js';
import type { Draftless, FormControl } from './form.js';

/** A row of `amountRows`: a content choice and how many of it. */
export interface AmountRow {
  readonly slug: string;
  readonly amount: number;
}

/** What the rows read of their form: the words of its fields, and who hears that a row changed. */
export interface AmountRowsContext {
  readonly words: { readonly rules: Pick<EditorMessages['rules'], 'form'> };
  readonly changed: () => void;
}

/**
 * Rows of a content choice and an amount each, as a wave's men or a price's goods: each row's amount,
 * a button that removes it while more than `least` rows stand, and a dropdown that adds a choice no row
 * holds, while fewer than `most` rows stand. Without a `caption` the form's label names them.
 */
export function amountRows(
  ctx: AmountRowsContext,
  options: {
    readonly key: string;
    readonly caption?: string;
    readonly add: string;
    /** The remove button's label, filled with the choice's `{name}`. */
    readonly remove: string;
    readonly amount: string;
    readonly choices: () => readonly ContentChoice[];
    readonly rows: () => AmountRow[];
    readonly bounds: { readonly min: number; readonly max: number };
    /** A new row's amount. */
    readonly fresh: number;
    readonly most: number;
    readonly least?: number;
  },
): FormControl {
  const form = ctx.words.rules.form;
  const { rows } = options;
  const root = element('div', 'editor-form__rows');
  const list = element('div', 'editor-recipe__amounts');
  const note = createNote(true);
  note.clearsOnLeaving(list);
  const add = dropdownControl<string>({
    label: options.add,
    className: 'on-res-select',
    entries: [],
    active: '',
    onPick: (slug) => {
      rows().push({ slug, amount: options.fresh });
      ctx.changed();
      list.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${options.key}.${rows().length - 1}"]`)?.focus();
    },
  });
  add.button.setAttribute(KEY_ATTRIBUTE, `${options.key}.add`);
  const addField = element('span', 'on-res-field editor-form__select editor-form__pick');
  addField.append(add.root);
  if (options.caption !== undefined) {
    const caption = element('h5', 'editor-form__caption');
    write(caption, options.caption);
    root.append(caption);
  }
  root.append(list, note.element, addField);
  const nameOf = (slug: string) => options.choices().find((choice) => choice.slug === slug)?.name ?? slug;
  let drawn = '';
  let amounts: Control<Draftless>[] = [];
  return {
    element: root,
    show() {
      add.setEntries([
        { id: '', label: options.add, disabled: true },
        ...options
          .choices()
          .filter((choice) => !rows().some((row) => row.slug === choice.slug))
          .map((choice) => ({ id: choice.slug, label: choice.name })),
      ]);
      add.setActive('');
      setHidden(addField, rows().length >= options.most);
      const shape = rows()
        .map((row) => row.slug)
        .join(',');
      if (shape === drawn) {
        for (const amount of amounts) amount.show(null, true);
        return;
      }
      const removable = rows().length > (options.least ?? 0);
      drawn = shape;
      amounts = [];
      list.replaceChildren(
        ...rows().map((held, at) => {
          const row = element('div', 'editor-recipe__amount');
          const name = element('span', 'editor-recipe__amount-name');
          write(name, nameOf(held.slug));
          const amount = numberControl<Draftless>({
            key: `${options.key}.${at}`,
            label: `${options.amount}: ${nameOf(held.slug)}`,
            read: () => rows()[at]?.amount,
            bounds: () => options.bounds,
            tip: form.bounds,
            note,
            texts: typedTexts(form, 'number'),
            write: (value) => {
              const kept = rows()[at];
              if (kept !== undefined) rows()[at] = { ...kept, amount: value };
              ctx.changed();
            },
          });
          amount.show(null, true);
          amounts.push(amount);
          const label = formatMessage(options.remove, { name: nameOf(held.slug) });
          const remove = removeButton(label);
          setHidden(remove, !removable);
          remove.addEventListener('click', () => {
            rows().splice(at, 1);
            ctx.changed();
            add.button.focus();
          });
          row.append(name, amount.element, remove);
          return row;
        }),
      );
    },
  };
}
