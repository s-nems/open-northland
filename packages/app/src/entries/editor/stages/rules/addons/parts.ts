import type { TextId } from '@open-northland/data/map-format';
import type { Bounds, ModuleNode, ModuleNotice } from '@open-northland/editor/rules';
import { localizedMapText } from '../../../../../game/map/strings.js';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import type { DropdownChoice } from '../../../../../hud/dom/parts/dropdown.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { clockText } from '../../../shell/clock.js';
import { createNote, type Note } from '../../../shell/note.js';
import type { ContentChoice } from './choices.js';
import { type Control, field, pointControl, type TypedTexts, textControl } from './fields.js';
import type { FormContext, FormEdit, FormWords } from './form.js';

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

/** A seat in running text: „gracz 2 (czerwony)”, or „gracz 4 (nie ma na mapie)” for one the map lacks. */
export function seatText<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  seat: number,
): string {
  return ctx.names.seatText(seat);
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
      unit: form.units.hexes,
      pick: ctx.pick(label),
    }),
  );
  return field(label, control.element, null, note).element;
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

/** A notice's title and optional second line, each a text of the map. */
type Notice = { readonly title: TextId; readonly detail?: TextId | undefined };

/**
 * The title or the second line of the notice at `key`, written in the map's language through `edit`.
 * The second line waits for a title. An emptied title says what goes with it, and the form keeps the
 * notice for the session: its second line shows, unchangeable, until a title written there brings
 * both back.
 */
export function noticeLine<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  key: string,
  read: (value: Value) => Notice | undefined,
  which: 'title' | 'detail',
  note: Note,
  edit: (text: string, kept: ModuleNotice | undefined) => FormEdit<Refusal>,
): Control<Value> {
  const { notice } = ctx.form;
  const noticeKey = key.slice(0, key.lastIndexOf('.'));
  let shown: Notice | undefined;
  const kept = () => (shown === undefined ? ctx.keptNotice(noticeKey) : undefined);
  return ctx.control(
    textControl<Value>({
      key,
      label: formatMessage(notice[which], { language: ctx.languageTag }),
      read: (value) => {
        shown = read(value);
        return textOf(ctx, which === 'title' ? shown?.title : (shown ?? kept())?.detail);
      },
      open: (value) => which === 'title' || read(value) !== undefined,
      waits: notice.detailWaits,
      note,
      emptied: which === 'title' ? notice.emptied : null,
      write(text) {
        const before = shown;
        const restored = kept();
        const emptied = which === 'title' && text.trim() === '' && before !== undefined;
        if (emptied) ctx.keepNotice(noticeKey, before);
        if (ctx.commit(edit(text, restored), note) && which === 'title' && !emptied)
          ctx.keepNotice(noticeKey, undefined);
      },
    }),
  );
}

/** A notice as two fields: `name` over its title, then its second line, which says while it waits
 *  for a title that it is not saved without one. */
export function noticeFields<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  key: string,
  name: string,
  read: (value: Value) => Notice | undefined,
  edit: (which: 'title' | 'detail', text: string, kept: ModuleNotice | undefined) => FormEdit<Refusal>,
): HTMLElement[] {
  const { notice } = ctx.form;
  const tag = { language: ctx.languageTag };
  const line = (which: 'title' | 'detail', label: string) => {
    const note = createNote();
    const control = noticeLine(ctx, `${key}.${which}`, read, which, note, (text, kept) =>
      edit(which, text, kept),
    );
    return field(label, control.element, null, note).element;
  };
  const detail = line('detail', formatMessage(notice.detail, tag));
  const waiting = element('p', 'editor-note editor-addon__hint');
  write(waiting, notice.detailKept);
  ctx.control<Control<Value>>({
    element: waiting,
    show: (value) =>
      setHidden(waiting, read(value) !== undefined || ctx.keptNotice(key)?.detail === undefined),
  });
  detail.append(waiting);
  return [line('title', formatMessage(notice.named, { name, ...tag })), detail];
}
