import { INT32_MAX } from '@open-northland/data';
import type { Bounds } from '@open-northland/editor/rules';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { DropdownChoice } from '../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { clockText } from '../../../controls/clock.js';
import { type ContentChoice, repeatedNames } from '../../../reading/choices.js';
import type { TypedTexts } from './fields.js';

/** The words the rules stage's forms share. */
type FormWords = EditorMessages['rules']['form'];

/** The shortest step of match time; a time field whose least is this says no least. */
const SECOND = 1;

/** What a number field says of a value it cut or could not read. */
export function typedTexts(form: FormWords, kind: 'number' | 'time'): TypedTexts {
  return { clamped: form.input.clamped, unread: form.input[kind] };
}

/** A label with the bounds the author has to keep: up to the most, or from the least and up to the
 *  most; a time, and a number whose most is only the format's whole-number cap, show only a least
 *  above nothing. */
export function rangedLabel(form: FormWords, label: string, { min, max }: Bounds, clock: boolean): string {
  const { ranges } = form;
  if (clock) return min > SECOND ? formatMessage(ranges.from, { label, min: clockText(min) }) : label;
  if (max >= INT32_MAX) return min > 0 ? formatMessage(ranges.from, { label, min }) : label;
  return formatMessage(min === 0 ? ranges.to : ranges.between, { label, min, max });
}

/**
 * A pick's entries for the goods of `choices` that `held` lacks, after the disabled `placeholder` it
 * shows: each by name, a name two goods share with the good's own name beside it, and with the detail
 * `detail` gives it.
 */
export function goodsToAdd<Choice extends ContentChoice>(
  choices: readonly Choice[],
  held: readonly string[],
  placeholder: string,
  detail: (choice: Choice) => string | undefined = () => undefined,
): DropdownChoice<string>[] {
  const repeated = repeatedNames(choices);
  const listed = new Set(held);
  return [
    { id: '', label: placeholder, disabled: true },
    ...choices
      .filter((choice) => !listed.has(choice.slug))
      .map((choice) => {
        const aside = detail(choice) ?? (repeated.has(choice.name) ? choice.slug : undefined);
        return { id: choice.slug, label: choice.name, ...(aside === undefined ? {} : { detail: aside }) };
      }),
  ];
}

/** The heading row of a table whose rows end with their delete button: a cell per column, marked as the
 *  column marks it, then an empty one over the buttons. */
export function tableHead(
  columns: readonly { readonly label: string; readonly mark?: (node: HTMLElement) => void }[],
): HTMLTableSectionElement {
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
  return thead;
}
