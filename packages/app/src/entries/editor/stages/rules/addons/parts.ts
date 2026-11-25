import type { TextId } from '@open-northland/data/map-format';
import type { Bounds, ModuleNode } from '@open-northland/editor/rules';
import { localizedMapText } from '../../../../../game/map/strings.js';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import type { DropdownChoice } from '../../../../../hud/dom/parts/dropdown.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { ContentChoice } from './choices.js';
import { clockText } from './clock.js';
import {
  type Control,
  createNote,
  field,
  type Note,
  pointControl,
  type TypedTexts,
  textControl,
} from './fields.js';
import type { FormContext, FormWords } from './form.js';

// The parts every add-on form builds its groups from.

/** The shortest step of match time; a time field whose least is this says no least. */
const SECOND = 1;

export function grid(...fields: HTMLElement[]): HTMLElement {
  const root = element('div', 'editor-addon__grid');
  root.append(...fields);
  return root;
}

/** A titled group that opens with one sentence of what it sets in the game. */
export function section(title: string, sentence: string): HTMLElement {
  const root = element('section', 'editor-addon__section');
  const heading = element('h4', 'on-section');
  write(heading, title);
  const lead = element('p', 'editor-note editor-addon__lead');
  write(lead, sentence);
  root.append(heading, lead);
  return root;
}

/** What a number field says of a value it cut or could not read. */
export function typedTexts(form: FormWords, kind: 'number' | 'time' | 'point'): TypedTexts {
  return { clamped: form.input.clamped, unread: form.input[kind] };
}

/** A label with the bounds the author has to keep: up to the most, or from the least and up to the
 *  most; a time shows only a least above the shortest step of the clock. */
export function rangedLabel(form: FormWords, label: string, { min, max }: Bounds, clock: boolean): string {
  const { ranges } = form;
  if (clock) return min > SECOND ? formatMessage(ranges.from, { label, min: clockText(min) }) : label;
  return formatMessage(min === 0 ? ranges.to : ranges.between, { label, min, max });
}

export const choicesOf = (list: readonly ContentChoice[]): DropdownChoice<string>[] =>
  list.map((choice) => ({ id: choice.slug, label: choice.name }));

/** A seat in running text: „2 czerwony”. */
export function seatText<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  seat: number,
): string {
  return formatMessage(ctx.form.seatLabel, { seat, name: ctx.names.seatName(seat) ?? '' });
}

/** A point of the map with the mark the form keeps on it until the author sets it. */
export function pointField<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  key: string,
  label: string,
  read: (value: Value) => ModuleNode | undefined,
  write: (point: ModuleNode, note: Note) => void,
): HTMLElement {
  const { form } = ctx;
  const note = createNote();
  const control = ctx.control(
    pointControl<Value>({
      key,
      label,
      read,
      last: ctx.last,
      tip: form.pointTip,
      note,
      texts: typedTexts(form, 'point'),
      write: (point) => write(point, note),
      unset: () => ctx.unset(key),
      unsetMark: form.unset,
      settled: () => ctx.settle(key),
    }),
  );
  return field(label, control.element, form.units.hexes, note).element;
}

/** What a line of the map's texts shows: its text in the map's language, or what a reader falls back to
 *  while it has none there. */
export function textOf<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  id: TextId | undefined,
): { readonly text: string; readonly fallback: string } {
  const record = id === undefined ? undefined : ctx.strings().texts[id];
  const text = record?.[ctx.language] ?? '';
  return { text, fallback: text === '' ? (localizedMapText(record, ctx.language) ?? '') : '' };
}

/** The title or the second line of a notice, written in the map's language; the second line waits for
 *  a title, and an emptied title says what goes with it. */
export function noticeLine<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  key: string,
  read: (value: Value) => { readonly title: TextId; readonly detail?: TextId | undefined } | undefined,
  which: 'title' | 'detail',
  note: Note,
  write: (text: string) => void,
): Control<Value> {
  const { notice } = ctx.form;
  return ctx.control(
    textControl<Value>({
      key,
      label: formatMessage(notice[which], { language: ctx.languageTag }),
      read: (value) => textOf(ctx, read(value)?.[which]),
      open: (value) => which === 'title' || read(value) !== undefined,
      waits: notice.detailWaits,
      note,
      emptied: which === 'title' ? notice.emptied : null,
      write,
    }),
  );
}

/** A notice as two fields: `name` over its title, then its second line. */
export function noticeFields<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  key: string,
  name: string,
  read: (value: Value) => { readonly title: TextId; readonly detail?: TextId | undefined } | undefined,
  write: (which: 'title' | 'detail', text: string, note: Note) => void,
): HTMLElement[] {
  const { notice } = ctx.form;
  const tag = { language: ctx.languageTag };
  const line = (which: 'title' | 'detail', label: string) => {
    const note = createNote();
    const control = noticeLine(ctx, `${key}.${which}`, read, which, note, (text) => write(which, text, note));
    return field(label, control.element, null, note).element;
  };
  return [
    line('title', formatMessage(notice.named, { name, ...tag })),
    line('detail', formatMessage(notice.detail, tag)),
  ];
}
